"""Keep a single seated tail exit through the back panel and its lining."""

from math import dist

import bpy
import numpy as np
from mathutils.geometry import intersect_ray_tri

from check_whale_seated import visibility
from check_whale_tail import fluke_faces, surface
from whale_drape import END, SETTLED, imported_skirt, smooth
from whale_joints import weight_map
from whale_tail_clearance import KEY, TAIL


def correction(rest, seated):
    """Sculpt in posed metres. The tail bends back towards the waist in seiza."""
    x, y, _ = seated.T
    # Both flukes curl back into the same Y range as the neck. Bound the
    # edit by rest X as well, and ease out before the moving shaft.
    neck = smooth((.320 - y) / .240) * smooth((.310 - rest[:, 0]) / .080)
    root = smooth((-.018 - y) / .087)
    center = -.011 + .04 * y
    # Drop the second bulge below the bow, away from the waist foundation.
    # Keep the embedded end close to the body. Lean the neck into the panel
    # and turn it upwards as it clears the cloth, without pinching it flat.
    rise = .020 * smooth((y + .050) / .170) - .011
    return neck[:, None] * np.column_stack((
        .32 * (center - x),
        .043 * smooth((.022 - y) / .130) - .024,
        -.034 * root + (1 - root) * rise,
    ))


def fit():
    tail = bpy.data.objects[TAIL]
    key = tail.data.shape_keys.key_blocks[KEY]
    scene = bpy.context.scene
    rig = tail.find_armature()
    anim = rig.animation_data
    previous = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    try:
        anim.use_nla = False
        anim.action = bpy.data.actions["sitSeiza"]
        anim.action_slot = anim.action.slots[previous[1].identifier]
        scene.frame_set(END // 2)
        assert rig.matrix_world.is_identity and tail.matrix_world.is_identity
        transforms = {
            b.name: np.array(b.matrix @ b.bone.matrix_local.inverted()) for b in rig.pose.bones
        }
        skin = np.array([
            sum(transforms[name] * w for name, w in weight_map(tail, v).items())
            for v in tail.data.vertices
        ])
        rest = np.array([v.co[:] for v in tail.data.vertices])
        lifted = np.array([v.co[:] for v in key.data])
        posed = np.einsum("ijk,ik->ij", skin[:, :3, :3], lifted) + skin[:, :3, 3]
        offset = correction(rest, posed)
        fin = fluke_faces(tail.data)
        indices = np.array([f.vertices[:] for f in tail.data.polygons])
        assert not offset[indices[fin]].any()
        # Invert only affected vertices. Do not roundtrip distant UV copies,
        # repaint the skin, or disturb the bind pose used by every other clip.
        changed = np.flatnonzero(offset.any(axis=1))
        delta = np.linalg.solve(skin[changed, :3, :3], offset[changed, :, None])
        for i, displacement in zip(changed, delta[:, :, 0], strict=True):
            key.data[i].co = lifted[i] + displacement
    finally:
        anim.action, anim.action_slot, anim.use_nla, frame = previous
        scene.frame_set(int(frame), subframe=frame % 1)


def bake(src):
    # whale_tail_clearance.bake has already serialized the edited TailLift
    # and rotated its normals. Check the actual morph bytes and sole driver.
    nodes = src.doc["nodes"]
    node = next(i for i, n in enumerate(nodes) if n["name"] == TAIL)
    mesh = src.doc["meshes"][nodes[node]["mesh"]]
    assert mesh["extras"]["targetNames"] == [KEY] and mesh["weights"] == [0.]
    part, = mesh["primitives"]
    target, = part["targets"]
    assert {"POSITION", "NORMAL"} <= target.keys()
    view = src.doc["accessors"][target["POSITION"]]["bufferView"]
    delta = np.frombuffer(src.changes[view], dtype="<f4").reshape(-1, 3)
    tail = bpy.data.objects[TAIL]
    key = tail.data.shape_keys.key_blocks[KEY]
    expected = np.array([(a.co - b.co)[:] for a, b in zip(key.data, tail.data.vertices, strict=True)])
    assert np.array_equal(delta, expected[:, (0, 2, 1)] * (1, 1, -1))
    drivers = [clip["name"] for clip in src.doc["animations"] for ch in clip["channels"]
               if ch["target"] == {"node": node, "path": "weights"}]
    assert drivers == ["sitSeiza"], drivers


def segment(a, b):
    hits = []
    for edges, triangle in ((a, b), (b, a)):
        for start, end in zip(edges, edges[1:] + edges[:1]):
            direction = end - start
            p = intersect_ray_tri(*triangle, direction.normalized(), start)
            if p is not None and (p - start).length <= direction.length + 1e-6:
                hits.append(p[:])
    assert len(hits) >= 2, "Unresolved tail intersection"
    # A vertex exactly on the other face can be found from two edges.
    return max(((p, q) for p in hits for q in hits), key=lambda pair: dist(*pair))


def outlet(lines):
    """Require one closed contour per fabric layer, including across UV seams."""
    assert lines, "Missing tail exit"
    points = np.array(lines).reshape(-1, 3)
    # Adjacent lining triangles can contribute segments only 3 µm long.
    near = np.linalg.norm(points[:, None] - points[None, :], axis=2) < 1e-6
    assert (near.sum(axis=1) == 2).all(), "Open or branching tail exit"
    # Each endpoint has exactly one mate on another segment. Traverse from
    # the first endpoint and reject any disconnected second opening.
    np.fill_diagonal(near, False)
    mates = near.argmax(axis=1)
    visited = set()
    end = 0
    while end not in visited:
        visited.add(end)
        end = int(mates[end ^ 1])
    assert end == 0 and len(visited) == len(lines), "Extra tail exit"
    length = 1000 * sum(dist(*pair) for pair in lines)
    width = 1000 * np.ptp(points[:, 0])
    assert 290 < length < 360 and 95 < width < 130, (length, width)
    return dict(lengthMm=round(length, 2), widthMm=round(float(width), 2))


def verify():
    scene = bpy.context.scene
    skirt = imported_skirt()
    tail, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and KEY in o.data.shape_keys.key_blocks]
    assert tail.find_armature().animation_data.action.name == "sitSeiza"
    fin = fluke_faces(tail.data)
    key = tail.data.shape_keys.key_blocks[KEY]
    fins = {i for face in tail.data.polygons if fin[face.index] for i in face.vertices}
    assert all((key.data[i].co - tail.data.vertices[i].co).length < 1e-6 for i in fins)
    dress, shaft = surface(skirt), surface(tail)
    samples = {}
    frame = scene.frame_current_final
    try:
        for f in (SETTLED, 92, END // 2, 148, END - SETTLED):
            scene.frame_set(f)
            graph = bpy.context.evaluated_depsgraph_get()
            pairs = dress(graph).overlap(shaft(graph))
            result = visibility(scene, graph, skirt, tail, pairs)
            assert 0 < len(pairs) <= 145 and result["sampled"] == len(pairs), result
            assert result["exposed"] <= 55 and not result["exposedByLayer"].get(1), result
            cloth = skirt.evaluated_get(graph).data
            skin = tail.evaluated_get(graph).data
            layers = [[], []]
            for i, j in pairs:
                assert not fin[j] and skirt.data.polygons[i].center.z >= .50
                layers[cloth.polygons[i].material_index].append(segment(
                    [cloth.vertices[v].co for v in cloth.polygons[i].vertices],
                    [skin.vertices[v].co for v in skin.polygons[j].vertices],
                ))
            samples[f] = dict(**result, outer=outlet(layers[0]), lining=outlet(layers[1]))
        return samples
    finally:
        scene.frame_set(int(frame), subframe=frame % 1)
