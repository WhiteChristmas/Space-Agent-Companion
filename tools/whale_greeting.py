"""Author the V30.41 greeting, iris paint and brooch on the Blender master."""

from math import hypot, radians

import bpy
from mathutils import Quaternion, Vector
import numpy as np

from whale_tail_clearance import TAIL
from whale_tracks import rotation_curves, write_rotations

CLIP = "tailGreeting"
IRIS = "WhaleIris"
EXPRESSION = {"EA_aa": .85, "EA_happy_mouth": .74, "EA_happy_eye": .05}


def face_curves(action):
    bags = action.layers[0].strips[0].channelbags
    bag, = [b for b in bags if b.fcurves.find('key_blocks["EA_aa"].value')]
    return {name: bag.fcurves.find(f'key_blocks["{name}"].value') for name in EXPRESSION}


def greeting():
    action = bpy.data.actions[CLIP]
    rig = bpy.data.objects[TAIL].find_armature()
    head = rotation_curves(rig, action, "head")
    face = face_curves(action)
    # Follow the existing smile envelope, including its exact rest endpoints.
    curves = [*head, *face.values()]
    for row in zip(*(fc.keyframe_points for fc in curves), strict=True):
        assert all(k.co.x == row[0].co.x for k in row)
        t = row[4].co.y / .64
        if not t:
            continue
        assert 0 < t <= 1.0001
        pose = Quaternion([k.co.y for k in row[:4]])
        pose @= Quaternion((0, 1, 0), radians(-10.2) * t)
        pose @= Quaternion((0, 0, 1), radians(-4.8) * t)
        for k, value in zip(row[:4], pose.normalized(), strict=True):
            k.co.y = value
        for k, peak in zip(row[4:], EXPRESSION.values(), strict=True):
            k.co.y = t * peak
    for fc in curves:
        fc.update()


def teeth():
    head, = [obj for obj in bpy.data.objects if obj.type == "MESH" and
             any(m and m.name == "WhaleJawLine" for m in obj.data.materials)]
    mesh = head.data
    ids = sorted({i for p in mesh.polygons if mesh.materials[p.material_index].name ==
                  "DeepSeek_Mouth_Teeth" for i in p.vertices})
    assert len(ids) == 144
    return mesh.shape_keys.key_blocks, ids


def fit_teeth():
    # Both targets depress the lower row. At full smile their summed travel
    # used to push the teeth out through the chin. Leave the lip seam alone.
    keys, ids = teeth()
    lower = [i for i in ids if keys["EA_aa"].data[i].co.z < keys[0].data[i].co.z]
    assert len(lower) == 72
    for name in ("EA_aa", "EA_happy_mouth"):
        for i in ids:
            rest = keys[0].data[i].co
            point = keys[name].data[i].co
            if i in lower:
                point.z = rest.z + .58 * (point.z - rest.z)
            elif name == "EA_aa":
                point.z = rest.z + .78 * (point.z - rest.z)


def bake_teeth(src):
    keys, ids = teeth()
    head = next(n for n in src.doc["nodes"] if n["name"] == "Head")
    mesh = src.doc["meshes"][head["mesh"]]
    part, = [p for p in mesh["primitives"] if
             src.doc["materials"][p["material"]]["name"] == "DeepSeek_Mouth_Teeth"]
    points = src.read(part["attributes"]["POSITION"], "3f")
    for name in ("EA_aa", "EA_happy_mouth"):
        index = part["targets"][mesh["extras"]["targetNames"].index(name)]["POSITION"]
        updated = []
        for i, point, (dx, _, dz) in zip(ids, points, src.read(index, "3f"), strict=True):
            x, y, z = point
            rest = keys[0].data[i].co
            assert (rest - Vector((x, -z, y))).length < 1e-6
            updated.append((dx, keys[name].data[i].co.z - rest.z, dz))
        src.replace(index, "3f", updated)


def iris_node():
    node, = [n for n in bpy.data.materials[IRIS].node_tree.nodes if n.type == "TEX_IMAGE"]
    return node


