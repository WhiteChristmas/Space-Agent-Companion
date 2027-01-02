"""Author the seated hem in posed space and export a reversible skirt correction."""

import struct

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from whale_contacts import append_float
from whale_tailor import rotate_normals

KEY = "SeatedDrape"
APRON = "V31 Standing apron"
NODE = "Spring_59_skirt"
START, SETTLED, END = 52, 64, 240


def offsets(key):
    factor = 0 if key.mute else key.value
    return [(v.co - base.co) * factor for v, base in zip(key.data, key.relative_key.data, strict=True)]


def is_skirt(obj):
    return obj.type == "MESH" and (
        obj.name == NODE or (obj.data.shape_keys and KEY in obj.data.shape_keys.key_blocks)
    )


def imported_skirt():
    # Blender imports skinned morphs under the armature, separate from the node.
    obj, = [o for o in bpy.context.scene.objects if is_skirt(o)]
    return obj


def sector_gaps(points):
    x, y, z = points.T
    degrees = np.degrees(np.arctan2(x, -y - 0.277))
    bins = np.floor((degrees + 180) / 10).astype(int) % 36
    gaps = np.full(36, np.inf)
    np.minimum.at(gaps, bins, z * 1000)
    assert np.isfinite(gaps).all()
    return gaps


def validate_frame(obj, name, frame, graph):
    amount = obj.data.shape_keys.key_blocks[KEY].value
    if name != "sitSeiza" or frame <= START or frame >= END - START:
        assert abs(amount) < 1e-6
        return
    mesh = obj.evaluated_get(graph).data
    coords = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", coords)
    points = coords.reshape(-1, 3)
    assert points[:, 2].min() >= 0, ("drape below ground", frame)
    if SETTLED <= frame <= END - SETTLED:
        assert abs(amount - 1) < 1e-6
        assert sector_gaps(points).max() <= 25, ("floating hem", frame)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def displacement(points):
    x, y, height = points.T
    # The seated skirt lies around a vertical axis 277 mm forward of the root.
    depth = y + 0.277
    radius = np.hypot(x, depth)
    rim = smooth((radius - 0.19) / 0.19)
    rim *= 1 - smooth((height - 0.025) / 0.165)
    # Leave the center-front binding and the palm contact area alone.
    rim *= 1 - (1 - smooth((abs(x) - 0.08) / 0.20)) * (1 - smooth((y + 0.76) / 0.32))
    lateral = smooth((abs(x) - 0.23) / 0.13) * (1 - smooth((abs(depth) - 0.115) / 0.142))
    limit = 0.04 + 0.12 * lateral
    # Ease into contact. Raised folds retain their height ordering.
    drop = -limit * np.expm1(-np.maximum(0, height - 0.006) / limit)
    spread = 0.07 * rim * smooth((y + 0.69) / 0.42)
    return np.column_stack((x * spread, depth * spread, -rim * drop))


def axes(a, b):
    """Separating directions for paired triangles: two normals and nine edge crosses."""
    u = np.roll(a, -1, axis=1) - a
    v = np.roll(b, -1, axis=1) - b
    candidates = np.concatenate([
        np.cross(u[:, 0], u[:, 1])[:, None],
        np.cross(v[:, 0], v[:, 1])[:, None],
        np.cross(u[:, :, None], v[:, None]).reshape(-1, 9, 3),
    ], axis=1)
    lengths = np.linalg.norm(candidates, axis=2, keepdims=True)
    unit = candidates / np.maximum(lengths, 1e-20)
    return np.concatenate((unit, -unit), axis=1)


def contact_query(rest, faces):
    # Move duplicates on UV and material boundaries together. Shared corners
    # aren't self-intersections and cannot be separated without opening a seam.
    groups = np.unique(rest.round(5), axis=0, return_inverse=True)[1].reshape(-1)
    triangles = faces.tolist()
    corners = [set(groups[t]) for t in triangles]

    def query(points):
        tree = BVHTree.FromPolygons(points.tolist(), triangles, all_triangles=True)
        return {
            (i, j) for i, j in tree.overlap(tree)
            if i < j and corners[i].isdisjoint(corners[j])
        }

    return groups, query


