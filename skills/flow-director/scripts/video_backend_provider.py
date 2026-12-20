"""Offline routing and declarative task packages. No model download or submission."""
from __future__ import annotations

import os
from pathlib import Path, PureWindowsPath
import re
import stat

from . import quote_gate
from .pv_project_assets import PvInputError, read_json_bytes

SCHEMA = "flow-video-backend/1"
ENGINES = {
    "L0": ("parallax_2.5d", "satsuei_kitchen", "ffmpeg", "code_motion"),
    "L1": ("Wan2.2-TI2V-5B", "EchoMimicV3 (1.3B)", "MuseTalk", "RIFE"),
    "L2": ("Wan2.2-14B FLF2V", "ToonCrafter", "AniDoc"),
    "L3": ("Index-AniSora V3.2", "Wan2.2-14B FLF2V", "Wan2.2-Animate-14B"),
    "L4": ("flow_browser",),
}
_LIMIT = 65536
_ID = re.compile(r"[a-z][a-z0-9_]{0,47}")


def _stamp(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_nlink, info.st_size,
            info.st_mtime_ns, None if os.name == "nt" else info.st_ctime_ns)


def _private_path(raw):
    path = Path(raw)
    if (not path.is_absolute() or raw.startswith(("\\", "//")) or ".." in path.parts
            or path.suffix.lower() != ".json"
            or any(PureWindowsPath(p).is_reserved() for p in path.parts[1:])
            or any(":" in p or p.endswith((" ", ".")) for p in path.parts[1:])
            or "/.gemini/config/" in path.as_posix().casefold()):
        raise ValueError
    for part in (*reversed(path.parents), path):
        info = part.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError
    if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or not 0 < info.st_size <= _LIMIT
            or quote_gate.output_path(path) != path):
        raise ValueError
    return path, _stamp(info)


def load_private_providers():
    """Accept only local opaque adapter IDs. No command, URL, credentials or code."""
    raw = os.getenv("FLOW_PRIVATE_PROVIDERS_JSON")
    if raw is None:
        return {}
    try:
        path, stamp = _private_path(raw)
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        with os.fdopen(os.open(path, flags | getattr(os, "O_BINARY", 0)), "rb") as f:
            if _stamp(os.fstat(f.fileno())) != stamp:
                raise ValueError
            body = f.read(_LIMIT + 1)
            if len(body) != stamp[4] or _stamp(os.fstat(f.fileno())) != stamp or _private_path(raw)[1] != stamp:
                raise ValueError
        doc = read_json_bytes(body, _LIMIT, "invalid_private_providers")
        if (set(doc) != {"schema_version", "providers"} or doc["schema_version"] != SCHEMA
                or type(doc["providers"]) is not list or not 1 <= len(doc["providers"]) <= 32):
            raise ValueError
        providers = {}
        for item in doc["providers"]:
            if (type(item) is not dict or set(item) != {"id", "level"}
                    or type(item["id"]) is not str or not _ID.fullmatch(item["id"])
                    or quote_gate.REDLINE_PATTERN.search(item["id"])
                    or item["id"] in providers or item["level"] not in ("L1", "L2", "L3")):
                raise ValueError
            providers[item["id"]] = item["level"]
        return providers
    except (OSError, ValueError, PvInputError, RuntimeError):
        raise ValueError("invalid_private_providers") from None


def write_package(path, job):
    """Never replace the read-only registry, including via an output path alias."""
    import json
    dest = quote_gate.output_path(path)
    raw = os.getenv("FLOW_PRIVATE_PROVIDERS_JSON")
    if raw and (dest == Path(raw) or (dest.exists() and dest.samefile(raw))):
        raise ValueError("private_registry_is_read_only")
    return quote_gate.atomic_write_text(dest, json.dumps(job, ensure_ascii=False, indent=2))


def _colab_script(overnight):
    # Fixed source. The notebook supplies its installed runner and the JSON job.
    call = 'return [dispatch(engine, job) for engine in job["engines"]]'
    header = "def run(job, dispatch):\n"
    if overnight:
        return (header + "    from google.colab import runtime\n    try:\n        " + call
                + "\n    finally:\n        runtime.unassign()\n")
    return header + "    " + call + "\n"


class VideoBackendProvider:
    @staticmethod
    def route(vram_gb):
        if type(vram_gb) is not int or vram_gb < 0:
            raise ValueError("invalid_vram")
        return "L3" if vram_gb >= 24 else "L2" if vram_gb >= 16 else "L1" if vram_gb >= 8 else "L0"

    def compile(self, level=None, *, vram_gb=None, plan=None, overnight_auto_teardown=False,
                private_provider=None):
        if vram_gb is not None:
            available = self.route(vram_gb)
            if level is None:
                level = available
            elif level in ("L1", "L2", "L3") and level > available:
                raise ValueError("insufficient_vram")
        if type(level) is not str or level not in ENGINES:
            raise ValueError("invalid_backend_level")
        if type(overnight_auto_teardown) is not bool or (overnight_auto_teardown and level != "L3"):
            raise ValueError("invalid_teardown")
        if (level == "L4") != (plan is not None):
            raise ValueError("browser_plan_required_only_for_L4")
        engines = list(ENGINES[level])
        if private_provider is not None:
            if type(private_provider) is not str or load_private_providers().get(private_provider) != level:
                raise ValueError("invalid_private_provider")
            engines = ["private:" + private_provider]
        job = dict(schema_version=SCHEMA, level=level, engines=engines, cost_credits=0,
                   paid_provider_calls=0)
        if level == "L0":
            job.update(fps=24, character_fps=12, filters=5, min_vram_gb=0)
        elif level in ("L1", "L2"):
            job.update(min_vram_gb=8 if level == "L1" else 16, batch_size=1, concurrency=1,
                       quantization=["GGUF", "FP8"], text_encoder="umt5-fp8", block_swap=True,
                       VAEDecodeTiled=dict(tile_size=512, overlap=64, temporal_size=64, temporal_overlap=8),
                       sampler="KSampler", sampler_count=1, after_job="POST /free")
            if level == "L1":
                job.update(hardware="RTX 5070 Laptop sm_120 CUDA 12.8")
            else:
                job.update(hardware="16GB incl. RX 9070 XT ROCm 7.1+",
                           high_low_transition=["High", "POST /free", "Low"])
        elif level == "L3":
            job.update(min_vram_gb=24, targets=["local", "colab_l4", "colab_a100"],
                       auto_unassign=overnight_auto_teardown, colab_script=_colab_script(overnight_auto_teardown))
        else:
            if type(plan) is not dict or plan.get("provider") != "flow_browser":
                raise ValueError("flow_browser_required")
            quote = quote_gate.estimate_quote(plan)
            if quote["errors"]:
                raise ValueError("; ".join(quote["errors"]))
            if any(shot["kind"] == "colab_3d_v2v_shot" for shot in plan["shots"]):
                raise ValueError("colab_requires_separate_backend")
            job.update(provider="flow_browser", native_download_res="720p", manual_only=True,
                       audio_policy="mute_for_mv", cost_credits=quote["total_flow_credits"], quote=quote,
                       status="approved" if quote["can_proceed"] else "approval_required",
                       shots=[dict(shot_id=shot["shot_id"], candidates=shot.get("candidates_multiplier", 1),
                                   prompt=quote_gate.compile_veo_prompt(shot, plan["mode"]))
                              for shot in plan["shots"] if shot["kind"].startswith("flow_")])
        return job
