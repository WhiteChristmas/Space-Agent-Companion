"""V45 portrait. Painted in bind space and on the existing two iris discs."""

import bpy
from mathutils.bvhtree import BVHTree
import numpy as np

from whale_drape import offsets, smooth
from whale_face39 import PARTS, SMILE, current, head_object, vertex_ranges
from whale_greeting import iris_node
from whale_silhouette import add_key
from whale_tailor import rotate_normals

CONTOUR = "V45 Soft chin and lashes"
COLOURS = "V45 Portrait paint"
PREVIOUS = "V45 Previous paint"
LIP = "V45 Upper lip"
CHANNELS = ("EA_aa", "EA_happy_mouth")
LASH = (10, 4, 8)


def mix(base, colour, mask):
    return base+(np.asarray(colour)-base)*mask[..., None]


def canvas(name, rgb):
    size = len(rgb)
    pixels = np.ones((size, size, 4), dtype=np.float32)
    pixels[:, :, :3] = np.clip(rgb/255, 0, 1)
    image = bpy.data.images.new(name, size, size, alpha=False)
    image.pixels.foreach_set(pixels.ravel())
    image.update()
    image.pack()
    return image


def eyes():
    # The upper lid shades the pupil, with the reflected light concentrated
    # inside the lower rim. Keep both discs on one canvas and one light axis.
    u = (np.arange(256)+.5-128)/116
    x, y = np.meshgrid(u, -u)
    r, angle = np.hypot(x, y), np.arctan2(y, x)

    def oval(cx, cy, w, h):
        return np.hypot((x-cx)/w, (y-cy)/h)

    light = smooth((y+.5)/1.27)
    rgb = mix([38, 29, 69], [105, 149, 217], light)
    ring = np.exp(-((r-.60)/.21)**2)
    rgb = mix(rgb, [134, 111, 199], ring*(.30+.08*np.cos(11*angle)))
    pool = smooth((y+.08-.27*x*x)/.58)
    rgb = mix(rgb, [152, 212, 239], pool*.91)
    arc = np.exp(-((r-.70+.05*x)/.12)**2)*pool
    rgb = mix(rgb, [203, 243, 252], arc*(.61+.14*np.cos(12*angle)))
    rgb = mix(rgb, [46, 41, 86], smooth((r-.81)/.20)*(1-.36*light))
    pupil = oval(.01, -.13, .273, .46)
    rgb = mix(rgb, [46, 34, 75], (1-smooth((pupil-.85)/.24))*(1-.28*light))
    rgb = mix(rgb, [37, 26, 58], .44*smooth((-.29-y)/.39))
    rgb = mix(rgb, [226, 251, 255], .56*np.exp(-oval(.16, .51, .24, .19)**2))
    for spot in [(-.24, -.36, .109, .145), (-.32, -.10, .054, .065), (.40, .39, .055, .079)]:
        d = oval(*spot)
        rgb = mix(rgb, [255, 254, 255], np.maximum(1-smooth((d-.76)/.44), .26*np.exp(-.26*d*d)))
    return canvas("V45 Window light", rgb)


