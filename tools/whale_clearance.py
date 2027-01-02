"""Fit the side silhouette around the moving upper arms without limiting gaze."""

import bpy
import numpy as np

from whale_drape import offsets, smooth
from whale_silhouette import HAIR, CURL, SWEEP, add_key


def part_locks(points):
    x, y, z = points.T
    a = abs(x)
    # The nape passes behind the shoulders. The short locks curl forward
    # around the sleeve instead. Fade both edits out above the ear.
    back = smooth((z-1.04)/.19) * smooth((1.53-z)/.099)
    back *= smooth((a-.05)/.085) * smooth((.255+y)/.055)
    ridge = smooth((z-1.32)/.080) * smooth((1.52-z)/.08)
    ridge *= smooth((a-.046)/.06) * smooth((.236+y)/.041)
    front = smooth((-y-.246)/.038) * smooth((a-.125)/.048) * smooth((1.502-z)/.076)
    tip = smooth((-y-.289)/.047) * smooth((1.454-z)/.061) * smooth((a-.031)/.041)
    side = smooth((z-1.479)/.059) * smooth((1.617-z)/.056) * smooth((a-.086)/.068)
    return .001 * np.column_stack((
        -np.sign(x) * (6*front + 9*tip + 13*side),
        26*back - 17*front - 9*tip,
        15*ridge + 4*tip,
    ))


def fit():
    obj = bpy.data.objects["Hair"]
    mesh = obj.data
    ids = sorted({i for f in mesh.polygons if mesh.materials[f.material_index].name == "Material_hair"
                  for i in f.vertices})
    def shape(basis):
        posed = basis.copy()
        for name in (HAIR, CURL):
            posed += np.array(offsets(mesh.shape_keys.key_blocks[name]))
        changes = np.zeros_like(basis)
        changes[ids] = part_locks(posed[ids])
        return changes

    add_key(obj, SWEEP, shape)


def bake(src):
    # whale_silhouette writes all enabled hair keys before recalculating
    # normals. Never add an extra morph channel to the runtime mesh.
    key = bpy.data.objects["Hair"].data.shape_keys.key_blocks[SWEEP]
    delta = np.array(offsets(key))
    distances = np.linalg.norm(delta, axis=1)
    src.extras["turnClearance"] = dict(vertices=int((distances > 1e-6).sum()),
                                        maxMm=round(float(distances.max()) * 1000, 3))


def verify():
    hair = bpy.data.objects["Hair"].data
    assert hair.shape_keys is None
    assert all(np.isfinite(v.co[:]).all() for v in hair.vertices)
    return dict(hairVertices=len(hair.vertices))
