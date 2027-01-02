"""V30.6. Shape the cloth over the knees and ease the scallops down around the heels."""

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from whale_balance import translation, write_translations
from whale_drape import END, SETTLED, imported_skirt, sculpt, settle_weight, smooth
from whale_pleat import apron_gap
from whale_rear_hem import rear_coverage
from whale_seat_contacts import clear_folds

# Begin and finish on the original keys. Bias the curve towards earlier
# settling so the broader skirt still releases gently at the 2.5 s interrupt.
LEAD = .51


def support(points):
    x, y, z = points.T
    side = np.abs(x)
    back = y + .277
    radius = np.hypot(x, back)
    theta = np.arctan2(x, back)
    result = points.copy()

    # The scallops roll out at the sides, with a clear volume over the heels.
    # Both layers and their trim follow the same continuous displacement field.
    wing = smooth((side - .185) / .115)
    rear = smooth((y + .43) / .28) * np.maximum(smooth((radius - .374) / .152), wing)
    scallop = .53 + .13 * wing + .055 * np.sin(13 * theta + .45)
    drape = .48 * rear * (1 - smooth((z - .065) / .24))
    ridge = smooth((side - .19) / .086) * smooth((y + .236) / .215)
    ridge *= 1 - smooth((z - .095) / .198)
    result[:, 2] -= .78 * .116 * ridge * np.maximum(0, z - .0015)
    result[:, 0] += .78 * .028 * x * ridge
    result[:, 2] -= drape * scallop * np.maximum(0, z - .003)
    spread = .052 * drape * (1 - .47 * wing)
    result[:, 0] += x * spread
    result[:, 1] += back * spread

    # Two separate knee supports. Keep the low cuff and thumb contact areas
    # clear, then let the apron turn down over the outside of each knee.
    forward = -y
    lap = smooth((forward - .536) / .075) * (1 - smooth((forward - .618) / .082))
    knees = np.exp(-((side - .091) / .045) ** 2)
    result[:, 2] += .78 * lap * smooth((z - .205) / .075) * (.0017 + .0113 * knees)
    palm = smooth((forward - .559) / .042) * (1 - smooth((forward - .598) / .04))
    result[:, 2] += .0012 * palm * np.exp(-((side - .075) / .04) ** 2) * smooth((z - .2) / .065)
    edge = smooth((side - .129) / .119) * (1 - smooth((side - .212) / .066))
    edge *= smooth((forward - .46) / .149) * (1 - smooth((forward - .65) / .13))
    result[:, 2] -= 1.05 * .024 * edge * smooth((z - .064) / .211)

    # Carry the two large folds into the blue panel. The centre returns
    # towards the body, with a soft transition to the embroidered hem.
    front = smooth((forward - .692) / .087) * (1 - smooth((side - .207) / .070))
    valley = np.exp(-((x - .012) / .064) ** 2)
    peak = np.exp(-((side - .105 - .59 * (forward - .72)) / .066) ** 2)
    result[:, 2] += 1.05 * front * (.011 * peak - .003 * valley) * smooth((z - .02) / .115)
    result[:, 1] += 1.05 * front * (.017 * valley - .013 * peak) * smooth((z + .036) / .14)
    # Bridge the two short unsupported spans under the apron centre.
    center = smooth((forward - .635) / .035) * (1 - smooth((forward - .702) / .035))
    lip = smooth((forward - .686) / .018) * (1 - smooth((forward - .72) / .035))
    result[:, 2] += .00255 * center * (1 - smooth((side - .013) / .056)) * smooth((z - .16) / .09)
    result[:, 2] += .0018 * lip * (1 - smooth((side - .05) / .03)) * smooth((z - .205) / .057)
    return result


def lowest(graph, obj):
    posed = obj.evaluated_get(graph)
    assert posed.matrix_world.is_identity
    xyz = np.empty(len(posed.data.vertices) * 3, dtype=np.float32)
    posed.data.vertices.foreach_get("co", xyz)
    return float(xyz[2::3].min())


