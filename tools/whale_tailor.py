"""V23 Blender tailoring pass. Only the V22 skirt receives new seam faces."""
from hashlib import sha256
import json
from pathlib import Path
import struct
import sys

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "art-local/whale"
OUT = ROOT / "build/portraits/v23"
MASTER = ART / "v23/whale-v23.blend"
SOURCE = ROOT / "build/portraits/v22/whale-v22.glb"
SKIRT = "Spring_59_skirt"
KEY = "V23 Front drape"
# Ordered from waist to hem on the V22 source. These are open boundary edges.
SIDES = (
    ([8426,8424,8420,8415,8411,8408,8403,8400,8399,8392],
     [322,318,314,310,306,301,298,296,294,293,291,283,282,280]),
    ([7750,7753,7757,7759,7764,7775,7809,7813,7815,7816],
     [360,361,364,368,370,375,379,380,383,388,392,395,403,404]),
)


def seam_faces(mesh):
    for side, (outer, panel) in enumerate(SIDES):
        i = j = 0
        while i + 1 < len(outer) or j + 1 < len(panel):
            a, b = outer[i], panel[j]
            def distance(u, v):
                return (mesh.vertices[u].co - mesh.vertices[v].co).length
            if j + 1 == len(panel) or (i + 1 < len(outer) and
                    distance(outer[i+1], b) < distance(a, panel[j+1])):
                i += 1
                tri = (a, outer[i], b)
            else:
                j += 1
                tri = (a, panel[j], b)
            yield tri[::-1] if side else tri


def validate(mesh):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    for outer, panel in SIDES:
        for chain in (outer, panel):
            for a, b in zip(chain, chain[1:]):
                edge = bm.edges.get((bm.verts[a], bm.verts[b]))
                if not edge or not edge.is_contiguous:
                    raise ValueError(f"Open or reversed seam at {a}, {b}")
    bm.free()


def create():
    if MASTER.exists():
        raise FileExistsError(MASTER)
    bpy.ops.wm.open_mainfile(filepath=str(ART / "v22/whale-v22.blend"), load_ui=False)
    obj = bpy.data.objects[SKIRT]
    mesh = obj.data
    if (len(mesh.vertices), len(mesh.polygons)) != (8541, 13388):
        raise ValueError("Expected the V22 topology")
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    for tri in seam_faces(mesh):
        face = bm.faces.new([bm.verts[i] for i in tri])
        face.smooth = True
        for loop in face.loops:
            v = loop.vert
            # Narrow unembroidered strip in the blue front-panel UV island.
            across = any(v.index in panel for _, panel in SIDES)
            loop[bm.loops.layers.uv.active].uv = (.70 + .10 * (v.co.z - .3), .41 + .006 * across)
            loop[bm.loops.layers.color.active] = next(
                l[bm.loops.layers.color.active] for l in v.link_loops if l.face != face)
    bm.to_mesh(mesh)
    bm.free()
    validate(mesh)
    basis, silhouette = mesh.shape_keys.key_blocks
    key = obj.shape_key_add(name=KEY, from_mix=False)
    key.relative_key = basis
    for v in key.data:
        x, y, z = v.co
        def ramp(t):
            t = min(1, max(0, t))
            return t*t*(3-2*t)
        front = ramp((-y-.405)/.15) * ramp((.50-z)/.25) * ramp((.39-abs(x))/.19)
        v.co.y -= .032 * front
        v.co.z += .019 * front
    key.value = 1
    obj.active_shape_key_index = 2
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    scene = bpy.context.scene
    scene["authoring_version"] = 23
    scene["v22_digest"] = sha256(SOURCE.read_bytes()).hexdigest()
    MASTER.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(MASTER))


def rotate_normals(points, updated, indices, normals):
    def geometric(coords):
        sums = [Vector() for _ in coords]
        vertices = list(map(Vector, coords))
        for k in range(0, len(indices), 3):
            a, b, c = (idx for idx, in indices[k:k+3])
            n = (vertices[b] - vertices[a]).cross(vertices[c] - vertices[a])
            for idx in (a, b, c):
                sums[idx] += n
        return sums

    for i, (a, b) in enumerate(zip(geometric(points), geometric(updated))):
        if a != b and min(a.length, b.length) > 1e-10:
            normals[i] = tuple((a.rotation_difference(b) @ Vector(normals[i])).normalized())