def skin():
    # Same millimetre mapping on both sides of the lip seam. The top 48
    # rows are the neutral swatch used by the lashes, brows and sclera.
    u = (np.arange(512)+.5)/512
    x, z = np.meshgrid(200*u-100, 1400+240*u)
    side = abs(x)

    def bloom(cx, cz, w, h):
        return np.exp(-((side-cx)/w)**2-((z-cz)/h)**2)

    shade = .47*smooth((side-49)/29)*smooth((z-1433)/37)
    shade += .31*smooth((z-1518)/27)*smooth((1600-z)/43)
    shade += .22*np.exp(-((x+3)/18)**2-((z-1523)/17)**2)
    rgb = mix([255, 229, 219], [218, 139, 147], np.clip(shade, 0, 1))
    rgb = mix(rgb, [235, 164, 154], .30*smooth((1427-z)/13)+.11*bloom(53, 1441, 17, 13))
    rgb = mix(rgb, [255, 160, 169], .45*bloom(45, 1473, 27, 15))
    rgb = mix(rgb, [250, 130, 149], .16*bloom(50, 1481, 22, 6))
    stroke = (side+.41*(z-1472)) % 4.2 - 2.1
    rgb = mix(rgb, [225, 96, 119], .11*bloom(46, 1472, 18, 4)*np.exp(-(stroke/.55)**2))
    # A small curved highlight reads better than a dark point on a pale nose.
    rgb = mix(rgb, [244, 165, 153], .26*bloom(0, 1476, 7, 5))
    tip = np.hypot((x+.8-.26*(z-1477))/.70, (z-1477)/1.16)
    rgb = mix(rgb, [145, 61, 76], .79*np.exp(-tip**2))
    light = np.hypot((x-1.64+.38*(z-1480))/2.18, (z-1480)/2.47)
    rgb = mix(rgb, [255, 255, 252], 1-smooth((light-.59)/.55))
    rgb = mix(rgb, [244, 139, 152], .055*bloom(1, 1449, 15, 3.4))
    rgb[-48:] = 255
    return canvas("V45 Apricot face", rgb)


def skin_node():
    node, = [node for node in bpy.data.materials["WhaleFace"].node_tree.nodes if node.type == "TEX_IMAGE"]
    return node


def contour(points, lashes):
    ids = dict(vertex_ranges())
    x, y, z = points.T
    side = np.abs(x)
    delta = np.zeros_like(points)
    # Round the transition either side of the chin, carrying the outline
    # with it. Never move the lip patch or the eyes with the cheek.
    surface = np.zeros(len(points), dtype=bool)
    surface[ids["cheek"]] = surface[ids["outline"]] = True
    tip = surface * smooth((1.436-z)/.019) * np.exp(-((side-.011)/.009)**2)
    cheek = surface * smooth((side-.032)/.015) * np.exp(-((z-1.451)/.016)**2)
    cheek *= smooth((1.474-z)/.015)
    delta[:, 0] = .00021*cheek*np.sign(x)
    delta[:, 1] = -.00068*cheek-.00025*tip
    delta[:, 2] = -.00036*tip
    # Sweep the free tips gently up. The inner lid and the eye apertures
    # keep their existing positions throughout blink and expression keys.
    wing = smooth((side[lashes]-.059)/.011)
    lift = smooth((z[lashes]-1.501)/.009)
    delta[lashes, 0] = np.sign(x[lashes])*.00195*wing*lift
    delta[lashes, 2] = .0013*wing*lift + .00049*smooth((z[lashes]-1.516)/.006)
    return delta


def upper_lip(obj):
    # The old full smile plus open vowel could send the inner edge above
    # the outer skin. Keep the opening order even at both weights = 1.
    keys = obj.data.shape_keys.key_blocks
    ranges = dict(vertex_ranges())
    lip = ranges["smile"]
    rest = np.array([v.co[:] for v in keys[0].data])
    basis = rest[lip, 2]
    # Use the final V39 corner width when fading the adjustment out.
    # Shape-key offsets themselves are relative to the original Basis.
    rest += np.array(offsets(keys[SMILE]))
    x, _, z = rest[lip].T
    patch = set(map(tuple, rest[lip]))
    border = np.array([p for p in rest[ranges["cheek"]] if tuple(p) in patch])
    assert len(border) == 48
    distance = np.min(np.linalg.norm(rest[lip, None]-border, axis=2), axis=1)
    open_key = np.array([keys["EA_aa"].data[i].co.z for i in lip])-basis
    mask = smooth(distance/.0035)*smooth((.017-abs(x))/.0045)
    mask *= (open_key > 0)*(z > 1.4492)*smooth((1.467-z)/.003)
    side = (x/.014)**2
    h = z-1.4498
    lifts = [(.013-.706*h)*(1-.51*side), .00053+.0023*side-.165*h]
    for name, lift in zip(CHANNELS, lifts, strict=True):
        for row in np.flatnonzero(mask):
            point = keys[name].data[lip[row]].co
            point.z += mask[row]*(basis[row]+lift[row]-point.z)
    obj[LIP] = True


