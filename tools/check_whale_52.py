"""Recheck delivered greeting poses after desktop and headset processing."""

import json
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_whale_50 import inspect as inspect_base
import whale_grip52
import whale_proportions54


def inspect(model, version):
    report = inspect_base(model, head_scale=whale_proportions54.SIZE if version == "--v54" else 1.0)
    report["v52"] = whale_grip52.verify()
    if version in {"--v53", "--v54"}:
        import whale_cloth53

        report["v53"] = whale_cloth53.verify()
    if version == "--v54":
        report["v54"] = whale_proportions54.verify()
    return report


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Use a separate background Blender process")
    args = sys.argv[sys.argv.index("--") + 1:]
    if len(args) < 2 or args[0] not in {"--v52", "--v53", "--v54"}:
        raise ValueError("Supply --v52, --v53 or --v54 and at least one standard GLB")
    for path in args[1:]:
        print(path, json.dumps(inspect(Path(path), args[0]), ensure_ascii=False))
