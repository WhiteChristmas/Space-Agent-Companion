"""Sample standing tail contacts across clip seams and interrupted fades in Blender."""

import json
from pathlib import Path
import sys

import bpy
from mathutils import Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_whale_tail import fluke_faces, surface
from whale_daily import DAILY
from whale_drape import imported_skirt
from whale_tail_clearance import KEY

FADE = .18  # seconds, desktop/Avatar.jsx
ROUTES = (("idle", "wave", "listen"), ("talk", "think", "talk"))


def measure():
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    assert fps == 24
    skirt = imported_skirt()
    tail, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and KEY in o.data.shape_keys.key_blocks]
    for obj in (skirt, tail):
        keys = obj.data.shape_keys
        keys.animation_data_clear()
        for key in list(keys.key_blocks)[1:]:
            key.value = 0
    rig = skirt.find_armature()
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    anim.use_nla = False
    bones = list(rig.pose.bones)
    tip = rig.pose.bones["DS_whale_tail_05"]
    flukes = fluke_faces(tail.data)
    lower = [f.center.z < .5 for f in skirt.data.polygons]
    dress, whale = surface(skirt), surface(tail)

    def bind(name):
        anim.action = None
        for bone in bones:
            bone.matrix_basis = Matrix.Identity(4)
        action = bpy.data.actions[name]
        anim.action = action
        anim.action_slot = action.slots[slot]
        return action.frame_range.y

    def capture(name, phase):
        end = bind(name)
        poses = []
        for step in range(10):
            frame = phase*end + FADE*fps*step/9
            # Wave is one-shot. Conversation cycles can cross their seam.
            t = min(frame, end) if name == "wave" else frame % end
            scene.frame_set(int(t), subframe=t % 1)
            poses.append([b.matrix_basis.copy() for b in bones])
        return poses

    seams = {}
    for name in sorted(DAILY):
        end = bind(name)
        scene.frame_set(0)
        start = tip.matrix.copy()
        scene.frame_set(int(end), subframe=end % 1)
        seams[name] = 1000*(tip.matrix.translation - start.translation).length

    blends = {}
    for route in ROUTES:
        for current, following in zip(route, route[1:]):
            row = dict(samples=0, lower=[], detached=[], flukes=[])
            for phase in (.65, .75, .85, .96):
                outgoing = capture(current, phase)
                incoming = capture(following, 0)
                anim.action = None
                for i, (a, b) in enumerate(zip(outgoing, incoming, strict=True)):
                    for bone, old, new in zip(bones, a, b, strict=True):
                        bone.matrix_basis = old.lerp(new, i/9)
                    graph = bpy.context.evaluated_depsgraph_get()
                    pairs = dress(graph).overlap(whale(graph))
                    row["samples"] += 1
                    if not pairs:
                        row["detached"].append((phase, i))
                    if any(lower[k] for k, _ in pairs):
                        row["lower"].append((phase, i))
                    if any(flukes[k] for _, k in pairs):
                        row["flukes"].append((phase, i))
            blends[current + "-" + following] = row
    return dict(tipSeamMm=seams, transitions=blends)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run in a separate background Blender process")
    model, = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(Path(model).resolve()))
    result = measure()
    Path(model).with_name("tail-transitions.json").write_text(json.dumps(result, indent=2), encoding="utf8")
    print(result["transitions"])
    for name, row in result["transitions"].items():
        assert row["samples"] == 40 and not (row["lower"] or row["detached"] or row["flukes"]), name
    seam = max(result["tipSeamMm"].values())
    print("Largest tail tip seam (mm)", seam)
    assert seam < .01, result["tipSeamMm"]
