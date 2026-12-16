"""Build the six salon displays with Blender in factory-startup background mode.

Run blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/assets/build-salon-kit.py
from the repository root. Pass -- --promote to also refresh the runtime copy.
Dimensions at the design stage are glTF millimetres, Y up and Z toward the viewer.
"""

from __future__ import annotations

import json
import runpy
import struct
import sys
from math import cos, pi, sin, tau
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "assets-source/props/salon-kit/staging"
GLB = OUT / "salon-kit.glb"
RUNTIME = ROOT / "public/assets/props/salon-kit/salon-kit.glb"
sys.path.insert(0, str(HERE))
from finish_surfaces import noise, png

kit = runpy.run_path(str(HERE / "build-roadmap-kit.py"))
Part, star, sha = (kit[key] for key in ("Part", "star", "sha"))
Point = tuple[float, float, float]
HIGH = False
TILE = 160
(
    GILT,
    JET,
    COPPER,
    JADE,
    WOOD,
    BONE,
    RUBY,
    SILVER,
    LAPIS,
    GLASS,
    LIGHT,
    GOLD,
    LEAF,
    LIME,
    PINK,
    SAFFRON,
    INLAY,
    SCORE,
    CHART,
    SOIL,
) = range(20)
FINISHES = [
    ("chased brass", (201, 136, 62), 0.35, 0.56),
    ("ebony", (49, 33, 29), 0.52, 0.08),
    ("copper", (165, 77, 41), 0.44, 0.38),
    ("malachite", (31, 105, 68), 0.32, 0.12),
    ("walnut", (114, 59, 37), 0.51, 0),
    ("ivory", (241, 217, 164), 0.48, 0.02),
    ("garnet", (155, 34, 42), 0.31, 0.13),
    ("pewter", (192, 172, 138), 0.36, 0.5),
    ("lapis", (38, 55, 105), 0.31, 0.08),
    ("leaded glass", (63, 107, 82), 0.22, 0.29),
    ("lamplight", (255, 183, 72), 0.35, 0.06),
    ("gold leaf", (251, 200, 98), 0.31, 0.42),
    ("fern", (34, 112, 51), 0.55, 0),
    ("citron", (108, 152, 53), 0.55, 0),
    ("camellia", (225, 61, 65), 0.44, 0),
    ("saffron", (252, 150, 38), 0.49, 0),
    ("marquetry", (97, 44, 27), 0.47, 0),
    ("score", (240, 214, 162), 0.75, 0),
    ("astrolabe", (34, 43, 80), 0.43, 0.09),
    ("earth", (57, 36, 26), 0.86, 0),
]


