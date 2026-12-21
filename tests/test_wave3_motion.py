import contextlib
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from support import ROOT, director_cli
from scripts import motion_engine_router as router
from scripts.colab_burst import build_colab_cli_commands
from scripts.stage_3d_core import export_img2threejs_manifest
from scripts.video_backend_provider import VideoBackendProvider


class MotionTests(unittest.TestCase):
    def test_probe(self):
        with patch.object(router, "_tool", side_effect=lambda n: n + ".exe"), \
                patch.object(router.subprocess, "run") as run:
            for version, expected in [("v22.19.0", "hyperframes"), ("v21.1", "pack_renderer"),
                                      ("broken", "pack_renderer")]:
                run.return_value.stdout = version
                plan = router.motion_plan()
                self.assertEqual(plan["engine"], expected)
                self.assertTrue(plan["detected"]["auto_editor"])
                self.assertNotIn("remotion", json.dumps(plan))
                if expected == "hyperframes":
                    self.assertEqual(set(plan["commands"]), {"init", "preview", "lint", "render"})
            run.side_effect = OSError
            self.assertEqual(router.motion_plan()["engine"], "pack_renderer")

    def test_npx_cache_only_on_request(self):
        with patch.object(router, "probe_engines", return_value=dict(hyperframes=False, npx=True)):
            self.assertEqual(router.motion_plan()["engine"], "pack_renderer")
            self.assertEqual(router.motion_plan("hyperframes")["commands"]["lint"],
                             ["npx", "--offline", "--no-install", "hyperframes", "lint"])

    def test_native_fallback(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(router, "_tool", return_value=None), \
                patch.object(router.pack_renderer, "render_pack") as render:
            router.run_motion("render", root=tmp, engine="hyperframes")
            render.assert_called_once_with(router.pack_renderer.PACK_IDS[0], Path(tmp).resolve() / "motion.mp4")

    def test_cli_optional(self):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(director_cli.main(["motion-engine", "--engine", "remotion"]), 0)
        plan = json.loads(out.getvalue())
        self.assertEqual(plan["schema_version"], "flow-motion-engine/1")
        self.assertIn("4+", plan["license_notice"])
        with self.assertRaises(ValueError):
            router.run_motion("render", root=ROOT, engine="remotion")

    def test_trim(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(router, "_tool", return_value="auto-editor"), \
                patch.object(router.subprocess, "run") as run:
            Path(tmp, "talk.mp4").touch()
            router.run_motion("trim", root=tmp, engine="auto_editor", source="talk.mp4")
            self.assertFalse(run.call_args.kwargs["shell"])
            self.assertTrue(run.call_args.kwargs["check"])
            self.assertEqual(run.call_args.args[0], ["auto-editor", "talk.mp4", "--edit", "audio:0.04",
                             "--margin", "0.2s", "--export", "v3", "--output", "cuts.v3", "--no-open"])
            Path(tmp, "cuts.v3").touch()
            with self.assertRaises(ValueError):
                router.run_motion("trim", root=tmp, engine="auto_editor", source="talk.mp4")

    def test_redlines_paths_and_ranges(self):
        with patch.object(router, "_tool", return_value=None):
            for bad in ("../a", "a\\b", "/tmp/a", "NUL", "--help", "a:b", "PROGRA~1", "x&whoami",
                        "gflow-cli", "Editroom.app/x", "a./out", "x;echo", "x\n"):
                with self.subTest(bad=bad), self.assertRaises(ValueError):
                    router.motion_plan("auto_editor", source="talk.mp4", out=bad + ".v3")
            for args in (dict(threshold=True), dict(threshold=0), dict(threshold=float("nan")),
                         dict(margin=-1), dict(margin=11), dict(margin="1;echo")):
                with self.assertRaises(ValueError):
                    router.motion_plan("auto_editor", source="talk.mp4", **args)
            with self.assertRaises(ValueError):
                router.run_motion("render", root=ROOT)

    def test_cut_mapping(self):
        doc = dict(version="3", timebase="30/1", v=[[dict(src="a", start=0, dur=11, offset=0),
                                                    dict(src="a", start=11, dur=19, offset=15)]])
        mapped = router.timeline_cuts(doc)
        self.assertEqual(mapped["bridge"], "flow-fcpxml-local/2")
        self.assertEqual(mapped["duration_frames"], 24)
        self.assertEqual(mapped["cuts"][1], dict(start_frame=9, end_frame=24, duration_frames=15,
                                                source_start_frame=12))
        doc["v"][0][1]["start"] = 12
        with self.assertRaises(ValueError):
            router.timeline_cuts(doc)

    def test_recipes(self):
        folder = ROOT / "skills/flow-director/recipes"
        index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
        card = index["ShotCraft"]
        schema = json.loads((folder / card["schema"]).read_text(encoding="utf-8"))
        self.assertFalse(schema["additionalProperties"])
        self.assertEqual(set(schema["required"]), set(card["example"]))
        props = schema["properties"]
        for key in ("framing", "motion_2_5d"):
            self.assertIn(card["example"][key], props[key]["enum"])
        self.assertIs(type(card["example"]["snap_to_beat"]), bool)
        duration = props["duration_frames"]
        self.assertIs(type(card["example"]["duration_frames"]), int)
        self.assertTrue(1 == duration["minimum"] <= card["example"]["duration_frames"] <= duration["maximum"])
        review = index["SeeCut"]
        self.assertEqual((review["contact_frames"], review["research"], review["max_rounds"]), (12, "read_only", 1))
        self.assertEqual(index["Video-to-Shader"]["fps"], 60)
        for name in ("OpenMotion", "gbro", "Video-to-Shader"):
            self.assertGreaterEqual(len(index[name]["steps"]), 3)

    def test_stage(self):
        doc = export_img2threejs_manifest("sets/a.ts", "refs/a.png")
        self.assertEqual(json.loads(json.dumps(doc))["returns"], "THREE.Group")
        self.assertTrue(doc["preview_only"])
        for bad in ("../a.ts", "a.js", "https://host/a.ts"):
            with self.assertRaises(ValueError):
                export_img2threejs_manifest(bad, "ref.png")

    def test_colab(self):
        self.assertFalse(build_colab_cli_commands()["auto_unassign"])
        for overnight in (False, True):
            job = VideoBackendProvider().compile("L3", overnight_auto_teardown=overnight)
            cmds = job["colab_cli"]["powershell"]
            self.assertIn("colab upload", cmds[0])
            self.assertIn("colab exec", cmds[2])
            self.assertEqual("runtime.unassign()" in cmds[2], overnight)
            runtime = Mock()
            job["colab_script"] = "raise AssertionError"
            with patch.dict(sys.modules, {"google.colab": SimpleNamespace(runtime=runtime)}), \
                    patch("builtins.open", return_value=io.StringIO(json.dumps(job))), \
                    self.assertRaisesRegex(RuntimeError, "dispatch"):
                exec(cmds[2].split("\n", 1)[1].split("'@ |")[0],
                     {"dispatch": Mock(side_effect=RuntimeError("dispatch"))})
            self.assertEqual(runtime.unassign.call_count, int(overnight))

    def test_colab_reject_injection(self):
        for args in (dict(session="x; stop"), dict(job_file="..\\job.json"), dict(job_file="a'.json"),
                     dict(job_file="CON.json"), dict(overnight_auto_teardown=1)):
            with self.assertRaises(ValueError):
                build_colab_cli_commands(**args)
