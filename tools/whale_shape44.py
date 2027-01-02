"""V44. Match the shoulder slope and lower-leg taper on the fitting body and costume."""

import bpy
import numpy as np

from whale_drape import smooth

BASE = "V24.4 Fitting body"
LAYER = "V44 contour offset"
COSTUME = ("Bodice and sleeves", "Visible skin", "Legs and stockings")


def contour(points):
    """Apply one continuous metric field on both sides of UV seams."""
    x, y, z = points.T
    r = abs(x)
    offset = np.zeros_like(points)
    # Keep the neck rim, belt anchors, upper arms beyond the puff, and wrists fixed.
    upper = smooth((z - 1.121)/.08) * smooth((1.432-z)/.038) * smooth((.30-r)/.081)
    shoulder = smooth((r-.07)/.09) * smooth((z-1.23)/.112)
    collar = smooth((.13-r)/.078) * smooth((-y-.19)/.076) * smooth((z-1.261)/.093)
    rib = np.exp(-((z-1.243)/.083)**2) * smooth((.19-r)/.051)
    offset[:, 0] = -x * upper * (.024*shoulder + .048*rib)
    offset[:, 1] = .009 * upper * rib * smooth((-y-.32)/.075)
    offset[:, 2] = -upper * (.0058*shoulder + .009*collar + .003*smooth((r-.07)/.04)*rib)
    # Ease the flank into the pelvis below the fixed waist seam.
    hip = smooth((z-.688)/.13) * smooth((.88-z)/.045) * smooth((r-.070)/.066)
    offset[:, 0] -= .0025 * np.sign(x) * hip
    # Thicken the upper calf around each shin, tapering out above the ankle.
    calf = smooth((z-.154)/.132) * smooth((.455-z)/.117)
    offset[:, 0] += .086 * (x - .096*np.sign(x)) * calf
    offset[:, 1] += .067 * (y + .23) * calf
    return offset


def fit():
    for name in (BASE, *COSTUME):
        mesh = bpy.data.objects[name].data
        assert LAYER not in mesh.attributes
        original = np.array([v.co[:] for v in mesh.vertices])
        offsets = contour(original)
        length = np.linalg.norm(offsets, axis=1)
        offsets[length <= 2e-7] = 0
        assert 0 < length.max() < .02
        layer = mesh.attributes.new(name=LAYER, type="FLOAT_VECTOR", domain="POINT")
        layer.data.foreach_set("vector", offsets.astype(np.float32).ravel())
        updated = original + offsets
        if mesh.shape_keys:
            for key in mesh.shape_keys.key_blocks:
                # Move the basis and all correctives together. Do not mix the
                # standing contour into a knee-fold or collar expression.
                values = np.array([v.co[:] for v in key.data]) + offsets
                key.data.foreach_set("co", values.astype(np.float32).ravel())
        mesh.vertices.foreach_set("co", updated.astype(np.float32).ravel())
        mesh.update()
        if mesh.shape_keys:
            basis = mesh.shape_keys.key_blocks[0]
            assert all((p.co-v.co).length < 1e-7 for p, v in zip(basis.data, mesh.vertices, strict=True))


def bake(src):
    report = {}
    for name in (BASE, *COSTUME):
        mesh = bpy.data.objects[name].data
        offsets = np.array([p.vector[:] for p in mesh.attributes[LAYER].data])
        lengths = np.linalg.norm(offsets, axis=1)
        report[name] = dict(count=int((lengths>0).sum()), peakMm=round(float(lengths.max()*1000), 3))
    src.extras["contour44"] = report


def sections(body, *, lower_leg=False):
    p = np.array([v.co[:] for v in body.data.vertices])
    edges = np.array([e.vertices[:] for e in body.data.edges])
    a, b = p[edges[:, 0]], p[edges[:, 1]]

    def cut(z):
        hit = (a[:, 2] > z) != (b[:, 2] > z)
        u, v = a[hit], b[hit]
        return u + (v-u) * ((z-u[:, 2])/(v[:, 2]-u[:, 2]))[:, None]

    # Section the actual rest triangles by intersecting their edges with horizontal planes.
    dimensions = {}
    if lower_leg:
        for height in (135, 146, 168, 190, 220, 260):
            section = cut(height / 1000)
            for side, sign in (("L", 1), ("R", -1)):
                leg = section[sign * section[:, 0] > 0]
                dimensions[f"{side}{height}"] = (np.ptp(leg[:, :2], axis=0) * 1000).round(2).tolist()
        return dimensions
    for name, height in (("chest", 1.238), ("waist", 1.129), ("hip", .84), ("calf", .26)):
        section = cut(height)
        if name == "calf":
            section = section[section[:, 0] > 0]
        if name == "chest":
            section = section[abs(section[:, 0]) < .15]
        dimensions[name] = [round(float(np.ptp(section[:, i])*1000), 2) for i in (0, 1)]
    return dimensions


def verify():
    body, = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data.shape_keys
             and "KneeFold" in o.data.shape_keys.key_blocks]
    widths = sections(body)
    # Full costume at rest. Exclude raised arms when sectioning the ribcage.
    for name, bounds in {"chest": (248, 255), "waist": (140, 143),
                         "hip": (295, 299), "calf": (59, 62)}.items():
        assert bounds[0] < widths[name][0] < bounds[1], widths
    skin = {i for f in body.data.polygons
            if body.data.materials[f.material_index].name == "Material_skin_unified"
            for i in f.vertices}
    shoulder = max(body.data.vertices[i].co.z for i in skin
                   if .13 < abs(body.data.vertices[i].co.x) < .186)
    assert 1.374 < shoulder < 1.379, shoulder
    return dict(restWidthDepthMm=widths, shoulderHeightMm=round(shoulder*1000, 2))