def atlas() -> bpy.types.Material:
    maps = {
        key: np.zeros((5 * TILE, 4 * TILE, 3))
        for key in ("albedo", "normal", "orm", "emissive")
    }
    y, x = (np.indices((TILE, TILE)) + 0.5) / TILE
    u, v = (x - 0.5) / 0.45, (y - 0.5) / 0.45
    radius, phi = np.hypot(u, v), np.arctan2(v, u)
    edge = np.clip((np.maximum(abs(u), abs(v)) - 0.65) / 0.35, 0, 1)
    for i, (_, rgb, rough, metal) in enumerate(FINISHES):
        rng = np.random.default_rng(i + 742)
        cloud, grain, brush = [
            noise(rng, x, y, *size) for size in ((5, 5), (67, 63), (8, 96))
        ]
        relief = 0.025 * grain + 0.025 * brush
        tone = 0.085 * cloud + 0.035 * grain + 0.035 * brush - 0.14 * edge
        ao = 0.98 - 0.14 * edge - 0.08 * np.maximum(0, -grain)
        if i in (WOOD, INLAY):
            grainline = v + 0.084 * cloud + 0.082 * np.sin(3 * u + v)
            ring = (0.5 + 0.5 * np.cos(60 * grainline + 1.8 * brush)) ** 6
            tone += 0.14 * brush + 0.07 * cloud - 0.24 * ring
            relief += 0.034 * brush - 0.045 * ring
        if i in (GILT, GOLD, SILVER, COPPER):
            tone += (
                0.17 * np.cos(6 * u + v)
                + 0.25 * np.exp(-(((u + 0.32 + 0.07 * v) / 0.12) ** 2))
                - 0.065 * v
            )
        if i in (GLASS, JADE, RUBY, LAPIS):
            glint = u - 0.57 * v
            tone += (
                0.68 * np.exp(-(((glint + 0.35) / 0.2) ** 2))
                + 0.47 * np.exp(-(((glint + 0.09) / 0.06) ** 2))
                + 0.16 * v
            )
            relief *= 0.25
        if i in (LEAF, LIME, PINK, SAFFRON):
            vein = np.exp(-((u / 0.055) ** 2))
            ribs = (0.5 + 0.5 * np.cos(26 * (v - 0.63 * abs(u)))) ** 4
            tone += 0.24 * v + 0.35 * vein + 0.14 * ribs - 0.19 * abs(u)
            relief += 0.19 * vein + 0.085 * ribs
        color = np.array(rgb) * (1 + tone[:, :, None])
        if i in (INLAY, CHART):
            if i == CHART:
                marks = (
                    (abs(radius - 0.87) < 0.021)
                    | (abs(radius - 0.72) < 0.011)
                    | ((radius > 0.76) & (radius < 0.94) & (np.cos(48 * phi) > 0.81))
                )
                marks |= (abs(radius - 0.41 - 0.105 * np.cos(8 * phi)) < 0.018) | (
                    abs(radius - 0.56 + 0.085 * np.cos(8 * phi)) < 0.018
                )
                marks |= (abs(radius - 0.245) < 0.017) | (
                    (np.cos(8 * phi) > 0.94) & (radius < 0.67)
                )
            else:
                q = np.maximum(abs(u), abs(v))
                marks = (
                    (abs(q - 0.86) < 0.018)
                    | (abs(q - 0.76) < 0.009)
                    | (abs(abs(u) + abs(v) - 0.64) < 0.018)
                )
                marks |= (np.abs(radius - 0.34 - 0.11 * np.cos(4 * phi)) < 0.02) | (
                    radius < 0.074
                )
                for a in (-1, 1):
                    for b in (-1, 1):
                        marks |= (
                            abs(np.hypot(u - 0.62 * a, v - 0.62 * b) - 0.135) < 0.018
                        )
            color[marks] = np.array([228, 161, 69]) * (1 + 0.14 * cloud[marks, None])
            relief += 0.24 * marks
        elif i == SCORE:
            ink = np.zeros_like(x, dtype=bool)
            for row in (-0.69, -0.26, 0.17, 0.6):
                for j in range(5):
                    ink |= (abs(v - row - j * 0.043) < 0.007) & (abs(u) < 0.81)
                for j in range(10):
                    ax, ay = -0.72 + j * 0.16, row + rng.integers(0, 8) * 0.0215
                    ink |= (np.hypot(u - ax, 1.5 * (v - ay)) < 0.043) | (
                        (abs(u - ax - 0.037) < 0.009) & (v > ay) & (v < ay + 0.13)
                    )
            color[ink] = [61, 37, 24]
        row, col = divmod(i, 4)
        tile = np.s_[row * TILE : (row + 1) * TILE, col * TILE : (col + 1) * TILE]
        dy, dx = np.gradient(relief)
        normal = np.stack((-dx * 1.8, -dy * 1.8, np.ones_like(x)), axis=2)
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        maps["albedo"][tile] = color
        maps["normal"][tile] = 127.5 * (1 + normal)
        maps["orm"][tile] = 255 * np.stack(
            (ao, rough + 0.045 * cloud + 0.024 * grain, np.full_like(x, metal)), axis=2
        )
        if i == LIGHT:
            maps["emissive"][tile] = np.array([255, 171, 66]) * (
                1 - 0.28 * radius[:, :, None]
            )
    mat = bpy.data.materials.new("SalonFinishes")
    mat.use_backface_culling = True
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
    shader = nodes.get("Principled BSDF")
    tex = {}
    for name, pixels in maps.items():
        path = OUT / f"salon-kit.{name}.png"
        png(path, pixels)
        image = bpy.data.images.load(str(path))
        image.colorspace_settings.name = (
            "sRGB" if name in ("albedo", "emissive") else "Non-Color"
        )
        image.pack()
        image.filepath_raw = "//" + path.name
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        tex[name] = node.outputs["Color"]
    link(tex["albedo"], shader.inputs["Base Color"])
    link(tex["emissive"], shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = 1.8
    split = nodes.new("ShaderNodeSeparateColor")
    link(tex["orm"], split.inputs[0])
    link(split.outputs[1], shader.inputs["Roughness"])
    link(split.outputs[2], shader.inputs["Metallic"])
    group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    group.interface.new_socket(
        name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat"
    )
    out = nodes.new("ShaderNodeGroup")
    out.node_tree = group
    link(split.outputs[0], out.inputs[0])
    normal = nodes.new("ShaderNodeNormalMap")
    link(tex["normal"], normal.inputs["Color"])
    link(normal.outputs[0], shader.inputs["Normal"])
    return mat


def rotate(p: Part, start: int, pivot: Point, angle: float, axis: str) -> None:
    matrix = Matrix.Rotation(angle, 3, axis)
    center = Vector(pivot)
    p.vertices[start:] = [
        tuple(center + matrix @ (Vector(v) - center)) for v in p.vertices[start:]
    ]


def orb(
    p: Part, center: Point, r: float, finish: int, n: int = 12, aspect: float = 1
) -> None:
    x, y, z = center
    k = (n // 2 if n >= 12 else 4) * (2 if HIGH else 1)
    profile = [
        (
            y - r * aspect * cos(pi * (i + 0.07) / (k + 0.14)),
            r * sin(pi * (i + 0.07) / (k + 0.14)),
        )
        for i in range(k + 1)
    ]
    p.turn(x, z, profile, finish, n)


def pin(p: Part, x: float, y: float, d: float, r: float, paint: int = RUBY) -> None:
    p.disc(x, y, d, r, 0.31 * r, GILT, 8 if r < 35 and not HIGH else 12)
    p.disc(
        x, y, d + 0.24 * r, r * 0.74, 0.35 * r, paint, 8 if r < 35 and not HIGH else 12
    )


def finial(p: Part, x: float, y: float, d: float, r: float, paint: int = GOLD) -> None:
    p.turn(
        x,
        d,
        [
            (y, r),
            (y + r * 0.42, r * 0.94),
            (y + r * 0.85, r * 0.48),
            (y + r * 1.35, r * 0.6),
        ],
        GILT,
        10,
    )
    orb(p, (x, y + 1.93 * r, d), r * 0.79, paint, 10, 1.18)
    p.turn(
        x,
        d,
        [(y + 2.5 * r, 0.51 * r), (y + 3 * r, 0.53 * r), (y + 4 * r, 0.06 * r)],
        GOLD,
        8,
    )


def candle(p: Part, x: float, y: float, z: float, s: float = 1) -> None:
    p.turn(
        x,
        z,
        [
            (y + h * s, r * s)
            for h, r in [
                (0, 61),
                (14, 61),
                (34, 24),
                (106, 17),
                (128, 66),
                (140, 69),
                (159, 39),
            ]
        ],
        GILT,
        12,
    )
    p.turn(
        x,
        z,
        [(y + 148 * s, 31 * s), (y + 266 * s, 30 * s), (y + 271 * s, 23 * s)],
        BONE,
        10,
    )
    p.turn(
        x,
        z,
        [
            (y + 268 * s, 4 * s),
            (y + 293 * s, 18 * s),
            (y + 310 * s, 14 * s),
            (y + 353 * s, 2 * s),
        ],
        LIGHT,
        8,
    )


def medallion(p: Part, x: float, y: float, d: float, r: float, paint: int) -> None:
    p.disc(x, y, d, r, 26, GILT, 24)
    p.disc(x, y, d + 22, 0.91 * r, 13, paint, 24)
    p.ring(x, y, d + 28, 0.81 * r, 0.035 * r, 11, GOLD, n=24)
    star(p, x, y, d + 34, 0.7 * r, GOLD, 8)
    pin(p, x, y, d + 34 + 0.059 * r, 0.28 * r, LIGHT)


def meridian(p: Part) -> None:
    p.turn(
        0,
        0,
        [(0, 660), (52, 660), (80, 628), (115, 620), (147, 563), (192, 541)],
        WOOD,
        24,
    )
    p.turn(0, 0, [(52, 668), (72, 669), (92, 634)], GILT, 24)
    p.turn(0, 0, [(160, 565), (192, 576), (209, 564)], GOLD, 24)
    p.turn(0, 0, [(190, 520), (280, 453), (640, 415), (690, 487)], WOOD, 32, 8)
    p.turn(0, 0, [(229, 519), (260, 483), (272, 480)], GILT, 24)
    p.turn(0, 0, [(594, 452), (641, 482), (679, 554), (720, 567)], GILT, 24)
    p.turn(0, 0, [(696, 569), (733, 590), (789, 590), (820, 558)], LAPIS, 24)
    p.turn(0, 0, [(716, 594), (734, 600)], GOLD, 24)
    p.turn(0, 0, [(790, 591), (802, 593), (824, 565)], GOLD, 24)
    p.turn(0, 0, [(813, 412), (854, 352), (882, 206), (953, 154), (998, 142)], GILT, 24)
    for i in range(12):
        k = len(p.vertices)
        p.box((0, 425, 443), (195, 292, 60), INLAY, 30, 12)
        p.disc(0, 434, 468, 85, 16, CHART, 16)
        star(p, 0, 758, 589, 24, GOLD)
        p.turn(113, 421, [(261, 29), (313, 21), (556, 18), (613, 31)], GOLD, 8)
        rotate(p, k, (0, 0, 0), tau * i / 12, "Y")
    center = (0, 1775, 0)
    for side in (-1, 1):
        x = side * 869
        p.rod((side * 382, 799, 0), (x, 1144, 0), 83, WOOD, 12, 52)
        p.rod((side * 487, 804, 0), (x, 1090, 0), 32, GOLD, 8)
        p.turn(
            x,
            0,
            [(1056, 53), (1144, 95), (1260, 46), (1640, 44), (1734, 73), (1812, 67)],
            GILT,
            12,
        )
        p.turn(x, 0, [(1260, 47), (1286, 54), (1621, 54), (1640, 47)], LAPIS, 12)
        p.rod((side * 697, 1775, 0), (x, 1775, 0), 50, GOLD, 12)
        pin(p, x, 1775, 34, 91, LAPIS)
        star(p, x, 1775, 86, 50, GOLD)
        finial(p, x, 1810, 0, 55, LIGHT)
    p.ring(0, 1775, -41, 817, 53, 82, GILT, n=64)
    p.ring(0, 1775, 39, 806, 29, 8, LAPIS, n=64)
    for i in range(48):
        a = tau * i / 48
        star(p, 792 * cos(a), 1775 + 792 * sin(a), 46, 24 if i % 4 == 0 else 11, GOLD)
    outer_axis, outer_radius = Vector((0, 0, 1)), 789
    for radius, rx, ry, rz, paint, w in [
        (703, 1.29, 0, 0.32, GOLD, 46),
        (652, -0.33, 1.12, -0.43, GILT, 34),
        (565, -0.89, -0.62, -0.36, COPPER, 42),
        (497, 0.21, 0.59, 0.36, GOLD, 28),
        (399, 1.03, -0.52, 0.07, GILT, 26),
    ]:
        k = len(p.vertices)
        p.ring(0, 1775, -w * 0.72, radius, w, w * 1.44, paint, n=44)
        if radius == 703:
            for j in range(12):
                a = tau * j / 12
                pin(
                    p,
                    (radius - 22) * cos(a),
                    1775 + (radius - 22) * sin(a),
                    31,
                    24,
                    LAPIS,
                )
        axis = Vector((0, 0, 1))
        for ax, angle in zip("XYZ", (rx, ry, rz), strict=True):
            rotate(p, k, center, angle, ax)
            axis = Matrix.Rotation(angle, 3, ax) @ axis
        # The common diameter in both ring planes is the only valid bearing axis.
        bearing = outer_axis.cross(axis).normalized()
        for sign in (-1, 1):
            start = Vector(center) + bearing * (sign * (radius - w / 2))
            end = Vector(center) + bearing * (sign * outer_radius)
            p.rod(tuple(start), tuple(end), 14, GOLD, 8)
            orb(p, tuple(start), 29, GILT, 8)
        outer_axis, outer_radius = axis, radius - w / 2
    stem = outer_axis.cross(Vector((0, 0, 1))).normalized() * outer_radius
    p.rod(tuple(Vector(center) - stem), tuple(Vector(center) + stem), 17, GOLD, 12)
    p.rod((-299, 1055, 0), (299, 2495, 0), 19, GILT, 12)
    for x, y, r, mat in [
        (-415, 1655, 78, LAPIS),
        (401, 1915, 53, RUBY),
        (-245, 2195, 47, JADE),
    ]:
        p.rod(center, (x, y, 0), 13, GOLD)
        orb(p, (x, y, 0), r, mat)
        p.ring(x, y, -8, r * 1.28, 9, 16, GOLD, n=16)
    star(p, 0, 1775, -22, 338, GOLD, 16)
    orb(p, center, 201, LIGHT, 20)
    p.ring(0, 1775, -14, 217, 22, 32, GILT, n=36)
    finial(p, 0, 2579, 0, 51, GOLD)


def scope(p: Part) -> None:
    for x, d in [(-476, 315), (488, 315), (8, -315)]:
        p.turn(x, d, [(0, 73), (26, 76), (78, 47)], GILT, 10)
        p.rod((x, 63, d), (x * 0.1, 1060, d * 0.1), 37, WOOD, 10, 58)
        p.rod((x * 0.89, 193, d * 0.89), (x * 0.83, 259, d * 0.83), 48, GOLD, 10)
        p.rod((x * 0.65, 452, d * 0.65), (0, 359, 0), 19, GILT)
    p.turn(0, 0, [(317, 155), (360, 205), (388, 207), (400, 143)], WOOD, 16)
    p.turn(0, 0, [(370, 210), (388, 212)], GOLD, 16)
    k = len(p.vertices)
    p.disc(0, 400, 0, 140, 13, CHART, 20)
    rotate(p, k, (0, 400, 0), -pi / 2, "X")
    for j in range(3):
        k = len(p.vertices)
        p.rod((0, 403, 0), (0, 403, 128), 9, GOLD, 6)
        rotate(p, k, (0, 400, 0), tau * j / 3, "Y")
    p.turn(0, 0, [(405, 27), (435, 24), (454, 7)], GILT, 10)
    p.turn(
        0,
        0,
        [
            (944, 154),
            (988, 161),
            (1022, 137),
            (1081, 166),
            (1119, 161),
            (1135, 99),
            (1350, 78),
        ],
        GILT,
        20,
    )
    p.turn(0, 0, [(1020, 153), (1057, 155)], JET, 20)
    for s in (-1, 1):
        p.rod((0, 1111, 0), (0, 1360, s * 154), 58, WOOD, 12, 41)
    p.rod((0, 1370, -211), (0, 1370, 210), 57, GILT, 16)
    k = len(p.vertices)

    def barrel(
        a: float, b: float, r: float, paint: int, r2: float | None = None
    ) -> None:
        p.rod((a, 1370, 0), (b, 1370, 0), r, paint, 20, r2)

    barrel(-730, -344, 43, JET)
    barrel(-720, -674, 66, GILT)
    barrel(-631, -513, 58, GOLD)
    barrel(-541, -237, 82, COPPER, 101)
    barrel(-387, 533, 117, GILT, 166)
    barrel(-336, 460, 125, LAPIS, 164)
    for a, r in [
        (-411, 130),
        (-341, 140),
        (-262, 143),
        (215, 163),
        (269, 169),
        (422, 181),
    ]:
        barrel(a, a + 23, r, GOLD)
    barrel(479, 614, 167, GILT, 205)
    barrel(604, 665, 208, GOLD)
    for j in range(12):
        k2 = len(p.vertices)
        p.rod((556, 1370, 181), (556, 1370, 196), 13, GOLD, 8)
        rotate(p, k2, (0, 1370, 0), tau * j / 12, "X")
    barrel(662, 670, 181, JET)
    barrel(669, 677, 158, GLASS)
    p.rod((-250, 1451, 0), (-250, 1568, 0), 18, GOLD)
    p.rod((161, 1472, 0), (161, 1568, 0), 18, GOLD)
    p.rod((-344, 1568, 0), (233, 1568, 0), 32, GILT, 12, 49)
    p.rod((213, 1568, 0), (240, 1568, 0), 55, GOLD, 12)
    rotate(p, k, (0, 1370, 0), 0.54, "Z")
    rotate(p, k, (0, 1370, 0), -0.33, "Y")
    medallion(p, 0, 1370, 184, 147, CHART)
    p.ring(0, 1370, 149, 233, 23, 29, GILT, pi, 2 * pi, n=32)
    p.rod((0, 1370, 185), (-156, 1207, 185), 12, GOLD)
    pin(p, -156, 1207, 174, 30, LAPIS)


def pipe(
    p: Part, x: float, d: float, y: float, top: float, r: float, finish: int
) -> None:
    mouth = y + 2.55 * r
    p.turn(
        x,
        d,
        [
            (y, 0.24 * r),
            (mouth - 0.35 * r, 0.94 * r),
            (mouth + 0.15 * r, r),
            (top - 11, r),
            (top, 0.92 * r),
        ],
        finish,
        12 if HIGH else 8,
    )
    for h in (mouth - 0.17 * r, top - 0.58 * r):
        p.turn(x, d, [(h, 1.04 * r), (h + 0.32 * r, 1.05 * r)], GOLD, 12 if HIGH else 8)
    p.turn(x, d, [(top - 4, 0.82 * r), (top + 1, 0.8 * r)], JET, 12 if HIGH else 8)
    p.relief(
        [
            (x - 0.68 * r, mouth + 0.2 * r),
            (x + 0.68 * r, mouth + 0.2 * r),
            (x + 0.56 * r, mouth + 0.79 * r),
            (x, mouth + 1.24 * r),
            (x - 0.56 * r, mouth + 0.79 * r),
        ],
        d + 0.58 * r,
        d + r + 1,
        JET,
    )
    p.box((x, mouth + 0.16 * r, d + 0.94 * r), (1.5 * r, 0.15 * r, 0.21 * r), GOLD)


def keys(p: Part, y: float, z: float, n: int, pitch: float) -> None:
    p.box((0, y - 22, z), (n * pitch + 42, 39, 196), JET, 5, 5)
    for i in range(n):
        x = (i - (n - 1) / 2) * pitch
        p.box((x, y, z), (pitch - 2, 23, 172), BONE, 2 if HIGH else 0)
        if i % 7 not in (2, 6) and i < n - 1:
            p.box(
                (x + pitch / 2, y + 19, z - 28),
                (pitch * 0.59, 27, 106),
                JET,
                2 if HIGH else 0,
            )


def organ(p: Part) -> None:
    for h, w, t, y, m in [
        (128, 2220, 879, 64, JET),
        (53, 2260, 915, 139, GILT),
        (671, 2110, 771, 498, WOOD),
        (72, 2198, 874, 841, GILT),
        (127, 2206, 824, 931, WOOD),
        (38, 2260, 874, 1008, GOLD),
    ]:
        p.box((0, y, -158), (w, h, t), m, 18, 11)
    for s in (-1, 1):
        for x in (356, 870):
            p.box((s * x, 493, 245), (430, 570, 67), JET, 40, 12)
            p.box((s * x, 493, 283), (402, 544, 28), GILT, 33, 8)
            p.box((s * x, 493, 296), (373, 514, 31), INLAY, 29, 11)
        p.box((s * 918, 1381, -377), (422, 784, 331), WOOD, 30, 16)
        p.box((s * 918, 1381, -187), (390, 739, 70), GILT, 33, 13)
        p.box((s * 918, 1381, -146), (361, 712, 38), INLAY, 26, 10)
        p.box((s * 825, 1057, 206), (418, 82, 382), WOOD, 19, 9)
        p.box((s * 825, 1102, 206), (430, 28, 386), GILT, 10, 7)
        candle(p, s * 883, 1113, 218, 1.28)
        candle(p, s * 716, 1113, 244, 0.89)
        p.box((s * 872, 1777, -258), (491, 92, 600), GILT, 18, 8)
        for j in range(5):
            x = s * (872 + (j - 2) * 89)
            pipe(
                p,
                x,
                -135 + 72 * cos((j - 2) * 0.61),
                1815,
                2390 - abs(j - 2) * 99,
                42,
                GILT,
            )
        for j in (-1, 1):
            x = s * (872 + j * 220)
            p.turn(x, -7, [(1811, 44), (1883, 31), (2275, 32), (2312, 43)], WOOD, 12)
            finial(p, x, 2299, -7, 41, GOLD)
        p.ring(s * 872, 2239, -43, 249, 42, 77, GILT, 0, pi, n=32)
        p.ring(s * 872, 2239, 26, 236, 14, 19, GOLD, 0, pi, n=32)
        finial(p, s * 872, 2464, -6, 49, RUBY)
        medallion(p, s * 918, 1422, -135, 137, RUBY)
    p.relief(
        [
            (-676, 1010),
            (676, 1010),
            (676, 2180),
            (379, 2393),
            (0, 2706),
            (-379, 2393),
            (-676, 2180),
        ],
        -546,
        -360,
        WOOD,
        22,
    )
    p.relief(
        [(-624, 1070), (624, 1070), (624, 2130), (0, 2630), (-624, 2130)],
        -368,
        -335,
        RUBY,
        15,
    )
    for i in range(-6, 7):
        x = i * 94
        pipe(
            p,
            x,
            -180 + 36 * cos(i * pi / 6),
            1126,
            2529 - abs(i) * 92,
            44,
            SILVER if i % 2 else GILT,
        )
    for s in (-1, 1):
        x = s * 631
        p.turn(
            x,
            -58,
            [(1024, 59), (1127, 67), (1252, 41), (2160, 42), (2246, 61)],
            GILT,
            12,
        )
        p.turn(x, -58, [(1278, 44), (2102, 44)], WOOD, 12)
        p.rod((s * 649, 2169, -102), (0, 2708, -102), 46, WOOD, 10)
        p.rod((s * 644, 2139, -48), (0, 2680, -48), 21, GOLD, 8)
        p.rod((s * 649, 2212, -81), (0, 2751, -81), 23, GILT, 8)
        p.relief(
            [(s * 647, 2143), (0, 2678), (0, 2751), (s * 647, 2208)],
            -483,
            -102,
            WOOD,
            8,
        )
        p.box((s * 922, 1392, -552), (316, 599, 39), INLAY, 26, 9)
        p.box((s * 390, 1530, -549), (485, 754, 42), INLAY, 36, 8)
        p.box((s * 510, 471, -554), (871, 508, 33), WOOD, 39, 11)
        p.box((s * 510, 471, -577), (766, 407, 31), INLAY, 29, 9)
    medallion(p, 0, 2600, -70, 184, RUBY)
    p.box((0, 1089, 2), (1290, 157, 448), WOOD, 16, 9)
    for h in (1050, 1150):
        p.box((0, h, 213), (1288, 18, 23), GOLD, 4, 4)
    p.box((0, 841, 376), (1398, 118, 420), WOOD, 22, 14)
    p.box((0, 848, 585), (1397, 28, 15), GOLD, 4, 2)
    for j in range(2):
        keys(p, 924 + 84 * j, 483 - j * 135, 28, 37)
    for s in (-1, 1):
        p.box((s * 606, 971, 402), (141, 210, 354), GILT, 14, 10)
        p.box((s * 606, 972, 578), (119, 181, 27), RUBY, 14, 5)
        for i in range(3):
            for j in (-1, 1):
                pin(p, s * 606 + 27 * j, 922 + i * 51, 588, 20, BONE)
    p.box((0, 1242, 204), (648, 345, 55), JET, 15, 8)
    for s in (-1, 1):
        k = len(p.vertices)
        p.box((s * 145, 1241, 227), (287, 302, 32), RUBY, 9, 4)
        p.box((s * 141, 1242, 251), (273, 285, 20), SCORE, 5)
        rotate(p, k, (0, 1242, 242), 0.096 * s, "Y")
    p.box((0, 1082, 252), (685, 37, 159), GOLD, 6, 6)
    p.box((0, 52, 442), (1192, 101, 362), WOOD, 28, 12)
    for i in range(-9, 10):
        p.box((i * 58, 115, 466), (49, 39, 276), GILT if i % 3 else JET, 0, 5)


def bezier(a: Point, b: Point, c: Point, d: Point, t: float) -> Vector:
    return (
        (1 - t) ** 3 * Vector(a)
        + 3 * t * (1 - t) ** 2 * Vector(b)
        + 3 * t * t * (1 - t) * Vector(c)
        + t**3 * Vector(d)
    )


def sweep(
    p: Part,
    points: list[Vector],
    radii: list[float],
    paint: int,
    n: int = 8,
    depth: float = 1,
) -> None:
    rows = []
    for j, (v, r) in enumerate(zip(points, radii, strict=True)):
        tangent = (
            points[min(len(points) - 1, j + 1)] - points[max(j - 1, 0)]
        ).normalized()
        side = Vector((-tangent.y, tangent.x, 0)).normalized()
        up = tangent.cross(side)
        rows.append(
            [
                tuple(v + r * (side * cos(tau * i / n) + depth * up * sin(tau * i / n)))
                for i in range(n)
            ]
        )
    p.shell(rows, paint)


def harp(p: Part) -> None:
    for y, w, h, d, finish in [
        (46, 1180, 92, 576, WOOD),
        (96, 1226, 37, 598, GILT),
        (151, 1158, 78, 557, INLAY),
        (207, 1120, 46, 500, GOLD),
    ]:
        p.box((0, y, 0), (w, h, d), finish, 15, 12)
    for x in (-442, 443):
        p.turn(x, 0, [(219, 144), (270, 140), (339, 86)], WOOD, 16)
        p.turn(x, 0, [(263, 144), (291, 126)], GOLD, 16)
    p.turn(
        -441,
        0,
        [(307, 112), (375, 93), (423, 64), (1519, 51), (1597, 72), (1672, 63)],
        GILT,
        16,
    )
    p.turn(-441, 0, [(433, 66), (475, 76), (1487, 62), (1525, 54)], RUBY, 16)
    for i in range(8):
        a = tau * i / 8
        p.rod(
            (-441 + 72 * cos(a), 439, 72 * sin(a)),
            (-441 + 58 * cos(a), 1503, 58 * sin(a)),
            9,
            GOLD,
            6,
        )
    for h in (396, 462, 1518, 1565):
        p.turn(-441, 0, [(h, 82), (h + 23, 83)], GOLD, 12)
    base = [(427, 247, 0), (381, 529, 0), (266, 947, 0), (34, 1388, 0)]
    crown = [(-453, 1647, 0), (-136, 1885, 0), (-37, 1214, 0), (342, 1644, 0)]
    ts = np.linspace(0, 1, 33 if HIGH else 16).tolist()
    path = [bezier(*base, t) for t in ts]
    sweep(p, path, [165 - 108 * t for t in ts], WOOD, 12, 1.14)
    for s in (-1, 1):
        seam = [
            pt + Vector((s * (123 - 78 * t), 0, 95 - 50 * t))
            for pt, t in zip(path, ts, strict=True)
        ]
        sweep(p, seam, [18 - 7 * t for t in ts], GOLD, 6)
    for t in (0.15, 0.38, 0.61):
        point = bezier(*base, t)
        pin(p, point.x, point.y, (165 - 108 * t) * 1.093, 46 - 20 * t, JET)
    p.rod((31, 1361, 0), (170, 1510, 0), 71, GILT, 12, 91)
    curve = [bezier(*crown, t) for t in ts]
    sweep(p, curve, [91 - 36 * sin(pi * t) for t in ts], GILT, 12)
    for s in (-1, 1):
        sweep(
            p,
            [
                v + Vector((0, 0, s * (84 - 36 * sin(pi * t))))
                for v, t in zip(curve, ts, strict=True)
            ],
            [17] * len(curve),
            GOLD,
            6,
        )
    for i in range(20):
        top = bezier(*crown, 0.115 + i * 0.0265)
        foot = Vector((top.x, 294 + (top.x + 425) * 0.137, 0))
        p.rod(tuple(foot), tuple(top), 4.3, GOLD if i % 5 else COPPER, 5)
        p.rod(
            (top.x, top.y, 20), (top.x, top.y, 104 - 30 * sin(pi * i / 20)), 14, JET, 6
        )
    p.rod((-445, 276, 0), (404, 378, 0), 55, WOOD, 12, 131)
    p.rod((-388, 311, 48), (361, 433, 99), 15, GOLD, 8)
    medallion(p, -437, 1657, 74, 136, RUBY)
    medallion(p, 328, 1647, 73, 104, RUBY)
    finial(p, -437, 1760, 0, 64, LIGHT)
    finial(p, 331, 1682, 0, 45, GOLD)


def blade(
    p: Part,
    base: Point,
    tip: Point,
    wide: float,
    arch: float,
    paint: int,
    roll: float = 0,
) -> None:
    start, end = Vector(base), Vector(tip)
    axis = (end - start).normalized()
    side = axis.cross(Vector((0, 0, 1)))
    if side.length < 0.03:
        side = Vector((1, 0, 0))
    side = Matrix.Rotation(roll, 3, axis) @ side.normalized()
    normal = side.cross(axis).normalized()
    rings = []
    for t in np.linspace(0, 1, 8 if HIGH else 4).tolist():
        c = start.lerp(end, t) + normal * arch * sin(t * pi)
        width = wide * (0.035 + sin(pi * t) ** 0.76 * (0.69 + 0.52 * t))
        rings.append(
            [
                tuple(c + side * width * u + normal * width * v)
                for u, v in ((-1, 0), (0, 0.31), (1, 0), (0, -0.08))
            ]
        )
    before = len(p.faces)
    p.shell(rings, paint)
    for j, face in enumerate(p.faces[before:-2]):
        coords = []
        for index in face:
            row, column = divmod(index - len(p.vertices) + 4 * len(rings), 4)
            coords.append(
                (
                    (paint % 4 + 0.5 + 0.446 * (-1, 0, 1, 0)[column]) / 4,
                    (paint // 4 + 0.05 + 0.9 * row / (len(rings) - 1)) / 3,
                )
            )
        p.uv[before + j] = coords


def flower(p: Part, center: Point, size: float, paint: int, angle: float = 0) -> None:
    x, y, d = center
    k = len(p.vertices)
    for j in range(7):
        a = tau * j / 7
        blade(
            p,
            center,
            (x + cos(a) * size, y + sin(a) * size, d + size * 0.35),
            size * 0.32,
            size * 0.11,
            paint,
            0.13,
        )
    for j in range(5):
        a = tau * (j + 0.44) / 5
        blade(
            p,
            center,
            (x + cos(a) * size * 0.61, y + sin(a) * size * 0.61, d + size * 0.58),
            size * 0.247,
            size * 0.09,
            SAFFRON if paint == PINK else BONE,
            -0.19,
        )
    orb(p, (x, y, d + size * 0.32), size * 0.26, GOLD, 8)
    rotate(p, k, center, -0.33, "X")
    rotate(p, k, center, angle, "Y")


def planter(p: Part, x: float, y: float, d: float, r: float, finish: int) -> None:
    p.turn(
        x,
        d,
        [
            (y + r * h, r * w)
            for h, w in [
                (0, 0.66),
                (0.14, 0.68),
                (0.29, 0.58),
                (0.71, 0.88),
                (0.94, 0.97),
                (1.03, 0.93),
            ]
        ],
        finish,
        12 if HIGH else 8,
    )
    for h, w in ((0.16, 0.69), (0.92, 1.03)):
        p.turn(
            x,
            d,
            [(y + h * r, w * r), (y + (h + 0.096) * r, w * r)],
            GOLD,
            12 if HIGH else 8,
        )
    p.turn(x, d, [(y + r, 0.87 * r), (y + 1.06 * r, 0.88 * r)], SOIL, 12 if HIGH else 8)


def foliage(
    p: Part, center: Point, scale: float, n: int = 11, phase: float = 0
) -> None:
    x, y, d = center
    for j in range(n):
        a = phase + j * 2.39996
        extent = scale * (0.51 + 0.10 * (j % 5))
        tip = (
            x + cos(a) * extent,
            y + scale * (0.25 + 0.17 * (j % 6)),
            d + 0.69 * sin(a) * extent,
        )
        blade(
            p,
            center,
            tip,
            scale * (0.13 + 0.021 * (j % 3)),
            scale * 0.28,
            LIME if j % 3 == 1 else LEAF,
            0.82 * sin(a),
        )


def garden(p: Part) -> None:
    for x in (-863, 863):
        for d in (-416, 416):
            p.turn(
                x, d, [(0, 115), (40, 118), (77, 89), (143, 72), (189, 114)], WOOD, 12
            )
            p.turn(x, d, [(38, 120), (65, 116)], GILT, 12)
    for y, w, h, d, m in [
        (185, 2132, 83, 1116, JET),
        (244, 2177, 48, 1176, GILT),
        (399, 2090, 286, 1040, WOOD),
        (542, 2160, 51, 1110, GILT),
        (599, 2234, 82, 1172, WOOD),
        (640, 2258, 30, 1191, GOLD),
        (668, 2050, 35, 1020, SOIL),
    ]:
        p.box((0, y, 0), (w, h, d), m, 17, 8)
    for j in range(-2, 3):
        x = 383 * j
        p.box((x, 391, 529), (372, 245, 46), GILT, 18, 6)
        p.box((x, 391, 551), (345, 219, 26), INLAY, 17, 6)
        pin(p, x, 391, 560, 45, JADE)
    for x in (-990, 990):
        for d in (-480, 480):
            p.turn(
                x,
                d,
                [(651, 78), (785, 76), (837, 45), (1553, 41), (1684, 67), (1768, 61)],
                GILT,
                12,
            )
            p.turn(x, d, [(820, 49), (849, 55), (1518, 51), (1574, 48)], JADE, 12)
            for y in (800, 1525, 1671):
                p.turn(x, d, [(y, 66), (y + 32, 67)], GOLD, 10)
            finial(p, x, 1808, d, 48, GOLD)
        p.box((x, 1216, 0), (31, 1087, 898), GLASS, 8)
        for y in (956, 1494):
            p.box((x, y, 0), (67, 29, 896), GILT, 4)
        p.box((x, 1757, 0), (147, 122, 1084), GILT, 16, 7)
    for x in (-750, -250, 250, 750):
        p.box((x, 1215, -451), (497, 1097, 48), GLASS, 12)
        p.rod((x - 246, 694, -413), (x + 246, 1773, -413), 14, GILT, 6)
        p.rod((x + 246, 694, -413), (x - 246, 1773, -413), 14, GILT, 6)
    for d in (-480, 480):
        p.box((0, 1761, d), (2080, 106, 122), GILT, 14, 7)
        p.box((0, 1767, d + 54), (1977, 51, 33), JADE, 7, 6)
        p.ring(0, 1768, d - 36, 1002, 50, 72, GILT, 0, pi, 765, 44)
        p.ring(0, 1768, d + 31, 977, 14, 16, GOLD, 0, pi, 740, 44)
    for j in range(12):
        a, b = pi * j / 12, pi * (j + 1) / 12
        rows = []
        for t in (a, b):
            rows.append(
                [
                    ((972 + s) * cos(t), 1768 + (733 + s) * sin(t), d)
                    for s, d in ((0, -480), (19, -480), (19, 480), (0, 480))
                ]
            )
        p.shell(rows, GLASS)
        p.rod(
            (990 * cos(a), 1768 + 751 * sin(a), -473),
            (990 * cos(a), 1768 + 751 * sin(a), 473),
            26,
            GOLD,
            8,
        )
    for x in (-658, 0, 658):
        p.ring(x, 1500, 464, 330, 32, 43, GOLD, 0, pi, 262, 24)
        for s in (-1, 1):
            p.rod((x + s * 319, 1498, 485), (x + s * 319, 1732, 485), 15, GOLD, 8)
        finial(p, x, 1812, 485, 34, LIGHT)
    for x in (-332, 332):
        p.turn(
            x,
            485,
            [(1417, 7), (1483, 47), (1547, 29), (1695, 26), (1746, 52)],
            GILT,
            10,
        )
        orb(p, (x, 1458, 485), 31, LIGHT, 8)
    p.relief(
        [(977 * cos(pi * i / 16), 1768 + 737 * sin(pi * i / 16)) for i in range(17)],
        -480,
        -447,
        GLASS,
    )
    for x in (-499, 0, 499):
        p.box((x, 1201, -483), (49, 1083, 39), GILT)
    for j in range(-3, 4):
        a = pi / 2 + j * 0.33
        x, y = 973 * cos(a), 1768 + 733 * sin(a)
        p.rod((0, 1771, 466), (x, y, 466), 14, GILT, 6)
    medallion(p, 0, 1853, 526, 149, JADE)
    finial(p, 0, 2498, 0, 68, LIGHT)
    for s in (-1, 1):
        x = s * 589
        p.turn(x, -180, [(676, 211), (731, 207), (895, 157), (981, 197)], GILT, 12)
        planter(p, x, 967, -180, 186, RUBY)
        foliage(p, (x, 1153, -180), 387, 13, 1.5 * s)
        for j in (-1, 1):
            tip = (x + j * 154, 1408 + 107 * (s == j), 50)
            p.rod((x, 1135, -130), tip, 14, LEAF, 6)
            flower(
                p, tip, 127 if s == j else 101, PINK if j == 1 else SAFFRON, 0.26 * s
            )
    planter(p, 0, 675, -148, 287, JADE)
    foliage(p, (0, 964, -131), 509, 17)
    for x, y, d, r, m in [
        (-203, 1291, 130, 157, PINK),
        (39, 1540, 64, 165, SAFFRON),
        (240, 1253, 180, 127, BONE),
    ]:
        p.rod((0, 922, -122), (x, y, d), 19, LEAF, 7)
        flower(p, (x, y, d), r, m, x * 0.0012)
    for j in range(-2, 3):
        x = 361 * j
        planter(p, x, 683, 292, 136, COPPER)
        foliage(p, (x, 828, 292), 265, 9, j)
        if j % 2 == 0:
            p.rod((x, 822, 292), (x, 954, 387), 11, LEAF, 5)
            flower(p, (x, 954, 387), 113, PINK, j * 0.22)


def bench(p: Part) -> None:
    for x in (-617, 617):
        for z in (-264, 264):
            p.turn(
                x,
                z,
                [
                    (0, 71),
                    (43, 72),
                    (119, 44),
                    (178, 61),
                    (227, 49),
                    (624, 46),
                    (707, 67),
                    (793, 62),
                ],
                WOOD,
                10 if HIGH else 8,
            )
            for y in (48, 179, 676):
                p.turn(x, z, [(y, 64), (y + 29, 65)], GILT, 10 if HIGH else 8)
    for y, w, h, d, m in [
        (217, 1352, 52, 611, WOOD),
        (718, 1380, 155, 640, WOOD),
        (813, 1507, 76, 760, WOOD),
        (848, 1519, 22, 773, GOLD),
    ]:
        p.box((0, y, 0), (w, h, d), m, 11, 7)
    for x in (-443, 0, 443):
        p.box((x, 718, 332), (425, 131, 51), GILT, 16, 6)
        p.box((x, 718, 353), (405, 112, 27), INLAY, 13, 5)
        pin(p, x, 718, 362, 31, JET)
    for j in range(6):
        x = -422 + j * 166
        h = 214 + j % 3 * 75
        p.box(
            (x, 242 + h / 2, -17),
            (146, h, 360),
            [RUBY, JADE, GILT, WOOD, LAPIS, JET][j],
            14 if HIGH else 0,
            5,
        )
        for y in (268, 244 + h - 29):
            p.box((x, y, 163), (142, 17, 14), GOLD)
    for x in (-625, 625):
        p.turn(x, -283, [(853, 57), (926, 51), (1522, 34), (1570, 48)], GILT, 12)
        finial(p, x, 1562, -283, 41, JADE)
    p.box((0, 1518, -219), (1425, 67, 312), WOOD, 12, 8)
    p.box((0, 1522, -59), (1425, 24, 18), GOLD, 4, 4)
    for j in range(5):
        x = 244 * j - 489
        planter(p, x, 1551, -205, 98, JADE if j % 2 else COPPER)
        foliage(p, (x, 1654, -205), 208, 7, j)
    for x in (-455, 393):
        planter(p, x, 858, 66, 172, JADE if x < 0 else COPPER)
        foliage(p, (x, 1048, 66), 292, 13)
        p.rod((x, 1034, 73), (x, 1345, 176), 13, LEAF, 6)
        flower(p, (x, 1345, 176), 119, PINK if x < 0 else SAFFRON, 0.26)
    for j in range(3):
        x = -160 + 138 * j
        z = 80 if j == 1 else -93
        h = 112 + j * 32
        p.turn(
            x,
            z,
            [(858, 47), (877, 63), (858 + h, 66), (892 + h, 28), (944 + h, 29)],
            (LAPIS, RUBY, GLASS)[j],
            12,
        )
        p.turn(x, z, [(931 + h, 35), (953 + h, 36), (967 + h, 24)], GOLD, 10)
        p.turn(x, z, [(906, 66), (948, 68)], BONE, 12)
    p.box((33, 871, 253), (365, 26, 201), WOOD, 7, 3)
    for s in (-1, 1):
        p.box((33 + s * 83, 890, 253), (163, 19, 178), BONE, 4)


DISPLAYS = {
    "MeridianGlobe": (meridian, (2.05, 2.8, 1.45)),
    "GrandOrgan": (organ, (2.32, 2.82, 1.35)),
    "GlassGarden": (garden, (2.28, 2.79, 1.4)),
    "SurveyScope": (scope, (1.55, 2.1, 0.85)),
    "SalonHarp": (harp, (1.4, 2.05, 0.75)),
    "BotanicalBench": (bench, (1.55, 2.05, 0.84)),
}


def check_support(mesh: bpy.types.Mesh) -> None:
    # Join touching shells as well as welded edges. The GLB splits UV seams.
    faces = [tuple(p.vertices) for p in mesh.polygons]
    tree = BVHTree.FromPolygons(
        [v.co for v in mesh.vertices], faces, all_triangles=True, epsilon=0.0001
    )
    parent = list(range(len(mesh.vertices)))

    def root(index: int) -> int:
        while index != parent[index]:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    def join(a: int, b: int) -> None:
        a, b = root(a), root(b)
        parent[max(a, b)] = min(a, b)

    welded: dict[Point, int] = {}
    for v in mesh.vertices:
        join(v.index, welded.setdefault(tuple(v.co), v.index))
    for a, b, c in faces:
        join(a, b)
        join(a, c)
    for i, j in tree.overlap(tree):
        join(faces[i][0], faces[j][0])
    assert all(root(i) == 0 for i in range(len(parent))), mesh.name


def contact_shading(mesh: bpy.types.Mesh) -> None:
    tree = BVHTree.FromPolygons(
        [v.co for v in mesh.vertices],
        [tuple(p.vertices) for p in mesh.polygons],
        all_triangles=True,
    )
    attr = mesh.color_attributes.new(name="Cavity", type="BYTE_COLOR", domain="POINT")
    mesh.color_attributes.active_color = attr
    colors = np.empty((len(mesh.vertices), 4), dtype=np.float32)
    for v in mesh.vertices:
        n = v.normal
        u = n.orthogonal().normalized()
        b = n.cross(u)
        count = 0.0
        for j in range(12):
            a = j * 2.399963
            ray = (n * (0.35 + 0.2 * (j % 6)) + u * cos(a) + b * sin(a)).normalized()
            distance = tree.ray_cast(v.co + n * 0.00054, ray, 0.23)[3]
            if distance is not None:
                count += 1 - distance / 0.23
        shade = 1 - 0.63 * count / 12
        colors[v.index] = (shade, shade**1.07, shade**1.15, 1)
    attr.data.foreach_set("color", colors.ravel())


def assemble(high: bool, geometry_only: bool = False) -> dict:
    global HIGH
    HIGH = high
    Part.turn.__globals__["HIGH"] = high
    kit["PARTS"].clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "SalonKit"
    scene.unit_settings.system = "METRIC"
    collection = bpy.data.collections.new("SalonKit")
    scene.collection.children.link(collection)
    mat = atlas()
    records = {}
    for name, (build, limit) in DISPLAYS.items():
        p = Part(name)
        build(p)
        points = np.array(p.vertices)
        midpoint = (np.min(points, axis=0) + np.max(points, axis=0)) * 0.5
        midpoint[1] = 0
        p.vertices = (points - midpoint).tolist()
        # The shared Part builder projects onto a four-column, three-row atlas.
        p.uv = [[(u, v * 3 / 5) for u, v in face] for face in p.uv]
        p.build(mat, collection)
        mesh = p.obj.data
        mesh.uv_layers.active.name = "SalonUV"
        for f in mesh.polygons:
            f.use_smooth = True
        mesh.set_sharp_from_angle(angle=0.73)
        if not geometry_only:
            contact_shading(mesh)
        size = np.ptp(points, axis=0) * 0.001
        records[name] = {
            "triangles": len(mesh.polygons),
            "vertices": len(mesh.vertices),
            "size": size.round(6).tolist(),
        }
        print(name, records[name], limit, flush=True)
    bpy.context.view_layer.update()
    return records


def export() -> dict:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(GLB),
        export_format="GLB",
        export_yup=True,
        use_selection=True,
        use_active_scene=True,
        export_animations=False,
        export_tangents=True,
        export_vertex_color="ACTIVE",
        export_cameras=False,
        export_lights=False,
    )
    raw = GLB.read_bytes()
    n = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + n])
    assert len(doc["materials"]) == 1 and len(doc["images"]) == 4
    assert len(doc["nodes"]) == len(doc["meshes"]) == len(DISPLAYS)
    mat = doc["materials"][0]
    pbr = mat["pbrMetallicRoughness"]
    assert mat["occlusionTexture"]["index"] == pbr["metallicRoughnessTexture"]["index"]
    for role, tex in {
        "albedo": pbr["baseColorTexture"],
        "orm": mat["occlusionTexture"],
        "normal": mat["normalTexture"],
        "emissive": mat["emissiveTexture"],
    }.items():
        image = doc["images"][doc["textures"][tex["index"]]["source"]]
        assert image["mimeType"] == "image/png" and "uri" not in image
        buf = doc["bufferViews"][image["bufferView"]]
        offset = 28 + n + buf.get("byteOffset", 0)
        assert (
            raw[offset : offset + buf["byteLength"]]
            == (OUT / f"salon-kit.{role}.png").read_bytes()
        ), role
    roots = {}
    for obj in doc["nodes"]:
        name = obj["name"]
        (prim,) = doc["meshes"][obj["mesh"]]["primitives"]
        attrs = prim["attributes"]
        assert {"POSITION", "NORMAL", "TEXCOORD_0", "TANGENT", "COLOR_0"} <= set(attrs)
        pos = doc["accessors"][attrs["POSITION"]]
        count = doc["accessors"][prim["indices"]]["count"] // 3
        lo, hi = np.array(pos["min"]), np.array(pos["max"])
        assert np.max(abs((hi + lo)[[0, 2]])) < 1e-5 and abs(lo[1]) < 1e-5
        assert np.all(hi - lo <= np.array(DISPLAYS[name][1]) + 0.00001), name
        roots[name] = {
            "vertices": pos["count"],
            "triangles": count,
            "primitives": 1,
            "min": lo.round(6).tolist(),
            "max": hi.round(6).tolist(),
            "size": (hi - lo).round(6).tolist(),
        }
    assert set(roots) == set(DISPLAYS)
    for a, b in zip(list(DISPLAYS)[:3], list(DISPLAYS)[3:], strict=True):
        assert roots[a]["triangles"] + roots[b]["triangles"] <= 25000, (a, b)
    return {
        "roots": roots,
        "bytes": len(raw),
        "triangles": sum(v["triangles"] for v in roots.values()),
        "vertices": sum(v["vertices"] for v in roots.values()),
        "materials": 1,
        "atlasPixels": [4 * TILE, 5 * TILE],
        "rgba8TextureBytesWithMips": 16
        * sum(max(1, (4 * TILE) >> i) * max(1, (5 * TILE) >> i) for i in range(10)),
    }


