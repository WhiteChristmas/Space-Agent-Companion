"""Lift the whale tail clear of the lower skirt and steer it between the ribbons."""

from math import radians

import bpy
import numpy as np
from mathutils import Euler, Quaternion
from mathutils.bvhtree import BVHTree

from whale_contacts import append_float
from whale_drape import END, imported_skirt, smooth
from whale_joints import weight_map
from whale_tailor import rotate_normals

KEY = "TailLift"
TAIL = "Spring_60_whale_tail"
RISE = 54
LIFT = {
    "DS_whale_tail_01": (27, 0, 8),
    "DS_whale_tail_02": (-8, 0, -8),
    "DS_whale_tail_03": (-19, 0, 0),
}


def rotations(tail):
    rig = tail.find_armature()
    action = bpy.data.actions["sitSeiza"]
    slot = action.slots[rig.animation_data.action_slot.identifier]
    curves = action.layers[0].strips[0].channelbag(slot).fcurves
    for name in LIFT:
        path = rig.pose.bones[name].path_from_id("rotation_quaternion")
        tracks = [curves.find(path, index=i) for i in range(4)]
        assert all(fc and len(fc.keyframe_points) == END + 1 for fc in tracks)
        yield name, tracks


def fit():
    tail = bpy.data.objects[TAIL]
    for name, tracks in rotations(tail):
        # Counter-rotate down the chain to retain the existing fluke motion.
        for frame, keys in enumerate(zip(*(fc.keyframe_points for fc in tracks))):
            assert all(abs(key.co.x - frame) < 1e-4 for key in keys)
            amount = smooth(min(frame, END - frame) / RISE)
            delta = Euler(tuple(radians(a) * amount for a in LIFT[name]), "XYZ")
            q = Quaternion([key.co.y for key in keys]) @ delta.to_quaternion()
            for key, value in zip(keys, q.normalized()):
                key.co.y = value
        for fc in tracks:
            fc.update()

    # Reproduce a stronger tail-root influence only in the seated pose.
    # Repainting the shared skin also deforms standing and bowing clips.
    rig = tail.find_armature()
    anim = rig.animation_data
    scene = bpy.context.scene
    previous = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    anim.action = bpy.data.actions["sitSeiza"]
    anim.action_slot = anim.action.slots[previous[1].identifier]
    scene.frame_set(END // 2)
    transforms = {
        b.name: np.array(b.matrix @ b.bone.matrix_local.inverted())
        for b in rig.pose.bones
    }
    tail.shape_key_add(name="Basis", from_mix=False)
    key = tail.shape_key_add(name=KEY, from_mix=False)
    relative = transforms["DS_whale_tail_01"] - transforms["hips"]
    for v in tail.data.vertices:
        weights = weight_map(tail, v)
        # Blend over 28 cm to avoid a sharp bend below the waist.
        shift = weights.get("hips", 0) * smooth((1.0 - v.co.z) / 0.28)
        if shift > 0:
            matrix = sum(transforms[k] * w for k, w in weights.items())
            move = (relative @ np.array((*v.co, 1)))[:3] * shift
            delta = np.linalg.solve(matrix[:3, :3], move)
            key.data[v.index].co = np.array(v.co) + delta
    key.value = 0
    anim.action, anim.action_slot, anim.use_nla, frame = previous
    scene.frame_set(int(frame), subframe=frame % 1)


def bake(src):
    """Export only the seated curves and corrective. Keep all original skin weights."""
    tail = bpy.data.objects[TAIL]
    nodes = src.doc["nodes"]
    ids = {n.get("name"): i for i, n in enumerate(nodes)}
    mesh = src.doc["meshes"][nodes[ids[TAIL]]["mesh"]]
    (part,) = mesh["primitives"]
    assert not mesh.get("weights") and not part.get("targets")
    key = tail.data.shape_keys.key_blocks[KEY]
    attr = part["attributes"]
    positions = src.read(attr["POSITION"], "3f")
    normals = src.read(attr["NORMAL"], "3f")
    delta = []
    for v, (x, y, z) in zip(tail.data.vertices, positions, strict=True):
        assert np.allclose(v.co[:], (x, -z, y), atol=1e-6, rtol=0), v.index
        dx, dy, dz = key.data[v.index].co - v.co
        delta.append((dx, dz, -dy))
    updated = normals.copy()
    rotate_normals(positions, np.add(positions, delta), src.read(part["indices"], "H"), updated)
    mesh["weights"] = [0.0]
    mesh.setdefault("extras", {})["targetNames"] = [KEY]
    part["targets"] = [{
        "POSITION": append_float(src, delta, "VEC3"),
        "NORMAL": append_float(src, np.subtract(updated, normals), "VEC3"),
    }]

    clip = next(c for c in src.doc["animations"] if c["name"] == "sitSeiza")
    for name, tracks in rotations(tail):
        target = {"node": ids[name], "path": "rotation"}
        chan = next(c for c in clip["channels"] if c["target"] == target)
        sampler = clip["samplers"][chan["sampler"]]
        times = src.read(sampler["input"], "f")
        assert len(times) == END + 1
        # Blender stores pose deltas in WXYZ. glTF expects local XYZW.
        x, y, z, w = nodes[ids[name]]["rotation"]
        rest = Quaternion((w, x, y, z))
        values = []
        for frame, (time,) in enumerate(times):
            assert abs(24 * time - frame) < 1e-4
            q = rest @ Quaternion([fc.evaluate(frame) for fc in tracks])
            q.normalize()
            values.append((*q[1:], q.w))
        src.replace(sampler["output"], "4f", values)

    frames = np.arange(END + 1)
    lifted = smooth(np.minimum(frames, END - frames) / RISE)
    clip["channels"].append({
        "sampler": len(clip["samplers"]), "target": {"node": ids[TAIL], "path": "weights"}
    })
    clip["samplers"].append({
        "input": sampler["input"], "output": append_float(src, lifted[:, None], "SCALAR"),
        "interpolation": "LINEAR",
    })


def verify():
    scene = bpy.context.scene
    (tail,) = [
        obj for obj in scene.objects
        if obj.type == "MESH" and obj.data.shape_keys and KEY in obj.data.shape_keys.key_blocks
    ]
    skirt = imported_skirt()
    assert tail.find_armature().animation_data.action.name == "sitSeiza"
    ribbons = [
        bpy.data.objects[name]
        for name in (
            "Spring_61_ribbon_left_loop",
            "Spring_62_ribbon_right_loop",
            "Spring_63_ribbon_left_tail",
            "Spring_64_ribbon_right_tail",
        )
    ]

    def surface(obj):
        faces = [p.vertices[:] for p in obj.data.polygons]
        coords = np.empty(len(obj.data.vertices) * 3, np.float32)

        def tree(graph):
            evaluated = obj.evaluated_get(graph)
            assert evaluated.matrix_world.is_identity
            evaluated.data.vertices.foreach_get("co", coords)
            return BVHTree.FromPolygons(
                coords.reshape(-1, 3).tolist(), faces, all_triangles=True
            )

        return tree, coords.reshape(-1, 3)

    tail_tree, tail_xyz = surface(tail)
    dress, _ = surface(skirt)
    hair, _ = surface(bpy.data.objects["Hair"])
    bows = [surface(obj)[0] for obj in ribbons]
    a, b = np.array([e.vertices[:] for e in tail.data.edges]).T
    rest = np.array([v.co[:] for v in tail.data.vertices])
    lengths = np.linalg.norm(rest[a] - rest[b], axis=1)
    assert lengths.min() > 0
    stretch = 0.0
    # Use the rest shape for a stable boundary. The upper tail emerges
    # through the back panel, so report those contacts separately.
    height = [p.center.z for p in skirt.data.polygons]
    lowest = float("inf")
    for half in range(2 * END + 1):
        scene.frame_set(half // 2, subframe=(half % 2) * 0.5)
        graph = bpy.context.evaluated_depsgraph_get()
        fin = tail_tree(graph)
        ratio = np.linalg.norm(tail_xyz[a] - tail_xyz[b], axis=1) / lengths
        stretch = max(stretch, float(ratio.max()))
        assert stretch <= 2.0, ("tail stretched", half / 2, stretch)
        assert not hair(graph).overlap(fin), ("tail through hair", half / 2)
        pairs = dress(graph).overlap(fin)
        assert pairs, ("missing tail attachment", half / 2)
        low = min(height[i] for i, _ in pairs)
        assert low >= 0.50, ("tail through lower skirt", half / 2, low)
        lowest = min(lowest, low)
        for ribbon, tree in zip(ribbons, bows):
            assert not tree(graph).overlap(fin), ("tail", half / 2, ribbon.name)
        if half == END:
            midpoint = len(pairs)
    scene.frame_set(END // 2)
    return dict(
        samples=2 * END + 1,
        lowerSkirtHits=0,
        ribbonHits=0,
        hairHits=0,
        upperMidpointHits=midpoint,
        maxEdgeRatio=stretch,
        lowestRestCenterMm=lowest * 1000,
    )
