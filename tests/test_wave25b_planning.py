"""Synthetic, offline Wave 2.5 B planning contracts."""
from contextlib import redirect_stdout
from dataclasses import replace
from io import StringIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from support import director_cli, example
from scripts import f1_provider_planner as f1, quote_gate, seedance_provider, video_backend_provider as backend
from scripts.f1_gate0_binding import build_quote, bind_workloads, LocalApprovalAuthority
from test_g7_f1_gate0_binding import scenario
from test_g7_f1_provider_planner import ark, ARK25, OMNI
from test_g12_seedance_provider import approval


class Planning(unittest.TestCase):
    def setUp(self):
        self.spec = ark(ARK25, "ark_omni_images", [OMNI])
        self.router = backend.VideoBackendProvider()
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()

    def test_omni_explicit_policy_and_boolean_consent(self):
        for opts in ({}, {"allow_omni_audio": True}):
            draft = f1.plan_shot(self.spec | opts)
            self.assertEqual((draft.audio_policy, draft.omni_audio_default_muted), ("mute_for_mv", True))
        for opts in (dict(audio_policy="keep_asmr_foley"), dict(allow_omni_audio=1),
                     dict(allow_omni_audio=True, audio_policy="unrecognized")):
            with self.assertRaisesRegex(ValueError, "invalid_option"):
                f1.plan_shot(self.spec | opts)
        chosen = f1.plan_shot(self.spec | dict(allow_omni_audio=True, audio_policy="keep_veo_dialogue"))
        self.assertEqual((chosen.audio_policy, chosen.omni_audio_default_muted), ("keep_veo_dialogue", False))

    def test_omni_audio_binding_changes_workload_and_request(self):
        data = approval(LocalApprovalAuthority(bytes(range(32))), "ark_omni_images", ("reference_image",), ARK25)
        snap = data["snapshot"]
        old, = bind_workloads(snap.scope, snap.shots, snap.assets)
        changed = replace(snap.shots[0], spec=snap.shots[0].spec |
                          dict(allow_omni_audio=True, audio_policy="keep_asmr_foley"))
        new, = bind_workloads(snap.scope, (changed,), snap.assets)
        self.assertNotEqual(old.sha256, new.sha256)
        for work, audible in ((old, False), (new, True)):
            self.assertIs(seedance_provider._body(work, data["images"], "offline")["generate_audio"], audible)

    def test_priced_batch_caps_and_decimal_equality(self):
        row = dict(spec=self.spec, candidates=3, unit_credits=50, unit_usd=.1)
        result = f1.plan_batch([row, row], max_batch_usd=.6)
        self.assertEqual(result["total_flow_credits"], 300)
        self.assertTrue(result["requires_double_confirm"])
        for limits in ({"max_batch_credits": 299}, {"max_batch_usd": .599}):
            with self.assertRaisesRegex(ValueError, "budget_cap_exceeded"):
                f1.plan_batch([row, row], **limits)
        for bad in (True, -1, float("inf"), float("nan")):
            with self.assertRaisesRegex(ValueError, "invalid_budget"):
                f1.plan_batch([row], max_batch_usd=bad)

    def test_bound_quote_cannot_bypass_batch_cap(self):
        snap = scenario(amounts={"veo": 501})
        self.assertIn("budget_cap_exceeded", build_quote(snap).blockers)
        self.assertNotIn("budget_cap_exceeded", build_quote(scenario(amounts={"veo": 500})).blockers)

    def test_l4_double_confirmation_and_hard_refusal(self):
        plan = example(approved=True)
        def batch(n):
            plan["shots"] = [dict(plan["shots"][0], shot_id=f"shot_{i}") for i in range(n)]
            return self.router.compile("L4", plan=plan)
        job = batch(20)
        self.assertEqual((job["cost_credits"], job["status"]), (200, "approved"))
        self.assertEqual((job["audio_policy"], job["native_download_res"]), ("mute_for_mv", "720p"))
        self.assertEqual(batch(21)["status"], "approval_required")
        plan["quote_budget"]["double_confirmed"] = True
        self.assertEqual(batch(50)["status"], "approved")
        with self.assertRaisesRegex(ValueError, "budget_cap_exceeded"):
            batch(51)
        q = quote_gate.estimate_quote(plan)
        self.assertEqual(q["total_flow_credits"], 510)
        self.assertFalse(q["can_proceed"])

    def test_metered_api_budget(self):
        plan = example(approved=True)
        plan["provider"] = "gemini_veo_api"
        plan["quote_budget"]["max_batch_usd"] = 1.75
        self.assertTrue(quote_gate.estimate_quote(plan)["can_proceed"])
        plan["quote_budget"]["max_batch_usd"] = 1.74
        self.assertIn("budget_cap_exceeded", quote_gate.estimate_quote(plan)["errors"])

    def test_local_hardware_matrix_and_locks(self):
        for size, level in ((0, "L0"), (7, "L0"), (8, "L1"), (15, "L1"), (16, "L2"),
                            (23, "L2"), (24, "L3"), (80, "L3")):
            job = self.router.compile(vram_gb=size)
            self.assertEqual((job["level"], job["schema_version"], job["cost_credits"]),
                             (level, "flow-video-backend/1", 0))
            if size == 0:
                self.assertEqual(job["filters"], 5)
            if level in ("L1", "L2"):
                self.assertEqual(tuple(job["VAEDecodeTiled"].values()), (512, 64, 64, 8))
                self.assertTrue(job["block_swap"])
                self.assertEqual((job["sampler_count"], job["concurrency"], job["batch_size"]), (1, 1, 1))
                self.assertEqual((job["text_encoder"], job["after_job"]), ("umt5-fp8", "POST /free"))
        self.assertEqual(self.router.compile("L2")["high_low_transition"], ["High", "POST /free", "Low"])
        self.assertIn("RX 9070 XT", self.router.compile("L2")["hardware"])
        self.assertIn("Wan2.2-TI2V-5B", self.router.compile("L1")["engines"])
        with self.assertRaisesRegex(ValueError, "insufficient_vram"):
            self.router.compile("L2", vram_gb=8)

    def test_colab_script_keepalive_and_exception_teardown(self):
        for overnight in (False, True):
            file = self.root / "job.json"
            with redirect_stdout(StringIO()):
                self.assertEqual(director_cli.main(["video-backend", "--level", "L3", "--out", str(file)] +
                                 (["--overnight-auto-teardown"] if overnight else [])), 0)
            job = json.loads(file.read_text(encoding="utf-8"))
            self.assertIs(job["auto_unassign"], overnight)
            self.assertEqual("runtime.unassign()" in job["colab_script"], overnight)
            namespace = {}
            exec(job["colab_script"], namespace)
            runtime = Mock()
            with patch.dict(sys.modules, {"google.colab": SimpleNamespace(runtime=runtime)}):
                with self.assertRaisesRegex(RuntimeError, "dispatch"):
                    namespace["run"](job, Mock(side_effect=RuntimeError("dispatch")))
            self.assertEqual(runtime.unassign.call_count, int(overnight))

    def test_private_data_only_and_path_confinement(self):
        path = self.root / "adapters.json"
        row = dict(id="synthetic_01", level="L1")
        doc = dict(schema_version=backend.SCHEMA, providers=[row])
        path.write_text(json.dumps(doc), encoding="utf-8")
        env = "FLOW_PRIVATE_PROVIDERS_JSON"
        with patch.dict(os.environ, {env: str(path)}):
            job = self.router.compile("L1", private_provider=row["id"])
            self.assertEqual(job["engines"], ["private:synthetic_01"])
            self.assertNotIn(str(path), json.dumps(job))
            with self.assertRaisesRegex(ValueError, "private_registry_is_read_only"):
                backend.write_package(path, job)
            self.assertEqual(json.loads(path.read_bytes()), doc)
            with self.assertRaises(ValueError):
                self.router.compile("L2", private_provider=row["id"])
            for payload in (dict(doc, url="local"), dict(doc, providers=[row, row]),
                            dict(doc, providers=[dict(row, command="echo")]),
                            dict(doc, providers=[dict(row, id="../escape")]),
                            dict(doc, providers=[dict(row, level="L4")])):
                path.write_text(json.dumps(payload), encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "invalid_private_providers"):
                    backend.load_private_providers()
            for text in ('{"providers":[],"providers":[]}', " " * 65537):
                path.write_text(text, encoding="utf-8")
                with self.assertRaises(ValueError):
                    backend.load_private_providers()
        path.write_text(json.dumps(doc), encoding="utf-8")
        with patch.dict(os.environ, {env: str(path)}):
            real_stamp = backend._stamp
            stamps = iter((real_stamp(path.lstat()), ("replaced",)))
            with patch.object(backend, "_stamp", side_effect=stamps), self.assertRaises(ValueError):
                backend.load_private_providers()
        (self.root / "nested").mkdir()
        for raw in ("relative.json", str(self.root / "nested" / ".." / path.name), str(path) + ":x.json"):
            with patch.dict(os.environ, {env: raw}), self.assertRaises(ValueError):
                backend.load_private_providers()
        os.link(path, self.root / "alias.json")
        with patch.dict(os.environ, {env: str(path)}), self.assertRaises(ValueError):
            backend.load_private_providers()
