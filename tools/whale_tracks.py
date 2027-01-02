"""Sample edited Blender action tracks at the source glTF time stamps."""

from math import isfinite

import bpy
from mathutils import Quaternion


def rotation_curves(rig, action, bone):
    slot = action.slots[rig.animation_data.action_slot.identifier]
    curves = action.layers[0].strips[0].channelbag(slot).fcurves
    path = rig.pose.bones[bone].path_from_id("rotation_quaternion")
    tracks = [curves.find(path, index=i) for i in range(4)]
    assert all(tracks), (action.name, bone)
    return tracks


def write_rotations(src, rig, edits, *, new_tracks=()):
    """Keep the original samplers, joint order and all unrelated data intact."""
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    assert fps == 24
    nodes = src.doc["nodes"]
    clips = {a["name"]: a for a in src.doc["animations"]}
    for name, bones in edits.items():
        action = bpy.data.actions[name]
        clip = clips[name]
        tracks = {
            nodes[c["target"]["node"]]["name"]: (c["target"]["node"], clip["samplers"][c["sampler"]])
            for c in clip["channels"] if c["target"]["path"] == "rotation"
        }
        for bone in bones:
            added = bone in new_tracks
            if added:
                # Keep the original clock and add only explicitly requested
                # channels. A misspelled existing track must still fail.
                assert bone not in tracks
                node, = [i for i, n in enumerate(nodes) if n.get("name") == bone]
                sampler = {"input": tracks["head"][1]["input"], "interpolation": "LINEAR"}
            else:
                node, sampler = tracks[bone]
            assert sampler.get("interpolation", "LINEAR") == "LINEAR"
            times = src.read(sampler["input"], "f")
            curves = rotation_curves(rig, action, bone)
            assert all(abs(fc.range()[0] - times[0][0] * fps) < 1e-3 and
                       abs(fc.range()[1] - times[-1][0] * fps) < 1e-3 for fc in curves), (name, bone)
            # Blender stores WXYZ pose deltas. glTF stores local XYZW rotations.
            x, y, z, w = nodes[node].get("rotation", (0, 0, 0, 1))
            rest = Quaternion((w, x, y, z))
            values = []
            previous = None
            for (time,) in times:
                rotation = rest @ Quaternion([fc.evaluate(time * fps) for fc in curves])
                assert all(map(isfinite, rotation)) and rotation.magnitude > 1e-6
                rotation.normalize()
                if previous is not None and rotation.dot(previous) < 0:
                    rotation.negate()
                previous = rotation
                values.append((*rotation[1:], rotation.w))
            if added:
                from whale_contacts import append_float

                sampler["output"] = append_float(src, values, "VEC4")
                clip["channels"].append({
                    "sampler": len(clip["samplers"]), "target": {"node": node, "path": "rotation"}
                })
                clip["samplers"].append(sampler)
            else:
                src.replace(sampler["output"], "4f", values)
