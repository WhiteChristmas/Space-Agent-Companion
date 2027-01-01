"""V24.1–24.2 editable torso studies with a limited runtime waist export."""
from collections import defaultdict
from hashlib import sha256
import json
from math import atan2, sin, cos, tau
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "art-local/whale"
MASTER = ART / "v24.1/whale-v24.1.blend"
FITTED = ART / "v24.2/whale-v24.2.blend"
SOURCE = ROOT / "build/portraits/v24/whale-v24.glb"
NAME = "V24.1 Body foundation"
COUNT = 20
# height, lateral radius, depth radius, centre Y in millimetres, spine and chest weights
SECTIONS = [
    (1027, 87, 54, -277, .01, 0), (1045, 80, 55, -285, .02, 0),
    (1064, 72, 56, -293, .025, 0), (1084, 66, 57, -299, .035, 0),
    (1104, 62, 57, -303, .045, 0), (1125, 61, 57, -304, .08, 0),
    (1145, 62, 59, -301, .16, 0), (1165, 65, 62, -298, .28, 0),
    (1190, 72, 65, -291, .46, .04), (1215, 82, 70, -282, .62, .12),
    (1240, 92, 78, -274, .60, .28), (1265, 99, 84, -266, .45, .5),
    (1290, 102, 82, -257, .28, .72), (1315, 104, 72, -247, .14, .86),
    (1340, 110, 62, -240, .08, .92), (1360, 116, 54, -235, .02, .98),
    (1378, 102, 45, -232, 0, 1), (1391, 70, 36, -232, 0, 1),
    (1400, 38, 30, -233, 0, 1), (1410, 26, 26, -234, 0, 1),
]
VISIBLE = 7  # omit the upper study where the fitted outfit already covers it


def source():
    raw = SOURCE.read_bytes()
    end = 20 + struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:end])
    assert doc["asset"]["extras"]["remaster"] == "Whale portrait study 24"
    binary = bytearray(raw[end+8:])
    node = next(n for n in doc["nodes"] if n["name"] == "Body")
    prims = doc["meshes"][node["mesh"]]["primitives"]
    leg = next(p for p in prims if doc["materials"][p["material"]]["name"] == "WhaleStockingsBriefs")
    joints = [doc["nodes"][i]["name"] for i in doc["skins"][node["skin"]]["joints"]]

    def read(index, fmt):
        acc = doc["accessors"][index]
        view = doc["bufferViews"][acc["bufferView"]]
        item = struct.Struct("<"+fmt)
        assert not view.get("byteStride")
        start = view.get("byteOffset", 0)+acc.get("byteOffset", 0)
        return [item.unpack_from(binary, start+i*item.size) for i in range(acc["count"])]

    arrays = [read(leg["attributes"][k], fmt) for k, fmt in
              [("POSITION", "3f"), ("JOINTS_0", "4B"), ("WEIGHTS_0", "4f")]]
    return doc, binary, sha256(raw).hexdigest(), prims, joints, arrays


def opening(mesh):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != 4], context="FACES")
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00001)
    bm.verts.index_update()
    edges = {e for e in bm.edges if e.is_boundary}
    rings = []
    while edges:
        q = list(edges.pop().verts)
        for v in q:
            for e in v.link_edges:
                if e in edges:
                    edges.remove(e)
                    q.append(e.other_vert(v))
        if len(q)-1 == COUNT and min(v.co.z for v in q) > .99:
            rings.append(set(q))
    ring, = rings
    ordered = sorted(ring, key=lambda v: atan2(v.co.x, -.27-v.co.y) % tau)
    start = min(range(COUNT), key=lambda i:(ordered[i].co-Vector((0,-.323,1.007))).length)
    ordered = ordered[start:]+ordered[:start]
    assert all(bm.edges.get((a,b)).is_boundary for a,b in zip(ordered, ordered[1:]+ordered[:1]))
    verts = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    ids = [v.index for v in ordered]
    bm.free()
    return verts, faces, ids


