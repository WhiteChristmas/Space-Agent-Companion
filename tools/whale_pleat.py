"""V24.58. Open the compressed front pleat and support the apron in seiza."""

import bpy
from mathutils import Vector
import numpy as np

from whale_drape import contact_query, imported_skirt, sculpt, smooth

# V23 outer vertices, in Blender millimetres. Matched displacement across
# the two sides of the fold, including the UV splits and lining copies.
FOLD_MM = {
    314: (-0.03, -0.05, 0.01),
    318: (0.37, 0.62, -0.19),
    321: (0.48, 0.74, -0.19),
    322: (-0.43, -0.73, 0.24),
    323: (0.37, 0.65, -0.29),
    325: (-0.19, -0.32, 0.07),
    8424: (0.11, 0.21, -0.07),
    8426: (-0.47, -0.44, 0.05),
    8438: (-0.01, -0.01, 0.00),
    8452: (-0.07, -0.12, 0.18),
    8454: (-0.13, -0.18, 0.11),
    8464: (0.06, 0.09, -0.03),
}
OUTER = 8589
INNER = 1442


def origins(rest, anchors):
    assert len(rest) == OUTER + len(anchors) and len(anchors) == 2357
    assert len(set(anchors[:INNER])) == INNER
    # The last 48 vertices of the outer mesh are V23 seam duplicates.
    ids = np.arange(len(rest))
    ids[OUTER:] = anchors
    for i in range(8541, OUTER):
        matches = np.flatnonzero((rest[:8541] == rest[i]).all(axis=1))
        assert len(matches) == 1, ("seam", i)
        ids[i] = matches[0]
    return ids


def fit(anchors):
    meshes = [bpy.data.objects[name].data for name in ("Outer skirt", "Lining")]
    assert len(meshes[0].vertices) == OUTER
    rest = np.array([v.co[:] for mesh in meshes for v in mesh.vertices])
    ids = origins(rest, anchors)
    assert set(FOLD_MM).issubset(anchors[:INNER])
    for mesh, sources in zip(meshes, (ids[:OUTER], ids[OUTER:])):
        for vertex, index in zip(mesh.vertices, sources):
            if index in FOLD_MM:
                move = Vector(FOLD_MM[index]) / 1000
                vertex.co += move
                for key in mesh.shape_keys.key_blocks:
                    key.data[vertex.index].co += move
        mesh.update()

    def support(points):
        x, y, z = points.T
        # Keep the lace, apron, fingers and ground contact unchanged.
        weight = np.isin(ids, anchors[:INNER]) * (1 - smooth((abs(x) - 0.095) / 0.075))
        weight *= smooth((-y - 0.52) / 0.126) * (1 - smooth((-y - 0.73) / 0.12))
        weight *= smooth((z - 0.14) / 0.08)
        result = points.copy()
        result[:, 2] += 0.0165 * weight
        result[:, 1] -= 0.003 * weight * smooth((-y - 0.62) / 0.11)
        print("Apron support vertices", np.count_nonzero(weight))
        return result

    sculpt(support)


def apron_gap(scene):
    """Side-view rays through the dressed silhouette along the front knee slope."""
    graph = bpy.context.evaluated_depsgraph_get()
    misses = total = 0
    for y in range(590, 721, 2):
        lower = 242 + (720 - y) // 3
        for z in range(lower, lower + 32):
            total += 1
            if not scene.ray_cast(graph, (2, -y / 1000, z / 1000), (-1, 0, 0))[0]:
                misses += 1
    return dict(rays=total, misses=misses)


def verify(anchors):
    scene = bpy.context.scene
    obj = imported_skirt()
    assert obj.find_armature().animation_data.action.name == "sitSeiza"
    rest = np.array([v.co[:] for v in obj.data.vertices])
    ids = origins(rest, anchors)
    triangles = np.array([p.vertices[:] for p in obj.data.polygons])
    # Exclude lace, bindings and apron. These are two distinct surfaces
    # with opposite winding. Test self-intersections separately on each.
    outer = triangles[(triangles < OUTER).all(1) & np.isin(ids[triangles], anchors[:INNER]).all(1)]
    inner = triangles[((triangles >= OUTER) & (triangles < OUTER + INNER)).all(1)]
    assert len(outer) == len(inner) == 2695
    tests = []
    for layer, faces in (("outer", outer), ("lining", inner)):
        vertices, local = np.unique(faces, return_inverse=True)
        _, query = contact_query(rest[vertices], local.reshape(-1, 3))
        tests.append((layer, vertices, query))
    coords = np.empty(len(rest) * 3, dtype=np.float32)
    for half in range(481):
        scene.frame_set(half // 2, subframe=(half % 2) * 0.5)
        mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        mesh.vertices.foreach_get("co", coords)
        for layer, vertices, query in tests:
            hits = query(coords.reshape(-1, 3)[vertices])
            assert not hits, ("sitSeiza", half / 2, layer, sorted(hits)[:3])
    scene.frame_set(120)
    gap = apron_gap(scene)
    assert gap["misses"] <= 32, ("apron clearance", gap)
    return dict(samples=481, outerSelfHits=0, liningSelfHits=0, apron=gap)