def paint_iris(*, violet=False):
    # Paint in disc space. The mesh, skin weights and gaze controls stay intact.
    # Blender's image origin is at the lower left, glTF's is at the upper left.
    u = (np.arange(256) + .5 - 128) / 116
    x, y = np.meshgrid(u, -u)
    r = np.hypot(x, y)

    def ease(a, b, v):
        t = np.clip((v - a) / (b - a), 0, 1)
        return t*t*(3-2*t)

    def mix(a, b, w):
        return a + (np.array(b) - a) * w[..., None]

    def spot(cx, cy, rx, ry):
        return np.hypot((x-cx) / rx, (y-cy) / ry)

    # Indigo under the lid, a narrow blue rim and aqua bounce below the pupil.
    low = ease(-.36, .72, y)
    color = mix([43, 30, 76], [109, 151, 219], low) if violet else mix([42, 29, 66], [99, 176, 224], low)
    color = mix(color, [162, 145, 229], .30 * np.exp(-((r-.67)/.16)**2))
    color = mix(color, [163, 217, 249] if violet else [183, 246, 255], ease(.18, .67, y) * .92)
    color = mix(color, [53, 44, 100], ease(.81, .99, r) * (1 - .55*low))
    pupil = spot(.00, -.061, .295 if violet else .255, .415)
    color = mix(color, [40, 26, 68], (1-ease(.84, 1.07, pupil)) * (1-.38*low))
    color = mix(color, [236, 255, 255], .82*np.exp(-spot(.10, .62, .24, .27)**2))
    # Keep two readable glints at full-body viewing distance.
    for cx, cy, rx, ry in [(-.34, -.22, .14, .14), (-.51, -.015, .054, .07), (.41, .38, .062, .095)]:
        d = spot(cx, cy, rx, ry)
        color = mix(color, [255, 254, 255], np.maximum(1-ease(.82, 1.13, d), .25*np.exp(-.36*d*d)))
    rgba = np.ones((256, 256, 4), dtype=np.float32)
    rgba[:, :, :3] = color / 255
    image = bpy.data.images.new("Indigo iris", 256, 256, alpha=False)
    image.pixels.foreach_set(rgba.ravel())
    image.update()
    image.pack()
    iris_node().image = image


def brooch():
    # Refit just the pin from whale_trim.makeTrim in its sloping ribbon plane.
    # The two cuffs share this material and must keep their original data.
    mesh = bpy.data.objects["Cuff trim"].data
    colors = {}
    # The pin moved with the V24 bodice. Recover its current centre from the
    # widest ring, rather than reusing the original VRM neckline height.
    pin = [v for v in mesh.vertices if abs(v.co.x) < .024]
    base = (min(pin, key=lambda v: v.co.x).co + max(pin, key=lambda v: v.co.x).co) / 2
    up, front = Vector((0, .60, .80)), Vector((0, -.80, .60))
    for v in pin:
        rel = v.co - base
        x, y, h = rel.x / .83, rel.dot(up) / .89, rel.dot(front)
        r = hypot(x, y)
        # Compress diagonals toward four planar edges, rounding the tips.
        f = r / (abs(x)+abs(y)+1e-9)
        # Keep a dark, wider seat against the ribbon to cover the old painted
        # clasp, with a much shallower, diamond-shaped stone above it.
        span = .72 * (.10 + .90 * f)
        if h < -.007:
            span = 1.13 if h < -.020 else 1.
        depth = min(h, 0) + .60 * max(h, 0)
        v.co = base + Vector((x * span, 0, 0)) + up * (1.11*y*span) + front * depth
        if h < -.001:
            v.co.z += .005
            rgb = (13, 16, 35)
        elif r > .0145:
            rgb = (178, 123, 75) if h > .002 else (85, 42, 27)
        elif r > .0135:
            rgb = (30, 21, 38)
        else:
            # A warm rim and a diagonal reflection in the blue stone.
            light = max(0, min(1, .46 - 25*x - 34*y))
            rgb = (23+57*light, 59+89*light, 99+89*light)
        colors[v.index] = (*(c/255 for c in rgb), 1.)
    assert len(colors) == 321
    layer = mesh.color_attributes["Color"]
    for loop in mesh.loops:
        if loop.vertex_index in colors:
            layer.data[loop.index].color = colors[loop.vertex_index]
    mesh.update()


def button_ids(mesh):
    # Three disconnected domes sit in front of buttons painted on the placket.
    # Use the original coordinates, so the same islands can be found on export.
    groups = [[] for _ in range(3)]
    for i, attr in enumerate(mesh.attributes["source_rest"].data):
        x, y, z = attr.vector
        if abs(x) < .008 and -y > .390 and 1.217 < z < 1.294:
            groups[0 if z < 1.24 else 1 if z < 1.27 else 2].append(i)
    nearby = {i: set() for ids in groups for i in ids}
    for edge in mesh.edges:
        a, b = edge.vertices
        if a in nearby:
            nearby[a].add(b)
        if b in nearby:
            nearby[b].add(a)
    for ids in groups:
        # Exclude entire islands connected to the placket, independent of edge order.
        selected = set(ids)
        border = [i for i in ids if not nearby[i] <= selected]
        while border:
            i = border.pop()
            if i in selected:
                selected.remove(i)
                border.extend(nearby[i] & selected)
        assert len(selected) == 41
        ids[:] = sorted(selected)
    return groups


