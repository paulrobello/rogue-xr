"""Original Clockwork Spire automatons. Run one ID per background Blender process.

Blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/assets/build-roost-pair.py -- vesper-owl
Blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/assets/build-roost-pair.py -- coil-snail
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import subprocess
import sys
import tempfile
from math import cos, pi, radians, sin, tau
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

HERE = Path(__file__).resolve()
REPO = HERE.parents[2]
ID = sys.argv[sys.argv.index("--") + 1]
assert bpy.app.background and not bpy.data.filepath and ID in ("vesper-owl", "coil-snail")
OWL = ID == "vesper-owl"
SOURCE = REPO / "assets-source/enemies" / ID
OUT = SOURCE / "staging/runtime"
OUT.mkdir(parents=True, exist_ok=True)
GLB = OUT / f"{ID}.glb"
BLEND = OUT / f"{ID}.blend"
HIGH = OUT / f"{ID}-high.blend"
MOVES = ("wing-beat", "mantle", "midnight-call") if OWL else ("ram", "withdraw", "wind-up")
SIDES = ((-1, "L"), (1, "R"))
IRON, BRASS, COPPER, EDGE, ENAMEL, QUILL, BONE, LIGHT = range(8)
FWD = (0, 1, 0)
UP = (0, 0, 1)
Point = tuple[float, float, float]


def helper(name: str):
    spec = importlib.util.spec_from_file_location(name, HERE.with_name(name))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


h = helper("build-spring-hound.py")
finish = helper("finish_surfaces.py")


def joint(name: str, parent: str | None, p: Point) -> None:
    h.BONES.append((name, parent, p, (p[0], p[1], p[2] + 0.09)))


SHELL_ORIGIN = (0, -0.281, 0.625)
SHELL_AXIS = Vector((0.873, 0.488, 0)).normalized()
h.BONES = []
joint("root", None, (0, 0, 0))
joint("frame", "root", (0, 0, 0.35))
if OWL:
    joint("breast", "frame", (0, 0, 0.35))
    joint("head", "breast", (0, 0.02, 1.02))
    joint("jaw", "head", (0, 0.258, 1.131))
    joint("pendulum", "breast", (0, 0.241, 0.81))
    for s, side in SIDES:
        joint("wing." + side, "breast", (s * 0.26, 0, 0.923))
        joint("primaries." + side, "wing." + side, (s * 0.453, -0.028, 0.797))
        joint("brow." + side, "head", (s * 0.05, 0.21, 1.251))
    h.SOCKETS = {
        "socket-eye": ("head", (0, 0.31, 1.24)),
        "socket-hit": ("breast", (0, 0.294, 0.744)),
        "socket-weapon": ("jaw", (0, 0.37, 1.07)),
    }
else:
    joint("shell", "frame", SHELL_ORIGIN)
    joint("spool", "shell", SHELL_ORIGIN)
    joint("neck", "frame", (0, 0.3, 0.21))
    joint("head", "neck", (0, 0.449, 0.443))
    for s, side in SIDES:
        joint("stalk." + side, "head", (s * 0.106, 0.456, 0.534))
        joint("optic." + side, "stalk." + side, (s * 0.227, 0.51, 0.819))
        joint("guard." + side, "head", (s * 0.159, 0.472, 0.399))
    h.SOCKETS = {
        "socket-eye": ("head", (0, 0.527, 0.81)),
        "socket-hit": ("head", (0, 0.625, 0.45)),
        "socket-weapon": ("head", (0, 0.695, 0.388)),
    }
h.BONE_NAMES = [b[0] for b in h.BONES]


def bar(b: str, a: Point, end: Point, radius: float, mat: int, r2: float | None = None, n: int = 8) -> None:
    r = radius if r2 is None else r2
    P.loft([(a, radius, radius, radius, 2), (end, r, r, r, 2)], mat, b, n=n * detail, sub=1, bevel=0.12)


def dome(b: str, center: Point, scale: Point, mat: int, n: int = 16) -> None:
    x, y, z = center
    rx, ry, rz = scale
    stations = []
    for a in np.linspace(-1.27, 1.27, 7 if detail == 1 else 13):
        stations.append(((x, y, z + rz * sin(a)), rx * cos(a), ry * cos(a), ry * cos(a), 2))
    P.loft(stations, mat, b, n=n * detail, sub=1, bevel=0.10)


def hoop(b: str, c: Point, axis: Point, r: float, thickness: float, mat: int, n: int = 24) -> None:
    P.ring(c, axis, r, r, thickness, thickness * 0.92, mat, b, n=n * detail, k=6 if detail == 1 else 10, e=2.6)


def boss(b: str, c: Point, r: float, w: float, mat: int, axis: Point = FWD, n: int = 16) -> None:
    center = Vector(c)
    normal = Vector(axis).normalized()
    bevel = min(w * 0.21, r * 0.14)
    rows = [(-w * 0.5, r - bevel), (-w * 0.5 + bevel, r), (w * 0.5 - bevel, r), (w * 0.5, r - bevel)]
    P.loft(
        [(tuple(center + d * normal), radius, radius, radius, 2) for d, radius in rows],
        mat,
        b,
        ref=UP if abs(normal.z) < 0.92 else FWD,
        n=n * detail,
        sub=1,
        bevel=min(0.09, w * 0.064 / r),
    )


def vane(b: str, a: Point, end: Point, w: float, depth: float, mat: int, ridge: bool = True) -> None:
    """Forged, cambered lanceolate plates with a separate gilded quill."""
    u, v = Vector(a), Vector(end)
    t = (v - u).normalized()
    ref = Vector((t.z, 0, -t.x)).normalized()
    stations = []
    for f, r in [(0, 0.43), (0.18, 0.9), (0.37, 1), (0.74, 0.67), (0.965, 0.17), (1, 0.038)]:
        c = u.lerp(v, f)
        c.y += depth * 0.46 * sin(f * pi)
        stations.append((tuple(c), w * r, depth * min(1, r * 2), depth * min(1, r * 2), 2.55))
    P.loft(stations, mat, b, n=8 * detail, sub=1, ref=tuple(ref), bevel=0.12)
    if ridge:
        p = u.lerp(v, 0.10)
        q = u.lerp(v, 0.89)
        p.y += depth * 1.22
        q.y += depth * 0.89
        bar(b, tuple(p), tuple(q), w * 0.11, EDGE, w * 0.03, 6)


def owl() -> None:
    # The standing frame and both talons stay planted when the chest bows.
    for s, side in SIDES:
        x = s * 0.144
        bar("frame", (x, -0.012, 0.09), (s * 0.123, 0.01, 0.42), 0.047, IRON, 0.066)
        for z in (0.13, 0.204, 0.325):
            boss("frame", (x, 0, z), 0.066, 0.047, BRASS, UP, 10)
        dome("frame", (x, 0, 0.096), (0.1, 0.104, 0.074), COPPER, 12)
        for i in (-1, 0, 1):
            cx = x + 0.061 * i
            y = 0.221 - 0.034 * abs(i)
            P.loft(
                [
                    ((x + 0.033 * i, 0.01, 0.091), 0.034, 0.04, 0.04, 2.4),
                    ((cx * 0.98, 0.128, 0.075), 0.034, 0.04, 0.041, 2.5),
                    ((cx, y - 0.017, 0.045), 0.026, 0.037, 0.045, 2.4),
                    ((cx, y, 0.014), 0.01, 0.014, 0.014, 2.3),
                ],
                EDGE,
                "frame",
                n=8 * detail,
                sub=1,
                bevel=0,
            )
        bar("frame", (x, -0.012, 0.083), (x, -0.13, 0.025), 0.042, BRASS, 0.018)
    # Tail fan and overlapping breast courses.
    for i in range(-2, 3):
        vane(
            "breast",
            (i * 0.039, -0.118, 0.659),
            (i * 0.111, -0.287, 0.192 + 0.032 * abs(i)),
            0.073,
            0.034,
            ENAMEL if i % 2 else COPPER,
        )
    dome("breast", (0, -0.025, 0.673), (0.264, 0.202, 0.408), IRON, 20)
    for i in range(3):
        z = 0.44 + i * 0.141
        r = 0.251 + i * 0.035
        P.loft(
            [
                ((0, -0.017, z - 0.094), r * 0.68, r * 0.545, r * 0.545, 2),
                ((0, -0.017, z - 0.025), r * 0.93, r * 0.76, r * 0.76, 2),
                ((0, -0.017, z + 0.084), r, r * 0.816, r * 0.816, 2),
            ],
            BRASS if i != 1 else COPPER,
            "breast",
            n=20 * detail,
            sub=1,
            bevel=0.05,
        )
    for s, _ in SIDES:
        for i in range(3):
            vane(
                "breast",
                (s * (0.114 + 0.061 * i), 0.188 - 0.029 * i, 0.956),
                (s * (0.072 + 0.072 * i), 0.209 - 0.035 * i, 0.539 + 0.043 * i),
                0.065,
                0.032,
                ENAMEL if i == 1 else BRASS,
            )
    boss("breast", (0, 0.222, 0.744), 0.154, 0.083, IRON, n=24)
    hoop("breast", (0, 0.27, 0.744), FWD, 0.135, 0.015, EDGE)
    boss("breast", (0, 0.269, 0.744), 0.108, 0.035, COPPER, n=20)
    boss("breast", (0, 0.291, 0.744), 0.077, 0.031, LIGHT, n=20)
    for i in range(12):
        a = tau * i / 12
        bar(
            "breast",
            (0.087 * sin(a), 0.294, 0.744 + 0.087 * cos(a)),
            (0.118 * sin(a), 0.294, 0.744 + 0.118 * cos(a)),
            0.009,
            EDGE,
            0.005,
            5,
        )
    bar("pendulum", (0, 0.267, 0.647), (0, 0.253, 0.436), 0.012, EDGE)
    boss("pendulum", (0, 0.254, 0.427), 0.043, 0.03, BRASS, n=12)
    boss("pendulum", (0, 0.274, 0.427), 0.025, 0.02, ENAMEL, n=10)
    boss("breast", (0, 0, 0.993), 0.221, 0.119, COPPER, UP)
    hoop("breast", (0, 0, 1.014), UP, 0.217, 0.023, EDGE)
    # One horizontal rolled lip seals the sapphire cap to the brass mask.
    first = len(P.bm.faces)
    P.loft(
        [
            ((0, 0.019, z), r, r * 0.71, r * 0.71, 2)
            for z, r in [
                (0.988, 0.113),
                (1.04, 0.23),
                (1.124, 0.314),
                (1.201, 0.347),
                (1.25, 0.354),
                (1.256, 0.364),
                (1.28, 0.364),
                (1.287, 0.351),
                (1.342, 0.335),
                (1.403, 0.278),
                (1.449, 0.18),
                (1.47, 0.074),
            ]
        ],
        BRASS,
        "head",
        n=24 * detail,
        sub=1,
        bevel=0.085,
    )
    for f in P.bm.faces[first:]:
        z = f.calc_center_median().z
        if z > 1.25:
            f.material_index = ENAMEL if z > 1.287 else EDGE
    for s, side in SIDES:
        x = s * 0.154
        # Ocular assemblies sit deep inside a heart-shaped facial disc.
        for y, r, w, m in [
            (0.184, 0.17, 0.117, COPPER),
            (0.236, 0.15, 0.08, EDGE),
            (0.267, 0.129, 0.056, IRON),
            (0.291, 0.101, 0.03, BRASS),
            (0.309, 0.082, 0.027, LIGHT),
            (0.326, 0.037, 0.019, IRON),
        ]:
            boss("head", (x, y, 1.225), r, w, m, n=20)
        hoop("head", (x, 0.301, 1.225), FWD, 0.115, 0.009, EDGE, 20)
        boss("head", (x - 0.009, 0.336, 1.244), 0.012, 0.008, BONE, n=8)
        vane("head", (s * 0.225, 0.01, 1.31), (s * 0.359, -0.04, 1.56), 0.074, 0.047, BRASS)
        vane("head", (s * 0.247, 0.06, 1.31), (s * 0.389, 0.01, 1.459), 0.042, 0.025, ENAMEL)
        vane("brow." + side, (s * 0.02, 0.32, 1.27), (s * 0.36, 0.276, 1.408), 0.045, 0.037, EDGE)
        vane("head", (s * 0.294, 0.14, 1.172), (s * 0.211, 0.177, 0.967), 0.058, 0.027, COPPER)
        # Pivoted primary feathers sit underneath the shorter shoulder coverts.
        wing = "wing." + side
        prim = "primaries." + side
        bar(wing, (s * 0.259, 0, 0.923), (s * 0.462, -0.028, 0.797), 0.082, IRON, 0.065)
        for i in range(6):
            vane(
                prim,
                (s * (0.389 + 0.026 * i), 0.045 - 0.024 * i, 0.875 - 0.015 * i),
                (s * (0.369 + 0.082 * i), -0.029 - 0.047 * i, 0.201 + 0.045 * i + 0.007 * i * i),
                0.069,
                0.031,
                QUILL if i % 2 == 0 else COPPER,
            )
        for i in range(5):
            vane(
                wing,
                (s * (0.283 + 0.029 * i), 0.071 - 0.019 * i, 0.987),
                (s * (0.327 + 0.08 * i), 0.125 - 0.032 * i, 0.491 + 0.047 * i),
                0.07,
                0.039,
                ENAMEL if i % 2 == 0 else BRASS,
            )
        dome(wing, (s * 0.365, 0.002, 0.923), (0.157, 0.142, 0.145), BRASS, 14)
        boss(wing, (s * 0.365, 0.133, 0.923), 0.091, 0.047, IRON, n=14)
        hoop(wing, (s * 0.365, 0.159, 0.923), FWD, 0.073, 0.012, EDGE, 16)
        boss(wing, (s * 0.365, 0.162, 0.923), 0.051, 0.038, ENAMEL, n=10)
        boss(wing, (s * 0.365, 0.185, 0.923), 0.018, 0.009, EDGE, n=8)
    vane("head", (0, 0.245, 1.435), (0, 0.322, 1.244), 0.071, 0.032, BRASS)
    vane("head", (0, 0.279, 1.215), (0, 0.396, 1.086), 0.066, 0.045, EDGE, False)
    vane("jaw", (0, 0.262, 1.118), (0, 0.352, 1.054), 0.052, 0.032, COPPER, False)


def snail() -> None:
    # Armoured foot, articulated turret neck and paired optical stalks.
    P.loft(
        [
            ((0, y, z), w, d, d, 2.6)
            for y, z, w, d in [
                (-0.794, 0.057, 0.033, 0.032),
                (-0.666, 0.095, 0.154, 0.088),
                (-0.43, 0.115, 0.279, 0.115),
                (-0.16, 0.13, 0.32, 0.13),
                (0.19, 0.122, 0.333, 0.122),
                (0.422, 0.118, 0.307, 0.118),
                (0.562, 0.107, 0.247, 0.107),
                (0.592, 0.089, 0.148, 0.081),
            ]
        ],
        IRON,
        "frame",
        n=16 * detail,
        sub=1,
        bevel=0.11,
    )
    for i in range(8):
        y = -0.64 + 0.164 * i
        r = (0.168, 0.251, 0.31, 0.346, 0.362, 0.362, 0.329, 0.277)[i]
        P.loft(
            [
                ((0, y - 0.114, 0.13), r * 0.73, 0.061, 0.061, 2.4),
                ((0, y - 0.05, 0.14), r, 0.088, 0.088, 2.55),
                ((0, y + 0.052, 0.143), r * 0.971, 0.099, 0.099, 2.55),
            ],
            BRASS if i % 2 else COPPER,
            "frame",
            n=16 * detail,
            sub=1,
            bevel=0.13,
        )
        for s, _ in SIDES:
            boss("frame", (s * r * 0.976, y - 0.019, 0.142), 0.027, 0.019, EDGE, (s, 0, 0), 8)
    # The winding faces turn around one transverse axle. A shallow cant exposes both
    # the profile and the near coil when the player faces the shell head-on.
    origin = Vector(SHELL_ORIGIN)
    axis = SHELL_AXIS
    span = Vector((-axis.y, axis.x, 0))

    def place(x: float, y: float, z: float) -> Point:
        return tuple(origin + axis * x + span * y + Vector((0, 0, z)))

    boss("shell", tuple(origin), 0.439, 0.548, IRON, tuple(axis), 32)
    for x in (-0.207, 0, 0.207):
        hoop("shell", place(x, 0, 0), tuple(axis), 0.441, 0.026, BRASS, 32)
    for i in range(16):
        a = tau * i / 16
        radial = span * cos(a) + Vector((0, 0, sin(a)))
        pts = [
            (place(x, r * cos(a), r * sin(a)), w, d, d, 2.7)
            for x, r, w, d in [
                (-0.234, 0.418, 0.068, 0.025),
                (-0.168, 0.438, 0.084, 0.038),
                (0, 0.443, 0.092, 0.04),
                (0.168, 0.438, 0.084, 0.038),
                (0.234, 0.418, 0.068, 0.025),
            ]
        ]
        P.loft(
            pts,
            ENAMEL if i % 4 else COPPER,
            "shell",
            ref=tuple(radial.cross(axis)),
            n=8 * detail,
            sub=1,
            bevel=0.04,
        )
        boss("shell", tuple(origin + radial * 0.48), 0.023, 0.018, EDGE, tuple(radial), 8)
    for s, side in SIDES:
        n = tuple(axis * s)
        boss("shell", place(s * 0.272, 0, 0), 0.431, 0.062, BRASS, n, 32)
        boss("shell", place(s * 0.306, 0, 0), 0.379, 0.032, ENAMEL, n, 32)
        hoop("shell", place(s * 0.313, 0, 0), n, 0.394, 0.014, EDGE, 36)
        hoop("shell", place(s * 0.322, 0, 0), n, 0.345, 0.012, COPPER, 32)
        for i in range(16):
            a = tau * i / 16
            boss("shell", place(s * 0.307, 0.411 * cos(a), 0.411 * sin(a)), 0.013, 0.013, IRON, n, 6)
        stations = []
        for i in range(69):
            a = tau * 2.3 * i / 68
            r = 0.054 + 0.269 * i / 68
            stations.append((place(s * 0.334, r * cos(a), r * sin(a)), 0.024, 0.028, 0.028, 2.5))
        P.loft(stations, EDGE, "spool", ref=tuple(axis), n=8 * detail, sub=1, bevel=0.12)
        boss("spool", place(s * 0.339, 0, 0), 0.085, 0.066, IRON, n, 16)
        boss("spool", place(s * 0.377, 0, 0), 0.066, 0.036, BRASS, n, 12)
        boss("spool", place(s * 0.399, 0, 0), 0.045, 0.027, LIGHT, n, 12)
    bar("neck", (0, 0.289, 0.166), (0, 0.469, 0.452), 0.163, IRON, 0.129, 14)
    for i in range(3):
        boss(
            "neck", (0, 0.328 + 0.045 * i, 0.226 + 0.063 * i), 0.174 - 0.011 * i, 0.036, BRASS, (0, 0.53, 0.85), 16
        )
    dome("head", (0, 0.466, 0.434), (0.229, 0.177, 0.153), BRASS, 20)
    boss("head", (0, 0.604, 0.456), 0.109, 0.076, IRON, n=20)
    hoop("head", (0, 0.642, 0.456), FWD, 0.092, 0.012, EDGE, 20)
    boss("head", (0, 0.65, 0.456), 0.065, 0.028, LIGHT, n=16)
    for s, side in SIDES:
        stalk, optic, guard = ("stalk." + side, "optic." + side, "guard." + side)
        start, end = (s * 0.106, 0.456, 0.534), (s * 0.227, 0.51, 0.819)
        bar(stalk, start, end, 0.042, IRON, 0.031)
        for t, r in [(0.1, 0.06), (0.29, 0.051), (0.665, 0.045), (0.85, 0.053)]:
            d = Vector(end) - Vector(start)
            boss(stalk, tuple(Vector(start) + t * d), r, 0.033, EDGE, tuple(d), 10)
        dome(optic, end, (0.103, 0.123, 0.101), BRASS, 14)
        x = end[0]
        for y, r, w, m in [
            (0.591, 0.104, 0.068, COPPER),
            (0.632, 0.089, 0.044, EDGE),
            (0.658, 0.077, 0.035, IRON),
            (0.68, 0.058, 0.026, LIGHT),
            (0.697, 0.024, 0.013, IRON),
        ]:
            boss(optic, (x, y, 0.819), r, w, m, n=16)
        vane(optic, (x - s * 0.098, 0.674, 0.859), (x + s * 0.132, 0.653, 0.924), 0.03, 0.021, ENAMEL)
        vane(guard, (s * 0.16, 0.491, 0.436), (s * 0.328, 0.692, 0.294), 0.076, 0.045, COPPER)
        vane(guard, (s * 0.123, 0.499, 0.446), (s * 0.231, 0.696, 0.264), 0.066, 0.038, ENAMEL)
        boss(guard, (s * 0.185, 0.558, 0.426), 0.048, 0.036, EDGE, n=10)
    P.loft(
        [
            ((0, y, z), r, d, d, 3)
            for y, z, r, d in [
                (0.527, 0.356, 0.141, 0.042),
                (0.606, 0.349, 0.19, 0.063),
                (0.68, 0.347, 0.151, 0.052),
                (0.706, 0.354, 0.091, 0.029),
            ]
        ],
        COPPER,
        "head",
        n=12 * detail,
        sub=1,
        bevel=0.14,
    )
    for i in (-2, -1, 0, 1, 2):
        x = i * 0.048
        bar("head", (x, 0.711 - 0.007 * abs(i), 0.325), (x, 0.711 - 0.007 * abs(i), 0.38), 0.009, EDGE, n=6)


def maps(folder: Path) -> dict[str, bpy.types.Image]:
    """Bake brass hammer marks, milled grain and enamel cloisonné in tile space."""
    colors = [
        (60, 49, 48),
        (196, 134, 62),
        (143, 71, 35),
        (240, 193, 101),
        (43, 72, 134) if OWL else (148, 28, 44),
        (69, 97, 157),
        (233, 200, 149),
        (255, 153, 45),
    ]
    size = 192
    atlas = {role: np.zeros((2 * size, 4 * size, 3)) for role in ("case", "orm", "normal")}
    y, x = (np.indices((size, size)) + 0.5) / size
    for i, color in enumerate(colors):
        rng = np.random.default_rng(2356 + i)
        cloud = finish.noise(rng, x, y, 5, 5)
        stipple = finish.noise(rng, x, y, 35, 37)
        brush = finish.noise(rng, x, y, 6, 119)
        pits = np.maximum(0, stipple - 0.46)
        satin = i in (ENAMEL, QUILL)
        # The etched network has a worn gilt edge and a recessed dark channel.
        period = y * 5 + np.abs((x * 5) % 1 - 0.5) if OWL else y * 4 + 0.26 * np.cos(x * tau * 4)
        channel = np.abs((period + 0.5) % 1 - 0.5)
        incised = np.clip((0.074 - channel) * 34, 0, 1) if satin else pits
        gold = np.clip((0.029 - np.abs(channel - 0.089)) * 39, 0, 1) if satin else 0.06 * stipple
        height = 0.093 * stipple + 0.031 * brush - 0.29 * incised + 0.074 * gold
        blemish = 0.115 * cloud + 0.055 * stipple + 0.055 * brush - 0.39 * incised
        rgb = (
            np.array(color) * (1 + blemish[..., None]) * (1 - gold[..., None])
            + np.array((215, 153, 76)) * gold[..., None]
        )
        dy, dx = np.gradient(height)
        normal = np.stack((-dx, -dy, np.ones_like(x)), axis=-1)
        normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
        rough = (0.29 if satin else 0.385) + 0.09 * cloud + 0.073 * brush + 0.18 * incised
        metallic = np.full_like(x, 0.28 if satin else (0.65 if i == IRON else 0.794)) + 0.11 * gold
        target = np.s_[i // 4 * size : (i // 4 + 1) * size, i % 4 * size : (i % 4 + 1) * size]
        atlas["case"][target] = rgb
        atlas["normal"][target] = (normal + 1) * 127.5
        atlas["orm"][target] = np.stack((1 - 0.38 * incised - 0.15 * pits, rough, metallic), axis=-1) * 255
    glow = np.clip(1 - 2 * np.hypot(x - 0.5, y - 0.5), 0, 1)
    atlas["emission"] = np.stack((np.ones_like(x), 0.48 + 0.39 * glow, 0.064 + 0.23 * glow), axis=-1) * 255
    images = {}
    for role, data in atlas.items():
        path = folder / f"{ID}-{role}.png"
        finish.png(path, data)
        img = bpy.data.images.load(str(path))
        if role in ("orm", "normal"):
            img.colorspace_settings.name = "Non-Color"
        img.pack()
        img.filepath_raw = "//packed/" + path.name
        images[role] = img
    return images


def bind_materials(mesh: bpy.types.Mesh, images: dict) -> None:
    for name in ("enamel-case", "amber-core"):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.use_backface_culling = True
        mesh.materials.append(mat)
        nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
        shader = nodes.get("Principled BSDF")

        def image(role: str, y: int, nodes: bpy.types.Nodes = nodes) -> bpy.types.NodeSocket:
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = images[role]
            tex.location = (-950, y)
            return tex.outputs[0]

        if name == "amber-core":
            shader.inputs["Base Color"].default_value = (0.62, 0.158, 0.013, 1)
            link(image("emission", 190), shader.inputs["Emission Color"])
            shader.inputs["Emission Strength"].default_value = 2.4
            continue
        link(image("case", 485), shader.inputs["Base Color"])
        split = nodes.new("ShaderNodeSeparateColor")
        split.location = (-568, 65)
        link(image("orm", 85), split.inputs[0])
        link(split.outputs[1], shader.inputs["Roughness"])
        link(split.outputs[2], shader.inputs["Metallic"])
        orm = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        orm.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        ao = nodes.new("ShaderNodeGroup")
        ao.node_tree = orm
        ao.location = (-312, 485)
        link(split.outputs[0], ao.inputs["Occlusion"])
        normal = nodes.new("ShaderNodeNormalMap")
        normal.location = (-505, -242)
        link(image("normal", -291), normal.inputs["Color"])
        link(normal.outputs[0], shader.inputs["Normal"])


def prepare(multiplier: int) -> tuple:
    global P, detail
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    scene.name = ID + ("-high" if multiplier > 1 else "-runtime")
    scene.render.fps = 30
    scene.frame_start, scene.frame_end = 0, 60
    detail = multiplier
    P = h.Parts(bmesh, "low")
    (owl if OWL else snail)()
    bm = P.bm
    minimum = min(v.co.z for v in bm.verts)
    assert abs(minimum) < 0.012, minimum
    for vertex in bm.verts:
        if vertex.co.z < 0.02:
            vertex.co.z = max(0, vertex.co.z - minimum)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="FIXED")
    bm.normal_update()
    assert all(e.is_manifold for e in bm.edges)
    assert all(f.calc_area() > 1e-11 for f in bm.faces)
    uv = bm.loops.layers.uv.new("Finish")
    for face in bm.faces:
        index = face.material_index
        ax = max(range(3), key=lambda j: abs(face.normal[j]))
        ui, vi = ((1, 2), (0, 2), (0, 1))[ax]
        # The padded swatches are intentionally reused across every matching plate.
        for loop in face.loops:
            p = loop.vert.co
            if index == LIGHT:
                u = 0.5 + 0.645 * p[ui]
                v = 0.5 + 0.632 * (p[vi] - ((0.93 if OWL else 0.644) if vi == 2 else 0.22))
            else:

                def projected(axis: int, p: Vector = p) -> float:
                    return 0.5 + 0.365 * p[axis] + (0.145 if axis != 2 else -0.31)

                u = (index % 4 + projected(ui)) / 4
                v = (index // 4 + projected(vi)) / 2
                assert 0.012 < projected(ui) < 0.988 and 0.012 < projected(vi) < 0.988, (p, index, ui, vi)
            loop[uv].uv = (u, v)
        face.material_index = int(index == LIGHT)
    mesh = bpy.data.meshes.new(ID + "-body")
    bm.to_mesh(mesh)
    bm.free()
    body = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(body)
    with tempfile.TemporaryDirectory() as directory:
        bind_materials(mesh, maps(Path(directory)))
    for bone in h.BONE_NAMES:
        body.vertex_groups.new(name=bone)
    arm = h.build_armature(bpy, scene, ID)
    body.parent = arm
    body.modifiers.new("Rigid plate skin", "ARMATURE").object = arm
    sockets = h.add_sockets(bpy, scene, arm)
    bpy.context.view_layer.update()
    print("TOPOLOGY", ID, detail, len(mesh.polygons), len(mesh.vertices), flush=True)
    return scene, arm, body, sockets


def ease(frame: float, start: float, end: float) -> float:
    u = max(0, min(1, (frame - start) / (end - start)))
    return u * u * (3 - 2 * u)


DURATIONS = {"idle": 60, "attack": 36, "hit": 15, "death": 45, "frozen": 30}
TIMINGS = {m: t for m, t in zip(MOVES, ((36, 13), (30, 11), (36, 16)))}
FRAMES = {**DURATIONS, **{"intent-" + m: 18 for m in MOVES}, **{"action-" + m: t[0] for m, t in TIMINGS.items()}}


def pose(clip: str, t: int) -> dict[str, Point]:
    tell = attack = shield = charge = hit = down = idle = wake = 0.0
    wind = brace = call = 0.0
    if clip == "idle":
        idle = sin(t * tau / 60)
        wake = (1 - cos(t * tau / 60)) * 0.5
    elif clip == "hit":
        hit = ease(t, 0, 3) - ease(t, 3, 15)
    elif clip == "death":
        down = ease(t, 3, 32) - 0.064 * (ease(t, 32, 36) - ease(t, 36, 43))
        hit = ease(t, 0, 4) - ease(t, 4, 14)
    elif clip != "frozen":
        move = MOVES[0] if clip == "attack" else clip.split("-", 1)[1]
        frames, impact = TIMINGS[move]
        if clip.startswith("intent-"):
            tell = ease(t, 0, 10)
            pulse = 0
        else:
            tell = (ease(t, 0, 6) if clip == "attack" else 1) * (1 - ease(t, 6, impact))
            pulse = ease(t, 5, impact) - ease(t, impact + (1 if move == MOVES[0] else 4), frames)
        if move == MOVES[0]:
            wind, attack = tell, pulse
        elif move == MOVES[1]:
            brace, shield = tell, pulse
        else:
            call, charge = tell, pulse
    rot = {"frame": (91.16 * down, 0, -54 * down) if OWL else (0, 73.36 * down, -16 * down)}
    if OWL:
        rot.update(
            {
                "breast": (2 * idle + 13 * wind - 26 * attack + 13 * hit - 8 * shield + 6 * charge, 0, 0),
                "head": (
                    -3 * idle - 15 * wind + 9 * attack + 12 * hit - 13 * shield + 27 * charge - 5 * down,
                    6 * call,
                    18 * wake - 16 * brace + 24 * hit,
                ),
                "jaw": (-35 * charge - 22 * attack - 6 * call, 0, 0),
                "pendulum": (0, 18 * idle + 38 * hit - 51 * down + 15 * attack, 0),
            }
        )
        for s, side in SIDES:
            rot["wing." + side] = (
                5 * idle + 12 * attack - 12 * wind + 6 * down,
                s
                * (
                    -5 * wake
                    - 67 * wind
                    - 17 * attack
                    + 4 * brace
                    + 13 * shield
                    - 48 * charge
                    - 14 * hit
                    - 17 * down
                ),
                s * (9 * wind + 37 * attack + 39 * shield + 14 * brace - 15 * call),
            )
            rot["primaries." + side] = (
                7 * idle + 28 * attack + 57 * shield,
                s * (-17 * wind - 18 * attack - 24 * charge - 10 * hit + 8 * brace),
                s * (16 * attack + 19 * brace),
            )
            rot["brow." + side] = (0, s * (7 * idle + 14 * wind - 12 * hit + 10 * shield - 19 * charge), 0)
    else:
        rot.update(
            {
                "shell": (2 * idle - 8 * wind + 11 * attack + 5 * hit, 0, 6 * wake + 15 * brace + 23 * shield),
                "spool": (4 * idle - 28 * wind + 61 * attack + 115 * charge - 46 * call - 65 * down, 0, 0),
                "neck": (
                    -3 * idle + 6 * wind - 39 * attack - 9 * hit + 4 * brace + 13 * shield - 11 * charge,
                    0,
                    0,
                ),
                "head": (
                    4 * idle - 9 * wind + 27 * attack + 4 * hit - 16 * brace - 40 * shield + 15 * charge,
                    8 * call + 13 * hit,
                    4 * wake - 8 * hit,
                ),
            }
        )
        for s, side in SIDES:
            rot["stalk." + side] = (
                6 * idle * s + 7 * hit + 2 * wind - 22 * attack - 32 * shield - 23 * down,
                s * (9 * wake + 18 * brace + 31 * shield + 15 * wind - 22 * charge - 24 * down),
                s * 9 * call,
            )
            rot["optic." + side] = (
                -4 * idle * s - 8 * wind + 25 * attack + 26 * shield,
                0,
                s * (7 * wake + 18 * hit),
            )
            rot["guard." + side] = (
                17 * wind + 31 * attack + 52 * shield,
                -s * (18 * charge + 27 * brace + 31 * hit),
                s * (22 * shield + 27 * attack),
            )
    return rot


def animate(scene: bpy.types.Scene, arm: bpy.types.Object, body: bpy.types.Object) -> None:
    arm.animation_data_create()
    basis = {b.name: b.matrix_local.to_quaternion() for b in arm.data.bones}
    for clip, frames in FRAMES.items():
        action = bpy.data.actions.new(clip)
        action.use_fake_user = True
        arm.animation_data.action = action
        for t in range(frames + 1):
            for name, angles in pose(clip, t).items():
                joint = arm.pose.bones[name]
                q = (
                    Quaternion(SHELL_AXIS, radians(angles[0]))
                    if name == "spool"
                    else Euler(tuple(radians(a) for a in angles), "XYZ").to_quaternion()
                )
                joint.rotation_quaternion = basis[name].inverted() @ q @ basis[name]
                joint.keyframe_insert("rotation_quaternion", frame=t)
            frame = arm.pose.bones["frame"]
            frame.location = (0, 0, 0)
            frame.keyframe_insert("location", frame=t)
        if clip == "death":
            for t in range(frames + 1):
                scene.frame_set(t)
                obj = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
                z = min(v.co.z for v in obj.data.vertices)
                frame.location = basis["frame"].inverted() @ Vector((0, 0, -z))
                frame.keyframe_insert("location", frame=t)
    arm.animation_data.action = None
    for joint in arm.pose.bones:
        joint.matrix_basis = Matrix.Identity(4)
    scene.frame_set(0)
    bpy.context.view_layer.update()


def export(arm: bpy.types.Object) -> None:
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(GLB),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        export_skins=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_optimize_animation_size=False,
        export_frame_range=False,
        export_anim_single_armature=True,
        export_reset_pose_bones=True,
        export_rest_position_armature=True,
        export_apply=False,
        export_yup=True,
        export_vertex_color="NONE",
    )
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), compress=True)


def reimport() -> tuple:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=str(GLB), disable_bone_shape=True)
    (arm,) = [o for o in scene.objects if o.type == "ARMATURE"]
    (body,) = [o for o in scene.objects if o.type == "MESH"]
    actions = {a.name: a for a in bpy.data.actions}
    assert set(actions) == set(FRAMES)
    for track in arm.animation_data.nla_tracks:
        track.mute = True
    return scene, arm, body, actions


def render(scene: bpy.types.Scene, targets: list, shots: list) -> None:
    h.PIECE = ID
    font = next(
        p
        for p in (
            Path("/System/Library/Fonts/Supplemental/Arial.ttf"),
            Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        )
        if p.is_file()
    )
    h.setup_render(scene, 448, 448)
    scene.eevee.taa_render_samples = 8
    h.stage(bpy, scene)
    for label, position, look, scale, path in shots:
        if targets:
            arm, actions, clip, frame = targets.pop(0)
            arm.animation_data.action = actions[clip]
            scene.frame_set(frame)
        h.aim(bpy, scene, position, look)
        scene.camera.data.type = "ORTHO"
        scene.camera.data.ortho_scale = scale
        h.shoot(bpy, scene, path)
        subprocess.run(
            [
                "magick",
                str(path),
                "-background",
                "#211d19",
                "-gravity",
                "south",
                "-splice",
                "0x36",
                "-fill",
                "#efdfc1",
                "-font",
                str(font),
                "-pointsize",
                "18",
                "-annotate",
                "+0+8",
                label,
                str(path),
            ],
            check=True,
        )


def review(tmp: Path, high: bool = False) -> None:
    target = (0, 0, 0.778 if OWL else 0.54)
    scale = 1.875 if OWL else 1.79
    angle = (1.9, 3.8, 1.55) if OWL else (2.28, 3.8, 1.61)
    shots = [
        (
            "High source" if high else "Runtime export",
            angle,
            target,
            scale,
            tmp / ("high.png" if high else "low.png"),
        )
    ]
    if high:
        render(bpy.context.scene, [], shots)
        return
    scene, arm, body, actions = reimport()
    targets = [(arm, actions, "frozen", 0)]
    for i, (label, clip, t, cam) in enumerate(
        [
            ("Front", "frozen", 0, (0, 4, 1.03)),
            ("Back", "frozen", 0, (-1.2, -3.8, 1.7)),
            ("Profile", "frozen", 0, (4, 0, 1.08)),
            ("Warning", "intent-" + MOVES[0], 18, angle),
            (MOVES[0].replace("-", " ").title(), "action-" + MOVES[0], 13, angle),
            (MOVES[1].title(), "action-" + MOVES[1], 11, angle),
            (MOVES[2].replace("-", " ").title(), "action-" + MOVES[2], 16, angle),
            ("Recoil", "hit", 3, angle),
            ("Down", "death", 45, angle),
        ]
    ):
        targets.append((arm, actions, clip, t))
        size = scale
        look = target
        if i >= 3:
            arm.animation_data.action = actions[clip]
            scene.frame_set(t)
            obj = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
            vertices = np.array([v.co[:] for v in obj.data.vertices])
            look = (vertices.min(axis=0) + vertices.max(axis=0)) * 0.5
            local = (vertices - look) @ np.asarray(
                (Vector(look) - Vector(cam)).to_track_quat("-Z", "Y").to_matrix()
            )
            size = max(scale, float(np.abs(local[:, :2]).max()) * 2.14)
        shots.append((label, cam, look, size, tmp / f"{i}.png"))
    render(scene, targets, shots)
    for name, files, cols in [
        ("review-contact-sheet", [tmp / f"{i}.png" for i in range(9)], 3),
        ("high-vs-runtime", [tmp / "high.png", tmp / "low.png"], 2),
    ]:
        subprocess.run(
            [
                "magick",
                "montage",
                *map(str, files),
                "-tile",
                f"{cols}x",
                "-geometry",
                "+1+1",
                "-background",
                "#211d19",
                str(OUT / f"{name}.png"),
            ],
            check=True,
        )

    h.aim(bpy, scene, angle, target)
    scene.camera.data.ortho_scale = 2.61 if OWL else 1.79
    scene.eevee.taa_render_samples = 6
    clips = [prefix + m for m in MOVES for prefix in ("intent-", "action-")] + ["hit", "death"]
    index = 0
    for clip in clips:
        arm.animation_data.action = actions[clip]
        for t in range(0, FRAMES[clip], 2):
            scene.frame_set(t)
            h.shoot(bpy, scene, tmp / f"move-{index:03}.png")
            index += 1
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-loglevel",
            "error",
            "-y",
            "-framerate",
            "15",
            "-i",
            str(tmp / "move-%03d.png"),
            "-c:v",
            "libx264",
            "-threads",
            "2",
            "-preset",
            "medium",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "18",
            "-movflags",
            "+faststart",
            str(OUT / "review-moves.mp4"),
        ],
        check=True,
    )


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def record(path: Path) -> dict:
    return {"path": str(path.relative_to(REPO)), "sha256": digest(path), "bytes": path.stat().st_size}


def write(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def gltf(p: Point) -> list[float]:
    return [float(p[0]), float(p[2]), float(-p[1])]


def validate() -> None:
    doc, accessor, _ = h.parse_glb(GLB.read_bytes())
    nodes = [n.get("name") for n in doc["nodes"]]
    (skin,) = doc["skins"]
    joints = [nodes[j] for j in skin["joints"]]
    assert set(joints) == set(h.BONE_NAMES) and len(joints) <= 40
    assert np.isfinite(accessor(skin["inverseBindMatrices"])).all()
    assert len(doc["images"]) == len(doc["textures"]) == 4
    assert all(i["mimeType"] == "image/png" and "bufferView" in i for i in doc["images"])
    (mesh,) = doc["meshes"]
    prims = mesh["primitives"]
    tris = sum(len(accessor(p["indices"])) // 3 for p in prims)
    assert len(prims) == 2 and tris <= 25000

    def attribute(name: str) -> np.ndarray:
        values = np.concatenate([accessor(p["attributes"][name]) for p in prims])
        assert np.isfinite(values).all(), name
        return values

    positions = attribute("POSITION")
    weights = attribute("WEIGHTS_0")
    error = float(abs(weights.sum(axis=1) - 1).max())
    assert error < 1e-6 and (weights > 0).sum(axis=1).max() == 1
    assert attribute("JOINTS_0").max() < len(joints)
    assert np.allclose(np.linalg.norm(attribute("TANGENT")[:, :3], axis=1), 1, atol=0.0001)
    assert abs(positions[:, 1].min()) < 0.001
    for animation in doc["animations"]:
        name = animation["name"]
        length = max(accessor(s["input"]).max() for s in animation["samplers"])
        assert abs(length - FRAMES[name] / 30) < 0.0001
        for channel in animation["channels"]:
            samples = accessor(animation["samplers"][channel["sampler"]]["output"])
            assert np.isfinite(samples).all()
            if nodes[channel["target"]["node"]] in ("root", ID):
                assert np.allclose(samples, samples[0], atol=1e-6)
    scene, arm, body, actions = reimport()
    images = {i.name: list(i.size) for i in bpy.data.images if i.type == "IMAGE"}
    assert len(images) == 4 and all(min(size) > 0 for size in images.values()), images
    limits = np.full(3, np.inf)
    lower, upper = limits, -limits
    summary = {}
    held = {}
    rest = None
    socket_error = 0.0
    matrices = {n: arm.data.bones[n].matrix_local.inverted() for n in joints}
    xyz = np.empty(len(body.data.vertices) * 3, dtype=np.float32)
    groups = np.array([body.vertex_groups[x.groups[0].group].name for x in body.data.vertices])
    masks = {} if OWL else {name: groups == name for name in ("optic.L", "optic.R", "stalk.L", "stalk.R", "head")}
    for clip, frames in FRAMES.items():
        arm.animation_data.action = actions[clip]
        clearance = {name: float("inf") for name in masks}
        floor, peak, samples = [], 0.0, []
        for t in range(frames + 1):
            scene.frame_set(t)
            obj = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
            assert np.allclose(np.asarray(obj.matrix_world), np.eye(4), atol=1e-5)
            obj.data.vertices.foreach_get("co", xyz)
            v = xyz.reshape(-1, 3)
            assert np.isfinite(v).all()
            if not OWL:
                # Test each eye and stalk against the shell in its animated local frame.
                inv = np.asarray((arm.pose.bones["shell"].matrix @ matrices["shell"]).inverted())
                q = v @ inv[:3, :3].T + inv[:3, 3] - SHELL_ORIGIN
                axial = np.abs(q @ np.asarray(SHELL_AXIS))
                radial = np.sqrt(np.maximum(0, (q * q).sum(axis=1) - axial**2))
                bands = [(0.274, 0.485), (0.308, 0.431), (0.326, 0.41), (0.36, 0.351), (0.421, 0.088)]
                outside = np.minimum.reduce([np.maximum(axial - w, radial - r) for w, r in bands])
                for name, mask in masks.items():
                    clearance[name] = min(clearance[name], float(outside[mask].min()))
            floor.append(float(v[:, 2].min()))
            lower = np.minimum(lower, v.min(axis=0))
            upper = np.maximum(upper, v.max(axis=0))
            if t == 0:
                start = v.copy()
            peak = max(peak, float(np.linalg.norm(v - start, axis=1).max()))
            if clip.startswith("intent-") and t >= 10:
                key = clip.removeprefix("intent-")
                if t == 10:
                    held[key] = v.copy()
                assert np.max(abs(v - held[key])) < 0.00001
            if clip.startswith("action-") and t == 0:
                assert np.max(abs(v - held[clip.removeprefix("action-")])) < 0.00001
            for socket, (bone, point) in h.SOCKETS.items():
                pos = arm.matrix_world @ arm.pose.bones[bone].matrix @ matrices[bone] @ Vector(point)
                actual = bpy.data.objects[socket].matrix_world.translation
                socket_error = max(socket_error, (actual - pos).length)
            samples.append(float(bpy.data.objects["socket-weapon"].matrix_world.translation.y))
        if clip == "idle":
            rest = start
        if clip in ("idle", "hit", "attack") or clip.startswith("action-"):
            assert rest is not None and np.max(abs(v - rest)) < 0.0001, clip
        summary[clip] = {
            "framesChecked": frames + 1,
            "duration": frames / 30,
            "minFloorM": min(floor),
            "maxFloorM": max(floor),
            "maxDisplacementM": peak,
            "weaponReachM": max(samples),
            "maxReachFrame": int(np.argmax(samples)),
        }
        if clearance:
            summary[clip]["shellClearanceM"] = clearance
            assert min(clearance.values()) > 0, (clip, clearance)
        if clip == "death":
            span = np.ptp(v[v[:, 2] < 0.004, :2], axis=0)
            summary[clip]["downSupportSpanM"] = span.tolist()
            assert np.linalg.norm(span) > 0.35, span
        print("MOTION", clip, summary[clip], flush=True)
        assert max(map(abs, floor)) < 0.001, (clip, min(floor), max(floor))
        assert peak < 0.00001 if clip == "frozen" else peak > 0.02
    assert summary["action-" + MOVES[0]]["maxReachFrame"] == TIMINGS[MOVES[0]][1]
    assert socket_error < 0.0001, socket_error
    center = (lower + upper) * 0.5
    budget = {"tris": tris, "materials": 2, "bones": len(joints), "influences": 1}
    manifest = OUT / f"{ID}.manifest.json"
    write(
        manifest,
        {
            "id": ID,
            "version": 1,
            "glb": GLB.name,
            "frame": {"units": "m", "up": "+Y", "forward": "-Z", "origin": "floor"},
            "root": ID,
            "mesh": ID + "-body",
            "bounds": {"min": positions.min(axis=0).tolist(), "max": positions.max(axis=0).tolist()},
            "skeleton": {"root": "root", "bones": len(joints), "joints": joints, "maxInfluences": 1},
            "rootMotion": "code-owned; root joint fixed",
            "clips": {
                n: {
                    "duration": frames / 30,
                    "loop": "repeat" if n in ("frozen", "idle") else "once",
                    "events": {"impact": 13 / 30} if n == "attack" else {"down": 32 / 30} if n == "death" else {},
                    **({"held": True} if n == "frozen" else {"endsOnFloor": True} if n == "death" else {}),
                }
                for n, frames in DURATIONS.items()
            },
            "intentClips": {m: "intent-" + m for m in MOVES},
            "actionClips": {m: "action-" + m for m in MOVES},
            "actionTimings": {m: {"duration": f / 30, "impact": t / 30} for m, (f, t) in TIMINGS.items()},
            "sockets": {n: {"bone": b, "parent": b, "position": gltf(p)} for n, (b, p) in h.SOCKETS.items()},
            "emissive": {"material": "amber-core", "color": "#FF9126", "intensity": 1.4, "nodes": ["socket-hit"]},
            "materialSlots": {"enamel-case": {"set": None}, "amber-core": {"set": None, "emissive": True}},
            "cull": {"center": gltf(center), "radius": float(np.linalg.norm(upper - center)) + 0.01},
            "budget": budget,
        },
    )
    report = OUT / "reimport-report.json"
    write(
        report,
        {
            "pass": True,
            "blender": bpy.app.version_string,
            "glb_sha256": digest(GLB),
            "blend_sha256": digest(BLEND),
            "high_sha256": digest(HIGH),
            "generator_sha256": digest(HERE),
            "max_influences": 1,
            "unweighted_vertices": 0,
            "max_weight_sum_error": error,
            "triangles": tris,
            "vertices": len(positions),
            "bones": joints,
            "images": images,
            "materials": [m["name"] for m in doc["materials"]],
            "measuredClips": summary,
            "maxSocketErrorM": socket_error,
            "intentHoldAndActionHandoff": "All skinned vertices within 0.01 mm of frame 10 through hold and next action frame 0.",
            "ownerRigClipReview": "pending",
        },
    )
    write(
        SOURCE / "provenance.json",
        {
            "pieceId": ID,
            "version": 1,
            "route": "Original Blender lofts and turned fittings. Direct procedural PBR tile bake shared by high and low meshes.",
            "license": "Original project geometry, motion and textures. No external source artwork or paid assets.",
            "generator": record(HERE),
            "sourceFiles": [
                record(p)
                for p in (
                    HERE,
                    HERE.with_name("build-spring-hound.py"),
                    HERE.with_name("finish_surfaces.py"),
                    HIGH,
                    BLEND,
                    report,
                )
            ],
            "derivedFiles": [
                {**record(p), "path": f"public/assets/enemies/{ID}/{p.name}"} for p in (GLB, manifest)
            ],
            "references": [record(REPO / "docs/art-bible.md")],
            "reviewEvidence": [
                record(OUT / p) for p in ("review-contact-sheet.png", "high-vs-runtime.png", "review-moves.mp4")
            ],
            "validation": {
                "pass": True,
                "checks": [
                    "Blender reimport, all poses and sockets",
                    "Skin, motion and geometry budgets",
                    "Embedded PNGs and finite tangents",
                    "Held intent to action continuity",
                ],
            },
            "approvals": [
                {"gate": g, "status": "pending"} for g in ("concept", "model", "rig", "animation", "playtest")
            ],
        },
    )
    print("VERIFIED", ID, budget, flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        scene, arm, body, sockets = prepare(2)
        bpy.ops.wm.save_as_mainfile(filepath=str(HIGH), compress=True)
        review(tmp, True)
        scene, arm, body, sockets = prepare(1)
        animate(scene, arm, body)
        export(arm)
        review(tmp)
        validate()
