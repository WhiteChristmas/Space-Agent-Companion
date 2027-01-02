"""Settle the rear ruffles and lining without changing the standing silhouette."""

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from whale_drape import END, KEY, SETTLED, imported_skirt, sculpt, smooth


def settle_rear(points):
    # Blender +Y faces the back. Fade across the side panels, below the waist.
    # A positive slope keeps the scallops ordered instead of flattening the lace.
    x, y, z = points.T
    rear = smooth((y + 0.24) / 0.20)
    # Keep the volume over the heels. The centre of the seated ring is
    # 277 mm forward of the root. Its outer 205 mm take the extra drop.
    outside = smooth((np.hypot(x, y + 0.277) - 0.355) / 0.205)
    lower = 1 - smooth((z - 0.055) / 0.19)
    target = points.copy()
    target[:, 2] -= 0.50 * rear * lower * outside * (z - 0.004)
    return target


def fit():
    sculpt(settle_rear, constrain=True)


def bake(src):
    # whale_drape.bake already writes both pieces to the existing shape key.
    skirt = next(n for n in src.doc["nodes"] if n["name"] == "Spring_59_skirt")
    targets = src.doc["meshes"][skirt["mesh"]]["extras"]["targetNames"]
    assert targets in ([KEY], [KEY, "ApronEase"])


def rear_coverage(tree):
    # Stop at the seated centreline. Neither the legs nor the front apron
    # should hide holes when measuring the two rear layers.
    rays = misses = high = 0
    for x in range(-300, 301, 4):
        for z in range(5, 141, 2):
            rays += 1
            if tree.ray_cast((x / 1000, 0.6, z / 1000), (0, -1, 0), 0.877)[0] is None:
                misses += 1
                high += int(z >= 25)
    return dict(rays=rays, misses=misses, above25mm=high)


def verify():
    scene = bpy.context.scene
    skirt = imported_skirt()
    assert skirt.find_armature().animation_data.action.name == "sitSeiza"
    faces = [p.vertices[:] for p in skirt.data.polygons]
    body, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and "KneeFold" in o.data.shape_keys.key_blocks]
    shoes = [p.vertices[:] for p in body.data.polygons if p.material_index == 1]
    assert shoes and body.material_slots[1].material.name == "Material_lower_body"
    coverage = {}
    for half in range(2 * END + 1):
        frame = half / 2
        scene.frame_set(half // 2, subframe=(half % 2) * 0.5)
        graph = bpy.context.evaluated_depsgraph_get()
        mesh = skirt.evaluated_get(graph).data
        tree = BVHTree.FromPolygons([v.co[:] for v in mesh.vertices], faces, all_triangles=True)
        posed = body.evaluated_get(graph).data
        heels = BVHTree.FromPolygons([v.co[:] for v in posed.vertices], shoes, all_triangles=True)
        assert not tree.overlap(heels), ("shoe through rear skirt", frame)
        if frame not in (SETTLED, 92, END // 2, 148, END - SETTLED):
            continue
        sample = rear_coverage(tree)
        assert sample["misses"] <= 1350 and sample["above25mm"] <= 520, (frame, sample)
        coverage[str(int(frame))] = sample
    scene.frame_set(END // 2)
    return dict(samples=2 * END + 1, shoeHits=0, coverage=coverage)
