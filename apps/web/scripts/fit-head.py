"""Fit the neutral head in Blender's Z-up scene, retaining all expression keys."""

import json
import os
import sys
from pathlib import Path
import bpy
import numpy as np


source, output, folder, name = sys.argv[sys.argv.index("--") + 1 :]
calibration = json.loads(Path(__file__).with_name("landmarks.json").read_text())[name]
data = json.loads(Path(source).read_text())
rest = np.array(data["rest"])
keys = {k: np.array(v) - rest for k, v in data["keys"].items()}
blink = rest + keys["LeyeClose"] + keys["ReyeClose"]
from_pixels = np.array(calibration["source"], dtype=float)
to_pixels = np.array(calibration["front"], dtype=float)
eye_x, eye_y, tip_x, lip_x, chin_x, chin_y = calibration["profile"]
front_eye = np.mean(to_pixels[[4, 7]], axis=0)
scale = calibration["width"] / 135
side_scale = (chin_y - eye_y) / 107
temple = (eye_x - 18 * side_scale, eye_y - 4 * side_scale)


def smooth(lo, hi, values):
    t = np.clip((values - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def fit(points):
    # Fit the outline independently from the projecting nose and lips.
    x, y, z = points.T
    r = np.abs(x)
    mask = smooth(-71, -18, z) * smooth(-139, -111, y) * (1 - smooth(52, 92, y))
    nose, mouth, chin = [np.mean(to_pixels[p, 1]) for p in [[9, 10], [14], [17]]]
    dy = np.interp(
        y,
        [-116, -68, -42, -12],
        [
            np.clip(111 - (chin - front_eye[1]) / scale, -7, 7),
            np.clip(64 - (mouth - front_eye[1]) / scale, -4, 4),
            np.clip(38 - (nose - front_eye[1]) / scale, -4, 4),
            0,
        ],
    )
    target = np.array([tip_x, lip_x, chin_x])
    depth = (target - temple[0]) / side_scale
    # Keep the inner lip surfaces clear of the separate dental meshes.
    dz = np.zeros_like(y)
    for k, (height, radius, width) in enumerate(
        [(-38, 17, 15), (-67, 15, 20), (-100, 19, 27)]
    ):
        area = (np.abs(y - height) < 6) & (r < 6)
        shift = np.clip(depth[k] - z[area].max(), [-4, -1.6, -6][k], [5, 2, 6][k])
        dz += shift * np.exp(-(((y - height) / radius) ** 2) - (x / width) ** 2)
    jaw_width = (to_pixels[21, 0] - to_pixels[20, 0]) / scale
    dx = np.clip(jaw_width * 0.5 - 45, -5, 5) * np.exp(-(((y + 84) / 24) ** 2))
    dx += 1.8 * np.exp(-(((y + 25) / 19) ** 2))
    dx *= np.sign(x) * smooth(23, 55, r)
    # Subtle volume across the cheek and a depression at the smile line.
    dz += 2.8 * np.exp(-(((r - 39) / 19) ** 2) - ((y + 29) / 21) ** 2)
    dz -= 1.5 * np.exp(-(((r - 28) / 6) ** 2) - ((y + 62) / 10) ** 2)
    eye = smooth(10, 23, np.hypot(r - 32, y))
    return np.column_stack((dx, dy, dz)) * (eye * mask)[:, None]


def to_blender(v):
    return v[:, [0, 2, 1]] * [0.001, -0.001, 0.001]


def from_blender(v):
    return v[:, [0, 2, 1]] * [1000, 1000, -1000]


bpy.ops.wm.read_factory_settings(use_empty=True)
mesh = bpy.data.meshes.new(name)
mesh.from_pydata(
    to_blender(rest).tolist(), [], np.array(data["faces"]).reshape(-1, 3).tolist()
)
mesh.update()
head = bpy.data.objects.new(name, mesh)
bpy.context.collection.objects.link(head)
bpy.context.view_layer.objects.active = head
head.select_set(True)
bpy.ops.object.shade_smooth()
head.shape_key_add(name="Basis")
shape = head.shape_key_add(name="Portrait fit")
shape.data.foreach_set("co", to_blender(rest + fit(rest)).astype("f").flatten())
shape.value = 1
# Evaluate the sculpt in Blender, then export the displacement before speech.
bpy.context.view_layer.update()
evaluated = head.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
coords = np.empty(rest.size, dtype="f")
evaluated.vertices.foreach_get("co", coords)
offset = from_blender(coords.reshape(-1, 3)) - rest
offset[np.abs(offset) < 0.001] = 0
normals = np.empty_like(coords)
evaluated.vertices.foreach_get("normal", normals)
normals = from_blender(normals.reshape(-1, 3)) / 1000


def register(points):
    # Match the original 29 degree calibration camera in eye-relative millimetres.
    x, y, z = points.T
    theta = np.arctan(18 / 540)
    focal = 270 / np.tan(np.radians(14.5))
    k = focal / ((540 - z) * np.cos(theta) - y * np.sin(theta))
    projected = np.column_stack(
        (270 + k * x, 270 - k * (y * np.cos(theta) + (540 - z) * np.sin(theta)))
    )

    # Smooth multiquadric interpolation avoids creases between landmarks.
    def kernel(a):
        return np.sqrt(np.sum((a[:, None] - from_pixels) ** 2, axis=2) + 32)

    linear = np.column_stack((from_pixels, np.ones(len(from_pixels))))
    matrix = np.block([[kernel(from_pixels), linear], [linear.T, np.zeros((3, 3))]])
    weights = np.linalg.solve(matrix, np.vstack((to_pixels, np.zeros((3, 2)))))
    return (
        np.column_stack((kernel(projected), projected, np.ones(len(projected))))
        @ weights
    )


front = register(blink)
x, y, z = (blink + offset).T
nx, ny, nz = normals.T
side = np.column_stack((temple[0] + z * side_scale, temple[1] - y * side_scale))
u, v = (np.array(data["uv"]) * 2048).T
lid_x = np.abs(u - 666.67)
lid = (
    smooth(52, 94, lid_x)
    * (1 - smooth(172, 214, lid_x))
    * smooth(401, 433, v)
    * (1 - smooth(451, 515, v))
)
front[:, 1] += lid * np.where(v > 441, 8.6, 1.65) * scale
mask = (
    smooth(-39, -12, z)
    * (1 - smooth(53, 68, np.abs(x)))
    * smooth(-116, -95, y)
    * (1 - smooth(78, 100, y))
)
mask *= smooth(-0.1, 0.36, nz)
light = np.clip(
    normals @ np.array([-0.82, 0.54, 0.72]) / np.linalg.norm([0.82, 0.54, 0.72]), 0, 1
)
side_mask = (
    smooth(39, 61, np.abs(x))
    * smooth(0.24, 0.75, np.abs(nx))
    * smooth(-93, -66, y)
    * (1 - smooth(60, 99, y))
)
side_mask *= smooth(-69, -31, z) * (1 - smooth(6, 21, z))
front_image, side_image = [
    bpy.data.images.load(str(Path(folder) / f"{name}-{view}.webp"))
    for view in ("front", "profile")
]
front /= np.array(front_image.size)
side /= np.array(side_image.size)
with open(output, "wb") as stream:
    stream.write(offset.astype("<f4").tobytes())
    for values in (
        np.column_stack((front, mask, light)),
        np.column_stack((side, side_mask, light)),
    ):
        assert np.isfinite(values).all()
        stream.write(np.rint(np.clip(values, 0, 1) * 65535).astype("<u2").tobytes())

if dest := os.getenv("AVATAR_SCENE"):
    for key, delta in keys.items():
        block = head.shape_key_add(name=key, from_mix=False)
        block.value = 0.0
        block.data.foreach_set("co", to_blender(rest + delta).astype("f").flatten())
    # Editable preview of the projected skin with the original atlas under it.
    mat = bpy.data.materials.new("Skin")
    if mat.node_tree is None:
        mat.use_nodes = True
    tree = mat.node_tree

    def add(kind, x, y):
        node = tree.nodes.new(kind)
        node.location = (x, y)
        return node

    indices = np.array([loop.vertex_index for loop in mesh.loops])
    base = None
    for i, (label, image, uv, alpha) in enumerate(
        [
            (
                "Atlas",
                bpy.data.images.load(str(Path(source).with_name("atlas.webp"))),
                np.array(data["uv"]),
                None,
            ),
            ("Front", front_image, front, mask),
            ("Profile", side_image, side, side_mask),
        ]
    ):
        image.pack()
        if label == "Atlas":
            atlas = image
        layer = mesh.uv_layers.new(name=label)
        layer.data.foreach_set(
            "uv", (uv[indices] * [1, -1] + [0, 1]).astype("f").flatten()
        )
        uv_node = add("ShaderNodeUVMap", -1500, -i * 380)
        uv_node.uv_map = label
        tex = add("ShaderNodeTexImage", -1250, -i * 380)
        tex.image = image
        tree.links.new(uv_node.outputs["UV"], tex.inputs["Vector"])
        if base is None:
            base = tex.outputs["Color"]
            continue
        attr = mesh.attributes.new(label + " mask", "FLOAT", "POINT")
        attr.data.foreach_set("value", alpha.astype("f"))
        node = add("ShaderNodeAttribute", -940, -i * 380)
        node.attribute_name = attr.name
        mix = add("ShaderNodeMixRGB", -900 + i * 245, 0)
        tree.links.new(node.outputs["Fac"], mix.inputs[0])
        tree.links.new(base, mix.inputs[1])
        tree.links.new(tex.outputs["Color"], mix.inputs[2])
        base = mix.outputs["Color"]
    tree.links.new(base, tree.nodes["Principled BSDF"].inputs["Base Color"])
    mesh.materials.append(mat)
    for label, part in data["parts"].items():
        geo = bpy.data.meshes.new(label)
        geo.from_pydata(
            to_blender(np.array(part["rest"])).tolist(),
            [],
            np.array(part["faces"]).reshape(-1, 3).tolist(),
        )
        geo.update()
        obj = bpy.data.objects.new(label, geo)
        bpy.context.collection.objects.link(obj)
        obj.parent = head
        for poly in geo.polygons:
            poly.use_smooth = True
        indices = np.array([loop.vertex_index for loop in geo.loops])
        layer = geo.uv_layers.new(name="Atlas")
        layer.data.foreach_set(
            "uv",
            (np.array(part["uv"])[indices] * [1, -1] + [0, 1]).astype("f").flatten(),
        )
        material = bpy.data.materials.new(label)
        if material.node_tree is None:
            material.use_nodes = True
        nodes = material.node_tree
        tex = nodes.nodes.new("ShaderNodeTexImage")
        tex.image = atlas
        tex.location = (-460, 0)
        shader = nodes.nodes.get("Principled BSDF")
        nodes.links.new(tex.outputs["Color"], shader.inputs["Base Color"])
        shader.inputs["Roughness"].default_value = (
            0.18 if label.endswith("_eye") else 0.43
        )
        geo.materials.append(material)
        if part["poses"]:
            obj.shape_key_add(name="Basis")
        for key, pose in part["poses"].items():
            block = obj.shape_key_add(name=key, from_mix=False)
            block.value = 0.0
            block.data.foreach_set(
                "co", to_blender(np.array(pose)).astype("f").flatten()
            )
            if key in keys:
                driver = block.driver_add("value").driver
                var = driver.variables.new()
                var.type = "SINGLE_PROP"
                var.targets[0].id_type = "KEY"
                var.targets[0].id = head.data.shape_keys
                var.targets[0].data_path = f'key_blocks["{key}"].value'
                driver.type = "AVERAGE"
    assert all(head.data.shape_keys.key_blocks[k].value == 0.0 for k in keys)
    for space in (
        a.spaces.active for a in bpy.context.screen.areas if a.type == "VIEW_3D"
    ):
        space.region_3d.view_distance = 0.43
        space.region_3d.view_rotation = (0.707107, 0.707107, 0, 0)
        space.region_3d.view_location = (0, 0, -0.025)
        space.shading.type = "MATERIAL"
        space.overlay.show_overlays = False
    scene = bpy.context.scene
    bpy.ops.object.camera_add(location=(0, -0.72, -0.015), rotation=(np.pi / 2, 0, 0))
    scene.camera = bpy.context.object
    scene.camera.data.lens = 80
    scene.camera.data.clip_start = 0.01
    scene.render.resolution_x = scene.render.resolution_y = 720
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.color = (0.5, 0.5, 0.5)
    bpy.ops.object.light_add(type="AREA", location=(-0.42, -0.57, 0.52))
    lamp = bpy.context.object
    lamp.data.energy = 8
    lamp.data.size = 0.8
    lamp.rotation_euler = (-lamp.location).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.object.select_all(action="DESELECT")
    head.select_set(True)
    bpy.context.view_layer.objects.active = head
    Path(dest).mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(
        filepath=str(Path(dest) / f"{name}.blend"), compress=True
    )
print(name, "max displacement (mm)", np.max(np.abs(offset), axis=0), flush=True)
