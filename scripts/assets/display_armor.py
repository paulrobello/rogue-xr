"""The Clockwork Spire's fluted parade harness. All dimensions in metres."""

from collections.abc import Callable, Sequence
from math import cos, sin, tau
from mathutils import Vector
import bpy

Obj = bpy.types.Object
Mat = bpy.types.Material
Point2 = tuple[float, float]
Point3 = tuple[float, float, float]


def build_display_armor(
    empty: Callable[..., Obj],
    cyl: Callable[..., Obj],
    mat_steel: Mat,
    brass: Mat,
    iron: Mat,
    lining: Mat,
    wood: Mat,
) -> Obj:
    def shell(
        parent: Obj,
        name: str,
        center: Point3,
        rings: Sequence[Point2],
        material: Mat = mat_steel,
        n: int = 20,
        flutes: float = 0.0,
        keel: float = 0.0,
        slope: float = 0.0,
    ) -> Obj:
        """Form curved sheet over unequal dies, with a front keel and scalloped lower rim."""
        vertices = []
        for z, rx, ry in rings:
            for i in range(n):
                a = tau * i / n
                f = max(0.0, cos(a))
                flute = 1 + flutes * (0.5 + 0.5 * cos(8 * a)) ** 2
                vertices.append(
                    (
                        center[0] + rx * sin(a) * flute,
                        center[1] - ry * cos(a) * flute - keel * f**9,
                        center[2] + z - slope * f**4,
                    )
                )
        faces = []
        for row in range(len(rings) - 1):
            for i in range(n):
                j, k = row * n + i, row * n + (i + 1) % n
                faces.append((j, k, k + n, j + n))
        faces.extend(
            [tuple(reversed(range(n))), tuple(range(len(vertices) - n, len(vertices)))]
        )
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        ob = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(ob)
        ob.parent = parent
        mesh.materials.append(material)
        uv = mesh.uv_layers.new(name="UVMap")
        for face in mesh.polygons:
            side = face.index < len(faces) - 2
            face.use_smooth = side
            for j, li in enumerate(face.loop_indices):
                v = mesh.loops[li].vertex_index
                uv.data[li].uv = (
                    (
                        ((face.index % n) + int(j in (1, 2))) / n,
                        (vertices[v][2] - center[2]) * 2.8 + 0.14,
                    )
                    if side
                    else (vertices[v][0] * 2.8, vertices[v][1] * 2.8)
                )
        return ob

    def stud(parent: Obj, x: float, y: float, z: float, radius: float = 0.009) -> Obj:
        return cyl(parent, "Peened rivet", (x, y, z), radius, 0.009, brass, "Y", 10)

    def applique(
        parent: Obj,
        receiver: Obj,
        name: str,
        outlines: Sequence[Sequence[Point2]],
        material: Mat,
        rise: float = 0.0016,
    ) -> Obj:
        """Project the relief onto the curved metal; its high point follows the fitted face."""
        vertices, faces = [], []
        for outline in outlines:
            cx = sum(x for x, _ in outline) / len(outline)
            cz = sum(z for _, z in outline) / len(outline)
            base = len(vertices)
            for j, (x, z) in enumerate([(cx, cz), *outline]):
                hit, point, normal, _ = receiver.ray_cast(
                    Vector((x, -2, z)), Vector((0, 1, 0))
                )
                if not hit:
                    raise ValueError(f"{name} missed receiver at {(x, z)}")
                vertices.append(tuple(point + normal * (rise if j == 0 else 0.0006)))
            for j in range(len(outline)):
                face = (base, base + 1 + j, base + 1 + (j + 1) % len(outline))
                a, b, c = (Vector(vertices[i]) for i in face)
                if (b - a).cross(c - a).y > 0:
                    face = face[::-1]
                faces.append(face)
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = parent
        mesh.materials.append(material)
        return obj

    root = empty("ClockworkArmor")
    shell(
        root,
        "Octagonal display plinth",
        (0, 0, 0),
        [
            (0, 0.325, 0.268),
            (0.022, 0.325, 0.268),
            (0.042, 0.302, 0.247),
            (0.074, 0.302, 0.247),
            (0.088, 0.287, 0.234),
        ],
        wood,
        8,
    )
    shell(
        root,
        "Plinth band",
        (0, 0, 0),
        [(0.042, 0.304, 0.249), (0.049, 0.305, 0.25), (0.053, 0.302, 0.247)],
        brass,
        8,
    )
    cyl(root, "Exhibition stand", (0, 0.083, 0.78), 0.031, 1.43, iron)
    for s in (-1, 1):
        leg = (0.121 * s, 0, 0)
        # The front of each sabaton extends past the greave and carries four overlapping toe lames.
        shell(
            root,
            "Sole",
            (leg[0], -0.065, 0),
            [(0.087, 0.082, 0.145), (0.104, 0.084, 0.15), (0.124, 0.082, 0.147)],
            iron,
            16,
        )
        for i in range(4):
            shell(
                root,
                "Sabatons",
                (leg[0], -0.136 + 0.04 * i, 0),
                [
                    (0.102 + i * 0.004, 0.075, 0.068),
                    (0.123 + i * 0.009, 0.079, 0.067),
                    (0.139 + i * 0.016, 0.067, 0.051),
                ],
                n=14,
                keel=0.005,
            )
        shell(
            root,
            "Fluted greave",
            leg,
            [
                (0.146, 0.06, 0.067),
                (0.171, 0.069, 0.08),
                (0.32, 0.072, 0.094),
                (0.485, 0.092, 0.087),
                (0.578, 0.087, 0.081),
                (0.603, 0.081, 0.079),
            ],
            n=20,
            flutes=0.035,
            keel=0.014,
        )
        shell(
            root,
            "Greave lip",
            leg,
            [(0.569, 0.092, 0.085), (0.579, 0.093, 0.086), (0.585, 0.089, 0.083)],
            brass,
            20,
            keel=0.014,
        )
        shell(
            root,
            "Cuisses",
            leg,
            [
                (0.615, 0.076, 0.091),
                (0.68, 0.086, 0.1),
                (0.828, 0.111, 0.105),
                (0.935, 0.119, 0.111),
            ],
            n=16,
            flutes=0.025,
            keel=0.009,
        )
        for i in range(3):
            shell(
                root,
                "Knee articulation",
                (leg[0], -0.021, 0),
                [
                    (0.559 + i * 0.044, 0.086, 0.088),
                    (0.583 + i * 0.044, 0.099, 0.095),
                    (0.61 + i * 0.044, 0.079, 0.079),
                ],
                n=14,
                slope=0.014,
            )
        shell(
            root,
            "Poleyn fan",
            (leg[0], -0.066, 0),
            [
                (0.592, 0.05, 0.052),
                (0.624, 0.083, 0.07),
                (0.654, 0.11, 0.07),
                (0.688, 0.066, 0.052),
            ],
            n=14,
            keel=0.017,
            slope=0.008,
        )
        stud(root, leg[0] + s * 0.087, -0.069, 0.652, 0.013)
        # Each tasset hangs independently below the fauld and follows the upper thigh.
        for i in range(3):
            shell(
                root,
                "Tasset lame",
                (s * (0.118 - 0.005 * i), -0.061 + 0.012 * i, 0),
                [
                    (0.775 + 0.062 * i, 0.102 - 0.003 * i, 0.085),
                    (0.782 + 0.062 * i, 0.104 - 0.003 * i, 0.09),
                    (0.845 + 0.062 * i, 0.096 - 0.003 * i, 0.071),
                ],
                n=20,
                flutes=0.028,
                keel=0.008,
                slope=0.026,
            )
            stud(
                root, s * (0.125 + 0.066), -0.122 + 0.011 * i, 0.798 + 0.062 * i, 0.007
            )

    shell(
        root,
        "Arming doublet",
        (0, 0, 0),
        [
            (0.882, 0.163, 0.099),
            (1.086, 0.183, 0.126),
            (1.298, 0.206, 0.126),
            (1.431, 0.193, 0.108),
            (1.473, 0.098, 0.082),
        ],
        lining,
        24,
    )
    for i in range(3):
        shell(
            root,
            "Fauld lame",
            (0, 0, 0),
            [
                (0.922 + 0.051 * i, 0.222 - 0.009 * i, 0.147),
                (0.929 + 0.051 * i, 0.224 - 0.009 * i, 0.15),
                (0.986 + 0.051 * i, 0.201 - 0.01 * i, 0.128),
            ],
            n=24,
            slope=0.023,
        )
    # Breastplate has a narrow waist, full upper chest, beaten medial ridge and rolled neck.
    chest = shell(
        root,
        "Peascod breastplate",
        (0, 0, 0),
        [
            (1.058, 0.177, 0.119),
            (1.076, 0.186, 0.125),
            (1.169, 0.203, 0.153),
            (1.294, 0.253, 0.172),
            (1.387, 0.257, 0.151),
            (1.439, 0.203, 0.118),
            (1.466, 0.126, 0.096),
        ],
        n=48,
        flutes=0.035,
        keel=0.033,
        slope=0.023,
    )
    # The clockmaker's sunburst and split sprays are repousse set into the cuirass.
    rays = []
    for i in range(24):
        angle = tau * i / 24
        radius = 0.047 if i % 6 == 0 else 0.037 if i % 2 == 0 else 0.022
        rays.append((radius * sin(angle), 1.35 + radius * cos(angle)))
    applique(root, chest, "Sunburst badge", [rays], brass, 0.004)
    for sign in (-1, 1):

        def mirrored(poly: Sequence[Point2]) -> list[Point2]:
            return [(sign * x, z) for x, z in poly]

        leaves = [
            [(0.041, 1.345), (0.083, 1.328), (0.13, 1.333), (0.091, 1.332)],
            [(0.091, 1.332), (0.133, 1.345), (0.177, 1.379), (0.147, 1.35)],
            [(0.096, 1.335), (0.12, 1.362), (0.143, 1.374), (0.125, 1.35)],
            [(0.142, 1.349), (0.171, 1.354), (0.19, 1.364), (0.164, 1.358)],
        ]
        applique(root, chest, "Chased laurel", list(map(mirrored, leaves)), brass)
    shell(
        root,
        "Rolled waist",
        (0, 0, 0),
        [(1.054, 0.179, 0.122), (1.064, 0.185, 0.126), (1.073, 0.181, 0.124)],
        brass,
        20,
        keel=0.027,
        slope=0.023,
    )
    for i in range(2):
        shell(
            root,
            "Gorget overlap",
            (0, -0.003, 0),
            [
                (1.422 + i * 0.047, 0.183 - i * 0.046, 0.127 - i * 0.022),
                (1.435 + i * 0.047, 0.188 - i * 0.046, 0.13 - i * 0.022),
                (1.493 + i * 0.047, 0.118 - i * 0.017, 0.105 - i * 0.015),
            ],
            n=24,
            keel=0.009,
            slope=0.039 - i * 0.019,
        )
    for s in (-1, 1):
        for i in range(3):
            stud(
                root,
                s * (0.157 + 0.029 * i),
                -0.123 + 0.023 * i,
                1.427 - 0.012 * i,
                0.006,
            )
        arm = empty(
            "ClockworkArmor_%sArm" % ("Left" if s < 0 else "Right"),
            root,
            (s * 0.283, 0, 1.423),
        )
        shell(
            arm,
            "Sleeve",
            (s * 0.055, 0, 0),
            [
                (-0.332, 0.043, 0.051),
                (-0.194, 0.055, 0.061),
                (-0.027, 0.060, 0.070),
                (0.044, 0.051, 0.064),
            ],
            lining,
            16,
        )
        for i in range(3):
            shell(
                arm,
                "Pauldron lame",
                (s * (0.034 - 0.008 * i), 0, 0),
                [
                    (-0.143 + 0.061 * i, 0.103 + 0.004 * i, 0.105 + 0.007 * i),
                    (-0.133 + 0.061 * i, 0.107 + 0.004 * i, 0.111 + 0.007 * i),
                    (-0.073 + 0.061 * i, 0.092 + 0.003 * i, 0.096 + 0.006 * i),
                ],
                n=20,
                flutes=0.028,
                slope=0.012,
            )
        shell(
            arm,
            "Fluted pauldron",
            (s * 0.008, 0, 0),
            [
                (-0.012, 0.135, 0.143),
                (0.004, 0.136, 0.145),
                (0.066, 0.111, 0.12),
                (0.112, 0.062, 0.075),
                (0.128, 0.006, 0.013),
            ],
            n=32,
            flutes=0.054,
            keel=0.007,
        )
        shell(
            arm,
            "Pauldron rolled hem",
            (s * 0.008, 0, 0),
            [(-0.016, 0.135, 0.143), (-0.009, 0.138, 0.146), (-0.003, 0.135, 0.143)],
            brass,
            32,
            flutes=0.054,
        )
        shell(
            arm,
            "Rerebrace",
            (s * 0.055, 0, 0),
            [(-0.288, 0.056, 0.065), (-0.27, 0.066, 0.077), (-0.131, 0.078, 0.081)],
            n=20,
            flutes=0.027,
        )
        shell(
            arm,
            "Couter",
            (s * 0.065, -0.004, 0),
            [
                (-0.348, 0.06, 0.072),
                (-0.325, 0.081, 0.082),
                (-0.301, 0.087, 0.087),
                (-0.266, 0.062, 0.072),
            ],
            n=14,
            keel=0.022,
            slope=0.011,
        )
        stud(arm, s * 0.073, -0.101, -0.315, 0.012)
        shell(
            arm,
            "Tapered vambrace",
            (s * 0.075, -0.009, 0),
            [
                (-0.515, 0.046, 0.057),
                (-0.499, 0.052, 0.059),
                (-0.405, 0.064, 0.069),
                (-0.345, 0.067, 0.071),
                (-0.335, 0.062, 0.067),
            ],
            n=20,
            flutes=0.03,
            keel=0.012,
        )
        shell(
            arm,
            "Gauntlet bell",
            (s * 0.078, -0.018, 0),
            [(-0.551, 0.056, 0.062), (-0.527, 0.051, 0.054), (-0.496, 0.061, 0.067)],
            n=20,
            slope=0.011,
        )
        for i in range(4):
            shell(
                arm,
                "Finger lames",
                (s * 0.079, -0.029, 0),
                [
                    (-0.628 + 0.024 * i, 0.043 + 0.004 * i, 0.044 + 0.003 * i),
                    (-0.619 + 0.024 * i, 0.046 + 0.004 * i, 0.05 + 0.003 * i),
                    (-0.598 + 0.024 * i, 0.043 + 0.004 * i, 0.047 + 0.003 * i),
                ],
                n=12,
                slope=0.008,
            )
        shell(
            arm,
            "Thumb plate",
            (s * 0.034, -0.045, 0),
            [(-0.596, 0.023, 0.028), (-0.578, 0.027, 0.033), (-0.55, 0.023, 0.025)],
            n=12,
        )
        for i in range(3):
            stud(arm, s * 0.095, -0.101 - i * 0.004, -0.116 + i * 0.059, 0.006)

    head = empty("ClockworkArmor_Head", root, (0, 0, 1.574))
    shell(
        head,
        "Sallet skull",
        (0, 0.023, 0),
        [
            (-0.025, 0.121, 0.122),
            (0.035, 0.14, 0.151),
            (0.126, 0.147, 0.147),
            (0.191, 0.128, 0.127),
            (0.24, 0.087, 0.081),
            (0.271, 0.005, 0.008),
        ],
        n=32,
        keel=0.009,
    )
    shell(
        head,
        "Aventail",
        (0, 0.046, 0),
        [(-0.048, 0.151, 0.125), (-0.021, 0.146, 0.131), (0.058, 0.126, 0.118)],
        n=16,
        slope=0.016,
    )
    visor = empty("ClockworkArmor_Visor", head, (0, -0.019, 0.085))
    # The cheek, sight, brow and brass roll share edge loops so the dark lining
    # cannot cross the cheek or leave gaps at the hinges.
    c = (0, -0.017, -0.085)
    segments = 24
    faceplate = shell(
        visor,
        "Visor prow",
        c,
        [
            (-0.037, 0.059, 0.067),
            (-0.007, 0.105, 0.128),
            (0.036, 0.135, 0.153),
            (0.074, 0.147, 0.159),
            (0.082, 0.145, 0.157),
            (0.084, 0.139, 0.151),
            (0.103, 0.139, 0.151),
            (0.105, 0.148, 0.161),
            (0.109, 0.15, 0.163),
            (0.112, 0.152, 0.165),
            (0.117, 0.151, 0.164),
            (0.12, 0.147, 0.159),
            (0.132, 0.142, 0.15),
            (0.165, 0.128, 0.129),
        ],
        n=segments,
        keel=0.027,
        slope=0.025,
    )
    faceplate.data.materials.append(lining)
    faceplate.data.materials.append(brass)
    for face in faceplate.data.polygons:
        band = face.index // segments
        if band in (4, 5, 6):
            face.material_index = 1
        elif band in (8, 9, 10):
            face.material_index = 2
    cut_breaths(faceplate, c)
    for s in (-1, 1):
        cyl(
            head,
            "Visor hinge",
            (s * 0.145, -0.019, 0.085),
            0.019,
            0.014,
            brass,
            "X",
            16,
        )
    return root


