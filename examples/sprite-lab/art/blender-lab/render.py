"""Render the walk of knight.blend into raw float passes (no anti-aliasing).

Run (headless, after build_knight.py):
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        art/blender-lab/knight.blend --python art/blender-lab/render.py

Writes art/blender-lab/build/:
    render-{toon,albedo,normal,aux}.npy   float32 (8, 64, 80, 4), row 0 = top
    render-meta.json                      camera, head bone pixel positions, timings
    exr/                                  the per-frame EXRs the arrays came from

Every pass is an emission-only material (no lights, no bounces), rendered by
Cycles on the CPU with 1 sample and a 0.01 px box filter: each pixel is one
ray through (almost exactly) its center, so a pixel is either fully covered
(alpha 1, one material's exact value) or empty (alpha 0). post.py checks this.

Passes:
  toon    3-step constant ramp per material from the palette, N.L with a fixed
          camera-space light from the upper left
  albedo  flat palette color (ramp middle) per material
  normal  camera-space shading normal * 0.5 + 0.5 (OpenGL/Godot: +x right,
          +y up, +z toward the viewer)
  aux     R = line group id / 100, G = view z depth / 1000 (for internal lines)
"""
import json
import math
import os
import time

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, "build")
EXR = os.path.join(BUILD, "exr")

W, H = 80, 64
# Camera target in world px. The camera center sits between columns 39|40 and
# rows 31|32. CAM_Z = 30 puts row 60 centers at z 1.5 (boot sole at z 1.0 is
# drawn there) and row 61 centers at z 0.5 (left for the outline).
CAM_X = 10.0           # shifts the knight left so the helmet back lands near x 21
CAM_Z = 30.0
EPS_X, EPS_Z = 0.0131, 0.0173   # keeps pixel centers off exact geometry edges
# light for the toon pass, camera space (+x right, +y up, +z toward viewer)
LIGHT = (-0.55, 0.65, 0.52)
# toon thresholds on N.L: below T_DARK -> ramp[0], below T_LIGHT -> ramp[1], else ramp[2]
T_DARK, T_LIGHT = 0.20, 0.88


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h):
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def setup_scene(scn):
    scn.render.engine = "CYCLES"
    cy = scn.cycles
    cy.device = "CPU"
    cy.samples = 1
    cy.use_adaptive_sampling = False
    cy.use_denoising = False
    cy.pixel_filter_type = "BOX"
    cy.filter_width = 0.01
    cy.max_bounces = 0
    cy.seed = 0
    scn.render.film_transparent = True
    scn.render.resolution_x, scn.render.resolution_y = W, H
    scn.render.resolution_percentage = 100
    scn.render.pixel_aspect_x = scn.render.pixel_aspect_y = 1
    scn.render.use_compositing = False
    scn.render.use_sequencer = False
    s = scn.render.image_settings
    s.file_format = "OPEN_EXR"
    s.color_mode = "RGBA"
    s.color_depth = "32"
    s.exr_codec = "ZIP"
    if scn.world is None:
        scn.world = bpy.data.worlds.new("World")
    scn.world.color = (0, 0, 0)


def setup_camera(scn):
    yaw = math.radians(float(scn["camera_yaw_deg"]))
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = W          # 1 world unit = 1 px (sensor fit auto -> width)
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.clip_start, cam_data.clip_end = 1.0, 1000.0
    cam = bpy.data.objects.new("cam", cam_data)
    scn.collection.objects.link(cam)
    right = (math.cos(yaw), math.sin(yaw), 0.0)
    to_cam = (math.sin(yaw), -math.cos(yaw), 0.0)
    tx = CAM_X + EPS_X
    target = (right[0] * tx, right[1] * tx, CAM_Z + EPS_Z)
    cam.location = tuple(t + 200.0 * c for t, c in zip(target, to_cam))
    cam.rotation_mode = "XYZ"
    cam.rotation_euler = (math.radians(90), 0.0, yaw)
    scn.camera = cam
    return cam


def ramp_lin(mat):
    pal = bpy.context.scene["palette"]
    return [hex_lin(pal[i]) for i in mat["ramp"]], hex_lin(pal[mat["albedo"]])


def camera_normal(nt):
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    vt = nt.nodes.new("ShaderNodeVectorTransform")
    vt.vector_type = "NORMAL"
    vt.convert_from = "WORLD"
    vt.convert_to = "CAMERA"
    nt.links.new(geo.outputs["Normal"], vt.inputs[0])
    # Cycles' camera space looks down +Z; flip z so +z points toward the viewer
    flip = nt.nodes.new("ShaderNodeVectorMath")
    flip.operation = "MULTIPLY"
    nt.links.new(vt.outputs[0], flip.inputs[0])
    flip.inputs[1].default_value = (1.0, 1.0, -1.0)
    nrm = nt.nodes.new("ShaderNodeVectorMath")
    nrm.operation = "NORMALIZE"
    nt.links.new(flip.outputs[0], nrm.inputs[0])
    return nrm.outputs[0]


