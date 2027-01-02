"""Check the lower teeth against the chin after importing a local portrait."""

from pathlib import Path
import sys

import bpy
from mathutils.bvhtree import BVHTree
import numpy as np


def patch(mesh, keys, selected, material):
    # Both patches move with the head. Work in head space and apply the same
    # combination of shape deltas before testing the two triangle surfaces.
    ids = sorted(selected)
    remap = {v: i for i, v in enumerate(ids)}
    faces = [tuple(remap[i] for i in p.vertices) for p in mesh.polygons
             if mesh.materials[p.material_index].name == material
             and all(i in remap for i in p.vertices)]
    assert faces and all(len(face) == 3 for face in faces)
    rest = np.array([keys[0].data[i].co for i in ids])
    deltas = {key.name: np.array([key.data[i].co for i in ids]) - rest for key in list(keys)[1:]}

    def tree(weights):
        points = rest.copy()
        for name, w in weights.items():
            if w:
                points += w * deltas[name]
        return BVHTree.FromPolygons(points.tolist(), faces, all_triangles=True)

    return tree


def samples(keys):
    for name in ("tailGreeting", "talk"):
        action = bpy.data.actions[name]
        bags = action.layers[0].strips[0].channelbags
        bag, = [b for b in bags if b.fcurves.find('key_blocks["EA_aa"].value')]
        curves = {k.name: bag.fcurves.find(k.path_from_id("value")) for k in list(keys)[1:]}
        assert len(curves) == 23 and all(curves.values())
        for key in curves["EA_aa"].keyframe_points:
            yield name, {k: fc.evaluate(key.co.x) for k, fc in curves.items()}
    for open_mouth in (0, .64, .85, 1):
        for smile in range(11):
            for blink in range(11):
                yield "combined", {"EA_aa": open_mouth, "EA_happy_mouth": smile/10, "EA_blink": blink/10}


def measure(keys, ids):
    mesh = keys[0].id_data.user
    lower = {i for i in ids if keys["EA_aa"].data[i].co.z < keys[0].data[i].co.z}
    assert len(lower) == 72
    chin = {i for i, v in enumerate(keys[0].data)
            if abs(v.co.x) < .044 and v.co.z < 1.434 and v.co.y < -.274}
    enamel = patch(mesh, keys, lower, "DeepSeek_Mouth_Teeth")
    skin = patch(mesh, keys, chin, "WhaleFace")
    counts = {}
    for name, weights in samples(keys):
        group = counts.setdefault(name, {"samples": 0, "contacts": 0})
        group["samples"] += 1
        if enamel(weights).overlap(skin(weights)):
            group["contacts"] += 1
    assert counts["combined"]["samples"] == 484
    assert all(counts[k]["samples"] > 0 for k in ("talk", "tailGreeting"))
    return counts


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run in a separate background Blender process")
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from whale_greeting import teeth

    models = sys.argv[sys.argv.index("--") + 1:]
    if not models:
        raise ValueError("Supply at least one local portrait file")
    for model in models:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(Path(model).resolve()))
        print(model, measure(*teeth()))
