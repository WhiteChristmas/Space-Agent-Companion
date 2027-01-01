"""V24.31 wrist weights and welded Blender foot studies."""
from collections import defaultdict
from pathlib import Path
import sys

import bmesh
import bpy
sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_limbs import FORMATS, Portrait, master

from mathutils.bvhtree import BVHTree
from mathutils import Vector, Matrix
from math import radians
# distances along foot, half-widths, height in mm from heel through arch to toe
SECTIONS = [
    [(194,0,88),(204,14,85),(224,15,78),(249,17,67),(270,19,55),
     (293,21,46),(318,26,41),(337,23,36),(351,16,39),(358,0,42)],
    [(195,0,63),(204,19,63),(223,20,62),(248,21,56),(268,24,47),
     (294,29,37),(323,31,31),(346,28,29),(363,19,31),(371,0,34)],
    [(198,0,43),(205,18,43),(222,19,47),(248,20,51),(269,22,42),
     (295,28,26),(325,30,21),(347,27,21),(365,18,23),(375,0,26)],
    [(203,0,30),(208,14,30),(224,16,43),(248,17,48),(269,19,39),
     (295,24,20),(324,25,15),(345,22,14),(360,14,15),(369,0,17)],
]
def build(side):
    foot=bpy.data.objects["V24.3 Foot."+side]
    coords=[v.co.copy() for v in list(foot.data.vertices)[:18]]
    for k,p in enumerate(coords):
        j = min(k,18-k)
        cx = .097 if side=="L" else -.090
        p.x += (cx-p.x)*[0,.38,.42,.39,.41,.4,.15,0,0,0][j]
        p.y -= [.012,.006,0,0,0,0,0,0,0,0][j]
    faces=[]
    for r,row in enumerate(SECTIONS,1):
        for k in range(18):
            y,x,z=row[min(k,18-k)]
            cx=97 if side=="L" else -90
            if y>320:
                cx += (-1 if side=="L" else 1)*min(6,(y-320)*.13)
            coords.append(Vector((cx+(x if k<=9 else -x),-y,z))*.001)
            a=(r-1)*18+k
            b=(r-1)*18+(k+1)%18
            faces.append((a,b,b+18,a+18))
    for k in range(8):
        faces.append((72+k,73+k,88-k,89-k))
    return coords,faces


FEET = "V24.31 Joined feet"
HANDS = "V24.31 Hands"


def attach():
    base = bpy.data.objects["V24.3 Ankles"]
    obj = base.copy()
    obj.name = FEET
    obj.data = base.data.copy()
    bpy.context.scene.collection.objects.link(obj)
    obj.hide_set(True)
    obj.hide_render = True
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00001)
    weights = bm.verts.layers.deform.verify()
    origin = bm.verts.layers.int.new("source_index")
    for v in bm.verts:
        src = min(mesh.vertices, key=lambda p:(p.co-v.co).length_squared)
        assert (src.co-v.co).length<.00001
        v[origin] = src.index
    for side in "LR":
        old = bpy.data.objects["V24.3 Foot."+side].data.vertices
        coords, faces = build(side)
        ring = [min(bm.verts,key=lambda v:(v.co-old[k].co).length) for k in range(18)]
        assert all((v.co-old[k].co).length < .00001 for k,v in enumerate(ring))
        assert all(bm.edges.get((a,b)).is_boundary for a,b in zip(ring,ring[1:]+ring[:1]))
        for v in bm.verts:
            p = v.co
            if (p.x>0) != (side=="L") or p.z>=.145 or v in ring:
                continue
            cx = .097 if side=="L" else -.09
            t = min(1,(.145-p.z)/.045)
            p.x += (cx-p.x)*t*.34
            if p.y<-.28:
                t = min(1,(-p.y-.28)/.028)
                p.z -= max(0,p.z-.043)*t*.81
        for v,p in zip(ring,coords):
            v.co = p
        verts = ring.copy()
        for p in coords[18:]:
            v = bm.verts.new(p)
            v[origin] = -1
            verts.append(v)
            toe = min(1,max(0,(-p.y-.302)/.064))
            shin = max(0, (p.z-.063)*10)*min(1,max(0,(p.y+.264)/.055))
            for name,w in [("foot.",1-toe-shin),("toes.",toe),("lower_leg.",shin)]:
                if w>0:
                    v[weights][obj.vertex_groups[name+side].index] = w
        for face in faces:
            f = bm.faces.new([verts[i] for i in face])
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    assert all(e.is_contiguous for e in bm.edges if min(v.co.z for v in e.verts)<.16)
    bm.to_mesh(mesh)
    mesh.update()
    bm.free()
    return obj


