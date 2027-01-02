"""Measure hair against puff sleeves and inspect the V31 apron during seiza."""

import json
from pathlib import Path
import sys

import bpy
from mathutils import Matrix
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_whale_seated import sleeve_faces
from check_whale_tail import CONTROLS, action_frames, surface
from whale_drape import contact_query, imported_skirt
from whale_pleat import OUTER
from whale_seated_views import seated_pose
from whale_silhouette import apron_mask

KNEEL = (0, 15, 32, 40, 46, 50, 57, 61, 64, 92, 120, 148, 176, 179, 183, 190, 194, 200, 208, 225, 240)


def apron_review(scene):
    obj = imported_skirt()
    keys = obj.data.shape_keys.key_blocks
    if "ApronEase" not in keys:
        return None  # V30.6 comparison
    key = keys["ApronEase"]
    rest = np.array([v.co[:] for v in keys[0].data])
    open_skirt = np.array([v.co[:] for v in key.data])
    mask = np.zeros(len(rest), dtype=bool)
    mask[:OUTER] = apron_mask(OUTER)
    assert np.array_equal(rest[~mask], open_skirt[~mask]), "Apron moved the skirt or lining"
    faces = np.array([f.vertices[:] for f in obj.data.polygons])
    apron = mask[faces[:, 0]]
    assert (mask[faces] == apron[:, None]).all(), "Apron boundary splits a triangle"
    _, query = contact_query(rest, faces)
    coords = np.empty(rest.shape, dtype=np.float32)

    def contacts():
        mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        mesh.vertices.foreach_get("co", coords.ravel())
        return query(coords)

    # Compare with the full-length apron in the very same pose. The ruffle
    # overlaps its own panel by design. Keep those pairs in a separate count.
    cross = trim = samples = 0
    for t in np.arange(0, 44.5, .5):
        for frame in (t, 240 - t):
            scene.frame_set(int(frame), subframe=frame % 1)
            actual = contacts()
            key.value = 1
            bpy.context.view_layer.update()
            extra = actual - contacts()
            cross += sum(int(apron[i] != apron[j]) for i, j in extra)
            trim += sum(int(apron[i] and apron[j]) for i, j in extra)
            samples += 1
    scene.frame_set(120)
    return dict(samples=samples, addedAcrossLayers=cross, addedWithinApron=trim,
                standingMm=round(1000 * float(rest[mask, 2].min()), 2),
                unfoldedMm=round(1000 * float(open_skirt[mask, 2].min()), 2))


def sleeve_review(scene, dense, *, half_steps=False):
    body, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and "KneeFold" in o.data.shape_keys.key_blocks]
    clothing, locks = surface(body), surface(bpy.data.objects["Hair"])
    sleeves = set.union(*sleeve_faces(body).values())
    rig = body.find_armature()
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    clips = {}
    for action in sorted(bpy.data.actions, key=lambda a: a.name != "sitSeiza"):
        if action.name in CONTROLS:
            continue
        if action.name == "sitSeiza":
            assert anim.action == action
            times = KNEEL
        else:
            scene.frame_set(0)
            anim.action = None
            for bone in rig.pose.bones:
                bone.matrix_basis = Matrix.Identity(4)
            anim.action = action
            anim.action_slot = action.slots[slot]
            for layer in bpy.data.shape_keys:
                if layer.animation_data:
                    layer.animation_data.action = None
                    for key in list(layer.key_blocks)[1:]:
                        key.value = 0
            times = np.linspace(*action.frame_range, 9)
        if dense or half_steps:
            times = action_frames(action, half_steps=half_steps)
        hits = []
        for t in times:
            scene.frame_set(int(t), subframe=t % 1)
            graph = bpy.context.evaluated_depsgraph_get()
            pairs = clothing(graph).overlap(locks(graph))
            count = sum(i in sleeves for i, _ in pairs)
            if count:
                hits.append(dict(frame=float(t), pairs=count))
        clips[action.name] = dict(samples=len(times), hits=hits)
    assert len(clips) == 44
    return dict(samples=sum(row["samples"] for row in clips.values()),
                frames=sum(len(row["hits"]) for row in clips.values()),
                pairs=sum(hit["pairs"] for row in clips.values() for hit in row["hits"]),
                clips=clips)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run in background Blender with --factory-startup")
    args = sys.argv[sys.argv.index("--") + 1:]
    if not args or args[1:] not in ([], ["--dense"], ["--half-steps"]):
        raise ValueError("Expected GLB [--dense | --half-steps]")
    model = Path(args[0]).resolve()
    dense = "--dense" in args
    half_steps = "--half-steps" in args
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(model))
    scene = bpy.context.scene
    seated_pose(scene)
    apron = apron_review(scene)
    sleeves = sleeve_review(scene, dense, half_steps=half_steps)
    report = dict(apron=apron, sleeves=sleeves)
    tier = "half" if half_steps else "dense" if dense else "review"
    filename = f"silhouette-{tier}.json"
    model.with_name(filename).write_text(json.dumps(report, indent=2), encoding="utf8")
    print("apron", apron)
    print("sleeves", {k: v for k, v in sleeves.items() if k != "clips"})
    print("remaining", {name: len(c["hits"]) for name, c in sleeves["clips"].items() if c["hits"]})
    if half_steps:
        assert not sleeves["frames"], "Hair crosses a puff sleeve"
    if apron:
        assert not apron["addedAcrossLayers"]
        for name in ("idle", "talk", "listen", "tailGreeting", "wave", "bow", "sitSeiza"):
            assert not sleeves["clips"][name]["hits"], name
