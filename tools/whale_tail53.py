"""V53. Round the tail's seated turn as it leaves the back panel."""

from math import ceil, cos, radians, sin

import bpy
import numpy as np
from mathutils import Vector

from check_whale_seated import VIEWS
from check_whale_tail import fluke_faces, surface
from whale_drape import END, imported_skirt, smooth
from whale_fluke43 import outlet, segment
from whale_joints import weight_map
from whale_tail_clearance import KEY, TAIL


def correction(rest, seated):
    """Resolve the bend on the posed shaft, in metres, before inverse skinning."""
    x, y, z = seated.T
    # Leave the embedded anchor and free shaft alone. The flukes fold back
    # beside the shaft at this frame, so also gate by the original mesh.
    neck = smooth((y + .081) / .090) * smooth((.275 - y) / .170)
    neck *= smooth((.310 - rest[:, 0]) / .080)

    # The seated shaft slopes up and slightly to one side. Ease in at the
    # fabric, then let the section expand again as the tail clears the folds.
    dy = y - .038
    dx = x + .011 - .04 * y
    dz = z - (.222 + .27 * dy)
    turn = np.tanh(dy / .048)
    along = .057 * turn
    # Compress the top arc along its length so it does not stretch around
    # the bend. Roll just the upper right flank away from the moving ribbon.
    top = smooth((dz + .005) / .045)
    ribbon = smooth((y - .065) / .056) * smooth((x + .010) / .062) * smooth((z - .225) / .055)
    return neck[:, None] * np.column_stack((
        .004 + (.06 + .15 * turn) * dx - .07 * along - .006 * ribbon,
        .011 + .01 * dz + .07 * dx - .009 * turn * top,
        .006 + (-.11 + .39 * turn) * dz - .01 * along,
    ))


def apply():
    """Edit only the existing TailLift key in an opened V52 master."""
    scene = bpy.context.scene
    tail = bpy.data.objects[TAIL]
    key = tail.data.shape_keys.key_blocks[KEY]
    rig = tail.find_armature()
    anim = rig.animation_data
    previous = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    try:
        anim.use_nla = False
        anim.action = bpy.data.actions["sitSeiza"]
        anim.action_slot = anim.action.slots[previous[1].identifier]
        scene.frame_set(END // 2)
        assert tail.matrix_world.is_identity and rig.matrix_world.is_identity
        bones = {b.name: np.array(b.matrix @ b.bone.matrix_local.inverted()) for b in rig.pose.bones}
        skin = np.array([
            sum(bones[name] * w for name, w in weight_map(tail, v).items())
            for v in tail.data.vertices
        ])
        rest = np.array([v.co[:] for v in tail.data.vertices])
        lifted = np.array([v.co[:] for v in key.data])
        seated = np.einsum("nij,nj->ni", skin[:, :3, :3], lifted) + skin[:, :3, 3]
        move = correction(rest, seated)
        faces = np.array([f.vertices[:] for f in tail.data.polygons])
        assert not move[faces[fluke_faces(tail.data)]].any()
        changed = np.flatnonzero(move.any(axis=1))
        peak = float(np.linalg.norm(move, axis=1).max())
        assert 0 < peak < .024
        delta = np.linalg.solve(skin[changed, :3, :3], move[changed, :, None])
        for i, displacement in zip(changed, delta[:, :, 0], strict=True):
            key.data[i].co = lifted[i] + displacement
        return dict(vertices=len(changed), peakMm=round(1000 * peak, 3))
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = previous
        scene.frame_set(int(frame), subframe=frame % 1)


def exposed_arc(scene, graph, lines, pitch):
    """Sample at most 1 mm apart. Count each visible span only once per pitch."""
    grade = radians(pitch)
    views = {
        angle: Vector((sin(radians(angle)) * cos(grade),
                       cos(radians(angle)) * cos(grade), sin(grade)))
        for angle in VIEWS
    }
    lengths = dict.fromkeys(views, 0.)
    shown = 0.
    samples = 0
    for start, end in lines:
        start, end = Vector(start), Vector(end)
        span = end - start
        mm = span.length * 1000
        pieces = max(1, ceil(mm))
        samples += pieces
        for i in range(pieces):
            point = start + span * ((i + .5) / pieces)
            seen = False
            for angle, direction in views.items():
                hit, pos, *_ = scene.ray_cast(graph, point + direction * 2, -direction, distance=2.001)
                if hit and (pos - point).length <= .00025:
                    lengths[angle] += mm / pieces
                    seen = True
            if seen:
                shown += mm / pieces
    return dict(samples=samples, exposedMm=round(shown, 2),
                byAngleMm={a: round(n, 2) for a, n in lengths.items()})


def measure():
    """Supplement the V43 closed-loop check with length-weighted rear views."""
    scene = bpy.context.scene
    skirt = imported_skirt()
    tail, = [obj for obj in scene.objects if obj.type == "MESH" and obj.data.shape_keys
             and KEY in obj.data.shape_keys.key_blocks]
    assert tail.find_armature().animation_data.action.name == "sitSeiza"
    frame = scene.frame_current_final
    try:
        scene.frame_set(END // 2)
        graph = bpy.context.evaluated_depsgraph_get()
        cloth = skirt.evaluated_get(graph).data
        skin = tail.evaluated_get(graph).data
        pairs = surface(skirt)(graph).overlap(surface(tail)(graph))
        lines = [segment(
            [cloth.vertices[v].co for v in cloth.polygons[i].vertices],
            [skin.vertices[v].co for v in skin.polygons[j].vertices],
        ) for i, j in pairs if cloth.polygons[i].material_index == 0]
        outer = outlet(lines)
        angles = {pitch: exposed_arc(scene, graph, lines, pitch) for pitch in (0, 20, 35)}
        return dict(frame=END // 2, outer=outer, byPitch=angles)
    finally:
        scene.frame_set(int(frame), subframe=frame % 1)


def verify():
    result = measure()
    for pitch, limit in ((0, 205.), (20, 195.), (35, 110.)):
        view = result["byPitch"][pitch]
        assert view["byAngleMm"][0] < 1., (pitch, view)
        assert view["exposedMm"] < limit, (pitch, view)
    return result