def contacts(obj):
    shoe = bpy.data.objects["Body"].data
    hull = BVHTree.FromPolygons([v.co for v in shoe.vertices],
            [p.vertices[:] for p in shoe.polygons if p.material_index==1])
    mesh = obj.data
    faces = [p.vertices[:] for p in mesh.polygons if min(mesh.vertices[i].co.z for i in p.vertices)<.16]
    layer = BVHTree.FromPolygons([v.co for v in mesh.vertices],faces)
    hits = layer.overlap(hull)
    self_hits = [(a,b) for a,b in layer.overlap(layer) if not set(faces[a])&set(faces[b])]
    return len(hits),len(self_hits)//2

def weight_map(obj, v):
    return {obj.vertex_groups[g.group].name:g.weight for g in v.groups if g.weight>0}


def hands():
    old = bpy.data.objects["V24.3 Hands"]
    obj = old.copy()
    obj.name = HANDS
    obj.data = old.data.copy()
    bpy.context.scene.collection.objects.link(obj)
    obj.hide_set(True)
    obj.hide_render = True
    mesh = obj.data
    rig = obj.find_armature()
    neighbors = defaultdict(set)
    def key(v):
        return tuple(round(c,6) for c in v.co)
    for edge in mesh.edges:
        a,b = (mesh.vertices[i] for i in edge.vertices)
        neighbors[key(a)].add(b.index)
        neighbors[key(b)].add(a.index)
    source = [weight_map(obj,v) for v in mesh.vertices]
    for v in mesh.vertices:
        side = "L" if v.co.x>0 else "R"
        hand = "hand."+side
        twist = "lower_arm_twist."+side
        x = abs(v.co.x)
        before = source[v.index]
        if .559<x<.610 and hand in before and (twist in before or len(before)==1):
            # Respect the 8.8 mm difference between left and right wrist pivots.
            center = abs(rig.data.bones[hand].head_local.x)
            t = max(0,min(1,.5+(x-center)/(.051 if side=='L' else .049)))
            blend = t
            mass = before[hand]+before.get(twist,0)
            value = .78*before[hand]+.22*blend*mass
            obj.vertex_groups[hand].add([v.index],value,"REPLACE")
            if twist in before or mass>value:
                obj.vertex_groups[twist].add([v.index],mass-value,"REPLACE")
        elif .63<x<.70 and hand in before and any("proximal" in g for g in before):
            # Smooth only across the same finger's influence set, never across webbing.
            adj = [source[i] for i in neighbors[key(v)] if source[i].keys()==before.keys()]
            if adj and len(adj)==len(neighbors[key(v)]):
                for name,w in before.items():
                    value = .55*w+.45*sum(a[name] for a in adj)/len(adj)
                    obj.vertex_groups[name].add([v.index],value,"REPLACE")
    return obj


# Isolate a bend at the hand pivot with the forearm held stationary.
# Record min/max deformed edge ratios on the original wrist strip.
from mathutils import Vector, Matrix
from math import radians
def wrist_test(obj,side,angle):
    rig=obj.find_armature()
    pivot=rig.data.bones["hand."+side].head_local
    rot=Matrix.Rotation(radians(angle),3,'Y')
    g=obj.vertex_groups["hand."+side].index
    data=obj.data
    ws=[next((a.weight for a in v.groups if a.group==g),0) for v in data.vertices]
    bent=[v.co.lerp(pivot+rot@(v.co-pivot),ws[v.index]) for v in data.vertices]
    lengths=[]
    for e in data.edges:
        a,b=e.vertices
        if not all(.56<abs(data.vertices[k].co.x)<.61 and ws[k]>.001 for k in (a,b)):
            continue
        l=(data.vertices[a].co-data.vertices[b].co).length
        if l>.0001: lengths.append((bent[a]-bent[b]).length/l)
    return [round(min(lengths),4),round(max(lengths),4)]


def create():
    path = master("v24.31")
    if path.exists():
        raise FileExistsError(path)
    bpy.ops.wm.open_mainfile(filepath=str(master("v24.3")),load_ui=False)
    obj = attach()
    assert contacts(obj)==(0,0)
    hands()
    scene = bpy.context.scene
    scene["authoring_version"]="24.31"
    scene["parent_digest"]=Portrait("v24.3").digest
    path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


