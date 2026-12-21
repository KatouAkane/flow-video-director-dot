"""Offline plans. Execute only a freshly built, allowlisted step in a trusted project."""
import os
from pathlib import Path, PureWindowsPath
import re
import shutil
import subprocess

from . import pack_renderer, quote_gate

SCHEMA = "flow-motion-engine/1"


def asset_name(value, suffixes):
    """Portable relative reference, also safe as a Windows shim argument."""
    if not isinstance(value, str) or quote_gate.REDLINE_PATTERN.search(value):
        raise ValueError("invalid or prohibited asset")
    for part in value.split("/"):
        if (not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", part)
                or part.endswith(".") or PureWindowsPath(part).is_reserved()):
            raise ValueError("unsafe asset path")
    if Path(value).suffix.lower() not in suffixes:
        raise ValueError("unexpected asset extension")
    return value


def _tool(name):
    # Never implicitly search the current directory on Windows.
    for folder in os.get_exec_path():
        if Path(folder).is_absolute() and Path(folder).resolve() != Path.cwd():
            found = shutil.which(str(Path(folder) / name))
            if found and not (os.name == "nt" and re.search(r'[&|<>^%!"]', found)):
                return found
    return None


def probe_engines():
    node = _tool("node")
    major = 0
    if node and (os.name != "nt" or node.lower().endswith(".exe")):
        try:
            version = subprocess.run([node, "--version"], check=True, shell=False,
                                     capture_output=True, text=True, timeout=4).stdout
            major = int(version.strip().lstrip("v").split(".")[0])
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    return dict(node_major=major, hyperframes=bool(_tool("hyperframes") and major >= 22),
                npx=bool(_tool("npx") and major >= 22), auto_editor=bool(_tool("auto-editor")))


def motion_plan(engine="auto", *, source=None, out=None, threshold=0.04, margin=0.2,
                pack=pack_renderer.PACK_IDS[0]):
    if engine not in ("auto", "hyperframes", "auto_editor", "pack_renderer", "remotion"):
        raise ValueError("unsupported motion engine")
    if source is not None and engine != "auto_editor":
        raise ValueError("source is only accepted for auto_editor")
    if engine == "remotion":
        return dict(schema_version=SCHEMA, engine=engine, declarative_only=True,
                    license_notice="Free for individuals and teams of up to 3. Commercial companies "
                                   "with 4+ people must purchase a Remotion License.",
                    commands={"render": ["remotion", "render", "src/index.ts", "Main",
                                         asset_name(out or "motion.mp4", (".mp4",))]})
    tools = probe_engines()
    if engine == "auto":
        engine = "hyperframes" if tools["hyperframes"] else "pack_renderer"
    if engine == "hyperframes" and not (tools["hyperframes"] or tools["npx"]):
        engine = "pack_renderer"
    plan = dict(schema_version=SCHEMA, engine=engine, detected=tools)
    if engine == "auto_editor":
        if (type(threshold) not in (int, float) or not 0 < threshold <= 1
                or type(margin) not in (int, float) or not 0 <= margin <= 10):
            raise ValueError("invalid threshold or margin")
        media = asset_name(source, (".mp4", ".mov", ".mkv", ".wav", ".webm"))
        dest = asset_name(out or "cuts.v3", (".v3",))
        plan.update(commands={"trim": ["auto-editor", media, "--edit", f"audio:{threshold}",
                                      "--margin", f"{margin}s", "--export", "v3", "--output", dest,
                                      "--no-open"]}, timeline=dest, bridge="flow-fcpxml-local/2")
    else:
        dest = asset_name(out or "motion.mp4", (".mp4",))
        if engine == "pack_renderer":
            if pack not in pack_renderer.PACK_IDS:
                raise ValueError("unknown native pack")
            plan.update(pack=pack, commands={"render": ["render-pack", "--pack", pack, "--out", dest]})
        else:
            prefix = ["hyperframes"] if tools["hyperframes"] else ["npx", "--offline", "--no-install", "hyperframes"]
            plan.update(commands={"init": prefix + ["init", "motion"],
                                  "preview": prefix + ["preview"], "lint": prefix + ["lint"],
                                  "render": prefix + ["render", "--output", dest]})
    return plan


def run_motion(step, *, root, **options):
    plan = motion_plan(**options)
    if plan.get("declarative_only") or step not in plan["commands"]:
        raise ValueError("unsupported motion step")
    cwd = quote_gate.output_path(root)
    if not cwd.is_dir():
        raise ValueError("expected an existing project directory")
    argv = plan["commands"][step]
    assets = {"trim": [argv[1], plan.get("timeline")], "render": [argv[-1]], "init": [argv[-1]]}
    for name in assets.get(step, []):
        target = cwd / name
        if quote_gate.output_path(target) != target or target.is_symlink():
            raise ValueError("asset alias")
        if step == "trim" and name == argv[1]:
            if not target.is_file():
                raise ValueError("missing input")
        elif target.exists():
            raise ValueError("output already exists")
    if plan["engine"] == "pack_renderer":
        return pack_renderer.render_pack(plan["pack"], cwd / argv[-1])
    binary = _tool(argv[0])
    if not binary:
        raise ValueError("motion tool unavailable")
    subprocess.run([binary, *argv[1:]], cwd=cwd, shell=False, check=True, timeout=1800,
                   stdout=subprocess.DEVNULL)
    return plan


def timeline_cuts(doc):
    """Translate a single-source, straight-cut Auto-Editor v3 track to G22 frame spans."""
    from fractions import Fraction
    from . import g22_fcpxml as bridge
    layers = doc.get("v") or doc.get("a")
    if (doc.get("version") != "3" or not isinstance(layers, list) or len(layers) != 1
            or not isinstance(layers[0], list) or not 1 <= len(layers[0]) <= bridge.MAX_CUTS):
        raise ValueError("expected one v3 track")
    try:
        rate = Fraction(str(doc.get("timebase")))
    except ZeroDivisionError as exc:
        raise ValueError("invalid timebase") from exc
    if rate <= 0:
        raise ValueError("invalid timebase")
    scale = bridge.FPS / rate
    cuts = []
    cursor = 0
    for clip in layers[0]:
        if (not isinstance(clip, dict) or clip.get("effects") or not clip.get("src")
                or clip["src"] != layers[0][0]["src"]
                or any(type(clip.get(k)) is not int or clip[k] < 0 for k in ("start", "dur", "offset"))
                or clip["start"] != cursor):
            raise ValueError("unsupported v3 clip")
        start = round(cursor * scale)
        cursor += clip["dur"]
        end = round(cursor * scale)
        if end <= start:
            raise ValueError("sub-frame cut")
        cuts.append(dict(start_frame=start, end_frame=end, duration_frames=end-start,
                         source_start_frame=round(clip["offset"] * scale)))
    return dict(bridge=bridge.V2, fps=bridge.FPS, duration_frames=end, cuts=cuts)