def cut_breaths(plate: Obj, center: Point3) -> None:
    """Cut eight blind, charcoal-lined vents into the curved steel."""
    # Triangulate the curved plate before cutting so each vent wall intersects
    # an unambiguous surface, even across non-planar loft quads.
    bpy.context.view_layer.objects.active = plate
    triangulate = plate.modifiers.new("Plate facets", "TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=triangulate.name)
    # Preserve the smooth plate normals across the new edges around the slots.
    surface = plate.copy()
    surface.data = plate.data.copy()
    bpy.context.collection.objects.link(surface)
    vertices: list[Point3] = []
    faces: list[tuple[int, ...]] = []
    for side in (-1, 1):
        for i in range(4):
            x = center[0] + side * (0.042 + 0.017 * i)
            z = center[2] + 0.025 + i * 0.004
            start = len(vertices)
            for j in range(8):
                angle = (j + 0.5) * tau / 8
                px = x + 0.0044 * cos(angle)
                pz = z + 0.0044 * sin(angle) + (0.009 if j < 4 else -0.009)
                hit, point, _, _ = plate.ray_cast(Vector((px, -1, pz)), Vector((0, 1, 0)))
                if not hit:
                    raise ValueError(f"Vent missed faceplate at {(px, pz)}")
                vertices.extend([(px, point.y - 0.01, pz), (px, point.y + 0.004, pz)])
            front = tuple(range(start, start + 16, 2))
            faces.extend([front, tuple(v + 1 for v in reversed(front))])
            for a, b in zip(front, front[1:] + front[:1]):
                faces.append((a, a + 1, b + 1, b))
    mesh = bpy.data.meshes.new("Vent punches")
    mesh.from_pydata(vertices, [], faces)
    for material in plate.data.materials:
        mesh.materials.append(material)
    for face in mesh.polygons:
        face.material_index = 1
    punch = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.collection.objects.link(punch)
    punch.parent = plate.parent
    cut = plate.modifiers.new("Recessed breaths", "BOOLEAN")
    cut.operation = "DIFFERENCE"
    cut.solver = "EXACT"
    cut.object = punch
    bpy.ops.object.modifier_apply(modifier=cut.name)
    bpy.data.objects.remove(punch, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    normals = plate.modifiers.new("Unbroken steel highlights", "DATA_TRANSFER")
    cheek = plate.vertex_groups.new(name="Cheeks")
    cheek.add([v.index for v in plate.data.vertices if -0.115 < v.co.z < -0.02], 1, "REPLACE")
    normals.vertex_group = cheek.name
    normals.object = surface
    normals.use_loop_data = True
    normals.data_types_loops = {"CUSTOM_NORMAL"}
    normals.loop_mapping = "POLYINTERP_NEAREST"
    bpy.ops.object.modifier_apply(modifier=normals.name)
    plate.vertex_groups.remove(plate.vertex_groups["Cheeks"])
    source = surface.data
    bpy.data.objects.remove(surface, do_unlink=True)
    bpy.data.meshes.remove(source)


def check_visor() -> None:
    """Probe the reimported sight, metal cheeks and all eight vent interiors."""
    import bmesh

    (plate,) = bpy.data.objects["ClockworkArmor_Visor"].children
    mesh = bmesh.new()
    mesh.from_mesh(plate.data)
    bmesh.ops.remove_doubles(mesh, verts=list(mesh.verts), dist=1e-6)
    if any(not edge.is_contiguous for edge in mesh.edges):
        raise ValueError("Visor is open or inconsistently wound at a material seam")
    mesh.free()

    def check(origin: Vector, direction: Vector, expected: str) -> None:
        hit, _, _, index = plate.ray_cast(origin, direction)
        if not hit:
            raise ValueError(f"Visor missed from {origin}")
        material = plate.data.materials[plate.data.polygons[index].material_index]
        if not material.name.startswith(expected):
            raise ValueError(f"Visor expected {expected} from {origin}")

    steel, lining = "Burnished harness steel", "Charcoal arming leather"
    for section in range(-6, 7):
        angle = section * tau / 24
        front = cos(angle)
        radial = Vector((0.145 * sin(angle), -0.157 * front - 0.027 * front**9, 0))
        for height, material in ((0.074, steel), (0.094, lining), (0.114, "AntiqueBrass")):
            center = Vector((0, -0.017, -0.085 + height - 0.025 * front**4))
            check(center + radial * 2, -radial, material)
    for side in (-1, 1):
        for i in range(4):
            x = side * (0.042 + 0.017 * i)
            z = -0.085 + 0.025 + i * 0.004
            for dz in range(-11, 12):
                check(Vector((x, -1, z + dz * 0.001)), Vector((0, 1, 0)), lining)
    print("Visor closed, 13 cheek/sight/trim sections and eight vents checked")


def check_sleeves() -> None:
    """Verify that the reimported sleeves stay inside the overlapping steel plates."""
    import bmesh
    from mathutils.bvhtree import BVHTree

    def plates(steel: Obj) -> list[BVHTree]:
        # Export batches plates by material and splits vertices at UV seams.
        mesh = bmesh.new()
        mesh.from_mesh(steel.data)
        bmesh.ops.remove_doubles(mesh, verts=list(mesh.verts), dist=1e-6)
        if any(not edge.is_contiguous for edge in mesh.edges):
            raise ValueError(f"{steel.name} needs closed, consistently wound plates")
        mesh.verts.index_update()
        vertices = [v.co.copy() for v in mesh.verts]
        pending = set(mesh.faces)
        trees = []
        while pending:
            island = [pending.pop()]
            for face in island:
                for edge in face.edges:
                    for neighbor in edge.link_faces:
                        if neighbor in pending:
                            pending.remove(neighbor)
                            island.append(neighbor)
            indices = [tuple(v.index for v in face.verts) for face in island]
            trees.append(BVHTree.FromPolygons(vertices, indices, all_triangles=True))
        mesh.free()
        return trees

    def covered(a: Vector, b: Vector, c: Vector, shells: list[BVHTree]) -> bool:
        # A ball around the triangle must fit inside one plate. At overlaps, split
        # the triangle until its parts fit into the neighboring plates separately.
        center = (a + b + c) / 3
        radius = max((p - center).length for p in (a, b, c))
        clearance = max(
            (distance if (point - center).dot(normal) > 0 else -distance)
            for point, normal, _, distance in (tree.find_nearest(center) for tree in shells)
        )
        if clearance <= 0.001:
            return False
        if clearance > radius + 0.001:
            return True
        if radius < 0.0001:
            return False
        ab, bc, ca = (a + b) / 2, (b + c) / 2, (c + a) / 2
        return all(
            covered(*triangle, shells)
            for triangle in ((a, ab, ca), (ab, b, bc), (bc, c, ca), (ab, bc, ca))
        )

    for side in ("Left", "Right"):
        arm = bpy.data.objects[f"ClockworkArmor_{side}Arm"]
        steel = bpy.data.objects[f"{arm.name}_Burnished harness steel"]
        (sleeve,) = (child for child in arm.children if child.name.startswith("Sleeve"))
        transform = steel.matrix_world.inverted() @ sleeve.matrix_world
        points = [transform @ v.co for v in sleeve.data.vertices]
        shells = plates(steel)
        for face in sleeve.data.polygons:
            if not covered(*(points[i] for i in face.vertices), shells):
                raise ValueError(
                    f"{arm.name} lining breaks plate clearance at face {face.index}"
                )
        print(arm.name, len(sleeve.data.polygons), "lining triangles inside steel")
