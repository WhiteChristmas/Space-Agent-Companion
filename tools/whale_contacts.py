"""V24.54 hand skinning, torso details and knee compression for the local whale."""

from math import exp

import bpy
from mathutils import Quaternion


def branches(mesh, side, cut):
    sign = 1 if side == "L" else -1
    allowed = {v.index: [] for v in mesh.vertices if sign * v.co.x > cut}
    for edge in mesh.edges:
        a, b = edge.vertices
        if a in allowed and b in allowed:
            allowed[a].append(b)
            allowed[b].append(a)
    while allowed:
        cluster = [next(iter(allowed))]
        for v in cluster:
            if v in allowed:
                cluster.extend(allowed.pop(v))
        yield set(cluster)


def ease(t):
    t = max(0, min(t, 1))
    return t * t * (3 - 2 * t)


def fingers(o):
    """Keep the middle phalanx rigid between flexion zones and fan the pinky."""
    for side in "LR":
        hand = o.vertex_groups["hand." + side]
        base = o.vertex_groups["middle_proximal." + side]
        mid = o.vertex_groups["middle_intermediate." + side]
        for v in o.data.vertices:
            x, y, _z = v.co
            x = abs(x)
            if not (
                0.670 < x < 0.728
                and -0.261 < y < -0.223
                and (v.co.x > 0) == (side == "L")
            ):
                continue
            f = (
                ease((x - 0.675) / 0.009)
                * ease((0.726 - x) / 0.014)
                * ease((y + 0.257) / 0.006)
                * ease((-0.226 - y) / 0.008)
            )
            if not f:
                continue
            h = 0.36 * ease((0.688 - x) / 0.013)
            m = 0.68 * ease((x - 0.711) / 0.010)
            weights = {hand.index: h, mid.index: m, base.index: 1 - h - m}
            old = {g.group: g.weight for g in v.groups}
            blended = {
                idx: old.get(idx, 0) * (1 - f) + weights.get(idx, 0) * f
                for idx in old.keys() | weights.keys()
            }
            keep = sorted(blended, key=blended.get, reverse=True)[:4]
            total = sum(blended[i] for i in keep)
            for idx in old:
                o.vertex_groups[idx].remove([v.index])
            for idx in keep:
                if blended[idx] > 0:
                    o.vertex_groups[idx].add([v.index], blended[idx] / total, "REPLACE")
        for c in branches(o.data, side, 0.684):
            y = sum(o.data.vertices[i].co.y for i in c) / len(c)
            if y > -0.211:
                for i in c:
                    v = o.data.vertices[i]
                    v.co.y += 0.007 * ease((abs(v.co.x) - 0.684) / 0.044)
                    for key in o.data.shape_keys.key_blocks:
                        key.data[i].co.y += 0.007 * ease((abs(v.co.x) - 0.684) / 0.044)


def sync_fingers(o, skin):
    from mathutils.kdtree import KDTree

    tree = KDTree(len(o.data.vertices))
    for v in o.data.vertices:
        tree.insert(v.co, v.index)
    tree.balance()
    pairs = []
    for v in skin.data.vertices:
        if abs(v.co.x) < 0.674:
            continue
        _co, i, d = tree.find(v.co)
        assert d < 0.0001, (v.index, d)
        pairs.append((v.index, i, o.data.vertices[i].co.copy()))
    fingers(o)
    for j, i, rest in pairs:
        v = skin.data.vertices[j]
        u = o.data.vertices[i]
        v.co += u.co - rest
        for g in list(v.groups):
            skin.vertex_groups[g.group].remove([j])
        for g in u.groups:
            if g.weight > 0:
                skin.vertex_groups[o.vertex_groups[g.group].name].add(
                    [j], g.weight, "REPLACE"
                )


