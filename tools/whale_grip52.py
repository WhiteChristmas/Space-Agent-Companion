"""V52. Roll the wrist around the lifted fold and close the thumb and index in sequence."""

from itertools import combinations

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

from whale_acting import write_keys
from whale_gather50 import carry, TRACKS
from whale_gestures import space_turn
from whale_pinch41 import CLIP, HAND, greeting_pose
from whale_tracks import rotation_curves
from whale_upper_rig import DIGITS, JOINTS, ease, turn


def pose(rig, t):
    bones = rig.pose.bones

    def phase(lag=0):
        return ease((t - .25 - lag) / .15) * ease((.76 + lag - t) / .15)

    reach = phase(-.01)
    close = phase(.005)
    # Clear the ruffled cuff on the approach. Only settle the palm once the fold rises.
    peak = ease((t - .39) / .095) * ease((.628 - t) / .076)
    wrist = bones[HAND]
    thumb = bones["thumb_distal.R"]
    index = bones["index_distal.R"]
    # Changing only the wrist angle would drag the fingertips through the fold.
    pivot = (thumb.head + index.head) * .5
    roll = turn("Y", 4 * reach) @ turn("Z", -4 * reach)
    radius = wrist.head - pivot
    shift = (roll @ radius - radius) + Vector((-.008, .002, .001)) * reach
    shift += Vector((.001, .0045, -.0017)) * peak
    changes = {name: bones[name].rotation_quaternion.copy() for name in TRACKS}
    if reach:
        changes.update(zip(TRACKS, carry(rig, shift), strict=True))
        basis = wrist.matrix.to_quaternion()
        changes[HAND] = changes[HAND] @ basis.inverted() @ roll @ basis
    # Stagger the knuckles. Fan the last two fingers away from a sideways pull.
    for name, pitch, curl, weight in (
        ("thumb_proximal", 20.5, 11 - 2 * peak, close),
        ("index_proximal", 10, -27, close),
        ("index_intermediate", 14, -21, phase(.018)),
        ("index_distal", 2, -24, phase(.030)),
        ("middle_proximal", 3, 0, close),
        ("little_proximal", -2, 7, phase(.016)),
        ("ring_proximal", 1, 3, phase(.012)),
    ):
        b = bones[name + ".R"]
        changes[b.name] = (space_turn(b, turn("X", pitch * weight) @ turn("Y", curl * weight))
                           if weight else b.rotation_quaternion.copy())
    return changes


def fit():
    rig = bpy.data.objects["Outer skirt"].find_armature()
    scene, anim = bpy.context.scene, rig.animation_data
    old = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    bases = [(b, b.matrix_basis.copy()) for b in rig.pose.bones]
    try:
        anim.use_nla = False
        action = anim.action = bpy.data.actions[CLIP]
        anim.action_slot = action.slots[old[1].identifier]
        for b, _ in bases:
            b.matrix_basis = Matrix.Identity(4)
        times = [k.co.x for k in rotation_curves(rig, action, HAND)[0].keyframe_points]
        rows = []
        for frame in times:
            scene.frame_set(int(frame), subframe=frame % 1)
            rows.append(pose(rig, frame / times[-1]))
        for name in rows[0]:
            curves = rotation_curves(rig, action, name)
            assert all([k.co.x for k in c.keyframe_points] == times for c in curves)
            write_keys(curves, [p[name] for p in rows])
        action["v52_rotations"] = list(rows[0])
    finally:
        for bone, basis in bases:
            bone.matrix_basis = basis
        anim.action, anim.action_slot, anim.use_nla, frame = old
        scene.frame_set(int(frame), subframe=frame % 1)


