"""Isolated V31 face studies. Run in background Blender with -- create or -- export."""

from hashlib import sha256
import json
from math import exp
from pathlib import Path
import struct
import subprocess
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_limbs import OUT, Portrait, master
from whale_tailor import rotate_normals

SOURCE = "v30.3"
STUDY = "v31-study"
JAW = "Study - softer jaw"
COLLAR = "Study - lower neckline"


def smooth(x):
    t = max(0, min(1, x))
    return t * t * (3 - 2 * t)


def change(name, point):
    x, y, z = point
    if name == JAW:
        # Preserve the expression region and the neck. Treat the outline shell
        # as the same surface as the chin so their silhouettes remain aligned.
        lower = 1 - smooth((z - 1.425) / .040)
        corner = smooth((abs(x) - .033) / .020)
        lift = .0015 * exp(-(x / .015)**2) * (1 - smooth((z - 1.418) / .018))
        return Vector((x * .048 * corner * lower, 0, lift))
    # Translate the bow and pin together. Ease displacement into the bodice
    # below the bow and into the shoulders outside the collar opening.
    falloff = smooth((z - 1.314) / .036) * (1 - smooth((abs(x) - .018) / .036))
    return Vector((0, -.0025 * falloff, -.005 * falloff))


def pieces(src):
    head = next(obj for obj in bpy.data.objects if obj.type == "MESH" and
                any(m and m.name == "WhaleJawLine" for m in obj.data.materials))
    node = next(n for n in src.doc["nodes"] if n["name"] == "Head")
    offset = 0
    for i, part in enumerate(src.doc["meshes"][node["mesh"]]["primitives"]):
        if i in (0, 6):
            material = src.doc["materials"][part["material"]]["name"]
            assert material == ("WhaleFace" if i == 0 else "WhaleJawLine")
            yield JAW, head, part, offset
        offset += src.doc["accessors"][part["attributes"]["POSITION"]]["count"]
    assert offset == len(head.data.vertices)
    yield COLLAR, bpy.data.objects["Bodice and sleeves"], src.parts[0], 0
    yield COLLAR, bpy.data.objects["Cuff trim"], src.parts[5], 0


def create():
    dest = master(STUDY)
    if dest.exists():
        raise FileExistsError(dest)
    bpy.ops.wm.open_mainfile(filepath=str(master(SOURCE)), load_ui=False)
    src = Portrait(SOURCE)
    for name, ob, part, offset in pieces(src):
        if not ob.data.shape_keys:
            ob.shape_key_add(name="Basis", from_mix=False)
        keys = ob.data.shape_keys.key_blocks
        key = keys.get(name) or ob.shape_key_add(name=name, from_mix=False)
        key.value = 0
        for i, (x, y, z) in enumerate(src.read(part["attributes"]["POSITION"], "3f")):
            base = keys[0].data[offset + i].co
            assert (base - Vector((x, -z, y))).length < 1e-6
            key.data[offset + i].co = base + change(name, base)
    bpy.context.scene["study_source"] = src.digest
    dest.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(dest))


