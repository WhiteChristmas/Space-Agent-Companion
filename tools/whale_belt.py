"""Match the front apron edge to the bodice without welding the two garments."""

from collections import defaultdict
from heapq import heappop, heappush

import bpy


def seam(skirt, bodice):
    belt = [v for v in bodice.data.vertices if 1.107 < v.co.z < 1.109]
    pairs = {}
    for v in skirt.data.vertices:
        if not 1.106 < v.co.z < 1.110:
            continue
        distance, i = min(((v.co - q.co).length, q.index) for q in belt)
        if distance < 0.00025:
            pairs[v.index] = i

    def edges(obj, ids):
        return {
            tuple(sorted((ids[a], ids[b])))
            for a, b in (e.vertices for e in obj.data.edges)
            if a in ids and b in ids
        }

    assert len(pairs) == len(set(pairs.values())) == len(belt) == 25
    rim = edges(skirt, pairs)
    assert len(rim) == 24 and rim == edges(bodice, {i: i for i in pairs.values()})
    return pairs


def nearby(mesh, anchors):
    # Walk the fabric so the same weights do not leak into the skirt underneath.
    neighbors = defaultdict(list)
    for edge in mesh.edges:
        a, b = edge.vertices
        length = (mesh.vertices[a].co - mesh.vertices[b].co).length
        neighbors[a].append((b, length))
        neighbors[b].append((a, length))
    queue = []
    for i, source in anchors.items():
        heappush(queue, (0.0, i, source))
    seen = set()
    while queue:
        distance, i, source = heappop(queue)
        if i in seen:
            continue
        seen.add(i)
        yield i, source, distance
        for j, length in neighbors[i]:
            if j not in seen and distance + length < 0.035:
                heappush(queue, (distance + length, j, source))


def fit():
    skirt = bpy.data.objects["Outer skirt"]
    bodice = bpy.data.objects["Bodice and sleeves"]
    pairs = seam(skirt, bodice)
    band = list(nearby(skirt.data, pairs))
    for i, source, distance in band:
        v = skirt.data.vertices[i]
        q = bodice.data.vertices[source]
        if i in pairs:
            v.co = q.co
        # Keep both sides of the narrow folded binding on the same rig.
        # Starting the blend at the seam pinches the left return when seated.
        t = max(0, (distance - 0.012) / 0.023)
        mix = t * t * (3 - 2 * t)
        weights = defaultdict(float)
        for obj, point, factor in ((bodice, q, 1 - mix), (skirt, v, mix)):
            for g in point.groups:
                weights[obj.vertex_groups[g.group].name] += factor * g.weight
        for group in [g.group for g in v.groups]:
            skirt.vertex_groups[group].remove([i])
        top = sorted(weights.items(), key=lambda item: -item[1])[:4]
        total = sum(w for _, w in top)
        for name, w in top:
            if w > 0:
                skirt.vertex_groups[name].add([i], w / total, "REPLACE")
    skirt.data.update()
    skirt["belt_band"] = [i for i, _, _ in band]


def bake(src, part, mapping):
    skirt = bpy.data.objects["Outer skirt"]
    bodice = bpy.data.objects["Bodice and sleeves"]
    ids, _ = mapping(src, part, skirt)
    upper, _ = mapping(src, src.parts[0], bodice)
    pairs = seam(skirt, bodice)
    src.extras["beltAnchors"] = [[ids[i], upper[j]] for i, j in pairs.items()]
    attrs = part["attributes"]
    joints = src.read(attrs["JOINTS_0"], "4B")
    weights = src.read(attrs["WEIGHTS_0"], "4f")
    nodes = src.doc["nodes"]
    names = [nodes[j]["name"] for j in src.doc["skins"][0]["joints"]]
    band = skirt["belt_band"]
    assert set(pairs).issubset(band)
    assert not set(src.extras["liningAnchors"]).intersection(ids[i] for i in band)
    for i in band:
        v = skirt.data.vertices[i]
        influences = [
            (names.index(skirt.vertex_groups[g.group].name), g.weight)
            for g in v.groups if g.weight > 0
        ]
        assert 0 < len(influences) <= 4
        assert abs(sum(w for _, w in influences) - 1) < 1e-5
        influences.extend([(0, 0.0)] * (4 - len(influences)))
        joints[ids[i]], weights[ids[i]] = zip(*influences)
    src.replace(attrs["JOINTS_0"], "4B", joints)
    src.replace(attrs["WEIGHTS_0"], "4f", weights)
    return {ids[i] for i in band}


def validate_band(ids):
    """Build a contact check once after reimport, then reuse it for each pose."""
    from mathutils.bvhtree import BVHTree

    from whale_drape import imported_skirt, validate_frame

    obj = imported_skirt()
    faces = [
        tuple(f.vertices)
        for f in obj.data.polygons
        if f.material_index == 0 and ids.intersection(f.vertices)
    ]
    assert len(faces) == 118
    vertices = sorted({v for face in faces for v in face})
    index = {v: i for i, v in enumerate(vertices)}
    local = [tuple(index[v] for v in face) for face in faces]
    rest = [obj.data.vertices[i].co.copy() for i in vertices]

    def check(name, frame, graph):
        if obj.data.shape_keys:
            validate_frame(obj, name, frame, graph)
        mesh = obj.evaluated_get(graph).data
        points = [mesh.vertices[i].co.copy() for i in vertices]
        tree = BVHTree.FromPolygons(points, local, all_triangles=True)
        for a, b in tree.overlap(tree):
            if a >= b or any(
                (rest[i] - rest[j]).length < 1e-5 for i in local[a] for j in local[b]
            ):
                continue
            raise AssertionError(("front belt overlap", name, frame, faces[a], faces[b]))

    return check
