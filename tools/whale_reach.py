"""V31.1. Route the raised arms around the head and part the two side locks."""

from math import radians
from typing import NamedTuple

import bpy
from mathutils import Quaternion
import numpy as np

from whale_accents import smooth
from whale_acting import write_keys
from whale_drape import smooth as smooth_array
from whale_joints import weight_map
from whale_silhouette import CURL, HAIR, add_key
from whale_tracks import rotation_curves, write_rotations

PAINT = "V31.1 Underarm weights"
ELBOW = "V31.1 Elbow weights"


def shape_curls(obj):
    # Work on top of the V31 silhouette but keep its slider independent.
    mesh = obj.data
    hair = sorted({i for f in mesh.polygons if mesh.materials[f.material_index].name == "Material_hair"
                   for i in f.vertices})
    prior = mesh.shape_keys.key_blocks[HAIR]
    x, y, z = np.array([prior.data[i].co[:] for i in hair]).T
    side_groups = {g.index for g in obj.vertex_groups if g.name.startswith(("DS_hair_31_", "DS_hair_51_"))}
    side = np.array([min(1, sum(g.weight for g in mesh.vertices[i].groups if g.group in side_groups))
                     for i in hair])
    a = abs(x)
    s = smooth_array
    # Raise the middle of the curl over the puff, then turn the two free
    # ends down toward the bow. Leave the fringe line and ears untouched.
    mid = s((1.46-z)/.055) * s((a-.054)/.058) * s((-y-.236)/.036) * s((y+.399)/.069)
    tip = s((a-.097)/.089) * s((1.454-z)/.054) * side
    lower = s((1.422-z)/.086) * s((-y-.255)/.055) * side
    bow = s((-y-.300)/.084) * s((1.455-z)/.057) * side
    back = s((y+.213)/.082) * s((1.47-z)/.157) * s((z-1.01)/.135) * s((a-.042)/.07)
    delta = np.zeros((len(mesh.vertices), 3))
    delta[hair] = .001 * np.column_stack((
        -8 * np.sign(x) * (mid + tip),
        -19 * mid + 32 * back - 27 * tip + 12 * bow,
        11 * mid - 25 * lower - 35 * bow,
    ))
    add_key(obj, CURL, lambda _: delta)


def blend_seams(obj):
    # The tiny edges on either side of the underarm pleat amplify differences
    # in arm weights. Smooth just this transition, leaving UV twins together.
    mesh = obj.data
    mark = mesh.attributes.new(PAINT, "BOOLEAN", "POINT")
    xyz = np.array([v.co[:] for v in mesh.vertices])
    distance = np.linalg.norm(abs(xyz) - (.1165, .174, 1.233), axis=1)
    strength = .62 * (1 - smooth_array((distance - .003) / .016))
    rows = {i: weight_map(obj, mesh.vertices[i]) for i in np.flatnonzero(distance < .029)}
    for side in "LR":
        names = ("chest", "shoulder." + side, "spine", "upper_arm." + side)
        groups = [obj.vertex_groups[n] for n in names]
        ids = [i for i, row in rows.items() if row.keys() == set(names)]
        points = xyz[ids]
        weights = np.array([[rows[i][n] for n in names] for i in ids])
        assert len(ids)
        _, unique = np.unique(points.round(6), axis=0, return_index=True)
        for i, point, prior in zip(ids, points, weights, strict=True):
            if strength[i] < .001:
                continue
            kernel = np.exp(-.5 * np.sum(((points[unique] - point) / .005)**2, axis=1))
            mean = np.average(weights[unique], axis=0, weights=kernel)
            row = prior + strength[i] * (mean - prior)
            if np.argmax(row) != np.argmax(prior):
                continue
            for group, weight in zip(groups, row, strict=True):
                group.add([int(i)], float(weight), "REPLACE")
            mark.data[i].value = True
    mesh.update()


