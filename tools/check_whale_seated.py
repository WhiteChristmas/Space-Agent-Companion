"""Recheck the assembled seiza GLB and locate exposed tail junctions from rear views."""

import json
from math import cos, radians, sin
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import intersect_ray_tri

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_whale_tail import surface
from whale_drape import imported_skirt, verify_transition
from whale_kneeling import verify as verify_support
from whale_pleat import verify as verify_panels
from whale_rear_hem import verify as verify_shoes
from whale_seated_views import seated_pose
from whale_tail_clearance import KEY, verify as verify_tail

VIEWS = (-60, -30, 0, 30, 60)


def midpoint(a, b):
    """Sample the shared line, not the face centre on either side of it."""
    intersections = []
    for edges, triangle in ((a, b), (b, a)):
        for start, end in zip(edges, edges[1:] + edges[:1]):
            direction = end - start
            length = direction.length
            if length <= 1e-9:
                continue
            hit = intersect_ray_tri(*triangle, direction.normalized(), start)
            if hit is not None and (hit - start).length <= length + 1e-6:
                intersections.append(hit)
    if len(intersections) >= 2:
        return sum(intersections, Vector()) / len(intersections)
    return None


def visibility(scene, graph, fabric, tail, pairs):
    # Orthographic, horizontal lines of sight. Treat all triangles as solid.
    # Report ambiguous edge contacts separately. A visible junction does not
    # tell us whether that part of the seam looks broken in the renderer.
    cloth = fabric.evaluated_get(graph).data
    shaft = tail.evaluated_get(graph).data
    views = {a: Vector((sin(radians(a)), cos(radians(a)), 0)) for a in VIEWS}
    visible = dict.fromkeys(VIEWS, 0)
    exposed = sampled = 0
    layers = {}
    exposed_layers = {}
    for i, j in pairs:
        layer = fabric.data.polygons[i].material_index
        layers[layer] = layers.get(layer, 0) + 1
        point = midpoint([cloth.vertices[v].co for v in cloth.polygons[i].vertices],
                         [shaft.vertices[v].co for v in shaft.polygons[j].vertices])
        if point is None:
            continue
        sampled += 1
        seen = False
        for angle, direction in views.items():
            hit, pos, *_ = scene.ray_cast(graph, point + direction * 2, -direction, distance=2.001)
            if hit and (pos - point).length <= .00025:
                visible[angle] += 1
                seen = True
        exposed += int(seen)
        if seen:
            exposed_layers[layer] = exposed_layers.get(layer, 0) + 1
    return dict(pairs=len(pairs), layers=layers, sampled=sampled, exposed=exposed,
                exposedByLayer=exposed_layers, byAngle=visible)


def sleeve_faces(body):
    dominant = [body.vertex_groups[max(v.groups, key=lambda g: g.weight).group].name
                if v.groups else "" for v in body.data.vertices]
    sleeves = {}
    for side in "LR":
        sleeves[side] = {f.index for f in body.data.polygons if f.material_index == 0
                         and any(dominant[i].startswith("upper_arm") and dominant[i].endswith("." + side)
                                 for i in f.vertices)}
        assert sleeves[side]
    return sleeves


def inspect_sleeves(scene):
    """Record existing puff-sleeve contacts separately from the lower skirt checks."""
    body, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and "KneeFold" in o.data.shape_keys.key_blocks]
    hair = bpy.data.objects["Hair"]
    sleeves = sleeve_faces(body)
    clothing, locks = surface(body), surface(hair)
    result = {}
    for frame in (0, 32, 46, 50, 64, 92, 120, 148, 176, 190, 194, 208, 240):
        scene.frame_set(frame)
        graph = bpy.context.evaluated_depsgraph_get()
        hits = clothing(graph).overlap(locks(graph))
        result[frame] = {
            side: visibility(scene, graph, body, hair, [(i, j) for i, j in hits if i in faces])
            for side, faces in sleeves.items()
        }
    return result


def inspect_junctions(scene):
    skirt = imported_skirt()
    tail, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and KEY in o.data.shape_keys.key_blocks]
    ribbon = bpy.data.objects["Spring_63_ribbon_left_tail"]
    rig = skirt.find_armature()
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    dress, bow, fin = surface(skirt), surface(ribbon), surface(tail)
    result = {}
    for name, frames in (("sitSeiza", (64, 120, 176)), ("bow", (24,)), ("tailGreeting", (31,)),
                         ("idle", (0, 4, 76)), ("wave", (4, 52)), ("talk", (3, 30))):
        if name != "sitSeiza":
            anim.action = None
            for bone in rig.pose.bones:
                bone.matrix_basis = Matrix.Identity(4)
            anim.action = bpy.data.actions[name]
            anim.action_slot = anim.action.slots[slot]
            for keys in bpy.data.shape_keys:
                if keys.animation_data:
                    keys.animation_data.action = None
                    for key in list(keys.key_blocks)[1:]:
                        key.value = 0
        for frame in frames:
            scene.frame_set(frame)
            graph = bpy.context.evaluated_depsgraph_get()
            posed = fin(graph)
            pairs = dress(graph).overlap(posed)
            assert pairs and min(skirt.data.polygons[i].center.z for i, _ in pairs) >= .50
            result[f"{name}-{frame}"] = {
                "exit": visibility(scene, graph, skirt, tail, pairs),
                "leftRibbon": visibility(scene, graph, ribbon, tail, bow(graph).overlap(posed)),
            }
    return result


def inspect(model):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(model))
    scene = bpy.context.scene
    seated_pose(scene)
    with model.open("rb") as stream:
        stream.seek(12)
        size = int.from_bytes(stream.read(4), "little")
        stream.seek(20)
        anchors = json.loads(stream.read(size))["asset"]["extras"]["liningAnchors"]
    result = dict(contacts=verify_transition(), panels=verify_panels(anchors), shoes=verify_shoes(),
                  tail=verify_tail(), support=verify_support(), sleeves=inspect_sleeves(scene),
                  junctions=inspect_junctions(scene))
    model.with_name("seated-review.json").write_text(json.dumps(result, indent=2), encoding="utf8")
    print("Knees", result["support"][120])
    print("Junctions", result["junctions"]["sitSeiza-120"])


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run in a separate Blender process")
    model, = sys.argv[sys.argv.index("--") + 1:]
    inspect(Path(model).resolve())