def fit():
    obj = head_object()
    mesh = obj.data
    layer = mesh.color_attributes["Color"].data
    lashes = sorted({loop.vertex_index for loop in mesh.loops
                     if loop.vertex_index < PARTS[0][3] and
                     tuple(round(c*255) for c in layer[loop.index].color[:3]) == LASH})
    assert len(lashes) == 1353
    add_key(obj, CONTOUR, lambda points: contour(points, lashes))
    upper_lip(obj)
    for material, node, paint in (("WhaleIris", iris_node(), eyes), ("WhaleFace", skin_node(), skin)):
        mat = bpy.data.materials[material]
        mat[COLOURS] = True
        mat[PREVIOUS] = node.image
        node.image = paint()


def pigment(label, points, rgba):
    x, z, depth = np.array(points).T
    tone = rgba.astype(float)
    if label == "cheek":
        lashes = (rgba[:, :3] == LASH).all(axis=1)
        outer = smooth((np.abs(x)-.044)/.021)
        tone[lashes, :3] = mix([8, 4, 8], [17, 5, 6], outer[lashes])
        crease = (rgba[:, :3] == (192, 99, 85)).all(axis=1)
        tone[crease, :3] = [160, 73, 72]
    elif label == "smile":
        lip = np.exp(-((z-1.4503)/.00145)**2)*smooth((.019-abs(x))/.007)
        tone[:, :3] *= mix([1, 1, 1], [.98, .84, .87], lip)
    elif label == "inner":
        # The existing darker border surrounds the pink concave interior.
        shade = smooth((z-1.432)/.031)
        tone[:, :3] *= mix([.99, .93, .95], [.82, .43, .49], shade)
    elif label == "tongue":
        light = np.exp(-(x/.012)**2) * smooth((depth-.301)/.021)
        tone[:, :3] *= mix([.96, .71, .73], [1., 1., .97], light)
    return np.clip(np.rint(tone), 0, 255).astype(np.uint8)


def write_lip(src, keys, mesh, part, border):
    # Preserve the animated X/Z components and the original 23 channels.
    # The master already carries the adjusted Blender Z (glTF Y) heights.
    lip = dict(vertex_ranges())["smile"]
    report = {}
    for name in CHANNELS:
        slot = mesh["extras"]["targetNames"].index(name)
        index = part["targets"][slot]["POSITION"]
        rows = src.read(index, "3f")
        count = 0
        for i, vertex in enumerate(lip):
            dx, dy, dz = rows[i]
            lift = keys[name].data[vertex].co.z-keys[0].data[vertex].co.z
            if abs(lift-dy) > 1.e-7:
                assert i not in border
                rows[i] = (dx, lift, dz)
                count += 1
        src.replace(index, "3f", rows)
        report[name] = count
    return report


