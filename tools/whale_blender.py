"""V22 authoring master. Run in Blender from the repository root (see CHARACTER_ART.md)."""
from hashlib import sha256
import json
from math import exp
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "art-local/whale/v22"
MASTER = ART / "whale-v22.blend"
SEED = ART / "source-v19.glb"
OUTPUT = ROOT / "build/portraits/v22"
SHAPES = {"Body": "V22 Bodice and sleeves", "Spring_59_skirt": "V22 Skirt silhouette"}
VIEWS = {"Front": (0, -5, 0), "Right": (5, 0, 0), "Back": (0, 5, 0)}


def smooth(a, b, value):
    t = min(1, max(0, (value - a) / (b - a)))
    return t * t * (3 - 2 * t)


def fit(name, point):
    # Blender axes: X lateral, -Y forward, Z up. Keep the waist seam fixed.
    x, y, z = point
    u = abs(x)
    if name == "Body":
        bodice = exp(-((z - 1.24) / .072) ** 2) * smooth(.18, .125, u)
        sleeve = smooth(.155, .21, u) * smooth(.36, .29, u) * smooth(1.12, 1.19, z)
        return (x * (1 - .06 * bodice), y + .08 * sleeve * (-.235 - y),
                z + .12 * sleeve * (1.30 - z))
    # Narrow the side panels more than the apron; preserve the lap and hem height.
    side = smooth(.12, .39, u) * smooth(.99, .56, z)
    return (x * (1 - .085 * side), y, z)


def source_document(data):
    end = 20 + struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:end])
    if doc["asset"]["extras"]["remaster"] != "Whale portrait study 19":
        raise ValueError("V22 requires the V19 desktop source")
    return end, doc


def create():
    if MASTER.exists():
        raise FileExistsError(f"Existing master protected: {MASTER}")
    ART.mkdir(parents=True, exist_ok=True)
    if SEED.exists():
        source_document(SEED.read_bytes())
    else:
        data = (ROOT / "build/portraits/whale-desktop.glb").read_bytes()
        source_document(data)
        with SEED.open("xb") as stream:
            stream.write(data)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SEED), import_pack_images=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene["seed_sha256"] = sha256(SEED.read_bytes()).hexdigest()
    scene["authoring_version"] = 22
    scene.frame_start, scene.frame_end = 0, 86
    scene.frame_set(0)
    for obj in scene.objects:
        obj.select_set(False)
        if obj.type == "ARMATURE":
            obj.hide_set(True)
    for name, label in SHAPES.items():
        obj = bpy.data.objects[name]
        if obj.data.shape_keys:
            raise ValueError(f"Unexpected existing body shapes on {name}")
        obj.shape_key_add(name="Basis")
        key = obj.shape_key_add(name=label, from_mix=False)
        for v in key.data:
            v.co = fit(name, v.co)
        key.value = 1
        obj.active_shape_key_index = 1
    cameras = bpy.data.collections.new("Review - orthographic")
    scene.collection.children.link(cameras)
    target = Vector((0, -.24, .86))
    for name, offset in VIEWS.items():
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        cameras.objects.link(cam)
        cam.location = target + Vector(offset)
        cam.rotation_euler = (-Vector(offset)).to_track_quat("-Z", "Y").to_euler()
        cam.data.type, cam.data.ortho_scale = "ORTHO", 1.96
        cam.hide_select = True
        cam.hide_set(True)
    scene.camera = bpy.data.objects["Front"]
    scene.render.resolution_x, scene.render.resolution_y = 800, 1040
    scene.render.resolution_percentage = 100
    body = bpy.data.objects["Body"]
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.color_type = "TEXTURE"
            region = space.region_3d
            region.view_perspective = "ORTHO"
            region.view_location = target
            region.view_rotation = scene.camera.rotation_euler.to_quaternion()
            region.view_distance = 3.4
    bpy.ops.file.pack_all()
    inspect()
    bpy.ops.wm.save_as_mainfile(filepath=str(MASTER))


