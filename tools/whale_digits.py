"""V24.32: toe topology, heel contour and wrist skinning."""
import sys
from math import cos, sin, tau
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from whale_limbs import master, Portrait
from whale_joints import FEET, HANDS, contacts, export, wrist_test


def forefoot(bm, obj, side):
    sign = 1 if side=="L" else -1
    center = .093 if sign==1 else -.086
    cut = {f for f in bm.faces if any(v.co.x*sign>0 and v.co.y<-.340 and v.co.z<.09 for v in f.verts)}
    origin = bm.verts.layers.int["source_index"]
    weights = bm.verts.layers.deform.active
    assert all(any(v[origin]<0 for v in f.verts) for f in cut)
    bmesh.ops.delete(bm,geom=list(cut),context="FACES")
    rim = {v for v in bm.verts if v.is_boundary and v.co.x*sign>0 and v.co.z<.09}
    assert len(rim)==16
    # Follow the old collar from the inside edge across the instep.
    start = min(rim,key=lambda v:(v.co-Vector((center-sign*.021,-.337,.036))).length)
    ring = [start]
    while len(ring)<16:
        v = ring[-1]
        ring.append(max((e.other_vert(v) for e in v.link_edges if e.is_boundary and e.other_vert(v) not in ring),
                        key=lambda v:v.co.z))
    assert ring[3].co.z>.044 and ring[6].co.z<.04

    def point(x,depth,height):
        v = bm.verts.new((center+sign*x*.001,-depth*.001,height*.001))
        v[origin]=-1
        toe = min(1,max(0,(depth-302)/64))
        for name,w in [("foot.",1-toe),("toes.",toe)]:
            if w:
                v[weights][obj.vertex_groups[name+side].index]=w
        return v

    def face(*vs):
        f = bm.faces.new(vs)
        f.smooth=True

    # Six shared boundaries form five sockets. Each branches into a separate
    # rounded digit, with no stacked or overlapping end caps at the root.
    bounds = [-25,-12,-1,9,18,25]
    columns = [bounds[i//2] if i%2==0 else (bounds[i//2]+bounds[i//2+1])/2 for i in range(11)]
    top = [point(x,344,42-5*(x/25)**2) for x in columns]
    bottom = [point(x,344,16+3*(x/25)**2) for x in columns]
    outer = top+bottom[::-1]
    # Match the asymmetric 16-edge shoe opening to the 22-edge metatarsal ring.
    target = [0,1,2,5,8,9,10,11,11,12,12,13,16,19,20,21,22]
    for i,(a,b) in enumerate(zip(target,target[1:])):
        u,v = ring[i],ring[(i+1)%16]
        face(u,v,outer[b%22])
        for k in range(a,b):
            face(u,outer[k],outer[(k+1)%22])
    for i,length in enumerate((30,28,25,21,16)):
        k = 2*i
        prev = top[k:k+3]+bottom[k:k+3][::-1]
        x = columns[k+1]
        half = (bounds[i+1]-bounds[i])*.5
        for t,scale in ((.19,1),(.52,.96),(.76,.88),(.93,.62),(1,.27)):
            loop = []
            for j in range(6):
                theta = tau*(j-1)/6
                loop.append(point(x*(1-.07*t)+sin(theta)*(half-.45)*scale,
                                  344+t*length,29+cos(theta)*(half+1.35)*scale))
            for j in range(6):
                face(prev[j-1],prev[j],loop[j],loop[j-1])
            prev=loop
        face(*prev)


def reshape(obj):
    bm=bmesh.new()
    bm.from_mesh(obj.data)
    for side in "LR":
        forefoot(bm,obj,side)
    # Ease the underside of the heel without moving the original shoe collar.
    origin=bm.verts.layers.int["source_index"]
    for _ in range(2):
        updates={}
        for v in bm.verts:
            if v[origin]<0 and v.co.y>-.246 and v.co.z<.065:
                mean=sum((e.other_vert(v).co for e in v.link_edges),Vector())/len(v.link_edges)
                updates[v]=v.co.lerp(mean,.32)
        for v,p in updates.items():
            v.co=p
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    assert all(e.is_contiguous for e in bm.edges if min(v.co.z for v in e.verts)<.16)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def wrists(obj, bias=.40):
    g=obj.vertex_groups
    for v in obj.data.vertices:
        x=v.co.x
        if not -.61<x<-.559:
            continue
        hand,twist=g["hand.R"],g["lower_arm_twist.R"]
        w={t.group:t.weight for t in v.groups}
        if hand.index not in w or twist.index not in w:
            continue
        h,t=w[hand.index],w[twist.index]
        delta=bias*h*t*min(1,(-x-.559)/.009)
        hand.add([v.index],h+delta,"REPLACE")
        twist.add([v.index],t-delta,"REPLACE")


def create():
    path=master("v24.32")
    if path.exists():
        raise FileExistsError(path)
    bpy.ops.wm.open_mainfile(filepath=str(master("v24.31")),load_ui=False)
    feet=bpy.data.objects[FEET]
    reshape(feet)
    assert contacts(feet)==(0,0),contacts(feet)
    wrists(bpy.data.objects[HANDS])
    bpy.context.scene["authoring_version"]="24.32"
    path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


if __name__=="__main__":
    mode, = sys.argv[sys.argv.index("--")+1:]
    {"create":create,"candidate":lambda:export("v24.32")}[mode]()