def bake(src):
    obj = head_object()
    keys = obj.data.shape_keys.key_blocks
    key = keys[CONTOUR]
    changes = np.array(offsets(key))
    ranges = dict(vertex_ranges())
    node = next(n for n in src.doc["nodes"] if n["name"] == "Head")
    mesh = src.doc["meshes"][node["mesh"]]
    parts = mesh["primitives"]
    mats = {m["name"]: m for m in src.doc["materials"]}
    report = {"weight": 0 if key.mute else key.value}
    for name, tex in (("WhaleIris", iris_node()), ("WhaleFace", skin_node())):
        mat = bpy.data.materials[name]
        image = tex.image if mat[COLOURS] else mat[PREVIOUS]
        index = mats[name]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
        info = src.doc["images"][src.doc["textures"][index]["source"]]
        assert image.packed_file and info["mimeType"] == "image/png"
        src.changes[info["bufferView"]] = image.packed_file.data
        report[name] = bool(mat[COLOURS])
    lip_attr = parts[4]["attributes"]["POSITION"]
    lip_points = current(src, lip_attr)
    seam = set(lip_points)
    for part, (label, _, material, count) in zip(parts, PARTS, strict=True):
        assert src.doc["materials"][part["material"]]["name"] == material
        if label in ("fins", "teeth"):
            continue
        attrs = part["attributes"]
        points = lip_points if label == "smile" else current(src, attrs["POSITION"])
        assert len(points) == count
        delta = changes[ranges[label]]
        updated = (np.array(points)+delta[:, [0, 2, 1]]*[1, 1, -1]).tolist()
        if label == "cheek":
            fixed = [i for i, point in enumerate(points) if point in seam]
            assert len(fixed) == 48 and all(list(points[i]) == updated[i] for i in fixed)
            cheek_points = {points[i] for i in fixed}
        if label == "smile" and obj[LIP]:
            border = {i for i, point in enumerate(points) if point in cheek_points}
            report.update(write_lip(src, keys, mesh, part, border))
        src.replace(attrs["POSITION"], "3f", updated)
        if label in ("cheek", "outline") and "NORMAL" in attrs:
            normals = current(src, attrs["NORMAL"])
            rotate_normals(points, updated, src.read(part["indices"], "H"), normals)
            src.replace(attrs["NORMAL"], "3f", normals)
        if report["WhaleFace"] and "COLOR_0" in attrs:
            index = attrs["COLOR_0"]
            view = src.doc["accessors"][index]["bufferView"]
            data = src.changes.pop(view, None)
            colors = np.frombuffer(data, dtype=np.uint8).reshape(-1, 4) if data else np.array(src.read(index, "4B"))
            src.replace(index, "4B", pigment(label, points, colors))
    report["maxMm"] = round(1000*float(np.linalg.norm(changes, axis=1).max()), 3)
    src.extras["portrait45"] = report


def lip_folds(obj):
    """Count self-contact separately from the V39 tooth and tongue checks."""
    lip = dict(vertex_ranges())["smile"]
    keys = obj.data.shape_keys.key_blocks
    rest = np.array([keys[0].data[i].co[:] for i in lip])
    vowel, smile = [np.array([keys[k].data[i].co[:] for i in lip])-rest for k in CHANNELS]
    faces = [[i-lip.start for i in tri.vertices] for tri in obj.data.polygons if tri.vertices[0] in lip]
    # UV splits duplicate vertices. Exclude triangles sharing any physical
    # point (rounded to a micrometre) before counting unrelated contacts.
    shared = [set(map(tuple, triangle)) for triangle in np.round(rest[faces], 6)]

    def pairs(a, b):
        pts = rest+a*vowel+b*smile
        tree = BVHTree.FromPolygons(pts.tolist(), faces, all_triangles=True)
        return sum(1 for i, j in tree.overlap(tree) if i < j and shared[i].isdisjoint(shared[j]))

    return dict(rest=pairs(0, 0), greeting=pairs(.85, .74), full=pairs(1, 1),
                gridPeak=max(pairs(i/10, j/10) for i in range(11) for j in range(11)))


def verify():
    obj = head_object()
    assert len(obj.data.shape_keys.key_blocks) == 24
    assert tuple(iris_node().image.size) == (256, 256)
    assert all(obj.find_armature().data.bones.get("eye."+side) for side in ("L", "R"))
    textures = [n.image for n in bpy.data.materials["WhaleFace"].node_tree.nodes if n.type == "TEX_IMAGE"]
    assert textures and all(tuple(tex.size) == (512, 512) for tex in textures)
    return dict(iris=256, face=512, eyeBones=2, lipPairs=lip_folds(obj))
