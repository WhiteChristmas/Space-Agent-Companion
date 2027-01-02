"""Audit tail contacts in an isolated Blender process using the exported GLB actions."""

import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_drape import imported_skirt
from whale_tail_clearance import KEY

CONTROLS = {"jawLevel", "blinkLevel", "gazeLevel", "gazePitch"}
ACCENTS = {"cheer", "dance", "jump"}


def fluke_faces(mesh):
    """Join UV duplicates before separating the shaft and the two fins."""
    coords = np.array([v.co[:] for v in mesh.vertices])
    keys = np.unique(coords.round(5), axis=0, return_inverse=True)[1].reshape(-1)
    parents = np.arange(len(coords))

    def root(i):
        while i != parents[i]:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    for e in mesh.edges:
        a, b = e.vertices
        parents[root(keys[a])] = root(keys[b])
    groups = np.array([root(keys[f.vertices[0]]) for f in mesh.polygons])
    # Anchor the classification at the base rather than assuming face order.
    shaft = root(keys[coords[:, 1].argmin()])
    assert len(set(groups)) == 3 and (groups == shaft).sum() > len(groups) // 2
    return groups != shaft


def surface(obj):
    faces = [f.vertices[:] for f in obj.data.polygons]
    xyz = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)

    def tree(graph):
        posed = obj.evaluated_get(graph)
        assert posed.matrix_world.is_identity
        posed.data.vertices.foreach_get("co", xyz)
        return BVHTree.FromPolygons(xyz.reshape(-1, 3).tolist(), faces, all_triangles=True)

    return tree


def action_frames(action, half_steps=False):
    start, end = action.frame_range
    assert start == 0 and end > 0
    step = .5 if half_steps or action.name in ("sitSeiza", "bow") else 1.
    return [*np.arange(start, end, step), end]


def check_actions(names=None, *, half_steps=False):
    scene = bpy.context.scene
    assert scene.render.fps / scene.render.fps_base == 24
    skirt = imported_skirt()
    tail, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and KEY in o.data.shape_keys.key_blocks]
    rig = tail.find_armature()
    assert rig == skirt.find_armature()
    anim = rig.animation_data
    slot = anim.action_slot.identifier
    anim.use_nla = False
    layers = [obj.data.shape_keys for obj in (tail, skirt)]
    fin = fluke_faces(tail.data)
    height = np.array([f.center.z for f in skirt.data.polygons])
    material = np.array([f.material_index for f in skirt.data.polygons])
    dress, whale = surface(skirt), surface(tail)
    obstacles = {name: surface(bpy.data.objects[name]) for name in (
        "Hair", "Spring_61_ribbon_left_loop", "Spring_62_ribbon_right_loop",
        "Spring_63_ribbon_left_tail", "Spring_64_ribbon_right_tail",
    )}
    clips = {}
    for action in bpy.data.actions:
        if action.name in CONTROLS or (names is not None and action.name not in names):
            continue
        # A preceding seated sample can leave unkeyed skirt bones rotated.
        # Return the outgoing action to its start, then restore all rest axes.
        scene.frame_set(0)
        anim.action = None
        for bone in rig.pose.bones:
            bone.matrix_basis = Matrix.Identity(4)
        anim.action = action
        anim.action_slot = action.slots[slot]
        seated = action.name == "sitSeiza"
        for layer in layers:
            motion = layer.animation_data
            motion.use_nla = False
            # V50 also drives the skirt during the greeting. Its tail has
            # no matching shape track, so only bind the active layer.
            carried = action.name == "tailGreeting" and "GreetingFold" in layer.key_blocks
            motion.action = action if seated or carried else None
            if seated or carried:
                motion.action_slot = action.slots["KE" + layer.name]
            else:
                for key in list(layer.key_blocks)[1:]:
                    key.value = 0
        frames = action_frames(action, half_steps)
        stats = dict(samples=len(frames), lowerFrames=[], flukeFrames=[], detachedFrames=[])
        if action.name == "bow" or half_steps:
            stats["obstacleFrames"] = []
        if half_steps:
            stats["obstacles"] = {name: [] for name in obstacles}
            stats["lowerLayers"] = {"outer": [], "lining": []}
        for frame in frames:
            scene.frame_set(int(frame), subframe=float(frame % 1))
            graph = bpy.context.evaluated_depsgraph_get()
            posed = whale(graph)
            if "obstacleFrames" in stats:
                hits = [name for name, tree in obstacles.items() if tree(graph).overlap(posed)]
                if hits:
                    stats["obstacleFrames"].append(float(frame))
                    if half_steps:
                        for name in hits:
                            stats["obstacles"][name].append(float(frame))
            pairs = dress(graph).overlap(posed)
            if not pairs:
                stats["detachedFrames"].append(float(frame))
                continue
            cloth, shaft = np.array(pairs).T
            lowest = float(height[cloth].min()) * 1000
            if lowest < 500:
                stats["lowerFrames"].append(float(frame))
                if half_steps:
                    for layer in np.unique(material[cloth[height[cloth] < .5]]):
                        stats["lowerLayers"]["outer" if layer == 0 else "lining"].append(float(frame))
            if fin[shaft].any():
                stats["flukeFrames"].append(float(frame))
            row = dict(frame=float(frame), pairs=len(pairs), outer=int((material[cloth] == 0).sum()),
                       lining=int((material[cloth] == 1).sum()), lowestRestCenterMm=round(lowest, 3))
            if "peak" not in stats or row["pairs"] > stats["peak"]["pairs"]:
                stats["peak"] = row
            if "lowest" not in stats or row["lowestRestCenterMm"] < stats["lowest"]["lowestRestCenterMm"]:
                stats["lowest"] = row
            if seated and frame == 120:
                stats["midpoint"] = row
        clips[action.name] = stats
    return clips


