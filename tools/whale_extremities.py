"""V24.3. Local hand/ankle subdivision and an editable shoe-interior foot study."""
from collections import defaultdict
from math import cos, sin, tau
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_limbs import Portrait, FORMATS, master

PARTS = {3:"V24.3 Hands",4:"V24.3 Ankles"}


def refined(src, part_id):
    part = src.parts[part_id]
    arrays = {name:src.read(idx,FORMATS[name]) for name,idx in part["attributes"].items()}
    positions = arrays["POSITION"]
    count = len(positions)
    ids = [i for i, in src.read(part["indices"],"H")]
    tris = [ids[i:i+3] for i in range(0,len(ids),3)]
    edges = defaultdict(int)
    for a,b,c in tris:
        for u,v in ((a,b),(b,c),(c,a)):
            edges[tuple(sorted((u,v)))] += 1
    splits = {}
    for (a,b),uses in edges.items():
        if uses != 2:
            continue  # keep UV seams and open boundaries fixed
        p,q = Vector(positions[a]),Vector(positions[b])
        if part_id==3:
            if min(abs(p.x),abs(q.x)) < .558 or (q-p).length < .006:
                continue
        elif min(p.y,q.y)<.115 or max(p.y,q.y)>.225:
            continue
        na,nb = (Vector(arrays["NORMAL"][k]) for k in (a,b))
        if na.dot(nb)<.5:
            continue
        n = (na+nb).normalized()
        # Project towards the endpoint tangent planes with a small curvature limit.
        offset = max(-.00035,min(.00035,(q-p).dot(nb-na)/8))
        mid = (p+q)*.5+n*offset
        splits[a,b] = len(positions)
        positions.append(tuple(mid))
        arrays["NORMAL"].append(tuple(n))
        for field in ("TEXCOORD_0","COLOR_0"):
            if field in arrays:
                value = [(s+t)*.5 for s,t in zip(arrays[field][a],arrays[field][b])]
                arrays[field].append(tuple(round(c) for c in value) if field=="COLOR_0" else tuple(value))
        influences = defaultdict(float)
        for v in (a,b):
            for j,w in zip(arrays["JOINTS_0"][v],arrays["WEIGHTS_0"][v]):
                if w>0:
                    influences[j] += w
        pairs = sorted(influences.items(),key=lambda kv:-kv[1])[:4]
        pairs += [(0,0)]*(4-len(pairs))
        total = sum(w for _,w in pairs)
        arrays["JOINTS_0"].append(tuple(j for j,_ in pairs))
        arrays["WEIGHTS_0"].append(tuple(w/total for _,w in pairs))
    faces = []
    for a,b,c in tris:
        for _ in range(3):
            ab,bc,ca = [splits.get(tuple(sorted(e))) for e in ((a,b),(b,c),(c,a))]
            if ab is None and bc is None and ca is None:
                faces.append((a,b,c))
            elif ab and bc and ca:
                faces.extend([(a,ab,ca),(b,bc,ab),(c,ca,bc),(ab,bc,ca)])
            elif ab and not bc and not ca:
                faces.extend([(a,ab,c),(ab,b,c)])
            elif ab and bc and not ca:
                faces.extend([(a,ab,c),(ab,b,bc),(ab,bc,c)])
            else:
                a,b,c = b,c,a
                continue
            break
    assert len(faces)==len(tris)+2*len(splits) and splits
    return arrays, faces, count


def make_study(name, positions, faces, rig, weights):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(positions,[],faces)
    mesh.update()
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.modifiers.new("Limb rig","ARMATURE").object = rig
    for i,row in enumerate(weights):
        for joint,w in row:
            if w>0:
                g = obj.vertex_groups.get(joint) or obj.vertex_groups.new(name=joint)
                g.add([i],w,"REPLACE")
    for f in mesh.polygons:
        f.use_smooth = True
    obj.hide_render=True
    obj.hide_set(True)
    return obj


