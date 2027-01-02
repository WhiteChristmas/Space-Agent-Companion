"""V41. Let the right fingertips meet the side fold during tailGreeting."""

from contextlib import contextmanager

import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

from whale_acting import write_keys
from whale_drape import imported_skirt
from whale_gestures import space_turn
from whale_tracks import rotation_curves, write_rotations
from whale_upper_rig import DIGITS, JOINTS, ease, turn

CLIP = "tailGreeting"
HAND = "hand.R"
FOREARM = "lower_arm.R"


def pose(bones, t):
    ramp = min(t, 1-t)
    reach = ease((ramp - .095)/.265)
    flex = ease((ramp - .145)/.255)
    fore = turn("X", 6 * reach) @ turn("Y", -4.9 * reach)
    wrist = turn("X", 4 * flex) @ turn("Z", -25 * flex) @ turn("Y", -28 * flex)
    changes = {FOREARM: space_turn(bones[FOREARM], fore),
               HAND: space_turn(bones[HAND], fore.inverted() @ wrist @ fore)}
    thumb = bones["thumb_proximal.R"]
    parent = wrist @ fore
    opposition = turn("X", 18 * flex) @ turn("Z", 7 * flex)
    changes[thumb.name] = space_turn(thumb, parent.inverted() @ opposition @ parent)
    for i, digit in enumerate(DIGITS):
        for j, joint in enumerate(JOINTS):
            name = f"{digit}_{joint}.R"
            close = ease((ramp - .145 - i*.012 - j*.008)/.23)
            angle = (6, 9, 11, 13)[i] * (.6, 1, .5)[j]
            changes[name] = bones[name].rotation_quaternion @ turn("X", -angle * close)
    return changes


def fit():
    rig = bpy.data.objects["Outer skirt"].find_armature()
    scene, anim = bpy.context.scene, rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    try:
        anim.use_nla = False
        action = anim.action = bpy.data.actions[CLIP]
        anim.action_slot = action.slots[old[1].identifier]
        times = [k.co.x for k in rotation_curves(rig, action, HAND)[0].keyframe_points]
        rows = []
        for t in times:
            scene.frame_set(int(t), subframe=t % 1)
            rows.append(pose(rig.pose.bones, t/times[-1]))
        for name in rows[0]:
            curves = rotation_curves(rig, action, name)
            assert all([k.co.x for k in c.keyframe_points] == times for c in curves)
            write_keys(curves, [row[name] for row in rows])
        action["v41_rotations"] = list(rows[0])
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)


def bake(src):
    rig = bpy.data.objects["Outer skirt"].find_armature()
    write_rotations(src, rig, {CLIP: ["thumb_proximal.R"]})
    # V32 writes the fingers and wrist. V40 writes the forearm from the final master.
    src.extras["greetingFingers"] = len(bpy.data.actions[CLIP]["v41_rotations"])


@contextmanager
def greeting_pose():
    """Switch the armature and any paired cloth track, then restore both."""
    scene = bpy.context.scene
    skirt = imported_skirt()
    body, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and "KneeFold" in o.data.shape_keys.key_blocks]
    rig = body.find_armature()
    anim = rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    bases = [(b, b.matrix_basis.copy()) for b in rig.pose.bones]
    keys = [(key, key.mute) for obj in (body, skirt)
            for key in list(obj.data.shape_keys.key_blocks)[1:]]
    shapes = skirt.data.shape_keys
    channel = shapes.animation_data if "GreetingFold" in shapes.key_blocks else None
    if channel:
        saved = channel.action, channel.action_slot, channel.use_nla
    try:
        anim.use_nla = False
        action = anim.action = bpy.data.actions[CLIP]
        anim.action_slot = action.slots[old[1].identifier]
        # sitSeiza animates skirt scale. The greeting has no such tracks.
        for bone, _ in bases:
            bone.matrix_basis = Matrix.Identity(4)
        for key, _ in keys:
            key.mute = key.name != "GreetingFold"
        if channel:
            channel.use_nla = False
            channel.action = action
            channel.action_slot = action.slots["KE"+shapes.name]
        yield scene, body, skirt, action.frame_range[1]
    finally:
        if channel:
            channel.action = saved[0]
            if saved[0] is not None:
                channel.action_slot = saved[1]
            channel.use_nla = saved[2]
        for key, muted in keys:
            key.mute = muted
        for bone, basis in bases:
            bone.matrix_basis = basis
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)


def verify():
    with greeting_pose() as args:
        return clearance(*args)


def clearance(scene, body, skirt, end):
    tips = {d + "_distal.R": [] for d in ("thumb", *DIGITS)}
    groups = {d + "_" + j + ".R" for d in ("thumb", *DIGITS) for j in JOINTS}
    groups.update((HAND, FOREARM))
    hand = set()
    for v in body.data.vertices:
        if not v.groups:
            continue
        group = max(v.groups, key=lambda g: g.weight)
        name = body.vertex_groups[group.group].name
        if name in groups:
            hand.add(v.index)
        if name in tips:
            tips[name].append(v.index)
    assert all(tips.values())
    cloth = [p.vertices[:] for p in skirt.data.polygons]
    triangles = [p.vertices[:] for p in body.data.polygons if hand.issuperset(p.vertices)]
    assert triangles
    points = np.empty((len(body.data.vertices), 3), np.float32)
    fabric = np.empty((len(skirt.data.vertices), 3), np.float32)
    nearest = []
    for t in np.linspace(0, end, 63):
        scene.frame_set(int(t), subframe=float(t % 1))
        graph = bpy.context.evaluated_depsgraph_get()
        for obj, buf in ((body, points), (skirt, fabric)):
            obj.evaluated_get(graph).data.vertices.foreach_get("co", buf.ravel())
        tree = BVHTree.FromPolygons(fabric.tolist(), cloth, all_triangles=True)
        arm = BVHTree.FromPolygons(points.tolist(), triangles, all_triangles=True)
        assert not tree.overlap(arm), ("forearm or hand through skirt", t)
        if .4 <= t/end <= .6:
            nearest.append({name: 1000*min(tree.find_nearest(v)[3] for v in points[ids])
                            for name, ids in tips.items()})
    low = min(min(row.values()) for row in nearest)
    high = max(min(row.values()) for row in nearest)
    thumb = max(row["thumb_distal.R"] for row in nearest)
    assert 1 < low <= high < 10 and thumb < 25, (low, high, thumb)
    return dict(samples=63, holdSamples=len(nearest), closestTipMm=[low, high], maxThumbMm=thumb)
