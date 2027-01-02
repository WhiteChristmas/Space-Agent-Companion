"""Small seated-space corrections for contacts that only occur while the skirt settles."""

import bpy
import numpy as np

from whale_drape import START, SETTLED, axes, contact_query, settle_weight


def sweep(pieces, contacts):
    """Map displacements in the fully seated pose to each intermediate pose."""
    scene = bpy.context.scene
    rigs = []
    for obj, _, _, linear in pieces:
        rig = obj.find_armature()
        bones = [rig.pose.bones[g.name] for g in obj.vertex_groups]
        inverse_bind = [b.bone.matrix_local.inverted() for b in bones]
        bindings = [[(g.group, g.weight) for g in v.groups] for v in obj.data.vertices]
        width = max(map(len, bindings))
        joints = np.zeros((len(bindings), width), dtype=int)
        weights = np.zeros_like(joints, dtype=float)
        for i, row in enumerate(bindings):
            for j, (index, weight) in enumerate(row):
                joints[i, j] = index
                weights[i, j] = weight
        rigs.append((obj, bones, inverse_bind, joints, weights, np.linalg.inv(linear)))

    # The rising half retraces this curve. Both directions are checked again
    # on export. Use the actual GLB's linear interpolation between whole keys.
    values = settle_weight(np.arange(START, SETTLED + 1), scene["seated_drape_lead"])
    for half in range(2 * START + 1, 2 * SETTLED + 1):
        scene.frame_set(half // 2, subframe=(half % 2) / 2)
        graph = bpy.context.evaluated_depsgraph_get()
        xyz, transforms = [], []
        for obj, bones, inverse_bind, joints, weights, inverse in rigs:
            assert obj.data.shape_keys.key_blocks["SeatedDrape"].value == 0
            posed = obj.evaluated_get(graph)
            points = np.empty(len(posed.data.vertices) * 3, dtype=np.float32)
            posed.data.vertices.foreach_get("co", points)
            xyz.append(points.reshape(-1, 3).astype(float))
            joints_now = np.array([(bone.matrix @ rest).to_3x3() for bone, rest in zip(bones, inverse_bind)])
            transforms.append(np.einsum("nj,njkl->nkl", weights, joints_now[joints]) @ inverse)
        base = np.concatenate(xyz)
        weight = np.interp(half / 2 - START, np.arange(len(values)), values)
        yield base, weight * np.concatenate(transforms), contacts(base)


def separate(points, origin, groups, pairs):
    # Each pair retains its own skinning matrices. Map the shortest pushes
    # back to the single editable shape and keep coincident UV splits together.
    indices = np.array([triangles for triangles, _, _ in pairs])
    start = np.array([base for _, base, _ in pairs])
    maps = np.array([linear for _, _, linear in pairs])
    aliases = groups[indices]
    for _ in range(40):
        posed = start + np.einsum("ntvij,ntvj->ntvi", maps, points[indices] - origin[indices])
        a, b = posed[:, 0], posed[:, 1]
        normals = axes(a, b)
        dirs = normals.transpose(0, 2, 1)
        left, right = a @ dirs, b @ dirs
        gap = right.min(1) - left.max(1)
        axis = np.where(np.linalg.norm(normals, axis=2) > .99, gap, -np.inf).argmax(1)
        rows = np.arange(len(a))
        direction = normals[rows, axis]
        left, right = left[rows, :, axis], right[rows, :, axis]
        mid = (left.max(1) + right.min(1))[:, None] / 2
        push = np.zeros_like(points)
        count = np.zeros(len(points))
        for k, offset in enumerate((-np.maximum(left - mid + .000009, 0),
                                    np.maximum(mid - right + .000009, 0))):
            shift = offset[:, :, None] * direction[:, None]
            delta = np.linalg.solve(maps[:, k], shift[..., None])[..., 0]
            np.add.at(push, aliases[:, k], delta)
            np.add.at(count, aliases[:, k], offset != 0)
        push /= np.maximum(1, count)[:, None]
        if np.linalg.norm(push, axis=1).max() < 1e-8:
            break
        points += .84 * push[groups]


def clear_folds(pieces, faces, target):
    scene = bpy.context.scene
    frame = scene.frame_current
    origin = np.concatenate([posed for _, _, posed, _ in pieces])
    groups, contacts = contact_query(np.concatenate([rest for _, rest, _, _ in pieces]), faces)
    try:
        poses = list(sweep(pieces, contacts))
    finally:
        scene.frame_set(frame)
    points = target.copy()
    for step in range(12):
        pairs = []
        for base, linear, allowed in poses:
            posed = base + np.einsum("nij,nj->ni", linear, points - origin)
            for i, j in sorted(contacts(posed) - allowed):
                ids = faces[[i, j]]
                pairs.append((ids, base[ids], linear[ids]))
        if not pairs:
            mm = 1000 * np.linalg.norm(points - target, axis=1).max()
            assert mm < 1, ("excessive transition correction in mm", mm)
            print("Seated transition passes", step, "max adjustment mm", mm)
            return points
        separate(points, origin, groups, pairs)
    raise ValueError(f"New contacts remain in {len(pairs)} triangle samples during sitting")
