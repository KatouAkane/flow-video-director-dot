"""Export a bounded local G22 edit package, not a new renderer or a stem splitter."""
from __future__ import annotations

import argparse
from fractions import Fraction
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from xml.etree import ElementTree as ET

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = "scripts"

from . import g18_acceptance_io as io, g22_animatic as anim

# role: (published filename, connected lane, XML element, FCP role).
TRACKS = {
    "V1_BG": ("V1_BG.mp4", 0, "asset-clip", "video"),
    "V2_Char": ("V2_Char.mov", 1, "video", "video"),
    "V3_FX": ("V3_FX.mov", 2, "video", "video"),
    "A1_BGM_Ducked": ("A1_BGM_Ducked.wav", -1, "audio", "music"),
    "A2_Dialogue": ("A2_Dialogue.wav", -2, "audio", "dialogue"),
}
V1 = "flow-fcpxml-local/1"
V2 = "flow-fcpxml-local/2"
DIALOGUE = ("A2a_Dialogue", "A2b_Dialogue")
TRACKS_V2 = {k: v for k, v in TRACKS.items() if k != "A2_Dialogue"}
TRACKS_V2.update({role: (role + ".wav", -2-i, "audio", "dialogue") for i, role in enumerate(DIALOGUE)})

MAX_BYTES = 18 * 1024**2
MAX_RGBA_BYTES = 512 * 1024**2
MAX_DTD_BYTES = 256 * 1024
MAX_CUTS = 1000
FPS = anim.FPS
VERSION = "1.9"


def clock(frames):
    t = Fraction(frames, FPS)
    return f"{t.numerator}s" if t.denominator == 1 else f"{t.numerator}/{t.denominator}s"


def _json(value):
    return (json.dumps(value, sort_keys=True, ensure_ascii=True, allow_nan=False) + "\n").encode("ascii")


def _validate_manifest(plan, spec):
    io.require(type(spec) is dict, "g22_fcpxml_manifest_shape")
    version = spec.get("schema_version")
    keys = "schema_version animatic_manifest_sha256 fps duration_frames stem_stage tracks"
    if version == V2 and "cut_audio_offsets" in spec:
        keys += " cut_audio_offsets"
    io.record(spec, keys, "g22_fcpxml_manifest_shape")
    frames = plan["duration_frames"]
    io.require(version in (V1, V2)
        and spec["animatic_manifest_sha256"] == plan["manifest_sha256"]
        and type(spec["fps"]) is int and spec["fps"] == FPS
        and type(spec["duration_frames"]) is int and spec["duration_frames"] == frames
        and type(frames) is int and type(plan["fps"]) is int and plan["fps"] == FPS
        and io.sha(plan["manifest_sha256"]) and 1 <= frames <= anim.MAX_RENDER_FRAMES and len(plan["cuts"]) <= MAX_CUTS
        and spec["stem_stage"] == "pre_master", "g22_fcpxml_timeline_binding")
    tracks = TRACKS_V2 if version == V2 else TRACKS
    rows = io.record(spec["tracks"], " ".join(tracks),
                     "g22_fcpxml_six_tracks_required" if version == V2 else "g22_fcpxml_five_tracks_required")
    names = set()
    for role, (name, _, _, _) in tracks.items():
        item = io.record(rows[role], "path sha256", "g22_fcpxml_track_shape")
        p = anim.relative_ext(item["path"], Path(name).suffix)
        io.require(p.casefold() not in names and io.sha(item["sha256"]), "g22_fcpxml_input_alias")
        names.add(p.casefold())
    return tracks


def _capture_tracks(reader, path, expected_sha, capture, plan, reserved):
    io.require(io.sha(expected_sha), "g22_fcpxml_manifest_sha")
    path = anim.relative_ext(path, ".json")
    io.require(path.casefold() not in reserved, "g22_fcpxml_input_alias")
    doc = reader.capture(path, anim.WIRE_MAX)
    io.require(io.digest(doc) == expected_sha, "g22_fcpxml_manifest_changed")
    spec = io.json_object(doc, anim.WIRE_MAX, "g22_fcpxml_manifest_shape")
    tracks = _validate_manifest(plan, spec)
    names = reserved | {path.casefold()}
    contents = {}
    digests = set()
    for role in tracks:
        item = spec["tracks"][role]
        p = item["path"]
        io.require(p.casefold() not in names, "g22_fcpxml_input_alias")
        names.add(p.casefold())
        contents[role] = reader.capture(p, MAX_BYTES)
        h = io.digest(contents[role])
        io.require(h == item["sha256"], "g22_fcpxml_track_changed")
        io.require(h not in digests, "g22_fcpxml_duplicate_source")
        digests.add(h)
    return contents, names, spec