def set_pass(mat, mode, group):
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    ramp, albedo = ramp_lin(mat)
    if mode == "albedo":
        em.inputs["Color"].default_value = (*albedo, 1.0)
    elif mode == "toon":
        n = camera_normal(nt)
        dot = nt.nodes.new("ShaderNodeVectorMath")
        dot.operation = "DOT_PRODUCT"
        nt.links.new(n, dot.inputs[0])
        L = np.array(LIGHT) / np.linalg.norm(LIGHT)
        dot.inputs[1].default_value = tuple(L)
        mapr = nt.nodes.new("ShaderNodeMath")          # fac = dot * 0.5 + 0.5
        mapr.operation = "MULTIPLY_ADD"
        nt.links.new(dot.outputs["Value"], mapr.inputs[0])
        mapr.inputs[1].default_value = 0.5
        mapr.inputs[2].default_value = 0.5
        cr = nt.nodes.new("ShaderNodeValToRGB")
        cr.color_ramp.interpolation = "CONSTANT"
        els = cr.color_ramp.elements
        els[0].position = 0.0
        els[0].color = (*ramp[0], 1.0)
        els[1].position = 0.5 + 0.5 * T_DARK
        els[1].color = (*ramp[1], 1.0)
        e3 = els.new(0.5 + 0.5 * T_LIGHT)
        e3.color = (*ramp[2], 1.0)
        nt.links.new(mapr.outputs[0], cr.inputs["Fac"])
        nt.links.new(cr.outputs["Color"], em.inputs["Color"])
    elif mode == "normal":
        n = camera_normal(nt)
        ma = nt.nodes.new("ShaderNodeVectorMath")
        ma.operation = "MULTIPLY_ADD"
        nt.links.new(n, ma.inputs[0])
        ma.inputs[1].default_value = (0.5, 0.5, 0.5)
        ma.inputs[2].default_value = (0.5, 0.5, 0.5)
        nt.links.new(ma.outputs[0], em.inputs["Color"])
    elif mode == "aux":
        camd = nt.nodes.new("ShaderNodeCameraData")
        depth = camd.outputs["View Z Depth"]
        scale = nt.nodes.new("ShaderNodeMath")
        scale.operation = "MULTIPLY"
        nt.links.new(depth, scale.inputs[0])
        scale.inputs[1].default_value = 0.001
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        comb.inputs[0].default_value = group / 100.0
        nt.links.new(scale.outputs[0], comb.inputs[1])
        comb.inputs[2].default_value = 0.0
        nt.links.new(comb.outputs[0], em.inputs["Color"])
    else:
        raise ValueError(mode)


def per_object_materials():
    """Give every mesh its own material copy so the aux pass can carry the
    object's line group (materials are shared between groups otherwise)."""
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        m = o.data.materials[0].copy()
        m.name = f"{o.data.materials[0].name}@{o.name}"
        m["group"] = int(o.get("line_group", 0))
        o.data.materials[0] = m


def load_exr(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)[::-1].copy()   # row 0 = top


def main():
    t0 = time.time()
    scn = bpy.context.scene
    os.makedirs(EXR, exist_ok=True)
    setup_scene(scn)
    cam = setup_camera(scn)
    per_object_materials()
    mats = [m for m in bpy.data.materials if "group" in m]

    head = bpy.data.objects["head"]
    meta = {"frames": [], "camera": {
        "type": "ORTHO", "orthoScale": W, "resolution": [W, H], "yawDeg": float(scn["camera_yaw_deg"]),
        "target": [CAM_X, CAM_Z], "eps": [EPS_X, EPS_Z], "engine": "CYCLES",
        "samples": 1, "filter": "BOX 0.01 px", "light": LIGHT, "toonThresholds": [T_DARK, T_LIGHT]}}
    for f in range(1, 9):
        scn.frame_set(f)
        hw = head.matrix_world.translation
        v = world_to_camera_view(scn, cam, hw)
        meta["frames"].append({"frame": f, "headWorld": [round(c, 4) for c in hw],
                               "headPx": [round(v.x * W, 4), round((1 - v.y) * H, 4)]})

    timings = {}
    for mode in ("toon", "albedo", "normal", "aux"):
        t = time.time()
        for m in mats:
            set_pass(m, mode, m["group"])
        frames = []
        for f in range(1, 9):
            scn.frame_set(f)
            path = os.path.join(EXR, f"{mode}-{f}.exr")
            scn.render.filepath = path
            bpy.ops.render.render(write_still=True)
            frames.append(load_exr(path))
        np.save(os.path.join(BUILD, f"render-{mode}.npy"), np.stack(frames))
        timings[mode] = round(time.time() - t, 2)
        print("pass", mode, timings[mode], "s")
    meta["timingsSec"] = timings
    meta["totalSec"] = round(time.time() - t0, 2)
    with open(os.path.join(BUILD, "render-meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    print("render done", meta["totalSec"], "s")


if __name__ == "__main__":
    main()
