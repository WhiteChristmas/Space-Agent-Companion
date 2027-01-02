"""V37. Let the lower locks rest on the shoulder while the roots follow the head."""

import bpy
import numpy as np

from whale_drape import offsets, smooth
from whale_silhouette import HAIR, CURL, SWEEP, LOCKS, add_key

MASK = "V37 Shoulder support"
MATERIAL = "Material_hair"


def shape(points):
    x, y, z = points.T
    a = abs(x)
    # Two paths past the sleeve. The ear curl falls in front of it, the
    # nape behind it. Fade above the ear, below the bow and over the fringe.
    front = smooth((-y - .232)/.055) * smooth((1.498-z)/.069)
    front *= smooth((z-1.308)/.062) * smooth((a-.036)/.048)
    rear = smooth((.240+y)/.06) * smooth((1.51-z)/.066)
    rear *= smooth((z-1.26)/.107) * smooth((a-.081)/.065)
    fringe = (1-smooth((a-.046)/.062)) * smooth((-y-.22)/.07) * smooth((z-1.412)/.09)
    support = .55 * smooth((1.574-z)/.091) * smooth((z-1.16)/.17) * (1-fringe)
    delta = .001 * np.column_stack((
        -8 * np.sign(x) * front, 10 * rear - 14 * front, 3 * (front + rear),
    ))
    return delta, support


def fit():
    obj = bpy.data.objects["Hair"]
    mesh = obj.data
    ids = sorted({i for f in mesh.polygons if mesh.materials[f.material_index].name == MATERIAL
                  for i in f.vertices})
    posed = np.array([v.co[:] for v in mesh.vertices])
    for name in (HAIR, CURL, SWEEP):
        posed += np.array(offsets(mesh.shape_keys.key_blocks[name]))
    delta = np.zeros_like(posed)
    delta[ids], support = shape(posed[ids])
    add_key(obj, LOCKS, lambda _: delta)
    mark = mesh.attributes.new(MASK, "BOOLEAN", "POINT")
    chest = obj.vertex_groups["chest"]
    for index, amount in zip(ids, support, strict=True):
        if amount <= .001:
            continue
        weights = {g.group: g.weight for g in mesh.vertices[index].groups if g.weight > 0}
        assert 0 < len(weights) <= 4
        if weights.get(chest.index, 0) >= .99999:
            continue
        # Keep the four-influence limit. When all slots are used, merge only
        # the lightest influence into the support before blending.
        if chest.index not in weights and len(weights) == 4:
            last = min(weights, key=weights.get)
            obj.vertex_groups[last].remove([index])
            weights[chest.index] = weights.pop(last)
        for group, weight in weights.items():
            if group != chest.index:
                obj.vertex_groups[group].add([index], (1-amount)*weight, "REPLACE")
        chest.add([index], amount + (1-amount)*weights.get(chest.index, 0), "REPLACE")
        mark.data[index].value = True
    mesh.update()


def bake(src):
    # The silhouette pass has already combined the shape keys and recalculated
    # the hair normals. Only write the edited rows of the original skin here.
    obj = bpy.data.objects["Hair"]
    tag = obj.data.attributes[MASK].data
    node = next(n for n in src.doc["nodes"] if n["name"] == "Hair")
    bones = {src.doc["nodes"][j]["name"]: i for i, j in enumerate(src.doc["skins"][0]["joints"])}
    parts = src.doc["meshes"][node["mesh"]]["primitives"]
    assert src.doc["materials"][parts[0]["material"]]["name"] == MATERIAL
    attrs = parts[0]["attributes"]
    joints = src.read(attrs["JOINTS_0"], "4B")
    weights = src.read(attrs["WEIGHTS_0"], "4f")
    edited = 0
    for i in range(len(joints)):
        if not tag[i].value:
            continue
        row = [(bones[obj.vertex_groups[g.group].name], g.weight) for g in obj.data.vertices[i].groups
               if g.weight > 0]
        assert 1 <= len(row) <= 4 and abs(sum(w for _, w in row)-1) < 1e-5
        row.sort(key=lambda r: -r[1])
        row.extend([(0, 0.)] * (4-len(row)))
        joints[i], weights[i] = zip(*row)
        edited += 1
    assert edited and not any(t.value for t in list(tag)[len(joints):])
    src.replace(attrs["JOINTS_0"], "4B", joints)
    src.replace(attrs["WEIGHTS_0"], "4f", weights)
    src.extras["shoulderSupport"] = edited


def verify():
    obj = bpy.data.objects["Hair"]
    chest = obj.vertex_groups["chest"].index
    mixed = 0
    for v in obj.data.vertices:
        weights = {g.group: g.weight for g in v.groups if g.weight > 0}
        assert 0 < len(weights) <= 4 and abs(sum(weights.values()) - 1) < 1e-5
        mixed += .01 < weights.get(chest, 0) < .99
    assert mixed > 0
    return dict(mixed=mixed)
