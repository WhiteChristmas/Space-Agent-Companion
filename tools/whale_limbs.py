"""Blender V24.2b leg fit and V24.3 local mesh refinement. Keep source rigs intact."""
from collections import defaultdict
from hashlib import sha256
import json
from math import exp
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "art-local/whale"
OUT = ROOT / "build/portraits"
KEY = "V24.2b Pelvis and leg contour"
FORMATS = dict(POSITION="3f", NORMAL="3f", TEXCOORD_0="2f", JOINTS_0="4B", WEIGHTS_0="4f", COLOR_0="4B")


def master(version):
    return ART / version / f"whale-{version}.blend"


class Portrait:
    def __init__(self, version):
        data = (OUT/version/f"whale-{version}.glb").read_bytes()
        self.digest = sha256(data).hexdigest()
        end = 20+struct.unpack_from("<I", data, 12)[0]
        self.doc = json.loads(data[20:end])
        self.binary = data[end+8:]
        self.changes = {}
        self.extras = self.doc["asset"]["extras"]
        assert self.extras["remaster"] == "Whale portrait study "+("24.21" if version=="v24.2b" else version[1:])
        node = next(n for n in self.doc["nodes"] if n["name"] == "Body")
        self.parts = self.doc["meshes"][node["mesh"]]["primitives"]

    def read(self, index, fmt):
        a = self.doc["accessors"][index]
        view = self.doc["bufferViews"][a["bufferView"]]
        assert not view.get("byteStride") and not a.get("sparse")
        s = view.get("byteOffset",0)+a.get("byteOffset",0)
        item = struct.Struct("<"+fmt)
        return [item.unpack_from(self.binary,s+i*item.size) for i in range(a["count"])]

    def replace(self, index, fmt, rows):
        acc = self.doc["accessors"][index]
        view = acc["bufferView"]
        assert not acc.get("byteOffset") and view not in self.changes
        assert sum(a.get("bufferView")==view for a in self.doc["accessors"]) == 1
        self.changes[view] = b"".join(struct.pack("<"+fmt,*row) for row in rows)
        acc["count"] = len(rows)
        if "min" in acc:
            acc.update(min=list(map(min,zip(*rows))), max=list(map(max,zip(*rows))))

    def save(self, version, report, validate_body=None):
        binary = bytearray()
        for i, view in enumerate(self.doc["bufferViews"]):
            start = view.get("byteOffset",0)
            data = self.changes.get(i)
            if data is None:
                data = self.binary[start:start+view["byteLength"]]
            binary.extend(bytes(-len(binary)%4))
            view.update(byteOffset=len(binary),byteLength=len(data))
            binary.extend(data)
        binary.extend(bytes(-len(binary)%4))
        self.doc["buffers"][0]["byteLength"] = len(binary)
        self.extras["remaster"] = "Whale portrait study "+("24.21" if version=="v24.2b" else version[1:])
        header = json.dumps(self.doc,separators=(",",":"),ensure_ascii=False).encode()
        header += b" "*(-len(header)%4)
        blob = struct.pack("<4sIII4s",b"glTF",2,28+len(header)+len(binary),len(header),b"JSON")
        blob += header+struct.pack("<I4s",len(binary),b"BIN\0")+binary
        folder = OUT/version
        folder.mkdir(parents=True,exist_ok=True)
        with TemporaryDirectory(dir=folder) as tmp:
            path = Path(tmp)/f"whale-{version}.glb"
            path.write_bytes(blob)
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=str(path))
            body = bpy.data.objects["Body"]
            if body.type=="EMPTY":
                # Blender separates a skinned node with animated morphs from its mesh.
                node = next(n for n in self.doc["nodes"] if n["name"]=="Body")
                body = bpy.data.objects[self.doc["meshes"][node["mesh"]]["name"]]
            assert len(body.find_armature().data.bones)==231 and len(bpy.data.actions)==48
            assert len(body.data.polygons)*3 == sum(self.doc["accessors"][p["indices"]]["count"] for p in self.parts)
            if validate_body:
                report["contacts"] = validate_body(body)
            path.replace(folder/path.name)
        report["digest"] = sha256(blob).hexdigest()
        (folder/"review.json").write_text(json.dumps(report,indent=2), encoding="utf8")
        print(report)


