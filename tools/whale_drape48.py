"""V48. Unroll the side folds of the seated skirt while retaining the lining."""

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from whale_drape import APRON, END, contact_query, imported_skirt, sculpt, settle_layers, smooth
from whale_drape38 import bake as bake_drape
from whale_rear_hem import rear_coverage
from whale_seat_contacts import separate, sweep


def unroll(points):
    # Work in seated space. Use one continuous field for the blue skirt,
    # its lining, and the lace. Keep the palm and knee supports unchanged.
    x, y, z = points.T
    side = np.abs(x)
    result = points.copy()
    # Carry the return over the side opening, tapering at the hem and waist.
    wing = smooth((side - .221) / .059) * smooth((.346 - side) / .036) * smooth((y - .094) / .055)
    roll = (1 - smooth((z - .056) / .044)) * wing * smooth((z - .008) / .028)
    result[:, 0] += np.sign(x) * .019 * roll
    result[:, 2] += .009 * roll
    result[:, 1] -= .00285 * roll

    # Let the free edge descend without flattening the scallops against
    # the floor. Ease the raised band inwards to limit travel on release.
    lace = smooth((y - .076) / .052) * smooth((np.hypot(x, y + .277) - .376) / .103)
    lace *= (1 - smooth((side - .295) / .04)) * smooth((side - .097) / .022)
    height = z - .0016
    result[:, 2] -= .74 * lace * height / (1 + (height / .013) ** 2) * (1 - smooth((z - .041) / .053))
    result[:, 1] -= .003 * lace * (1 - smooth((z - .011) / .038))

    # Bridge the gap above the rolled edge. Ease the three inner folds up
    # where they meet the outer panel at the centre, diagonal and side.
    upper = smooth((side - .224) / .045) * smooth((.345 - side) / .045)
    upper *= smooth((y - .037) / .094) * smooth((z - .066) / .042) * (1 - smooth((z - .132) / .067))
    result[:, 0] += np.sign(x) * .011 * upper
    result[:, 2] += .011 * np.exp(-((side - .055) / .032)**2 - ((z - .023) / .025)**2 - ((y - .185) / .048)**2)
    diagonal = np.exp(-((side + y - .268) / .040)**2 - ((z - .059) / .036)**2)
    result[:, 2] += .010 * diagonal * smooth((side - .10) / .042) * (1 - smooth((side - .246) / .024))
    result[:, 2] += .008 * np.exp(-((side - .294) / .031)**2 - ((z - .030) / .013)**2 - ((y - .046) / .032)**2)
    return result


def preserve(pieces, faces, previous):
    # The original contact check only compares the shape against a muted
    # SeatedDrape. Also forbid contacts already removed by the last sculpt.
    rest = np.concatenate([layer[1] for layer in pieces])
    root = np.concatenate([layer[2] for layer in pieces])
    target = settle_layers(rest, previous, faces, target=unroll(previous))
    groups, contacts = contact_query(rest, faces)
    scene = bpy.context.scene
    frame = scene.frame_current
    poses = []
    try:
        for base, matrices, allowed in sweep(pieces, contacts):
            old = base + np.einsum("nij,nj->ni", matrices, previous - root)
            poses.append((base, matrices, allowed & contacts(old)))
    finally:
        scene.frame_set(frame)
    points = target.copy()
    for _ in range(12):
        pairs = []
        for base, matrices, allowed in poses:
            trial = base + np.einsum("nij,nj->ni", matrices, points - root)
            for i, j in sorted(contacts(trial) - allowed):
                ids = faces[[i, j]]
                pairs.append((ids, base[ids], matrices[ids]))
        if not pairs:
            assert np.linalg.norm(points - target, axis=1).max() < .001
            return points
        separate(points, root, groups, pairs)
    raise ValueError("Side fold contacts remain during the seated transition")


def fit():
    # ApronEase is already fully released while SeatedDrape is active.
    apron = bpy.data.objects["Outer skirt"].data.shape_keys.key_blocks[APRON]
    previous = apron.value
    try:
        apron.value = 0
        sculpt(lambda points: points, finish=preserve)
    finally:
        apron.value = previous


def bake(src):
    # Both edited shape keys are read by whale_drape.bake during export.
    bake_drape(src)


def verify():
    # Rotate around the seated centre, so all seven views use the same
    # sampling grid and depth cutoff as the original rear hem check.
    scene = bpy.context.scene
    skirt = imported_skirt()
    assert skirt.find_armature().animation_data.action.name == "sitSeiza"
    faces = [f.vertices[:] for f in skirt.data.polygons]
    views = {}
    scene.frame_set(END // 2)
    cloth = skirt.evaluated_get(bpy.context.evaluated_depsgraph_get())
    assert cloth.matrix_world.is_identity
    points = np.array([v.co[:] for v in cloth.data.vertices])
    x, y, z = points.T
    angle = np.degrees(np.arctan2(x, y + .277))
    gaps = [z[(angle >= a) & (angle < a + 5)].min() for a in range(-45, 41)]
    assert z.min() >= 0 and max(gaps) < .0075
    for degrees in (-45, -30, -20, 0, 20, 30, 45):
        u, v = np.sin(np.radians(degrees)), np.cos(np.radians(degrees))
        rotated = np.column_stack((v*x - u*(y + .277), u*x + v*(y + .277) - .277, z))
        tree = BVHTree.FromPolygons(rotated.tolist(), faces, all_triangles=True)
        view = rear_coverage(tree)
        misses, high = {0: (60, 15), 20: (360, 210), 30: (430, 210), 45: (540, 145)}[abs(degrees)]
        assert view["rays"] == 10268
        assert view["misses"] <= misses and view["above25mm"] <= high, (degrees, view)
        views[degrees] = view
    return dict(byAngle=views, maxRearGapMm=round(float(max(gaps) * 1000), 3))
