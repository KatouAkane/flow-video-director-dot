"""Wave 2.5 D1/D2 gate tests: Windows NTFS lstat/fstat st_ctime_ns trap & CSS theme hygiene."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _load_check_portable():
    spec = importlib.util.spec_from_file_location("flow_check_portable", ROOT / "scripts" / "check_portable.py")
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


class TestWave25HygieneGates(unittest.TestCase):
    def test_ntfs_ctime_scanner_catches_unguarded_cross_stat_and_allows_nt_guard(self):
        mod = _load_check_portable()
        buggy = (
            "import os\n"
            "def _identity(st): return (st.st_ino, st.st_mtime_ns, st.st_ctime_ns)\n"
            "def load(path, fd):\n"
            "    before = path.lstat()\n"
            "    opened = os.fstat(fd)\n"
            "    return _identity(before) == _identity(opened)\n"
        )
        safe = (
            "import os\n"
            "def _identity(st):\n"
            "    base = (st.st_ino, st.st_mtime_ns)\n"
            "    return base if os.name == 'nt' else base + (st.st_ctime_ns,)\n"
            "def load(path, fd):\n"
            "    before = path.lstat()\n"
            "    opened = os.fstat(fd)\n"
            "    return _identity(before) == _identity(opened)\n"
        )
        self.assertTrue(mod.find_ntfs_stat_ctime_violations(buggy, "buggy.py"))
        self.assertEqual(mod.find_ntfs_stat_ctime_violations(safe, "safe.py"), [])

    def test_css_scanner_catches_light_white_yellow_and_unsynced_transition(self):
        mod = _load_check_portable()
        bad_css = (
            ".panel-btn { background: var(--panel); color: #fff; }\n"
            ".hint { color: #fde68a; }\n"
            ".chip { background: var(--panel); color: var(--text); transition: background 140ms ease; }\n"
        )
        hits = mod.find_css_theme_violations(bad_css, "bad.css")
        self.assertEqual(len(hits), 3)
        styles_dir = ROOT / "skills/flow-director/studio_web/src/styles"
        for css_file in sorted(styles_dir.glob("*.css")):
            self.assertEqual(
                mod.find_css_theme_violations(css_file.read_text(encoding="utf-8"), css_file.name),
                [],
            )


if __name__ == "__main__":
    unittest.main()
