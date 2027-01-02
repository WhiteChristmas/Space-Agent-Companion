"""V30.3. Lift the base during the bow and return the angle down the chain."""

from math import pi, radians, sin

import bpy
from mathutils import Quaternion

from whale_tail_clearance import TAIL
from whale_tracks import rotation_curves, write_rotations

PITCH = {"DS_whale_tail_01": 23, "DS_whale_tail_02": -8, "DS_whale_tail_03": -15}


def fit():
    rig = bpy.data.objects[TAIL].find_armature()
    action = bpy.data.actions["bow"]
    start, end = action.frame_range
    assert end > start and sum(PITCH.values()) == 0
    for name, degrees in PITCH.items():
        curves = rotation_curves(rig, action, name)
        # The first and last samples must still match the standing pose.
        # Start lifting with the torso, before it reaches its deepest bend.
        for row in zip(*(fc.keyframe_points for fc in curves), strict=True):
            time = row[0].co.x
            assert all(k.co.x == time for k in row)
            if start < time < end:
                arc = sin(pi * (time - start) / (end - start))
                pose = Quaternion([k.co.y for k in row])
                pose @= Quaternion((1, 0, 0), radians(degrees) * arc)
                for k, value in zip(row, pose.normalized()):
                    k.co.y = value
        for fc in curves:
            fc.update()


def bake(src):
    rig = bpy.data.objects[TAIL].find_armature()
    write_rotations(src, rig, {"bow": PITCH})


def verify():
    from check_whale_tail import check_actions
    from whale_drape import imported_skirt
    from whale_tail_clearance import KEY

    # Other authoring checks expect the re-imported scene to remain in seiza.
    scene = bpy.context.scene
    frame = scene.frame_current_final
    tail, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and KEY in o.data.shape_keys.key_blocks]
    tracks = [obj.animation_data for obj in (
        tail.find_armature(), tail.data.shape_keys, imported_skirt().data.shape_keys,
    )]
    saved = [(t.action, t.action_slot, t.use_nla) for t in tracks]
    try:
        result = check_actions({"bow"})["bow"]
    finally:
        for track, state in zip(tracks, saved):
            track.action, track.action_slot, track.use_nla = state
        scene.frame_set(int(frame), subframe=frame % 1)
    for key in ("lowerFrames", "flukeFrames", "detachedFrames", "obstacleFrames"):
        assert not result[key], ("bow", key, result[key][:5])
    return result
