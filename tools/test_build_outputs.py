"""Negative checks use only temporary stand-ins, never personal build files."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from check_build_outputs import ASSETS, MODELS, UI, WINDOWS, check_apk, check_desktop, check_versions


class BuildOutputTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.assets = {name: name.encode() for name in ASSETS}

    def test_apk_blocks_unlisted_and_replaced_assets(self):
        apk = self.root / "sample.apk"
        expected = {"assets/" + name: content for name, content in self.assets.items()}
        for name in ("assets/dragon-portrait.glb", "assets/whale.glb", "assets/.env",
                     "res/raw/reference.wav", "private/history.sqlite3", "res/raw/key.pem"):
            with self.subTest(name=name):
                with ZipFile(apk, "w") as archive:
                    for entry, content in (expected | {name: b"unexpected"}).items():
                        archive.writestr(entry, content)
                with self.assertRaises(ValueError):
                    check_apk(apk, self.assets)

    def test_desktop_checks_contents_after_model_rename(self):
        ui = self.root / "ui"
        ui.mkdir()
        for name in WINDOWS:
            (self.root / name).write_bytes(b"file")
        for name in UI:
            (ui / name).write_bytes(self.assets[MODELS[name]] if name in MODELS else b"file")
        check_desktop(self.root, self.assets)
        (ui / "dragon.glb").write_bytes(b"local portrait")
        with self.assertRaisesRegex(ValueError, "dragon.glb"):
            check_desktop(self.root, self.assets)
        (ui / "dragon.glb").write_bytes(self.assets["dragon.glb"])
        (ui / ".env").touch()
        with self.assertRaises(ValueError):
            check_desktop(self.root, self.assets)

    def test_binary_versions_must_match_source(self):
        gradle = 'applicationId = "demo" versionName = "1.2.3" versionCode = 45'
        package = "package: name='demo' versionName='1.2.3' versionCode='45'"
        self.assertEqual(("1.2.3", "45"), check_versions(package, "1.2.3.0", gradle, "1.2.3"))
        for manifest, version in ((package.replace("45", "46"), "1.2.3.0"),
                                  (package.replace("demo", "other"), "1.2.3.0"),
                                  (package, "1.2.2.0")):
            with self.assertRaises(ValueError):
                check_versions(manifest, version, gradle, "1.2.3")


if __name__ == "__main__":
    unittest.main()
