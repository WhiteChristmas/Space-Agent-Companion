"""Whale V24.32 and V24.42 toe topology, heel contour and wrist skinning."""

import sys
from math import cos, sin, tau
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_limbs import master, Portrait
from whale_joints import FEET, HANDS, contacts, export, wrist_test


def forefoot(bm, obj, side, fitted=False):
    sign = 1 if side == "L" else -1
    center = 0.093 if sign == 1 else -0.086
    cut = {
        f
        for f in bm.faces
        if any(v.co.x * sign > 0 and v.co.y < -0.340 and v.co.z < 0.09 for v in f.verts)
    }
    origin = bm.verts.layers.int["source_index"]
    weights = bm.verts.layers.deform.active
    assert all(any(v[origin] < 0 for v in f.verts) for f in cut)
    bmesh.ops.delete(bm, geom=list(cut), context="FACES")
    rim = {v for v in bm.verts if v.is_boundary and v.co.x * sign > 0 and v.co.z < 0.09}
    assert len(rim) == 16
    # Follow the old collar from the inside edge across the instep.
    start = min(
        rim,
        key=lambda v: (v.co - Vector((center - sign * 0.021, -0.337, 0.036))).length,
    )
    ring = [start]
    while len(ring) < 16:
        v = ring[-1]
        ring.append(
            max(
                (
                    e.other_vert(v)
                    for e in v.link_edges
                    if e.is_boundary and e.other_vert(v) not in ring
                ),
                key=lambda v: v.co.z,
            )
        )
    assert ring[3].co.z > 0.044 and ring[6].co.z < 0.04

    def point(x, depth, height):
        v = bm.verts.new((center + sign * x * 0.001, -depth * 0.001, height * 0.001))
        v[origin] = -1
        toe = min(1, max(0, (depth - 302) / 64))
        for name, w in [("foot.", 1 - toe), ("toes.", toe)]:
            if w:
                v[weights][obj.vertex_groups[name + side].index] = w
        return v

    def face(*vs):
        f = bm.faces.new(vs)
        f.smooth = True

    # Six shared boundaries form five sockets. Each branches into a separate
    # rounded digit, with no stacked or overlapping end caps at the root.
    bounds = [-26, -10, 2, 12, 21, 29] if fitted else [-25, -12, -1, 9, 18, 25]
    columns = [
        bounds[i // 2] if i % 2 == 0 else (bounds[i // 2] + bounds[i // 2 + 1]) / 2
        for i in range(11)
    ]

    def root(x):
        return 350 - 0.009 * (x + 8) ** 2 if fitted else 344

    top = [
        point(x, root(x), 40 - 5 * (x / 30) ** 2 if fitted else 42 - 5 * (x / 25) ** 2)
        for x in columns
    ]
    bottom = [
        point(x, root(x), 16 + 4 * (x / 30) ** 2 if fitted else 16 + 3 * (x / 25) ** 2)
        for x in columns
    ]
    outer = top + bottom[::-1]
    # Match the asymmetric 16-edge shoe opening to the 22-edge metatarsal ring.
    target = [0, 1, 2, 5, 8, 9, 10, 11, 11, 12, 12, 13, 16, 19, 20, 21, 22]
    for i, (a, b) in enumerate(zip(target, target[1:])):
        u, v = ring[i], ring[(i + 1) % 16]
        face(u, v, outer[b % 22])
        for k in range(a, b):
            face(u, outer[k], outer[(k + 1) % 22])
    lengths = (24, 23, 21, 18, 14) if fitted else (30, 28, 25, 21, 16)
    profile = (
        (
            (0.14, 1.05),
            (0.34, 1.03),
            (0.48, 1),
            (0.64, 1.04),
            (0.80, 1.01),
            (0.93, 0.79),
            (1, 0.32),
        )
        if fitted
        else ((0.19, 1), (0.52, 0.96), (0.76, 0.88), (0.93, 0.62), (1, 0.27))
    )
    for i, length in enumerate(lengths):
        k = 2 * i
        prev = top[k : k + 3] + bottom[k : k + 3][::-1]
        x = columns[k + 1]
        half = (bounds[i + 1] - bounds[i]) * 0.5
        for t, scale in profile:
            loop = []
            for j in range(6):
                theta = tau * (j - 1) / 6
                if fitted:
                    loop.append(
                        point(
                            x * (1 - 0.045 * t) + sin(theta) * (half + 0.09) * scale,
                            root(x) + t * length,
                            26.3 + t + cos(theta) * (half + 1.15) * scale,
                        )
                    )
                    continue
                loop.append(
                    point(
                        x * (1 - 0.07 * t) + sin(theta) * (half - 0.45) * scale,
                        344 + t * length,
                        29 + cos(theta) * (half + 1.35) * scale,
                    )
                )
            for j in range(6):
                face(prev[j - 1], prev[j], loop[j], loop[j - 1])
            prev = loop
        face(*prev)


def soften(bm):
    origin = bm.verts.layers.int["source_index"]

    # Preserve the original ankle rim and its UV splits.
    for v in bm.verts:
        if v[origin] >= 0:
            continue
        x, y, z = v.co * 1000
        side = 1 if x > 0 else -1
        lateral = (x - (97 if side > 0 else -90)) * side
        if -y < 246 and z < 58:
            # Fuller rear cushion, with a rounded transition into the Achilles.
            v.co.z += 0.001 * max(0, (44 - z) * 0.48) * max(0, (235 + y) / 35)
            if z < 40:
                v.co.y -= 0.005
        if 222 < -y < 297 and z < 56:
            arch = max(0, 1 - abs(-y - 252) / 46)
            v.co.z -= 0.001 * arch * (-2 + 2 * min(1, max(-1, lateral / 18)))
            v.co.x += side * 0.001 * arch
    edges = [e for e in bm.edges if all(v[origin] < 0 for v in e.verts)]
    original = {tuple(v.co): v[origin] for v in bm.verts if v[origin] >= 0}
    bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)
    for v in bm.verts:
        v[origin] = original.get(tuple(v.co), -1)
    assert sum(v[origin] < 0 for v in bm.verts) == 2202
    for step in range(7):
        updates = {}
        for v in bm.verts:
            if v[origin] >= 0:
                continue
            mean = sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(
                v.link_edges
            )
            y = -v.co.y
            factor = 0.58 if y < 0.343 else (0.36 if step < 3 else 0.07)
            updates[v] = v.co.lerp(mean, factor)
        for v, p in updates.items():
            v.co = p
    for f in bm.faces:
        if any(v[origin] < 0 for v in f.verts):
            f.smooth = True