def buttons():
    mesh = bpy.data.objects["Bodice and sleeves"].data
    # Centre, outward normal at the three marks on the placket (bottom first).
    anchors = [((0, -.423, 1.234), (0, -.80, -.60)),
               ((0, -.419, 1.270), (0, -.80, .60)),
               ((0, -.392, 1.295), (0, -.47, .88))]
    coords = {}
    for ids, (centre, normal) in zip(button_ids(mesh), anchors, strict=True):
        n = Vector(normal).normalized()
        origin = sum((mesh.vertices[i].co for i in ids), Vector()) / len(ids)
        for i in ids:
            v = mesh.vertices[i]
            d = v.co - origin
            # Shallow domes, following the slope of the fabric. Use the navy
            # centre of the existing print for their matching satin finish.
            v.co = Vector(centre) + .93*d - .61*n*d.dot(n)
            coords[i] = (.4401 + .24*d.z, 1 - (.046 + .22*d.x))
    for loop in mesh.loops:
        if loop.vertex_index in coords:
            mesh.uv_layers.active.data[loop.index].uv = coords[loop.vertex_index]
    mesh.update()


def fit():
    greeting()
    fit_teeth()
    paint_iris()
    brooch()
    buttons()


def bake(src):
    bake_teeth(src)
    rig = bpy.data.objects[TAIL].find_armature()
    write_rotations(src, rig, {CLIP: ("head",)})
    clip = next(c for c in src.doc["animations"] if c["name"] == CLIP)
    channel, = [c for c in clip["channels"] if c["target"]["path"] == "weights"]
    node = src.doc["nodes"][channel["target"]["node"]]
    assert node["name"] == "Head"
    names = src.doc["meshes"][node["mesh"]]["extras"]["targetNames"]
    track = clip["samplers"][channel["sampler"]]
    times = src.read(track["input"], "f")
    values = src.read(track["output"], "f")
    assert len(values) == len(names)*len(times)
    for name, fc in face_curves(bpy.data.actions[CLIP]).items():
        for i, (time,) in enumerate(times):
            k = i*len(names)+names.index(name)
            value = fc.evaluate(time * 24)
            assert 0 <= value <= 1
            values[k] = (value,)
    src.replace(track["output"], "f", values)

    material = next(m for m in src.doc["materials"] if m["name"] == IRIS)
    texture = material["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    image = src.doc["images"][src.doc["textures"][texture]["source"]]
    png = iris_node().image.packed_file.data
    assert image["mimeType"] == "image/png" and png.startswith(b"\x89PNG")
    src.changes[image["bufferView"]] = png

    # Positions and normals already flow through wardrobe.transfer.
    mesh = bpy.data.objects["Cuff trim"].data
    index = src.parts[5]["attributes"]["COLOR_0"]
    colors = src.read(index, "4B")
    assert len(mesh.vertices) == len(colors)
    layer = mesh.color_attributes["Color"]
    for loop in mesh.loops:
        i = loop.vertex_index
        if abs(mesh.vertices[i].co.x) < .024:
            colors[i] = tuple(round(c*255) for c in layer.data[loop.index].color)
    src.replace(index, "4B", colors)
    mesh = bpy.data.objects["Bodice and sleeves"].data
    index = src.parts[0]["attributes"]["TEXCOORD_0"]
    uv = src.read(index, "2f")
    assert len(uv) == len(mesh.vertices)
    selected = {i for ids in button_ids(mesh) for i in ids}
    for loop in mesh.loops:
        if loop.vertex_index in selected:
            u, v = mesh.uv_layers.active.data[loop.index].uv
            uv[loop.vertex_index] = (u, 1-v)
    src.replace(index, "2f", uv)


def verify():
    from check_whale_smile import measure

    action = bpy.data.actions[CLIP]
    curves = face_curves(action)
    start, end = action.frame_range
    assert tuple(iris_node().image.size) == (256, 256)
    report = {}
    keys, ids = teeth()
    report["lowerTeeth"] = measure(keys, ids)
    assert not any(x["contacts"] for x in report["lowerTeeth"].values()), report
    low = min((keys["EA_aa"].data[i].co + keys["EA_happy_mouth"].data[i].co
               - keys[0].data[i].co).z for i in ids)
    assert low > 1.421, low
    report["fullSmileTeethMinMm"] = round(1000*low, 2)
    for name, fc in curves.items():
        assert fc.evaluate(start) == fc.evaluate(end) == 0
        peak = fc.evaluate((start + end) / 2)
        assert abs(peak - EXPRESSION[name]) < .003
        report[name] = round(peak, 4)
    return report
