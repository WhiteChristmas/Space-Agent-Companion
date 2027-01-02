"""V53. Separate the greeting pleat from its trim and lining in the Blender master."""

import bpy
from mathutils import Vector
import numpy as np

from whale_drape import contact_query
from whale_gather50 import KEY
from whale_pinch41 import greeting_pose
from whale_pleat import OUTER

# Outer skirt followed by Lining, in Blender vertex order. These are edits to
# the existing V50 shape, in micrometres. Fitted on posed triangle pairs at
# 1/12-frame intervals, projecting new contacts along their original separating
# axes and mapping back through the weighted bone transforms. Opposing edges
# share one correction across the whole motion, including release.
SHIFT_UM = {
    37: (0.18, -0.51, 0.20),
    38: (0.15, -0.44, 0.17),
    2164: (28.40, -11.25, -11.08),
    2165: (-7.71, 5.05, 4.45),
    2212: (0.20, -0.09, -0.07),
    2214: (5.36, -2.32, -1.79),
    2225: (11.84, -9.70, -4.44),
    2226: (-7.68, 5.78, 2.94),
    2229: (3.19, -2.52, -1.17),
    2236: (0.03, 0.20, 0.04),
    2238: (-2.59, -6.01, -0.81),
    2239: (-0.13, -0.36, -0.06),
    2413: (-20.70, 12.23, 8.80),
    2415: (-3.26, 1.93, 1.38),
    2423: (-0.64, 0.11, 0.34),
    2425: (-3.86, 0.65, 2.09),
    2545: (1.88, -3.74, 0.57),
    2547: (0.03, -0.09, 0.01),
    2548: (1.82, -3.61, 0.54),
    2549: (-1.90, 6.01, -0.22),
    2550: (-1.55, 4.97, -0.22),
    2580: (-1.22, 3.07, 0.47),
    2583: (-1.94, 4.87, 0.74),
    2591: (3.10, 2.77, -0.58),
    2593: (2.01, 1.79, -0.39),
    2642: (-0.35, -3.73, 1.26),
    2645: (1.54, -2.59, 0.32),
    2646: (-0.24, -2.55, 0.86),
    2648: (4.60, -4.34, -0.08),
    3073: (-1.12, -1.47, 0.93),
    3077: (-0.44, -0.57, 0.36),
    4510: (-0.03, 0.07, -0.03),
    4512: (-0.31, 0.87, -0.34),
    6045: (-7.34, -13.56, 7.36),
    7412: (-2.63, -13.97, -5.16),
    7414: (2.10, 8.84, 2.06),
    7420: (-5.57, -22.58, -4.85),
    7423: (-0.57, -2.91, -1.03),
    7474: (1.61, 7.59, -0.31),
    7623: (0.03, 0.15, -0.01),
    8392: (-0.81, -3.45, 1.85),
    8398: (-0.02, -0.07, 0.04),
    8452: (2.63, 4.60, -2.34),
    8453: (4.31, 8.08, -4.45),
    8487: (0.48, 0.89, -0.48),
    8872: (2.23, -0.37, -1.20),
    8876: (6.74, -3.97, -2.85),
    8877: (2.26, -0.38, -1.24),
    8895: (0.06, 0.34, 0.12),
    8902: (3.06, 16.25, 6.01),
    8904: (-1.56, -6.70, -1.62),
    8910: (5.10, 20.73, 4.48),
    8959: (-0.36, -1.68, 0.07),
    8964: (-1.29, -6.06, 0.25),
    9880: (0.03, 0.12, -0.06),
    9884: (0.79, 3.39, -1.82),
    10259: (17.19, -10.19, -7.39),
    10273: (0.54, 1.47, 0.23),
    10275: (-4.81, 2.08, 1.59),
    10277: (-0.75, 0.33, 0.26),
    10453: (-1.38, 1.30, 0.03),
    10487: (-0.14, -0.83, -0.18),
    10488: (2.50, 6.83, 1.05),
    10577: (-4.86, 4.58, 0.08),
    10596: (0.76, 0.99, -0.62),
    10609: (-0.21, -1.29, -0.27),
    10611: (1.10, -0.71, -0.60),
    10694: (-1.29, 2.56, -0.38),
    10696: (-2.10, -1.88, 0.43),
    10717: (0.80, 1.05, -0.66),
    10729: (4.14, -3.02, -1.59),
    10732: (-9.02, 4.69, 4.15),
    10733: (6.28, -7.79, -6.16),
    10814: (-2.41, 4.78, -0.72),
    10815: (-0.66, 2.15, -0.12),
    10816: (-3.01, -2.68, 0.55),
    10850: (-11.50, 9.45, 4.23),
    10854: (-19.08, 10.01, 9.15),
    10935: (1.16, -3.69, 0.14),
    10936: (4.93, -14.42, -0.39),
    10937: (1.14, -2.88, -0.44),
    10940: (0.68, 7.32, -2.47),
}
# Vertex copies on the UV boundary, stitched side and inner return.
COPIES = {
    2226: (2227, 2228),
    2229: (2230, 2231),
    2236: (2237,),
    8392: (8564, 10197),
    8876: (10256,),
    8877: (10258,),
}