def verify_transition():
    """Compare the exported drape on/off at identical poses, including half frames."""
    scene = bpy.context.scene
    obj = imported_skirt()
    assert obj.find_armature().animation_data.action.name == "sitSeiza"
    key = obj.data.shape_keys.key_blocks[KEY]
    rest = np.array([v.co[:] for v in obj.data.vertices])
    faces = np.array([f.vertices[:] for f in obj.data.polygons])
    _, contacts = contact_query(rest, faces)

    def sample(mute):
        key.mute = mute
        bpy.context.view_layer.update()
        mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        vertices = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
        mesh.vertices.foreach_get("co", vertices)
        points = vertices.reshape(-1, 3)
        assert points[:, 2].min() >= 0
        return contacts(points)

    steps = np.arange(START, SETTLED + 0.5, 0.5)
    frames = [*steps, *(END - steps), END / 2]
    for t in frames:
        scene.frame_set(int(t), subframe=float(t % 1))
        before, after = sample(True), sample(False)
        extra = after - before
        assert not extra, ("new skirt contacts", t, len(extra))
    return dict(samples=len(frames), added=0, midpointBefore=len(before), midpointAfter=len(after))


def separate_layers(faces, groups, posed, points, extra, *, margin=0.00002, require_axis=True):
    # Keep the original cloth ordering. The shortest escape direction
    # alone can flip a thin return through the adjacent layer.
    i, j = faces[np.array(extra).T]
    old = axes(posed[i], posed[j]).transpose(0, 2, 1)
    separated = (posed[i] @ old).max(1) < (posed[j] @ old).min(1)
    a, b = points[i], points[j]
    normals = axes(a, b)
    left, right = a @ normals.transpose(0, 2, 1), b @ normals.transpose(0, 2, 1)
    gap = right.min(1) - left.max(1)
    valid = separated & (np.linalg.norm(normals, axis=2) > 0.99)
    keep = valid.any(axis=1)
    if require_axis:
        assert keep.all(), "No original separating direction"
    elif not keep.all():
        # A coplanar pair has no consistent direction. Do not invent one
        # while fitting multiple frames. Count it in the exported audit.
        i, j, left, right, gap, normals, valid = [
            arr[keep] for arr in (i, j, left, right, gap, normals, valid)
        ]
    axis = np.where(valid, gap, -np.inf).argmax(axis=1)
    rows = np.arange(len(i))
    direction = normals[rows, axis]
    left, right = left[rows, :, axis], right[rows, :, axis]
    middle = (left.max(1) + right.min(1))[:, None] / 2
    push = np.zeros_like(points)
    for ids, distance in (
        (i, -np.maximum(left - middle + margin, 0)),
        (j, np.maximum(middle - right + margin, 0)),
    ):
        np.add.at(push, groups[ids], distance[:, :, None] * direction[:, None])
    push = push[groups]
    length = np.linalg.norm(push, axis=1)
    return push * np.minimum(0.4, 0.00045 / np.maximum(1e-10, length))[:, None]


def settle_layers(rest, posed, faces, target=None):
    groups, contacts = contact_query(rest, faces)
    baseline = contacts(posed)
    if target is None:
        target = posed + displacement(posed)
    points = target.copy()
    for step in range(32):
        extra = sorted(contacts(points) - baseline)
        if not extra:
            adjustment = np.linalg.norm(points - target, axis=1).max()
            assert adjustment < 0.002, ("excessive local correction", adjustment)
            print("seated drape", step, "passes, max adjustment mm", adjustment * 1000)
            return points
        points += separate_layers(faces, groups, posed, points, extra)
    raise ValueError("New skirt contacts remain at the seated midpoint")


