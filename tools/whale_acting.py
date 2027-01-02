"""Transfer a calibrated right-hand greeting to two staggered, mirrored arm arcs."""

from math import radians, sin, pi

import bpy
from mathutils import Matrix, Quaternion

from whale_tracks import rotation_curves, write_rotations

ARM = ("shoulder", "upper_arm", "lower_arm", "lower_arm_twist", "hand")
LAGS = (0, 0.011, 0.022, 0.033, 0.033)
BONES = tuple(f"{joint}.{side}" for side in "LR" for joint in ARM)
EDITS = {
    "doubleWave": (*BONES, "neck", "head"),
    "offerHands": (*BONES, "head"),
}


def rotation_at(curves, frame):
    return Quaternion([curve.evaluate(frame) for curve in curves]).normalized()


def transfer_basis(source, target, mirror):
    """Convert local deltas through aligned armature rest axes, including bone roll."""
    basis = source.matrix_local.to_3x3().normalized()
    if mirror:
        basis = Matrix.Diagonal((-1, 1, 1)) @ basis
    return target.matrix_local.to_3x3().normalized().transposed() @ basis


def retarget(source_rig, action, target_rig, mapping, mirror=False):
    """Read a trimmed, cyclic Blender take. Armatures must share the same T-pose axes."""
    begin, end = action.frame_range
    assert end > begin
    result = {}
    for name, source in mapping.items():
        curves = rotation_curves(source_rig, action, source)
        transform = transfer_basis(source_rig.data.bones[source], target_rig.data.bones[name], mirror)

        def sample(u, tracks=curves, basis=transform):
            q = rotation_at(tracks, begin + (end - begin) * u)
            return (basis @ q.to_matrix() @ basis.transposed()).to_quaternion()

        assert abs(sample(0).dot(sample(1))) > 0.99999, ("open take", name)
        result[name] = sample
    return result


def write_keys(curves, values):
    previous = None
    for i, q in enumerate(values):
        q.normalize()
        if previous and previous.dot(q) < 0:
            q.negate()
        for curve, value in zip(curves, q):
            curve.keyframe_points[i].co.y = value
        previous = q
    for curve in curves:
        curve.update()


def fit():
    rig = bpy.data.objects["Bodice and sleeves"].find_armature()
    wave = bpy.data.actions["wave"]
    for clip, names in EDITS.items():
        action = bpy.data.actions[clip]
        greeting = clip == "doubleWave"
        for side in "LR":
            mapping = {f"{b}.{side}": f"{b}.R" if greeting else f"{b}.{side}" for b in ARM}
            take = retarget(rig, wave if greeting else action, rig, mapping, greeting and side == "L")
            for bone, lag in zip(mapping, LAGS):
                dest = rotation_curves(rig, action, bone)
                times = [p.co.x / action.frame_range[1] for p in dest[0].keyframe_points]
                # Let the right shoulder lead, then the elbow and wrist.
                # Offset the other hand without changing the clip duration.
                start = (0.075 if side == "L" else 0.022) + lag
                stop = (0.985 if side == "L" else 0.925) + lag * 0.4
                poses = []
                for u in times:
                    t = min(1, max(0, (u - start) / (stop - start)))
                    if not greeting:
                        # Leave a quiet beat with the hands extended.
                        t += 0.07 * sin(2 * pi * t)
                    poses.append(take[bone](t))
                write_keys(dest, poses)
        for bone in names:
            if bone in BONES:
                continue
            curves = rotation_curves(rig, action, bone)
            poses = []
            for key in curves[0].keyframe_points:
                u = key.co.x / action.frame_range[1]
                # A small anticipatory dip and a delayed recovery.
                accent = sin(pi * u) ** 2 * sin(2 * pi * (u + 0.08))
                angle = (4 if bone == "head" else 2) if greeting else 2
                q = rotation_at(curves, key.co.x)
                poses.append(q @ Quaternion((1, 0, 0), radians(angle * accent)))
            write_keys(curves, poses)


def bake(src):
    write_rotations(src, bpy.data.objects["Bodice and sleeves"].find_armature(), EDITS)


def verify():
    scene = bpy.context.scene
    rig = next(o for o in scene.objects if o.type == "ARMATURE")
    anim = rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    report = {}
    for clip in EDITS:
        action = anim.action = bpy.data.actions[clip]
        anim.action_slot = action.slots[old[1].identifier]
        positions = {side: [] for side in "LR"}
        lead = {}
        count = round(action.frame_range[1] * 2)
        for i in range(count + 1):
            t = i * action.frame_range[1] / count
            scene.frame_set(int(t), subframe=t % 1)
            for side in positions:
                hand = rig.pose.bones["hand." + side].head.copy()
                shoulder = rig.pose.bones["upper_arm." + side].head
                if clip == "doubleWave" and hand.z > shoulder.z:
                    assert shoulder.y - hand.y > 0.075, ("hand behind shoulder", side, i)
                    lead.setdefault(side, t)
                positions[side].append(hand)
        if clip == "doubleWave":
            assert lead["L"] > lead["R"]
        peaks = {}
        for side, points in positions.items():
            assert (points[0] - points[-1]).length < 1e-5
            assert max((a - b).length for a, b in zip(points, points[1:])) < 0.08
            peaks[side] = round(max(-p.y for p in points) * 1000, 2)
        report[clip] = dict(samples=count + 1, peakReachMm=peaks)
        if lead:
            report[clip]["lagMs"] = round(1000 * (lead["L"] - lead["R"]) / 24, 1)
    anim.action, anim.action_slot, anim.use_nla, frame = old
    scene.frame_set(int(frame), subframe=frame % 1)
    return report
