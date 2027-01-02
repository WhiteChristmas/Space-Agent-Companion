"""Plant the whale's feet during in-place weight shifts, swaying, dancing and bows."""

from math import degrees, sqrt

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.geometry import convex_hull_2d

from whale_tracks import rotation_curves, write_rotations

# Motion axis in Blender, authored travel in metres, additional knee dip.
# Preserve their timing and horizontal travel and absorb the beat in the knees.
CLIPS = {
    "sway": (0, 0.025, 0.010),
    "dance": (0, 0.035, 0.005),
    "shiftWeight": (0, 0.024, 0.006),
    "bow": (1, 0.020, 0.014),
}
BONES = [name + "." + s for s in "LR" for name in ("upper_leg", "lower_leg", "foot")]


def orient(axis, bend):
    direction = axis.normalized()
    hinge = (bend - direction * bend.dot(direction)).normalized()
    return Matrix((hinge, direction, hinge.cross(direction))).transposed().to_quaternion()


def solve(bones, side, hip_delta, shift):
    thigh, shin, foot = [bones[k + "." + side] for k in ("upper_leg", "lower_leg", "foot")]
    pivot = bones["hips"].head_local
    root = pivot + shift + hip_delta @ (thigh.head_local - pivot)
    a, b = shin.head_local - thigh.head_local, foot.head_local - shin.head_local
    target = foot.head_local - root
    axis = target.normalized()
    # Project a slightly outward knee pole onto the plane of the bend.
    pole = Vector((0.06 if side == "L" else -0.06, -1, 0))
    normal = (pole - axis * pole.dot(axis)).normalized()
    along = (a.length_squared - b.length_squared + target.length_squared) / (2 * target.length)
    assert 0 < along < a.length, (side, along, a.length)
    upper = along * axis + sqrt(a.length_squared - along**2) * normal
    lower = target - upper
    hinge = normal.cross(axis)
    rest = Vector((1, 0, 0))
    parent = hip_delta
    for bone, delta in (
        (thigh, orient(upper, hinge) @ orient(a, rest).inverted()),
        (shin, orient(lower, hinge) @ orient(b, rest).inverted()),
        (foot, Quaternion()),
    ):
        # World-space swing to a local rotation relative to the bind pose.
        bind = bone.matrix_local.to_quaternion()
        local = bind.inverted() @ parent.inverted() @ delta @ bind
        yield bone.name, local.normalized()
        parent = delta


def translation(rig, action):
    slot = action.slots[rig.animation_data.action_slot.identifier]
    curves = action.layers[0].strips[0].channelbag(slot).fcurves
    path = rig.pose.bones["hips"].path_from_id("location")
    return [curves.find(path, index=i) for i in range(3)]


def fit():
    rig = bpy.data.objects["Outer skirt"].find_armature()
    bones = rig.data.bones
    bind = bones["hips"].matrix_local.to_quaternion()
    idle = translation(rig, bpy.data.actions["idle"])
    center = bind @ Vector([f.evaluate(0) for f in idle])
    for name, (axis, travel, dip) in CLIPS.items():
        action = bpy.data.actions[name]
        location = translation(rig, action)
        rotations = {k: rotation_curves(rig, action, k) for k in BONES}
        pelvis = rotation_curves(rig, action, "hips")
        samples = zip(*(f.keyframe_points for f in location), strict=True)
        for i, keys in enumerate(samples):
            frame = keys[0].co.x
            shift = bind @ Vector([key.co.y for key in keys])
            shift.z = center.z - dip * (shift[axis] / travel) ** 2
            for key, value in zip(keys, bind.inverted() @ shift):
                key.co.y = value
            hips = Quaternion([f.evaluate(frame) for f in pelvis])
            delta = bind @ hips.normalized() @ bind.inverted()
            for side in "LR":
                for bone, rotation in solve(bones, side, delta, shift):
                    for f, value in zip(rotations[bone], rotation):
                        key = f.keyframe_points[i]
                        assert abs(key.co.x - frame) < 1e-4
                        key.co.y = value
        for group in [location, *rotations.values()]:
            for curve in group:
                curve.update()


def bake(src):
    rig = bpy.data.objects["Outer skirt"].find_armature()
    write_rotations(src, rig, {name: BONES for name in CLIPS})
    write_translations(src, rig, CLIPS)


def write_translations(src, rig, clips):
    hips = rig.data.bones["hips"]
    # Blender stores a translation relative to the bone's local bind transform.
    local = hips.parent.matrix_local.inverted() @ hips.matrix_local
    node = next(i for i, n in enumerate(src.doc["nodes"]) if n.get("name") == "hips")
    target = {"node": node, "path": "translation"}
    for clip in src.doc["animations"]:
        if clip["name"] not in clips:
            continue
        channel = next(c for c in clip["channels"] if c["target"] == target)
        sampler = clip["samplers"][channel["sampler"]]
        curves = translation(rig, bpy.data.actions[clip["name"]])
        times = src.read(sampler["input"], "f")
        rows = [local @ Vector([f.evaluate(24 * t) for f in curves]) for (t,) in times]
        src.replace(sampler["output"], "3f", rows)