def kneel(o):
    for sign, side in [(1, "L"), (-1, "R")]:
        key = o.shape_key_add(name="Knee fold." + side, from_mix=False)
        for v in key.data:
            x, y, z = v.co
            if x * sign <= 0 or not 0.17 < z < 1.00:
                continue
            # Linear skinning on the dressed mesh needs an earlier fold and
            # a small lengthwise adjustment at the back of the knee.
            if not o.modifiers[0].use_deform_preserve_volume:
                v.co.z -= (
                    0.012
                    * ease((y + 0.261) / 0.032)
                    * ease((0.05 - abs(z - 0.576)) / 0.037)
                )
            cap = -0.266 + 0.183 * abs(z - 0.566)
            t = ease((z - 0.18) / 0.07) * ease((0.98 - z) / 0.08)
            v.co.y -= 0.5 * (y - cap + ((y - cap) ** 2 + 0.0001) ** 0.5) * t
        driver = key.driver_add("value").driver
        var = driver.variables.new()
        var.name = "w"
        var.type = "TRANSFORMS"
        target = var.targets[0]
        target.id = o.find_armature()
        target.bone_target = "lower_leg." + side
        target.transform_type = "ROT_W"
        target.rotation_mode = "QUATERNION"
        target.transform_space = "LOCAL_SPACE"
        driver.expression = (
            "1-smoothstep(0.32,0.88,abs(w))"
            if o.modifiers[0].use_deform_preserve_volume
            else "1-smoothstep(0.38,0.96,abs(w))"
        )


def torso(o):
    # Broad rib cage and lumbar contours, with smaller clavicle and back relief.
    for v in o.data.vertices:
        x, y, z = v.co
        if abs(x) > 0.12 or not 0.985 < z < 1.42:
            continue
        a = abs(x)
        mask = (
            ease((0.12 - a) / 0.05) * ease((z - 0.985) / 0.06) * ease((1.42 - z) / 0.04)
        )

        def bell(u, width):
            return exp(-((u / width) ** 2))

        front = ease((-0.26 - y) / 0.05)
        back = ease((y + 0.264) / 0.055)
        clavicle = bell(z - 1.331 - 0.32 * a, 0.012) * bell(a - 0.055, 0.044)
        spine = bell(x, 0.013) * bell(z - 1.22, 0.145)
        scapula = bell(a - 0.055, 0.034) * bell(z - 1.295, 0.052)
        dy = mask * (
            back * (0.005 * scapula - 0.004 * spine + 0.007 * bell(z - 1.118, 0.067))
            + front
            * (
                0.008 * bell(z - 1.15, 0.053)
                - 0.003 * clavicle
                - 0.004 * bell(z - 1.065, 0.038)
            )
        )
        dx = x * mask * (0.064 * bell(z - 1.17, 0.052) - 0.032 * bell(z - 1.24, 0.046))
        for p in [v] + [k.data[v.index] for k in o.data.shape_keys.key_blocks]:
            p.co.x += dx
            p.co.y += dy


# Local indices after splitting the V24.42 lower garment. The inner edge
# sits behind the waist seam; never offset the welded waist anchors.
INNER = (344, 345, 347, 351, 357, 355, 362, 273)
EDGE = (342, 343, 346, 349, 353, 354, 360, 364, 369, 401)
HIP_ROWS = (
    (INNER, 0.35),
    ((319, 332, 333, 317), 1.0),
    ((331, 329, 316, 318), 0.5),
    ((338, 315), 0.65),
)


def waist(legs):
    assert len(legs.data.vertices) == 3098
    for idx in INNER + EDGE:
        v = legs.data.vertices[idx]
        assert -0.33 < v.co.y < -0.29 and 0.88 < v.co.z < 1.02
        v.co.y += 0.015 if idx in INNER else 0.006
    for row, amount in HIP_ROWS:
        for idx in row:
            v = legs.data.vertices[idx]
            names = {legs.vertex_groups[g.group].name for g in v.groups}
            assert names in ({"hips", "upper_leg.R"}, {"hips", "upper_leg.L"})
            for name in names:
                legs.vertex_groups[name].add(
                    [idx], amount if name == "hips" else 1 - amount, "REPLACE"
                )


