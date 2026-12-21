"""Held cels, optical layers, real and fault-injected image2pipe."""
from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image, ImageDraw

from support import director_cli
from scripts import satsuei_kitchen as kitchen, pack_renderer

OFF = dict.fromkeys(kitchen.DEFAULTS, 0)


def scene(size):
    w, h = size
    bg = Image.new("RGB", size, (23, 81, 145))
    ImageDraw.Draw(bg).rectangle((0, h//3, w//2, h), fill=(180, 110, 64))
    cels = []
    for dx in (0, w//8, w//4):
        cel = Image.new("RGBA", size)
        d = ImageDraw.Draw(cel)
        d.ellipse((w//6+dx, h//4, w//2+dx, 3*h//4), fill=(145, 35, 22, 255))
        d.ellipse((w//4+dx, h//3, w//3+dx, h//2), fill="white")
        cels.append(cel)
    return bg, cels


class Satsuei(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.bg, self.cels = scene((96, 64))

    def frames(self, seed=13, **settings):
        return [f.tobytes() for f in kitchen.iter_frames(self.bg, self.cels, seed=seed, settings=settings)]

    def test_twelves_at_twenty_four_and_continuous_camera(self):
        held = self.frames(**OFF)
        self.assertEqual(len(set(held)), 3)
        for i, frame in enumerate(held):
            expected = Image.alpha_composite(self.bg.convert("RGBA"), self.cels[i//2]).convert("RGB")
            self.assertEqual(frame, expected.tobytes())
        self.assertEqual(len(set(self.frames(**(OFF | dict(pan_x=.08, zoom=.08))))), 6)
        self.assertNotEqual(*self.frames(**(OFF | dict(bloom=.4, light_change=.7)))[:2])

    def test_five_layers_and_seed_replay(self):
        clean = self.frames(**OFF)
        for layer in ("bloom", "atmosphere", "light_wrap", "grain", "filmic"):
            with self.subTest(layer=layer):
                self.assertNotEqual(self.frames(**(OFF | {layer: .6})), clean)
        self.assertNotEqual(self.frames(aberration_px=0), self.frames(aberration_px=1.5))
        self.assertEqual(self.frames(), self.frames())
        self.assertNotEqual(self.frames(), self.frames(seed=42))
        self.assertEqual(self.frames(grain=0), self.frames(seed=99, grain=0))
        for bad in (1.5001, True, float("nan"), -1):
            with self.assertRaises(ValueError):
                self.frames(aberration_px=bad)

    def test_cli_png_sequence_no_tools_or_partial_writes(self):
        bg, cel = self.root / "bg.png", self.root / "cel.png"
        self.bg.save(bg)
        self.cels[0].save(cel)
        out = self.root / "frames"
        with redirect_stdout(StringIO()), patch.object(kitchen.fast_assembler, "resolve_tool", side_effect=AssertionError):
            self.assertEqual(director_cli.main(["satsuei", "--background", str(bg), "--characters",
                                               str(cel), "--out", str(out)]), 0)
        self.assertEqual(len(list(out.glob("*.png"))), 2)
        with Image.open(out / "000000.png") as frame:
            self.assertEqual(frame.tobytes(), next(kitchen.iter_frames(self.bg, [self.cels[0]])).tobytes())
        with self.assertRaises(ValueError):
            kitchen.render(self.bg, [self.cels[0], Image.new("RGBA", (5, 7))], self.root / "bad")
        self.assertFalse((self.root / "bad").exists())

    def test_nvenc_loss_replays_from_zero_and_fatal_failure_preserves_existing_movie(self):
        movie = self.root / "render.mp4"
        codecs, first = [], []

        def run(cmd, images, **kwargs):
            self.assertIn("image2pipe", cmd)
            self.assertIn("yuv420p", cmd)
            self.assertEqual(cmd[cmd.index("-framerate")+1], "24")
            codecs.append(cmd[cmd.index("-i") + 3])
            first.append(next(images))
            Path(cmd[-1]).write_bytes(b"fixture")
            if len(first) == 1:
                return 1, b"[h264_nvenc @ 0x123] No capable devices found", BrokenPipeError()
            self.assertEqual(len(list(images)), 5)
            return 0, b"", None

        with patch.object(kitchen.fast_assembler, "resolve_tool", return_value="ffmpeg"), \
             patch.object(pack_renderer, "_probe_encoder", return_value="h264_nvenc"), \
             patch.object(pack_renderer, "_run_ffmpeg", side_effect=run):
            result = kitchen.render(self.bg, self.cels, movie)
        self.assertEqual((codecs, result["codec"]), (["h264_nvenc", "libx264"], "libx264"))
        self.assertEqual(first[0], first[1])
        with patch.object(kitchen.fast_assembler, "resolve_tool", return_value="ffmpeg"), \
             patch.object(pack_renderer, "_probe_encoder", return_value="libx264"), \
             patch.object(pack_renderer, "_run_ffmpeg", return_value=(1, b"disk failure", None)), \
             self.assertRaises(subprocess.CalledProcessError):
            kitchen.render(self.bg, self.cels, movie)
        self.assertEqual(movie.read_bytes(), b"fixture")
        self.assertEqual(list(self.root.iterdir()), [movie])

    def test_stalled_pipe_killed_and_reaped(self):
        child = []
        launch = subprocess.Popen

        def spawn(*args, **kwargs):
            child.append(launch(*args, **kwargs))
            return child[-1]

        cmd = [sys.executable, "-B", "-c", "import time; time.sleep(15)"]
        with patch.object(subprocess, "Popen", side_effect=spawn), self.assertRaises(subprocess.TimeoutExpired):
            pack_renderer._run_ffmpeg(cmd, [bytes(4*1024**2)], timeout=.5)
        self.assertIsNotNone(child[0].poll())
        self.assertTrue(child[0].stdin.closed and child[0].stderr.closed)

    def test_real_mp4_full_decode_when_ffmpeg_installed(self):
        try:
            ffmpeg = kitchen.fast_assembler.resolve_tool("ffmpeg")
        except FileNotFoundError:
            with self.assertRaises(FileNotFoundError):
                kitchen.render(self.bg, self.cels, self.root / "missing.mp4")
            return
        movie = self.root / "actual.mp4"
        bg, cels = scene((640, 360))
        receipt = kitchen.render(bg, cels, movie, seed=33)
        self.assertIn(receipt["codec"], ("h264_nvenc", "libx264"))
        proc = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-xerror", "-i", str(movie),
            "-vf", "showinfo", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"],
            capture_output=True, check=True, timeout=30)
        log = proc.stderr.decode(errors="replace")
        self.assertRegex(log, r"Video: h264[^\n]*yuv420p[^\n]*24 fps")
        self.assertNotIn("Audio:", log)
        self.assertEqual([int(n) for n in re.findall(r"showinfo[^\n]*\bn:\s*(\d+)", log)], list(range(6)))
        frames = np.frombuffer(proc.stdout, np.uint8).reshape((6, 360, 640, 3))
        for actual, expected in zip(frames, kitchen.iter_frames(bg, cels, seed=33), strict=True):
            self.assertLess(np.mean(np.abs(actual.astype(float) - expected)), 6)
        print(json.dumps(receipt | {"output": movie.name, "bytes": movie.stat().st_size}))

    def test_dual_a1_presets_bloom_thresholds_and_cli_override(self):
        self.assertEqual(kitchen.PRESETS["daylight_classroom"]["bloom_threshold"], 0.91)
        self.assertEqual(kitchen.PRESETS["golden_backlight"]["bloom_threshold"], 0.80)
        # Bright uniform patch (luma ~0.85): default 0.68 blooms it; daylight_classroom (0.91) has zero halo.
        dark_bg = Image.new("RGB", (64, 64), (10, 10, 10))
        shirt = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        ImageDraw.Draw(shirt).rectangle((20, 20, 44, 44), fill=(217, 217, 217, 255))
        no_bloom = next(kitchen.iter_frames(dark_bg, [shirt], settings=OFF | dict(bloom=0, bloom_threshold=.91)))
        daylight = next(kitchen.iter_frames(dark_bg, [shirt], settings=OFF | dict(bloom=.5, bloom_threshold=.91)))
        legacy68 = next(kitchen.iter_frames(dark_bg, [shirt], settings=OFF | dict(bloom=.5, bloom_threshold=.68)))
        self.assertEqual(daylight.tobytes(), no_bloom.tobytes())
        self.assertGreater(float(legacy68[18, 32, 0]), float(daylight[18, 32, 0]))
        # Golden backlight (0.80) blooms 0.85 highlights while daylight_classroom (0.91) suppresses halo.
        golden = next(kitchen.iter_frames(dark_bg, [shirt], settings=OFF | dict(bloom=.5, bloom_threshold=.80)))
        self.assertGreater(float(golden[18, 32, 0]), float(daylight[18, 32, 0]))
        # Preset + settings override + CLI --preset
        opts = kitchen._options({"bloom": 0.15}, preset="daylight_classroom")
        self.assertEqual((opts["bloom"], opts["bloom_threshold"]), (0.15, 0.91))
        with self.assertRaises(ValueError):
            kitchen._options(None, preset="unknown_preset")
        with self.assertRaises(ValueError):
            kitchen._options({"bloom_threshold": 1.0})
        bg_p, cel_p = self.root / "bg_p.png", self.root / "cel_p.png"
        self.bg.save(bg_p)
        self.cels[0].save(cel_p)
        out = self.root / "frames_daylight"
        buf = StringIO()
        with redirect_stdout(buf), patch.object(kitchen.fast_assembler, "resolve_tool", side_effect=AssertionError):
            self.assertEqual(director_cli.main([
                "satsuei", "--background", str(bg_p), "--characters", str(cel_p),
                "--preset", "daylight_classroom", "--out", str(out),
            ]), 0)
        self.assertEqual(json.loads(buf.getvalue())["preset"], "daylight_classroom")
        with Image.open(out / "000000.png") as frame:
            self.assertEqual(frame.tobytes(), next(kitchen.iter_frames(self.bg, [self.cels[0]], preset="daylight_classroom")).tobytes())
