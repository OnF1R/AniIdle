import unittest
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "android" / "app" / "src" / "main"
ANDROID_NS = "{http://schemas.android.com/apk/res/android}"


class AndroidContractTests(unittest.TestCase):
    def test_android_can_resolve_nested_assets_in_built_packages(self):
        packages = list((ROOT / "dist").glob("*.apk"))
        if not packages:
            self.skipTest("Build an APK to check its packaged asset paths")
        for package in packages:
            with self.subTest(package=package.name), zipfile.ZipFile(package) as archive:
                # On Windows ZipInfo.filename normalizes backslashes. Android reads the raw name.
                names = {entry.orig_filename for entry in archive.infolist()}
                self.assertIn("assets/content/index.json", names)
                self.assertIn("assets/content/assets/street.webp", names)
                self.assertFalse(any("\\" in name for name in names))

    def test_app_is_offline_and_portrait(self):
        manifest = ET.parse(ANDROID / "AndroidManifest.xml").getroot()
        permissions = {node.attrib[ANDROID_NS + "name"] for node in manifest.findall("uses-permission")}
        self.assertNotIn("android.permission.INTERNET", permissions)
        activity = manifest.find("application/activity")
        self.assertEqual("portrait", activity.attrib[ANDROID_NS + "screenOrientation"])

    def test_asset_origin_and_webview_lifecycle_are_explicit(self):
        activity = (ANDROID / "java" / "com" / "animeidle" / "game" / "MainActivity.java").read_text()
        self.assertIn("shouldInterceptRequest", activity)
        self.assertIn("appassets.androidplatform.net", activity)
        self.assertIn("onPause()", activity)
        self.assertIn("onResume()", activity)

    def test_game_entrypoint_is_packaged(self):
        self.assertTrue((ROOT / "web" / "index.html").is_file())
        build_script = (ROOT / "scripts" / "build-android.ps1").read_text()
        self.assertIn("--target=chrome70", build_script)
        self.assertIn("game.bundle.js", build_script)
        staged = ROOT / "android" / "build" / "apk-assets" / "index.html"
        if staged.exists():
            self.assertIn("Посёлок за туманом", staged.read_text(encoding="utf-8"))

    def test_save_chooser_accepts_openable_documents_from_file_providers(self):
        activity = (ANDROID / "java" / "com" / "animeidle" / "game" / "MainActivity.java").read_text()
        chooser = activity.split("onShowFileChooser", 1)[1].split("setContentView", 1)[0]
        self.assertIn("ACTION_OPEN_DOCUMENT", chooser)
        self.assertIn("CATEGORY_OPENABLE", chooser)
        self.assertIn('setType("*/*")', chooser)


if __name__ == "__main__":
    unittest.main()