def ground_transition():
    """Keep the lowest shoe or cloth edge close to the floor through the weight transfer."""
    scene = bpy.context.scene
    parts = [bpy.data.objects[name] for name in ("Shoes", "Outer skirt", "Lining")]
    keys = [obj.data.shape_keys.key_blocks["SeatedDrape"] for obj in parts[1:]]
    rig = parts[0].find_armature()
    hips = rig.pose.bones["hips"]
    anim = rig.animation_data
    previous = anim.action, anim.action_slot, anim.use_nla, scene.frame_current_final
    anim.use_nla = False
    anim.action = bpy.data.actions["sitSeiza"]
    anim.action_slot = anim.action.slots[previous[1].identifier]
    curves = translation(rig, anim.action)
    heights = []
    try:
        for frame in range(SETTLED + 1):
            scene.frame_set(frame)
            for key in keys:
                key.value = settle_weight(frame, LEAD)
            graph = bpy.context.evaluated_depsgraph_get()
            heights.append(min(lowest(graph, obj) for obj in parts))
        # Smooth the hand-off where the two support surfaces cross. Bound the
        # displacement by available clearance and leave the settled pose alone.
        limit = np.maximum(0, np.array(heights) - .0008)
        drop = np.minimum(limit, np.convolve(limit, [.14, .72, .14], mode="same"))
        drop *= 1 - smooth((np.arange(len(drop)) - 55) / 3)
        down = hips.bone.matrix_local.to_3x3().inverted() @ Vector((0, 0, -1))
        assert all(len(c.keyframe_points) == END + 1 for c in curves)
        for row in zip(*(c.keyframe_points for c in curves), strict=True):
            frame = round(row[0].co.x)
            distance = min(frame, END - frame)
            if distance >= len(drop) or not drop[distance]:
                continue
            for key, delta in zip(row, down):
                assert abs(key.co.x - frame) < 1e-4
                key.co.y += delta * drop[distance]
        for curve in curves:
            curve.update()
    finally:
        for key in keys:
            key.value = 0
        anim.action, anim.action_slot, anim.use_nla, frame = previous
        scene.frame_set(int(frame), subframe=frame % 1)


def fit():
    bpy.context.scene["seated_drape_lead"] = LEAD
    sculpt(support, constrain=True, finish=clear_folds)
    ground_transition()


def bake(src):
    # The wardrobe pass has already exported the shape plus the timed weights.
    assert bpy.context.scene["seated_drape_lead"] == LEAD
    write_translations(src, bpy.data.objects["Outer skirt"].find_armature(), {"sitSeiza"})


def verify():
    scene = bpy.context.scene
    skirt = imported_skirt()
    assert skirt.find_armature().animation_data.action.name == "sitSeiza"
    body, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and "KneeFold" in o.data.shape_keys.key_blocks]
    palms = {side: [] for side in "LR"}
    for v in body.data.vertices:
        if v.groups:
            bone = body.vertex_groups[max(v.groups, key=lambda g: g.weight).group].name
            if bone in ("hand.R", "hand.L"):
                palms[bone[-1]].append(v.index)
    assert all(palms.values())
    # Check quarter frames too. The peak gap is between two authored keys.
    gaps = []
    for tick in range(4 * SETTLED + 1):
        for t in (tick / 4, END - tick / 4):
            scene.frame_set(int(t), subframe=t % 1)
            graph = bpy.context.evaluated_depsgraph_get()
            gaps.append(1000 * min(lowest(graph, body), lowest(graph, skirt)))
    assert min(gaps) > -.1 and max(gaps) < 6, (min(gaps), max(gaps))
    faces = [f.vertices[:] for f in skirt.data.polygons]
    result = {"floor": dict(samples=len(gaps), minMm=min(gaps), maxMm=max(gaps))}
    for frame in (SETTLED, 92, END // 2, 148, END - SETTLED):
        scene.frame_set(frame)
        graph = bpy.context.evaluated_depsgraph_get()
        cloth = skirt.evaluated_get(graph)
        posed = body.evaluated_get(graph)
        assert cloth.matrix_world.is_identity and posed.matrix_world.is_identity
        surface = BVHTree.FromPolygons([v.co[:] for v in cloth.data.vertices], faces, all_triangles=True)
        rear = rear_coverage(surface)
        apron = apron_gap(scene)
        gap = {side: 1000 * min(surface.find_nearest(posed.data.vertices[i].co)[3] for i in ids)
               for side, ids in palms.items()}
        result[frame] = dict(rear=rear, apron=apron, palmMm=gap)
        assert rear["rays"] == 10268 and rear["misses"] <= 750 and rear["above25mm"] <= 210, (frame, rear)
        assert apron == {"rays": 2112, "misses": 0}, (frame, apron)
        assert all(2 < mm < 10 for mm in gap.values()), (frame, gap)
    scene.frame_set(END // 2)
    return result
