"""Open the local sculpture for manual Blender edits, keeping the original GLB intact."""
from pathlib import Path

import bpy

folder = Path("build/portraits").resolve()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(folder / "whale-study.glb"), import_pack_images=True)
meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
face = next(obj for obj in meshes if obj.data.shape_keys and "EA_blink" in obj.data.shape_keys.key_blocks)
assert len(face.data.shape_keys.key_blocks) == 24
for obj in bpy.context.scene.objects:
    if obj.type == "ARMATURE":
        obj.hide_set(True)
    obj.select_set(False)
face.select_set(True)
bpy.context.view_layer.objects.active = face
bpy.context.scene.frame_set(1)
for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        space = area.spaces.active
        space.overlay.show_overlays = False
        space.shading.color_type = "TEXTURE"
        space.shading.show_backface_culling = True
        view = space.region_3d
        view.view_location = (0, -.27, 1.49)
        view.view_rotation = (.70710678, .70710678, 0, 0)
        view.view_distance = .75
        view.view_perspective = "ORTHO"
bpy.ops.file.pack_all()
bpy.context.preferences.filepaths.save_version = 1
bpy.ops.wm.save_as_mainfile(filepath=str(folder / "whale-study.blend"))
print("Sculpt", len(meshes), face.name, len(bpy.data.actions))