def leg_fit(p):
    x,y,z = p
    if not .16 < z < .995:
        return p
    # Preserve shoe collar, inner thigh, knee pivot and the original 20-point weld.
    side = 1 if x > 0 else -1
    outside = min(1,max(0,(abs(x)-.056)/.066))
    hip = exp(-((z-.901)/.057)**2)*min(1,(.995-z)/.04)
    calf = exp(-((z-.404)/.086)**2)*min(1,(z-.16)/.08)
    upper = exp(-((z-.755)/.09)**2)
    knee = exp(-((z-.566)/.051)**2)
    center = .003+side*(.080+.013*min(1,max(0,(.566-z)/.437)))
    dx = side*outside*(.004*hip-.002*upper) + (x-center)*(.034*knee-.047*calf)
    dy = (y+.275)*.033*hip - (y+.228)*.04*calf
    return Vector((x+dx,y+dy,z))


def leg_master():
    path = master("v24.2b")
    if path.exists():
        raise FileExistsError(path)
    bpy.ops.wm.open_mainfile(filepath=str(master("v24.2")),load_ui=False)
    scene = bpy.context.scene
    for name in ("Body","V24.1 Body foundation"):
        obj = bpy.data.objects[name]
        key = obj.shape_key_add(name=KEY,from_mix=False)
        for v in key.data:
            v.co = leg_fit(v.co)
        key.value = 1
    scene["authoring_version"] = "24.2b"
    scene["parent_digest"] = Portrait("v24.2").digest
    path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


def export_legs():
    bpy.ops.wm.open_mainfile(filepath=str(master("v24.2b")),load_ui=False)
    src = Portrait("v24.2")
    assert bpy.context.scene["parent_digest"] == src.digest
    part = src.parts[4]
    attr = part["attributes"]
    pos = src.read(attr["POSITION"],"3f")
    norm = src.read(attr["NORMAL"],"3f")
    mesh = bpy.data.objects["Body"].data
    ids = sorted({i for f in mesh.polygons if f.material_index==4 for i in f.vertices})
    assert len(ids)==len(pos)
    keys = mesh.shape_keys.key_blocks
    key = keys[KEY]
    updated = []
    for i, (x,y,z) in zip(ids,pos):
        base = keys["Basis"].data[i].co
        assert (base-Vector((x,-z,y))).length < 2e-6
        dx,dy,dz = (key.data[i].co-base)*(0 if key.mute else key.value)
        updated.append((x+dx,y+dz,z-dy))
    delta = [(Vector(a)-Vector(b)).length for a,b in zip(pos,updated)]
    assert all(delta[i]==0 for i in src.extras["waistAnchors"])
    assert all(d==0 for p,d in zip(pos,delta) if p[1]<=.16)
    faces = [k for k, in src.read(part["indices"],"H")]
    def geometric(points):
        sums = [Vector() for _ in points]
        vs = list(map(Vector,points))
        for i in range(0,len(faces),3):
            a,b,c = faces[i:i+3]
            n = (vs[b]-vs[a]).cross(vs[c]-vs[a])
            for k in (a,b,c):
                sums[k] += n
        return sums
    for i,(a,b) in enumerate(zip(geometric(pos),geometric(updated))):
        if min(a.length,b.length)>1e-10 and a!=b:
            norm[i] = tuple((a.rotation_difference(b) @ Vector(norm[i])).normalized())
    src.replace(attr["POSITION"],"3f",updated)
    src.replace(attr["NORMAL"],"3f",norm)
    report = dict(changed=sum(d>1e-6 for d in delta),max_mm=round(max(delta)*1000,2))
    for name,z in [("hip",.901),("calf",.404)]:
        def span(points):
            band = [x for x,h,_ in points if abs(h-z)<.028 and (name=="hip" or x>0)]
            return round(1000*(max(band)-min(band)),2)
        report[name] = [span(pos),span(updated)]
    src.save("v24.2b",report)


if __name__ == "__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    {"legs":leg_master,"export-legs":export_legs}[mode]()
