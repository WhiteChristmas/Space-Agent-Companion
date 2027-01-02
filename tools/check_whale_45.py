"""Recheck V41–V45 geometry on the final GLBs, after per-device processing."""

import json
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import whale_apron42
import whale_fluke43
import whale_pinch41
import whale_portrait45
import whale_shape44
from whale_seated_views import seated_pose


def inspect(model):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(model.resolve()))
    seated_pose(bpy.context.scene)
    # The hand check temporarily replaces the seated action. Check the apron
    # and outlet afterwards to catch any leaked rig or shape key state.
    results = dict(v41=whale_pinch41.verify(), v42=whale_apron42.verify(),
                   v43=whale_fluke43.verify(), v44=whale_shape44.verify(),
                   v45=whale_portrait45.verify())
    # A disabled upper-lip pass is valid for a Blender study, but its
    # increased self-contacts must not slip into a delivery candidate.
    lip = results["v45"]["lipPairs"]
    for pose, maximum in dict(rest=12, greeting=5, full=12, gridPeak=14).items():
        assert lip[pose] <= maximum, (model, pose, lip)
    return results


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Use background Blender to avoid resetting an open scene")
    paths = sys.argv[sys.argv.index("--")+1:]
    if not paths:
        raise ValueError("Supply the desktop or headset V45 GLB, or both")
    for filename in paths:
        print(filename, json.dumps(inspect(Path(filename)), ensure_ascii=False))