def bake(src):
    # V32, V40 and V41 already serialize these joints from the final master.
    names = list(bpy.data.actions[CLIP]["v52_rotations"])
    assert len(names) == 10
    clip = next(a for a in src.doc["animations"] if a["name"] == CLIP)
    for name in names:
        (channel,) = [c for c in clip["channels"] if c["target"]["path"] == "rotation"
                      and src.doc["nodes"][c["target"]["node"]]["name"] == name]
        output = clip["samplers"][channel["sampler"]]["output"]
        assert src.doc["accessors"][output]["bufferView"] in src.changes, name
    src.extras["greetingGrip"] = names


def measure():
    """Check the re-imported skin, including the forearm twist weights at the cuff."""
    with greeting_pose() as (scene, body, skirt, end):
        digits = ("thumb", *DIGITS)
        fingers = {d: set() for d in digits}
        tips = {d: [] for d in digits}
        digit_by_bone = {f"{d}_{joint}.R": d for d in digits for joint in JOINTS}
        arm = set()
        for v in body.data.vertices:
            if not v.groups:
                continue
            group = max(v.groups, key=lambda g: g.weight)
            name = body.vertex_groups[group.group].name
            if name in (HAND, "lower_arm.R", "lower_arm_twist.R"):
                arm.add(v.index)
            elif name in digit_by_bone:
                d = digit_by_bone[name]
                fingers[d].add(v.index)
                arm.add(v.index)
                if name == d + "_distal.R":
                    tips[d].append(v.index)
        faces = [p.vertices[:] for p in body.data.polygons if arm.issuperset(p.vertices)]
        cloth = [p.vertices[:] for p in skirt.data.polygons]
        assert faces and all(tips.values())
        points = np.empty((len(body.data.vertices), 3), np.float32)
        fabric = np.empty((len(skirt.data.vertices), 3), np.float32)

        # Compact per-finger surfaces exclude the shared webbing at the knuckles.
        sections = []
        for d, ids in fingers.items():
            local = {index: i for i, index in enumerate(sorted(ids))}
            tris = [[local[i] for i in face] for face in faces if ids.issuperset(face)]
            assert tris
            sections.append((list(local), tris))
        active = sorted(arm)
        local = {index: i for i, index in enumerate(active)}
        tris = [[local[i] for i in face] for face in faces]
        hold = []
        samples = int(np.ceil(4 * end)) + 1
        for frame in np.linspace(0, end, samples):
            scene.frame_set(int(frame), subframe=float(frame % 1))
            graph = bpy.context.evaluated_depsgraph_get()
            for obj, buf in ((body, points), (skirt, fabric)):
                obj.evaluated_get(graph).data.vertices.foreach_get("co", buf.ravel())
            tree = BVHTree.FromPolygons(fabric.tolist(), cloth, all_triangles=True)
            cuff = BVHTree.FromPolygons(points[active].tolist(), tris, all_triangles=True)
            assert not tree.overlap(cuff), ("cuff or hand through skirt", frame)
            fingers_bvh = [BVHTree.FromPolygons(points[ids].tolist(), faces, all_triangles=True)
                           for ids, faces in sections]
            for a, b in combinations(range(len(digits)), 2):
                assert not fingers_bvh[a].overlap(fingers_bvh[b]), (digits[a], digits[b], frame)
            if .4 <= frame / end <= .6:
                thumb, index = (points[tips[d]] for d in ("thumb", "index"))
                separation = np.linalg.norm(thumb[:, None, :] - index, axis=2).min()
                hold.append([min(tree.find_nearest(p)[3] for p in tip) for tip in (thumb, index)]
                            + [float(separation)])
        values = np.array(hold) * 1000
        spans = np.stack((values.min(axis=0), values.max(axis=0)), axis=1).round(3)
        return dict(samples=samples, hold=len(hold), thumbMm=spans[0].tolist(),
                    indexMm=spans[1].tolist(), padVertexGapMm=spans[2].tolist())


def verify():
    stats = measure()
    assert stats["samples"] == 251 and stats["hold"] == 51, stats
    for name, limit in (("thumbMm", 6), ("indexMm", 4.5), ("padVertexGapMm", 9)):
        low, high = stats[name]
        assert 1 < low <= high < limit, stats
    return stats