def _pcm(body, frames, version):
    if version == V2:
        try:
            with wave.open(BytesIO(body), "rb") as w:
                rate, count = w.getframerate(), w.getnframes()
                io.require(rate in (24000, 44100, 48000) and count == (frames * rate + FPS // 2) // FPS
                           and (w.getnchannels(), w.getsampwidth(), w.getcomptype()) == (2, 2, "NONE"),
                           "g22_master_clock")
        except (wave.Error, EOFError):
            raise io.EvidenceError("g22_invalid_master") from None
    else:
        rate, count = anim.wav_clock(body, frames)
    with wave.open(BytesIO(body), "rb") as w:
        samples = w.readframes(count)
    io.require(len(samples) == count * 4, "g22_master_truncated")
    return rate, count, io.digest(samples), any(samples)


def _video_input(path):
    # Never resolve media references from an input movie; sources are captured bytes.
    return ["-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0", "-i", str(path)]


def _check_video(ffmpeg, ffprobe, path, *, frames, alpha, size):
    args = [ffprobe, "-v", "error", *_video_input(path), "-show_streams", "-show_frames",
        "-show_entries", "stream=codec_type,codec_name,pix_fmt,width,height,start_pts,time_base,duration_ts:"
        "frame=media_type,pts,width,height", "-of", "json"]
    with anim.child(args, cwd=path.parent, stdout=subprocess.PIPE, timeout=40) as p:
        raw = p.stdout.read(anim.PROBE_MAX + 1)
        io.require(0 < len(raw) <= anim.PROBE_MAX, "g22_fcpxml_probe_budget", 4)
    report = io.json_object(raw, anim.PROBE_MAX, "g22_fcpxml_probe_json")
    streams, rows = report.get("streams"), report.get("frames")
    io.require(type(streams) is list and len(streams) == 1 and type(streams[0]) is dict
        and type(rows) is list and len(rows) == frames and all(type(x) is dict for x in rows),
        "g22_fcpxml_video_stream_count", 4)
    v = streams[0]
    fmt = v.get("pix_fmt")
    io.require(v.get("codec_type") == "video"
        and v.get("codec_name") == ("prores" if alpha else "h264")
        and fmt in (("yuva444p10le", "yuva444p12le") if alpha else ("yuv420p",)),
        "g22_fcpxml_video_codec_or_alpha", 4)
    w, h = v.get("width"), v.get("height")
    io.require(type(w) is int and type(h) is int and 32 <= w <= 1280 and 32 <= h <= 720
        and w % 2 == 0 and h % 2 == 0 and (size is None or (w, h) == size)
        and frames * w * h * 4 <= MAX_RGBA_BYTES, "g22_fcpxml_video_geometry_budget", 4)
    try:
        timebase = Fraction(v["time_base"])
    except (ValueError, KeyError, TypeError, ZeroDivisionError):
        raise io.EvidenceError("g22_fcpxml_video_timebase", 4) from None
    tick = v.get("duration_ts")
    io.require(timebase > 0 and v.get("start_pts") == 0
        and type(tick) is int and tick * timebase == Fraction(frames, FPS)
        and all(x.get("media_type") == "video" and (x.get("width"), x.get("height")) == (w, h)
            and type(x.get("pts")) is int and x["pts"] * timebase == Fraction(i, FPS)
            for i, x in enumerate(rows)), "g22_fcpxml_video_clock", 4)
    args = [ffmpeg, "-hide_banner", "-nostdin", "-v", "error", "-xerror", "-threads", "1",
        "-filter_threads", "1", *_video_input(path), "-map", "0:v:0", "-an", "-sn", "-dn",
        "-fps_mode", "passthrough", "-threads", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"]
    rgba_hash = sha256()
    transparent, visible = False, False
    frame_bytes = w * h * 4
    with anim.child(args, cwd=path.parent, stdout=subprocess.PIPE, timeout=60) as proc:
        for _ in range(frames):
            rgba = proc.stdout.read(frame_bytes)
            io.require(len(rgba) == frame_bytes, "g22_fcpxml_video_decode_frame", 4)
            rgba_hash.update(rgba)
            if alpha and not (transparent and visible):
                channel = rgba[3::4]
                transparent |= 0 in channel
                visible |= channel.count(0) < len(channel)
        io.require(not proc.stdout.read(1), "g22_fcpxml_video_extra_frame", 4)
    io.require(not alpha or (transparent and visible), "g22_fcpxml_no_independent_alpha_content", 4)
    return (w, h), dict(frames=frames, first_frame=0, last_frame=frames-1,
        encoding=v["codec_name"], geometry=[w, h], decoded_rgba_sha256=rgba_hash.hexdigest(),
        transparent_pixels_present=transparent, visible_alpha_pixels_present=visible)


def _layout(plan, spec):
    """Partition each full-length stem once. Only the selected lane crosses a picture edit."""
    version = spec["schema_version"]
    io.require(version in (V1, V2), "g22_fcpxml_version")
    tracks = TRACKS_V2 if version == V2 else TRACKS
    cuts = plan["cuts"]
    frames = plan["duration_frames"]
    io.require(type(frames) is int and 1 <= frames <= anim.MAX_RENDER_FRAMES
               and 1 <= len(cuts) <= MAX_CUTS, "g22_fcpxml_duration")
    offsets = spec.get("cut_audio_offsets", {})
    ids = {cut["cut_id"] for cut in cuts}
    io.require(type(offsets) is dict and offsets.keys() <= ids and len(ids) == len(cuts)
               and (version == V2 or "cut_audio_offsets" not in spec), "g22_fcpxml_offset_keys")
    windows = []
    selected = {key: [] for key in DIALOGUE}
    for i, cut in enumerate(cuts):
        start, end = cut["start_frame"], cut["end_frame"]
        io.require(type(start) is int and type(end) is int and 0 <= start < end <= frames
                   and type(cut["duration_frames"]) is int and end - start == cut["duration_frames"]
                   and start == (cuts[i-1]["end_frame"] if i else 0), "g22_fcpxml_cut_bounds")
        windows.append({key: (start, end) for key in tracks})
        if cut["cut_id"] not in offsets:
            continue
        row = offsets[cut["cut_id"]]
        io.require(type(row) is dict and row.keys() <= {"audio_lead_ms", "audio_tail_ms", "dialogue_track"},
                   "g22_fcpxml_offset_shape")
        role = row.get("dialogue_track", DIALOGUE[0])
        lead, tail = row.get("audio_lead_ms", 0), row.get("audio_tail_ms", 0)
        io.require(role in DIALOGUE and all(type(x) is int and x >= 0 for x in (lead, tail)),
                   "g22_fcpxml_offset_value")
        lo = start - (lead * FPS + 500) // 1000
        hi = end + (tail * FPS + 500) // 1000
        io.require(0 <= lo < hi <= frames, "g22_fcpxml_audio_bounds")
        selected[role].append((i, lo, hi))
    io.require(cuts[-1]["end_frame"] == frames, "g22_fcpxml_cut_bounds")
    for role, segments in selected.items():
        # Keep unassigned audio in the gaps but never duplicate samples on a lane.
        cursor = 0
        for i, lo, hi in segments:
            io.require(cursor <= lo, "g22_fcpxml_same_lane_overlap")
            cursor = hi
            windows[i][role] = (lo, hi)
            for j in range(i - 1, -1, -1):
                if cuts[j]["end_frame"] <= lo:
                    break
                if role in windows[j]:
                    a, b = windows[j][role]
                    if a < lo:
                        windows[j][role] = (a, min(b, lo))
                    else:
                        del windows[j][role]
            for j in range(i + 1, len(cuts)):
                if cuts[j]["start_frame"] >= hi:
                    break
                if role in windows[j]:
                    a, b = windows[j][role]
                    if b > hi:
                        windows[j][role] = (max(a, hi), b)
                    else:
                        del windows[j][role]
    return tracks, windows


def _xml(plan, size, sample_rate, spec=None):
    tracks, windows = _layout(plan, spec if spec is not None else {"schema_version": V1})
    root = ET.Element("fcpxml", version=VERSION)
    resources = ET.SubElement(root, "resources")
    ET.SubElement(resources, "format", id="r1", frameDuration=clock(1),
        width=str(size[0]), height=str(size[1]))
    refs = {}
    full = clock(plan["duration_frames"])
    for n, (role, (filename, lane, _, _)) in enumerate(tracks.items(), 2):
        refs[role] = f"r{n}"
        video = lane >= 0
        flags = ({"hasVideo": "1", "hasAudio": "0", "format": "r1"} if video else
            {"hasVideo": "0", "hasAudio": "1", "audioSources": "1",
             "audioChannels": "2", "audioRate": str(sample_rate)})
        asset = ET.SubElement(resources, "asset", id=refs[role], name=role,
            start="0s", duration=full, **flags)
        ET.SubElement(asset, "media-rep", kind="original-media", src="./" + filename)
    project = ET.SubElement(root, "project", name=plan["episode_id"])
    sequence = ET.SubElement(project, "sequence", format="r1", duration=full, tcStart="0s",
        tcFormat="NDF", audioLayout="stereo", audioRate="48k")
    spine = ET.SubElement(sequence, "spine")
    for cut, window in zip(plan["cuts"], windows, strict=True):
        start, duration = clock(cut["start_frame"]), clock(cut["duration_frames"])
        label = cut["cut_id"]
        host = ET.SubElement(spine, "asset-clip", ref=refs["V1_BG"], name=f"V1_BG {label}",
            start=start, offset=start, duration=duration, srcEnable="video", videoRole="video")
        for role, (_, lane, element, role_value) in tracks.items():
            if lane and role in window:
                lo, hi = window[role]
                # The connected clip offset is in host source time. The host
                # in-point is the same absolute ordinal in this model.
                ET.SubElement(host, element, ref=refs[role], name=f"{role} {label}",
                    lane=str(lane), start=clock(lo), offset=clock(lo), duration=clock(hi-lo), role=role_value)
    ET.indent(root)
    return (b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n' +
            ET.tostring(root, encoding="utf-8") + b"\n")



def validate_xml(document, plan, size, sample_rate, spec=None):
    """Check structure, lane identity and exact rational coverage, without optional DTD tooling."""
    tracks, windows = _layout(plan, spec if spec is not None else {"schema_version": V1})
    def check(ok, reason):
        io.require(ok, "g22_fcpxml_" + reason)

    def node(elem, tag, count, **attributes):
        check(elem.tag == tag and len(elem) == count and elem.attrib == attributes
              and not (elem.text or "").strip() and not (elem.tail or "").strip(), "structure_" + tag)

    def time(frames):
        # Canonical rational seconds only. No rounding or float tolerance at a cut.
        q = Fraction(frames, 24)
        return str(q) + "s"

    check(FPS == 24 and sample_rate in ((24000, 44100, 48000) if tracks is TRACKS_V2 else (24000, 48000)), "timebase")
    header = b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n'
    check(document.startswith(header) and b"<!" not in document[len(header):], "doctype")
    try:
        root = ET.fromstring(document)
    except ET.ParseError:
        raise io.EvidenceError("g22_fcpxml_malformed", 4) from None
    node(root, "fcpxml", 2, version="1.9")
    resources, project = root
    node(resources, "resources", 1 + len(tracks))
    node(resources[0], "format", 0, id="r1", frameDuration="1/24s",
         width=str(size[0]), height=str(size[1]))
    frames = plan["duration_frames"]
    check(type(frames) is int and 0 < frames <= anim.MAX_RENDER_FRAMES, "duration")
    full = time(frames)
    refs = {}
    for asset, (role, (filename, lane, _, _)) in zip(resources[1:], tracks.items(), strict=True):
        rid = asset.get("id", "")
        check(rid in {f"r{i}" for i in range(2, len(tracks)+2)} and rid not in refs.values(), "asset_id")
        refs[role] = rid
        flags = (dict(hasVideo="1", hasAudio="0", format="r1") if lane >= 0 else
                 dict(hasVideo="0", hasAudio="1", audioSources="1", audioChannels="2",
                      audioRate=str(sample_rate)))
        node(asset, "asset", 1, id=rid, name=role, start="0s", duration=full, **flags)
        node(asset[0], "media-rep", 0, kind="original-media", src="./" + filename)
    node(project, "project", 1, name=plan["episode_id"])
    node(project[0], "sequence", 1, format="r1", duration=full, tcStart="0s",
         tcFormat="NDF", audioLayout="stereo", audioRate="48k")
    spine = project[0][0]
    node(spine, "spine", len(plan["cuts"]))
    cursor = 0
    used = set()
    next_frame = dict.fromkeys(tracks, 0)
    for host, cut, window in zip(spine, plan["cuts"], windows, strict=True):
        length = cut["duration_frames"]
        check(type(length) is int and length > 0 and cut["start_frame"] == cursor
              and cursor + length == cut["end_frame"] <= frames, "cut_bounds")
        check(len(host) + 1 == len(window), "lane_count")
        for clip, role in zip([host, *host], window, strict=True):
            _, lane, tag, kind = tracks[role]
            lo, hi = window[role]
            check(next_frame[role] == lo < hi <= frames, "lane_bounds")
            next_frame[role] = hi
            flags = dict(lane=str(lane), role=kind) if lane else dict(srcEnable="video", videoRole="video")
            node(clip, tag, 0 if lane else len(window)-1, ref=refs[role], name=role + " " + cut["cut_id"],
                 start=time(lo), offset=time(lo), duration=time(hi-lo), **flags)
            used.add(clip.attrib["ref"])
        cursor += length
    check(all(x == frames for x in next_frame.values()), "lane_coverage")
    check(cursor == frames and used == set(refs.values()), "coverage")


def _dtd(reader, path, expected, used, work, document):
    io.require((path is None) == (expected is None), "g22_fcpxml_dtd_option_pair")
    if path is None:
        return {"status": "not_run_no_pinned_dtd"}
    path = anim.relative_ext(path, ".dtd")
    io.require(path.casefold() not in used and io.sha(expected), "g22_fcpxml_dtd_sha")
    body = reader.capture(path, MAX_DTD_BYTES)
    io.require(io.digest(body) == expected, "g22_fcpxml_dtd_changed")
    markup = re.sub(r"<!--.*?-->", "", body.decode("utf-8"), flags=re.S)
    io.require(re.search(r'<!ATTLIST\s+fcpxml\s+version\s+CDATA\s+#FIXED\s+"1\.9"\s*>', markup)
        and not re.search(r"\b(?:SYSTEM|PUBLIC)\b|<!DOCTYPE", markup),
        "g22_fcpxml_dtd_not_standalone_19")
    anim.put(work / "trusted-1.9.dtd", body)
    anim.put(work / "edit.fcpxml", document)
    xmllint = shutil.which("xmllint")
    io.require(xmllint is not None, "g22_fcpxml_xmllint_required", 4)
    with anim.child([str(Path(xmllint).resolve()), "--nonet", "--nocatalogs", "--noout",
        "--dtdvalid", str(work / "trusted-1.9.dtd"), str(work / "edit.fcpxml")],
        cwd=work, timeout=15):
        pass
    # This is a technical validation of the caller's SHA-pinned DTD bytes;
    # it is not an assertion that an untrusted DTD originated with Apple.
    return {"status": "caller_pinned_dtd_valid", "sha256": expected, "exit_code": 0}


def verify(document, plan, size, spec, contents, master, *, xml_sha256):
    """Verify captured media against the pinned track spec and a trusted animatic plan."""
    tracks = _validate_manifest(plan, spec)
    frames = plan["duration_frames"]
    version = spec["schema_version"]
    io.require(io.digest(document) == xml_sha256, "g22_fcpxml_evidence_binding")
    if "declared_media" in plan:
        io.require(io.digest(master) == plan["declared_media"].get(plan["master"]), "g22_master_changed")
    io.require(set(contents) == set(spec["tracks"]) == set(tracks), "g22_fcpxml_track_set")
    rate, count, master_pcm, _ = _pcm(master, frames, version)
    evidence = {}
    audio_hashes = {master_pcm}
    hashes = set()
    for role, (_, lane, _, _) in tracks.items():
        data = contents[role]
        digest = io.digest(data)
        io.require(0 < len(data) <= MAX_BYTES and digest == spec["tracks"][role]["sha256"]
                   and digest not in hashes, "g22_fcpxml_track_changed")
        hashes.add(digest)
        if lane < 0:
            sr, length, pcm, audible = _pcm(data, frames, version)
            io.require(sr == rate and length == count and audible and pcm not in audio_hashes,
                       "g22_fcpxml_stems_not_independent_same_clock")
            audio_hashes.add(pcm)
            evidence[role] = dict(start_frame=0, frames=frames, pcm_sha256=pcm,
                sample_rate=sr, sample_frames=length, encoding="s16le", channels=2)
    validate_xml(document, plan, size, rate, spec)
    return evidence


def compile_edit(plan, size, spec, contents, master):
    """In-memory interface for hosts supplying already decoded/checked video planes."""
    _validate_manifest(plan, spec)
    version = spec["schema_version"]
    rate, _, master_pcm, _ = _pcm(master, plan["duration_frames"], version)
    document = _xml(plan, size, rate, spec)
    evidence = verify(document, plan, size, spec, contents, master, xml_sha256=io.digest(document))
    return document, evidence, master_pcm


def export(args):
    io.preview_output(args.out, args.input_root)
    with io.pin_inputs(args.input_root) as reader:
        capture = anim.Capture(reader, args.animatic_manifest, args.animatic_manifest_sha256)
        plan = anim.build_plan(capture)
        protected = {x.casefold() for x in capture.files} | {args.animatic_manifest.casefold()}
        contents, used, spec = _capture_tracks(reader, args.tracks_manifest,
            args.tracks_manifest_sha256, capture, plan, protected)
        frames = plan["duration_frames"]
        master = capture.read(plan["master"], anim.MASTER_MAX)
        tracks, _ = _layout(plan, spec)
        evidence = {}
        ffmpeg, ffprobe = anim.resolve_tool("ffmpeg"), anim.resolve_tool("ffprobe")
        size = None
        rgba_hashes = set()
        with tempfile.TemporaryDirectory(prefix="flow-g22-fcpxml-") as temp:
            work = Path(temp).resolve()
            for role in ("V1_BG", "V2_Char", "V3_FX"):
                source = work / tracks[role][0]
                anim.put(source, contents[role])
                size, info = _check_video(ffmpeg, ffprobe, source, frames=frames,
                    alpha=(role != "V1_BG"), size=size)
                digest = info["decoded_rgba_sha256"]
                io.require(digest not in rgba_hashes, "g22_fcpxml_duplicate_decoded_video")
                rgba_hashes.add(digest)
                evidence[role] = info
            document, audio, master_pcm = compile_edit(plan, size, spec, contents, master)
            evidence.update(audio)
            dtd = _dtd(reader, args.dtd, args.dtd_sha256, used, work, document)
        files = {tracks[role][0]: data for role, data in contents.items()}
        files["edit.fcpxml"] = document
        report = dict(schema_version="flow-fcpxml-evidence/1", status="local_five_track_package",
            fcpxml_version=VERSION, episode_id=plan["episode_id"], fps=FPS, duration_frames=frames,
            stem_stage="pre_master_distinct_not_claimed_to_recombine_master", dtd=dtd,
            native_nle_import="not_run", paid_provider_calls=0,
            source_animatic_manifest_sha256=capture.hash,
            source_master_sha256=io.digest(master), source_master_pcm_sha256=master_pcm,
            source_tracks_manifest_sha256=args.tracks_manifest_sha256,
            tracks={role: evidence[role] | {"file": filename, "lane": lane,
                "file_sha256": io.digest(files[filename])}
                for role, (filename, lane, _, _) in tracks.items()},
            xml_sha256=io.digest(document),
            cuts=[{k: cut[k] for k in ("cut_id", "start_frame", "end_frame")} for cut in plan["cuts"]])
        if spec["schema_version"] == V2:
            report.update(schema_version="flow-fcpxml-evidence/2", status="local_six_track_package",
                          cut_audio_offsets=spec.get("cut_audio_offsets", {}))
        files["fcpxml_report.json"] = _json(report)
        io.publish(args.out, files, inputs=args.input_root, verify=reader.recheck)
    return report


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input-root", required=True)
    p.add_argument("--animatic-manifest", default="g22_animatic_manifest.json")
    p.add_argument("--animatic-manifest-sha256", required=True)
    p.add_argument("--tracks-manifest", default="g22_fcpxml_manifest.json")
    p.add_argument("--tracks-manifest-sha256", required=True)
    p.add_argument("--dtd", help="Optional trusted local relative .dtd in the input root")
    p.add_argument("--dtd-sha256", help="Expected SHA-256 of the selected trusted DTD")
    p.add_argument("--out", required=True)
    args = p.parse_args(argv)
    try:
        print(_json(export(args)).decode("ascii"), end="")
    except io.EvidenceError as exc:
        print(exc.code, file=sys.stderr)
        return exc.status
    except (OSError, ValueError, subprocess.SubprocessError):
        print("g22_fcpxml_invalid_local_input_or_media_error", file=sys.stderr)
        return 4
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
