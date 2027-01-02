"""Restore tail clearance as the body settles from cheers, dancing and jumping."""
from math import radians

import bpy
from mathutils import Quaternion

from whale_tail_clearance import TAIL
from whale_tracks import rotation_curves, write_rotations

# Start, full lift, end of plateau, peak pitch in degrees.
CUES = {
    "cheer": (.32, .64, .82, 10),
    "dance": (.30, .62, .84, 11),
    "jump": (.33, .64, .81, 9),
}
# Counter-rotate the downstream joints to retain the swing of the flukes.
CHAIN = {"DS_whale_tail_01": 1, "DS_whale_tail_02": -.4, "DS_whale_tail_03": -.6}


def smooth(t):
    t = max(0, min(1, t))
    return t * t * (3 - 2 * t)


def fit():
    rig = bpy.data.objects[TAIL].find_armature()
    for clip, (begin, rise, hold, degrees) in CUES.items():
        action = bpy.data.actions[clip]
        start, end = action.frame_range
        for name, gain in CHAIN.items():
            curves = rotation_curves(rig, action, name)
            for row in zip(*(fc.keyframe_points for fc in curves), strict=True):
                time = row[0].co.x
                assert all(k.co.x == time for k in row)
                t = (time - start) / (end - start)
                if not begin < t < 1:
                    continue
                amount = smooth((t - begin) / (rise - begin)) * smooth((1 - t) / (1 - hold))
                pose = Quaternion([k.co.y for k in row])
                pose @= Quaternion((1, 0, 0), radians(degrees) * gain * amount)
                for k, value in zip(row, pose.normalized()):
                    k.co.y = value
            for fc in curves:
                fc.update()


def bake(src):
    rig = bpy.data.objects[TAIL].find_armature()
    write_rotations(src, rig, {name: CHAIN for name in CUES})


def verify():
    from check_whale_tail import validate_accents, verify_actions

    samples = verify_actions(set(CUES), half_steps=True)
    validate_accents(samples)
    return samples