def verify_actions(names, *, half_steps=False):
    # Other authoring checks expect the re-imported scene to remain in seiza.
    scene = bpy.context.scene
    frame = scene.frame_current_final
    tail, = [o for o in scene.objects if o.type == "MESH" and o.data.shape_keys
             and KEY in o.data.shape_keys.key_blocks]
    tracks = [obj.animation_data for obj in (
        tail.find_armature(), tail.data.shape_keys, imported_skirt().data.shape_keys,
    )]
    saved = [(t.action, t.action_slot, t.use_nla) for t in tracks]
    try:
        return check_actions(names, half_steps=half_steps)
    finally:
        for track, state in zip(tracks, saved):
            track.action, track.action_slot, track.use_nla = state
        scene.frame_set(int(frame), subframe=frame % 1)


def validate_accents(data):
    # Pre-existing left ribbon contacts in the V30.31 reference at 24 Hz,
    # including the half steps and fractional clip ends. No new hits allowed.
    baseline = {
        "cheer": (64, [(0, 7), (29.5, 31.2)]),
        "dance": (148, [(0, 17), (39, 45), (69, 73.2)]),
        "jump": (73, [(0, 8), (34, 36)]),
    }
    assert set(data) == ACCENTS
    for name, row in data.items():
        count, windows = baseline[name]
        assert row["samples"] == count
        for key in ("lowerFrames", "flukeFrames", "detachedFrames"):
            assert not row[key], (name, key, row[key][:5])
        for part, frames in row["obstacles"].items():
            for frame in frames:
                assert part == "Spring_63_ribbon_left_tail" and any(
                    lo <= frame <= hi + 1e-4 for lo, hi in windows
                ), (name, part, frame)


def validate_daily(data):
    from whale_daily import DAILY

    assert set(data) == DAILY
    assert sum(row["samples"] for row in data.values()) == 4469
    for name, row in data.items():
        for key in ("lowerFrames", "flukeFrames", "detachedFrames"):
            assert not row[key], (name, key, row[key][:5])
        for part, frames in row["obstacles"].items():
            if part != "Spring_63_ribbon_left_tail":
                assert not frames, (name, part, frames[:5])
    # The left ribbon originally touches the shaft in 707 half-step samples.
    assert sum(len(row["obstacleFrames"]) for row in data.values()) <= 707


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run in background Blender with --factory-startup")
    version, target = sys.argv[sys.argv.index("--") + 1:]
    versions = json.loads(Path(__file__).with_name("whale_versions.json").read_text(encoding="utf8"))
    rank = versions.index(version.removeprefix("v"))
    assert version == "v" + versions[rank] and rank >= versions.index("30.2")
    model = {"desktop": "whale-desktop.glb", "headset": "whale-portrait.glb"}[target]
    folder = Path(__file__).resolve().parents[1] / "build/portraits" / version / target
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if target == "headset" and rank >= versions.index("51"):
        # Blender does not play extras.picoChannels. Always regenerate the review
        # copy from the selected delivery, rather than trusting a previous export.
        with TemporaryDirectory(dir=folder) as temp:
            standard = Path(temp) / "review.glb"
            subprocess.run([
                "node", "--input-type=module", "-e",
                "import {readFileSync, writeFileSync} from 'node:fs';"
                "import {reviewGlb} from './whale_pico_channels.mjs';"
                "writeFileSync(process.argv[2], reviewGlb(readFileSync(process.argv[1])))",
                str(folder / model), str(standard),
            ], cwd=Path(__file__).resolve().parent, check=True)
            bpy.ops.import_scene.gltf(filepath=str(standard))
    else:
        bpy.ops.import_scene.gltf(filepath=str(folder / model))
    data = check_actions()
    assert len(data) == 44 and data["sitSeiza"]["samples"] == 481
    (folder / "tail-contacts.json").write_text(json.dumps(data, indent=2), encoding="utf8")
    for key in ("flukeFrames", "lowerFrames", "detachedFrames"):
        print(key, {k: len(v[key]) for k, v in data.items() if v[key]})
    print("samples", sum(item["samples"] for item in data.values()))
    assert not any(v["flukeFrames"] or v["detachedFrames"] for v in data.values())
    assert not data["sitSeiza"]["lowerFrames"]
    if rank >= versions.index("30.3"):
        assert not data["bow"]["lowerFrames"] and not data["bow"]["obstacleFrames"]
    if rank >= versions.index("30.31"):
        accents = check_actions(ACCENTS, half_steps=True)
        (folder / "tail-accents.json").write_text(json.dumps(accents, indent=2), encoding="utf8")
        if rank >= versions.index("30.4"):
            validate_accents(accents)
            assert all(not data[name]["lowerFrames"] for name in ACCENTS)
    if rank >= versions.index("30.41"):
        from whale_daily import DAILY

        daily = check_actions(DAILY, half_steps=True)
        (folder / "tail-daily.json").write_text(json.dumps(daily, indent=2), encoding="utf8")
        if rank >= versions.index("30.5"):
            assert not any(row["lowerFrames"] for row in data.values())
            validate_daily(daily)
