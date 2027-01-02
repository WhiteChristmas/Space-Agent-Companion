"""Reversible portrait adjustments on the existing V31 head and iris rig."""

import struct

import bpy
import numpy as np

from whale_drape import offsets, smooth
from whale_greeting import iris_node
from whale_silhouette import add_key
from whale_tailor import rotate_normals


CHIN = "V39 Cheek to chin"
SMILE = "V39 Mouth corners"
DEPTH = "V39 Mouth depth"
TINT = "V39 Cheek glaze"
PAINT = "V39 Portrait colours"
# Source order retained by the dressed V24 master and its morph targets.
# The two separate skin islands share WhaleFace. The offsets must not be
# recovered by simply grouping all triangles with that material.
PARTS = (
    ("cheek", CHIN, "WhaleFace", 3615),
    ("inner", DEPTH, "DeepSeek_Mouth_Inner", 475),
    ("teeth", DEPTH, "DeepSeek_Mouth_Teeth", 144),
    ("tongue", DEPTH, "DeepSeek_Mouth_Tongue", 972),
    ("smile", SMILE, "WhaleFace", 1575),
    ("fins", None, "Material_head.001", 5156),
    ("outline", CHIN, "WhaleJawLine", 703),
)


def vertex_ranges():
    start = 0
    for label, _, _, count in PARTS:
        yield label, range(start, start+count)
        start += count


def head_object():
    head, = [obj for obj in bpy.data.objects if obj.type == "MESH" and
             any(mat and mat.name == "WhaleJawLine" for mat in obj.data.materials)]
    return head


def contour(points):
    # Blend the two sides into a small, lowered tip. Preserve the mid-lip
    # patch, the eye sockets and the meeting of the face and neck.
    x, y, z = points.T
    side = np.abs(x)
    tip = smooth((1.436-z)/.017) * np.exp(-((x+.0002)/.010)**2)
    cheek = smooth((side-.032)/.016) * np.exp(-((z-1.455)/.019)**2)
    cheek *= smooth((1.483-z)/.012)
    return np.stack((np.sign(x)*.00046*cheek, -.00132*cheek-.00075*tip, -.00128*tip), 1)


def smile(points, border):
    x, y, z = points.T
    # Only reshape the lip patch inside its welded perimeter. Retain the
    # centre line, teeth, tongue and every animated vowel displacement.
    distance = np.min(np.linalg.norm(points[:, None]-border, axis=2), axis=1)
    corner = smooth(distance/.006) * smooth((np.abs(x)-.003)/.012)
    corner *= np.exp(-((z-1.453)/.009)**2)
    return np.stack((np.sign(x)*.00115*corner, -.00022*corner, .00077*corner), 1)


def iris():
    # Disc-space paint. Positive y points down after the glTF V flip.
    axis = (np.arange(256)+.5-128)/116
    x, y = np.meshgrid(axis, -axis)
    radius = np.hypot(x, y)

    def oval(cx, cy, rx, ry):
        return np.hypot((x-cx)/rx, (y-cy)/ry)

    def mix(rgb, color, t):
        return rgb + (np.array(color)-rgb)*t[..., None]

    # A dark upper crescent under the lash, a narrower violet pupil looking
    # just above centre and a cool reflected arc along the lower limbus.
    low = smooth((y+.48)/1.18)
    rgb = mix([41, 28, 63], [110, 147, 211], low)
    rgb = mix(rgb, [133, 122, 198], .38*np.exp(-((radius-.65)/.22)**2))
    rgb = mix(rgb, [161, 218, 241], .93*smooth((y-.04)/.64))
    rgb = mix(rgb, [45, 40, 85], smooth((radius-.78)/.23)*(1-.48*low))
    pupil = oval(.00, -.19, .262, .446)
    rgb = mix(rgb, [47, 31, 74], (1-smooth((pupil-.82)/.32))*(1-.34*low))
    rgb = mix(rgb, [213, 250, 255], .56*np.exp(-oval(.12, .65, .36, .27)**2))
    for cx, cy, rx, ry in [(-.34, -.28, .12, .16), (-.47, -.02, .048, .062), (.42, .38, .043, .062)]:
        d = oval(cx, cy, rx, ry)
        rgb = mix(rgb, [255, 253, 255], np.maximum(1-smooth((d-.79)/.38), .18*np.exp(-.38*d*d)))
    pixels = np.ones((256, 256, 4), dtype=np.float32)
    pixels[:, :, :3] = rgb/255
    image = bpy.data.images.new("V39 Violet and clear blue", 256, 256, alpha=False)
    image.pixels.foreach_set(pixels.ravel())
    image.update()
    image.pack()
    return image


