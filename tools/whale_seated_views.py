"""Render uncropped, equal-scale silhouette checks of the dressed whale in Blender."""

import hashlib
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_drape import NODE, is_skirt, sector_gaps
from whale_pleat import apron_gap


def seated_pose(scene):
    action = bpy.data.actions["sitSeiza"]
    rig = next(o for o in scene.objects if o.type == "ARMATURE")
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    anim.use_nla = False
    anim.action = action
    anim.action_slot = action.slots[slot]
    for keys in bpy.data.shape_keys:
        if keys.animation_data:
            channel = keys.animation_data
            channel.use_nla = False
            channel.action = None
            for key in keys.key_blocks:
                key.value = 0
            if "KE" + keys.name in action.slots.keys():
                channel.action = action
                channel.action_slot = action.slots["KE" + keys.name]
    frame = sum(action.frame_range) / 2
    scene.frame_set(int(frame), subframe=frame % 1)
    fold = next(
        k.key_blocks["KneeFold"]
        for k in bpy.data.shape_keys
        if "KneeFold" in k.key_blocks
    )
    if fold.value <= 0:
        raise ValueError("Missing knee correction at sitSeiza midpoint")
    return frame, fold.value


def geometry(scene):
    graph = bpy.context.evaluated_depsgraph_get()
    for obj in scene.objects:
        if obj.name.startswith("ContactShadow"):
            obj.hide_render = True
            continue
        # Blender's importer adds an unskinned Icosphere as a bone widget.
        if obj.type != "MESH" or obj.hide_render or not obj.find_armature():
            continue
        mesh = obj.evaluated_get(graph)
        xyz = np.empty(len(mesh.data.vertices) * 3, dtype=np.float32)
        mesh.data.vertices.foreach_get("co", xyz)
        matrix = np.array(mesh.matrix_world)
        name = NODE if is_skirt(obj) else obj.name
        yield name, xyz.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3]


def front_profile(skirt):
    # Measure two bands in the dressed pose, not the rest mesh. Negative Y
    # points forward, and ground height is zero in the imported GLB.
    center = skirt[(np.abs(skirt[:, 0]) < 0.065) & (skirt[:, 1] < -0.7)]
    lower = center[center[:, 2] < 0.05]
    upper = center[(center[:, 2] >= 0.06) & (center[:, 2] <= 0.085)]
    if not len(lower) or not len(upper):
        raise ValueError("No center-front hem vertices in the seated measurement bands")
    tip = float(-lower[:, 1].min() * 1000)
    edge = float(-upper[:, 1].min() * 1000)
    return dict(tipMm=tip, edgeMm=edge, projectionMm=tip - edge)


def belt_detail(scene, cam, out):
    # Fixed 0.25 mm per pixel at the front waist. Count unobstructed rays
    # through the original opening separately from the coincident vertex test.
    cam.rotation_euler = (math.pi / 2, 0, math.pi / 2)
    cam.location = (4, -0.31, 0.414)
    cam.data.ortho_scale = 0.18
    scene.render.resolution_x, scene.render.resolution_y = 720, 360
    scene.render.filepath = str(out / "belt.png")
    bpy.ops.render.render(write_still=True)
    graph = bpy.context.evaluated_depsgraph_get()
    misses = 0
    for y in range(-328, -285):
        for z in range(403, 425):
            origin = (2, y / 1000, z / 1000)
            if not scene.ray_cast(graph, origin, (-1, 0, 0))[0]:
                misses += 1
    return dict(rays=43 * 22, misses=misses)


def render(path):
    if not bpy.app.background or path.suffix.lower() != ".glb":
        raise ValueError("Run in background with a dressed GLB")
    out = path.parent / "seated-review"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene = bpy.context.scene
    frame, fold = seated_pose(scene)
    meshes = dict(geometry(scene))
    points = np.concatenate(list(meshes.values()))
    # Include the ground plane even if the entire hem floats above it.
    low = min(0.0, points[:, 2].min())
    high = points[:, 2].max()
    width, height = 1200, 900
    views = {}
    span = (high - low) * width / height
    for name, angle in (("front", 0), ("side", 90), ("rear-quarter", 135)):
        yaw = math.radians(angle)
        right = Vector((math.cos(yaw), math.sin(yaw), 0))
        x = points @ np.array(right)
        views[name] = (yaw, right, x.min(), x.max())
        span = max(span, np.ptp(x))
    # Share a physical scale across candidates unless a larger frame is required.
    span = max(2.0, math.ceil(float(span) / 0.90 * 10) / 10)

    bpy.ops.object.camera_add()
    cam = scene.camera = bpy.context.object
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = span
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "SINGLE"
    shading.single_color = (0.54, 0.64, 0.81)
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    out.mkdir(exist_ok=True)
    gaps = sector_gaps(meshes[NODE])
    report = dict(
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
        frame=float(frame),
        kneeFold=float(fold),
        mmPerPixel=span * 1000 / width,
        groundRowPx=height / 2 + float(low + high) * width / (2 * span),
        front=front_profile(meshes[NODE]),
        sectorGapsMm=gaps.tolist(),
        maxGapMm=float(gaps.max()),
        meanGapMm=float(gaps.mean()),
        views={},
    )
    for name, (yaw, right, left, end) in views.items():
        cam.rotation_euler = (math.pi / 2, 0, yaw)
        cam.location = right * ((left + end) / 2) + Vector(
            (4 * math.sin(yaw), -4 * math.cos(yaw), (low + high) / 2)
        )
        bpy.context.view_layer.update()
        projection = cam.calc_matrix_camera(
            bpy.context.evaluated_depsgraph_get(), x=width, y=height
        )
        matrix = np.array(projection @ cam.matrix_world.inverted())
        projected = points @ matrix[:3, :3].T + matrix[:3, 3]
        limit = np.abs(projected).max(axis=0)
        if not (limit[:2].max() <= 0.9001 and limit[2] < 1):
            raise ValueError(f"{name} outside review frame: {limit}")
        report["views"][name] = dict(
            yaw=round(math.degrees(yaw)),
            marginPx=((1 - limit[:2]) * [width / 2, height / 2]).tolist(),
        )
        scene.render.filepath = str(out / (name + ".png"))
        bpy.ops.render.render(write_still=True)
    report["belt"] = belt_detail(scene, cam, out)
    report["apron"] = apron_gap(scene)
    (out / "bounds.json").write_text(
        json.dumps(report, indent=2, allow_nan=False), encoding="utf8"
    )


if __name__ == "__main__":
    render(Path(sys.argv[sys.argv.index("--") + 1]).resolve())
