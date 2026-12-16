"""Generate the nine Clockwork Spire roadmap assemblies in isolated Blender.

Design dimensions and local attachment offsets are in glTF-oriented millimetres.
Blender and exported assets use metres. See assets-source/props/roadmap-kit/README.md.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
import sys
from math import cos, pi, sin, tau
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import itertools

from roadmap_finish import FINISHES, TILE, material

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "assets-source/props/roadmap-kit/staging"
GLB = OUT / "roadmap-kit.glb"
Point = tuple[float, float, float]
XY = tuple[float, float]
Face = tuple[int, ...]
GOLD, IRON, COPPER, JADE, WOOD, PAPER, RED, STEEL, BLUE, FROST, GLASS, LEAF = range(12)
HIGH = False
PARTS: list[Part] = []
ORIGIN = (0, 0, 0)


def xyz(p: Point) -> Vector:
    x, y, d = p
    return Vector((x, -d, y)) * 0.001


class Part:
    def __init__(
        self,
        name: str,
        parent: Part | None = None,
        at: Point = ORIGIN,
        motion: str = "",
    ):
        self.name = name
        self.parent = parent
        self.at = at
        self.motion = motion
        self.vertices: list[Point] = []
        self.faces: list[Face] = []
        self.uv: list[list[XY]] = []
        self.sockets: dict[str, tuple[Point, str]] = {}
        PARTS.append(self)

    def socket(self, name: str, at: Point, purpose: str) -> None:
        self.sockets[name] = (at, purpose)

    def solid(self, points: list[Point], faces: list[Face], finish: int) -> None:
        off = len(self.vertices)
        self.vertices.extend(points)
        lo, hi = np.min(points, axis=0), np.max(points, axis=0)
        extent = hi - lo
        for face in faces:
            self.faces.append(tuple(off + i for i in face))
            a, b, c = (Vector(points[i]) for i in face[:3])
            n = (b - a).cross(c - a)
            omit = max(range(3), key=lambda i: abs(n[i]))
            axes = [i for i in range(3) if i != omit]
            if finish == WOOD and extent[axes[0]] < extent[axes[1]]:
                axes.reverse()
            uv = []
            for i in face:
                u, v = ((points[i][j] - lo[j]) / max(0.001, extent[j]) for j in axes)
                uv.append(
                    (
                        (finish % 4 + 0.05 + 0.90 * u) / 4,
                        (finish // 4 + 0.05 + 0.90 * v) / 3,
                    )
                )
            self.uv.append(uv)

    def shell(
        self, rings: list[list[Point]], finish: int, closed: bool = False
    ) -> None:
        n = len(rings[0])
        count = len(rings)
        sides = []
        for row in range(count if closed else count - 1):
            s, t = row * n, ((row + 1) % count) * n
            for i in range(n):
                j = (i + 1) % n
                sides.append((s + i, s + j, t + j, t + i))
        if not closed:
            sides.extend(
                (tuple(reversed(range(n))), tuple(range((count - 1) * n, count * n)))
            )
        self.solid([p for ring in rings for p in ring], sides, finish)

    def relief(
        self, pts: list[XY], back: float, front: float, finish: int, bevel: float = 0
    ) -> None:
        rings = [[(x, y, d) for x, y in pts] for d in (back, front - bevel)]
        if bevel:
            cx, cy = np.mean(pts, axis=0)
            w, h = np.ptp(pts, axis=0)
            rings.append(
                [
                    (x - 2 * bevel * (x - cx) / w, y - 2 * bevel * (y - cy) / h, front)
                    for x, y in pts
                ]
            )
        self.shell(rings, finish)

    def box(
        self, pos: Point, size: Point, finish: int, clip: float = 0, bevel: float = 0
    ) -> None:
        x, y, d = pos
        w, h, t = size
        a, b = w / 2, h / 2
        if clip:
            s = min(clip, a * 0.85, b * 0.85)
            pts = [
                (-a + s, -b),
                (a - s, -b),
                (a, -b + s),
                (a, b - s),
                (a - s, b),
                (-a + s, b),
                (-a, b - s),
                (-a, -b + s),
            ]
        else:
            pts = [(-a, -b), (a, -b), (a, b), (-a, b)]
        self.relief(
            [(x + i, y + j) for i, j in pts],
            d - t / 2,
            d + t / 2,
            finish,
            min(bevel, 0.4 * t, 0.2 * w, 0.2 * h),
        )

    def disc(
        self,
        x: float,
        y: float,
        d: float,
        r: float,
        t: float,
        finish: int,
        n: int = 20,
        ry: float | None = None,
    ) -> None:
        k = n * 2 if HIGH and n >= 12 else n
        self.relief(
            [
                (x + r * cos(i * tau / k), y + (ry or r) * sin(i * tau / k))
                for i in range(k)
            ],
            d,
            d + t,
            finish,
            min(t * 0.32, r * 0.12),
        )

    def turn(
        self,
        x: float,
        d: float,
        profile: list[XY],
        finish: int,
        n: int = 16,
        flute: int = 0,
    ) -> None:
        sides = n * 2 if HIGH and n >= 12 else n
        rings = []
        for y, r in profile:
            row = []
            for i in range(sides):
                a = tau * i / sides
                rr = r * (1 + 0.056 * sin(a * flute)) if flute else r
                row.append((x + rr * cos(a), y, d - rr * sin(a)))
            rings.append(row)
        self.shell(rings, finish)

    def ring(
        self,
        x: float,
        y: float,
        d: float,
        r: float,
        w: float,
        t: float,
        finish: int,
        start: float = 0,
        end: float = tau,
        ry: float | None = None,
        n: int = 32,
    ) -> None:
        circ = abs(end - start - tau) < 1e-6
        k = max(3, round((end - start) / tau * n * (2 if HIGH else 1)))
        s = min(w * 0.26, t * 0.36)
        rows = []
        for i in range(k if circ else k + 1):
            a = start + (end - start) * i / k
            rows.append(
                [
                    (x + (r - u) * cos(a), y + ((ry or r) - u) * sin(a), d + v)
                    for u, v in (
                        (0, 0),
                        (0, t - s),
                        (s, t),
                        (w - s, t),
                        (w, t - s),
                        (w, 0),
                    )
                ]
            )
        self.shell(rows, finish, circ)

    def rod(
        self,
        a: Point,
        b: Point,
        r: float,
        finish: int,
        n: int = 8,
        tip: float | None = None,
    ) -> None:
        axis = (Vector(b) - Vector(a)).normalized()
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        k = n * 2 if HIGH else n
        self.shell(
            [
                [
                    tuple(
                        Vector(p) + rad * (u * cos(i * tau / k) + v * sin(i * tau / k))
                    )
                    for i in range(k)
                ]
                for p, rad in ((a, r), (b, r if tip is None else tip))
            ],
            finish,
        )

    def stroke(self, pts: list[XY], d: float, r: float, finish: int) -> None:
        for a, b in itertools.pairwise(pts):
            self.rod((*a, d), (*b, d), r, finish)

    def build(self, mat: bpy.types.Material, collection: bpy.types.Collection) -> None:
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([xyz(p) for p in self.vertices], [], self.faces)
        mesh.update()
        mesh.materials.append(mat)
        uv = mesh.uv_layers.new(name="RoadmapUV")
        for poly, coords in zip(mesh.polygons, self.uv, strict=True):
            for i, coord in zip(poly.loop_indices, coords, strict=True):
                uv.data[i].uv = coord
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        assert all(e.is_manifold for e in bm.edges), self.name
        assert min(f.calc_area() for f in bm.faces) > 1e-12, self.name
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        collection.objects.link(obj)
        obj.parent = self.parent.obj if self.parent else None
        obj.location = xyz(self.at)
        self.obj = obj
        if self.motion:
            obj["control"] = self.motion
        for name, (p, purpose) in self.sockets.items():
            socket = bpy.data.objects.new(name, None)
            collection.objects.link(socket)
            socket.parent = obj
            socket.location = xyz(p)
            socket.empty_display_size = 0.012
            socket["accepts"] = purpose


def screw(p: Part, x: float, y: float, d: float, r: float = 7) -> None:
    p.disc(x, y, d, r, r * 0.52, GOLD, 10)
    p.rod(
        (x - r * 0.55, y - r * 0.25, d + r * 0.54),
        (x + r * 0.55, y + r * 0.25, d + r * 0.54),
        r * 0.11,
        IRON,
        6,
    )


def star(
    p: Part, x: float, y: float, d: float, r: float, finish: int, n: int = 4
) -> None:
    pts = []
    for i in range(2 * n):
        a = i * pi / n
        rr = r * (0.39 if i % 2 else 1)
        pts.append((x + rr * cos(a), y + rr * sin(a)))
    p.relief(pts, d, d + max(2, r * 0.1), finish)


def cabinet(p: Part, w: float, h: float, fill: int) -> None:
    p.box((0, 0, 16), (w, h, 32), WOOD, 30, 7)
    p.box((0, 0, 33), (w - 25, h - 25, 10), GOLD, 23, 3)
    p.box((0, 0, 39), (w - 36, h - 36, 11), fill, 19, 3)
    for x in (-w / 2 + 36, w / 2 - 36):
        for y in (-h / 2 + 36, h / 2 - 36):
            p.disc(x, y, 44, 13, 3, IRON, 8)
            screw(p, x, y, 47, 8)


def inscription() -> None:
    body = Part("CancelledInscription")
    body.disc(0, 0, 0, 219, 40, WOOD, 12)
    body.disc(0, 0, 39, 210, 13, GOLD, 12)
    body.disc(0, 0, 51, 197, 10, BLUE, 12)
    body.disc(0, 0, 61, 148, 8, GLASS, 40)
    for i in range(36):
        a = tau * i / 36
        r = 185 if i % 3 == 0 else 177
        body.rod(
            (168 * cos(a), 168 * sin(a), 62),
            (r * cos(a), r * sin(a), 62),
            3 if i % 3 == 0 else 1.7,
            LEAF,
        )
    # The two engravings must be independently replaceable when the shelf index is seeded.
    reading = Part("ShelfMark", body, (0, 0, 70), "replaceable engraving")
    for x in (-39, 0, 39):
        reading.box((x, 0, 1), (12, 88, 3), LEAF, 2)
    for y in (-45, 45):
        reading.box((0, y, 1), (116, 9, 3), LEAF, 3)
    mask = Part("CrossedEngraving", body, (0, 0, 75), "fade or hide on alignment")
    for i in range(5):
        x = (i - 2) * 23
        mask.stroke([(x - 55, -64), (x + 55, 64)], 0, 4, JADE)
    mask.ring(0, 0, 0, 112, 5, 3, JADE, ry=68)
    lens = Part("PolarizerBezel", body, (0, 0, 61), "turn about Z")
    lens.ring(0, 0, 0, 162, 29, 24, GOLD, n=40)
    lens.ring(0, 0, 23, 151, 8, 3, COPPER, n=40)
    for sign in (-1, 1):
        lens.box((sign * 185, 0, 24), (76, 38, 27), GOLD, 10, 5)
        lens.box((sign * 209, 0, 33), (52, 54, 28), RED, 12, 6)
        screw(lens, sign * 209, 0, 47)
    lens.relief([(-14, 150), (14, 150), (0, 191)], 24, 30, LEAF)
    lens.socket("LensGrip", (209, 0, 48), "near-grip target")
    body.socket("ShelfFace", (0, 0, 71), "replacement shelf glyph")


def counterfeit() -> None:
    rack = Part("CounterfeitCradle")
    rack.box((0, 15, 0), (424, 30, 208), WOOD, 10, 6)
    rack.box((0, 31, 0), (411, 10, 196), GOLD, 4, 3)
    rack.box((0, 40, 0), (393, 12, 182), BLUE, 4, 3)
    for i, x in enumerate((-96, 96)):
        rack.turn(x, 0, [(45, 81), (50, 81), (53, 76)], GOLD)
        rack.turn(x, 0, [(52, 72), (55, 72)], IRON)
        rack.socket(f"TwinSeat{i + 1}", (x, 55, 0), "base of either crest weight")
        p = Part(f"CrestWeight{i + 1}", rack, (x, 55, 0), "lift to balance or chain")
        p.turn(0, 0, [(0, 64), (6, 68), (16, 68), (22, 62), (29, 62)], GOLD, 24)
        p.turn(0, 0, [(22, 59), (36, 62), (97, 52), (111, 39), (116, 30)], JADE, 32, 8)
        p.turn(
            0,
            0,
            [(104, 46), (112, 46), (118, 34), (128, 30), (134, 32), (139, 28)],
            GOLD,
        )
        p.ring(0, 161, -9, 37, 12, 18, GOLD, n=20)
        p.disc(0, 66, 48, 38, 17, GOLD, 12)
        p.disc(0, 66, 64, 31, 4, BLUE, 12)
        star(p, 0, 66, 68, 27, LEAF, 6)
        p.disc(0, 66, 70, 9, 5, RED, 8)
        for j in range(12):
            a = tau * j / 12
            p.turn(67 * cos(a), 67 * sin(a), [(8, 2.7), (15, 2.7)], IRON, 6)
        p.socket(f"TwinEye{i + 1}", (0, 181, 0), "hook contact")


def ratchets() -> None:
    body = Part("RatchetHandoff")
    cabinet(body, 610, 400, JADE)
    rack = Part("ClimbingRack", body, (0, 0, 49), "advance +Y in 36 mm steps")
    rack.box((0, 0, 17), (51, 464, 33), IRON, 6, 3)
    rack.box((0, 0, 36), (19, 452, 7), GOLD, 4, 2)
    for y in range(-216, 217, 36):
        rack.box((0, y, 17), (82, 16, 26), STEEL, 5, 2)
        rack.disc(0, y, 39, 5, 3, IRON, 8)
    rack.socket("RackCatch", (0, 232, 17), "grille linkage")
    for s, label, finish in ((-1, "Left", RED), (1, "Right", BLUE)):
        x = s * 132
        body.disc(x, 0, 44, 103, 6, IRON, 32)
        body.disc(x, 0, 50, 22, 53, COPPER)
        wheel = Part(
            label + "Ratchet", body, (x, 0, 54), "rotate Z one tooth per stroke"
        )
        outline = []
        for i in range(16):
            for f, r in ((0.00, 84), (0.12, 99), (0.46, 99), (0.52, 84)):
                a = s * (i + f + 0.20) * tau / 16
                outline.append((r * cos(a), r * sin(a)))
        wheel.relief(outline, 0, 23, GOLD)
        wheel.disc(0, 0, 22, 74, 5, IRON, 32)
        wheel.ring(0, 0, 27, 70, 7, 5, COPPER, n=24)
        for i in range(6):
            a = i * tau / 6
            wheel.rod(
                (17 * cos(a), 17 * sin(a), 29), (65 * cos(a), 65 * sin(a), 29), 6, GOLD
            )
        wheel.disc(0, 0, 26, 26, 16, GOLD, 12)
        lever = Part(label + "Stroke", body, (x, 0, 97), "rock Z about spindle")
        lever.rod((0, 0, 0), (s * 101, -94, 0), 14, GOLD, 10, 10)
        lever.disc(0, 0, -8, 22, 24, IRON, 12)
        screw(lever, 0, 0, 16, 12)
        lever.disc(s * 101, -94, -12, 24, 58, finish)
        lever.disc(s * 101, -94, 45, 20, 7, LEAF, 12)
        lever.socket(label + "Grip", (s * 101, -94, 42), "stroke target")
        pin = s * 220
        body.disc(pin, 122, 44, 19, 48, IRON, 12)
        pawl = Part(label + "Pawl", body, (pin, 122, 53), "rock Z off the ratchet")
        pawl.relief(
            [
                (s * u, v)
                for u, v in [
                    (9, 12),
                    (-16, 15),
                    (-70, -20),
                    (-70, -40),
                    (-49, -29),
                    (10, -10),
                ]
            ],
            0,
            28,
            COPPER,
            3,
        )
        pawl.disc(0, 0, 27, 16, 8, GOLD, 12)
        screw(pawl, 0, 0, 35)
        body.rod((pin, 145, 60), (pin, 122, 60), 5, STEEL)
        for y in (-157, 157):
            body.box((s * 54, y, 70), (24, 42, 52), IRON, 6, 3)
            screw(body, s * 54, y, 96)


def signature(p: Part, mirror: bool, horizontal: bool) -> None:
    for path in [
        [(-52, -28), (-52, 28), (-9, 28)],
        [(-52, 2), (-19, 2)],
        [(8, 28), (53, 28), (20, -28)],
    ]:
        for start, end in itertools.pairwise(path):

            def point(q: XY) -> Point:
                x, y = q
                return (x, 3, -y) if horizontal else ((-x if mirror else x), y, 14)

            p.rod(
                point(start),
                point(end),
                2.8 if horizontal else 4.5,
                IRON if horizontal else LEAF,
                8,
            )


def press() -> None:
    body = Part("MirrorTypePress")
    body.box((0, 18, 0), (446, 36, 271), WOOD, 12, 8)
    body.box((0, 39, 0), (419, 15, 254), GOLD, 6, 4)
    body.box((0, 53, 0), (291, 16, 196), IRON, 5, 3)
    for x in (-174, 174):
        body.turn(
            x,
            0,
            [
                (44, 31),
                (53, 33),
                (61, 33),
                (71, 23),
                (75, 23),
                (87, 17),
                (370, 17),
                (376, 28),
                (405, 28),
            ],
            GOLD,
        )
        body.turn(
            x,
            0,
            [
                (90, 18),
                (96, 21),
                (102, 21),
                (108, 18),
                (346, 18),
                (354, 22),
                (361, 22),
                (366, 19),
            ],
            JADE,
        )
        body.turn(x, 0, [(413, 17), (446, 17), (455, 10)], COPPER)
    body.box((0, 393, 0), (420, 55, 75), IRON, 16, 6)
    body.box((0, 393, 38), (296, 30, 9), GOLD, 7, 2)
    for x in (-173, 173):
        screw(body, x, 393, 38, 13)
    body.turn(0, 0, [(359, 39), (371, 44), (412, 44), (425, 38), (442, 35)], COPPER, 16)
    ram = Part("PressRam", body, (0, 207, 0), "lower Y by 126 mm after flipping")
    crank = Part("PressWindlass", ram, (0, 382, 0), "turn Y")
    crank.turn(0, 0, [(-10, 26), (10, 26), (19, 18)], GOLD)
    crank.rod((-114, 0, 0), (114, 0, 0), 9, GOLD)
    for x in (-118, 118):
        crank.turn(x, 0, [(-16, 8), (-10, 16), (10, 16), (16, 8)], RED)
    ram.turn(
        0, 0, [(75, 26), (89, 26), (94, 15), (357, 15), (366, 21), (378, 21)], STEEL
    )
    for y in range(98, 356, 14):
        ram.turn(0, 0, [(y, 15), (y + 4, 19), (y + 7, 15)], IRON, 12)
    for s in (-1, 1):
        body.box((84 * s, 393, 44), (72, 8, 5), COPPER, 3, 1)
        star(body, 121 * s, 393, 43, 12, BLUE)
    ram.box((0, 77, 0), (282, 22, 65), GOLD, 6, 3)
    for s in (-1, 1):
        ram.box((130 * s, 36, 0), (22, 97, 43), GOLD, 6, 3)
        ram.disc(s * 130, 0, 19, 11, 9, IRON, 10)
        ram.rod((s * 100, 0, 0), (s * 151, 0, 0), 10, COPPER)
    typeplate = Part("MirrorType", ram, ORIGIN, "turn X +90 degrees to face the paper")
    typeplate.box((0, 0, 0), (216, 111, 20), COPPER, 9, 3)
    typeplate.box((0, 0, 10), (196, 95, 6), BLUE, 6, 2)
    signature(typeplate, True, False)
    typeplate.socket("ReverseTypeFace", (0, 0, 14), "seeded reversed word")
    sheet = Part(
        "PressSheet",
        body,
        (0, 62, 0),
        "rotate Y 180 degrees for stamping, return to read",
    )
    sheet.box((0, 0, 0), (235, 2, 174), PAPER)
    sheet.socket("PrintFace", (0, 1, 0), "seeded readable word")
    ink = Part("Impression", sheet, ORIGIN, "show only after stamping")
    signature(ink, False, True)


def grille() -> None:
    body = Part("MagneticGrille")
    cabinet(body, 540, 408, BLUE)
    for x, y, h in [(-81, 48, 206), (71, -48, 206)]:
        body.box((x, y, 59), (24, h, 32), STEEL, 4, 3)
        for z in (y - h / 2 + 18, y + h / 2 - 18):
            screw(body, x, z, 75)
    for side in (-1, 1):
        body.box((side * 213, 0, 69), (25, 338, 49), COPPER, 7, 4)
    for i in range(-4, 5):
        y = i * 36
        end = 124 if i in (-2, -3) else 216
        body.rod((-217, y, 86), (end, y, 86), 5, STEEL)
        body.rod((-217, y, 86), (-192, y, 86), 9, GOLD)
        body.rod((end - 23, y, 86), (end, y, 86), 9, GOLD)
    body.rod((119, -144, 86), (119, -36, 86), 6, GOLD)
    body.box((163, -90, 47), (72, 96, 5), IRON, 11, 2)
    body.ring(163, -90, 49, 35, 5, 4, LEAF, ry=47, n=20)
    body.socket("RetrievalSlot", (163, -86, 61), "key root at extraction")
    for sign in (-1, 1):
        body.box((sign * 69, sign * 165, 47), (133, 4, 4), GOLD)
        star(body, 0, sign * 165, 45, 11, LEAF)
    key = Part("LooseKey", body, (-150, 74, 61), "slide in X and Y under the bars")
    key.ring(0, 12, -6, 19, 7, 12, LEAF, n=16)
    key.box((0, -19, 0), (9, 41, 11), LEAF, 2, 2)
    for y in (-24, -36):
        key.box((8, y, 0), (17, 6, 10), GOLD, 1)
    key.socket("KeyBow", (0, 12, 0), "magnetic follower")
    magnet = Part(
        "Horseshoe", body, (-147, -70, 97), "slide in X and Y outside the bars"
    )
    magnet.ring(0, 0, 0, 38, 17, 23, RED, 0, pi, n=24)
    for x in (-29.5, 29.5):
        magnet.box((x, -17, 11.5), (17, 35, 23), RED, 0, 2)
        magnet.box((x, -42, 11.5), (19, 16, 25), LEAF, 2, 2)
    magnet.socket("MagnetFollow", (0, 0, -36), "bow alignment at pickup")
    magnet.socket("MagnetGrip", (0, 28, 23), "external magnetic handle")


def owl(p: Part, d: float, ink: int) -> None:
    p.ring(0, 0, d, 108, 4, 2, ink, n=36)
    for s in (-1, 1):
        p.ring(s * 29, 26, d, 29, 6, 3, ink, n=20)
        p.disc(s * 29, 26, d, 10, 3, ink, 10)
        p.stroke([(0, 38), (s * 55, 64), (s * 71, 68), (s * 61, 33)], d + 2, 3, ink)
        p.stroke(
            [(s * 57, 10), (s * 78, -19), (s * 45, -56), (s * 14, -69), (0, -88)],
            d + 2,
            3,
            ink,
        )
        for j in range(3):
            p.stroke(
                [
                    (s * (49 - j * 14), -8),
                    (s * (60 - j * 16), -22),
                    (s * (32 - j * 12), -48),
                ],
                d + 2,
                2.8,
                ink,
            )
    p.relief([(-12, 10), (12, 10), (0, -12)], d, d + 4, ink)
    star(p, 0, 76, d, 13, ink)


def rubbing() -> None:
    wall = Part("WaxRubbing")
    cabinet(wall, 396, 413, IRON)
    wall.box((0, 0, 47), (281, 320, 13), COPPER, 17, 3)
    owl(wall, 53, GOLD)
    wall.socket("RubbingBed", (0, 0, 61), "paper back")
    sheet = Part("LaidSheet", wall, (0, 0, 61), "place or lift paper")
    sheet.box((0, 0, 1), (270, 301, 2), PAPER, 6)
    sheet.rod((-138, 143, 10), (138, 143, 10), 11, PAPER, 12)
    sheet.rod((-138, -142, 9), (138, -142, 9), 10, PAPER, 12)
    crest = Part("WaxTransfer", sheet, (0, 0, 2), "reveal with rub progress")
    owl(crest, 0, IRON)
    sheet.socket("RubbingFace", (0, 0, 7), "progress mask")
    for x in (-90, 90):
        wall.box((x, 157, 66), (37, 38, 52), GOLD, 8, 4)
        wall.box((x, 143, 85), (28, 36, 14), GOLD, 5, 3)
        screw(wall, x, 159, 92, 8)
    wax = Part("WaxStick", wall, (149, -24, 72), "drag tip over paper")
    wax.turn(0, 0, [(-63, 4), (-52, 13), (63, 13), (66, 11)], RED, 12)
    wax.turn(0, 0, [(-24, 14), (-19, 16), (23, 16), (28, 14)], GOLD, 12)
    wax.turn(0, 0, [(-14, 16.5), (17, 16.5)], BLUE, 12)
    for y in (-42, 44):
        wall.box((149, y - 24, 60), (28, 13, 37), COPPER, 4, 2)
    wax.socket("WaxTip", (0, -63, 0), "rub contact")


def spire() -> None:
    model = Part("ModelAndBuilding")
    model.turn(0, 0, [(0, 254), (12, 260), (24, 260), (32, 251), (42, 251)], WOOD, 24)
    model.turn(0, 0, [(34, 253), (41, 257), (52, 257), (56, 249)], GOLD, 24)
    model.turn(0, 0, [(56, 246), (64, 246)], JADE, 24)
    for i in range(24):
        a = i * tau / 24
        model.turn(225 * cos(a), 225 * sin(a), [(64, 5), (68, 5), (71, 3)], LEAF, 8)
    for x, d, h, r in [(0, -56, 340, 113), (-140, 49, 193, 53), (140, 49, 193, 53)]:
        model.turn(x, d, [(64, r + 6), (76, r + 6), (84, r), (h, r)], STEEL, 12)
        for top in (h - 80, h) if h > 200 else (h,):
            model.turn(
                x,
                d,
                [(top - 12, r), (top - 1, r + 8), (top + 9, r + 8), (top + 12, r + 2)],
                GOLD,
                12,
            )
            for j in range(12):
                a = (j + 0.5) * tau / 12
                u, v = x + 0.972 * r * cos(a), d + 0.972 * r * sin(a)
                model.turn(
                    u,
                    v,
                    [
                        (max(89, top - 61), 6),
                        (max(94, top - 32), 6),
                        (max(98, top - 26), 2),
                    ],
                    BLUE,
                    6,
                )
        model.turn(
            x,
            d,
            [(h + 11, r + 4), (h + 26, r + 11), (h + 40, r - 2), (h + 1.64 * r, 8)],
            BLUE,
            12,
        )
        for j in range(6):
            a = j * tau / 6
            model.rod(
                (x + (r + 9) * cos(a), h + 26, d + (r + 9) * sin(a)),
                (x, h + 1.64 * r, d),
                3,
                GOLD,
            )
        model.turn(
            x,
            d,
            [(h + 1.64 * r - 5, 11), (h + 1.64 * r + 12, 11), (h + 1.64 * r + 42, 2)],
            LEAF,
            8,
        )
    for s in (-1, 1):
        model.box((s * 75, 128, 111), (34, 129, 76), COPPER, 5, 3)
        model.box((s * 75, 185, 111), (44, 21, 82), GOLD, 4, 2)
    # The portcullis passes between two arch castings, including its front pull ring.
    model.ring(0, 177, 75, 92, 35, 10, COPPER, 0, pi, n=24)
    model.ring(0, 177, 123, 92, 35, 23, COPPER, 0, pi, n=24)
    model.box((0, 285, 108), (126, 14, 80), GOLD, 5, 2)
    model.box((0, 268, 79), (120, 31, 14), COPPER, 4, 2)
    model.box((0, 268, 132), (120, 31, 14), COPPER, 4, 2)
    model.ring(0, 177, 146, 88, 8, 5, LEAF, 0, pi, n=24)
    model.relief([(-9, 226), (9, 226), (17, 271), (-17, 271)], 147, 157, GOLD, 2)
    star(model, 0, 251, 157, 12, BLUE)
    model.box((0, 124, 62), (116, 120, 15), IRON, 3, 2)
    model.disc(0, 178, 55, 57, 14, IRON, 24)
    for i in range(4):
        model.box((0, 79 - i * 4, 153 + i * 18), (119, 8, 21), STEEL, 2, 2)
        model.box((0, 81 - i * 4, 163 + i * 18), (115, 3, 3), GOLD)
    for s in (-1, 1):
        model.box((s * 75, 127, 151), (12, 85, 6), GOLD, 4, 2)
        star(model, s * 75, 128, 154, 12, BLUE)
    gate = Part("MiniPortcullis", model, (0, 66, 96), "raise +Y 100 mm")
    for x in range(-42, 43, 21):
        gate.box((x, 58, 0), (8, 105, 10), IRON, 2, 1)
        gate.relief([(x - 7, 12), (x, 0), (x + 7, 12)], -6, 6, LEAF)
    for y in (30, 101):
        gate.box((0, y, 6), (100, 10, 8), GOLD, 2, 1)
    gate.disc(0, 63, 5, 22, 10, RED, 12)
    gate.ring(0, 58, 15, 18, 5, 7, GOLD, n=16)
    gate.socket("GatePull", (0, 58, 22), "model latch")
    model.socket("ModelThreshold", (0, 65, 96), "remote gate alignment reference")


def delivery() -> None:
    shaft = Part("WrongFloorDelivery")
    cabinet(shaft, 521, 590, IRON)
    for x in (-194, 93):
        shaft.box((x, 0, 71), (29, 491, 54), COPPER, 6, 3)
        shaft.box((x, 0, 99), (10, 482, 6), GOLD)
    shaft.box((172, 0, 46), (94, 314, 10), WOOD, 17, 3)
    shaft.box((172, 0, 52), (87, 306, 6), GOLD, 14, 2)
    shaft.box((172, 0, 55), (81, 300, 5), JADE, 13, 1)
    shaft.disc(-50, 203, 44, 49, 16, GOLD, 24)
    shaft.disc(-50, 203, 60, 38, 6, IRON)
    screw(shaft, -50, 203, 66, 15)
    for x in (-92, -8):
        shaft.rod((x, -230, 54), (x, 204, 54), 4, GOLD)
    for i, y in enumerate((-98, 0, 98)):
        shaft.disc(172, y, 44, 40, 25, GOLD)
        button = Part(f"Landing{i + 1}", shaft, (172, y, 58), "press -Z 10 mm")
        button.disc(0, 0, 0, 33, 28, BLUE)
        for k in range(i + 1):
            button.box(((k - i / 2) * 13, 0, 29), (6, 31, 4), LEAF, 2)
        button.socket(f"LandingTouch{i + 1}", (0, 0, 32), "landing call")
    basket = Part("DeliveryBasket", shaft, (-50, -167, 175), "move +Y in 120 mm steps")
    basket.box((0, 13, 0), (270, 26, 210), WOOD, 6, 4)
    basket.box((0, 24, 0), (272, 8, 210), GOLD, 2)
    for x in (-121, 121):
        for d in (-92, 92):
            basket.turn(
                x,
                d,
                [(26, 11), (39, 11), (44, 7), (166, 7), (170, 11), (186, 11)],
                GOLD,
                10,
            )
        for s in (-1, 1):
            basket.rod((x, 33, s * 92), (x, 164, -s * 92), 5, JADE)
        basket.rod((x, 174, -95), (x, 174, 95), 8, GOLD)
        basket.box((x, 88, -109), (25, 115, 26), STEEL, 6, 3)
    for y, d in [(50, 91), (50, -91), (178, -91)]:
        basket.rod((-122, y, d), (122, y, d), 7, GOLD)
    basket.socket("CargoRest", (0, 28, 0), "sealed parcel base")
    parcel = Part("SealedParcel", basket, (0, 28, 0), "remove at destination")
    parcel.box((0, 57, 0), (211, 114, 147), WOOD, 9, 5)
    parcel.box((0, 113, 0), (216, 16, 149), COPPER, 3, 2)
    for x in (-64, 64):
        parcel.box((x, 62, 0), (16, 123, 156), GOLD, 3, 2)
    parcel.box((0, 68, 76), (105, 53, 7), PAPER, 4, 1)
    parcel.disc(0, 68, 80, 32, 7, RED, 12)
    star(parcel, 0, 68, 87, 24, LEAF, 5)
    parcel.socket("CargoSeal", (0, 68, 91), "matching dispatch badge")


def condensation() -> None:
    mirror = Part("BreathOnGlass")
    mirror.disc(0, 57, 0, 208, 35, WOOD, 40, 250)
    mirror.ring(0, 57, 34, 204, 32, 20, GOLD, ry=245, n=40)
    mirror.ring(0, 57, 53, 193, 10, 6, JADE, ry=234, n=40)
    mirror.disc(0, 57, 34, 175, 13, GLASS, 40, 216)
    for s in (-1, 1):
        mirror.rod((s * 182, -35, 47), (s * 182, -191, 47), 11, COPPER)
        mirror.rod((s * 182, -191, 47), (0, -191, 47), 12, COPPER)
        for y in (-191, -154, -78):
            mirror.disc(s * 182, y, 29, 17, 36, GOLD, 12)
        mirror.disc(s * 182, 60, 56, 20, 9, BLUE, 12)
        star(mirror, s * 182, 60, 65, 17, LEAF)
    mirror.relief(
        [(-53, 272), (-37, 312), (0, 344), (37, 312), (53, 272)], 18, 54, GOLD, 4
    )
    mirror.disc(0, 303, 54, 22, 7, BLUE, 16)
    star(mirror, 0, 303, 61, 18, LEAF)
    for side in (-1, 1):
        mirror.ring(side * 130, -133, 54, 29, 6, 7, GOLD, n=20)
        mirror.disc(side * 130, -133, 54, 18, 7, JADE, 12)
        star(mirror, side * 130, -133, 61, 12, LEAF)
        mirror.rod((side * 130, -160, 57), (side * 130, -191, 57), 5, GOLD)
        mirror.rod((side * 157, -133, 57), (side * 182, -133, 57), 5, GOLD)
    mirror.box((0, -190, 52), (156, 44, 51), IRON, 8, 5)
    for i in (-1, 0, 1):
        mirror.turn(
            46 * i, 65, [(-174, 12), (-155, 12), (-144, 20), (-137, 20)], GOLD, 12
        )
        mirror.turn(46 * i, 65, [(-138, 15), (-136, 15)], IRON, 12)
        mirror.socket(f"SteamJet{i + 2}", (46 * i, -135, 65), "steam origin")
    mirror.disc(0, -191, 74, 17, 43, GOLD)
    hand = Part("SteamValve", mirror, (0, -191, 110), "turn Z to admit steam")
    hand.ring(0, 0, 0, 50, 12, 14, RED, n=24)
    for i in range(3):
        hand.rod((0, 0, 6), (44 * cos(i * tau / 3), 44 * sin(i * tau / 3), 6), 6, GOLD)
    hand.disc(0, 0, 1, 15, 19, GOLD, 8)
    screw(hand, 0, 0, 20)
    mist = Part(
        "Condensation", mirror, (0, 57, 47), "fade the frosted layer and trace together"
    )
    mist.disc(0, 0, 0, 171, 2, FROST, 40, 211)
    arrow = Part("TracedDirection", mist, (0, 0, 3), "orient around Z before reveal")
    arrow.relief(
        [
            (-101, -43),
            (-52, 5),
            (-16, -9),
            (51, 58),
            (7, 55),
            (7, 70),
            (78, 76),
            (73, 7),
            (58, 8),
            (61, 49),
            (-12, -26),
            (-50, -13),
            (-90, -54),
        ],
        0,
        3,
        BLUE,
    )
    for x, y, r in [
        (-70, 42, 5),
        (-98, 16, 8),
        (57, -57, 7),
        (89, -30, 4),
        (4, -91, 4),
        (-17, 93, 6),
    ]:
        arrow.disc(x, y, 0, r, 3, GLASS, 10, r * 1.5)
    mist.socket("DirectionFace", (0, 0, 3), "seeded traced direction")


RECIPES = {
    3: inscription,
    9: counterfeit,
    12: ratchets,
    13: press,
    15: grille,
    17: rubbing,
    18: spire,
    19: delivery,
    20: condensation,
}


def assemble(high: bool) -> dict[int, str]:
    global HIGH
    HIGH = high
    PARTS.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "RoadmapKit"
    scene.unit_settings.system = "METRIC"
    collection = bpy.data.collections.new("RoadmapKit")
    scene.collection.children.link(collection)
    mat = material(OUT)
    roots = {}
    for recipe, make in RECIPES.items():
        index = len(PARTS)
        make()
        for part in PARTS[index:]:
            part.build(mat, collection)
        roots[recipe] = PARTS[index].name
        print(
            recipe,
            roots[recipe],
            sum(len(p.obj.data.polygons) for p in PARTS[index:]),
            flush=True,
        )
    bpy.context.view_layer.update()
    return roots


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def frame(roots: dict[int, str], angle: float = 0) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 12
    scene.render.resolution_x = scene.render.resolution_y = 1728
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.use_stamp = False
    world = bpy.data.worlds.new("RoadmapStudio")
    scene.world = world
    world.color = (0.063, 0.076, 0.092)
    world.use_nodes = True
    world.node_tree.nodes.get("Background").inputs["Color"].default_value = (
        0.060,
        0.079,
        0.108,
        1,
    )
    for name, pos, power, size, color in [
        ("Key", (-2.5, -3.5, 3.1), 420, 3.0, (1, 0.82, 0.62)),
        ("Fill", (3.1, -2.2, 1.2), 232, 2.5, (0.65, 0.83, 1)),
        ("Rim", (1, 1.4, 2.4), 475, 2.3, (1, 0.83, 0.64)),
    ]:
        data = bpy.data.lights.new("Roadmap" + name, "AREA")
        data.energy, data.shape, data.size, data.color = power, "DISK", size, color
        light = bpy.data.objects.new(data.name, data)
        scene.collection.objects.link(light)
        light.location = pos
        light.rotation_euler = (-Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.cameras.new("RoadmapCamera")
    cam.type = "ORTHO"
    cam.ortho_scale = 2.22
    camera = bpy.data.objects.new(cam.name, cam)
    scene.collection.objects.link(camera)
    camera.location = (0, -4, 0)
    camera.rotation_euler = (pi / 2, 0, 0)
    scene.camera = camera
    for i, (recipe, name) in enumerate(roots.items()):
        obj = bpy.data.objects[name]
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = (0.33 if recipe in (9, 13, 18, 19) else 0.08, 0, angle)
        bpy.context.view_layer.update()
        bounds = np.array(
            [
                tuple(o.matrix_world @ Vector(pt))
                for o in [obj, *obj.children_recursive]
                if o.type == "MESH"
                for pt in o.bound_box
            ]
        )
        center = (bounds.max(axis=0) + bounds.min(axis=0)) / 2
        obj.location = Vector(((i % 3 - 1) * 0.74, 0, (1 - i // 3) * 0.74)) - Vector(
            center
        )
    bpy.context.view_layer.update()


def render(name: str) -> None:
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "JPEG" if name.endswith(".jpg") else "PNG"
    scene.render.image_settings.quality = 96
    scene.render.filepath = str(OUT / name)
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(OUT / name))
    assert image.size[0] == 1728
    pixels = np.empty(1728 * 1728 * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    blocks = pixels.reshape(3, 576, 3, 576, 4)[:, :, :, :, :3]
    assert np.min(blocks.std(axis=(1, 3, 4))) > 0.034, name
    bpy.data.images.remove(image)


def parse_export(roots: dict[int, str]) -> dict:
    raw = GLB.read_bytes()
    n = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + n])
    nodes = {o["name"]: o for o in doc["nodes"]}
    expected = {p.name for p in PARTS} | {s for p in PARTS for s in p.sockets}
    assert set(nodes) == expected and len(nodes) == len(doc["nodes"])
    assert len(doc["materials"]) == 1 and len(doc["images"]) == 3
    mat = doc["materials"][0]
    pbr = mat["pbrMetallicRoughness"]
    maps = {}
    for role, index in [
        ("albedo", pbr["baseColorTexture"]),
        ("orm", pbr["metallicRoughnessTexture"]),
        ("normal", mat["normalTexture"]),
    ]:
        image = doc["images"][doc["textures"][index["index"]]["source"]]
        assert image["mimeType"] == "image/png" and "uri" not in image
        v = doc["bufferViews"][image["bufferView"]]
        start = 28 + n + v.get("byteOffset", 0)
        data = raw[start : start + v["byteLength"]]
        assert data == (OUT / f"roadmap.{role}.png").read_bytes(), role
        maps[role] = hashlib.sha256(data).hexdigest()
    assert mat["occlusionTexture"]["index"] == pbr["metallicRoughnessTexture"]["index"]
    entries = {}
    for recipe, root in roots.items():
        members = []
        todo = [nodes[root]]
        while todo:
            node = todo.pop()
            members.append(node)
            todo.extend(doc["nodes"][j] for j in node.get("children", []))
        verts = tris = draws = 0
        for node in members:
            if "mesh" not in node:
                continue
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                attrs = prim["attributes"]
                assert {"POSITION", "NORMAL", "TEXCOORD_0", "TANGENT"} <= set(attrs)
                verts += doc["accessors"][attrs["POSITION"]]["count"]
                tris += doc["accessors"][prim["indices"]]["count"] // 3
                draws += 1
        entries[recipe] = {
            "root": root,
            "vertices": verts,
            "triangles": tris,
            "primitives": draws,
        }
        assert tris < 10000 and draws <= 10
    assert len(raw) < 8 * 1024 * 1024
    return {
        "recipes": entries,
        "atlasSha256": maps,
        "bytes": len(raw),
        "triangles": sum(e["triangles"] for e in entries.values()),
        "vertices": sum(e["vertices"] for e in entries.values()),
        "materials": 1,
        "atlasPixels": [4 * TILE, 3 * TILE],
        "rgba8TextureBytesWithMips": 3
        * 4
        * sum(max(1, (4 * TILE) >> i) * max(1, (3 * TILE) >> i) for i in range(10)),
    }


def reimport(report: dict) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(GLB))
    bpy.context.view_layer.update()
    objects = bpy.data.objects
    controls = {}
    sockets = {}
    for p in PARTS:
        o = objects[p.name]
        assert o.type == "MESH" and o.data.uv_layers.active
        assert o.parent == (objects[p.parent.name] if p.parent else None)
        assert (o.location - xyz(p.at)).length < 1e-6
        assert all(math.isfinite(n) for v in o.data.vertices for n in v.co)
        if p.motion:
            assert o.get("control") == p.motion
            controls[o.name] = {
                "parent": o.parent.name,
                "motion": p.motion,
                "offsetMm": p.at,
            }
        for name, (pt, accepts) in p.sockets.items():
            socket = objects[name]
            assert socket.parent == o and (socket.location - xyz(pt)).length < 1e-6
            assert socket.get("accepts") == accepts
            sockets[name] = {"parent": o.name, "offsetMm": pt, "accepts": accepts}
        if not p.parent:
            bounds = np.array(
                [
                    tuple(o.matrix_world @ v.co)
                    for o in [o, *o.children_recursive]
                    if o.type == "MESH"
                    for v in o.data.vertices
                ]
            )
            bounds = bounds[:, [0, 2, 1]] * [1, 1, -1]
            entry = next(e for e in report["recipes"].values() if e["root"] == p.name)
            entry["boundsMetres"] = [
                np.round(fn(bounds, axis=0), 6).tolist() for fn in (np.min, np.max)
            ]
    report.update({"sockets": sockets, "controls": controls})
    assert len([o for o in objects if o.type == "MESH"]) == len(PARTS)
    assert len(objects) == len(PARTS) + len(sockets)
    for name, degrees in (
        ("PolarizerBezel", 55),
        ("LeftStroke", 20),
        ("RightStroke", -20),
        ("SteamValve", 50),
    ):
        o = objects[name]
        o.rotation_mode = "XYZ"
        before = o.matrix_world.copy()
        o.rotation_euler.y = -math.radians(degrees)
        bpy.context.view_layer.update()
        assert (o.matrix_world.translation - before.translation).length < 1e-6
        assert (
            abs(
                (o.matrix_world.to_3x3() @ Vector((1, 0, 0))).z
                - sin(math.radians(degrees))
            )
            < 1e-5
        )
        o.rotation_euler.y = 0
    for name, child, lift in (
        ("ClimbingRack", "RackCatch", 0.036),
        ("DeliveryBasket", "CargoRest", 0.12),
        ("MiniPortcullis", "GatePull", 0.10),
        ("CrestWeight1", "TwinEye1", 0.04),
    ):
        o = objects[name]
        before = objects[child].matrix_world.translation.copy()
        o.location.z += lift
        bpy.context.view_layer.update()
        assert (
            objects[child].matrix_world.translation - before - Vector((0, 0, lift))
        ).length < 1e-6
        o.location.z -= lift
    bpy.context.view_layer.update()
    report["sampledMotion"] = [
        "PolarizerBezel",
        "LeftStroke",
        "RightStroke",
        "SteamValve",
        "ClimbingRack",
        "DeliveryBasket",
        "MiniPortcullis",
        "CrestWeight1",
    ]


def clearance() -> dict[str, int]:
    objects = bpy.data.objects

    def tree(o: bpy.types.Object) -> BVHTree:
        return BVHTree.FromPolygons(
            [o.matrix_world @ v.co for v in o.data.vertices],
            [tuple(f.vertices) for f in o.data.polygons],
            all_triangles=True,
        )

    gate = objects["MiniPortcullis"]
    arch = tree(objects["ModelAndBuilding"])
    key = objects["LooseKey"]
    grille = tree(objects["MagneticGrille"])
    rack = objects["ClimbingRack"]
    wheels = (objects["LeftRatchet"], objects["RightRatchet"])
    for wheel in wheels:
        wheel.rotation_mode = "XYZ"
    steps = 20
    for i in range(steps + 1):
        f = i / steps
        gate.location.z = 0.066 + 0.10 * f
        rack.location.z = 0.036 * f
        for wheel, sign in zip(wheels, (-1, 1), strict=True):
            wheel.rotation_euler.y = sign * f * pi / 8
        bpy.context.view_layer.update()
        assert not tree(gate).overlap(arch), ("gate track", i)
        swept = tree(rack)
        for wheel in wheels:
            assert not swept.overlap(tree(wheel)), (wheel.name, i)
    gate.location.z = 0.066
    rack.location.z = 0
    for wheel in wheels:
        wheel.rotation_euler.y = 0
    route = [
        key.location.copy(),
        xyz((-150, -104, 61)),
        xyz((0, -104, 61)),
        xyz((0, 108, 61)),
        xyz((163, 108, 61)),
        objects["RetrievalSlot"].location.copy(),
        xyz((163, -86, 125)),
    ]
    for a, b in itertools.pairwise(route):
        for i in range(steps + 1):
            key.location = a.lerp(b, i / steps)
            bpy.context.view_layer.update()
            assert not tree(key).overlap(grille), ("key route", tuple(key.location))
    key.location = route[0]
    bpy.context.view_layer.update()
    return {
        "gateInsideArch": steps + 1,
        "rackAgainstEachRatchet": steps + 1,
        "keyPathAndExtraction": (steps + 1) * (len(route) - 1),
    }


def alternate_pose(roots: dict[int, str]) -> None:
    objects = bpy.data.objects
    for name in (
        "LaidSheet",
        "WaxTransfer",
        "Impression",
        "CrossedEngraving",
        "Condensation",
        "TracedDirection",
    ):
        objects[name].hide_render = True
    for name, angle in (
        ("PolarizerBezel", 42),
        ("LeftStroke", 27),
        ("LeftRatchet", 22.5),
        ("RightRatchet", -22.5),
        ("LeftPawl", -14),
        ("SteamValve", 50),
    ):
        o = objects[name]
        o.rotation_mode = "XYZ"
        o.rotation_euler.y = -math.radians(angle)
    objects["ClimbingRack"].location.z += 0.036
    objects["CrestWeight2"].location.z += 0.082
    objects["DeliveryBasket"].location.z += 0.24
    objects["MiniPortcullis"].location.z += 0.10
    objects["LooseKey"].location = objects["RetrievalSlot"].location
    objects["Horseshoe"].location = xyz((57, 93, 97))
    objects["MirrorType"].rotation_mode = "XYZ"
    objects["MirrorType"].rotation_euler.x = pi / 2
    objects["PressRam"].location.z -= 0.126
    bpy.context.view_layer.update()
    stamp = objects["ReverseTypeFace"]
    paper = objects["PrintFace"]
    assert (
        abs(
            (stamp.matrix_world.translation - paper.matrix_world.translation).length
            - 0.004
        )
        < 1e-6
    )
    for name in roots.values():
        objects[name].rotation_euler.z = 0.42
    bpy.context.view_layer.update()
    render("review-motion.jpg")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    high = assemble(True)
    frame(high, -0.18)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(
        filepath=str(OUT / "roadmap-kit.high.blend"), compress=True
    )
    render("review-high.jpg")
    roots = assemble(False)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(GLB),
        export_format="GLB",
        export_yup=True,
        use_selection=True,
        use_active_scene=True,
        export_extras=True,
        export_animations=False,
        export_tangents=True,
        export_vertex_color="NONE",
        export_cameras=False,
        export_lights=False,
    )
    report = parse_export(roots)
    frame(roots, -0.18)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(
        filepath=str(OUT / "roadmap-kit.low.blend"), compress=True
    )
    reimport(report)
    report["clearanceSamples"] = clearance()
    frame(roots, -0.18)
    render("review-reimport.png")
    alternate_pose(roots)
    files = [
        Path(__file__).resolve(),
        Path(__file__).with_name("roadmap_finish.py"),
        Path(__file__).with_name("finish_surfaces.py"),
        GLB,
        OUT / "roadmap-kit.high.blend",
        OUT / "roadmap-kit.low.blend",
        OUT / "review-high.jpg",
        OUT / "review-reimport.png",
        OUT / "review-motion.jpg",
    ]
    report.update(
        blender=bpy.app.version_string,
        authoringAgent="roadmap",
        source="Original scripted geometry and procedural surface atlas",
        recipesSource="docs/puzzle-recipe-book.md",
        front="glTF +Z",
        up="glTF +Y",
        swatches=[e[0] for e in FINISHES],
        ownerApproval="pending",
        runtimePromotion="pending",
        sha256={str(p.relative_to(ROOT)): sha(p) for p in files},
    )
    (OUT / "report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )
    print("ROADMAP_OK", report["triangles"], report["bytes"], flush=True)


if __name__ == "__main__":
    main()