def shape_elbows(obj):
    # Keep the bent sleeve round by drawing its centre towards the forearm.
    # Fade before the puff and the first twist weights. The two existing
    # influences trade the same amount, preserving their sum and the UV seam.
    mesh = obj.data
    mark = mesh.attributes.new(ELBOW, "BOOLEAN", "POINT")
    for vertex in mesh.vertices:
        x = abs(vertex.co.x)
        if not .290 < x < .387:
            continue
        side = "L" if vertex.co.x > 0 else "R"
        lower, upper = "lower_arm." + side, "upper_arm." + side
        row = weight_map(obj, vertex)
        if row.keys() != {lower, upper}:
            continue
        p, q = row[lower], row[upper]
        strength = smooth(min((x - .290) / .023, (.387 - x) / .022))
        transfer = strength * p * q * (.60 + .18 * (p - q))
        obj.vertex_groups[lower].add([vertex.index], p + transfer, "REPLACE")
        obj.vertex_groups[upper].add([vertex.index], q - transfer, "REPLACE")
        mark.data[vertex.index].value = True
    mesh.update()


def write_seams(src):
    from whale_wardrobe import mapping

    obj = bpy.data.objects["Bodice and sleeves"]
    part = src.parts[0]
    ids, _ = mapping(src, part, obj)
    attrs = part["attributes"]
    joints = src.read(attrs["JOINTS_0"], "4B")
    weights = src.read(attrs["WEIGHTS_0"], "4f")
    bones = [src.doc["nodes"][i]["name"] for i in src.doc["skins"][0]["joints"]]
    for attribute, key in ((PAINT, "underarmVertices"), (ELBOW, "elbowVertices")):
        count = 0
        tags = obj.data.attributes[attribute].data
        for vertex, i, tag in zip(obj.data.vertices, ids, tags, strict=True):
            if not tag.value:
                continue
            painted = weight_map(obj, vertex)
            row = tuple(painted[bones[j]] if w else 0 for j, w in zip(joints[i], weights[i], strict=True))
            assert abs(sum(row) - 1) < 1e-5 and min(row) >= 0
            weights[i] = row
            count += 1
        assert count
        src.extras[key] = count
    src.replace(attrs["WEIGHTS_0"], "4f", weights)


class Arm(NamedTuple):
    # Mirrored degrees in armature space, except roll about the upper arm.
    open: float
    forward: float
    reach: float
    lift: float
    roll: float


class Cue(NamedTuple):
    sides: str
    arm: Arm | None
    front: float = 0
    inward: float = 0
    back: float = 0


CUES = {
    "stretch": Cue("LR", Arm(19, 52, 9, -2, 15), 9, 3.06, 13),
    "cheer": Cue("LR", Arm(13, 45, 8, -3, 13), 9, 3.06, 13),
    "hello": Cue("L", Arm(4, 41, -1, 0, 2), 9, 3.06, 13),
    "puzzle": Cue("R", Arm(11, 24, -5, 0, 0)),
    "airHeart": Cue("LR", None, front=7),
    "dance": Cue("LR", None, back=6),
    "shrug": Cue("LR", Arm(-1, 7, 2, 0, 5), 7, 0, 6),
    "shy": Cue("R", Arm(3, 6, -2, 0, -1), front=7),
    # The authored greeting clears the sleeve. The spring tip grazes it
    # during the turn, so lead the rebound with the right root only.
    "tailGreeting": Cue("R", None, front=7, inward=1.5),
}


def locks(cue):
    # Only rotate the roots. The second and third joints keep their runtime
    # spring translations, and no mesh or rest transform changes.
    for side in cue.sides:
        if cue.front:
            name = "DS_hair_51_1_01" if side == "L" else "DS_hair_31_1_01"
            yield name, -cue.front, cue.inward if side == "L" else -cue.inward
        if cue.back:
            yield "DS_hair_06_1_01" if side == "L" else "DS_hair_05_1_01", cue.back, 0


def arms(cue):
    if cue.arm:
        for side in cue.sides:
            yield "shoulder." + side
            yield "upper_arm." + side