def create():
    if MASTER.exists():
        raise FileExistsError(MASTER)
    bpy.ops.wm.open_mainfile(filepath=str(ART / "v24/whale-v24.blend"), load_ui=False)
    _, _, digest, _, names, (xyz, joints, weights) = source()
    body = bpy.data.objects["Body"]
    verts, faces, ring = opening(body.data)
    original = [Vector((x,-z,y)) for x,y,z in xyz]
    anchors, groups = [], []
    for p in verts:
        i = min(range(len(original)), key=lambda k:(p-original[k]).length_squared)
        assert (p-original[i]).length < .00002
        anchors.append(i)
        groups.append({names[g]:w for g,w in zip(joints[i],weights[i]) if w})
    rows = [ring]
    for r, (z, rx, ry, cy, spine, chest) in enumerate(SECTIONS, 1):
        row = []
        for k, i in enumerate(ring):
            p = verts[i]
            theta = atan2(p.x/.094, (-.27-p.y)/.055)
            target = tau*k/COUNT
            delta = (theta-target+tau/2)%tau-tau/2
            angle = target + delta * max(0, 1-r/6)
            point = Vector((rx*sin(angle), cy-ry*cos(angle), z))*.001
            if r < 3:
                point.xy = point.xy.lerp(p.xy, (.37 if r==1 else .12))
            row.append(len(verts))
            verts.append(point)
            blend = max(0, 1-r/5)**2
            g = defaultdict(float, hips=(1-spine-chest)*(1-blend), spine=spine*(1-blend),
                            chest=chest*(1-blend))
            for name, w in groups[i].items():
                g[name] += w*blend
            groups.append({name:w for name,w in g.items() if w>0})
        prev = rows[-1]
        for k in range(COUNT):
            u = (k+1)%COUNT
            faces.append((prev[k],prev[u],row[u],row[k]))
        rows.append(row)
    mesh = bpy.data.meshes.new(NAME)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    verify(mesh, rows)
    obj = bpy.data.objects.new(NAME, mesh)
    collection = bpy.data.collections.new("V24.1 - isolate for fitting")
    bpy.context.scene.collection.children.link(collection)
    collection.objects.link(obj)
    obj.parent = body.parent
    obj.matrix_world = body.matrix_world.copy()
    obj.modifiers.new("Shared body rig", "ARMATURE").object = body.find_armature()
    for name in names:
        obj.vertex_groups.new(name=name)
    for i, g in enumerate(groups):
        for name, w in g.items():
            obj.vertex_groups[name].add([i], w, "REPLACE")
    mat = bpy.data.materials.new("Foundation clay")
    mat.diffuse_color = (.26,.37,.52,1)
    mesh.materials.append(mat)
    for f in mesh.polygons:
        f.use_smooth = True
    obj["rows"] = json.dumps(rows)
    obj["anchors"] = [anchors[i] for i in ring]
    obj.hide_render = True
    obj.hide_set(True)
    scene = bpy.context.scene
    scene["v24_digest"] = digest
    scene["authoring_version"] = "24.1"
    MASTER.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(MASTER))


def verify(mesh, rows):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    for row in rows[:-1]:
        for a,b in zip(row, row[1:]+row[:1]):
            edge = bm.edges.get((bm.verts[a],bm.verts[b]))
            if not edge or not edge.is_contiguous:
                raise ValueError(f"Open or reversed torso edge {a} {b}")
    bm.free()


def fit():
    """Adjust the study around the original spine without changing leg or neck anchors."""
    if FITTED.exists():
        raise FileExistsError(FITTED)
    bpy.ops.wm.open_mainfile(filepath=str(MASTER), load_ui=False)
    obj = bpy.data.objects[NAME]
    rows = json.loads(obj["rows"])
    verify(obj.data, rows)
    assert len(rows) == len(SECTIONS)+1 and not obj.data.shape_keys
    obj.shape_key_add(name="Basis")
    waist = obj.shape_key_add(name="V24.2 Spine alignment", from_mix=False)
    shoulders = obj.shape_key_add(name="V24.2 Shoulder slope", from_mix=False)
    # Offsets in mm taper to zero at the pelvis and neck. Keep the back
    # inside the fitted bodice by reducing depth while moving the centre.
    for r, (dy, depth) in enumerate([
            (2,0), (5,-1), (8,-2), (10,-3), (11,-4), (11,-4),
            (10,-3), (8,-2), (6,-1), (4,0), (2,0)], 1):
        cy = SECTIONS[r-1][3]/1000
        radius = SECTIONS[r-1][2]
        for i in rows[r]:
            p = waist.data[i].co
            p.y += dy*.001 + (p.y-cy)*depth/radius
    for r, (width, slope) in enumerate([(107,0),(116,2),(122,6),(106,5),(71,2)], 14):
        for i in rows[r]:
            p = shoulders.data[i].co
            p.x *= width/SECTIONS[r-1][1]
            p.z -= slope*.001*(1000*p.x/width)**2
    waist.value = shoulders.value = 1
    bpy.context.scene["authoring_version"] = "24.2"
    FITTED.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(FITTED))


def bake_fit(obj, rows):
    # Only the in-memory export copy is baked. Keep both sliders in the master.
    basis, waist, shoulders = obj.data.shape_keys.key_blocks
    assert all(key.relative_key == basis for key in (waist, shoulders))
    points = [v.co.copy() for v in basis.data]
    for key in (waist, shoulders):
        if not key.mute:
            for i, v in enumerate(key.data):
                points[i] += (v.co-basis.data[i].co)*key.value
    editable = {i for row in rows[1:-1] for i in row}
    assert all(p == basis.data[i].co for i,p in enumerate(points) if i not in editable)
    for lo, hi in zip(rows, rows[1:]):
        assert all(points[b].z > points[a].z for a,b in zip(lo,hi))
    def bounds(row, axis):
        values = [points[i][axis]*1000 for i in rows[row]]
        return min(values), max(values)
    left, right = bounds(16, 0)
    measurements = dict(waistCenterYmm=round(sum(bounds(6, 1))/2, 2),
                        shoulderWidthMm=round(right-left, 2))
    # Only the hidden runtime patch must clear the existing narrow lining.
    # Keep the pelvis weld and the editable body's cross sections unchanged.
    for r, scale in enumerate((.97, .86, .70, .67, .80), 3):
        center = sum(bounds(r, 1))/2000
        for i in rows[r]:
            p = points[i]
            p.x *= scale
            p.y = center + (p.y-center)*scale
    obj.shape_key_clear()
    for v,p in zip(obj.data.vertices, points):
        v.co = p
    obj.data.update()
    return measurements


