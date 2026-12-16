"""Original, reusable instrument finishes, in a single UV atlas."""

from pathlib import Path

import bpy
import numpy as np
from finish_surfaces import noise, png

TILE = 192
# sRGB, roughness, metallic
FINISHES = [
    ("gilt brass", (217, 156, 72), 0.34, 0.69),
    ("blackened iron", (48, 53, 64), 0.54, 0.57),
    ("brushed copper", (179, 85, 50), 0.43, 0.65),
    ("verdigris", (42, 127, 120), 0.45, 0.43),
    ("walnut", (112, 57, 37), 0.51, 0),
    ("laid paper", (233, 209, 160), 0.76, 0),
    ("carmine enamel", (175, 39, 44), 0.32, 0.13),
    ("quenched steel", (130, 155, 162), 0.37, 0.59),
    ("lapis enamel", (24, 66, 96), 0.31, 0.09),
    ("frosted silver", (164, 209, 216), 0.48, 0.14),
    ("polished glass", (71, 139, 165), 0.20, 0.46),
    ("gold leaf", (255, 205, 110), 0.36, 0.46),
]


def material(directory: Path) -> bpy.types.Material:
    maps = {
        key: np.empty((3 * TILE, 4 * TILE, 3)) for key in ("albedo", "orm", "normal")
    }
    y, x = (np.indices((TILE, TILE)) + 0.5) / TILE
    for i, (kind, color, rough, metal) in enumerate(FINISHES):
        rng = np.random.default_rng(512 + i)
        cloud = noise(rng, x, y, 6, 5)
        pore = noise(rng, x, y, 82, 76)
        brush = noise(rng, x, y, 6, 147)
        pits = np.maximum(0, -pore - 0.56) * np.maximum(0.15, 0.6 - cloud)
        relief = 0.04 * pore + 0.025 * brush - 0.23 * pits
        tone = 0.105 * cloud + 0.045 * pore + 0.05 * brush - 0.51 * pits
        if kind == "walnut":
            figure = y + 0.04 * cloud + 0.07 * np.sin(x * 4)
            band = (0.5 + 0.5 * np.cos(140 * figure + 2 * brush)) ** 5
            tone = 0.18 * cloud + 0.16 * brush - 0.29 * band
            relief = 0.045 * brush - 0.018 * band
        elif kind == "laid paper":
            tone = 0.044 * cloud + 0.024 * pore + 0.018 * brush
            relief = 0.018 * pore + 0.008 * brush
        elif kind == "frosted silver":
            beads = np.maximum(0, noise(rng, x, y, 34, 28) - 0.48)
            tone = 0.085 * cloud + 0.10 * pore - 0.35 * beads
            relief = 0.14 * beads + 0.032 * pore
        elif kind == "polished glass":
            sweep = x - 0.62 * y
            tone = (
                0.42 * np.exp(-(((sweep + 0.08) / 0.14) ** 2))
                + 0.24 * np.exp(-(((sweep - 0.13) / 0.04) ** 2))
                - 0.26 * (1 - y)
            )
            relief *= 0.09
        elif "enamel" in kind:
            tone *= 0.51
            relief *= 0.39
        h, w = divmod(i, 4)
        tile = (slice(h * TILE, (h + 1) * TILE), slice(w * TILE, (w + 1) * TILE))
        dy, dx = np.gradient(relief)
        normal = np.stack((-dx * 2, -dy * 2, np.ones_like(dx)), axis=2)
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        maps["albedo"][tile] = np.array(color) * (1 + tone[:, :, None])
        maps["normal"][tile] = 127.5 * (1 + normal)
        maps["orm"][tile] = 255 * np.stack(
            (
                1 - 0.33 * pits,
                rough + 0.08 * cloud + 0.033 * brush,
                np.full_like(x, metal),
            ),
            axis=2,
        )
    mat = bpy.data.materials.new("RoadmapFinishes")
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
    p = nodes.get("Principled BSDF")
    tex = {}
    for key, pixels in maps.items():
        path = directory / f"roadmap.{key}.png"
        png(path, pixels)
        image = bpy.data.images.load(str(path))
        image.colorspace_settings.name = "sRGB" if key == "albedo" else "Non-Color"
        image.pack()
        image.filepath_raw = "//" + path.name
        t = nodes.new("ShaderNodeTexImage")
        t.image = image
        tex[key] = t.outputs["Color"]
    link(tex["albedo"], p.inputs["Base Color"])
    split = nodes.new("ShaderNodeSeparateColor")
    link(tex["orm"], split.inputs[0])
    link(split.outputs[1], p.inputs["Roughness"])
    link(split.outputs[2], p.inputs["Metallic"])
    group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    group.interface.new_socket(
        name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat"
    )
    out = nodes.new("ShaderNodeGroup")
    out.node_tree = group
    link(split.outputs[0], out.inputs[0])
    normal = nodes.new("ShaderNodeNormalMap")
    link(tex["normal"], normal.inputs["Color"])
    link(normal.outputs[0], p.inputs["Normal"])
    return mat
