"""Editable V31 cheek, collar, long hair and apron corrections for the V30.6 master."""

import bpy
from mathutils import Vector
import numpy as np

import whale_face_study as study
from whale_drape import APRON, offsets, smooth
from whale_greeting import paint_iris
from whale_tailor import rotate_normals

JAW = "V31 Cheek and chin"
COLLAR = "V31 Collar and bow"
HAIR = "V31 Shoulder clearance and curls"
CURL = "V31.1 Side curls and nape"
SWEEP = "V31.2 Turn clearance"
LOCKS = "V37 Part around the sleeves"
GARMENTS = {"Bodice and sleeves": COLLAR, "Cuff trim": COLLAR, "Outer skirt": APRON}


def jaw(points):
    # The central lip patch begins above 1436 mm. Leave all 48 seam points
    # fixed and move the matching ink shell with the outline of the face.
    x, y, z = points.T
    cheek = smooth((abs(x) - .032) / .018) * (1 - smooth((z - 1.446) / .033))
    chin = np.exp(-((x + .0002) / .026)**2) * smooth((1.436 - z) / .018)
    tip = chin * np.exp(-(x / .012)**2)
    return np.stack((.042*x*cheek, -.0016*cheek - .001*chin, -.00285*chin + .0013*tip), 1)


def collar(points):
    # Ease the neckline into the shoulders. Keep the back seam, sleeve
    # trim and the base of the placket in place.
    x, y, z = points.T
    front = smooth((-y - .21) / .057) * smooth((z - 1.310) / .038)
    front *= 1 - smooth((abs(x) - .030) / .052)
    neck = front * smooth((z - 1.338) / .030)
    bow = smooth((z - 1.268) / .044) * (1 - smooth((abs(x) - .059) / .034))
    bow *= smooth((-y - .278) / .032)
    return np.stack((-.095*x*bow, -.0022*front, -.0052*neck - .0014*front), 1)


def locks(points):
    # Clear the long hair behind the sleeves. The small curls in
    # front of the collar need a different direction and a shorter travel.
    x, y, z = points.T
    side = abs(x)
    shoulder = smooth((z - 1.03) / .123) * (1 - smooth((z - 1.306) / .13))
    shoulder *= smooth((side - .009) / .055) * (1 - smooth((side - .189) / .159))
    shoulder *= smooth((y + .347) / .075) * (1 - smooth((y + .143) / .153))
    curl = (1 - smooth((z - 1.344) / .117)) * smooth((-y - .253) / .049)
    curl *= smooth((side - .026) / .027) * (1 - smooth((side - .117) / .030))
    tip = (1 - smooth((z - 1.384) / .105)) * smooth((-y - .327) / .039)
    back = smooth((side - .165) / .176) * smooth((1.48 - z) / .197)
    # Turn the short locks below the ears up and forward instead of
    # dragging them through the raised sleeves with the long strands.
    temple = smooth((side - .112) / .068) * smooth((-y - .220) / .072)
    temple *= smooth((z - 1.215) / .11) * (1 - smooth((z - 1.35) / .15))
    return np.stack((np.sign(x)*(.006*curl - .012*temple) - .016*back*np.sin(18*y + 1.1),
                     .073*shoulder + .002*curl - .016*temple,
                     .010*curl + .0032*tip + .05*temple - back*(.038 + .022*np.sin(14*y + 5.2*x))), 1)


def apron_mask(count):
    # The front panel and its ruffle are detached from the lined blue skirt.
    # These runs are specific to the dressed V23 topology. Check them below.
    assert count == 8589
    mask = np.zeros(count, dtype=bool)
    mask[:280] = mask[3944:6214] = True
    return mask


def apron(points):
    x, _, z = points.T
    mask = apron_mask(len(points))
    # Anchor the top 17 cm, including the two ties where the trim already
    # touches the blue skirt. Compress only the free length along its slope.
    lift = mask * .063 * np.clip((.941 - z) / (.941 - .57555), 0, 1)
    return np.stack((-.42*x*lift, .29*lift, lift), 1)