def export():
    bpy.ops.wm.open_mainfile(filepath=str(MASTER), load_ui=False)
    mesh = bpy.data.objects[SKIRT].data
    validate(mesh)
    data = SOURCE.read_bytes()
    if sha256(data).hexdigest() != bpy.context.scene["v22_digest"]:
        raise ValueError("V22 candidate changed")
    end = 20 + struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:end])
    binary = bytearray(data[end+8:])
    node = next(n for n in doc["nodes"] if n["name"] == SKIRT)
    prim, = doc["meshes"][node["mesh"]]["primitives"]
    attrs = prim["attributes"]

    def read(index, fmt):
        accessor = doc["accessors"][index]
        view = doc["bufferViews"][accessor["bufferView"]]
        if view.get("byteStride") or accessor.get("sparse"):
            raise ValueError("Expected packed attributes")
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        item = struct.Struct("<" + fmt)
        return [item.unpack_from(binary, start + i*item.size) for i in range(accessor["count"])]

    replacements = {}

    def replace(index, fmt, values):
        accessor = doc["accessors"][index]
        blob = b"".join(struct.pack("<" + fmt, *v) for v in values)
        view = accessor["bufferView"]
        assert view not in replacements and not accessor.get("byteOffset")
        assert sum(a.get("bufferView") == view for a in doc["accessors"]) == 1
        replacements[view] = blob
        accessor["count"] = len(values)
        if "min" in accessor:
            accessor.update(min=list(map(min, zip(*values))), max=list(map(max, zip(*values))))

    formats = dict(POSITION="3f", NORMAL="3f", JOINTS_0="4B", WEIGHTS_0="4f",
                   TEXCOORD_0="2f", COLOR_0="4B")
    values = {a: read(index, formats[a]) for a, index in attrs.items()}
    indices = read(prim["indices"], "H")
    original = len(indices)
    if [v for v, in indices] != [l.vertex_index for l in mesh.loops[:original]]:
        raise ValueError("Original triangle order changed")
    basis, silhouette, drape = mesh.shape_keys.key_blocks
    assert drape.name == KEY and len(mesh.vertices) == len(values["POSITION"])
    points = values["POSITION"].copy()
    for i, (x, y, z) in enumerate(points):
        base = basis.data[i].co
        ref = base.lerp(silhouette.data[i].co, silhouette.value)
        if (ref - Vector((x, -z, y))).length > 2e-6:
            raise ValueError(f"V22 vertex mismatch at {i}")
        dx, dy, dz = (drape.data[i].co - base) * (0 if drape.mute else drape.value)
        values["POSITION"][i] = (x+dx, y+dz, z-dy)
    rotate_normals(points, values["POSITION"], indices, values["NORMAL"])
    # UV splits share exact positions and all skin influences with their source vertices.
    copies = {}
    for loop in mesh.loops[original:]:
        v = loop.vertex_index
        u, t = mesh.uv_layers.active.data[loop.index].uv
        if (v, u, t) not in copies:
            copies[v, u, t] = len(values["POSITION"])
            for attr, array in values.items():
                array.append((u, 1-t) if attr == "TEXCOORD_0" else array[v])
        indices.append((copies[v, u, t],))
    assert len(indices) == original + 44*3
    replace(prim["indices"], "H", indices)
    for attr, array in values.items():
        replace(attrs[attr], formats[attr], array)
    old, binary = binary, bytearray()
    for i, view in enumerate(doc["bufferViews"]):
        start = view.get("byteOffset", 0)
        blob = replacements.get(i)
        if blob is None:
            blob = old[start:start + view["byteLength"]]
        binary.extend(bytes(-len(binary) % 4))
        view.update(byteOffset=len(binary), byteLength=len(blob))
        binary.extend(blob)
    binary.extend(bytes(-len(binary) % 4))
    doc["buffers"][0]["byteLength"] = len(binary)
    doc["asset"]["extras"]["remaster"] = "Whale portrait study 23"
    header = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    header += b" " * (-len(header) % 4)
    result = struct.pack("<4sIII4s", b"glTF", 2, 28+len(header)+len(binary), len(header), b"JSON")
    result += header + struct.pack("<I4s", len(binary), b"BIN\0") + binary
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / "whale-v23.glb"
    path.write_bytes(result)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    check = bpy.data.objects[SKIRT].data
    assert len(check.polygons) == len(indices)//3
    assert len(bpy.data.actions) == 48
    assert len(check.vertices) == len(values["POSITION"])
    for (source, u, t), duplicate in copies.items():
        a, b = check.vertices[source], check.vertices[duplicate]
        assert (a.co - b.co).length < 1e-6
        assert {g.group: g.weight for g in a.groups} == {g.group: g.weight for g in b.groups}
    report = dict(seam_edges=44, added_faces=(len(indices)-original)//3,
                  splits=len(copies), vertices=len(check.vertices), triangles=len(check.polygons),
                  digest=sha256(result).hexdigest())
    (OUT / "review.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print("V23 readback", len(check.vertices), len(check.polygons), len(copies))


if __name__ == "__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    {"create": create, "candidate": export}[mode]()