def apply():
    parts = [bpy.data.objects[name].data for name in ("Outer skirt", "Lining")]
    assert [len(m.vertices) for m in parts] == [OUTER, 2357]
    keys = [m.shape_keys.key_blocks[KEY] for m in parts]
    assert all(k.relative_key.name == "Basis" and k.value == 0 for k in keys)
    points = [point for k in keys for point in k.data]
    changes = {}
    for index, shift in SHIFT_UM.items():
        delta = Vector(shift) * 1e-6
        for i in (index, *COPIES.get(index, ())):
            assert i not in changes and points[i].co == points[index].co
            changes[i] = delta

    peak = 0.0
    for i, delta in changes.items():
        before = points[i].co.copy()
        points[i].co += delta
        peak = max(peak, (points[i].co - before).length)
    assert peak < 0.000035
    for mesh in parts:
        mesh.update()
    outer = sum(i < OUTER for i in changes)
    return dict(outer=outer, lining=len(changes) - outer, maxShiftMm=round(1000 * peak, 6))


def _samples(substeps):
    """Compare the same skinned pose with and without the greeting shape."""
    with greeting_pose() as (scene, _, skirt, end):
        key = skirt.data.shape_keys.key_blocks[KEY]
        rest = np.array([v.co[:] for v in skirt.data.vertices])
        faces = np.array([f.vertices[:] for f in skirt.data.polygons])
        assert len(rest) == OUTER + 2357
        inner = (faces >= OUTER).all(axis=1)
        _, contacts = contact_query(rest, faces)
        xyz = np.empty_like(rest, dtype=np.float32)

        def sample(mute):
            key.mute = mute
            bpy.context.view_layer.update()
            mesh = skirt.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
            mesh.vertices.foreach_get("co", xyz.ravel())
            return contacts(xyz)

        rows = []
        for tick in range(int(end * substeps)):
            frame, remainder = divmod(tick, substeps)
            scene.frame_set(frame, subframe=remainder / substeps)
            if not key.value:
                continue
            baseline = sample(True)
            extra = sample(False) - baseline
            cross = {pair for pair in extra if inner[pair[0]] != inner[pair[1]]}
            rows.append((tick, len(cross), extra - cross))
        return rows


def _report(samples, stride=1):
    active = [(count, same) for tick, count, same in samples if tick % stride == 0]
    return dict(
        samples=len(active),
        layerFrames=sum(bool(count) for count, _ in active),
        layerPairs=sum(count for count, _ in active),
        sameLayerPairs=sum(len(same) for _, same in active),
        sameLayerFaces=sorted({pair for _, same in active for pair in same}),
    )


def measure(substeps=4):
    return _report(_samples(substeps))


def verify():
    # One pass over the 24 fps clip also covers the 72 Hz and quarter-frame
    # time grids. These are fixed-time samples, not a continuous collision test.
    samples = _samples(12)
    full = _report(samples)
    assert full["samples"] == 266 and not full["layerPairs"], full
    assert full["sameLayerPairs"] <= 59, full
    quarter = _report(samples, 3)
    thirds = _report(samples, 4)
    assert quarter["samples"] == 89 and quarter["sameLayerPairs"] <= 23, quarter
    assert thirds["samples"] == 66 and thirds["sameLayerPairs"] <= 15, thirds
    return dict(**quarter, at72Hz=thirds, twelfths=full)
