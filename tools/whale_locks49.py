"""V49. Turn the side locks in towards the collar, open the ear fins."""

import bpy
import numpy as np

from whale_drape import offsets, smooth
from whale_face39 import current, head_object, vertex_ranges
from whale_silhouette import CURL, HAIR, LOCKS, SWEEP, add_key
from whale_tailor import rotate_normals


RINGLETS = "V49 Cheek wisps and collar curls"
EARS = "V49 Ear fins"
FIN_RANGE = dict(vertex_ranges())["fins"]
# Two separate ear islands precede the bow and headdress in Material_head.001.
EAR_COUNT = 2185


def curls(hair, rest, count):
    # The V37 outer ends have already folded back across the inner curls.
    # Select the two paths in the original bind mesh, before that overlap.
    x, y, z = hair.T
    side = abs(x)
    bx, by, bz = rest[:count].T
    width = abs(bx)
    branch = smooth((width-.110)/.024)*smooth((-by-.245)/.035)
    branch *= smooth((1.459-bz)/.026)*smooth((bz-1.29)/.034)
    inner = smooth((1.459-bz)/.087)*smooth((-by-.265)/.075)*smooth((.143-width)/.035)
    # A local frame for the outer ribbon. Carry its free edge down and
    # forward so the curled tip passes in front of the moving puff sleeve.
    local = np.column_stack((width-.116, by+.286, bz-1.435))
    tip = local @ np.array([[.34, -.55, -.17], [.02, .75, .035], [.48, 0, .66]])
    tip += (.104, -.320, 1.448)
    tip[:, 0] *= np.sign(bx)
    lift = np.column_stack((np.sign(bx)*(.004+.06*(side[:count]-.064)),
                            np.full(count, .019), np.full(count, .016)))
    delta = np.zeros_like(hair)
    delta[:count] = (inner*(1-branch))[:, None]*lift + branch[:, None]*(tip-hair[:count])

    # Move the matching fringe ink with the wisps, but never route that
    # outline down to the collar. Leave the centre of the bangs in place.
    temple = smooth((side-.044)/.026)*smooth((-y-.302)/.030)
    temple *= smooth((z-1.431)/.036)*smooth((1.593-z)/.084)
    cheek = smooth((.083-side)/.025)*smooth((side-.024)/.024)*smooth((-y-.304)/.033)
    cheek *= smooth((1.485-z)/.019)*smooth((z-1.430)/.019)
    delta[:, 0] += np.sign(x)*(.002*temple+.004*cheek)
    delta[:, 1] -= .001*temple
    delta[:, 2] += .003*temple+.001*cheek
    return delta


def ears(points):
    delta = np.zeros_like(points)
    ear = slice(FIN_RANGE.start, FIN_RANGE.start+EAR_COUNT)
    x, _, z = points[ear].T
    reach = smooth((abs(x)-.106)/.098)
    edge = smooth((1.502-z)/.041)*smooth((abs(x)-.080)/.048)
    # The bow side is longer in the greeting. Keep the scallops on the
    # underside and let the far tip clear the mass of the back hair.
    delta[ear, 0] = np.where(x > 0, .013, .005)*reach
    delta[ear, 1] = -.009*reach
    delta[ear, 2] = np.where(x > 0, .004, .013)*reach - .008*edge
    return delta


def fit():
    hair = bpy.data.objects["Hair"]
    ids = {i for f in hair.data.polygons if hair.data.materials[f.material_index].name == "Material_hair"
           for i in f.vertices}
    assert ids == set(range(len(ids)))

    def adjust(rest):
        posed = rest.copy()
        for name in (HAIR, CURL, SWEEP, LOCKS):
            posed += np.array(offsets(hair.data.shape_keys.key_blocks[name]))
        return curls(posed, rest, len(ids))

    add_key(hair, RINGLETS, adjust)
    add_key(head_object(), EARS, ears)


def area_bounds(original, updated, indices):
    # Reject a folded ribbon reduced to a fine line. Ignore authoring
    # degeneracies already below half a thousandth of a square millimetre.
    faces = np.asarray(indices).reshape(-1, 3)

    def areas(points):
        a, b, c = np.asarray(points)[faces.T]
        return np.linalg.norm(np.cross(b-a, c-a), axis=1)

    before = areas(original)
    valid = before > 1e-9
    ratios = areas(updated)[valid]/before[valid]
    assert np.min(ratios) > .15 and np.max(ratios) < 2.4, (ratios.min(), ratios.max())
    return [round(float(bound), 3) for bound in (ratios.min(), ratios.max())]


def bake(src):
    # Compose with the already staged V31–V37 hair mesh. Only the ear
    # primitive of Head is touched, never the skin or the expression data.
    report = {}
    for obj, node, key in ((bpy.data.objects["Hair"], "Hair", RINGLETS),
                            (head_object(), "Head", EARS)):
        delta = np.array(offsets(obj.data.shape_keys.key_blocks[key]))
        index = next(n["mesh"] for n in src.doc["nodes"] if n["name"] == node)
        mesh = src.doc["meshes"][index]
        start = 0
        for part in mesh["primitives"]:
            attrs = part["attributes"]
            stop = start+src.doc["accessors"][attrs["POSITION"]]["count"]
            move = delta[start:stop]
            name = src.doc["materials"][part["material"]]["name"]
            if node == "Head" and name != "Material_head.001":
                assert not move.any()
                start = stop
                continue
            if node == "Head":
                assert range(start, stop) == FIN_RANGE and len(part["targets"]) == 23
            else:
                assert name in ("Material_hair", "WhaleFringeLine")
            original = current(src, attrs["POSITION"])
            updated = (np.array(original)+move[:, [0, 2, 1]]*[1, 1, -1]).tolist()
            src.replace(attrs["POSITION"], "3f", updated)
            distance = np.linalg.norm(move, axis=1)
            report[name] = dict(vertices=int((distance > 1e-6).sum()),
                                maxMm=round(float(distance.max())*1000, 3))
            if "NORMAL" in attrs:
                normals = current(src, attrs["NORMAL"])
                indices = src.read(part["indices"], "H")
                report[name]["areaRatio"] = area_bounds(original, updated, indices)
                rotate_normals(original, updated, indices, normals)
                src.replace(attrs["NORMAL"], "3f", normals)
            start = stop
        assert start == len(delta)
    src.extras["locks49"] = report


def verify(*, head_scale=1.0):
    hair = bpy.data.objects["Hair"].data
    head = head_object().data
    assert hair.shape_keys is None and len(head.shape_keys.key_blocks) == 24
    assert len(bpy.data.actions) == 48
    points = np.array([v.co[:] for v in hair.vertices])
    x, y, z = points.T
    lower = (y < -.330) & (z < 1.440) & (z > 1.310)
    # Bind-space envelope below the cheeks. Both sides must curl back
    # towards the collar, with the blue ends still hanging below the loop.
    fins = np.array([head.vertices[i].co[:] for i in FIN_RANGE])[:EAR_COUNT]
    metrics = {}
    for label, sign in (("L", 1), ("R", -1)):
        lock = 1000*points[lower & (sign*x > 0)]
        wing = 1000*fins[np.argmax(sign*fins[:, 0])]
        reach = float((sign*lock[:, 0]).max())
        height = float(lock[:, 2].min())
        assert 95 < reach < 117 and 1334 < height < 1345, (label, reach, height)
        assert abs(wing[0] - head_scale * (215 if sign > 0 else -198)) < 2, (label, wing)
        metrics[label] = dict(curlReachMm=round(reach, 2), tipHeightMm=round(height, 2),
                              earTipMm=wing.round(2).tolist())
    return metrics
