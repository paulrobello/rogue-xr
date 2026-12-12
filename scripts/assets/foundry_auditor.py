"""Null-Crown Auditor castings in the Foundry rig's unscaled Blender frame."""

from __future__ import annotations

import math
from collections.abc import Callable
from itertools import pairwise
from types import ModuleType
from typing import Any

from mathutils import Vector

FRONT = (0, 1, 0)
UP = (0, 0, 1)
BODY = "body"


def build(parts: Any, shape: ModuleType, boss: Callable, palette: tuple[int, ...]) -> None:
    brass, dark, ruby, glow, ivory, gilt, bronze, iron, page = palette

    def cast(rows: list[list], mat: int, bone: str = BODY, smooth: bool = True) -> None:
        # Flat end caps keep the die and the enamel work crisp after triangulation.
        rings = []
        for row in rows:
            ring = [parts.bm.verts.new(p) for p in row]
            parts._tag(ring, bone)
            rings.append(ring)
        for a, b in pairwise(rings):
            for i in range(len(a)):
                face = parts.bm.faces.new((a[i - 1], a[i], b[i], b[i - 1]))
                face.material_index = mat
                face.smooth = smooth
        for ring in (rings[0], rings[-1]):
            parts.bm.faces.new(ring).material_index = mat

    def sweep(
        path: list, radius: float, mat: int, bone: str = BODY, depth: float | None = None, sides: int = 6
    ) -> None:
        points = [Vector(p) for p in path]
        rows = []
        for i, p in enumerate(points):
            tangent = points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]
            u, v = shape.frame_uv(tangent, FRONT)
            rows.append(
                [p + u * x + v * y for x, y in shape.superellipse(sides, depth or radius, radius, radius, 2)]
            )
        cast(rows, mat, bone)

    def bezel(
        x: float, y: float, z: float, r: float, bone: str = BODY, stone: int = ruby, stretch: float = 1
    ) -> None:
        for mat, profile in [
            (gilt, [(-0.42, 0.84), (-0.08, 1), (0.14, 0.96), (0.26, 0.74)]),
            (stone, [(0.14, 0.74), (0.38, 0.70), (0.60, 0.48), (0.68, 0.27)]),
        ]:
            cast(
                [
                    [
                        (x + u, y + t * r, z + v * stretch)
                        for u, v in shape.superellipse(10, w * r, w * r, w * r, 2)
                    ]
                    for t, w in profile
                ],
                mat,
                bone,
                mat != ruby,
            )

    def pin(x: float, y: float, z: float, r: float, bone: str) -> None:
        for dy, w, d, mat in [
            (0, 1, 1.36, bronze),
            (0.63, 0.82, 0.36, gilt),
            (0.84, 0.64, 0.32, dark),
            (1, 0.39, 0.29, brass),
        ]:
            boss((x, y + r * dy, z), FRONT, w * r, d * r, mat, bone, n=12)

    def gear(x: float, y: float, z: float, r: float) -> None:
        rim = []
        for tooth in range(12):
            for offset, size in [(0, 0.84), (0.11, 1), (0.53, 1), (0.64, 0.84)]:
                a = (tooth + offset) * math.tau / 12
                rim.append((size * r * math.sin(a), size * r * math.cos(a)))
        cast([[(x + u, y + dy, z + v) for u, v in rim] for dy in (-0.034, 0.034)], bronze, smooth=False)
        for sign in (-1, 1):
            boss((x, y + sign * 0.031, z), FRONT, r * 0.73, 0.027, brass, BODY, n=16)
            boss((x, y + sign * 0.046, z), FRONT, r * 0.57, 0.026, dark, BODY, n=16)
            for i in range(6):
                a = i * math.pi / 3
                sweep(
                    [
                        (x, y + sign * 0.059, z),
                        (x + math.sin(a) * r * 0.64, y + sign * 0.059, z + math.cos(a) * r * 0.64),
                    ],
                    0.014,
                    brass,
                )
            boss((x, y + sign * 0.067, z), FRONT, r * 0.29, 0.039, gilt, BODY, n=10)

    # The ivory visor bows forward at its centre and curls back at the temples.
    profile = [
        (1.177, 0.012, 0.209, 0.012),
        (1.24, 0.048, 0.215, 0.037),
        (1.335, 0.085, 0.208, 0.060),
        (1.405, 0.131, 0.195, 0.076),
        (1.455, 0.151, 0.187, 0.082),
        (1.520, 0.158, 0.177, 0.083),
        (1.578, 0.151, 0.164, 0.083),
        (1.617, 0.119, 0.153, 0.066),
        (1.64, 0.07, 0.144, 0.046),
    ]

    def visor(x: float, z: float, lift: float = 0) -> tuple:
        for low, high in pairwise(profile):
            if z <= high[0]:
                t = (z - low[0]) / (high[0] - low[0])
                w, y, d = [a + (b - a) * t for a, b in zip(low[1:], high[1:])]
                return (x, y - d * (x / w) ** 2 + lift, z)
        raise ValueError(z)

    shell = []
    for z, w, y, d in profile:
        row = [visor(w * i / 6, z) for i in range(-6, 7)]
        row += [
            (w * 0.91, y - d - 0.048, z),
            (w * 0.59, y - d - 0.084, z),
            (0, y - d - 0.098, z),
            (-w * 0.59, y - d - 0.084, z),
            (-w * 0.91, y - d - 0.048, z),
        ]
        shell.append(row)
    cast(shell, ivory)
    boss((0, 0.006, 1.501), FRONT, 0.115, 0.08, bronze, BODY, n=20)
    boss((0, -0.033, 1.501), FRONT, 0.093, 0.026, iron, BODY, n=20)
    boss((0, -0.05, 1.501), FRONT, 0.046, 0.029, brass, BODY, n=12)
    for i in range(8):
        a = math.pi * i / 4
        boss((0.078 * math.sin(a), -0.047, 1.501 + 0.078 * math.cos(a)), FRONT, 0.012, 0.016, gilt, BODY, n=8)
    sweep(
        [
            (-0.124, 0.07, 1.617),
            (-0.078, 0.083, 1.641),
            (0, 0.114, 1.646),
            (0.078, 0.083, 1.641),
            (0.124, 0.07, 1.617),
        ],
        0.017,
        bronze,
        depth=0.035,
    )
    sweep([visor(0, z, 0.004) for z, *_ in profile], 0.009, gilt)
    sweep([(0, -0.038, 0.91), (0, -0.025, 1.21), (0, 0.055, 1.42)], 0.079, dark, sides=12)
    for z, r in [(1.043, 0.092), (1.107, 0.076), (1.213, 0.082), (1.273, 0.093)]:
        boss((0, -0.023, z), UP, r, 0.044, brass, BODY)
    for s in (-1, 1):
        sweep([(s * 0.029, 0.032, 1.091), (s * 0.044, 0.033, 1.158), (s * 0.039, 0.037, 1.256)], 0.013, gilt)
        sweep([visor(s * w, z) for z, w, *_ in profile], 0.014, bronze)
        sweep(
            [
                visor(s * x, z, 0.006)
                for x, z in [
                    (0.009, 1.198),
                    (0.029, 1.308),
                    (0.044, 1.388),
                    (0.072, 1.435),
                    (0.116, 1.466),
                    (0.148, 1.47),
                ]
            ],
            0.007,
            brass,
        )
        sweep(
            [
                visor(s * x, z, 0.006)
                for x, z in [(0.019, 1.492), (0.037, 1.54), (0.063, 1.579), (0.105, 1.614)]
            ],
            0.007,
            brass,
        )
        # Deep swept sockets below a gold brow leave two narrow strips of amber.
        for mat, lift, coords in [
            (
                dark,
                0.013,
                [
                    (0.012, 1.470),
                    (0.042, 1.506),
                    (0.098, 1.526),
                    (0.146, 1.528),
                    (0.123, 1.49),
                    (0.063, 1.456),
                    (0.029, 1.453),
                ],
            ),
            (glow, 0.027, [(0.029, 1.477), (0.066, 1.493), (0.121, 1.507), (0.087, 1.48), (0.047, 1.466)]),
        ]:
            cast([[visor(s * x, z, lift + dy) for x, z in coords] for dy in (-0.021, 0)], mat, smooth=False)
        sweep(
            [
                visor(s * x, z, 0.022)
                for x, z in [(0.007, 1.478), (0.042, 1.51), (0.094, 1.531), (0.147, 1.532)]
            ],
            0.012,
            gilt,
        )
        sweep(
            [
                visor(s * x, z, 0.008)
                for x, z in [(0, 1.634), (0.057, 1.627), (0.106, 1.613), (0.14, 1.588), (0.154, 1.555)]
            ],
            0.019,
            brass,
        )

        # Split openwork crown, joined through the neck yoke behind the porcelain.
        def arc(xz: list, r: float, mat: int, y: float = -0.043, s: int = s) -> None:
            stations = [((s * x, y, z), r * 1.37, r, r, 2) for x, z in xz]
            parts.loft(stations, mat, BODY, ref=FRONT, sub=2, n=8, bevel=0.16)

        arc([(0.004, 1.274), (0.115, 1.281), (0.20, 1.309), (0.267, 1.351), (0.318, 1.421)], 0.032, bronze)
        arc([(0.056, 1.282), (0.148, 1.296), (0.224, 1.325), (0.301, 1.391)], 0.012, gilt, -0.013)
        arc(
            [
                (0.298, 1.382),
                (0.363, 1.43),
                (0.40, 1.485),
                (0.396, 1.568),
                (0.365, 1.654),
                (0.302, 1.73),
                (0.235, 1.776),
                (0.17, 1.808),
            ],
            0.021,
            brass,
        )
        arc(
            [(0.30, 1.387), (0.29, 1.476), (0.281, 1.546), (0.255, 1.637), (0.216, 1.711), (0.17, 1.808)],
            0.017,
            gilt,
        )
        for branch in [
            [(0.291, 1.433), (0.316, 1.5), (0.356, 1.532), (0.399, 1.544)],
            [(0.274, 1.561), (0.296, 1.62), (0.332, 1.645), (0.366, 1.65)],
            [(0.227, 1.686), (0.247, 1.718), (0.295, 1.735)],
        ]:
            arc(branch, 0.011, brass)
        parts.loft(
            [
                ((s * x, -0.043, z), d, w, w, 2.6)
                for x, z, d, w in [
                    (0.226, 1.746, 0.022, 0.016),
                    (0.192, 1.788, 0.034, 0.031),
                    (0.152, 1.818, 0.021, 0.014),
                    (0.129, 1.831, 0.005, 0.004),
                ]
            ],
            gilt,
            BODY,
            ref=FRONT,
            sub=1,
            n=8,
        )
        bezel(s * 0.302, -0.003, 1.388, 0.043, stretch=1.11)
        boss((s * 0.127, -0.039, 1.286), (s, 0, 0.23), 0.049, 0.036, brass, BODY, n=10)
    bezel(0, 0.173, 1.622, 0.041, stretch=1.5)

    # The luminous spine sits in front of the chassis, clear of the moving covers.
    cast(
        [
            [(u, -0.067 + v, z) for u, v in shape.superellipse(16, r, r, r, 2)]
            for z, r in [
                (0.306, 0.027),
                (0.388, 0.077),
                (0.482, 0.128),
                (0.52, 0.137),
                (0.932, 0.137),
                (0.991, 0.126),
                (1.036, 0.072),
            ]
        ],
        iron,
    )
    for z, r in [(0.418, 0.101), (0.51, 0.137), (0.737, 0.14), (0.928, 0.14), (0.99, 0.131)]:
        boss((0, -0.067, z), UP, r, 0.028, brass, BODY, n=16)
    for x in (-0.05, 0.05):
        sweep([(x, -0.15, 0.421), (x, -0.197, 0.52), (x, -0.197, 0.931), (x, -0.15, 1.018)], 0.017, gilt)
    for s in (-1, 1):
        gear(s * 0.236, -0.126, 0.932, 0.188)
        gear(s * 0.195, -0.122, 0.607, 0.145)
        sweep(
            [
                (s * 0.036, -0.049, 0.377),
                (s * 0.158, -0.076, 0.50),
                (s * 0.281, -0.084, 0.69),
                (s * 0.311, -0.063, 0.935),
                (s * 0.197, -0.039, 1.047),
                (s * 0.064, -0.03, 1.05),
            ],
            0.046,
            brass,
        )
        sweep([(0, 0.062, 0.386), (s * 0.116, 0.041, 0.479), (s * 0.221, 0.031, 0.584)], 0.025, bronze)
        sweep(
            [
                (s * 0.044, 0.08, 0.905),
                (s * 0.097, 0.034, 1.022),
                (s * 0.186, -0.011, 1.081),
                (s * 0.29, -0.025, 1.041),
                (s * 0.36, -0.018, 0.89),
            ],
            0.032,
            brass,
        )
    for z, r, h, mat in [
        (0.438, 0.086, 0.136, bronze),
        (0.515, 0.092, 0.056, brass),
        (0.72, 0.051, 0.382, glow),
        (0.928, 0.088, 0.072, brass),
        (0.982, 0.06, 0.062, bronze),
    ]:
        boss((0, 0.153, z), UP, r, h, mat, BODY, n=16)
    for z in (0.55, 0.615, 0.68, 0.745, 0.81, 0.875):
        boss((0, 0.154, z), UP, 0.066, 0.019, gilt, BODY, n=12)
    cast(
        [
            [(u, 0.153 + v, z) for u, v in shape.superellipse(8, w, d, d, 2)]
            for z, w, d in [
                (0.195, 0.005, 0.005),
                (0.285, 0.065, 0.055),
                (0.38, 0.108, 0.087),
                (0.49, 0.068, 0.061),
            ]
        ],
        brass,
        smooth=False,
    )
    for s in (-1, 1):
        sweep(
            [
                (0, 0.169, 0.22),
                (s * 0.056, 0.19, 0.304),
                (s * 0.101, 0.183, 0.389),
                (s * 0.132, 0.128, 0.447),
                (s * 0.214, 0.093, 0.508),
            ],
            0.016,
            gilt,
        )
        sweep([(0, 0.236, 0.44), (s * 0.056, 0.214, 0.476), (s * 0.084, 0.166, 0.521)], 0.017, brass)
    bezel(0, 0.244, 0.371, 0.062, stretch=1.39)

    for s, side in [(-1, "L"), (1, "R")]:
        bone = "cover." + side

        def leaf(u: float, v: float, lift: float = 0, s: int = s) -> tuple:
            return (
                s * (0.079 + 0.265 * u),
                0.164 + 0.044 * u + lift,
                0.494 + 0.048 * (1 - u) + (0.373 + 0.134 * u) * v,
            )

        outline = [(0, 0.031), (0.05, 0), (0.935, 0), (1, 0.04), (1, 0.96), (0.937, 1), (0.05, 1), (0, 0.97)]
        for mat, levels in [
            (bronze, [(-0.079, 0.959), (-0.054, 1), (-0.008, 1), (0.003, 0.965)]),
            (gilt, [(-0.005, 0.939), (0.009, 0.94), (0.015, 0.9)]),
            (iron, [(0.011, 0.858), (0.023, 0.848)]),
        ]:
            cast(
                [
                    [leaf(0.5 + (u - 0.5) * scale, 0.5 + (v - 0.5) * scale, lift) for u, v in outline]
                    for lift, scale in levels
                ],
                mat,
                bone,
                False,
            )
        for path in [
            [(0.068, 0.857), (0.24, 0.85), (0.43, 0.84), (0.64, 0.78), (0.80, 0.68), (0.94, 0.54)],
            [(0.068, 0.066), (0.28, 0.34), (0.48, 0.47), (0.69, 0.50), (0.94, 0.47)],
            [(0.385, 0.066), (0.47, 0.237), (0.61, 0.317), (0.773, 0.325), (0.94, 0.26)],
        ]:
            stations = [(leaf(u, v, 0.024), 0.0085, 0.0085, 0.0085, 2) for u, v in path]
            parts.loft(stations, brass, bone, ref=FRONT, n=6, sub=3, bevel=0.15)
        for u in (0.065, 0.935):
            sweep([leaf(u, v, 0.021) for v in (0.069, 0.93)], 0.009, gilt, bone)
        for v in (0.068, 0.933):
            sweep([leaf(u, v, 0.021) for u in (0.061, 0.937)], 0.009, gilt, bone)
        for v in (0.094, 0.906):
            bezel(*leaf(0.88, v, 0.033), 0.031, bone, stretch=1.24)
            boss(leaf(0.119, v, 0.026), FRONT, 0.014, 0.021, gilt, bone, n=8)
        for i in range(4):
            rows = []
            for u in (0, 0.21, 0.48, 0.76, 1):
                x = 0.049 + u * (0.251 - 0.005 * i)
                y = 0.13 + 0.041 * u - i * 0.026
                z = 0.898 + 0.101 * u + 0.029 * i * (u**0.6) + 0.022 * math.sin(math.pi * u)
                rows.append(
                    [
                        (s * x, y + dy, z + dz)
                        for dy, dz in [
                            (-0.014, -0.115),
                            (0.014, -0.115),
                            (0.014, 0),
                            (0.007, 0.007),
                            (-0.014, 0.006),
                        ]
                    ]
                )
            cast(rows, ivory if i % 2 else page, bone, False)
        for z in (0.55, 0.89):
            sweep([(s * 0.034, 0.108, z), (s * 0.116, 0.151, z)], 0.029, bronze, bone)
            boss((s * 0.049, 0.116, z), UP, 0.034, 0.082, brass, bone, n=10)

    # A pinned press with a broad flat contact die, and a lighter counter-arm.
    for s, bone in [(-1, "stamp"), (1, "abacus")]:
        shoulder = Vector((s * 0.36, 0, 0.88))
        elbow = Vector((s * 0.539, 0.056, 0.618 if s < 0 else 0.557))
        wrist = Vector((-0.679, 0.139, 0.403) if s < 0 else (0.625, 0.1, 0.634))
        sweep([(s * 0.183, -0.073, 0.916), shoulder], 0.094, dark)
        pin(*shoulder, 0.133, BODY)
        bezel(s * 0.36, 0.153, 0.88, 0.06, stretch=1.08)
        for a, b, r in [(shoulder, elbow, 0.081), (elbow, wrist, 0.065 if s < 0 else 0.043)]:
            axis = b - a
            sweep([a, b], r * 0.74, dark, bone, sides=10)
            for t, w, d, mat in [
                (0.25, 1.11, 0.061, bronze),
                (0.48, 0.938, 0.117, brass),
                (0.728, 1.04, 0.042, gilt),
            ]:
                boss(a.lerp(b, t), axis, r * w, d, mat, bone, n=10)
            sweep([a.lerp(b, t) + Vector((0, r * 0.9, 0)) for t in (0.27, 0.48, 0.714)], 0.013, gilt, bone)
        pin(*elbow, 0.089 if s < 0 else 0.067, bone)
        pin(*wrist, 0.077 if s < 0 else 0.055, bone)

    for z, d, r, mat in [
        (0.392, 0.113, 0.084, dark),
        (0.41, 0.042, 0.111, brass),
        (0.352, 0.051, 0.119, bronze),
    ]:
        boss((-0.679, 0.139, z), UP, r, d, mat, "stamp", n=16)
    for mat, profile_die in [
        (bronze, [(0.125, 0.283, 0.171), (0.138, 0.304, 0.185), (0.172, 0.304, 0.185)]),
        (gilt, [(0.159, 0.302, 0.183), (0.171, 0.312, 0.193), (0.197, 0.308, 0.19), (0.21, 0.291, 0.174)]),
        (iron, [(0.179, 0.289, 0.171), (0.205, 0.291, 0.178), (0.304, 0.244, 0.144), (0.328, 0.202, 0.122)]),
        (brass, [(0.301, 0.248, 0.146), (0.318, 0.242, 0.145), (0.345, 0.195, 0.119), (0.352, 0.131, 0.10)]),
    ]:
        cast(
            [
                [(-0.679 + u, 0.139 + v, z) for u, v in shape.superellipse(20, w, d, d, 5)]
                for z, w, d in profile_die
            ],
            mat,
            "stamp",
        )
    for s in (-1, 1):
        for x in (0.113, 0.222):
            sweep(
                [
                    (-0.679 + s * u, y, z)
                    for u, y, z in [
                        (0.016, 0.316, 0.194),
                        (x * 0.23, 0.307, 0.253),
                        (x * 0.57, 0.296, 0.291),
                        (x, 0.268, 0.317),
                    ]
                ],
                0.012,
                brass,
                "stamp",
            )
    for s in (-1, 1):
        bezel(-0.679 + s * 0.222, 0.291, 0.254, 0.017, "stamp", stone=gilt)
    bezel(-0.679, 0.309, 0.254, 0.035, "stamp", stretch=1.35)

    frame = [
        (0.794, 0.437),
        (0.668, 0.437),
        (0.632, 0.452),
        (0.609, 0.49),
        (0.609, 0.838),
        (0.633, 0.874),
        (0.672, 0.89),
        (0.935, 0.89),
        (0.974, 0.874),
        (0.995, 0.84),
        (0.995, 0.494),
        (0.976, 0.458),
        (0.943, 0.437),
        (0.808, 0.437),
    ]
    sweep([(x, 0.1, z) for x, z in frame], 0.027, bronze, "abacus", depth=0.041, sides=8)
    sweep([(x, 0.133, z) for x, z in frame], 0.013, gilt, "abacus")
    for s in (-1, 1):
        sweep(
            [
                (0.802 + s * x, 0.119, z)
                for x, z in [
                    (0.003, 0.425),
                    (0.107, 0.406),
                    (0.197, 0.42),
                    (0.224, 0.479),
                    (0.226, 0.815),
                    (0.198, 0.885),
                    (0.141, 0.918),
                ]
            ],
            0.014,
            brass,
            "abacus",
        )
    for s in (-1, 1):
        sweep(
            [
                (0.802 + s * u, 0.128, z)
                for u, z in [(0.191, 0.798), (0.174, 0.858), (0.133, 0.899), (0.094, 0.913)]
            ],
            0.014,
            gilt,
            "abacus",
        )
    bezel(0.802, 0.148, 0.434, 0.037, "abacus", stretch=1.28)
    for i in range(3):
        z = 0.54 + i * 0.12
        boss((0.802, 0.1, z), (1, 0, 0), 0.012, 0.412, gilt, "abacus", n=8)
        for x, r, mat, joint in [
            (0.74 if i != 2 else 0.904, 0.050, ruby, f"bead.{i}"),
            (0.938 if i != 2 else 0.817, 0.034, brass, "abacus"),
        ]:
            cast(
                [
                    [(x + t * r, 0.1 + u, z + v) for u, v in shape.superellipse(12, w * r, w * r, w * r, 2)]
                    for t, w in [
                        (-0.79, 0.56),
                        (-0.58, 0.88),
                        (-0.26, 1),
                        (0.26, 1),
                        (0.58, 0.88),
                        (0.79, 0.56),
                    ]
                ],
                mat,
                joint,
            )
            boss((x, 0.1, z), (1, 0, 0), r * 1.035, 0.009, gilt, joint, n=12)