def reimport(report: dict) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(GLB))
    bpy.context.view_layer.update()
    assert set(bpy.data.objects.keys()) == set(DISPLAYS)
    for name, entry in report["roots"].items():
        obj = bpy.data.objects[name]
        assert obj.type == "MESH" and obj.parent is None
        assert obj.data.uv_layers.active and obj.data.color_attributes
        assert len(obj.data.polygons) == entry["triangles"]
        check_support(obj.data)
        assert np.allclose(np.array(obj.matrix_world), np.eye(4))
        points = np.array([tuple(v.co) for v in obj.data.vertices])[:, [0, 2, 1]] * [
            1,
            1,
            -1,
        ]
        assert np.isfinite(points).all()
        assert np.allclose(points.min(axis=0), entry["min"], atol=1e-6)
        assert np.allclose(points.max(axis=0), entry["max"], atol=1e-6)


def frame() -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 12
    scene.render.resolution_x = 2160
    scene.render.resolution_y = 1584
    scene.render.resolution_percentage = 100
    scene.render.use_stamp = False
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 96
    scene.world = bpy.data.worlds.new("SalonStudio")
    scene.world.color = (0.044, 0.028, 0.024)
    for name, pos, power, size, tint in [
        ("Softbox", (-3, -4, 5), 950, 4.4, (1, 0.82, 0.64)),
        ("Fill", (4, -4, 1.6), 510, 4.2, (1, 0.91, 0.79)),
        ("Edge", (1, 1.7, 4.4), 900, 4, (1, 0.73, 0.41)),
    ]:
        lamp = bpy.data.lights.new("Salon" + name, "AREA")
        lamp.energy, lamp.shape, lamp.size, lamp.color = power, "DISK", size, tint
        obj = bpy.data.objects.new(lamp.name, lamp)
        scene.collection.objects.link(obj)
        obj.location = pos
        obj.rotation_euler = (-Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    data = bpy.data.cameras.new("SalonCamera")
    data.type = "ORTHO"
    data.ortho_scale = 8.22
    camera = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(camera)
    camera.location = (0, -8, 0)
    camera.rotation_euler = (pi / 2, 0, 0)
    scene.camera = camera
    for i, name in enumerate(DISPLAYS):
        o = bpy.data.objects[name]
        o.rotation_mode = "XYZ"
        o.rotation_euler = (0.13, 0, -0.21)
        o.location = ((i % 3 - 1) * 2.7, 0, 0.023 if i < 3 else -2.595)
    bpy.context.view_layer.update()


def save(tier: str) -> None:
    frame()
    mat = bpy.data.materials["SalonFinishes"]
    tree = mat.node_tree
    base = tree.nodes.get("Principled BSDF").inputs["Base Color"]
    mix = tree.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1
    vc = tree.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Cavity"
    tree.links.new(base.links[0].from_socket, mix.inputs[1])
    tree.links.new(vc.outputs["Color"], mix.inputs[2])
    tree.links.new(mix.outputs[0], base)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(
        filepath=str(OUT / f"salon-kit.{tier}.blend"), compress=True
    )


def render(view: str) -> None:
    scene = bpy.context.scene
    scene.render.filepath = str(OUT / f"review-{view}.jpg")
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    pixels = np.empty(2160 * 1584 * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    blocks = pixels.reshape(2, 792, 3, 720, 4)[:, :, :, :, :3]
    assert np.min(blocks.std(axis=(1, 3, 4))) > 0.028, view
    bpy.data.images.remove(image)


def main() -> None:
    assert bpy.app.background
    OUT.mkdir(parents=True, exist_ok=True)
    if "--geometry" in sys.argv:
        assemble(False, True)
        return
    high = assemble(True)
    save("high")
    render("high")
    assemble(False)
    report = export()
    save("low")
    reimport(report)
    frame()
    render("reimport")
    for name in DISPLAYS:
        bpy.data.objects[name].rotation_euler = (0.21, 0, 2.42)
    render("rear")
    files = [
        Path(__file__).resolve(),
        HERE / "build-roadmap-kit.py",
        HERE / "roadmap_finish.py",
        HERE / "finish_surfaces.py",
        GLB,
        *(
            OUT / f"salon-kit.{name}.png"
            for name in ("albedo", "normal", "orm", "emissive")
        ),
        *(OUT / f"salon-kit.{name}.blend" for name in ("high", "low")),
        *(OUT / f"review-{name}.jpg" for name in ("high", "reimport", "rear")),
    ]
    report.update(
        blender=bpy.app.version_string,
        authoringAgent="salon_art",
        high=high,
        supportToleranceMetres=0.0001,
        source="Original Blender geometry and procedural PBR atlas with per-vertex cavity shading",
        reference="assets-source/style/locked/L-study.png",
        front="glTF +Z",
        up="glTF +Y",
        ownerApproval="pending",
        sha256={str(path.relative_to(ROOT)): sha(path) for path in files},
    )
    (OUT / "report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )
    if "--promote" in sys.argv:
        RUNTIME.parent.mkdir(parents=True, exist_ok=True)
        candidate = RUNTIME.with_suffix(".glb.tmp")
        candidate.write_bytes(GLB.read_bytes())
        candidate.replace(RUNTIME)
        assert sha(RUNTIME) == sha(GLB)
    print("SALON_OK", report["triangles"], report["bytes"], sha(GLB), flush=True)


if __name__ == "__main__":
    main()
