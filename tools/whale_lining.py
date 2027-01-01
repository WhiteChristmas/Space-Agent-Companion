"""Build and read back the V24 lining from the saved Blender garment."""
from hashlib import sha256
import json
from math import atan2, cos
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "art-local/whale"
OUT = ROOT / "build/portraits/v24"
MASTER = ART / "v24/whale-v24.blend"
SOURCE = ROOT / "build/portraits/v23/whale-v23.glb"
SKIRT = "Spring_59_skirt"
LINING = "V24 Lining"


def source():
    raw = SOURCE.read_bytes()
    end = 20 + struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:end])
    assert doc["asset"]["extras"]["remaster"] == "Whale portrait study 23"
    node = next(n for n in doc["nodes"] if n["name"] == SKIRT)
    return doc, bytearray(raw[end+8:]), sha256(raw).hexdigest(), node


def shell(mesh):
    # The joined outer panels form one connected piece. Leave bows, lace
    # and apron alone, even where those objects overlap a panel.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    faces = [bm.faces[-1]]
    seen = set(faces)
    for face in faces:
        for e in face.edges:
            for neighbor in e.link_faces:
                if neighbor not in seen:
                    seen.add(neighbor)
                    faces.append(neighbor)
    triangles = [tuple(v.index for v in f.verts) for f in faces]
    edges = [(l.vert.index, l.link_loop_next.vert.index)
             for f in faces for l in f.loops if l.edge.is_boundary]
    bm.free()
    assert len(triangles) == 2695 and len(edges) == 189
    return triangles, edges


def create():
    if MASTER.exists():
        raise FileExistsError(MASTER)
    bpy.ops.wm.open_mainfile(filepath=str(ART / "v23/whale-v23.blend"), load_ui=False)
    _, _, digest, _ = source()
    outer = bpy.data.objects[SKIRT]
    tris, edges = shell(outer.data)
    basis, width, front = outer.data.shape_keys.key_blocks
    coords = {}
    for i in sorted({v for t in tris for v in t}):
        base = basis.data[i].co
        p = base.copy()
        for key in (width, front):
            if not key.mute:
                p += (key.data[i].co - base) * key.value
        coords[i] = p
    verts, colors, anchors, faces = [], [], [], []

    def add(i, depth, drop, color):
        p = coords[i]
        center = -.235 - .055 * max(0, min(1, (p.z-.54)/.5))
        radial = Vector((p.x, p.y-center, 0)).normalized()
        verts.append(p - radial*depth - Vector((0, 0, drop)))
        anchors.append(i)
        colors.append((*color, 1))
        return len(verts)-1

    inner, binding, flounce = {}, {}, {}
    for i, p in coords.items():
        light = max(0, min(1, (.92-p.z)/.6))
        inner[i] = add(i, .0035, 0, (.034+.07*light, .043+.08*light, .11+.14*light))
    for a, b, c in tris:
        faces.append((inner[c], inner[b], inner[a]))
    for i in sorted({v for pair in edges for v in pair}):
        binding[i] = add(i, 0, 0, (.16, .16, .33))
    top = {}
    for i in binding:
        p = coords[i]
        if p.z < .5:
            top[i] = add(i, .0035, 0, (.36, .33, .54))
            wave = .5 + .5*cos(24*atan2(p.x, -.235-p.y))
            flounce[i] = add(i, .014+.005*wave, .009+.006*wave, (.72, .66, .89))
    assert len(flounce) == 121 and len(binding) == 189
    # A gathered return behind the original lace. The upper edge slides
    # inside the skirt, instead of stretching a cap across the opening.
    tiers = [flounce]
    for depth, drop, amp, tone in [
        (.027, .021, .006, (.84, .77, .94)),
        (.037, .013, .010, (.61, .54, .79)),
        (.054, -.012, .012, (.44, .40, .62)),
        (.069, -.052, .009, (.25, .23, .43)),
    ]:
        ring = {}
        for i in flounce:
            p = coords[i]
            wave = cos(24*atan2(p.x, -.235-p.y))
            ring[i] = add(i, depth+amp*wave, drop+.005*wave,
                          tuple(c*(.91+.09*wave) for c in tone))
        tiers.append(ring)
    for a, b in edges:
        # Return to the original waist and hem without closing the leg opening.
        faces.extend([(inner[a], inner[b], binding[b]), (inner[a], binding[b], binding[a])])
        if a in flounce:
            faces.extend([(top[b], top[a], flounce[a]), (top[b], flounce[a], flounce[b])])
            for upper, lower in zip(tiers, tiers[1:]):
                faces.extend([(upper[b], upper[a], lower[a]), (upper[b], lower[a], lower[b])])
    mesh = bpy.data.meshes.new(LINING)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(LINING, mesh)
    outer.users_collection[0].objects.link(obj)
    obj.parent = outer.parent
    obj.matrix_world = outer.matrix_world.copy()
    rig = obj.modifiers.new("Shared skirt rig", "ARMATURE")
    rig.object = outer.find_armature()
    for g in outer.vertex_groups:
        obj.vertex_groups.new(name=g.name)
    for i, anchor in enumerate(anchors):
        for g in outer.data.vertices[anchor].groups:
            obj.vertex_groups[g.group].add([i], g.weight, "REPLACE")
    attr = mesh.attributes.new("outer_vertex", "INT", "POINT")
    attr.data.foreach_set("value", anchors)
    tint = mesh.color_attributes.new(name="Cloth", type="FLOAT_COLOR", domain="POINT")
    for v, color in zip(tint.data, colors):
        v.color = color
    mat = bpy.data.materials.new("Whale satin lining")
    if not mat.node_tree:
        mat.use_nodes = True
    vertex = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name = "Cloth"
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    mat.node_tree.links.new(vertex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = .82
    mesh.materials.append(mat)
    for face in mesh.polygons:
        face.use_smooth = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.context.scene["v23_digest"] = digest
    bpy.context.scene["authoring_version"] = 24
    MASTER.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(MASTER))


