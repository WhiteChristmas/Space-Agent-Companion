"""Compare mouth interiors with the lip patch and lower face in head space."""

from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_whale_smile import patch, samples
from whale_face39 import PARTS, head_object, vertex_ranges


def poses(keys):
    yield "rest", {}
    for key in list(keys)[1:]:
        yield "single", {key.name: 1.}
    yield from samples(keys)
    for vowel in ("EA_aa", "EA_ih", "EA_ou", "EA_ee", "EA_oh"):
        for step in range(1, 11):
            for smile in (0., .5, 1.):
                for blink in (0., 1.):
                    yield "vowels", {vowel: step/10, "EA_happy_mouth": smile, "EA_blink": blink}


def measure(pose_source=poses):
    mesh = head_object().data
    keys = mesh.shape_keys.key_blocks
    ids = dict(vertex_ranges())
    shapes = {}
    for label, _, material, _ in PARTS[:5]:
        selected = ids[label]
        if label == "cheek":
            selected = [i for i in selected if keys[0].data[i].co.z < 1.495]
        shapes[label] = patch(mesh, keys, selected, material)
    seen, collisions = {}, {}
    for group, weights in pose_source(keys):
        seen[group] = seen.get(group, 0)+1
        skin = {k: shapes[k](weights) for k in ("cheek", "smile")}
        for label in ("teeth", "tongue", "inner"):
            inside = shapes[label](weights)
            for part, tree in skin.items():
                if tree.overlap(inside):
                    name = f"{group}/{part}/{label}"
                    collisions[name] = collisions.get(name, 0)+1
    assert seen["single"] == 23 and seen["vowels"] == 300
    return dict(samples=sum(seen.values()), groups=seen, intersections=collisions)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run in a separate background Blender process")
    files = sys.argv[sys.argv.index("--")+1:]
    if not files:
        raise ValueError("Supply one or more local GLBs, last file is the candidate")
    for file in files:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(Path(file).resolve()))
        report = measure()
        print(file, report)
    assert not report["intersections"], report
