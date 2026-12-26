"""Check clean Windows and Android debug builds without running either client."""
import json
import os
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"box.usdz", "naiwa.glb", "naiwa-gaga.wav", "dragon.glb", "whale.glb"}
MODELS = {"avatar.glb": "naiwa.glb", "dragon.glb": "dragon.glb", "whale.glb": "whale.glb"}
UI = {*MODELS, "companion.png", "index.html", "app.js", "app.css"}
WINDOWS = {
    "VRCompanion.exe", "companion.ico", "WebView2Loader.dll",
    "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
    "Microsoft.Web.WebView2.Wpf.dll",
}
PRIVATE = re.compile(
    r"(^|/)(\.env(?:\..*)?|local\.properties|[^/]*\.(?:sqlite3?|db|bak|pem|pfx|jks|keystore|"
    r"jsonl|wav|flac|ogg|mp3|m4a|pcm|glb|usdz|safetensors|onnx))$", re.I
)


def original(name):
    return subprocess.check_output(["git", "cat-file", "blob", "HEAD:app/src/main/assets/" + name], cwd=ROOT)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_apk(path, assets):
    with ZipFile(path) as apk:
        names = apk.namelist()
        require(len(names) == len(set(names)), "Duplicate APK entries")
        expected = {"assets/" + name for name in assets}
        actual = {name for name in names if name.lower().startswith("assets/") and not name.endswith("/")}
        require(actual == expected, "Unexpected or missing APK assets")
        for name in names:
            require("\\" not in name and ".." not in name.split("/"), "Invalid APK path")
            if name not in expected:
                require(not PRIVATE.search(name), "Unexpected model, audio or private file outside APK assets")
        for name, data in assets.items():
            require(apk.read("assets/" + name) == data, f"APK differs from committed {name}")


def check_desktop(build, assets):
    # WebView2 downloads and generated compiler inputs are not runtime files.
    outputs = {p.name for p in build.iterdir()} - {"sdk", "sdk.zip", "Version.cs"}
    require(outputs == WINDOWS | {"ui"}, "Unexpected or missing desktop build entries")
    ui = build / "ui"
    require({p.name for p in ui.iterdir()} == UI, "Unexpected or missing desktop UI entries")
    for path in [*(build / name for name in WINDOWS), *ui.iterdir()]:
        require(path.is_file() and not path.is_symlink() and path.stat().st_size, "Invalid desktop runtime file")
    for dest, source in MODELS.items():
        require((ui / dest).read_bytes() == assets[source], f"Desktop {dest} differs from committed {source}")


def check_versions(package, file_version, gradle, desktop_version):
    app_id = re.search(r'applicationId\s*=\s*"([^"]+)"', gradle)[1]
    version = re.search(r'versionName\s*=\s*"([^"]+)"', gradle)[1]
    code = re.search(r'versionCode\s*=\s*(\d+)', gradle)[1]
    fields = dict(re.findall(r"(\w+)='([^']*)'", package))
    require(fields.get("name") == app_id and fields.get("versionCode") == code
            and fields.get("versionName") == version, "APK identity or version mismatch")
    require(desktop_version == version and file_version == version + ".0", "Windows version mismatch")
    return version, code


def main():
    sdk = os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT")
    require(sdk, "Set ANDROID_HOME to the Android SDK directory")
    candidates = [p for p in (Path(sdk) / "build-tools").glob("*/aapt.exe")
                  if re.fullmatch(r"\d+\.\d+\.\d+", p.parent.name)]
    require(candidates, "Android SDK build-tools with aapt.exe required")
    aapt = max(candidates, key=lambda p: tuple(map(int, p.parent.name.split("."))))
    apk = ROOT / "app/build/outputs/apk/debug/app-debug.apk"
    assets = {name: original(name) for name in ASSETS}
    check_apk(apk, assets)
    check_desktop(ROOT / "desktop/build", assets)
    manifest = subprocess.check_output([aapt, "dump", "badging", apk], encoding="utf-8", errors="replace")
    package = next(line for line in manifest.splitlines() if line.startswith("package:"))
    file_version = subprocess.check_output([
        "powershell.exe", "-NoProfile", "-Command",
        "(Get-Item -LiteralPath desktop/build/VRCompanion.exe).VersionInfo.FileVersion",
    ], cwd=ROOT, text=True).strip()
    version, code = check_versions(package, file_version, (ROOT / "app/build.gradle.kts").read_text("utf-8"),
                                   json.loads((ROOT / "desktop/package.json").read_text("utf-8"))["version"])
    print(f"Verified APK {version} ({code}), Windows {file_version}, {len(assets)} assets, {len(MODELS)} desktop models")


if __name__ == "__main__":
    main()