def export(version="v24.31"):
    src = Portrait("v24.3")
    bpy.ops.wm.open_mainfile(filepath=str(master(version)),load_ui=False)
    assert bpy.context.scene["authoring_version"]==version[1:]
    assert bpy.context.scene["parent_digest"]==src.digest
    feet = bpy.data.objects[FEET]
    assert contacts(feet)==(0,0)
    names = [src.doc["nodes"][n]["name"] for n in src.doc["skins"][0]["joints"]]

    def influence(obj, v):
        row = [(names.index(name),w) for name,w in weight_map(obj,v).items()]
        assert len(row)<=4 and abs(sum(w for _,w in row)-1)<1e-5
        row.extend([(0,0)]*(4-len(row)))
        return tuple(j for j,_ in row),tuple(w for _,w in row)

    hand = bpy.data.objects[HANDS]
    old = bpy.data.objects["V24.3 Hands"]
    attr = src.parts[3]["attributes"]
    joints = src.read(attr["JOINTS_0"],"4B")
    weights = src.read(attr["WEIGHTS_0"],"4f")
    assert len(hand.data.vertices)==len(joints)
    changes = 0
    for v in hand.data.vertices:
        if weight_map(old,old.data.vertices[v.index])!=weight_map(hand,v):
            joints[v.index],weights[v.index]=influence(hand,v)
            changes += 1
    src.replace(attr["JOINTS_0"],"4B",joints)
    src.replace(attr["WEIGHTS_0"],"4f",weights)
    part = src.parts[4]
    attr = part["attributes"]
    arrays = {a:src.read(i,FORMATS[a]) for a,i in attr.items()}
    points = arrays["POSITION"]
    count = len(points)
    ix = src.read(part["indices"],"H")
    mesh = feet.data
    ids = [a.value for a in mesh.attributes["source_index"].data]
    new = {i for i,k in enumerate(ids) if k<0}
    assert len(new)=={"v24.31":144,"v24.32":452,"v24.42":2202}[version]
    for v in mesh.vertices:
        i = ids[v.index]
        x,y,z = v.co
        nx,ny,nz = v.normal
        if i<0:
            ids[v.index]=len(points)
            points.append((x,z,-y))
            arrays["NORMAL"].append((nx,nz,-ny))
            js,ws = influence(feet,v)
            arrays["JOINTS_0"].append(js)
            arrays["WEIGHTS_0"].append(ws)
            arrays["TEXCOORD_0"].append((.25 if x>0 else .75,1-z/1.04))
        elif z<.145:
            points[i]=(x,z,-y)
            arrays["NORMAL"][i]=(nx,nz,-ny)
    assert all(ids[i] in range(count) for i in range(len(ids)) if i not in new)
    # Blender welded coincident UV splits. Move every duplicate in the GLB,
    # not only the representative that retained its source_index.
    base = bpy.data.objects["V24.3 Ankles"].data
    refs = [i for i in ids if 0<=i<count and base.vertices[i].co.z<.16]
    canonical = list(range(len(points)))
    for v in base.vertices:
        if v.co.z>=.145 or v.index in refs:
            continue
        i = min(refs, key=lambda i:(v.co-base.vertices[i].co).length_squared)
        assert (v.co-base.vertices[i].co).length < .00001
        canonical[v.index] = i
        points[v.index] = points[i]
        arrays["NORMAL"][v.index] = arrays["NORMAL"][i]
        for field in ("WEIGHTS_0","JOINTS_0"):
            arrays[field][v.index] = arrays[field][i]
    mesh.calc_loop_triangles()
    oriented = set()
    for tri in mesh.loop_triangles:
        a,b,c = (ids[v] for v in tri.vertices)
        if new.intersection(tri.vertices):
            ix.extend([(a,),(b,),(c,)])
        elif max(points[i][1] for i in (a,b,c))<.145:
            oriented.update(((a,b,c),(b,c,a),(c,a,b)))
    for k in range(0,1403*3,3):
        a,b,c = (canonical[i] for i, in ix[k:k+3])
        if (a,c,b) in oriented:
            ix[k+1],ix[k+2] = ix[k+2],ix[k+1]
    # Each welded sole and ankle edge must have two opposite uses after export.
    edges = defaultdict(list)
    for k in range(0,len(ix),3):
        a,b,c = (canonical[i] for i, in ix[k:k+3])
        for u,v in ((a,b),(b,c),(c,a)):
            if min(points[u][1],points[v][1])<.125:
                edges[min(u,v),max(u,v)].append(u<v)
    assert all(sorted(w)==[False,True] for w in edges.values())
    # Both foot patches have 18 boundary vertices. Triangulating each disk
    # adds two faces per interior vertex plus boundary size minus two.
    assert len(ix)==(1403+2*len(new)+32)*3
    for a,i in attr.items():
        src.replace(i,FORMATS[a],arrays[a])
    src.replace(part["indices"],"H",ix)
    report = dict(newFootVertices=len(new),reweighted=changes,closedEdges=len(edges))
    for side in "LR":
        def peak(obj):
            g = obj.vertex_groups["hand."+side].index
            ws = [next((a.weight for a in v.groups if a.group==g),0) for v in obj.data.vertices]
            return max(abs(ws[a]-ws[b]) for edge in obj.data.edges for a,b in [edge.vertices]
                       if all(.56<abs(obj.data.vertices[i].co.x)<.61 for i in (a,b)))
        before,after = peak(old),peak(hand)
        assert after < before
        report["wrist"+side] = [round(before,4),round(after,4)]
        for angle in (-40,40):
            a,b = [wrist_test(obj,side,angle) for obj in (old,hand)]
            assert b[0]>=a[0] and b[1]<=a[1]
            report[f"bend{side}{angle}"] = [a,b]
    src.save(version,report)


if __name__=="__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    {"create":create,"candidate":export}[mode]()
