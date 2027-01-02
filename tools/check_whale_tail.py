"""Audit tail contacts in an isolated Blender process using the exported GLB actions."""

import json
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_drape import imported_skirt
from whale_tail_clearance import KEY

CONTROLS = {"jawLevel", "blinkLevel", "gazeLevel", "gazePitch"}


def fluke_faces(mesh):
    """Join UV duplicates before separating the shaft and the two fins."""
    coords = np.array([v.co[:] for v in mesh.vertices])
    keys = np.unique(coords.round(5), axis=0, return_inverse=True)[1].reshape(-1)
    parents = np.arange(len(coords))

    def root(i):
        while i != parents[i]:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    for e in mesh.edges:
        a, b = e.vertices
        parents[root(keys[a])] = root(keys[b])
    groups = np.array([root(keys[f.vertices[0]]) for f in mesh.polygons])
    # Anchor the classification at the base rather than assuming face order.
    shaft = root(keys[coords[:, 1].argmin()])
    assert len(set(groups)) == 3 and (groups == shaft).sum() > len(groups) // 2
    return groups != shaft


def surface(obj):
    faces = [f.vertices[:] for f in obj.data.polygons]
    xyz = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)

    def tree(graph):
        posed = obj.evaluated_get(graph)
        assert posed.matrix_world.is_identity
        posed.data.vertices.foreach_get("co", xyz)
        return BVHTree.FromPolygons(xyz.reshape(-1, 3).tolist(), faces, all_triangles=True)

    return tree


def check_actions(names=None):
    scene = bpy.context.scene
    assert scene.render.fps / scene.render.fps_base == 24
    skirt = imported_skirt()
    tail, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and KEY in o.data.shape_keys.key_blocks]
    rig = tail.find_armature()
    assert rig == skirt.find_armature()
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    anim.use_nla = False
    layers = [obj.data.shape_keys for obj in (tail, skirt)]
    fin = fluke_faces(tail.data)
    height = np.array([f.center.z for f in skirt.data.polygons])
    material = np.array([f.material_index for f in skirt.data.polygons])
    dress, whale = surface(skirt), surface(tail)
    obstacles = [surface(bpy.data.objects[name]) for name in (
        "Hair", "Spring_61_ribbon_left_loop", "Spring_62_ribbon_right_loop",
        "Spring_63_ribbon_left_tail", "Spring_64_ribbon_right_tail",
    )]
    clips = {}
    for action in bpy.data.actions:
        if action.name in CONTROLS or (names is not None and action.name not in names):
            continue
        # A preceding seated sample can leave unkeyed skirt bones rotated.
        # Return the outgoing action to its start, then restore all rest axes.
        scene.frame_set(0)
        anim.action = None
        for bone in rig.pose.bones:
            bone.matrix_basis = Matrix.Identity(4)
        anim.action = action
        anim.action_slot = action.slots[slot]
        seated = action.name == "sitSeiza"
        for layer in layers:
            motion = layer.animation_data
            motion.use_nla = False
            motion.action = action if seated else None
            if seated:
                motion.action_slot = action.slots["KE" + layer.name]
            else:
                for key in list(layer.key_blocks)[1:]:
                    key.value = 0
        start, end = action.frame_range
        assert start == 0 and end > 0
        frames = list(np.arange(0, end, 0.5 if seated or action.name == "bow" else 1.0)) + [end]
        stats = dict(samples=len(frames), lowerFrames=[], flukeFrames=[], detachedFrames=[])
        if action.name == "bow":
            stats["obstacleFrames"] = []
        for frame in frames:
            scene.frame_set(int(frame), subframe=float(frame % 1))
            graph = bpy.context.evaluated_depsgraph_get()
            posed = whale(graph)
            if action.name == "bow" and any(t(graph).overlap(posed) for t in obstacles):
                stats["obstacleFrames"].append(float(frame))
            pairs = dress(graph).overlap(posed)
            if not pairs:
                stats["detachedFrames"].append(float(frame))
                continue
            cloth, shaft = np.array(pairs).T
            lowest = float(height[cloth].min()) * 1000
            if lowest < 500:
                stats["lowerFrames"].append(float(frame))
            if fin[shaft].any():
                stats["flukeFrames"].append(float(frame))
            row = dict(frame=float(frame), pairs=len(pairs), outer=int((material[cloth] == 0).sum()),
                       lining=int((material[cloth] == 1).sum()), lowestRestCenterMm=round(lowest, 3))
            if "peak" not in stats or row["pairs"] > stats["peak"]["pairs"]:
                stats["peak"] = row
            if "lowest" not in stats or row["lowestRestCenterMm"] < stats["lowest"]["lowestRestCenterMm"]:
                stats["lowest"] = row
            if seated and frame == 120:
                stats["midpoint"] = row
        clips[action.name] = stats
    return clips


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run in background Blender with --factory-startup")
    version, target = sys.argv[sys.argv.index("--") + 1:]
    assert version in ("v30.2", "v30.3", "v30.31")
    model = {"desktop": "whale-desktop.glb", "headset": "whale-portrait.glb"}[target]
    folder = Path(__file__).resolve().parents[1] / "build/portraits" / version / target
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(folder / model))
    data = check_actions()
    assert len(data) == 44 and data["sitSeiza"]["samples"] == 481
    (folder / "tail-contacts.json").write_text(json.dumps(data, indent=2), encoding="utf8")
    for key in ("flukeFrames", "lowerFrames", "detachedFrames"):
        print(key, {k: len(v[key]) for k, v in data.items() if v[key]})
    print("samples", sum(item["samples"] for item in data.values()))
    assert not any(v["flukeFrames"] or v["detachedFrames"] for v in data.values())
    assert not data["sitSeiza"]["lowerFrames"]
    if version in ("v30.3", "v30.31"):
        assert not data["bow"]["lowerFrames"] and not data["bow"]["obstacleFrames"]