def sample(rig, cue, u):
    pose = {}
    phase = min(u, 1 - u)
    strength = smooth(phase / .42)
    clearance = smooth(phase / .30)
    for side in cue.sides if cue.arm else ():
        sign = 1 if side == "L" else -1
        shoulder = rig.pose.bones["shoulder." + side]
        arm = rig.pose.bones["upper_arm." + side]
        spread, forward, reach, lift, roll = (radians(a * strength) for a in cue.arm)
        clavicle = Quaternion((0, 0, 1), -sign * reach) @ Quaternion((0, 1, 0), -lift * sign)
        raise_arm = Quaternion((0, 1, 0), sign * spread) @ Quaternion((1, 0, 0), forward)
        # Express the correction in each bone's own moving axes. Removing
        # the parent's rotation keeps it from lifting the upper arm twice.
        s = shoulder.matrix.to_quaternion()
        a = arm.matrix.to_quaternion()
        pose[shoulder.name] = shoulder.rotation_quaternion @ s.inverted() @ clavicle @ s
        pose[arm.name] = (arm.rotation_quaternion @ a.inverted() @ clavicle.inverted()
                          @ raise_arm @ a @ Quaternion((0, 1, 0), roll * sign))
    for name, pitch, tilt in locks(cue):
        bind = rig.data.bones[name].matrix_local.to_quaternion()
        rotation = (Quaternion((1, 0, 0), radians(pitch * clearance))
                    @ Quaternion((0, 1, 0), radians(tilt * clearance)))
        pose[name] = bind.inverted() @ rotation @ bind
    return pose


def fit():
    scene = bpy.context.scene
    shape_curls(bpy.data.objects["Hair"])
    blend_seams(bpy.data.objects["Bodice and sleeves"])
    shape_elbows(bpy.data.objects["Bodice and sleeves"])
    rig = bpy.data.objects["Bodice and sleeves"].find_armature()
    anim = rig.animation_data
    previous = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    for clip, cue in CUES.items():
        action = anim.action = bpy.data.actions[clip]
        anim.action_slot = action.slots[previous[1].identifier]
        channels = action.layers[0].strips[0].channelbag(anim.action_slot).fcurves
        clock = rotation_curves(rig, action, "head")[0]
        times = [k.co.x for k in clock.keyframe_points]
        # Sample the whole original action before editing either clavicle.
        poses = []
        for t in times:
            scene.frame_set(int(t), subframe=t % 1)
            poses.append(sample(rig, cue, t / times[-1]))
        for name in arms(cue):
            curves = rotation_curves(rig, action, name)
            assert all([k.co.x for k in c.keyframe_points] == times for c in curves)
            write_keys(curves, [p[name] for p in poses])
        for name, _, _ in locks(cue):
            path = rig.pose.bones[name].path_from_id("rotation_quaternion")
            for i in range(4):
                assert not channels.find(path, index=i)
                curve = channels.new(path, index=i)
                curve.keyframe_points.add(len(times))
                for k, t, pose in zip(curve.keyframe_points, times, poses, strict=True):
                    k.co = t, pose[name][i]
                    k.interpolation = "LINEAR"
                curve.update()
    anim.action, anim.action_slot, anim.use_nla, frame = previous
    scene.frame_set(int(frame), subframe=frame % 1)


def bake(src):
    write_seams(src)
    rig = bpy.data.objects["Bodice and sleeves"].find_armature()
    edits = {clip: [*arms(cue), *(n for n, _, _ in locks(cue))] for clip, cue in CUES.items()}
    roots = {n for cue in CUES.values() for n, _, _ in locks(cue)}
    write_rotations(src, rig, edits, new_tracks=roots)
    src.extras["reach"] = edits


def verify():
    rig, = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    report = {}
    for clip, cue in CUES.items():
        action = bpy.data.actions[clip]
        for name, _, _ in locks(cue):
            curves = rotation_curves(rig, action, name)
            for t in action.frame_range:
                q = Quaternion([fc.evaluate(t) for fc in curves]).normalized()
                assert abs(q.w) > .99999, (clip, name, t)
        report[clip] = len(list(arms(cue))) + len(list(locks(cue)))
    return report