def inspect():
    scene = bpy.context.scene
    assert scene["seed_sha256"] == sha256(SEED.read_bytes()).hexdigest()
    rig, = [o for o in scene.objects if o.type == "ARMATURE"]
    face, = [k for k in bpy.data.shape_keys if "EA_blink" in k.key_blocks]
    assert len(face.key_blocks) == 24 and len(rig.data.bones) == 231
    assert len(bpy.data.actions) == 48 and len(rig.animation_data.nla_tracks) == 48
    assert all(name in bpy.data.actions for name in ("idle", "sitSeiza", "gazeLevel", "jawLevel"))
    textures = [i for i in bpy.data.images if i.source == "FILE"]
    assert textures and all(i.packed_file for i in textures)
    assert all(scene.objects[n].data.type == "ORTHO" for n in VIEWS)
    rows = {}
    for name, label in SHAPES.items():
        keys = scene.objects[name].data.shape_keys.key_blocks
        a, b = keys["Basis"].data, keys[label].data
        assert len(a) == len(b) and len(a) > 0
        rows[name] = {"vertices": len(a), "weight": keys[label].value,
                      "max_delta_mm": round(max((u.co-v.co).length for u, v in zip(a, b))*1000, 2)}
    OUTPUT.mkdir(parents=True, exist_ok=True)
    report = {"seed": scene["seed_sha256"], "bones": len(rig.data.bones),
              "actions": len(bpy.data.actions), "textures": len(textures), "shapes": rows}
    (OUTPUT / "review.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print("Authoring review", report)


def candidate():
    """Transfer only V22's two bind-space keys, preserving the existing animation ABI."""
    data = bytearray(SEED.read_bytes())
    end, doc = source_document(data)
    doc["asset"]["extras"]["remaster"] = "Whale portrait study 22"
    xyz = struct.Struct("<3f")

    def offset(a):
        view = doc["bufferViews"][a["bufferView"]]
        assert a["type"] == "VEC3" and a["componentType"] == 5126
        assert not view.get("byteStride") and not a.get("sparse")
        return end + 8 + view.get("byteOffset", 0) + a.get("byteOffset", 0)

    for name, label in SHAPES.items():
        obj = bpy.data.objects[name]
        basis, key = obj.data.shape_keys.key_blocks
        assert key.name == label and key.relative_key == basis
        # Blender imports sorted referenced vertices per primitive, skipping unused ones.
        cursor = 0
        node = next(n for n in doc["nodes"] if n["name"] == name)
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            assert not prim.get("targets")
            pos, norm = [doc["accessors"][prim["attributes"][a]] for a in ("POSITION", "NORMAL")]
            start, normals = offset(pos), offset(norm)
            points = [xyz.unpack_from(data, start + i*12) for i in range(pos["count"])]
            idx = doc["accessors"][prim["indices"]]
            view = doc["bufferViews"][idx["bufferView"]]
            at = end + 8 + view.get("byteOffset", 0) + idx.get("byteOffset", 0)
            ids = struct.unpack_from("<" + str(idx["count"]) + {5123:"H", 5125:"I"}[idx["componentType"]], data, at)
            updated = points.copy()
            for k in sorted(set(ids)):
                before = basis.data[cursor].co
                x, y, z = points[k]
                if (before - Vector((x, -z, y))).length > 2e-6:
                    raise ValueError(f"Basis changed on {name} at {cursor}")
                delta = (key.data[cursor].co - before) * (0 if key.mute else key.value)
                updated[k] = (x + delta.x, y + delta.z, z - delta.y)
                cursor += 1

            # Rotate split normals by the change in geometric normal.
            def normals_for(coords):
                out = [Vector((0,0,0)) for _ in coords]
                vertices = list(map(Vector, coords))
                for k in range(0, len(ids), 3):
                    a,b,c = ids[k:k+3]
                    n = (vertices[b]-vertices[a]).cross(vertices[c]-vertices[a])
                    for v in (a,b,c):
                        out[v] += n
                return out
            for i, (n, m) in enumerate(zip(normals_for(points), normals_for(updated))):
                xyz.pack_into(data, start + 12*i, *updated[i])
                if n != m and n.length > 1e-10 and m.length > 1e-10:
                    at = normals + 12*i
                    original = Vector(xyz.unpack_from(data, at))
                    xyz.pack_into(data, at, *(n.rotation_difference(m) @ original).normalized())
            pos["min"] = list(map(min, zip(*updated)))
            pos["max"] = list(map(max, zip(*updated)))
        assert cursor == len(basis.data), f"Unmatched vertices on {name}"
    header = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    header += b" " * (-len(header) % 4)
    output = data[:20] + header + data[end:]
    struct.pack_into("<II", output, 8, len(output), len(header))
    (OUTPUT / "whale-v22.glb").write_bytes(output)


if __name__ == "__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    if mode == "create":
        create()
    elif mode in ("review", "candidate"):
        bpy.ops.wm.open_mainfile(filepath=str(MASTER), load_ui=False)
        inspect()
        if mode == "candidate":
            candidate()
    else:
        raise ValueError("Expected create, review or candidate")
