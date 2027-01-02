"""V34. Rebalance painted surfaces in place, without changing a mesh or atlas."""

import bpy

import whale_finish

# The light + fill sum is kept constant. Rendering the two together unlit
# should reproduce the same paint in the V33 and V34 turntables.
# Lit fraction, roughness, weave, metallic, sheen, anisotropy, specular.
FINISH = {
    "Material_hair":        (.36, .77, 0., 0., None, .34, .24),
    "Material_upper_body":  (.62, .98, .27, .04, .42, None, .24),
    "Material_lower_body":  (.52, .98, .24, .04, .48, None, .24),
    "Material_accessories": (.51, .93, .30, .09, .58, None, .32),
    "WhalePearlTrim":       (None, .49, None, .22, None, None, None),
    "Whale satin lining":   (None, .94, None, 0., None, None, None),
}
LABELS = (*whale_finish.LABELS, "Metallic", "Sheen multiplier", "Hair anisotropy", "Specular factor")
SPECULAR = "KHR_materials_specular"


def fit():
    for name, values in FINISH.items():
        mat = bpy.data.materials[name]
        for key, value in zip(LABELS, values):
            if value is not None:
                mat[key] = value
                mat.id_properties_ui(key).update(min=0., max=1.)
        mat.roughness, mat.metallic = values[1], values[3]


def bake(src):
    assert src.extras["whaleLighting"] == 1
    materials = {m["name"]: m for m in src.doc["materials"]}
    # Optional on PICO. Readers without this lobe still see our roughness,
    # metal, normal scale and base/emission split.
    if SPECULAR not in src.doc["extensionsUsed"]:
        src.doc["extensionsUsed"].append(SPECULAR)
    for name, defaults in FINISH.items():
        master = bpy.data.materials[name]
        settings = [master[key] if default is not None else None
                    for key, default in zip(LABELS, defaults)]
        assert all(v is None or 0. <= v <= 1. for v in settings), name
        lit, rough, weave, metal, sheen, strand, specular = settings
        m = materials[name]
        pbr = m["pbrMetallicRoughness"]
        pbr.update(roughnessFactor=rough, metallicFactor=metal)
        if lit is not None:
            m["extensions"][SPECULAR] = {"specularFactor": specular}
            assert pbr["baseColorTexture"] == m["emissiveTexture"], name
            base = pbr["baseColorFactor"]
            paint = [a+b for a, b in zip(base, m["emissiveFactor"])]
            pbr["baseColorFactor"] = [*(v*lit for v in paint), base[3]]
            m["emissiveFactor"] = [v*(1-lit) for v in paint]
            if name == "Material_hair":
                m["extensions"]["KHR_materials_anisotropy"]["anisotropyStrength"] = strand
            else:
                m["normalTexture"]["scale"] = weave
                m["extensions"]["KHR_materials_sheen"].update(
                    sheenColorFactor=[sheen*c for c in (.085, .095, .14)],
                    sheenRoughnessFactor=.88)
        # Isolate this response from old assets and from the eye/fringe atlas.
        m.setdefault("extras", {})["whaleFinish"] = 34


def verify():
    edited = {m.name for m in bpy.data.materials if m.get("whaleFinish") == 34}
    assert edited == FINISH.keys(), edited
    for name in edited:
        nodes = bpy.data.materials[name].node_tree.nodes
        bsdf = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
        if FINISH[name][4]:
            assert bsdf.inputs["Normal"].is_linked and bsdf.inputs["Roughness"].is_linked, name
        if FINISH[name][0] is not None:
            assert bsdf.inputs["Emission Color"].is_linked, name
        else:
            assert bsdf.inputs["Base Color"].is_linked, name
    return dict(finish34Materials=len(edited))