def export(version="24.1"):
    fitted = version == "24.2"
    out = ROOT / "build/portraits" / f"v{version}"
    bpy.ops.wm.open_mainfile(filepath=str(FITTED if fitted else MASTER), load_ui=False)
    assert bpy.context.scene["authoring_version"] == version
    doc, binary, digest, prims, names, (xyz, joints, weights) = source()
    assert bpy.context.scene["v24_digest"] == digest
    obj = bpy.data.objects[NAME]
    rows = json.loads(obj["rows"])
    measurements = bake_fit(obj, rows) if fitted else {}
    verify(obj.data, rows)
    anchors = list(obj["anchors"])
    coords, normals, ids, blends, indices = [], [], [], [], []
    for r, row in enumerate(rows[:VISIBLE+1]):
        for k, idx in enumerate(row):
            v = obj.data.vertices[idx]
            x,y,z = v.co
            a,b,c = v.normal
            normals.append((a,c,-b))
            if r == 0:
                i = anchors[k]
                assert (Vector(xyz[i])-Vector((x,z,-y))).length < .000002
                coords.append(xyz[i])
                ids.append(joints[i])
                blends.append(weights[i])
                continue
            coords.append((x,z,-y))
            g = [(names.index(obj.vertex_groups[t.group].name),t.weight) for t in v.groups if t.weight]
            assert 0 < len(g) <= 4 and abs(sum(w for _,w in g)-1)<.0001
            g.extend([(0,0)]*(4-len(g)))
            ids.append(tuple(i for i,_ in g))
            blends.append(tuple(w for _,w in g))
            a = (r-1)*COUNT+k
            b = (r-1)*COUNT+(k+1)%COUNT
            indices.extend([(a,), (b,), (b+COUNT,), (a,), (b+COUNT,), (a+COUNT,)])

    def append(values, fmt, kind, component=5126):
        binary.extend(bytes(-len(binary)%4))
        blob = b"".join(struct.pack("<"+fmt, *v) for v in values)
        acc = dict(bufferView=len(doc["bufferViews"]), componentType=component,
                   type=kind, count=len(values))
        if kind == "VEC3":
            acc.update(min=list(map(min, zip(*values))), max=list(map(max, zip(*values))))
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(binary), byteLength=len(blob)))
        doc["accessors"].append(acc)
        binary.extend(blob)
        return len(doc["accessors"])-1

    attrs = dict(POSITION=append(coords,"3f","VEC3"), NORMAL=append(normals,"3f","VEC3"),
                 JOINTS_0=append(ids,"4B","VEC4",5121), WEIGHTS_0=append(blends,"4f","VEC4"))
    prims.append(dict(attributes=attrs, indices=append(indices,"H","SCALAR",5123),
                      material=len(doc["materials"])))
    doc["materials"].append(dict(name="Whale waist foundation", doubleSided=True,
        pbrMetallicRoughness=dict(baseColorFactor=[.055,.061,.14,1],metallicFactor=0,roughnessFactor=.85)))
    doc["asset"]["extras"].update(remaster=f"Whale portrait study {version}", waistAnchors=anchors)
    binary.extend(bytes(-len(binary)%4))
    doc["buffers"][0]["byteLength"] = len(binary)
    header = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    header += b" " * (-len(header)%4)
    result = struct.pack("<4sIII4s",b"glTF",2,28+len(header)+len(binary),len(header),b"JSON")
    result += header + struct.pack("<I4s",len(binary),b"BIN\0") + binary
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out) as tmp:
        path = Path(tmp)/f"whale-v{version}.glb"
        path.write_bytes(result)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path))
        check = bpy.data.objects["Body"].data
        assert len(bpy.data.actions)==48
        faces = [f for f in check.polygons if f.material_index==6]
        assert len(faces)==len(indices)//3
        points = sorted({i for face in faces for i in face.vertices})
        assert len(points)==len(coords)
        for i,p in zip(points, coords):
            x,y,z = p
            assert (check.vertices[i].co-Vector((x,-z,y))).length < .000003
        path.replace(out/path.name)
    report = dict(rings=len(rows),anchors=len(anchors),triangles=len(indices)//3,
                  digest=sha256(result).hexdigest())
    report.update(measurements)
    (out/"review.json").write_text(json.dumps(report,indent=2),encoding="utf8")
    print("Waist readback",report)


if __name__ == "__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    {"create":create, "candidate":export, "fit":fit, "candidate-fit":lambda: export("24.2")}[mode]()