def correct(base):
    torso(base)
    sync_fingers(base, bpy.data.objects["Visible skin"])
    kneel(base)
    legs = bpy.data.objects["Legs and stockings"]
    waist(legs)
    legs.shape_key_add(name="Basis")
    kneel(legs)
    base.data.update()


def append_float(src, rows, kind):
    width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[kind]
    view = len(src.doc["bufferViews"])
    src.doc["bufferViews"].append({"buffer": 0, "byteLength": 0})
    idx = len(src.doc["accessors"])
    src.doc["accessors"].append(
        {
            "bufferView": view,
            "componentType": 5126,
            "count": len(rows),
            "type": kind,
            "min": [],
            "max": [],
        }
    )
    src.replace(idx, str(width) + "f", rows)
    return idx


def bake(src, mapping):
    doc = src.doc
    nodes = doc["nodes"]
    body = next(i for i, n in enumerate(nodes) if n.get("name") == "Body")
    mesh = doc["meshes"][nodes[body]["mesh"]]
    assert not any("targets" in p for p in src.parts)
    names = [nodes[i]["name"] for i in doc["skins"][nodes[body]["skin"]]["joints"]]
    skin = bpy.data.objects["Visible skin"]
    ids, _ = mapping(src, src.parts[3], skin)
    attr = src.parts[3]["attributes"]
    joints = src.read(attr["JOINTS_0"], "4B")
    weights = src.read(attr["WEIGHTS_0"], "4f")
    for v, i in zip(skin.data.vertices, ids):
        if abs(v.co.x) < 0.674:
            continue
        pairs = [
            (names.index(skin.vertex_groups[g.group].name), g.weight)
            for g in v.groups
            if g.weight > 0
        ]
        assert 0 < len(pairs) <= 4 and abs(sum(w for j, w in pairs) - 1) < 1e-5
        pairs.extend([(0, 0)] * (4 - len(pairs)))
        joints[i], weights[i] = zip(*pairs)
    src.replace(attr["JOINTS_0"], "4B", joints)
    src.replace(attr["WEIGHTS_0"], "4f", weights)
    # The two knees bend together in sitSeiza. Other clips retain the rest shape.
    legs = bpy.data.objects["Legs and stockings"]
    mesh["weights"] = [0.0]
    mesh.setdefault("extras", {})["targetNames"] = ["KneeFold"]
    for part in src.parts:
        n = doc["accessors"][part["attributes"]["POSITION"]]["count"]
        delta = [(0.0, 0.0, 0.0)] * n
        if part is src.parts[4]:
            ids, _ = mapping(src, part, legs)
            assert not set(src.extras["waistAnchors"]).intersection(
                ids[i] for i in INNER + EDGE
            )
            legattr = part["attributes"]
            lj = src.read(legattr["JOINTS_0"], "4B")
            lw = src.read(legattr["WEIGHTS_0"], "4f")
            for row, amount in HIP_ROWS:
                for idx in row:
                    i = ids[idx]
                    lw[i] = tuple(
                        (amount if names[j] == "hips" else 1 - amount) if w > 0 else 0
                        for j, w in zip(lj[i], lw[i])
                    )
                    assert abs(sum(lw[i]) - 1) < 1e-5
            src.replace(legattr["WEIGHTS_0"], "4f", lw)
            keys = legs.data.shape_keys.key_blocks
            for v, i in zip(legs.data.vertices, ids):
                dy, dz = (
                    sum(keys["Knee fold." + side].data[v.index].co[axis] - v.co[axis] for side in "LR")
                    for axis in (1, 2)
                )
                delta[i] = (0.0, dz, -dy)
        part["targets"] = [{"POSITION": append_float(src, delta, "VEC3")}]
    clip = next(a for a in doc["animations"] if a["name"] == "sitSeiza")
    values = []
    inputs = set()
    for side in "LR":
        chan = next(
            c
            for c in clip["channels"]
            if c["target"]["path"] == "rotation"
            and nodes[c["target"]["node"]]["name"] == "lower_leg." + side
        )
        sampler = clip["samplers"][chan["sampler"]]
        inputs.add(sampler["input"])
        assert sampler.get("interpolation", "LINEAR") == "LINEAR"
        x, y, z, w = nodes[chan["target"]["node"]]["rotation"]
        rest = Quaternion((w, x, y, z)).normalized()
        values.append(
            [
                1
                - ease(
                    (abs(rest.dot(Quaternion((w, x, y, z)).normalized())) - 0.38) / 0.58
                )
                for x, y, z, w in src.read(sampler["output"], "4f")
            ]
        )
    assert len(inputs) == 1 and len(values[0]) == len(values[1])
    assert max(abs(l - r) for l, r in zip(*values)) < 0.001 and max(values[0]) > 0.99
    out = append_float(src, [(w,) for w in values[0]], "SCALAR")
    clip["channels"].append(
        {"sampler": len(clip["samplers"]), "target": {"node": body, "path": "weights"}}
    )
    clip["samplers"].append(
        {"input": sampler["input"], "output": out, "interpolation": "LINEAR"}
    )