def fit():
    obj = head_object()
    mesh = obj.data
    keys = mesh.shape_keys.key_blocks
    rest = np.array([p.co[:] for p in keys[0].data])
    # The two face patches share one material. Use the original glTF order
    # and verify the seam before creating either preview shape.
    ids = dict(vertex_ranges())
    face, lips, line = (np.array(ids[k]) for k in ("cheek", "smile", "outline"))
    assert len(rest) == line[-1]+1
    lip_points = {tuple(p) for p in rest[lips]}
    border = np.array([p for p in rest[face] if tuple(p) in lip_points])
    assert len(border) == 48

    def adjust(points, ids, change):
        delta = np.zeros_like(points)
        delta[ids] = change(points[ids])
        return delta

    add_key(obj, CHIN, lambda p: adjust(p, np.r_[face, line], contour))
    add_key(obj, SMILE, lambda p: adjust(p, lips, lambda rows: smile(rows, border)))
    # Recess the entire interior in head space. The base of the tongue
    # also needs clearance from the chin at full "oh" plus a broad smile.
    def recess(p):
        delta = np.zeros_like(p)
        delta[len(face):lips[0], 1] = .0086
        tongue = ids["tongue"]
        delta[tongue, 2] = .0076*smooth((p[tongue, 1]+.334)/.021)
        return delta

    add_key(obj, DEPTH, recess)

    # A paintable multiplier on vertices, shared by split edges. Keep the
    # centre and the neutral swatches used by the eyelids untouched.
    tint = mesh.color_attributes.new(name=TINT, type="FLOAT_COLOR", domain="POINT")
    colors = np.ones((len(rest), 4), dtype=np.float32)
    x, y, z = rest[face].T
    flush = np.exp(-((np.abs(x)-.049)/.021)**2-((z-1.472)/.014)**2)
    flush *= smooth((np.abs(x)-.032)/.011) * smooth((-y-.275)/.042)
    colors[face, 1] -= flush*.11
    colors[face, 2] -= flush*.17
    tint.data.foreach_set("color", colors.ravel())
    mat = bpy.data.materials["WhaleIris"]
    mat[PAINT] = True
    mat["V39 original iris"] = iris_node().image
    iris_node().image = iris()


def current(src, index):
    # V31 has already emitted the cheek + ink offsets into the staging
    # buffer. Read that result, not the original V24 bind positions.
    attr = src.doc["accessors"][index]
    view = attr["bufferView"]
    if view in src.changes:
        assert not attr.get("byteOffset") and len(src.changes[view]) == 12*attr["count"]
        return list(struct.iter_unpack("<3f", src.changes.pop(view)))
    return src.read(index, "3f")


def bake(src):
    obj = head_object()
    keys = obj.data.shape_keys.key_blocks
    mat = bpy.data.materials["WhaleIris"]
    enabled = mat[PAINT]
    node = next(n for n in src.doc["nodes"] if n["name"] == "Head")
    parts = src.doc["meshes"][node["mesh"]]["primitives"]
    report = dict(colours=bool(enabled))
    changes = {name: np.array(offsets(keys[name])) for name in (CHIN, SMILE, DEPTH)}
    ranges = dict(vertex_ranges())
    for part, (label, name, material, expected) in zip(parts, PARTS, strict=True):
        attrs = part["attributes"]
        count = src.doc["accessors"][attrs["POSITION"]]["count"]
        assert src.doc["materials"][part["material"]]["name"] == material
        assert count == expected
        if not name:
            continue
        delta = changes[name][ranges[label]]
        lengths = np.linalg.norm(delta, axis=1)*1000
        assert lengths.max() < (12 if name == DEPTH else 3)
        report[label] = dict(vertices=int((lengths > .0001).sum()), maxMm=round(float(lengths.max()), 3))
        points = current(src, attrs["POSITION"])
        updated = (np.array(points)+delta[:, [0, 2, 1]] * [1, 1, -1]).tolist()
        if label == "cheek":
            lip_points = set(src.read(parts[4]["attributes"]["POSITION"], "3f"))
            border = [p for p in points if p in lip_points]
            assert len(border) == 48
            seam = set(border)
            report["fixedSeam"] = len(border)
        if label in ("cheek", "smile"):
            assert all(updated[i] == list(p) for i, p in enumerate(points) if p in seam)
        src.replace(attrs["POSITION"], "3f", updated)
        if (name != DEPTH or label == "tongue") and "NORMAL" in attrs:
            normals = current(src, attrs["NORMAL"])
            rotate_normals(points, updated, src.read(part["indices"], "H"), normals)
            src.replace(attrs["NORMAL"], "3f", normals)
        if label == "cheek" and enabled:
            coat = obj.data.color_attributes[TINT].data
            colors = src.read(attrs["COLOR_0"], "4B")
            for i, rgba in enumerate(colors):
                if rgba == (255, 255, 255, 255):
                    colors[i] = tuple(round(c*255) for c in coat[i].color)
            src.replace(attrs["COLOR_0"], "4B", colors)
    disc = next(m for m in src.doc["materials"] if m["name"] == "WhaleIris")
    tex = disc["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    view = src.doc["images"][src.doc["textures"][tex]["source"]]["bufferView"]
    paint = iris_node().image if enabled else mat["V39 original iris"]
    assert tuple(paint.size) == (256, 256) and paint.packed_file
    src.changes[view] = paint.packed_file.data
    src.extras["face39"] = report


def verify():
    from check_whale_face39 import measure

    obj = head_object()
    keys = obj.data.shape_keys.key_blocks
    assert len(keys) == 24 and "EA_blink" in keys
    assert tuple(iris_node().image.size) == (256, 256)
    assert all(obj.find_armature().data.bones.get("eye."+side) for side in ("L", "R"))
    return dict(expressions=len(keys)-1, eyeBones=2, mouth=measure())
