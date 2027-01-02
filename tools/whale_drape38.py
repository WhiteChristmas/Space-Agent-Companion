"""V38. Roll the rear scallops out and down with the matching lining."""

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from whale_drape import APRON, END, KEY, NODE, SETTLED, imported_skirt, sculpt, smooth
from whale_rear_hem import rear_coverage
from whale_seat_contacts import clear_folds


def settle(seated):
    # Both layers and the lace share one displacement in seated space. Keep the
    # knee supports, apron and palms forward of the field. The radial easing
    # leaves room around the heels and dies away before the tail attachment.
    x, y, z = seated.T
    back = y + .277
    # Stop before the side lining crosses under the binding at frames 56 and 184.
    rear = smooth((y - .038) / .084) * smooth((np.hypot(x, back) - .341) / .112)
    hem = rear * (1 - smooth((z - .052) / .125))
    # Preserve the side returns where lace and lining already touch.
    hem *= 1 - smooth((np.abs(x) - .290) / .052)
    # Concentrate the drop on the low lace. The folds at 50-70 mm already
    # travel far on the seventh frame of a 72 Hz seated interruption.
    lace = .12 + .88 * np.exp(-((z - .009) / .021) ** 2)
    result = seated.copy()
    result[:, 2] -= .82 * hem * lace * .031 * np.tanh((z - .0016) / .031)
    result[:, 0] += .012 * x * hem
    result[:, 1] -= .010 * back * hem
    return result


def fit():
    # The V31 standing apron is already fully released before SeatedDrape starts.
    apron = bpy.data.objects["Outer skirt"].data.shape_keys.key_blocks[APRON]
    previous = apron.value
    try:
        apron.value = 0
        sculpt(settle, constrain=True, finish=clear_folds)
    finally:
        apron.value = previous


def bake(src):
    # whale_drape.bake exports the edited keys with normals and the original timing.
    node = next(n for n in src.doc["nodes"] if n["name"] == NODE)
    mesh = src.doc["meshes"][node["mesh"]]
    assert mesh["extras"]["targetNames"] == [KEY, "ApronEase"]
    assert len(mesh["primitives"]) == 2
    for part in mesh["primitives"]:
        assert len(part["targets"]) == 2 and {"POSITION", "NORMAL"} <= part["targets"][0].keys()


def verify():
    scene = bpy.context.scene
    skirt = imported_skirt()
    assert skirt.find_armature().animation_data.action.name == "sitSeiza"
    faces = [f.vertices[:] for f in skirt.data.polygons]
    samples = {}
    for frame in (SETTLED, 92, END // 2, 148, END - SETTLED):
        scene.frame_set(frame)
        cloth = skirt.evaluated_get(bpy.context.evaluated_depsgraph_get())
        assert cloth.matrix_world.is_identity
        points = np.array([v.co[:] for v in cloth.data.vertices])
        surface = BVHTree.FromPolygons(points.tolist(), faces, all_triangles=True)
        rear = rear_coverage(surface)
        # Slide the five-degree sector one degree at a time. A narrow ridge
        # should still register after crossing a fixed angular bin boundary.
        x, y, z = points.T
        angle = np.degrees(np.arctan2(x, y + .277))
        gaps = [z[(angle >= a) & (angle < a + 5)].min() for a in range(-45, 41)]
        high = float(1000 * max(gaps))
        assert rear["rays"] == 10268 and rear["misses"] <= 300 and rear["above25mm"] <= 170, (frame, rear)
        assert z.min() >= 0 and high < 12, (frame, high)
        samples[frame] = dict(**rear, maxRearGapMm=high)
    scene.frame_set(END // 2)
    return samples
