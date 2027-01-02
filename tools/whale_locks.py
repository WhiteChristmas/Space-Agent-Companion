"""Shade the edges and tips of the long hair on the existing skinned ribbons."""

from collections import Counter, defaultdict
from heapq import heappop, heappush
from math import sin
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import bpy

from whale_accents import smooth


def ribbons(mesh):
    # Join coincident UV splits only for measuring distances. Painting a seam
    # as a silhouette produces a dark line across the middle of a curl.
    points, aliases, edges = {}, {}, Counter()
    for face in mesh.polygons:
        if face.material_index:
            continue
        ids = []
        for i in face.vertices:
            p = mesh.vertices[i].co
            key = tuple(round(x*1e5) for x in p)
            aliases[i] = points.setdefault(key, i)
            ids.append(aliases[i])
        edges.update(tuple(sorted(pair)) for pair in zip(ids, ids[1:]+ids[:1]))
    graph = defaultdict(dict)
    border = set()
    for (a, b), count in edges.items():
        if a == b:
            continue
        graph[a][b] = graph[b][a] = (mesh.vertices[a].co - mesh.vertices[b].co).length
        if count == 1:
            border.update((a, b))
    return aliases, graph, border


def distances(graph, border):
    # Distance across the surface, so neighbouring locks do not shade each other.
    dist = {i: 0. for i in border}
    queue = [(0., i) for i in sorted(border)]
    while queue:
        d, i = heappop(queue)
        if d != dist[i]:
            continue
        for j, step in graph[i].items():
            if d + step < dist.get(j, .024):
                dist[j] = d + step
                heappush(queue, (d + step, j))
    return dist


def tip_groups(mesh, graph):
    # The roots are joined at the crown. Split the lower portions into
    # connected locks to stagger the colour breaks along the curls.
    remaining = {i for i in graph if mesh.vertices[i].co.z < 1.29}
    offsets = {}
    while remaining:
        group = [remaining.pop()]
        for i in group:
            for j in graph[i]:
                if j in remaining:
                    remaining.remove(j)
                    group.append(j)
        x, y, z = min((mesh.vertices[i].co for i in group), key=lambda p: p.z)
        shift = .067 * sin(57*x+41*y+23*z)
        for i in group:
            offsets[i] = shift
    return offsets


def paint_nodes():
    # The master uses one texture node. Reimport may give albedo and emission
    # separate nodes referencing the same image.
    return [n for n in bpy.data.materials["Material_hair"].node_tree.nodes if n.type == "TEX_IMAGE"]


def texture():
    image, = {node.image for node in paint_nodes()}
    return image


def pack_atlas():
    with TemporaryDirectory() as tmp:
        atlas = Path(tmp) / "WhaleLocks.png"
        subprocess.run(["node", "--input-type=module", "-e",
                        "import {lockAtlas} from './tools/whale_lock_paint.mjs'; "
                        "import {writeFileSync} from 'node:fs'; writeFileSync(process.argv[1], lockAtlas())",
                        str(atlas)], cwd=Path(__file__).resolve().parents[1], check=True)
        image = bpy.data.images.load(str(atlas))
        image.pack()
        for node in paint_nodes():
            node.image = image


def fit():
    pack_atlas()
    mesh = bpy.data.objects["Hair"].data
    assert mesh.materials[0].name == "Material_hair"
    aliases, graph, border = ribbons(mesh)
    distance = distances(graph, border)
    offsets = tip_groups(mesh, graph)
    uv = mesh.uv_layers.active.data
    colors = mesh.color_attributes["Color"].data
    for loop in mesh.loops:
        i = aliases.get(loop.vertex_index)
        if i is None:
            continue
        x, y, z = mesh.vertices[i].co
        if z >= 1.49:
            continue
        long = max(smooth((y+.26)/.10), smooth((1.32-z)/.09))
        strength = smooth((1.49-z)/.18) * long
        d = distance.get(i, .024)
        depth = smooth((.18-y)/.38)
        offset = offsets.get(i, 0) * smooth((1.29-z)/.10)
        tip = smooth((1.30+offset-z)/.256)
        # Use the indigo band of the crown atlas for overlap shadows. Blue
        # accents follow the long edge instead of a horizontal height band.
        band = 1.373 - .228*tip - .087*depth
        u, v = uv[loop.index].uv
        width = .02 + 20*min(d, .019)
        # Reserve the plain half of the atlas for the face-framing curls.
        # Their original UVs extend through the lower blue band as well.
        coord = .72 + long*(width-.72)
        transition = smooth((1.49-z)/.055)
        uv[loop.index].uv = (u+(coord-u)*transition, v + strength*((band-.96)/.80-v))
        base = colors[loop.index].color
        under_crown = long*smooth((1.49-z)/.064)*smooth((z-1.32)/.095)
        shade = 1 + strength * (.02 - .16*(1-depth)) - .26*under_crown
        colors[loop.index].color = (*(min(1., c*shade) for c in base[:3]), 1.)


def bake(src):
    mesh = bpy.data.objects["Hair"].data
    node = next(n for n in src.doc["nodes"] if n["name"] == "Hair")
    part = src.doc["meshes"][node["mesh"]]["primitives"][0]
    assert src.doc["materials"][part["material"]]["name"] == "Material_hair"
    attr = part["attributes"]
    uv = src.read(attr["TEXCOORD_0"], "2f")
    colors = src.read(attr["COLOR_0"], "4B")
    positions = src.read(attr["POSITION"], "3f")
    assert len(colors) == len(uv) == len(positions)
    for i, (x, y, z) in enumerate(positions):
        p = mesh.vertices[i].co
        assert max(abs(p.x-x), abs(p.y+z), abs(p.z-y)) < 1e-6
    layer = mesh.color_attributes["Color"].data
    for loop in mesh.loops:
        i = loop.vertex_index
        if i >= len(uv):
            continue
        if mesh.vertices[i].co.z >= 1.49:
            continue
        u, v = mesh.uv_layers.active.data[loop.index].uv
        assert 0 <= u <= 1 and 0 <= v <= 1
        uv[i] = (u, 1-v)
        colors[i] = tuple(round(c*255) for c in layer[loop.index].color)
    src.replace(attr["TEXCOORD_0"], "2f", uv)
    src.replace(attr["COLOR_0"], "4B", colors)
    pbr = src.doc["materials"][part["material"]]["pbrMetallicRoughness"]
    tex = src.doc["textures"][pbr["baseColorTexture"]["index"]]
    image = src.doc["images"][tex["source"]]
    assert image["mimeType"] == "image/png" and texture().packed_file
    view = image["bufferView"]
    assert view not in src.changes
    src.changes[view] = texture().packed_file.data


def verify():
    assert tuple(texture().size) == (768, 768)
    mesh = bpy.data.objects["Hair"].data
    layer = mesh.uv_layers.active.data
    tips = {loop.vertex_index: layer[loop.index].uv[:] for loop in mesh.loops
            if mesh.vertices[loop.vertex_index].co.z < 1.20}
    assert tips and all(.019 < u <= .401 and 0 <= v < .6 for u, v in tips.values())
    return len(tips)