def footprint(points):
    """Inward edge normals of the convex hull of both projected soles."""
    ids = convex_hull_2d([Vector(p) for p in points])
    hull = points[ids]
    edges = np.roll(hull, -1, axis=0) - hull
    normals = np.column_stack((-edges[:, 1], edges[:, 0]))
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    normals *= np.sign(((hull.mean(0) - hull) * normals).sum(1))[:, None]
    return hull, normals


def verify_clip(body, rig, name, shoe, rest):
    action = bpy.data.actions[name]
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    anim.action = action
    anim.action_slot = action.slots[slot]
    coords = np.empty(len(body.data.vertices) * 3, np.float32)
    sole = rest[:, 2] < 0.055
    # The heel is raised above the toe. Use the outline of the lower 15 mm
    # as a footprint, and measure heel clearance separately.
    hull, normals = footprint(rest[rest[:, 2] < 0.015, :2])
    heels = [(rest[:, 1] > -0.25) & (sign * rest[:, 0] > 0) for sign in (-1, 1)]
    heel_gap = 0.0
    keys = translation(rig, action)[0].keyframe_points
    frames = np.linspace(0, keys[-1].co.x, 4 * (len(keys) - 1) + 1)
    bends, centers, margins = [], [], []
    slip = collar = 0.0
    for i, t in enumerate(frames):
        bpy.context.scene.frame_set(int(t), subframe=float(t % 1))
        graph = bpy.context.evaluated_depsgraph_get()
        body.evaluated_get(graph).data.vertices.foreach_get("co", coords)
        points = coords.reshape(-1, 3)[shoe]
        heel_gap = max(heel_gap, *(float(points[heel, 2].min()) for heel in heels))
        if i == 0:
            initial = points
        slip = max(slip, float(np.linalg.norm(points[sole] - rest[sole], axis=1).max()))
        collar = max(collar, float(np.linalg.norm(points - initial, axis=1).max()))
        assert slip < 0.0005 and collar < 0.0025, (name, t, slip, collar)
        for side in "LR":
            hip, knee, ankle = [
                rig.pose.bones[k + "." + side].head for k in ("upper_leg", "lower_leg", "foot")
            ]
            bend = degrees((knee - hip).angle(ankle - knee))
            axis = (ankle - hip).normalized()
            pole = knee - hip - axis * (knee - hip).dot(axis)
            assert pole.y < -0.02 and 5 < bend < 30, (name, t, side, bend)
            bends.append(bend)
        # A pelvis projection is a stance check, not a mass model.
        center = np.array(rig.pose.bones["hips"].head[:2])
        margin = float(((center - hull) * normals).sum(1).min())
        assert margin > 0, (name, t, margin)
        centers.append(center)
        margins.append(margin)
    axis = 0 if name in {"idle", "listen", "talk"} else CLIPS[name][0]
    travel = float(np.ptp(np.array(centers)[:, axis]))
    assert travel > 0.015, (name, travel)
    return dict(
        samples=len(frames),
        maxSoleOffsetMm=slip * 1000,
        maxShoeMotionMm=collar * 1000,
        kneeDegrees=[min(bends), max(bends)],
        pelvisTravelMm=travel * 1000,
        footprintMarginMm=min(margins) * 1000,
        heelGapMm=heel_gap * 1000,
    )


def verify():
    return measure_steps(CLIPS, verify_clip)


def measure_steps(clips, measure):
    """Measure the imported shoes at keys and quarter steps, preserving the seated preview."""
    scene = bpy.context.scene
    (body,) = [
        o for o in scene.objects
        if o.type == "MESH" and o.data.shape_keys and "KneeFold" in o.data.shape_keys.key_blocks
    ]
    rig = body.find_armature()
    anim = rig.animation_data
    material = body.data.materials.find("Material_lower_body")
    assert material >= 0
    shoe = sorted({
        v for p in body.data.polygons if p.material_index == material for v in p.vertices
    })
    rest = np.array([body.data.vertices[i].co[:] for i in shoe])
    assert len(rest) > 100 and rest[:, 2].max() < 0.16
    previous = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    knee = body.data.shape_keys.key_blocks["KneeFold"]
    muted = knee.mute
    try:
        anim.use_nla = False
        knee.mute = True
        return {name: measure(body, rig, name, shoe, rest) for name in clips}
    finally:
        knee.mute = muted
        anim.action, anim.action_slot, anim.use_nla, frame = previous
        scene.frame_set(int(frame), subframe=frame % 1)