def verify(body, check_band=None):
    """Re-imported GLB, using its baked tracks and linear skinning, not the fitting rig."""
    from mathutils.bvhtree import BVHTree

    rig = body.find_armature()
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    anim.use_nla = False
    keys = body.data.shape_keys
    fold = keys.key_blocks["KneeFold"]
    layers = [(keys, fold)]
    for layer in bpy.data.shape_keys:
        for name in ("SeatedDrape", "TailLift"):
            if name in layer.key_blocks:
                layers.append((layer, layer.key_blocks[name]))

    def region(p):
        x, _y, z = p.center
        return (p.material_index == 3 and abs(x) > 0.62) or (
            p.material_index == 4 and 0.16 < z < 1.08
        )

    faces = [p.vertices[:] for p in body.data.polygons if region(p)]
    ids = sorted({i for f in faces for i in f})
    index = {v: i for i, v in enumerate(ids)}
    local = [tuple(index[i] for i in f) for f in faces]
    # UV seams create multiple indices at the same physical point.
    rest = [body.data.vertices[i].co.copy() for i in ids]

    def touch(i, j):
        return any(
            (rest[a] - rest[b]).length < 1e-5 for a in local[i] for b in local[j]
        )

    adjacent = set()
    samples = 0
    for name in ["idle", "bow", "wave", "sitSeiza"]:
        action = bpy.data.actions[name]
        anim.action = action
        anim.action_slot = action.slots[slot]
        for layer, key in layers:
            channel = layer.animation_data
            channel.use_nla = False
            if name == "sitSeiza":
                channel.action = action
                channel.action_slot = action.slots["KE" + layer.name]
            else:
                channel.action = None
                key.value = 0
        start, end = action.frame_range
        peak = 0
        for frame in [*range(int(start), int(end) + 1, 1), end]:
            bpy.context.scene.frame_set(int(frame), subframe=frame - int(frame))
            graph = bpy.context.evaluated_depsgraph_get()
            if check_band:
                check_band(name, frame, graph)
            m = body.evaluated_get(graph).data
            peak = max(peak, fold.value)
            coords = [m.vertices[i].co.copy() for i in ids]
            tree = BVHTree.FromPolygons(coords, local, all_triangles=True)
            for i, j in tree.overlap(tree):
                if i >= j or (i, j) in adjacent:
                    continue
                if touch(i, j):
                    adjacent.add((i, j))
                    continue
                raise AssertionError(
                    (name, frame, i, j, rest[local[i][0]][:], rest[local[j][0]][:])
                )
            samples += 1
        print(name, peak, samples)
        if name == "sitSeiza":
            assert peak > 0.99
    result = {"samples": samples, "handAndKneeHits": 0}
    if check_band:
        result["beltHits"] = 0
    return result