def add_key(obj, name, adjust):
    if obj.data.shape_keys is None:
        obj.shape_key_add(name="Basis", from_mix=False)
    keys = obj.data.shape_keys.key_blocks
    assert name not in keys
    key = obj.shape_key_add(name=name, from_mix=False)
    delta = adjust(np.array([v.co[:] for v in keys[0].data]))
    for v, offset in zip(key.data, delta, strict=True):
        v.co += Vector(offset)
    key.value = 1


def fit():
    head, = [o for o in bpy.data.objects if o.type == "MESH" and
             any(m and m.name == "WhaleJawLine" for m in o.data.materials)]
    # Include both UV splits and the outline. Exclude the mouth and teeth.
    select = {i for f in head.data.polygons if head.data.materials[f.material_index].name
              in ("WhaleFace", "WhaleJawLine") for i in f.vertices}

    def face(points):
        delta = np.zeros_like(points)
        ids = sorted(select)
        delta[ids] = jaw(points[ids])
        return delta

    add_key(head, JAW, face)
    add_key(bpy.data.objects["Hair"], HAIR, locks)
    for label, name in GARMENTS.items():
        add_key(bpy.data.objects[label], name, apron if name == APRON else collar)
    paint_iris(violet=True)


def wardrobe_offset(obj):
    name = GARMENTS.get(obj.name)
    if obj.name == "Legs and stockings":
        name = "V54 Lower leg contour"
    keys = obj.data.shape_keys
    if not name or not keys or name not in keys.key_blocks:
        return None
    if name == COLLAR:
        assert list(keys.key_blocks.keys()) == ["Basis", COLLAR]
    return offsets(keys.key_blocks[name])


def bake(src):
    report = study.bake(src, study.JAW, key_name=JAW)
    assert report["WhaleFace"]["fixedLipSeam"] == 48
    mesh = bpy.data.objects["Hair"].data
    changes = offsets(mesh.shape_keys.key_blocks[HAIR])
    for name in (CURL, SWEEP, LOCKS):
        if name in mesh.shape_keys.key_blocks:
            extra = offsets(mesh.shape_keys.key_blocks[name])
            changes = [a + b for a, b in zip(changes, extra, strict=True)]
    node = next(n for n in src.doc["nodes"] if n["name"] == "Hair")
    offset = 0
    for part in src.doc["meshes"][node["mesh"]]["primitives"]:
        attrs = part["attributes"]
        original = src.read(attrs["POSITION"], "3f")
        updated = []
        for i, (x, y, z) in enumerate(original):
            assert (mesh.vertices[offset + i].co - Vector((x, -z, y))).length < 1e-6
            dx, dy, dz = changes[offset + i]
            updated.append((x + dx, y + dz, z - dy))
        src.replace(attrs["POSITION"], "3f", updated)
        if "NORMAL" in attrs:
            normals = src.read(attrs["NORMAL"], "3f")
            rotate_normals(original, updated, src.read(part["indices"], "H"), normals)
            src.replace(attrs["NORMAL"], "3f", normals)
        offset += len(original)
    assert offset == len(changes)
    src.extras["silhouette"] = report


def verify():
    from whale_drape import imported_skirt

    skirt = imported_skirt()
    keys = skirt.data.shape_keys.key_blocks
    assert "ApronEase" in keys
    head, = [s for s in bpy.data.shape_keys if "EA_blink" in s.key_blocks]
    assert len(head.key_blocks) == 24
    scene = bpy.context.scene
    assert skirt.find_armature().animation_data.action.name == "sitSeiza"
    for frame, weight in ((0, 0), (48, 1), (120, 1), (192, 1), (240, 0)):
        scene.frame_set(frame)
        assert abs(keys["ApronEase"].value - weight) < 1e-5
    scene.frame_set(120)
    return dict(apronKeys=len(keys) - 1)