def reshape(obj, fitted=False):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for side in "LR":
        forefoot(bm, obj, side, fitted)
    if fitted:
        soften(bm)
    # Ease the underside of the heel without moving the original shoe collar.
    origin = bm.verts.layers.int["source_index"]
    for _ in range(0 if fitted else 2):
        updates = {}
        for v in bm.verts:
            if v[origin] < 0 and v.co.y > -0.246 and v.co.z < 0.065:
                mean = sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(
                    v.link_edges
                )
                updates[v] = v.co.lerp(mean, 0.32)
        for v, p in updates.items():
            v.co = p
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    assert all(e.is_contiguous for e in bm.edges if min(v.co.z for v in e.verts) < 0.16)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def blend_collar(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for _ in range(5):
        updates = {}
        for v in bm.verts:
            if v.co.z > 0.144 or v.co.y < -0.341 or v.is_boundary:
                continue
            taper = min(1, (0.144 - v.co.z) / 0.035, (0.341 + v.co.y) / 0.02)
            mean = sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(
                v.link_edges
            )
            updates[v] = v.co.lerp(mean, 0.43 * taper)
        for v, p in updates.items():
            v.co = p
    # Round the rear edge of the heel pad without changing the forefoot pitch.
    for v in bm.verts:
        depth = -v.co.y
        if depth < 0.239 and v.co.z < 0.061:
            lift = max(0, (0.224 - depth) / 0.021) * max(0, (0.061 - v.co.z) / 0.022)
            v.co.z += 0.006 * lift * lift
            v.co.y -= 0.002 * lift
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def wrists(obj, bias=0.40):
    g = obj.vertex_groups
    for v in obj.data.vertices:
        x = v.co.x
        if not -0.61 < x < -0.559:
            continue
        hand, twist = g["hand.R"], g["lower_arm_twist.R"]
        w = {t.group: t.weight for t in v.groups}
        if hand.index not in w or twist.index not in w:
            continue
        h, t = w[hand.index], w[twist.index]
        delta = bias * h * t * min(1, (-x - 0.559) / 0.009)
        hand.add([v.index], h + delta, "REPLACE")
        twist.add([v.index], t - delta, "REPLACE")


def create():
    version = "v24.42" if "--fit" in sys.argv else "v24.32"
    path = master(version)
    if path.exists():
        raise FileExistsError(path)
    bpy.ops.wm.open_mainfile(filepath=str(master("v24.31")), load_ui=False)
    feet = bpy.data.objects[FEET]
    reshape(feet, version == "v24.42")
    if version == "v24.42":
        blend_collar(feet)
    assert contacts(feet) == (0, 0), contacts(feet)
    wrists(bpy.data.objects[HANDS])
    bpy.context.scene["authoring_version"] = version[1:]
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


if __name__ == "__main__":
    mode = sys.argv[-1]
    {
        "create": create,
        "candidate": lambda: export("v24.42" if "--fit" in sys.argv else "v24.32"),
    }[mode]()
