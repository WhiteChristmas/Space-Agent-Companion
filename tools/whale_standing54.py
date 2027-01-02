"""V54. Plant both soles, balance the pelvis and narrow the two skirt wings in motion."""

import bpy
from mathutils import Vector

from check_whale_tail import CONTROLS
from whale_acting import rotation_at, write_keys
from whale_balance import BONES, measure_steps, solve, translation, verify_clip, write_translations
from whale_gestures import space_turn
from whale_tracks import rotation_curves, write_rotations
from whale_upper_rig import ease, turn

STILL = ("idle", "listen", "talk")
TRACKS = ("hips", "spine", *BONES)
# Bend below the waist. Leave the centre folds, rear exit and handhold alone.
WINGS = {1: 6.8, 2: 1.2, 8: 2.8, 4: -1.2, 5: -6.8, 6: -2.8}


def balance(rig, action):
    bones = rig.data.bones
    bind = bones["hips"].matrix_local.to_quaternion()
    spine = bones["spine"].matrix_local.to_quaternion()
    tracks = {bone: rotation_curves(rig, action, bone) for bone in TRACKS}
    position = translation(rig, action)
    times = [key.co.x for key in position[0].keyframe_points]
    for curves in [*tracks.values(), position]:
        assert all([key.co.x for key in curve.keyframe_points] == times for curve in curves)
    poses = []
    for t in times:
        shift = bind @ Vector([c.evaluate(t) for c in position]) + Vector((.027, -.002, .001))
        tilt = turn("Z", 3) @ turn("Y", -1.75)
        pelvis = tilt @ bind @ rotation_at(tracks["hips"], t) @ bind.inverted()
        # Spend only the vertical travel needed for the loaded leg. Excess
        # crouch pushes the toe through the ground on the blend into seiza.
        for side in "LR":
            start, knee, ankle = [bones[name+"."+side].head_local
                                  for name in ("upper_leg", "lower_leg", "foot")]
            length = (knee-start).length + (ankle-knee).length - .0021
            pivot = bones["hips"].head_local
            vector = ankle - (pivot + pelvis @ (start - pivot)) - shift
            shift.z += min(0., vector.z + (length**2-vector.x**2-vector.y**2)**.5)
        torso = spine.inverted() @ turn("Y", 3.25) @ turn("Z", -2.1) @ spine
        pose = {"hips": bind.inverted() @ pelvis @ bind,
                "spine": torso @ rotation_at(tracks["spine"], t)}
        for side in "LR":
            pose.update(solve(bones, side, pelvis, shift))
        poses.append((bind.inverted() @ shift, pose))
    for i, curve in enumerate(position):
        for key, (xyz, _) in zip(curve.keyframe_points, poses, strict=True):
            key.co.y = xyz[i]
        curve.update()
    for name, curves in tracks.items():
        write_keys(curves, [p[name] for _, p in poses])


def wings(name):
    angles = {1: 8.5, 8: 3.0} if name == "tailGreeting" else WINGS
    return {f"DS_skirt_{index}_02": angle for index, angle in angles.items()}


def arm_clearance(rig, clip):
    # The inertia filter carries the outgoing idle elbow into the first
    # listening frames. Lead the change on both sides of the loop seam.
    scene = bpy.context.scene
    anim = rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    try:
        anim.use_nla = False
        action = anim.action = bpy.data.actions[clip]
        anim.action_slot = action.slots[old[1].identifier]
        bone = rig.pose.bones["upper_arm.L"]
        assert bone.name in action["v32_rotations"]
        curves = rotation_curves(rig, action, bone.name)
        end = action.frame_range[1]
        values = []
        for key in curves[0].keyframe_points:
            frame = key.co.x
            scene.frame_set(int(frame), subframe=frame % 1)
            weight = 1 - ease(min(frame, end-frame)/(.22*end))
            values.append(space_turn(bone, turn("Y", -.65 - 1.35*weight)))
        write_keys(curves, values)
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)


def fit(rig):
    for action in bpy.data.actions:
        if action.name in CONTROLS or action.name == "sitSeiza":
            continue
        if action.name in STILL:
            balance(rig, action)
        for name, angle in wings(action.name).items():
            bind = rig.data.bones[name].matrix_local.to_quaternion()
            curves = rotation_curves(rig, action, name)
            values = []
            for key in curves[0].keyframe_points:
                t = key.co.x / action.frame_range[1]
                # The fluke swings back while the carrying hand lets go.
                # Release the opposite wing before the shaft passes below it.
                amount = ease((min(t, 1-t)-.19)/.17) if action.name == "tailGreeting" else 1.
                bend = bind.inverted() @ turn("Y", amount * angle) @ bind
                values.append(bend @ rotation_at(curves, key.co.x))
            write_keys(curves, values)
    for clip in ("idle", "listen"):
        arm_clearance(rig, clip)


def bake(src, rig):
    edits = {}
    for action in bpy.data.actions:
        if action.name in CONTROLS or action.name == "sitSeiza":
            continue
        names = list(wings(action.name))
        if action.name in STILL:
            names.extend(TRACKS)
        edits[action.name] = names
    write_translations(src, rig, STILL)
    write_rotations(src, rig, edits)
    return dict(planted=list(STILL), shapedClips=len(edits))


def verify():
    return measure_steps(STILL, verify_clip)