def bake(src, variant, key_name=None):
    report = {}
    for name, ob, part, offset in pieces(src):
        if name != variant:
            continue
        keys = ob.data.shape_keys.key_blocks
        key = keys[key_name or name]
        factor = (0 if key.mute else key.value) if key_name else 1
        if key_name:
            report["jawWeight"] = factor
        attrs = part["attributes"]
        points = src.read(attrs["POSITION"], "3f")
        updated, distances = [], []
        for i, (x, y, z) in enumerate(points):
            delta = key.data[i+offset].co - keys[0].data[i+offset].co
            delta *= factor
            dx, dy, dz = delta
            updated.append((x + dx, y + dz, z - dy))
            if delta.length > 1e-7:
                distances.append(delta.length * 1000)
        maximum = max(distances, default=0)
        assert (distances or factor == 0) and maximum < 11
        indices = src.read(part["indices"], "H")
        src.replace(attrs["POSITION"], "3f", updated)
        if "NORMAL" in attrs:
            normals = src.read(attrs["NORMAL"], "3f")
            rotate_normals(points, updated, indices, normals)
            src.replace(attrs["NORMAL"], "3f", normals)
        material = src.doc["materials"][part["material"]]["name"]
        report[material] = dict(edited=len(distances), maxMm=round(maximum, 3))
        if material == "WhaleFace":
            # The independently animated lip patch shares seam positions with
            # the face. Even a small shift there opens a crack near the smile.
            node = next(n for n in src.doc["nodes"] if n["name"] == "Head")
            lip = src.doc["meshes"][node["mesh"]]["primitives"][4]
            lip_points = set(src.read(lip["attributes"]["POSITION"], "3f"))
            seam = [i for i, p in enumerate(points) if p in lip_points]
            assert seam and all(updated[i] == points[i] for i in seam)
            report[material]["fixedLipSeam"] = len(seam)
    return report


def save(src, path):
    # Retain source meshes, skeleton, animation, 23 face deltas and atlas bytes.
    binary = bytearray(src.binary)
    for index, payload in src.changes.items():
        view = src.doc["bufferViews"][index]
        start = view.get("byteOffset", 0)
        assert len(payload) == view["byteLength"]
        binary[start:start+len(payload)] = payload
    assert len(src.changes) == (3 if path.stem == "jaw" else 4)
    src.extras["remaster"] = "Whale portrait study 31"
    src.extras["draft"] = path.stem
    header = json.dumps(src.doc, separators=(",", ":"), ensure_ascii=False).encode()
    header += b" " * (-len(header) % 4)
    blob = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(binary), len(header), b"JSON")
    blob += header + struct.pack("<I4s", len(binary), b"BIN\0") + binary
    path.write_bytes(blob)
    return sha256(blob).hexdigest()


def export():
    folder = OUT / STUDY
    folder.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(master(STUDY)), load_ui=False)
    report = {}
    for label, key in (("jaw", JAW), ("collar", COLLAR)):
        src = Portrait(SOURCE)
        assert src.digest == bpy.context.scene["study_source"]
        report["source"] = src.digest
        report[label] = bake(src, key)
        report[label]["digest"] = save(src, folder / (label + ".glb"))
    for label in ("jaw", "collar"):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(folder / (label + ".glb")))
        assert len(bpy.data.actions) == 48
        assert any(len(s.key_blocks) == 24 and "EA_blink" in s.key_blocks for s in bpy.data.shape_keys)
        assert any(len(arm.bones) == 231 for arm in bpy.data.armatures)
        # Reuse the existing profile, speech and blink bounds on the exported
        # GLB. No Three.js runtime or private test fixture is needed here.
        subprocess.run(["node", "--input-type=module", "-e", """
import {readFileSync} from "node:fs"
import {checkProfile} from "./tools/whale_profile.mjs"
const file = readFileSync(process.argv[1])
const end = 20 + file.readUInt32LE(12)
const doc = JSON.parse(file.toString("utf8", 20, end))
const arrays = doc.accessors.map(accessor => {
  const view = doc.bufferViews[accessor.bufferView]
  const Type = {5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[accessor.componentType]
  if (!Type || view.byteStride || accessor.sparse) throw Error("Expected packed whale streams")
  const width = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[accessor.type]
  const start = file.byteOffset + end + 8 + (view.byteOffset || 0) + (accessor.byteOffset || 0)
  return new Type(file.buffer, start, accessor.count * width)
})
console.log(doc.asset.extras.draft, checkProfile(doc, arrays, true))
""", str(folder / (label + ".glb"))], cwd=OUT.parents[1], check=True)
    (folder / "review.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print(report)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Use a separate background Blender process")
    command, = sys.argv[sys.argv.index("--") + 1:]
    {"create": create, "export": export}[command]()
