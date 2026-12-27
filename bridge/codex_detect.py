"""Unified read-only Codex CLI detection for bridge and desktop control center."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from typing import Callable, Mapping

VERSION_RE = re.compile(r"(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?)")
BINARY_NAMES = ("codex.exe", "codex.cmd", "codex.bat")
# Only probe explicit trusted CLI subpaths inside Store packages; never rglob caches
# and never pick the Electron GUI `app/Codex.exe`.
STORE_CLI_SUBPATHS = (
    Path("app") / "resources" / "codex.exe",
    Path("resources") / "codex.exe",
    Path("bin") / "codex.exe",
)


@dataclass(frozen=True)
class CodexCandidate:
    path: str
    version: str | None
    source: str
    valid: bool = True
    error: str | None = None

    def to_dict(self) -> dict[str, str | bool | None]:
        return {
            "path": self.path,
            "version": self.version,
            "source": self.source,
            "valid": self.valid,
            "error": self.error,
        }


@dataclass(frozen=True)
class CodexInfo:
    available: bool
    path: str | None
    version: str | None
    source: str
    candidates: list[CodexCandidate]
    warning: str | None = None
    error: str | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "available": self.available,
            "path": self.path,
            "version": self.version,
            "source": self.source,
            "candidates": [c.to_dict() for c in self.candidates],
            "warning": self.warning,
            "error": self.error,
        }


def _norm_key(raw: str) -> str:
    return os.path.normcase(os.path.abspath(raw))


def _default_store_package_roots() -> list[Path]:
    """Read-only lookup of installed `OpenAI.Codex_*` MSIX package roots via HKCU."""
    if sys.platform != "win32":
        return []
    try:
        import winreg
    except ImportError:
        return []
    subkey = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages"
    roots: list[Path] = []
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, subkey) as key:
            index = 0
            while True:
                try:
                    name = winreg.EnumKey(key, index)
                except OSError:
                    break
                index += 1
                if not name.startswith("OpenAI.Codex_"):
                    continue
                try:
                    with winreg.OpenKey(key, name) as pkg_key:
                        folder, _ = winreg.QueryValueEx(pkg_key, "PackageRootFolder")
                except OSError:
                    continue
                if isinstance(folder, str) and folder.strip():
                    roots.append(Path(folder.strip()))
    except OSError:
        return []
    # Prefer newest package name first when multiple versions are registered.
    roots.sort(key=lambda p: p.name, reverse=True)
    return roots


def _default_probe(binary: str) -> tuple[str | None, str | None]:
    """Only invoke `--version`; require exit code 0 and a parseable semver."""
    try:
        proc = subprocess.run(
            [binary, "--version"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=5,
            shell=False,
        )
    except subprocess.TimeoutExpired:
        return None, "检测超时"
    except PermissionError:
        return None, "无执行权限"
    except OSError:
        return None, "无法执行"

    if proc.returncode != 0:
        return None, f"退出码 {proc.returncode}"
    output = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
    if not output:
        return None, "输出为空"
    match = VERSION_RE.search(output)
    if not match:
        return None, "无法解析版本号"
    return match.group(1), None


def _default_probe_version(binary: str) -> str | None:
    version, _ = _default_probe(binary)
    return version


def _call_probe(probe: Callable[[str], object], binary: str) -> tuple[str | None, str | None]:
    raw = probe(binary)
    if isinstance(raw, tuple) and len(raw) == 2:
        version, err = raw
        if isinstance(version, str) and VERSION_RE.search(version):
            return VERSION_RE.search(version).group(1), None
        return None, err or "无法解析版本号"
    if isinstance(raw, str) and VERSION_RE.search(raw):
        return VERSION_RE.search(raw).group(1), None
    return None, "无法解析版本号" if raw else "版本检测失败"


def _add_candidate(
    raw_path: str | None,
    source: str,
    seen: set[str],
    out: list[tuple[str, str]],
) -> None:
    if not raw_path:
        return
    p = Path(raw_path)
    if not p.is_file():
        return
    key = _norm_key(str(p))
    if key in seen:
        return
    seen.add(key)
    out.append((str(p), source))


def _add_store_cli_paths(root: Path, seen: set[str], out: list[tuple[str, str]]) -> None:
    if not root.is_dir():
        return
    for rel in STORE_CLI_SUBPATHS:
        _add_candidate(str(root / rel), "store", seen, out)


def detect_codex(
    *,
    env: Mapping[str, str] | None = None,
    path_lookup: Callable[[str], str | None] | None = None,
    local_appdata: Path | None = None,
    appdata: Path | None = None,
    user_home: Path | None = None,
    store_package_roots: Callable[[], list[Path]] | None = None,
    run_version: Callable[[str], object] | None = None,
) -> CodexInfo:
    """Resolve installed Codex CLI candidates across env, PATH, Store, and npm."""
    environ = env if env is not None else os.environ
    lookup = path_lookup if path_lookup is not None else shutil.which
    probe = run_version if run_version is not None else _default_probe

    local_dir = local_appdata if local_appdata is not None else (
        Path(environ["LOCALAPPDATA"]) if environ.get("LOCALAPPDATA") else None
    )
    roaming_dir = appdata if appdata is not None else (
        Path(environ["APPDATA"]) if environ.get("APPDATA") else None
    )
    home_dir = user_home if user_home is not None else Path.home()

    # 1. Explicit CODEX_PATH override: never silently fall back if invalid.
    env_override = (environ.get("CODEX_PATH") or "").strip()
    if env_override:
        override_path = Path(env_override)
        if not override_path.is_file():
            reason = "CODEX_PATH 指向的文件不存在"
            return CodexInfo(
                available=False,
                path=env_override,
                version=None,
                source="env",
                candidates=[CodexCandidate(path=env_override, version=None, source="env", valid=False, error=reason)],
                warning=None,
                error=f"{reason}，请修正或清除环境变量 CODEX_PATH 后重新检测。",
            )
        version, err = _call_probe(probe, str(override_path))
        if not version:
            reason = err or "版本检测失败"
            return CodexInfo(
                available=False,
                path=str(override_path),
                version=None,
                source="env",
                candidates=[CodexCandidate(path=str(override_path), version=None, source="env", valid=False, error=reason)],
                warning=None,
                error=f"CODEX_PATH 指定的程序不可用（{reason}），请修正或清除该环境变量后重新检测。",
            )
        return CodexInfo(
            available=True,
            path=str(override_path),
            version=version,
            source="env",
            candidates=[CodexCandidate(path=str(override_path), version=version, source="env", valid=True, error=None)],
            warning=None,
            error=None,
        )

    seen: set[str] = set()
    raw_candidates: list[tuple[str, str]] = []

    # 2. Active PATH lookup + full PATH scan for multi-version visibility
    primary = lookup("codex")
    if primary:
        if Path(primary).is_file():
            _add_candidate(primary, "path", seen, raw_candidates)
        elif (
            env is None
            and local_appdata is None
            and appdata is None
            and user_home is None
            and store_package_roots is None
        ):
            key = _norm_key(primary)
            if key not in seen:
                seen.add(key)
                raw_candidates.append((primary, "path"))

    for entry in (environ.get("PATH") or "").split(os.pathsep):
        entry = entry.strip().strip('"')
        if not entry:
            continue
        folder = Path(entry)
        if not folder.is_dir():
            continue
        for name in BINARY_NAMES:
            _add_candidate(str(folder / name), "path", seen, raw_candidates)

    # 3. Microsoft Store / MSIX package roots (explicit trusted subpaths only)
    if store_package_roots is not None:
        roots = store_package_roots()
    elif env is None and local_appdata is None and appdata is None and user_home is None:
        roots = _default_store_package_roots()
    else:
        roots = []
    for pkg_root in roots:
        _add_store_cli_paths(Path(pkg_root), seen, raw_candidates)

    if local_dir is not None:
        _add_candidate(str(local_dir / "Microsoft" / "WindowsApps" / "codex.exe"), "store", seen, raw_candidates)
        packages_dir = local_dir / "Packages"
        if packages_dir.is_dir():
            for pkg in sorted(packages_dir.glob("OpenAI.Codex_*")):
                _add_store_cli_paths(pkg, seen, raw_candidates)

    # 4. Global npm locations
    if roaming_dir is not None:
        for name in ("codex.cmd", "codex.exe"):
            _add_candidate(str(roaming_dir / "npm" / name), "npm", seen, raw_candidates)
    if home_dir is not None:
        for name in ("codex.cmd", "codex.exe"):
            _add_candidate(str(home_dir / ".npm-global" / name), "npm", seen, raw_candidates)

    candidates: list[CodexCandidate] = []
    for path_str, src in raw_candidates:
        version, err = _call_probe(probe, path_str)
        candidates.append(CodexCandidate(path=path_str, version=version, source=src, valid=version is not None, error=err))

    if not candidates:
        return CodexInfo(
            available=False,
            path=None,
            version=None,
            source="missing",
            candidates=[],
            warning=None,
            error="未检测到 Codex CLI。请安装 Codex 或配置 CODEX_PATH 后重新检测；普通对话仍可正常使用。",
        )

    valid_candidates = [c for c in candidates if c.valid]
    if not valid_candidates:
        detail = "；".join(f"{c.path}（{c.error or '不可用'}）" for c in candidates[:3])
        return CodexInfo(
            available=False,
            path=None,
            version=None,
            source="missing",
            candidates=candidates,
            warning=None,
            error=f"找到 {len(candidates)} 个候选程序，但均未通过版本检测：{detail}。普通对话仍可正常使用。",
        )

    active = valid_candidates[0]
    skipped = [c for c in candidates if not c.valid]
    notes: list[str] = []
    if skipped:
        notes.append(f"已跳过 {len(skipped)} 个无效候选，改用 {active.path}。")
    if len(valid_candidates) > 1:
        notes.append(f"检测到 {len(valid_candidates)} 个可用 Codex 版本，当前优先使用 {active.path}。")
    warning = " ".join(notes) if notes else None
    return CodexInfo(
        available=True,
        path=active.path,
        version=active.version,
        source=active.source,
        candidates=candidates,
        warning=warning,
        error=None,
    )