def sculpt(refine=None, *, constrain=False, finish=None):
    scene = bpy.context.scene
    rig = bpy.data.objects["Outer skirt"].find_armature()
    anim = rig.animation_data
    previous = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    anim.action = bpy.data.actions["sitSeiza"]
    anim.action_slot = anim.action.slots[previous[1].identifier]
    scene.frame_set(120)
    graph = bpy.context.evaluated_depsgraph_get()
    pieces, triangles = [], []
    offset = 0
    for label in ("Outer skirt", "Lining"):
        obj = bpy.data.objects[label]
        assert obj.matrix_world.is_identity
        assert bool(obj.data.shape_keys) == (refine is not None)
        bones = [rig.pose.bones[g.name] for g in obj.vertex_groups]
        transforms = np.array([
            np.array(b.matrix @ b.bone.matrix_local.inverted(), dtype=float) for b in bones
        ])
        # Invert the blended linear skinning matrix for each vertex. Applying
        # a world-space drop directly to the rest mesh would push the folds sideways.
        matrices = np.array([
            sum(transforms[g.group] * g.weight for g in v.groups) for v in obj.data.vertices
        ])
        linear = matrices[:, :3, :3]
        rest = np.array([v.co[:] for v in obj.data.vertices])
        posed = np.einsum("nij,nj->ni", linear, rest) + matrices[:, :3, 3]
        evaluated = obj.evaluated_get(graph).data
        assert np.max(abs(posed - np.array([v.co[:] for v in evaluated.vertices]))) < 1e-5
        triangles.append(np.array([f.vertices[:] for f in obj.data.polygons]) + offset)
        pieces.append((obj, rest, posed, linear))
        offset += len(rest)
    if refine is None:
        settled = settle_layers(
            np.concatenate([p[1] for p in pieces]),
            np.concatenate([p[2] for p in pieces]),
            np.concatenate(triangles),
        )
    else:
        # Refine the saved sculpt in its seated pose, preserving hand edits.
        current = []
        for obj, rest, posed, linear in pieces:
            key = obj.data.shape_keys.key_blocks[KEY]
            assert key.value == 0
            delta = np.array([v.co[:] for v in key.data]) - rest
            current.append(posed + np.einsum("nij,nj->ni", linear, delta))
        settled = refine(np.concatenate(current))
        if constrain:
            # Keep the same contact baseline as verify_transition, even when
            # refining a previously authored shape rather than the rest skirt.
            settled = settle_layers(
                np.concatenate([p[1] for p in pieces]),
                np.concatenate([p[2] for p in pieces]),
                np.concatenate(triangles),
                target=settled,
            )
        if finish is not None:
            settled = finish(pieces, np.concatenate(triangles), settled)
    offset = 0
    for obj, rest, posed, linear in pieces:
        move = settled[offset:offset + len(rest)] - posed
        offset += len(rest)
        delta = np.linalg.solve(linear, move[:, :, None])[:, :, 0]
        if refine is None:
            obj.shape_key_add(name="Basis", from_mix=False)
            key = obj.shape_key_add(name=KEY, from_mix=False)
        else:
            key = obj.data.shape_keys.key_blocks[KEY]
        key.data.foreach_set("co", (rest + delta).astype(np.float32).ravel())
        key.value = 0
    anim.action, anim.action_slot, anim.use_nla, frame = previous
    scene.frame_set(int(frame), subframe=frame % 1)


def settle_weight(phase, lead):
    t = np.clip((phase - START) / (SETTLED - START), 0, 1)
    return smooth(t + lead * t * (1 - t))


def apron_weight(phase):
    return smooth((phase - 10) / 34)


def preview_weights(action, frame, amount):
    # The master stores the shortened apron as an editable key. The GLB
    # starts short and animates the complementary offset back to full length.
    phase = min(frame, END - frame) if action == "sitSeiza" else 0
    outer = bpy.data.objects["Outer skirt"].data.shape_keys.key_blocks
    outer[APRON].value = amount * (1 - apron_weight(phase))
    drape = settle_weight(phase, bpy.context.scene.get("seated_drape_lead", 0.0))
    for name in ("Outer skirt", "Lining"):
        bpy.data.objects[name].data.shape_keys.key_blocks[KEY].value = drape


