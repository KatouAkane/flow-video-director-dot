"""Cross-platform captured media and exact rational FCPXML edit tests."""
from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from xml.etree import ElementTree as ET

import support  # Initialize the package import path.
from scripts import g22_fcpxml as nle
from test_g22_fcpxml import animatic_inputs, sha, tone, video, wire, t, SIZE, N


class Edit(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.plan = dict(manifest_sha256="a"*64, episode_id="synthetic", duration_frames=N, fps=24,
                         cuts=[dict(cut_id=key, start_frame=a, end_frame=b, duration_frames=b-a)
                               for key, a, b in (("clubroom", 0, 3), ("stairs", 3, 7), ("roof", 7, 12))])
        self.offsets = {
            "clubroom": dict(dialogue_track="A2a_Dialogue", audio_tail_ms=42),
            "stairs": dict(dialogue_track="A2b_Dialogue", audio_lead_ms=83, audio_tail_ms=42),
            "roof": dict(dialogue_track="A2a_Dialogue", audio_lead_ms=42)}
        self.media()

    def media(self, rate=48000, version=nle.V2):
        self.master = tone(673, rate=rate)
        tracks = nle.TRACKS_V2 if version == nle.V2 else nle.TRACKS
        self.contents = {role: tone(200+i*50, rate=rate) if info[1] < 0 else role.encode()
                         for i, (role, info) in enumerate(tracks.items())}
        self.spec = dict(schema_version=version, animatic_manifest_sha256=self.plan["manifest_sha256"],
                         fps=24, duration_frames=N, stem_stage="pre_master",
                         tracks={role: dict(path=info[0], sha256=sha(self.contents[role]))
                                 for role, info in tracks.items()})
        if version == nle.V2:
            self.spec["cut_audio_offsets"] = deepcopy(self.offsets)

    def compile(self):
        return nle.compile_edit(self.plan, SIZE, self.spec, self.contents, self.master)[0]

    def verify(self, doc, digest=None):
        return nle.verify(doc, self.plan, SIZE, self.spec, self.contents, self.master, xml_sha256=digest or sha(doc))

    def test_v2_j_l_interleaving_on_full_stems(self):
        for rate in (44100, 48000):
            self.media(rate)
            doc = self.compile()
            self.assertEqual(len(self.verify(doc)), 3)
            root = ET.fromstring(doc)
            self.assertEqual(root.get("version"), "1.9")
            self.assertEqual(len(root.findall("./resources/asset")), 6)
            nodes = root.findall(".//audio")
            windows = {}
            for node in nodes:
                start, length = t(node.get("offset"))*24, t(node.get("duration"))*24
                self.assertEqual(t(node.get("start"))*24, start)
                self.assertTrue(0 <= start < start+length <= N)
                windows[node.get("name")] = (node.get("lane"), start, start+length)
            self.assertEqual(windows["A2a_Dialogue clubroom"], ("-2", 0, 4))
            self.assertEqual(windows["A2b_Dialogue stairs"], ("-3", 1, 8))
            self.assertEqual(windows["A2a_Dialogue roof"], ("-2", 6, 12))
            for lane in ("-1", "-2", "-3"):
                self.assertEqual(sum(end-start for l, start, end in windows.values() if l == lane), N)

    def test_v1_untouched_and_v2_offsets_optional(self):
        self.spec.pop("cut_audio_offsets")
        self.assertEqual(len(ET.fromstring(self.compile()).findall(".//audio")), 9)
        self.media(24000, nle.V1)
        doc = self.compile()
        self.assertEqual(doc, nle._xml(self.plan, SIZE, 24000))
        self.assertEqual(len(ET.fromstring(doc).findall(".//audio")), 6)
        self.spec["cut_audio_offsets"] = {}
        with self.assertRaises(nle.io.EvidenceError):
            self.compile()

    def test_invalid_offsets_and_same_lane_overlap(self):
        for offsets in ({"clubroom": dict(audio_lead_ms=42)}, {"roof": dict(audio_tail_ms=42)},
                        {"stairs": dict(audio_tail_ms=-1)}, {"stairs": dict(audio_lead_ms=True)},
                        {"stairs": dict(audio_tail_ms=1.1)}, {"stairs": dict(dialogue_track="A2_Dialogue")},
                        {"ghost": {}}, {"stairs": dict(start=9)}, None,
                        {"clubroom": dict(audio_tail_ms=42), "stairs": dict(audio_lead_ms=42)}):
            self.spec["cut_audio_offsets"] = offsets
            with self.subTest(offsets=offsets), self.assertRaises(nle.io.EvidenceError):
                self.compile()

    def test_one_frame_rounding_and_long_overlap_no_zero_duration(self):
        self.spec["cut_audio_offsets"] = {"stairs": dict(audio_lead_ms=125, audio_tail_ms=208)}
        xml = ET.fromstring(self.compile())
        nodes = xml.findall(".//audio[@lane='-2']")
        self.assertEqual(len(nodes), 1)
        self.assertEqual(t(nodes[0].get("duration"))*24, N)
        for ms, start in ((20, 3), (21, 2)):
            self.spec["cut_audio_offsets"] = {"stairs": dict(audio_lead_ms=ms)}
            node = ET.fromstring(self.compile()).find(".//audio[@name='A2a_Dialogue stairs']")
            self.assertEqual(t(node.get("start"))*24, start)

    def test_tampered_structure_digest_clock_and_duplicate_pcm(self):
        doc = self.compile()
        with self.assertRaises(nle.io.EvidenceError):
            self.verify(doc, "f"*64)
        for source, target in ((b'lane="-3"', b'lane="-2"'), (b'role="dialogue"', b'role="music"'),
                               (b'offset="0s"', b'offset="-1s"'), (b'duration="1/2s"', b'duration="0s"')):
            with self.assertRaises(nle.io.EvidenceError):
                self.verify(doc.replace(source, target, 1))
        for data in (self.contents["A2a_Dialogue"] + b"pad", self.master, tone(422, rate=24000), tone(0)):
            self.contents["A2b_Dialogue"] = data
            self.spec["tracks"]["A2b_Dialogue"]["sha256"] = sha(data)
            with self.assertRaises(nle.io.EvidenceError):
                self.verify(doc)
        self.contents["V1_BG"] = b"changed"
        with self.assertRaisesRegex(ValueError, "track_changed"):
            self.verify(doc)

    def test_direct_host_rejects_manifest_drift_and_negative_duration(self):
        doc = self.compile()
        for key, value in (("extra", True), ("fps", 24.0), ("duration_frames", 12.0)):
            with self.assertRaises(nle.io.EvidenceError):
                nle.verify(doc, self.plan, SIZE, self.spec | {key: value}, self.contents,
                           self.master, xml_sha256=sha(doc))
        self.spec["tracks"]["V1_BG"]["path"] = "../bad.mp4"
        with self.assertRaises(nle.io.EvidenceError):
            self.compile()
        self.media()
        self.plan["cuts"][0]["duration_frames"] = -1
        with self.assertRaises(nle.io.EvidenceError):
            self.compile()

    def test_six_track_manifest_capture_and_linux_publish(self):
        owner = self.root
        root = owner / "inputs"
        root.mkdir(mode=0o700)
        pinned = animatic_inputs(root)
        self.media(24000)
        self.spec["animatic_manifest_sha256"] = pinned
        if sys.platform == "linux":
            for role, kind in zip(("V1_BG", "V2_Char", "V3_FX"), ("bg", "char", "fx")):
                row = self.spec["tracks"][role]
                self.contents[role] = video(owner, name=row["path"], kind=kind)
                row["sha256"] = sha(self.contents[role])
        for key, data in self.contents.items():
            (root / self.spec["tracks"][key]["path"]).write_bytes(data)
        doc = wire(self.spec)
        path = "g22_fcpxml_manifest.json"
        (root / path).write_bytes(doc)

        class Captured:
            def capture(self, name, cap):
                data = (root / name).read_bytes()
                if len(data) > cap:
                    raise ValueError
                return data

        reader = Captured()
        capture = nle.anim.Capture(reader, "g22_animatic_manifest.json", pinned)
        plan = nle.anim.build_plan(capture)
        contents, _, spec = nle._capture_tracks(reader, path, sha(doc), capture, plan, set(capture.files))
        xml, _, _ = nle.compile_edit(plan, SIZE, spec, contents, (root / "mix.wav").read_bytes())
        self.assertEqual(len(ET.fromstring(xml).findall("./resources/asset")), 6)
        if sys.platform == "linux":
            out = owner / "editable"
            self.assertEqual(nle.main(["--input-root", str(root), "--animatic-manifest-sha256", pinned,
                                       "--tracks-manifest-sha256", sha(doc), "--out", str(out)]), 0)
            self.assertEqual((out / "edit.fcpxml").read_bytes(), xml)
