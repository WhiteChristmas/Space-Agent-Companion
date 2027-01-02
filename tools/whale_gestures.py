"""V32. Relax the supporting arm, sequence the fingers and swivel seated elbows."""

from math import pi, radians, sin, tau

import bpy
from mathutils import Quaternion

from whale_acting import write_keys
from whale_tracks import rotation_curves, write_rotations
from whale_upper_rig import DIGITS, JOINTS, ease, turn


SUPPORT = {"wave": "L", "hello": "R", "tailGreeting": "R", "think": "L"}
CLIPS = ("idle", "listen", *SUPPORT, "offerHands", "cheer", "stretch", "sitSeiza")


def space_turn(bone, rotation):
    """Express an armature-space rotation in the current joint's basis."""
    world = bone.matrix.to_quaternion()
    return bone.rotation_quaternion @ world.inverted() @ rotation @ world


def sample(bones, clip, t):
    result = {}
    for side, sign in (("L", 1), ("R", -1)):
        suffix = "." + side
        upper, fore, wrist = (bones[name + suffix] for name in ("upper_arm", "lower_arm", "hand"))
        # Lead with the right arm. Separate the two wrists, then the knuckles.
        phase = tau * t + sign * 1.16
        delay = .034 if side == "L" else 0

        def beat(lag=0):
            return ease((t - delay - lag) / .31) * ease((1 - t - delay - lag) / .30)

        if clip == "sitSeiza":
            # A swivel about the shoulder-to-palm line preserves the palm
            # position. Cancel it at the wrist to keep its contact normal.
            swivel = Quaternion((wrist.head - upper.head).normalized(),
                                 radians(-sign * 12 * beat(.01)))
            result[upper.name] = space_turn(upper, swivel)
            result[wrist.name] = space_turn(wrist, swivel.inverted())
            continue

        relaxed = clip in ("idle", "listen")
        supporting = SUPPORT.get(clip) == side
        if relaxed or supporting:
            if relaxed:
                angle = (5.1 if clip == "idle" else 5.9) + sign * .5 + .85 * sin(phase)
                pitch = (9.7 if clip == "idle" else 6.8) + sin(phase - .42)
            else:
                angle = (10 + 2 * sin(phase)) * beat()
                pitch = (4 if clip == "tailGreeting" else 1.5) * beat(.024)
            result[upper.name] = space_turn(upper, turn("Y", sign * angle) @ turn("X", -pitch))
            roll = (3 + 2 * sin(phase - .62)) * (1 if relaxed else beat(.04))
        elif clip in ("cheer", "stretch"):
            # An inward pump for the cheer, a slow outward reach for the stretch.
            angle = (14 + 5 * sin(tau * (2*t - .17))) if clip == "cheer" else -4
            result[fore.name] = space_turn(fore, turn("Y", -sign * angle * beat(.04)))
            roll = (8 if clip == "cheer" else -6) * beat(.075)
        elif clip in ("think", "offerHands"):
            roll = (-7 if clip == "think" else 10) * beat(.06)
        else:
            roll = None

        if roll is not None:
            result[wrist.name] = wrist.rotation_quaternion @ turn("Y", sign * roll)
        if clip == "idle":
            # The fingers already have individual closing beats in the V25 take.
            continue
        for i, digit in enumerate(DIGITS):
            for j, joint in enumerate(JOINTS):
                lag = .038 + .013 * i + .010 * j
                if relaxed:
                    flex = (1.8 + 1.2 * sin(phase - tau * lag)) * (.7 + i * .3)
                else:
                    curl = 5.5 if supporting else {
                        "cheer": 13, "offerHands": -2.6, "think": 6, "stretch": -2,
                    }.get(clip, -3)
                    flex = curl * (.64 + .18 * i) * beat(lag)
                bone = bones[f"{digit}_{joint}{suffix}"]
                result[bone.name] = bone.rotation_quaternion @ turn("X", -flex * (.74, 1, .52)[j])
    return result


def fit():
    scene = bpy.context.scene
    rig = bpy.data.objects["Bodice and sleeves"].find_armature()
    anim = rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    try:
        for clip in CLIPS:
            action = anim.action = bpy.data.actions[clip]
            anim.action_slot = action.slots[old[1].identifier]
            times = [k.co.x for k in rotation_curves(rig, action, "hand.L")[0].keyframe_points]
            poses = []
            for t in times:
                scene.frame_set(int(t), subframe=t % 1)
                poses.append(sample(rig.pose.bones, clip, t / times[-1]))
            for name in poses[0]:
                curves = rotation_curves(rig, action, name)
                assert all([k.co.x for k in c.keyframe_points] == times for c in curves)
                write_keys(curves, [p[name] for p in poses])
            action["v32_rotations"] = list(poses[0])
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)


def bake(src):
    # Earlier passes sample the final master too. Only write channels they
    # have not already emitted, preserving the original glTF time grid.
    rig = bpy.data.objects["Bodice and sleeves"].find_armature()
    clips = {a["name"]: a for a in src.doc["animations"]}
    edits = {}
    for name in CLIPS:
        clip = clips[name]
        views = {}
        for c in clip["channels"]:
            if c["target"]["path"] == "rotation":
                output = clip["samplers"][c["sampler"]]["output"]
                views[src.doc["nodes"][c["target"]["node"]]["name"]] = src.doc["accessors"][output]["bufferView"]
        edits[name] = [b for b in bpy.data.actions[name]["v32_rotations"] if views[b] not in src.changes]
    write_rotations(src, rig, edits)
    src.extras["gestureChannels"] = {n: len(bpy.data.actions[n]["v32_rotations"]) for n in CLIPS}


def verify():
    scene = bpy.context.scene
    rig, = [o for o in scene.objects if o.type == "ARMATURE"]
    anim = rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    report = {}
    try:
        for clip in CLIPS:
            action = anim.action = bpy.data.actions[clip]
            anim.action_slot = action.slots[old[1].identifier]
            frame = action.frame_range[1] * .5
            scene.frame_set(int(frame), subframe=frame % 1)
            def x(name):
                return rig.pose.bones[name].head.x
            width = x("hand.L") - x("hand.R")
            elbows = x("lower_arm.L") - x("lower_arm.R")
            if clip in ("idle", "listen"):
                assert .42 < width < .59, (clip, width)
            if clip == "sitSeiza":
                assert .175 < width < .21 and .31 < elbows < .426, (clip, width, elbows)
            report[clip] = dict(wristsMm=round(width * 1000, 1), elbowsMm=round(elbows * 1000, 1))
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)
    return report
