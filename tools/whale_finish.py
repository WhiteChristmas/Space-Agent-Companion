"""Editable Blender lighting controls for the whale's painted textures."""

import bpy

# Each row gives the light-responsive fraction, surface roughness and bump strength.
# Keep the eye glints and mouth colors painted. Foreground hair receives a broad highlight.
SURFACES = {
    "WhaleFace": (0.18, 0.92, 0),
    "Material_skin_unified": (0.29, 0.91, 0),
    "Material_head.001": (0.34, 0.88, 0),
    "Material_hair": (0.36, 0.72, 0),
    "Material_upper_body": (0.59, 0.96, 0.48),
    "Material_lower_body": (0.55, 0.96, 0.43),
    "Material_accessories": (0.48, 0.85, 0.49),
}
LABELS = ("Lit fraction", "Surface roughness", "Weave strength")


def fit():
    for name, settings in SURFACES.items():
        material = bpy.data.materials[name]
        for field, value in zip(LABELS, settings):
            material[field] = float(value)
            material.id_properties_ui(field).update(min=0.0, max=1.0)
        material.roughness = settings[1]


def bake(src):
    mats = {m["name"]: m for m in src.doc["materials"]}
    for name in SURFACES:
        lighting, roughness, strength = [bpy.data.materials[name][k] for k in LABELS]
        assert all(0 <= v <= 1 for v in (lighting, roughness, strength))
        mat = mats[name]
        pbr = mat["pbrMetallicRoughness"]
        mat.get("extensions", {}).pop("KHR_materials_unlit", None)
        if not mat.get("extensions"):
            mat.pop("extensions", None)
        # The same painted albedo drives both contributions on devices without custom shaders.
        tint = (0.84, 0.87, 0.94) if strength else (1, 1, 1)
        pbr.update(baseColorFactor=[*(v * lighting for v in tint), 1], roughnessFactor=roughness)
        mat["emissiveTexture"] = dict(pbr["baseColorTexture"])
        mat["emissiveFactor"] = [v * (1 - lighting) for v in tint]
        if strength:
            mat["normalTexture"]["scale"] = strength
            pbr["metallicFactor"] = 0.12
    mats["Material_hair"]["extensions"] = {
        "KHR_materials_anisotropy": {"anisotropyStrength": 0.43, "anisotropyRotation": 1.5708}
    }
    src.extras["whaleLighting"] = 1


def verify():
    for name in SURFACES:
        tree = bpy.data.materials[name].node_tree
        principled = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        assert principled.inputs["Base Color"].is_linked, name
        assert principled.inputs["Emission Color"].is_linked, name
        if name in ("Material_upper_body", "Material_lower_body"):
            assert principled.inputs["Normal"].is_linked, name
    return dict(litMaterials=len(SURFACES))
