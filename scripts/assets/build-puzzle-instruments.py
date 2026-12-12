"""Build the Clockwork Spire puzzle instrument kit with Blender 5.x.

blender -b --factory-startup --python-exit-code 1 -P build-puzzle-instruments.py -- --out /tmp/puzzle-instruments
Outputs are staged; copy them to the repository after inspection.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
import os
import sys
from math import cos, sin, tau
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument("--out", required=True)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
args.out = str(Path(args.out).resolve())
os.makedirs(args.out, exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.name = "puzzle-instruments"
bpy.context.collection.name = "puzzle-instruments"
scene.unit_settings.system = "METRIC"
scene.render.engine = "BLENDER_EEVEE"

Point = tuple[float, float, float]
Object = bpy.types.Object
Material = bpy.types.Material
# Band values run from a recessed cut to a polished arris. Vertex tints are linear. The packed albedo bytes use sRGB.
CUT, SHADE, MID, FACE, EDGE = 0.12, 0.38, 0.65, 0.82, 1.0


def material(name: str, color: Point, metallic: float = 0.0, roughness: float = 0.5) -> Material:
    mat = bpy.data.materials.new("palette_" + name)
    mat.diffuse_color = (*(v**2.2 for v in color), 1)
    tree = mat.node_tree
    shader = tree.nodes.get("Principled BSDF")
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    # Periodic broad brushwork with fine drag marks at the same physical scale on every part.
    n = 128
    y, x = np.mgrid[:n, :n] * (tau / n)
    wave = y + 0.035 * np.sin(3 * x + 2 * y) + 0.027 * np.sin(5 * x - y)
    rng = np.random.default_rng(193)
    mottling = sum(
        np.sin(x * i + y * j + phase)
        for i, j, phase in ((2, 3, 0.2), (5, -2, 0.93), (-3, 7, 0.71), (9, 11, 2.7), (15, -12, 4.2))
    )
    strokes = np.sin(25 * wave + 3 * np.cos(x)) + np.sin(41 * wave + 3 * np.cos(2 * x))
    value = 0.87 + 0.028 * mottling + 0.022 * strokes + rng.normal(0, 0.018, (n, n))
    if name == "wood":
        value += 0.08 * strokes - 0.21 * np.maximum(0, np.cos(17 * wave + np.sin(2 * x))) ** 5
    pixels = np.ones((n, n, 4), dtype=np.float32)
    pixels[:, :, :3] = np.clip(value[:, :, None] * color, 0, 1)
    if name == "blue_glass":
        sheen = np.maximum(0, np.sin(x - y + 0.48)) ** 16
        pixels[:, :, :3] += sheen[:, :, None] * (0.139, 0.118, 0.101)
    image = bpy.data.images.new(name + ".albedo", width=n, height=n, alpha=False)
    image.pixels.foreach_set(pixels.ravel())
    image.pack()
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.location = (-810, 330)
    wear = tree.nodes.new("ShaderNodeVertexColor")
    wear.layer_name = "Finish"
    wear.location = (-780, 30)
    mix = tree.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1
    mix.location = (-430, 270)
    tree.links.new(tex.outputs[0], mix.inputs[1])
    tree.links.new(wear.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], shader.inputs["Base Color"])
    return mat


BRASS = material("brass", (1.0, 0.838, 0.485), 0.69, 0.32)
DARK = material("iron", (0.331, 0.299, 0.281), 0.58, 0.41)
COPPER = material("copper", (0.926, 0.552, 0.324), 0.63, 0.37)
IVORY = material("ivory", (1.0, 0.887, 0.67), 0.09, 0.44)
BLUE = material("blue_glass", (0.23, 0.36, 0.68), 0.34, 0.19)
RED = material("oxide", (0.692, 0.163, 0.204), 0.32, 0.38)
WOOD = material("wood", (0.436, 0.293, 0.189), 0, 0.63)
roots = []


def part(name: str, description: str, pivot: str = "center on base plane") -> Object:
    global root
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    roots.append((root, description, pivot))
    return root


def cast(
    name: str,
    pos: Point,
    vertices: list[Point],
    faces: list[tuple[int, ...]],
    tones: list[float],
    mat: Material,
    smooth: bool = False,
) -> Object:
    mesh = bpy.data.meshes.new(name + "_mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    assert len(tones) == len(mesh.polygons)
    uv = mesh.uv_layers.new(name="FinishUV")
    colors = mesh.color_attributes.new(name="Finish", type="BYTE_COLOR", domain="CORNER")
    for face, t in zip(mesh.polygons, tones):
        face.use_smooth = smooth
        drop = max(range(3), key=lambda k: abs(face.normal[k]))
        axes = ((1, 2), (0, 2), (0, 1))[drop]
        for li in face.loop_indices:
            p = mesh.vertices[mesh.loops[li].vertex_index].co
            uv.data[li].uv = (p[axes[0]] * 5, p[axes[1]] * 5)
            v = t * (0.94 + 0.06 * sin(31 * p.x + 19 * p.y - 24 * p.z))
            # Ochre mid-tones and a pale lip on brass, warm umber in the cuts.
            colors.data[li].color = (v, v**1.23, v**1.65, 1) if mat in (BRASS, COPPER, WOOD) else (v, v, v, 1)
    if smooth:
        mesh.set_sharp_from_angle(angle=math.radians(38))
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = pos
    obj.parent = root
    bpy.context.collection.objects.link(obj)
    return obj


def turned(
    name: str,
    pos: Point,
    rows: list[Point],
    mat: Material = BRASS,
    n: int = 16,
    closed: bool = False,
    phase: float = 0,
) -> Object:
    """Revolve radius, height and outgoing band tone rows, optionally around a through bore."""
    angles = [phase + tau * i / n for i in range(n)]
    vertices = [(r * cos(a), r * sin(a), z) for r, z, _ in rows for a in angles]
    faces, tones = [], []
    for j in range(len(rows) if closed else len(rows) - 1):
        a, b = j * n, ((j + 1) % len(rows)) * n
        for i in range(n):
            k = (i + 1) % n
            faces.append((a + i, a + k, b + k, b + i))
            tones.append(rows[j][2])
    if not closed:
        faces += [tuple(reversed(range(n))), tuple(range(len(vertices) - n, len(vertices)))]
        tones += [SHADE, rows[-1][2]]
    return cast(name, pos, vertices, faces, tones, mat, n >= 12)


def cyl(name: str, pos: Point, radius: float, depth: float, mat: Material = BRASS, verts: int = 16) -> Object:
    h = depth / 2
    b = min(radius * 0.14, depth * 0.18)
    return turned(
        name,
        pos,
        [(radius - b, -h, SHADE), (radius, b - h, MID), (radius, h - b, EDGE), (radius - b, h, FACE)],
        mat,
        verts,
    )


def rim(
    name: str, pos: Point, radius: float, width: float, height: float, mat: Material = BRASS, n: int = 20
) -> Object:
    r, w, h = radius, width, height / 2
    return turned(
        name,
        pos,
        [(r, -h, MID), (r, 0.4 * h, EDGE), (r - w * 0.23, h, FACE), (r - w, h, SHADE), (r - w, -h, CUT)],
        mat,
        n,
        True,
    )


def plate(
    name: str, pos: Point, path: list[tuple[float, float]], depth: float, mat: Material, bevel: float = 0.05
) -> Object:
    h = depth / 2
    layers = (
        [(1, -h, MID), (1, 0.55 * h, EDGE), (1 - bevel, h, FACE)] if bevel else [(1, -h, MID), (1, h, FACE)]
    )
    vertices = [(x * s, y * s, z) for s, z, _ in layers for x, y in path]
    n = len(path)
    faces, tones = [tuple(reversed(range(n)))], [SHADE]
    for j, (_, _, tone) in enumerate(layers[:-1]):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
            tones.append(tone)
    faces.append(tuple(range(len(vertices) - n, len(vertices))))
    return cast(name, pos, vertices, faces, tones + [FACE], mat)


def box(
    name: str, pos: Point, size: Point, mat: Material = BRASS, angle: float = 0, trim: bool = False
) -> Object:
    x, y, z = (v / 2 for v in size)
    b = min(x, y) * 0.22
    path = [(-x, -y), (x, -y), (x, y), (-x, y)]
    if trim:
        path = [
            (-x + b, -y),
            (x - b, -y),
            (x, -y + b),
            (x, y - b),
            (x - b, y),
            (-x + b, y),
            (-x, y - b),
            (-x, -y + b),
        ]
    obj = plate(name, pos, path, 2 * z, mat, 0.06 if trim else 0)
    obj.rotation_euler.z = angle
    return obj


def bar(name: str, a: Point, b: Point, width: float, mat: Material = BRASS) -> Object:
    a, b = Vector(a), Vector(b)
    obj = box(name, (a + b) / 2, (width, width, (b - a).length), mat)
    obj.rotation_euler = (b - a).to_track_quat("Z", "Y").to_euler()
    return obj


def pivot_group(name: str, position: Point, objects: list[Object]) -> Object:
    pivot = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(pivot)
    pivot.parent = root
    pivot.location = position
    for obj in objects:
        obj.parent = pivot
        obj.location -= Vector(position)
    return pivot


def studs(count: int, radius: float, z: float, size: float, mat: Material = BRASS) -> None:
    for i in range(count):
        a = tau * i / count
        turned(
            "stud",
            (radius * cos(a), radius * sin(a), z),
            [(size, -0.002, SHADE), (size, 0.001, EDGE), (0.71 * size, 0.004, FACE)],
            mat,
            6,
        )


def keyed_socket(sides: int, outer: float = 0.14, inner: float = 0.078) -> Object:
    r = outer
    return turned(
        "open_socket_well",
        (0, 0, 0),
        [
            (0.94 * r, 0, EDGE),
            (r, 0.006, SHADE),
            (r, 0.017, EDGE),
            (0.93 * r, 0.021, MID),
            (0.93 * r, 0.055, CUT),
            (r, 0.060, MID),
            (r, 0.070, EDGE),
            (0.96 * r, 0.075, FACE),
            (inner + 0.006, 0.075, EDGE),
            (inner, 0.069, SHADE),
            (inner, 0.012, CUT),
        ],
        BRASS,
        sides,
    )


def gear(name: str, n: int, module: float = 0.027) -> None:
    pitch = n * module / 2
    inner, outer = pitch - 1.25 * module, pitch + module
    aperture = inner - 0.92 * module
    profile = [(0, inner), (0.248, inner), (0.36, outer), (0.64, outer), (0.752, inner)]
    polar = [(tau * (i + f) / n, r) for i in range(n) for f, r in profile]
    count = len(polar)
    # First loop is the unmodified sampled working outline, including all five points per tooth.
    loops = [(0, 0), (0.051, 0), (0.055, -0.004), (0.055, None), (0, None)]
    vertices = [
        ((aperture if d is None else r + d) * cos(a), (aperture if d is None else r + d) * sin(a), z)
        for z, d in loops
        for a, r in polar
    ]
    faces, tones = [], []
    for j, tone in enumerate((MID, EDGE, FACE, SHADE, SHADE)):
        for i in range(count):
            k = (i + 1) % count
            a, b = j * count, ((j + 1) % len(loops)) * count
            faces.append((a + i, a + k, b + k, b + i))
            tones.append((SHADE, MID, FACE, MID, SHADE)[i % 5] if j == 0 else tone)
    cast(name, (0, 0, 0), vertices, faces, tones, BRASS)
    rim("rolled_rim", (0, 0, 0.055), aperture + 0.011, 0.012, 0.009, BRASS, n * 2)
    hub = min(0.066, aperture * 0.54)
    bore = min(0.036, hub * 0.69)
    turned(
        "hub",
        (0, 0, 0),
        [
            (hub * 0.9, 0, MID),
            (hub, 0.007, MID),
            (hub, 0.056, EDGE),
            (hub * 0.9, 0.063, CUT),
            (hub * 0.85, 0.069, MID),
            (hub * 0.85, 0.082, EDGE),
            (hub * 0.79, 0.087, FACE),
            (bore + 0.002, 0.082, SHADE),
            (bore, 0, CUT),
        ],
        DARK,
        16,
        True,
    )
    rim("hub_ring", (0, 0, 0.086), hub * 0.83, hub * 0.83 - bore, 0.016, BRASS, 16)
    for i in range(6):
        a = tau * i / 6
        lo, hi = hub * 0.82, aperture + 0.004
        w = 0.14 * hi
        spoke = plate(
            "spoke",
            (0, 0, 0.03),
            [
                (lo, -w),
                (lo + (hi - lo) * 0.5, -w * 0.66),
                (hi, -w),
                (hi, w),
                (lo + (hi - lo) * 0.5, w * 0.66),
                (lo, w),
            ],
            0.035,
            BRASS,
            0.07,
        )
        spoke.rotation_euler.z = a
        r = (hi + lo) * 0.5
        box("inlay", (r * cos(a), r * sin(a), 0.0475), ((hi - lo) * 0.62, w * 0.4, 0.002), DARK, a)
    studs(6, aperture + 0.006, 0.059, 0.0045, DARK)
    root["tooth_count"] = n
    root["module_m"] = module
    root["pitch_radius_m"] = pitch


part("winding_key", "Double bow winding key with square shaft", "shaft tip at origin")
turned(
    "shaft",
    (0, 0, 0),
    [(0.031, 0, EDGE), (0.035, 0.007, MID), (0.035, 0.116, EDGE), (0.03, 0.122, FACE)],
    DARK,
    4,
)
turned(
    "shank",
    (0, 0, 0),
    [
        (0.034, 0.106, SHADE),
        (0.039, 0.114, EDGE),
        (0.039, 0.126, CUT),
        (0.031, 0.132, MID),
        (0.026, 0.151, MID),
        (0.021, 0.238, EDGE),
        (0.031, 0.259, CUT),
        (0.034, 0.263, EDGE),
        (0.034, 0.28, SHADE),
        (0.028, 0.287, MID),
        (0.025, 0.337, FACE),
    ],
    BRASS,
    12,
)
for side, name in ((-1, "left_bow"), (1, "right_bow")):
    turned(
        name,
        (side * 0.085, 0, 0.356),
        [
            (0.080, -0.016, SHADE),
            (0.089, -0.009, MID),
            (0.089, 0.009, EDGE),
            (0.081, 0.016, FACE),
            (0.067, 0.016, EDGE),
            (0.059, 0.009, SHADE),
            (0.059, -0.009, EDGE),
            (0.067, -0.016, FACE),
        ],
        BRASS,
        24,
        True,
    )
    box("bow_bridge", (side * 0.022, 0, 0.355), (0.069, 0.044, 0.029), BRASS, trim=True)
cyl("key_seal", (0, 0, 0.351), 0.039, 0.034, BRASS, 12)
turned(
    "cabochon", (0, 0, 0.368), [(0.026, -0.003, SHADE), (0.023, 0.003, EDGE), (0.015, 0.007, FACE)], BLUE, 8
)
part("winding_arbor", "Matching square arbor with brass collar", "shaft axis at base")
cyl("base", (0, 0, 0.0125), 0.12, 0.025, DARK)
rim("seat", (0, 0, 0.024), 0.104, 0.013, 0.009)
studs(4, 0.086, 0.025, 0.007)
well = keyed_socket(4, 0.075, 0.038)
well.location.z = 0.025
pivot_group("arbor_turn_pivot", (0, 0, 0.025), [well])
for n, label in ((12, "small"), (18, "medium"), (24, "large")):
    part("gear_" + label, "Open six-spoke gear, " + str(n) + " teeth", "rotation axis at origin")
    gear("teeth", n)
part("pegboard_spindle", "Pegboard spindle with stepped bearing", "rotation axis at base")
turned(
    "mount",
    (0, 0, 0),
    [
        (0.103, 0, EDGE),
        (0.11, 0.006, MID),
        (0.11, 0.023, EDGE),
        (0.099, 0.032, CUT),
        (0.074, 0.037, MID),
        (0.064, 0.05, FACE),
    ],
    DARK,
)
studs(4, 0.089, 0.034, 0.007)
turned(
    "pin",
    (0, 0, 0),
    [
        (0.045, 0.044, EDGE),
        (0.045, 0.056, SHADE),
        (0.034, 0.061, MID),
        (0.034, 0.243, EDGE),
        (0.026, 0.255, FACE),
    ],
    BRASS,
)
cyl("stop", (0, 0, 0.22), 0.06, 0.04, IVORY)

for label, sides, mat in (("triangle", 3, RED), ("square", 4, BLUE), ("hex", 6, IVORY)):
    part("relic_" + label, "Keyed " + label + " relic", "insertion tip at origin")
    turned(
        "keyed_body",
        (0, 0, 0),
        [
            (0.066, 0, EDGE),
            (0.074, 0.009, MID),
            (0.074, 0.042, CUT),
            (0.07, 0.047, FACE),
            (0.07, 0.145, EDGE),
            (0.074, 0.152, MID),
            (0.074, 0.208, FACE),
        ],
        mat,
        sides,
    )
    turned(
        "collar",
        (0, 0, 0),
        [
            (0.073, 0.176, MID),
            (0.095, 0.196, EDGE),
            (0.095, 0.207, CUT),
            (0.089, 0.213, MID),
            (0.095, 0.219, EDGE),
            (0.09, 0.236, FACE),
            (0.066, 0.24, SHADE),
        ],
        BRASS,
    )
    cyl("crown", (0, 0, 0.25), 0.052, 0.025, mat, sides)
    studs(sides, 0.069, 0.24, 0.006)
    part("socket_" + label, "Matching " + label + " receptacle, visible inset profile", "well base at origin")
    keyed_socket(sides)
    studs(sides, 0.11, 0.075, 0.009, mat)

part("shutter_lantern", "Caged lantern with sliding slotted shutter")
turned(
    "foot", (0, 0, 0), [(0.121, 0, EDGE), (0.13, 0.008, MID), (0.13, 0.028, EDGE), (0.106, 0.05, FACE)], DARK
)
turned(
    "glow_core",
    (0, 0, 0),
    [(0.058, 0.042, MID), (0.085, 0.074, EDGE), (0.085, 0.264, FACE), (0.061, 0.308, MID)],
    IVORY,
    12,
)
for x in (-0.08, 0.08):
    for y in (-0.08, 0.08):
        turned(
            "frame",
            (x, y, 0),
            [
                (0.014, 0.037, EDGE),
                (0.014, 0.068, MID),
                (0.008, 0.08, MID),
                (0.008, 0.26, EDGE),
                (0.014, 0.28, MID),
                (0.014, 0.317, EDGE),
            ],
            BRASS,
            6,
        )
turned(
    "cap",
    (0, 0, 0),
    [
        (0.143, 0.292, EDGE),
        (0.145, 0.301, MID),
        (0.129, 0.316, CUT),
        (0.096, 0.321, MID),
        (0.069, 0.342, FACE),
    ],
    DARK,
)
rim("cap_band", (0, 0, 0.303), 0.145, 0.014, 0.011, BRASS, 16)
rim("handle", (0, 0, 0.356), 0.082, 0.022, 0.032, BRASS, 16)
box("shutter", (0.115, 0, 0.18), (0.018, 0.15, 0.19), COPPER, trim=True)
box("stencil_slot", (0.127, 0, 0.18), (0.006, 0.08, 0.025), DARK)

part("mirror_gimbal", "Nested trunnion rings with a recessed polished mirror", "gimbal center")
rim("outer", (0, 0, 0.19), 0.175, 0.027, 0.03, BRASS, 28)
rim("inner", (0, 0, 0.188), 0.134, 0.024, 0.021, DARK, 24)
for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
    box("trunnion", (0.141 * cos(a), 0.141 * sin(a), 0.189), (0.043, 0.026, 0.018), BRASS, a)
studs(4, 0.161, 0.205, 0.009, DARK)
turned(
    "mirror",
    (0, 0, 0.19),
    [
        (0.115, -0.01, SHADE),
        (0.115, 0.004, EDGE),
        (0.10, 0.007, FACE),
        (0.06, 0.008, MID),
        (0.021, 0.0085, FACE),
    ],
    BLUE,
    24,
)
part("polarizing_lens", "Rotating marked polarizer lens", "rotation axis at origin")
rim("bezel", (0, 0, 0.025), 0.15, 0.039, 0.04, BRASS, 28)
turned(
    "glass",
    (0, 0, 0.025),
    [
        (0.113, -0.011, SHADE),
        (0.113, 0.003, EDGE),
        (0.10, 0.008, MID),
        (0.06, 0.011, FACE),
        (0.018, 0.013, EDGE),
    ],
    BLUE,
    24,
)
for i in range(16):
    a = tau * i / 16
    box(
        "division",
        (0.13 * cos(a), 0.13 * sin(a), 0.045),
        (0.023 if i % 4 == 0 else 0.011, 0.004, 0.002),
        DARK,
        a,
    )
bar("mark", (-0.08, 0, 0.04), (0.08, 0, 0.04), 0.009, IVORY)
part("prism", "Faceted dispersive prism in a brass cradle")
turned(
    "prism_body",
    (0, 0, 0),
    [
        (0.086, 0.015, SHADE),
        (0.107, 0.046, EDGE),
        (0.104, 0.077, MID),
        (0.106, 0.178, EDGE),
        (0.093, 0.208, FACE),
        (0.054, 0.227, EDGE),
    ],
    BLUE,
    3,
    phase=math.pi / 2,
)
for z in (0, 0.214):
    turned(
        "cradle",
        (0, 0, z),
        [
            (0.111, 0, EDGE),
            (0.12, 0.005, MID),
            (0.12, 0.014, EDGE),
            (0.108, 0.022, FACE),
            (0.097, 0.026, SHADE),
        ],
        BRASS,
        3,
        phase=math.pi / 2,
    )
for i in range(3):
    a = math.pi / 2 + tau * i / 3
    cyl("prism_rib", (0.107 * cos(a), 0.107 * sin(a), 0.12), 0.01, 0.195, BRASS, 6)
    a += math.pi / 3
    plate_obj = plate("star", (0, 0, 0.12), [(0, -0.039), (0.015, 0), (0, 0.039), (-0.015, 0)], 0.005, BRASS)
    plate_obj.rotation_euler = (math.pi / 2, 0, a + math.pi / 2)
    plate_obj.location = (0.053 * cos(a), 0.053 * sin(a), 0.12)

part("pipe_selector", "Cross manifold with indexed rotating selector", "selector axis at base")
turned(
    "valve_body",
    (0, 0, 0.055),
    [
        (0.11, -0.055, EDGE),
        (0.12, -0.048, MID),
        (0.12, 0.032, EDGE),
        (0.115, 0.042, CUT),
        (0.103, 0.055, FACE),
    ],
    DARK,
    20,
)
for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
    port = turned(
        "port",
        (0, 0, 0.055),
        [
            (0.036, 0.104, MID),
            (0.036, 0.163, CUT),
            (0.044, 0.17, EDGE),
            (0.044, 0.18, SHADE),
            (0.037, 0.185, MID),
            (0.037, 0.211, EDGE),
            (0.047, 0.217, MID),
            (0.047, 0.23, EDGE),
            (0.027, 0.23, SHADE),
            (0.027, 0.19, CUT),
        ],
        COPPER,
        10,
    )
    port.rotation_euler = (0, math.pi / 2, a)
rim("dial_rim", (0, 0, 0.116), 0.104, 0.02, 0.022)
studs(8, 0.094, 0.127, 0.005, DARK)
plate(
    "pointer",
    (0, 0, 0.135),
    [
        (-0.023, -0.011),
        (0.048, -0.011),
        (0.048, -0.024),
        (0.083, 0),
        (0.048, 0.024),
        (0.048, 0.011),
        (-0.023, 0.011),
    ],
    0.018,
    IVORY,
)

part("carrier_capsule", "Pneumatic message capsule with banded shell")
turned(
    "shell",
    (0, 0, 0),
    [
        (0.056, 0.013, EDGE),
        (0.065, 0.036, MID),
        (0.065, 0.06, CUT),
        (0.061, 0.069, FACE),
        (0.061, 0.211, EDGE),
        (0.065, 0.22, MID),
        (0.065, 0.246, SHADE),
        (0.056, 0.267, FACE),
    ],
    COPPER,
    20,
)
for name, z, flip in (("end_a", 0.036, True), ("end_b", 0.244, False)):
    cap = turned(
        name,
        (0, 0, z),
        [
            (0.064, -0.003, EDGE),
            (0.072, 0.004, MID),
            (0.072, 0.022, EDGE),
            (0.065, 0.031, FACE),
            (0.043, 0.031, CUT),
            (0.037, 0.027, MID),
            (0.024, 0.036, FACE),
        ],
        DARK,
    )
    cap.rotation_euler.x = math.pi if flip else 0
    rim("end_binding", (0, 0, z), 0.073, 0.012, 0.012, BRASS, 16)
rim("label_band", (0, 0, 0.15), 0.069, 0.01, 0.045, IVORY, 16)
for z in (0.125, 0.175):
    rim("band_edge", (0, 0, z), 0.076, 0.012, 0.011, BRASS, 16)
box("clasp", (0, -0.068, 0.15), (0.047, 0.013, 0.056), BRASS, trim=True)
box("seal", (0, -0.074, 0.15), (0.021, 0.004, 0.028), RED, trim=True)

part("whistle_chime", "Pipe whistle with a flared bell")
turned(
    "whistle_tube",
    (0, 0, 0),
    [
        (0.055, 0, EDGE),
        (0.055, 0.019, CUT),
        (0.048, 0.025, FACE),
        (0.042, 0.059, MID),
        (0.042, 0.18, CUT),
        (0.051, 0.19, MID),
        (0.051, 0.257, EDGE),
        (0.055, 0.263, MID),
        (0.055, 0.306, FACE),
    ],
    BRASS,
)
box("mouth", (0, -0.05, 0.22), (0.044, 0.012, 0.043), DARK, trim=True)
turned(
    "bell",
    (0, 0, 0),
    [
        (0.089, 0.284, EDGE),
        (0.09, 0.296, MID),
        (0.078, 0.302, FACE),
        (0.062, 0.325, MID),
        (0.058, 0.345, EDGE),
        (0.044, 0.36, FACE),
    ],
    COPPER,
    20,
)
cyl("bell_top", (0, 0, 0.37), 0.04, 0.025, DARK, 12)

part("float_chamber", "Framed float chamber with lift rod")
cyl("base", (0, 0, 0.025), 0.13, 0.05, DARK)
for z in (0.064, 0.346):
    rim("glass_rim", (0, 0, z), 0.104, 0.032, 0.031, BRASS, 16)
for i in range(4):
    a = tau * i / 4
    bar(
        "chamber_frame",
        (0.089 * cos(a), 0.089 * sin(a), 0.067),
        (0.089 * cos(a), 0.089 * sin(a), 0.345),
        0.013,
        BRASS,
    )
turned(
    "float",
    (0, 0, 0.16),
    [
        (0.048, -0.0275, SHADE),
        (0.067, -0.021, MID),
        (0.073, -0.01, EDGE),
        (0.073, 0.007, FACE),
        (0.065, 0.019, MID),
        (0.043, 0.0275, FACE),
    ],
    IVORY,
)
turned(
    "lift_rod",
    (0, 0, 0.33),
    [(0.012, -0.146, FACE), (0.012, 0.105, EDGE), (0.018, 0.109, MID), (0.013, 0.12, FACE)],
    BRASS,
    8,
)
cyl("cap", (0, 0, 0.38), 0.12, 0.035, DARK)
studs(4, 0.094, 0.398, 0.008, BRASS)

part("repair_patch", "Riveted gasket repair patch")
box("patch", (0, 0, 0.02), (0.24, 0.18, 0.035), RED, trim=True)
box("gasket", (0, 0, 0.037), (0.128, 0.122, 0.009), DARK, trim=True)
for a in (-0.72, 0.72):
    box("stitch", (0, 0, 0.043), (0.108, 0.014, 0.005), COPPER, a)
for x in (-0.085, 0.085):
    for y in (-0.055, 0.055):
        cyl("rivet", (x, y, 0.042), 0.015, 0.012, BRASS, 8)

part("balance_scale", "Beam scale with two suspended pans")
turned(
    "base",
    (0, 0, 0),
    [(0.115, 0, EDGE), (0.12, 0.008, MID), (0.12, 0.022, EDGE), (0.079, 0.038, FACE), (0.064, 0.05, MID)],
    DARK,
)
turned(
    "post",
    (0, 0, 0),
    [
        (0.046, 0.044, EDGE),
        (0.046, 0.065, SHADE),
        (0.024, 0.08, MID),
        (0.015, 0.249, EDGE),
        (0.024, 0.262, CUT),
        (0.022, 0.302, FACE),
    ],
    BRASS,
    12,
)
beam = box("beam", (0, 0, 0.31), (0.46, 0.03, 0.025), BRASS, trim=True)
scale_parts = [beam]
for x in (-0.22, 0.22):
    for a in (math.pi / 2, 7 * math.pi / 6, 11 * math.pi / 6):
        scale_parts.append(
            bar("hanger", (x, 0, 0.31), (x + 0.081 * cos(a), 0.081 * sin(a), 0.131), 0.006, DARK)
        )
    scale_parts.append(
        turned(
            "pan",
            (x, 0, 0.12),
            [
                (0.041, -0.011, MID),
                (0.09, 0.005, EDGE),
                (0.09, 0.013, FACE),
                (0.081, 0.013, SHADE),
                (0.044, -0.005, FACE),
            ],
            COPPER,
        )
    )
pivot_group("balance_beam_pivot", (0, 0, 0.31), scale_parts)
part("scale_weights", "Three graduated calibrated weights")
for x, r, h in ((-0.1, 0.045, 0.08), (0, 0.055, 0.11), (0.12, 0.065, 0.14)):
    turned(
        "weight",
        (x, 0, h / 2),
        [
            (r * 0.9, -h * 0.5, EDGE),
            (r, -h * 0.44, MID),
            (r, -h * 0.28, CUT),
            (r * 0.95, -h * 0.24, FACE),
            (r * 0.91, h * 0.25, EDGE),
            (r * 0.8, h * 0.35, MID),
            (r * 0.5, h * 0.5, FACE),
        ],
        DARK,
        12,
    )
    turned(
        "knob",
        (x, 0, h + 0.012),
        [(0.018, -0.014, EDGE), (0.014, -0.005, MID), (0.021, 0.004, EDGE), (0.016, 0.012, FACE)],
        BRASS,
        10,
    )

part("dual_pendulum", "Two pendulums with separate swing pivots", "origin at ground plane")
box("rail", (0, 0, 0.31), (0.32, 0.029, 0.03), DARK, trim=True)
for x, length in ((-0.1, 0.22), (0.1, 0.15)):
    h = length / 2
    rod = turned(
        "rod",
        (x, 0, 0.30 - h),
        [
            (0.011, -h, MID),
            (0.011, -h + 0.025, EDGE),
            (0.007, -h + 0.039, MID),
            (0.006, h - 0.028, EDGE),
            (0.011, h - 0.02, SHADE),
            (0.011, h, FACE),
        ],
        BRASS,
        10,
    )
    bob = turned(
        "bob",
        (x, 0, 0.30 - length),
        [
            (0.02, -0.017, MID),
            (0.038, -0.013, EDGE),
            (0.045, -0.006, MID),
            (0.045, 0.005, EDGE),
            (0.041, 0.012, FACE),
            (0.035, 0.014, CUT),
            (0.032, 0.011, SHADE),
            (0.03, 0.009, MID),
            (0.018, 0.014, EDGE),
            (0.012, 0.017, FACE),
            (0.009, 0.016, CUT),
        ],
        BRASS,
        24,
    )
    bob.rotation_euler.x = math.pi / 2
    pivot_group("pendulum_left_pivot" if x < 0 else "pendulum_right_pivot", (x, 0, 0.30), [rod, bob])

part("tension_gauge", "Circular gauge with a needle and tension spring")
turned(
    "housing",
    (0, 0, 0),
    [(0.128, 0, EDGE), (0.14, 0.009, MID), (0.14, 0.055, EDGE), (0.132, 0.069, CUT), (0.119, 0.074, FACE)],
    DARK,
    24,
)
rim("escutcheon", (0, 0, 0.071), 0.132, 0.024, 0.021, BRASS, 24)
cyl("face", (0, 0, 0.075), 0.11, 0.012, IVORY, 24)
for i in range(13):
    a = tau * (i / 16 - 0.125)
    box(
        "division",
        (0.091 * cos(a), 0.091 * sin(a), 0.082),
        (0.019 if i % 3 == 0 else 0.011, 0.004, 0.002),
        DARK,
        a,
    )
plate(
    "needle",
    (0, 0, 0.087),
    [(-0.026, -0.006), (0.008, -0.008), (0.088, 0), (0.008, 0.008), (-0.026, 0.006)],
    0.01,
    RED,
).rotation_euler.z = 0.57
# The spring sits beside the runtime dial and clears the ready light to its right.
coil = []
for i in range(61):
    a = tau * i / 12
    for j in range(5):
        b = tau * j / 5
        r = 0.034 + 0.006 * cos(b)
        coil.append((0.173 + r * cos(a), -0.1 + i / 300 + 0.006 * sin(b), 0.044 + r * sin(a)))
faces = [
    (i * 5 + j, (i + 1) * 5 + j, (i + 1) * 5 + (j + 1) % 5, i * 5 + (j + 1) % 5)
    for i in range(60)
    for j in range(5)
]
faces = [tuple(reversed(f)) for f in faces]
faces.extend([tuple(reversed(range(5))), tuple(range(300, 305))])
cast("spring_coil", (0, 0, 0), coil, faces, [FACE] * len(faces), BRASS, True)
for y in (-0.104, 0.104):
    box("spring_clamp", (0.11, y, 0.033), (0.083, 0.013, 0.026), DARK)
    box("spring_seat", (0.171, y, 0.044), (0.084, 0.014, 0.079), DARK, trim=True)

part("ratchet_pair", "Ratchet wheel with a sprung pawl", "gear rotation axis at origin")
gear("ratchet", 12, 0.018)
plate(
    "pawl",
    (0, 0, 0.04),
    [(0.099, 0.038), (0.142, 0.034), (0.222, 0.088), (0.217, 0.118), (0.132, 0.059)],
    0.026,
    DARK,
)
cyl("bearing", (0.201, 0.092, 0.059), 0.015, 0.014, BRASS, 8)
part("stamp_press", "Hand press with raised stamp and platen")
box("base", (0, 0, 0.025), (0.26, 0.20, 0.05), WOOD, trim=True)
turned(
    "column",
    (0, 0.07, 0),
    [
        (0.03, 0.045, EDGE),
        (0.03, 0.07, MID),
        (0.017, 0.086, MID),
        (0.017, 0.26, EDGE),
        (0.026, 0.28, MID),
        (0.026, 0.34, FACE),
    ],
    DARK,
    10,
)
box("head", (0, 0.015, 0.31), (0.06, 0.159, 0.046), BRASS, trim=True)
turned(
    "ram",
    (0, -0.04, 0),
    [
        (0.036, 0.118, EDGE),
        (0.033, 0.14, MID),
        (0.018, 0.157, MID),
        (0.018, 0.252, CUT),
        (0.028, 0.267, EDGE),
        (0.028, 0.308, FACE),
    ],
    DARK,
    10,
)
box("stamp", (0, -0.04, 0.105), (0.1, 0.08, 0.04), COPPER, trim=True)
box("platen", (0, -0.04, 0.06), (0.14, 0.12, 0.02), IVORY, trim=True)

part("pinned_drum", "Indexed player drum with raised pins", "rotation axis at base")
turned(
    "drum",
    (0, 0, 0),
    [(0.091, 0, EDGE), (0.095, 0.01, MID), (0.095, 0.23, EDGE), (0.091, 0.24, FACE)],
    WOOD,
    24,
)
for j in range(3):
    for i in range(5):
        a = tau * (i / 5 + j * 0.08)
        pin = turned(
            "pin",
            (0.103 * cos(a), 0.103 * sin(a), 0.055 + j * 0.07),
            [(0.007, -0.012, MID), (0.009, 0.008, EDGE), (0.006, 0.012, FACE)],
            BRASS,
            6,
        )
        pin.rotation_euler = (0, math.pi / 2, a)
for z in (0.013, 0.232):
    rim("binding", (0, 0, z), 0.102, 0.012, 0.022, BRASS, 20)
cyl("hub_cap", (0, 0, 0.245), 0.034, 0.024, BRASS, 12)
pivot_group("drum_rotation_pivot", (0, 0, 0), list(root.children))

part("embossing_plate", "Raised-symbol rubbing or embossing plate")
box("plate", (0, 0, 0.015), (0.25, 0.19, 0.03), COPPER, trim=True)
box("field", (0, 0, 0.03), (0.218, 0.157, 0.006), DARK, trim=True)
rim("symbol", (0, 0, 0.037), 0.064, 0.012, 0.014)
plate(
    "symbol_bar",
    (0, 0, 0.041),
    [
        (-0.09, 0),
        (-0.017, -0.012),
        (0, -0.038),
        (0.017, -0.012),
        (0.09, 0),
        (0.017, 0.012),
        (0, 0.038),
        (-0.017, 0.012),
    ],
    0.012,
    BRASS,
)
cyl("seal", (0, 0, 0.046), 0.014, 0.006, RED, 8)

part("magnet_key_grille", "Slotted magnetic key grille with hidden key")
box("back", (0, 0, 0.018), (0.26, 0.20, 0.035), DARK, trim=True)
for x in (-0.09, -0.045, 0, 0.045, 0.09):
    box("grille", (x, 0, 0.05), (0.014, 0.18, 0.025), BRASS, trim=True)
for y in (-0.085, 0.085):
    box("rail_cap", (0, y, 0.048), (0.226, 0.02, 0.034), COPPER, trim=True)
rim("magnet", (0.07, 0, 0.075), 0.049, 0.018, 0.018, RED, 16)
bar("key_stem", (-0.083, 0, 0.04), (0.018, 0, 0.04), 0.011, BRASS)
bar("key_bit", (-0.077, 0, 0.04), (-0.077, 0.024, 0.04), 0.011, BRASS)

part("conductor_bridge", "Two terminal conductive bridge")
for x in (-0.1, 0.1):
    turned(
        "terminal",
        (x, 0, 0),
        [
            (0.042, 0, EDGE),
            (0.045, 0.009, MID),
            (0.045, 0.021, CUT),
            (0.036, 0.027, FACE),
            (0.036, 0.055, EDGE),
            (0.043, 0.065, MID),
            (0.043, 0.07, FACE),
        ],
        DARK,
        12,
    )
    cyl("binding_post", (x, 0, 0.078), 0.026, 0.029, BRASS, 8)
    box("screw_slot", (x, 0, 0.092), (0.032, 0.005, 0.002), DARK, 0.54)
box("conductor", (0, 0, 0.073), (0.2, 0.034, 0.026), COPPER, trim=True)

part("miniature_spire", "Miniature spire and removable floor disks")
cyl("plinth", (0, 0, 0.025), 0.15, 0.05, DARK, 12)
for z, r in ((0.08, 0.12), (0.14, 0.10), (0.20, 0.08), (0.26, 0.06)):
    turned(
        "floor",
        (0, 0, z),
        [
            (r, -0.031, EDGE),
            (r, -0.021, CUT),
            (r * 0.87, -0.017, MID),
            (r * 0.87, 0.013, SHADE),
            (r, 0.021, EDGE),
            (r, 0.026, FACE),
        ],
        BRASS,
        8,
    )
    for i in range(4):
        a = tau * (i + 0.5) / 4
        box("window", (0.82 * r * cos(a), 0.82 * r * sin(a), z), (0.012, r * 0.19, 0.02), DARK, a)
turned(
    "spire",
    (0, 0, 0),
    [(0.048, 0.284, EDGE), (0.048, 0.296, MID), (0.012, 0.379, EDGE), (0.007, 0.405, FACE)],
    COPPER,
    8,
)

part("lift_basket", "Railed dumbwaiter basket")
box("floor", (0, 0, 0.025), (0.22, 0.2, 0.05), WOOD, trim=True)
for x in (-0.09, 0.09):
    for y in (-0.08, 0.08):
        turned(
            "post",
            (x, y, 0),
            [
                (0.014, 0.045, EDGE),
                (0.014, 0.064, MID),
                (0.008, 0.075, MID),
                (0.008, 0.213, EDGE),
                (0.013, 0.225, FACE),
                (0.013, 0.24, MID),
            ],
            DARK,
            6,
        )
for y in (-0.08, 0.08):
    for z in (0.097, 0.23):
        bar("rail", (-0.09, y, z), (0.09, y, z), 0.012, BRASS)
for x in (-0.09, 0.09):
    bar("rail", (x, -0.08, 0.23), (x, 0.08, 0.23), 0.012, BRASS)
    for s in (-1, 1):
        bar("brace", (x, -s * 0.08, 0.057), (x, s * 0.08, 0.223), 0.01, COPPER)

part("fog_mirror", "Framed mirror with stylized steam curls")
box("frame", (0, 0, 0.025), (0.23, 0.19, 0.05), BRASS, trim=True)
box("mirror", (0, 0, 0.055), (0.19, 0.15, 0.012), BLUE, trim=True)
for x in (-0.06, 0, 0.06):
    points = [(x + 0.011 * sin(i * tau / 7), -0.046 + i * 0.013, 0.065) for i in range(8)]
    for a, b in itertools.pairwise(points):
        bar("fog_stroke", a, b, 0.007, IVORY)


# The runtime isolates these objects to move, replace, reuse or hide them.
def join_fixed_pieces() -> None:
    separate = {
        "base",
        "shaft",
        "left_bow",
        "right_bow",
        "shutter",
        "stencil_slot",
        "glow_core",
        "needle",
        "pointer",
        "valve_body",
        "float",
        "weight",
        "knob",
        "rod",
        "bob",
        "rail",
        "floor",
    }
    groups = {}
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        name = obj.name.split(".")[0]
        if name in separate:
            continue
        key = obj.parent, obj.data.materials[0], name == "pin"
        groups.setdefault(key, []).append(obj)
    for group in groups.values():
        if len(group) < 2:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in group:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        bpy.ops.object.join()
    bpy.ops.object.select_all(action="DESELECT")


def inspect(obj: Object) -> dict:
    meshes = [c for c in obj.children_recursive if c.type == "MESH"]
    points = [child.matrix_world @ v.co for child in meshes for v in child.data.vertices]
    lo = [min(v[i] for v in points) for i in range(3)]
    hi = [max(v[i] for v in points) for i in range(3)]
    return {
        "bounds_min_m": lo,
        "bounds_max_m": hi,
        "dimensions_m": [hi[i] - lo[i] for i in range(3)],
        "moving_pivots": [
            {"name": c.name, "position_m": list(c.location)} for c in obj.children if c.type == "EMPTY"
        ],
        "triangles": sum(len(p.vertices) - 2 for c in meshes for p in c.data.polygons),
        "meshes": len(meshes),
    }


# Sample actual authored tooth polygons as a counterrotating pair at pitch distance.
def outline(n: int) -> list[tuple[float, float]]:
    obj = bpy.data.objects["gear_" + {12: "small", 18: "medium", 24: "large"}[n]]
    teeth = next(c for c in obj.children if c.type == "MESH" and c.name.startswith("teeth"))
    return [(v.co.x, v.co.y) for v in list(teeth.data.vertices)[: 5 * n]]


def rotate2(points: list, angle: float, offset: float) -> list:
    c, s = math.cos(angle), math.sin(angle)
    return [(offset + x * c - y * s, x * s + y * c) for x, y in points]


def edges_cross(a: list, b: list) -> bool:
    def cross(p: tuple, q: tuple, r: tuple) -> float:
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    for i, p in enumerate(a):
        q = a[(i + 1) % len(a)]
        for j, r in enumerate(b):
            t = b[(j + 1) % len(b)]
            if (
                max(p[0], q[0]) < min(r[0], t[0])
                or max(r[0], t[0]) < min(p[0], q[0])
                or max(p[1], q[1]) < min(r[1], t[1])
                or max(r[1], t[1]) < min(p[1], q[1])
            ):
                continue
            if cross(p, q, r) * cross(p, q, t) < 0 and cross(r, t, p) * cross(r, t, q) < 0:
                return True
    return False


gear_checks = []
for n, m in ((12, 18), (18, 24), (12, 24)):
    a, b = outline(n), outline(m)
    distance = (n + m) * 0.027 / 2
    phase_found = None
    for phase in range(24):
        phase_angle = math.pi + 2 * math.pi * phase / (24 * m)
        if all(
            not edges_cross(
                rotate2(a, 2 * math.pi * k / (96 * n), 0),
                rotate2(b, phase_angle - (2 * math.pi * k / (96 * n)) * n / m, distance),
            )
            for k in range(96)
        ):
            phase_found = phase_angle
            break
    assert phase_found is not None, "No collision-free sampled gear phase: " + str((n, m))
    gear_checks.append(
        {
            "teeth": [n, m],
            "center_distance_m": distance,
            "phase_b_radians": phase_found,
            "b_rotation_per_a": -n / m,
            "samples_per_tooth": 96,
            "edge_intersections": 0,
        }
    )
profiles = {f"gear_{name}": outline(n) for n, name in ((12, "small"), (18, "medium"), (24, "large"))}
join_fixed_pieces()
bpy.context.view_layer.update()
items = [{"id": obj.name, "description": desc, "pivot": pivot, **inspect(obj)} for obj, desc, pivot in roots]
total = sum(item["triangles"] for item in items)
print("INSTRUMENTS", len(items), total, "triangles", sum(item["meshes"] for item in items), "meshes")
assert len(items) == 34 and total < 30000
blend_path = os.path.join(args.out, "puzzle-instruments.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)
glb_path = os.path.join(args.out, "puzzle-instruments.glb")
bpy.ops.export_scene.gltf(
    filepath=glb_path,
    export_format="GLB",
    export_lights=False,
    export_cameras=False,
    export_vertex_color="ACTIVE",
    export_yup=True,
)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=glb_path)
bpy.context.view_layer.update()
models = {o.name: o for o in scene.objects if not o.parent}
assert set(models) == {item["id"] for item in items}
for item in items:
    obj = models[item["id"]]
    assert obj.type == "EMPTY" and obj.location.length < 1e-6
    actual = inspect(obj)
    for key in ("bounds_min_m", "bounds_max_m"):
        assert (Vector(actual[key]) - Vector(item[key])).length < 1e-5, (item["id"], key, actual, item)
    for key in ("triangles", "meshes", "moving_pivots"):
        assert actual[key] == item[key], (item["id"], key, actual, item)
    for child in obj.children_recursive:
        if child.type == "MESH":
            assert child.data.uv_layers and child.data.color_attributes
            assert len(child.data.materials) == 1
            assert any(
                n.type == "TEX_IMAGE" and n.image.size[:] == (128, 128)
                for n in child.data.materials[0].node_tree.nodes
            )
    if obj.name in profiles:
        outline_points = {(round(x, 6), round(y, 6)) for x, y in profiles[obj.name]}
        actual_points = {
            (round(p.x, 6), round(p.y, 6))
            for c in obj.children
            if c.type == "MESH"
            for v in c.data.vertices
            if abs((p := c.matrix_world @ v.co).z) < 1e-6
        }
        assert outline_points <= actual_points, obj.name
print("INSTRUMENTS_REIMPORT_OK", len(models), "roots", total, "triangles")

# Review the imported runtime meshes, leaving the saved scene at its mounting origins.
scene.render.engine = "BLENDER_EEVEE"
scene.eevee.taa_render_samples = 16
scene.render.resolution_percentage = 100
world = scene.world
world.node_tree.nodes["Background"].inputs[0].default_value = (0.069, 0.049, 0.039, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.75
for location, energy, size, color in (
    ((-4, -6, 6), 1200, 5, (1, 0.84, 0.64)),
    ((4, 2, 5), 1500, 4, (1, 0.82, 0.59)),
    ((2, -5, 1), 500, 4, (1, 0.92, 0.82)),
):
    bpy.ops.object.light_add(type="AREA", location=location)
    light = bpy.context.object
    light.rotation_euler = (-light.location).to_track_quat("-Z", "Y").to_euler()
    light.data.energy = energy
    light.data.size = size
    light.data.color = color
bpy.ops.object.camera_add()
cam = bpy.context.object
cam.data.type = "ORTHO"
scene.camera = cam
label_mat = bpy.data.materials.new("preview_ink")
label_mat.diffuse_color = (0.92, 0.76, 0.51, 1)


def review(view: str, loc: Point, names: list[str], cols: int, width: int, height: int) -> str:
    rows = math.ceil(len(names) / cols)
    cam.location = loc
    cam.rotation_euler = (-cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.ortho_scale = max(cols, rows * width / height) * 1.025
    q = cam.rotation_euler.to_quaternion()
    right = q @ Vector((1, 0, 0))
    up = q @ Vector((0, 1, 0))
    for obj in scene.objects:
        if obj.type == "FONT":
            obj.hide_render = True
    for name, obj in models.items():
        for child in obj.children_recursive:
            child.hide_render = name not in names
    for i, name in enumerate(names):
        obj = models[name]
        obj.scale = (1, 1, 1)
        obj.location = (0, 0, 0)
        bpy.context.view_layer.update()
        points = [
            c.matrix_world @ v.co for c in obj.children_recursive if c.type == "MESH" for v in c.data.vertices
        ]
        x = [v.dot(right) for v in points]
        y = [v.dot(up) for v in points]
        scale = min(0.85 / (max(x) - min(x)), 0.715 / (max(y) - min(y)))
        center = (right * (min(x) + max(x)) + up * (min(y) + max(y))) / 2
        obj.scale = (scale, scale, scale)
        cell = right * ((i % cols) - (cols - 1) / 2) + up * ((rows - 1) / 2 - i // cols + 0.06)
        obj.location = cell - center * scale
        bpy.ops.object.text_add(location=cell - up * 0.467)
        label = bpy.context.object
        label.rotation_euler = cam.rotation_euler
        label.data.body = name.replace("_", " ").title()
        label.data.align_x = "CENTER"
        label.data.size = 0.066
        label.data.materials.append(label_mat)
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.filepath = os.path.join(args.out, f"puzzle-instruments-{view}.png")
    bpy.ops.render.render(write_still=True)
    return scene.render.filepath


contact = review("contact", (6, -12, 10), [item["id"] for item in items], 6, 2400, 2400)
side = review(
    "side",
    (-5, -14, 4),
    [
        "winding_key",
        "winding_arbor",
        "carrier_capsule",
        "whistle_chime",
        "float_chamber",
        "balance_scale",
        "dual_pendulum",
        "pinned_drum",
    ],
    4,
    2200,
    1200,
)
manifest = {
    "schema": 1,
    "description": "Clockwork Spire puzzle instruments in worked brass, copper and enamel.",
    "frame": "Blender Z-up, metres; GLB Y-up",
    "generator": "scripts/assets/build-puzzle-instruments.py",
    "blender": bpy.app.version_string,
    "material_palette": [m.name for m in (BRASS, DARK, COPPER, IVORY, BLUE, RED, WOOD)],
    "pieces": items,
    "gear_kinematics": gear_checks,
    "total_triangles": total,
    "reimport": "passed",
    "finish": "Seven embedded 128 px painted albedos and per-corner COLOR_0 wear.",
    "hashes": {
        Path(p).name: hashlib.sha256(Path(p).read_bytes()).hexdigest()
        for p in (__file__, blend_path, glb_path, contact, side)
    },
    "notes": [
        "The common-module trapezoid teeth passed sampled edge-intersection checks. Continuous clearance and contact forces are unverified.",
        "Owner review is pending.",
    ],
}
Path(args.out, "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
