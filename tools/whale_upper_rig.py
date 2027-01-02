"""Refine the whale's relaxed hands and bring her greeting in front of the shoulder."""

from math import radians, sin, tau

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

from whale_tracks import rotation_curves, write_rotations

DIGITS = ("index", "middle", "ring", "little")
JOINTS = ("proximal", "intermediate", "distal")
EDITED = {
    "wave": ("neck", "upper_arm.R", "lower_arm.R", "hand.R", "lower_arm_twist.R"),
    "idle": tuple(
        name + "." + side
        for side in "LR"
        for name in (
            "shoulder", "lower_arm", "hand", "lower_arm_twist",
            *(digit + "_" + joint for digit in DIGITS for joint in JOINTS),
        )
    ),
}


def turn(axis, angle):
    axes = {"X": (1, 0, 0), "Y": (0, 1, 0), "Z": (0, 0, 1)}
    return Quaternion(axes[axis], radians(angle))


def orient(along, back):
    """Place bone Y along the limb and Z towards the back of the hand."""
    y = Vector(along).normalized()
    x = y.cross(Vector(back)).normalized()
    return Matrix((x, y, x.cross(y))).transposed().to_quaternion()


def ease(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def wave(rig, start, t):
    # Preserve the clavicle lift. Express the desired upper, forearm and palm
    # axes in the moving shoulder frame, then convert to Blender pose deltas.
    bones = rig.pose.bones
    parent = bones["shoulder.R"].matrix.to_quaternion()
    beat = sin(tau * (2.6 * t - 0.32))
    sway = sin(tau * (2.6 * t - 0.40))
    lift = ease(min(t, 1 - t) / 0.34)
    target = {
        "upper_arm.R": orient((-.88, -.47, -.16), (0, .18, 1)),
        "lower_arm.R": orient((-.09 + .17 * beat, -.34, 1), (.36, 1, 0)),
        "hand.R": orient((-.10 + .39 * sway, -.08, 1), (0, 1, 0)),
    }
    out = {}
    for name, rotation in target.items():
        b = bones[name].bone
        bind = b.parent.matrix_local.to_quaternion().rotation_difference(
            b.matrix_local.to_quaternion()
        )
        delta = (parent @ bind).rotation_difference(rotation)
        out[name] = start[name].slerp(delta, lift)
        parent = rotation
    # Share the wrist roll with the existing twist joint and attached cuff.
    roll = out["hand.R"].to_swing_twist("Y")[1]
    out["lower_arm_twist.R"] = Quaternion((0, 1, 0), roll * .55)
    out["neck"] = bones["neck"].rotation_quaternion @ turn("Z", 2.0 * lift)
    return out


def idle(rig, _start, t):
    out = {}
    # Ease back into the shared rest pose before blending into listening.
    envelope = ease(min(t, 1 - t) / .16)
    for side, sign in (("L", 1), ("R", -1)):
        phase = tau * t + sign * 1.1

        def flex(name, axis, angle):
            key = f"{name}.{side}"
            out[key] = rig.pose.bones[key].rotation_quaternion @ turn(axis, angle * envelope)

        flex("shoulder", "Z", .8 * sin(phase))
        flex("lower_arm", "Z", sign * (2 + 1.4 * sin(phase - .42)))
        roll = sign * (3 + 2.2 * sin(phase - .72))
        flex("hand", "Y", roll)
        flex("lower_arm_twist", "Y", .55 * roll)
        # Let the little finger lead a loose closing gesture. The middle
        # phalanges flex most, with the fingertips following a beat later.
        for i, digit in enumerate(DIGITS):
            for j, joint in enumerate(JOINTS):
                curl = 1 + sin(phase + .25 * i - .23 * j)
                flex(f"{digit}_{joint}", "X", -(.6 + .24 * i) * (.8, 1, .55)[j] * curl)
    return out


def fit():
    scene = bpy.context.scene
    rig = bpy.data.objects["Bodice and sleeves"].find_armature()
    anim = rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    for name, sample in (("idle", idle), ("wave", wave)):
        act = anim.action = bpy.data.actions[name]
        anim.action_slot = act.slots[old[1].identifier]
        tracks = {b: rotation_curves(rig, act, b) for b in EDITED[name]}
        frames = [k.co.x for k in tracks["hand.R"][0].keyframe_points]
        scene.frame_set(0)
        start = {b: rig.pose.bones[b].rotation_quaternion.copy() for b in tracks}
        poses = []
        for f in frames:
            scene.frame_set(int(f), subframe=f % 1)
            poses.append(sample(rig, start, f / frames[-1]))
        for bone, curves in tracks.items():
            prev = start[bone]
            for i, pose in enumerate(poses):
                q = pose[bone].normalized()
                if q.dot(prev) < 0:
                    q.negate()
                prev = q
                for curve, value in zip(curves, q):
                    key = curve.keyframe_points[i]
                    assert abs(key.co.x - frames[i]) < 1e-4
                    key.co.y = value
            for curve in curves:
                curve.update()
    anim.action, anim.action_slot, anim.use_nla, f = old
    scene.frame_set(int(f), subframe=f % 1)


def bake(src):
    rig = bpy.data.objects["Bodice and sleeves"].find_armature()
    write_rotations(src, rig, EDITED)


def verify():
    """Check actual reimported skin, between keys as well as at each key."""
    scene = bpy.context.scene
    body, = [
        obj for obj in scene.objects if obj.type == "MESH" and obj.data.shape_keys
        and "KneeFold" in obj.data.shape_keys.key_blocks
    ]
    rig = body.find_armature()
    anim, bones = rig.animation_data, rig.pose.bones
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    assert old[0].name == "sitSeiza"
    rest = np.array([v.co[:] for v in body.data.vertices])
    coords = np.empty(rest.size, dtype=np.float32)
    xyz = coords.reshape(-1, 3)

    def region(material, lo, hi):
        faces = np.array([
            f.vertices[:] for f in body.data.polygons
            if f.material_index == material and lo < abs(f.center.x) < hi
        ])
        assert len(faces)
        points, local = np.unique(faces.ravel(), return_inverse=True)
        triangles = local.reshape(-1, 3).tolist()
        return points, lambda: BVHTree.FromPolygons(
            xyz[points].tolist(), triangles, all_triangles=True
        )

    cuffs, cuff_tree = region(5, .46, .62)
    _, hand_tree = region(3, .55, .80)
    edge = np.array([e.vertices[:] for e in body.data.edges])
    a, b = edge[np.isin(edge, cuffs).all(axis=1)].T
    length = np.linalg.norm(rest[a] - rest[b], axis=1)
    assert length.min() > 0

    def sections(material, lo, hi):
        ids = np.unique([
            i for f in body.data.polygons if f.material_index == material for i in f.vertices
        ])
        x, _, z = rest[ids].T
        return [ids[(lo < x * sign) & (x * sign < hi) & (z > 1.22)] for sign in (1, -1)]

    def radius(points):
        return np.linalg.norm(points - points.mean(0), axis=1).mean()

    rings = sections(0, .315, .365) + sections(3, .565, .595)
    radii = np.array([radius(rest[ids]) for ids in rings])
    assert radii.min() > 0
    ratios = np.ones(4)
    peak = 1.0
    samples = 0
    greeting, grip = [], []
    anim.use_nla = False
    try:
        for name in EDITED:
            action = anim.action = bpy.data.actions[name]
            anim.action_slot = action.slots[old[1].identifier]
            keys = rotation_curves(rig, action, "hand.R")[0].keyframe_points
            frames = np.array([key.co.x for key in keys])
            midpoints = (frames[1:] + frames[:-1]) / 2
            for frame in np.sort(np.concatenate((frames, midpoints))):
                t = frame / frames[-1]
                scene.frame_set(int(frame), subframe=float(frame % 1))
                mesh = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
                mesh.vertices.foreach_get("co", coords)
                assert not cuff_tree().overlap(hand_tree()), ("cuff through wrist", name, t)
                peak = max(peak, float((np.linalg.norm(xyz[a] - xyz[b], axis=1) / length).max()))
                ratios = np.minimum(ratios, [radius(xyz[ids]) for ids in rings] / radii)
                if name == "idle":
                    grip.append([
                        (bones["little_distal." + side].tail - bones["hand." + side].head).length
                        for side in "LR"
                    ])
                elif .35 <= t <= .65:
                    wrist = bones["hand.R"].head
                    across = bones["index_proximal.R"].head - bones["little_proximal.R"].head
                    fingers = bones["middle_proximal.R"].head - wrist
                    palm = across.cross(fingers).normalized()
                    offset = wrist - bones["upper_arm.R"].head
                    greeting.append((-offset.y, -palm.y, offset.z, fingers.x))
                samples += 1
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)

    front, facing, height, _ = np.min(greeting, axis=0)
    sweep = np.ptp(greeting, axis=0)[3]
    flex = np.ptp(grip, axis=0)
    assert front > .16 and facing > .94 and height > .15 and sweep > .05, greeting
    assert flex.min() > .003 and abs(flex[0] - flex[1]) > .002, flex
    assert ratios[:2].min() > .90 and ratios[2:].min() > .95, ratios
    assert peak < 1.1, peak
    return dict(
        samples=samples, cuffHits=0, maxCuffEdgeRatio=peak,
        minElbowRadiusRatio=float(ratios[:2].min()), minWristRadiusRatio=float(ratios[2:].min()),
        minWristForwardMm=float(front * 1000), minPalmFacing=float(facing),
        minWristLiftMm=float(height * 1000), palmSweepMm=float(sweep * 1000),
        idleLittleFingerRangeMm=(flex * 1000).tolist(),
    )