def export():
    bpy.ops.wm.open_mainfile(filepath=str(MASTER), load_ui=False)
    doc, binary, digest, node = source()
    assert digest == bpy.context.scene["v23_digest"]
    obj = bpy.data.objects[LINING]
    mesh = obj.data
    primitives = doc["meshes"][node["mesh"]]["primitives"]
    outer, = primitives
    anchors = [v.value for v in mesh.attributes["outer_vertex"].data]

    def original(name, fmt):
        a = doc["accessors"][outer["attributes"][name]]
        view = doc["bufferViews"][a["bufferView"]]
        offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        item = struct.Struct("<"+fmt)
        assert not view.get("byteStride") and all(0 <= i < a["count"] for i in anchors)
        return [item.unpack_from(binary, offset+i*item.size) for i in anchors]

    def append(rows, fmt, kind, component=5126):
        binary.extend(bytes(-len(binary) % 4))
        blob = b"".join(struct.pack("<"+fmt, *r) for r in rows)
        accessor = dict(bufferView=len(doc["bufferViews"]), componentType=component,
                        type=kind, count=len(rows))
        if kind == "VEC3":
            accessor.update(min=list(map(min, zip(*rows))), max=list(map(max, zip(*rows))))
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(binary), byteLength=len(blob)))
        doc["accessors"].append(accessor)
        binary.extend(blob)
        return len(doc["accessors"])-1

    def gltf(p):
        return (p.x, p.z, -p.y)

    pos = [gltf(v.co) for v in mesh.vertices]
    base = original("POSITION", "3f")
    assert len(pos) == 2357 and len(mesh.polygons) == 4283
    for i in range(1442, 1631):
        assert (Vector(base[i])-Vector(pos[i])).length < 2e-6, "Binding detached from outer skirt"
        pos[i] = base[i]
    indices = [(i,) for face in mesh.polygons for i in face.vertices]
    assert len(indices) == len(mesh.polygons)*3
    attrs = dict(POSITION=append(pos, "3f", "VEC3"),
                 NORMAL=append([gltf(v.normal) for v in mesh.vertices], "3f", "VEC3"),
                 COLOR_0=append([tuple(v.color) for v in mesh.color_attributes["Cloth"].data], "4f", "VEC4"),
                 JOINTS_0=append(original("JOINTS_0", "4B"), "4B", "VEC4", 5121),
                 WEIGHTS_0=append(original("WEIGHTS_0", "4f"), "4f", "VEC4"))
    primitives.append(dict(attributes=attrs, material=len(doc["materials"]),
                           indices=append(indices, "H", "SCALAR", 5123)))
    doc["materials"].append(dict(name="Whale satin lining", doubleSided=True,
                                 pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=.82)))
    doc["asset"]["extras"].update(remaster="Whale portrait study 24", liningAnchors=anchors)
    binary.extend(bytes(-len(binary) % 4))
    doc["buffers"][0]["byteLength"] = len(binary)
    header = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    header += b" " * (-len(header) % 4)
    result = struct.pack("<4sIII4s", b"glTF", 2, 28+len(header)+len(binary), len(header), b"JSON")
    result += header + struct.pack("<I4s", len(binary), b"BIN\0") + binary
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=OUT) as tmp:
        path = Path(tmp) / "whale-v24.glb"
        path.write_bytes(result)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path))
        check = bpy.data.objects[SKIRT].data
        assert len(check.polygons) == 13432+4283 and len(bpy.data.actions) == 48
        for i in range(1442, 1631):
            a, b = check.vertices[anchors[i]], check.vertices[8589+i]
            assert (a.co-b.co).length < 1e-6
            assert {g.group:g.weight for g in a.groups} == {g.group:g.weight for g in b.groups}
        path.replace(OUT / path.name)
    report = dict(anchors=189, triangles=len(indices)//3, digest=sha256(result).hexdigest())
    (OUT / "review.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print("Lining readback", report)


if __name__ == "__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    {"create": create, "candidate": export}[mode]()
