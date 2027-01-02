"""V50. Give the left cuff clearance as the seated cloth settles."""

import bpy

from whale_gestures import space_turn
from whale_tracks import rotation_curves
from whale_upper_rig import ease, turn


def fit():
    # V32 exports this track from the final master. Keep both the standing
    # and fully seated keys untouched, including the support at frames 64–176.
    scene = bpy.context.scene
    rig = bpy.data.objects["Outer skirt"].find_armature()
    anim = rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    try:
        anim.use_nla = False
        action = anim.action = bpy.data.actions["sitSeiza"]
        anim.action_slot = action.slots[old[1].identifier]
        name = "upper_arm.L"
        assert name in action["v32_rotations"]
        curves = rotation_curves(rig, action, name)
        edits = {}
        for i, key in enumerate(curves[0].keyframe_points):
            t = key.co.x
            phase = min(t, 240 - t)
            if not 52 < phase < 64:
                continue
            scene.frame_set(int(t), subframe=t % 1)
            amount = ease((phase - 52) / 7) * ease((64 - phase) / 4)
            edits[i] = space_turn(rig.pose.bones[name], turn("X", -.42 * amount)).normalized()
        assert len(edits) == 22, "Expected the 24 fps sitSeiza key grid"
        for i, rotation in edits.items():
            for curve, value in zip(curves, rotation):
                curve.keyframe_points[i].co.y = value
        for curve in curves:
            curve.update()
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)
