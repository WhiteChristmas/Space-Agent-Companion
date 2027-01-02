"""V30.5. Lift the shaft during the downswing of the standing actions."""

from math import degrees, radians

import bpy
from mathutils import Quaternion

from whale_accents import CHAIN, smooth
from whale_tail_clearance import TAIL
from whale_tracks import rotation_curves, write_rotations
import whale_locks

# The 37 standing clips with measured contacts on V30.41. Bow, sitting,
# greetings with raised flukes and high-energy gestures have their own arcs.
DAILY = frozenset("""
    airHeart bashfulTurn chat clap curiousLean doubleWave explain hello hug
    idle kick laugh listen march nod offerHands pat peek proud puzzle report
    rub shake shiftWeight shrug shy slowBlink stretch surprise sway talk
    think tiptoe wave wink work yawn
""".split())


def compensate(rig, action):
    start, end = action.frame_range
    root = rotation_curves(rig, action, "DS_whale_tail_01")
    # The authored wave reaches its downward pitch at 3/4 of the cycle.
    # Fit a separate amplitude per action, including the smaller listening
    # motion. Keep the lateral swing, hips and all rear skirt tracks intact.
    trough = start + .75 * (end - start)
    down = -degrees(Quaternion([c.evaluate(trough) for c in root]).to_euler().x)
    assert 1.6 < down < 3.9, (action.name, down)
    lift = radians(max(1.25, 3 * down - 3.6))
    for name, share in CHAIN.items():
        curves = rotation_curves(rig, action, name)
        for row in zip(*(fc.keyframe_points for fc in curves), strict=True):
            frame = row[0].co.x
            assert all(k.co.x == frame for k in row)
            t = (frame - start) / (end - start)
            if not .37 < t < 1:
                continue
            envelope = smooth((t-.37)/.29) * smooth((1-t)/.18)
            q = Quaternion([k.co.y for k in row])
            q @= Quaternion((1, 0, 0), share * lift * envelope)
            for k, value in zip(row, q.normalized(), strict=True):
                k.co.y = value
        for fc in curves:
            fc.update()


def fit():
    whale_locks.fit()
    rig = bpy.data.objects[TAIL].find_armature()
    for name in sorted(DAILY):
        compensate(rig, bpy.data.actions[name])


def bake(src):
    whale_locks.bake(src)
    rig = bpy.data.objects[TAIL].find_armature()
    write_rotations(src, rig, {name: CHAIN for name in sorted(DAILY)})


def verify():
    from check_whale_tail import verify_actions

    stats = verify_actions({"talk", "wave", "idle", "listen"})
    for name, row in stats.items():
        for key in ("lowerFrames", "flukeFrames", "detachedFrames"):
            assert not row[key], (name, key, row[key][:5])
    return dict(tipVertices=whale_locks.verify(),
                samples={name: row["samples"] for name, row in stats.items()})