def bake(src, mapping):
    doc = src.doc
    node = next(i for i, n in enumerate(doc["nodes"]) if n.get("name") == NODE)
    mesh = doc["meshes"][doc["nodes"][node]["mesh"]]
    assert len(mesh["primitives"]) == 2 and not mesh.get("weights")
    mesh["weights"] = [0.0]
    mesh.setdefault("extras", {})["targetNames"] = [KEY]
    ease_apron = APRON in bpy.data.objects["Outer skirt"].data.shape_keys.key_blocks
    if ease_apron:
        mesh["weights"].append(0.0)
        mesh["extras"]["targetNames"].append("ApronEase")
    for part, label in zip(mesh["primitives"], ("Outer skirt", "Lining")):
        obj = bpy.data.objects[label]
        ids, indices = mapping(src, part, obj)
        keys = obj.data.shape_keys.key_blocks
        shorten = ease_apron and label == "Outer skirt"
        # V50 adds a greeting-only correction after both sitting channels.
        expected = ["Basis", KEY] + ([APRON] if shorten else [])
        if "GreetingFold" in keys:
            expected.append("GreetingFold")
        assert list(keys.keys()) == expected and not part.get("targets")
        # Read the actual V24.56 edits staged by transfer(), including the seam.
        def staged(name):
            view = doc["accessors"][part["attributes"][name]]["bufferView"]
            return list(struct.iter_unpack("<3f", src.changes[view]))

        rest, normals = staged("POSITION"), staged("NORMAL")
        delta = np.zeros((len(rest), 3))
        for i, target in enumerate(ids):
            x, y, z = keys[KEY].data[i].co - keys["Basis"].data[i].co
            delta[target] = x, z, -y
        if ease_apron:
            # Unfold the shortened standing apron before applying the original
            # knee correction. The lining shares the channel but never moves.
            release = np.zeros_like(delta)
            if shorten:
                for target, (x, y, z) in zip(ids, offsets(keys[APRON]), strict=True):
                    release[target] = -x, -z, y
                assert not np.any(release[src.extras["liningAnchors"]])
            neutral = np.array(rest) + release
            baseline = normals.copy()
            if shorten:
                rotate_normals(rest, neutral, indices, baseline)
            unfold = {
                "POSITION": append_float(src, release, "VEC3"),
                "NORMAL": append_float(src, np.subtract(baseline, normals), "VEC3"),
            }
            rest, normals = neutral, baseline
        updated = normals.copy()
        rotate_normals(rest, np.array(rest) + delta, indices, updated)
        part["targets"] = [{
            "POSITION": append_float(src, delta, "VEC3"),
            "NORMAL": append_float(src, np.subtract(updated, normals), "VEC3"),
        }]
        if ease_apron:
            part["targets"].append(unfold)
    clip = next(c for c in doc["animations"] if c["name"] == "sitSeiza")
    time = clip["samplers"][0]["input"]
    seconds = np.array([v for v, in src.read(time, "f")])
    assert len(seconds) == 241 and seconds[0] == 0 and seconds[-1] == 10
    # Let the cloth keep settling for six frames after the hips stop at 58.
    phase = np.minimum(seconds, seconds[-1] - seconds) * 24
    amount = settle_weight(phase, bpy.context.scene.get("seated_drape_lead", 0.0))
    weights = amount[:, None]
    if ease_apron:
        weights = np.column_stack((amount, apron_weight(phase)))
    out = append_float(src, weights.reshape(-1, 1), "SCALAR")
    clip["channels"].append({
        "sampler": len(clip["samplers"]), "target": {"node": node, "path": "weights"}
    })
    clip["samplers"].append({"input": time, "output": out, "interpolation": "LINEAR"})