def foot_study(base):
    # Loft the 18 open edges on each ankle into a rounded last with an arch.
    # The closed shoes already cover these surfaces in the runtime asset.
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(base.data)
    for sign,side in ((1,"L"),(-1,"R")):
        edges = [e for e in bm.edges if e.is_boundary and all(v.co.x*sign>0 and v.co.z<.15 for v in e.verts)]
        assert len(edges)==18
        start = max({v for e in edges for v in e.verts},key=lambda v:v.co.y)
        ring = [start]
        for _ in range(17):
            neighbors = [e.other_vert(ring[-1]) for e in ring[-1].link_edges
                         if e in edges and e.other_vert(ring[-1]) not in ring]
            ring.append(max(neighbors,key=lambda v:v.co.x))
        assert bm.edges.get((ring[0],ring[-1])) in edges
        coords = [v.co.copy() for v in ring]
        groups = [[(base.vertex_groups[g.group].name,g.weight)
                   for g in base.data.vertices[v.index].groups] for v in ring]
        faces = []
        cx = sum(p.x for p in coords)/18
        for row,(rx,ry,cy,z) in enumerate([
            (.032,.081,-.264,.045),(.035,.087,-.267,.029),
            (.032,.083,-.267,.017),(.023,.067,-.267,.014)],1):
            for k in range(18):
                t = tau*k/18
                arch = max(0,-sign*sin(t))**2
                p = Vector((cx+rx*sin(t),cy+ry*cos(t),z+.009*arch))
                if row==1:
                    p = coords[k].lerp(p,.62)
                coords.append(p)
                toe = min(1,max(0,(-p.y-.292)/.06))
                groups.append([("foot."+side,1-toe),("toes."+side,toe)])
                a,b = (row-1)*18+k,(row-1)*18+(k+1)%18
                faces.append((a,b,b+18,a+18))
        for k in range(8):
            faces.append((72+k,73+k,72+16-k,72+17-k))

        obj = make_study("V24.3 Foot."+side,coords,faces,base.find_armature(),groups)
        test = bmesh.new()
        test.from_mesh(obj.data)
        assert sum(e.is_boundary for e in test.edges)==18
        assert all(e.is_boundary or e.is_contiguous for e in test.edges)
        test.free()
    bm.free()


def round_thumbs(obj):
    # Both thumb tips ended in a point along the outward diagonal.
    # Apply the same smooth displacement to coincident UV splits.
    obj.shape_key_add(name="Basis")
    key = obj.shape_key_add(name="V24.3 Thumb pads",from_mix=False)
    for v in key.data:
        p = v.co
        if abs(p.x)>.675 and p.y<-.280 and p.z<1.27:
            d = max(0,abs(p.x)-p.y-.985)
            pull = .0019*(d/.010)**2
            p.x -= pull if p.x>0 else -pull
            p.y += pull
    key.value = 1


def create():
    path = master("v24.3")
    if path.exists():
        raise FileExistsError(path)
    src = Portrait("v24.2b")
    bpy.ops.wm.open_mainfile(filepath=str(master("v24.2b")),load_ui=False)
    body = bpy.data.objects["Body"]
    for part_id,name in PARTS.items():
        arrays,faces,_ = refined(src,part_id)
        weights = [[(body.vertex_groups[j].name,w) for j,w in zip(ids,ws)]
                   for ids,ws in zip(arrays["JOINTS_0"],arrays["WEIGHTS_0"])]
        obj = make_study(name,[(x,-z,y) for x,y,z in arrays["POSITION"]],faces,body.find_armature(),weights)
        if part_id==3:
            round_thumbs(obj)
    foot_study(bpy.data.objects["V24.1 Body foundation"])
    scene = bpy.context.scene
    scene["authoring_version"]="24.3"
    scene["parent_digest"]=src.digest
    path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


def export():
    src = Portrait("v24.2b")
    bpy.ops.wm.open_mainfile(filepath=str(master("v24.3")),load_ui=False)
    assert bpy.context.scene["parent_digest"]==src.digest
    report = {}
    for part_id,name in PARTS.items():
        arrays,faces,count = refined(src,part_id)
        mesh = bpy.data.objects[name].data
        assert len(mesh.vertices)==len(arrays["POSITION"])
        assert [tuple(f.vertices) for f in mesh.polygons]==faces
        for i,v in enumerate(mesh.vertices):
            x,y,z = v.co
            if i<count:
                assert (Vector((x,z,-y))-Vector(arrays["POSITION"][i])).length<1e-6
            else:
                arrays["POSITION"][i]=(x,z,-y)
        if part_id==3:
            basis, pads = mesh.shape_keys.key_blocks
            weight = 0 if pads.mute else pads.value
            for i,(before,after) in enumerate(zip(basis.data,pads.data)):
                delta = (after.co-before.co)*weight
                if delta.length < 1e-9:
                    continue
                x,y,z = arrays["POSITION"][i]
                arrays["POSITION"][i] = (x+delta.x,y+delta.z,z-delta.y)
                # Inverse transpose of the diagonal compression.
                axis = Vector((1 if x>0 else -1,0,1))
                n = Vector(arrays["NORMAL"][i])
                k = .0038*max(0,abs(x)+z-.985)*weight/.010**2
                assert 2*k < 1
                arrays["NORMAL"][i] = tuple((n+axis*(k*n.dot(axis)/(1-2*k))).normalized())
        part = src.parts[part_id]
        for field,idx in part["attributes"].items():
            src.replace(idx,FORMATS[field],arrays[field])
        src.replace(part["indices"],"H",[(i,) for f in faces for i in f])
        report[name] = dict(added=len(mesh.vertices)-count,triangles=len(faces))
    src.save("v24.3",report)


if __name__=="__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    {"create":create,"candidate":export}[mode]()
