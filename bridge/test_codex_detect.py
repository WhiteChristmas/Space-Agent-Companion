"""Unit tests for unified read-only Codex CLI detection (usability 01-02)."""

from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import codex_detect
from codex_detect import detect_codex


class CodexDetectTests(unittest.TestCase):
    def test_detects_missing_codex(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            info = detect_codex(
                env={"PATH": str(root)},
                path_lookup=lambda _name: None,
                local_appdata=root / "local",
                appdata=root / "roaming",
                user_home=root / "home",
                store_package_roots=lambda: [],
                run_version=lambda _p: self.fail("Should not probe when missing"),
            )
            self.assertFalse(info.available)
            self.assertIsNone(info.path)
            self.assertEqual("missing", info.source)
            self.assertEqual([], info.candidates)
            self.assertIsNone(info.warning)
            self.assertTrue(info.error)
            self.assertIn("普通对话", info.error)

    def test_detects_path_store_npm_deduplicates_and_warns_on_multiple_versions(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            store_dir = root / "local" / "Microsoft" / "WindowsApps"
            pkg_dir = root / "local" / "Packages" / "OpenAI.Codex_abc" / "app" / "resources"
            cache_dir = root / "local" / "Packages" / "OpenAI.Codex_abc" / "cache"
            gui_dir = root / "local" / "Packages" / "OpenAI.Codex_abc" / "app"
            npm_dir = root / "roaming" / "npm"
            for d in (bin_dir, store_dir, pkg_dir, cache_dir, gui_dir, npm_dir):
                d.mkdir(parents=True, exist_ok=True)
            path_bin = bin_dir / "codex.exe"
            store_bin = store_dir / "codex.exe"
            pkg_bin = pkg_dir / "codex.exe"
            cache_bin = cache_dir / "codex.exe"
            gui_bin = gui_dir / "Codex.exe"
            npm_bin = npm_dir / "codex.cmd"
            for f in (path_bin, store_bin, pkg_bin, cache_bin, gui_bin, npm_bin):
                f.write_bytes(b"")

            probed = []
            versions = {
                str(path_bin): ("0.42.0", None),
                str(store_bin): ("0.41.0", None),
                str(pkg_bin): ("0.41.0", None),
                str(npm_bin): ("0.40.0", None),
            }

            def fake_probe(binary: str):
                probed.append(binary)
                return versions[binary]

            info = detect_codex(
                env={"PATH": f"{bin_dir}{os.pathsep}{bin_dir}"},
                path_lookup=lambda _name: str(path_bin),
                local_appdata=root / "local",
                appdata=root / "roaming",
                user_home=root / "home",
                store_package_roots=lambda: [],
                run_version=fake_probe,
            )
            self.assertTrue(info.available)
            self.assertEqual(str(path_bin), info.path)
            self.assertEqual("0.42.0", info.version)
            self.assertEqual("path", info.source)
            self.assertEqual(4, len(info.candidates))
            self.assertNotIn(str(cache_bin), probed)
            self.assertNotIn(str(gui_bin), probed)
            self.assertEqual(len(info.candidates), len(probed))
            self.assertIsNotNone(info.warning)
            self.assertIn("4", info.warning)

    def test_windows_store_package_root_only_install(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pkg_root = root / "WindowsApps" / "OpenAI.Codex_26.1218.6710.0_x64__abc"
            cli_dir = pkg_root / "app" / "resources"
            cache_dir = pkg_root / "cache"
            cli_dir.mkdir(parents=True)
            cache_dir.mkdir(parents=True)
            cli_bin = cli_dir / "codex.exe"
            gui_bin = pkg_root / "app" / "Codex.exe"
            cache_bin = cache_dir / "codex.exe"
            for f in (cli_bin, gui_bin, cache_bin):
                f.write_bytes(b"")

            probed = []
            info = detect_codex(
                env={"PATH": str(root / "empty")},
                path_lookup=lambda _name: None,
                local_appdata=root / "local",
                appdata=root / "roaming",
                user_home=root / "home",
                store_package_roots=lambda: [pkg_root],
                run_version=lambda p: (probed.append(p), ("0.180.0-alpha.5.1", None))[1],
            )
            self.assertTrue(info.available)
            self.assertEqual("store", info.source)
            self.assertEqual(str(cli_bin), info.path)
            self.assertEqual("0.180.0-alpha.5.1", info.version)
            self.assertEqual([str(cli_bin)], probed)
            self.assertIsNone(info.warning)

    def test_auto_discovery_skips_invalid_first_candidate_and_uses_next_valid(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            npm_dir = root / "roaming" / "npm"
            bin_dir.mkdir(parents=True)
            npm_dir.mkdir(parents=True)
            bad_bin = bin_dir / "codex.exe"
            good_bin = npm_dir / "codex.cmd"
            bad_bin.write_bytes(b"")
            good_bin.write_bytes(b"")

            info = detect_codex(
                env={"PATH": str(bin_dir)},
                path_lookup=lambda _name: str(bad_bin),
                local_appdata=root / "local",
                appdata=root / "roaming",
                user_home=root / "home",
                store_package_roots=lambda: [],
                run_version=lambda p: (None, "退出码 1") if p == str(bad_bin) else ("0.99.0", None),
            )
            self.assertTrue(info.available)
            self.assertEqual(str(good_bin), info.path)
            self.assertEqual("npm", info.source)
            self.assertEqual("0.99.0", info.version)
            self.assertFalse(info.candidates[0].valid)
            self.assertTrue(info.candidates[1].valid)
            self.assertIn("跳过 1 个无效候选", info.warning)

    def test_explicit_codex_path_invalid_never_falls_back(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bad_override = root / "custom" / "codex.exe"
            bad_override.parent.mkdir(parents=True)
            bad_override.write_bytes(b"")
            valid_dir = root / "bin"
            valid_dir.mkdir(parents=True)
            valid_bin = valid_dir / "codex.exe"
            valid_bin.write_bytes(b"")

            info = detect_codex(
                env={"CODEX_PATH": str(bad_override), "PATH": str(valid_dir)},
                path_lookup=lambda _name: str(valid_bin),
                local_appdata=root / "local",
                appdata=root / "roaming",
                user_home=root / "home",
                store_package_roots=lambda: [],
                run_version=lambda p: (None, "无执行权限") if p == str(bad_override) else ("1.0.0", None),
            )
            self.assertFalse(info.available)
            self.assertEqual("env", info.source)
            self.assertEqual(str(bad_override), info.path)
            self.assertIsNone(info.version)
            self.assertIn("CODEX_PATH", info.error)

            # Missing file pointed by CODEX_PATH also refuses fallback.
            missing = detect_codex(
                env={"CODEX_PATH": str(root / "missing.exe"), "PATH": str(valid_dir)},
                path_lookup=lambda _name: str(valid_bin),
                local_appdata=root / "local",
                appdata=root / "roaming",
                user_home=root / "home",
                store_package_roots=lambda: [],
                run_version=lambda _p: ("1.0.0", None),
            )
            self.assertFalse(missing.available)
            self.assertEqual("env", missing.source)
            self.assertIn("CODEX_PATH", missing.error)

    def test_env_override_takes_priority(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            custom = root / "custom" / "codex.exe"
            custom.parent.mkdir(parents=True)
            custom.write_bytes(b"")
            other = root / "bin" / "codex.exe"
            other.parent.mkdir(parents=True)
            other.write_bytes(b"")

            info = detect_codex(
                env={"CODEX_PATH": str(custom), "PATH": str(other.parent)},
                path_lookup=lambda _name: str(other),
                local_appdata=root / "local",
                appdata=root / "roaming",
                user_home=root / "home",
                store_package_roots=lambda: [],
                run_version=lambda p: ("1.0.0", None) if p == str(custom) else ("0.9.0", None),
            )
            self.assertTrue(info.available)
            self.assertEqual("env", info.source)
            self.assertEqual(str(custom), info.path)
            self.assertEqual("1.0.0", info.version)
            self.assertEqual(1, len(info.candidates))

    def test_default_probe_matrix_rejects_errors_and_accepts_only_valid_semver(self):
        cases = [
            (subprocess.TimeoutExpired(["codex", "--version"], 5), None, "检测超时"),
            (PermissionError("denied"), None, "无执行权限"),
            (MagicMock(returncode=1, stdout="codex-cli 0.44.0\n", stderr="error"), None, "退出码 1"),
            (MagicMock(returncode=0, stdout="", stderr=""), None, "输出为空"),
            (MagicMock(returncode=0, stdout="fatal error: not logged in\n", stderr=""), None, "无法解析版本号"),
            (MagicMock(returncode=0, stdout="codex-cli 0.44.0\n", stderr=""), "0.44.0", None),
        ]
        for effect, expected_ver, expected_err in cases:
            if isinstance(effect, Exception):
                ctx = patch("codex_detect.subprocess.run", side_effect=effect)
            else:
                ctx = patch("codex_detect.subprocess.run", return_value=effect)
            with ctx as run_mock:
                ver, err = codex_detect._default_probe("C:\\bin\\codex.exe")
                self.assertEqual(expected_ver, ver)
                self.assertEqual(expected_err, err)
                self.assertEqual(["C:\\bin\\codex.exe", "--version"], run_mock.call_args.args[0])
                self.assertNotIn("exec", run_mock.call_args.args[0])


if __name__ == "__main__":
    unittest.main()
