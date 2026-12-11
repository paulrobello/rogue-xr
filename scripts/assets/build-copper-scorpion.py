"""Build the staged Copper Scorpion review candidate with Blender 5.2."""

from __future__ import annotations
import hashlib, importlib.util, json, math, shutil
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector, Euler, Matrix, Quaternion

ROOT = Path(__file__).resolve().parents[2]
ID = "copper-scorpion"
OUT = ROOT / "assets-source/enemies" / ID / "staging/runtime"
PUBLIC = ROOT / "public/assets/enemies" / ID
OUT.mkdir(parents=True, exist_ok=True)
PUBLIC.mkdir(parents=True, exist_ok=True)
spec = importlib.util.spec_from_file_location(
    "enemy_tools", Path(__file__).with_name("build-spring-hound.py")
)
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
bpy.context.preferences.filepaths.save_version = 0


def mat(name, color, metal, rough, emission=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if emission:
        p.inputs["Emission Color"].default_value = (*color, 1)
        p.inputs["Emission Strength"].default_value = emission
    return m


copper = mat("copper", (0.46, 0.18, 0.075), 0.78, 0.34)
brass = mat("aged-brass", (0.58, 0.33, 0.085), 0.8, 0.28)
iron = mat("dark-iron", (0.065, 0.045, 0.037), 0.7, 0.45)
amber = mat("amber-core", (1, 0.24, 0.012), 0.15, 0.28, 2)
# Ruby is a vertex-colour inlay in the copper slot, retaining the four-material limit.
p = copper.node_tree.nodes.get("Principled BSDF")
vert = copper.node_tree.nodes.new("ShaderNodeVertexColor")
vert.layer_name = "Color"
copper.node_tree.links.new(vert.outputs["Color"], p.inputs["Base Color"])
objs = []


def finish(o, name, material, bone, color=None):
    o.name = name
    o.data.materials.append(material)
    color = color or ((0.46, 0.18, 0.075, 1) if material == copper else (1, 1, 1, 1))
    attr = o.data.color_attributes.new(
        name="Color", type="FLOAT_COLOR", domain="CORNER"
    )
    for v in attr.data:
        v.color = color
    for f in o.data.polygons:
        f.use_smooth = True
    o["bone"] = bone
    objs.append(o)
    return o


def ell(name, loc, scale, material, bone, segments=16, rings=8, color=None):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments, ring_count=rings, location=loc
    )
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, name, material, bone, color)


def seg(name, a, b, r1, r2, material, bone, vertices=12):
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2
    )
    o = bpy.context.object
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return finish(o, name, material, bone)


def ring(name, pos, axis, major, minor, material, bone):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=16,
        minor_segments=6,
        major_radius=major,
        minor_radius=minor,
        location=pos,
    )
    o = bpy.context.object
    o.rotation_euler = Vector(axis).to_track_quat("Z", "Y").to_euler()
    return finish(o, name, material, bone)


bones = []


def bone(name, parent, a, b):
    bones.append((name, parent, Vector(a), Vector(b)))


bone("root", None, (0, 0, 0), (0, 0, 0.08))
bone("chassis", "root", (0, 0, 0.27), (0, 0.2, 0.27))
bone("head", "chassis", (0, 0.26, 0.29), (0, 0.43, 0.29))
ell("underbody", (0, 0, 0.26), (0.25, 0.39, 0.15), iron, "chassis", 24, 12)


# A continuous mechanical thorax bridges the shell and tail root.
ell("thorax", (0, -0.025, 0.395), (0.15, 0.36, 0.105), copper, "chassis", 20, 10)
ell("spine-channel", (0, -0.035, 0.488), (0.065, 0.33, 0.032), iron, "chassis", 16, 8)
seg(
    "spine-rail", (0, -0.34, 0.514), (0, 0.26, 0.514), 0.015, 0.015, brass, "chassis", 8
)
for i in range(5):
    y = -0.27 + i * 0.12
    seg(
        "spine-crossbrace",
        (-0.085, y, 0.492),
        (0.085, y, 0.492),
        0.009,
        0.009,
        brass,
        "chassis",
        8,
    )
    ell("spine-rivet", (0, y, 0.527), (0.013, 0.013, 0.008), brass, "chassis", 8, 4)


# Overlapping domed plates with a notched rear edge and a raised brass seam.
def shell_plate(name, side, y, width, bn):
    verts = []
    faces = []
    nx = 8
    ny = 4
    for j in range(ny + 1):
        v = j / ny
        for i in range(nx + 1):
            u = i / nx
            theta = 0.08 + 1.27 * u
            x = side * (0.025 + width * math.sin(theta))
            yy = y + (v - 0.5) * 0.15 - 0.026 * u * u
            z = 0.39 + 0.12 * math.cos(theta) + 0.008 * math.sin(v * math.pi)
            verts.append((x, yy, z))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            face = (a, a + 1, a + nx + 2, a + nx + 1)
            faces.append(face if side > 0 else tuple(reversed(face)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    finish(obj, name, copper, bn)


# Separate layered, edged armor plates. Left and right open on strike.
for s, side in [(-1, "left"), (1, "right")]:
    bn = "shell." + side
    bone(bn, "chassis", (s * 0.02, -0.1, 0.39), (s * 0.15, -0.1, 0.42))
    for i in range(4):
        y = 0.24 - i * 0.15
        width = 0.19 - (i * 0.014)
        shell_plate(f"carapace-{side}-{i}", s, y, width, bn)
        seg(
            f"plate-rim-{side}-{i}",
            (s * 0.04, y + 0.073, 0.51),
            (s * (0.20 - i * 0.014), y + 0.05, 0.425),
            0.006,
            0.005,
            brass,
            bn,
            8,
        )
        ell(
            f"rivet-{side}-{i}",
            (s * (0.16 - i * 0.01), y + 0.03, 0.475),
            (0.012, 0.012, 0.008),
            brass,
            bn,
            10,
            6,
        )
# Front assembly, amber eyes and central core.
ell("head", (0, 0.34, 0.31), (0.16, 0.12, 0.11), copper, "head", 20, 10)
ell("core-recess", (0, 0.445, 0.267), (0.088, 0.023, 0.077), iron, "head")
ell("core", (0, 0.466, 0.268), (0.059, 0.015, 0.056), amber, "head", 20, 10)
ring("core-bezel", (0, 0.466, 0.268), (0, 1, 0), 0.066, 0.008, brass, "head")
for s in (-1, 1):
    ell("eye", (s * 0.088, 0.441, 0.343), (0.027, 0.014, 0.025), amber, "head", 12, 6)
    seg(
        "face-guard",
        (s * 0.13, 0.438, 0.31),
        (s * 0.10, 0.465, 0.225),
        0.021,
        0.006,
        copper,
        "head",
    )
    seg(
        "brass-brow",
        (s * 0.058, 0.456, 0.377),
        (s * 0.123, 0.445, 0.37),
        0.009,
        0.006,
        brass,
        "head",
        8,
    )
    for k in range(3):
        seg(
            "cheek-segment",
            (s * (0.11 + 0.012 * k), 0.464, 0.32 - 0.024 * k),
            (s * (0.14 + 0.01 * k), 0.432, 0.30 - 0.024 * k),
            0.009,
            0.006,
            brass,
            "head",
            8,
        )
# Eight legs, each with two articulated bones.
for s, side in [(-1, "left"), (1, "right")]:
    for i in range(4):
        y = 0.23 - i * 0.155
        hip = Vector((s * 0.225, y, 0.25))
        knee = Vector((s * (0.93 + i * 0.13), y + (0.12 - i * 0.07), 0.38 + i * 0.025))
        foot = Vector((s * (1.10 + i * 0.15), y + (0.19 - i * 0.12), 0.014))
        upper = f"leg.{side}.{i}.upper"
        lower = f"leg.{side}.{i}.lower"
        bone(upper, "chassis", hip, knee)
        bone(lower, upper, knee, foot)
        foot_bone = f"leg.{side}.{i}.foot"
        bone(foot_bone, lower, foot, foot + Vector((0, 0.03, 0)))
        ell("hip", hip, (0.048, 0.048, 0.048), iron, upper)
        seg("upper", hip, knee, 0.042, 0.034, copper, upper)
        direction = knee - hip
        for j in (0.18, 0.48, 0.78):
            a = hip + direction * (j - 0.025)
            b = hip + direction * (j + 0.025)
            seg(
                "upper-armor-band",
                a,
                b,
                0.048,
                0.046,
                brass if j == 0.48 else iron,
                upper,
                8,
            )
        seg(
            "hip-collar",
            hip + direction * 0.04,
            hip + direction * 0.12,
            0.055,
            0.05,
            brass,
            upper,
            8,
        )
        ell("hinge", knee, (0.046, 0.046, 0.046), iron, lower)
        ring("hinge-ring", knee, (1, 0, 0), 0.035, 0.006, brass, lower)
        seg("shin", knee, foot, 0.032, 0.005, copper, lower)
        ell("foot", foot, (0.014, 0.017, 0.014), iron, foot_bone, 12, 6)
# Pedipalps terminate in curved claws with separate movable opposing tips.
for s, side in [(-1, "left"), (1, "right")]:
    a = (s * 0.17, 0.31, 0.25)
    b = (s * 0.34, 0.46, 0.21)
    tip = (s * 0.42, 0.57, 0.16)
    arm = "pincer." + side
    jaw = "jaw." + side
    bone(arm, "head", a, b)
    bone(jaw, arm, b, tip)
    seg("pincer-arm", a, b, 0.055, 0.065, copper, arm)
    ell("pincer-hinge", b, (0.075, 0.07, 0.055), iron, arm)
    ell("pincer-palm", (s * 0.40, 0.51, 0.19), (0.14, 0.10, 0.080), copper, arm, 20, 10)
    # Two opposing tapered hooked fingers.
    for j, points in enumerate(
        [
            [
                (0.45, 0.51, 0.18),
                (0.51, 0.58, 0.14),
                (0.50, 0.68, 0.10),
                (0.42, 0.71, 0.09),
            ],
            [
                (0.36, 0.55, 0.18),
                (0.32, 0.61, 0.14),
                (0.34, 0.67, 0.10),
                (0.40, 0.70, 0.09),
            ],
        ]
    ):
        pts = [(s * x, y, z) for x, y, z in points]
        for k in range(3):
            seg(
                "claw-finger",
                pts[k],
                pts[k + 1],
                [0.045, 0.033, 0.020][k],
                [0.033, 0.020, 0.002][k],
                copper,
                jaw if j else arm,
            )
    ell("ruby-setting", (s * 0.40, 0.609, 0.20), (0.048, 0.012, 0.048), brass, arm)
    ring("ruby-bezel", (s * 0.40, 0.621, 0.20), (0, 1, 0), 0.039, 0.008, brass, arm)
    ell(
        "ruby-inlay",
        (s * 0.40, 0.625, 0.20),
        (0.028, 0.011, 0.028),
        copper,
        arm,
        16,
        8,
        (0.48, 0.008, 0.025, 1),
    )
# A raised tail bends forward and off-center, with visible helical spring between armor cuffs.
tailpts = [
    (0.12, -0.31, 0.30),
    (0.32, -0.43, 0.45),
    (0.49, -0.45, 0.62),
    (0.59, -0.37, 0.79),
    (0.49, -0.19, 0.87),
    (0.28, 0.01, 0.82),
    (0.32, 0.14, 0.69),
]
for i in range(6):
    a, b = Vector(tailpts[i]), Vector(tailpts[i + 1])
    bn = f"tail.{i}"
    bone(bn, "chassis" if i == 0 else f"tail.{i - 1}", a, b)
    seg("tail-spindle", a, b, 0.038, 0.032, iron, bn)
    # Spring rings remain conspicuous in the open center of the arch.
    for j in range(1, 6):
        ring("spring-turn", a.lerp(b, j / 6), b - a, 0.049, 0.008, brass, bn)
    ell("tail-armor", a.lerp(b, 0.14), (0.072, 0.072, 0.065), copper, bn)
    ell("tail-joint", a, (0.053, 0.053, 0.053), iron, bn, 12, 6)
seg("stinger", tailpts[-1], (0.30, 0.23, 0.57), 0.07, 0.003, copper, "tail.5", 16)
ell("stinger-glow", (0.325, 0.15, 0.70), (0.025, 0.03, 0.035), amber, "tail.5")
# Bake object transforms and combine into one rigid-weighted mesh.
pieces = []
for obj in objs:
    mesh = obj.data.copy()
    mesh.transform(obj.matrix_world)
    piece = bpy.data.objects.new("part", mesh)
    scene.collection.objects.link(piece)
    piece.vertex_groups.new(name=obj["bone"]).add(
        list(range(len(mesh.vertices))), 1.0, "REPLACE"
    )
    pieces.append(piece)


# Lift the chassis above the table edge while keeping the feet on the ground.
def elevate(point):
    point.z = point.z * 1.4 + 0.16 * max(0.0, min(1.0, point.z / 0.2))
    return point


def adjust(point, bn):
    if bn.startswith(("pincer.", "jaw.")):
        side = -1 if bn.endswith("left") else 1
        point.x = side * 0.17 + (point.x - side * 0.17) * 1.55
        point.y = 0.31 + (point.y - 0.31) * 1.55
        point.z += 0.045
    return elevate(point)


for piece in pieces:
    bn = piece.vertex_groups[0].name
    for vertex in piece.data.vertices:
        adjust(vertex.co, bn)
bones = [(n, p, adjust(a, n), adjust(b, n)) for n, p, a, b in bones]
for obj in objs:
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT")
for o in pieces:
    o.select_set(True)
body = pieces[0]
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body.name = ID + "-body"
h.BONES = bones
arm = h.build_armature(bpy, scene, ID)
body.parent = arm
body.modifiers.new("rig", "ARMATURE").object = arm
sockets = {
    "socket-hit": ("chassis", (0, 0, 0.42)),
    "socket-eye": ("head", (0, 0.46, 0.30)),
    "socket-weapon": ("tail.5", (0.30, 0.23, 0.57)),
}
nodes = []
for name, (parent, point) in sockets.items():
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.parent = arm
    o.parent_type = "BONE"
    o.parent_bone = parent
    bpy.context.view_layer.update()
    o.matrix_world = Matrix.Translation(elevate(Vector(point)))
    nodes.append(o)
MOVES = ("spring-coil", "tail-strike", "pincer-snap")
DUR = {
    "idle": 60,
    "attack": 36,
    "hit": 15,
    "death": 42,
    "frozen": 30,
    **{"intent-" + m: 20 for m in MOVES},
    **{"action-" + m: 36 for m in MOVES},
}


def smooth(t, keys):
    for (a, x), (b, y) in zip(keys, keys[1:]):
        if t <= b:
            u = max(0, min(1, (t - a) / (b - a)))
            return x + (y - x) * u * u * (3 - 2 * u)
    return keys[-1][1]


def values(name, t):
    co = st = sn = hit = dead = breath = 0.0
    if name.startswith("intent-"):
        v = smooth(t, [(0, 0), (12, 1), (20, 1)])
        co = v if name.endswith("spring-coil") else 0
        st = -0.2 * v if name.endswith("tail-strike") else 0
        sn = v if name.endswith("pincer-snap") else 0
    elif name.startswith("action-") or name == "attack":
        move = "tail-strike" if name == "attack" else name[7:]
        v = smooth(t, [(0, 1), (7, 1), (12, 1.5), (19, 0.6), (36, 0)])
        co = v if move == "spring-coil" else 0
        st = (
            smooth(t, [(0, -0.2), (7, -0.2), (12, 1), (18, 0.8), (36, 0)])
            if move == "tail-strike"
            else 0
        )
        sn = v if move == "pincer-snap" else 0
    elif name == "hit":
        hit = smooth(t, [(0, 0), (3, 1), (8, -0.2), (15, 0)])
    elif name == "death":
        dead = smooth(t, [(0, 0), (10, 0.3), (27, 1), (42, 1)])
    elif name == "idle":
        breath = math.sin(t * math.tau / 60)
    result = {}

    def rot(n, x=0, y=0, z=0):
        result[n] = Euler(tuple(math.radians(v) for v in (x, y, z))).to_quaternion()

    rot("chassis")
    rot("head", -5 * st + 7 * hit + 12 * dead)
    for s, side in [(-1, "left"), (1, "right")]:
        rot("shell." + side, 0, s * (3 * st + 2 * hit), s * breath)
        for i in range(4):
            n = f"leg.{side}.{i}.upper"
            axis = arm.data.bones[n].matrix_local.to_3x3().inverted() @ Vector(
                (0, 0, 1)
            )
            result[n] = Quaternion(axis, math.radians(s * dead * (8 + i * 2)))
            rot(f"leg.{side}.{i}.lower")
        rot("pincer." + side, 0, 0, s * (8 * sn + 4 * dead))
        pulse = (
            (math.sin(math.pi * 2 * (t - 7) / 14) ** 2 if 7 <= t <= 21 else 0)
            if name == "action-pincer-snap"
            else 0
        )
        rot("jaw." + side, 0, 0, s * (-20 * sn + 32 * pulse))
    for i in range(6):
        n = f"tail.{i}"
        axis = arm.data.bones[n].matrix_local.to_3x3().inverted() @ Vector((1, 0, 0))
        angle = (
            (-25 * st if i == 0 else -3 * st if i == 1 else 0)
            + (6 * co if i < 3 else 0)
            + (-10 * dead if i < 3 else 0)
        )
        result[n] = Quaternion(axis, math.radians(angle))
    result["death_amount"] = dead
    result["tail_shift"] = max(0, st) * 0.30
    return result


arm.animation_data_create()
for name, length in DUR.items():
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    arm.animation_data.action = action
    for frame in range(length + 1):
        pose = values(name, frame)
        dead = pose.pop("death_amount")
        tail_shift = pose.pop("tail_shift")
        for n, _, _, _ in bones:
            pb = arm.pose.bones[n]
            pb.rotation_quaternion = pose.get(n, Matrix.Identity(4).to_quaternion())
            pb.location = (0, 0, 0)
        arm.pose.bones["tail.0"].location = arm.data.bones[
            "tail.0"
        ].matrix_local.to_3x3().inverted() @ Vector((0, tail_shift, 0))
        if dead:
            # Lower the body while solving each pair of rigid leg segments to its
            # original foot target. The knee's rest direction selects its pole.
            shift = Vector((0, 0, -0.24 * dead))
            chassis_rest = arm.data.bones["chassis"].matrix_local
            arm.pose.bones["chassis"].matrix_basis = (
                chassis_rest.inverted() @ Matrix.Translation(shift) @ chassis_rest
            )
            parent_delta = Matrix.Translation(shift)
            for side in ("left", "right"):
                for i in range(4):
                    upper = f"leg.{side}.{i}.upper"
                    lower = f"leg.{side}.{i}.lower"
                    hip = arm.data.bones[upper].head_local.copy()
                    knee = arm.data.bones[lower].head_local.copy()
                    foot = arm.data.bones[lower].tail_local.copy()
                    moved_hip = hip + shift
                    axis = (foot - moved_hip).normalized()
                    d = (foot - moved_hip).length
                    a, b = (knee - hip).length, (foot - knee).length
                    d = min(d, a + b - 0.00001)
                    target = moved_hip + axis * d
                    along = (a * a - b * b + d * d) / (2 * d)
                    pole = (knee - hip) - axis * (knee - hip).dot(axis)
                    new_knee = (
                        moved_hip
                        + along * axis
                        + pole.normalized() * math.sqrt(max(0, a * a - along * along))
                    )

                    def rigid(pivot, q, delta):
                        return (
                            Matrix.Translation(pivot + delta)
                            @ q.to_matrix().to_4x4()
                            @ Matrix.Translation(-pivot)
                        )

                    upper_delta = rigid(
                        hip,
                        (knee - hip).rotation_difference(new_knee - moved_hip),
                        moved_hip - hip,
                    )
                    lower_delta = rigid(
                        knee,
                        (foot - knee).rotation_difference(target - new_knee),
                        new_knee - knee,
                    )
                    ru = arm.data.bones[upper].matrix_local
                    rl = arm.data.bones[lower].matrix_local
                    arm.pose.bones[upper].matrix_basis = (
                        ru.inverted() @ parent_delta.inverted() @ upper_delta @ ru
                    )
                    arm.pose.bones[lower].matrix_basis = (
                        rl.inverted() @ upper_delta.inverted() @ lower_delta @ rl
                    )
                    foot_name = f"leg.{side}.{i}.foot"
                    rf = arm.data.bones[foot_name].matrix_local
                    arm.pose.bones[foot_name].matrix_basis = (
                        rf.inverted()
                        @ lower_delta.inverted()
                        @ Matrix.Translation(target - foot)
                        @ rf
                    )
        for n, _, _, _ in bones:
            pb = arm.pose.bones[n]
            pb.keyframe_insert(data_path="location", frame=frame)
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()
glb = OUT / (ID + ".glb")
blend = OUT / (ID + ".blend")
h.export_glb(bpy, [arm, body, *nodes], arm, glb)
bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=True)
print("EXPORTED", glb, flush=True)
# Analyze actual exported buffers, then re-import and sample each serialized clip.
g, acc, _ = h.parse_glb(glb.read_bytes())
prim = [p for m in g["meshes"] for p in m["primitives"]]
tris = sum(len(acc(p["indices"])) // 3 for p in prim)
names = [g["nodes"][i]["name"] for i in g["skins"][0]["joints"]]
w = np.concatenate([acc(p["attributes"]["WEIGHTS_0"]) for p in prim])
pos = np.concatenate([acc(p["attributes"]["POSITION"]) for p in prim])
influences = int(np.count_nonzero(w > 0, axis=1).max())
error = float(np.max(abs(w.sum(axis=1) - 1)))
zero = int(np.count_nonzero(w.sum(axis=1) == 0))
print(
    "BUDGET", tris, len(names), len(g["materials"]), influences, error, zero, flush=True
)
assert (
    tris <= 25000
    and len(names) <= 40
    and len(g["materials"]) <= 4
    and influences == 1
    and error < 1e-5
    and zero == 0
)
assert set(a["name"] for a in g["animations"]) == set(DUR)
assert not g.get("images")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=str(glb), disable_bone_shape=True)
(arm,) = [o for o in scene.objects if o.type == "ARMATURE"]
(body,) = [o for o in scene.objects if o.type == "MESH"]
for track in arm.animation_data.nla_tracks:
    track.mute = True
samples = {}
lo = np.full(3, np.inf)
hi = np.full(3, -np.inf)
for name, length in DUR.items():
    arm.animation_data.action = bpy.data.actions[name]
    poses = []
    for frame in (0, length // 4, length // 2, 3 * length // 4, length):
        scene.frame_set(frame)
        ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
        v = np.array([x.co[:] for x in ev.data.vertices])
        lo = np.minimum(lo, v.min(axis=0))
        hi = np.maximum(hi, v.max(axis=0))
        poses.append(v)
    samples[name] = {
        "frames": [0, length // 4, length // 2, 3 * length // 4, length],
        "maxVertexTravelM": float(
            max(np.linalg.norm(v - poses[0], axis=1).max() for v in poses)
        ),
        "endDifferenceM": float(np.linalg.norm(poses[-1] - poses[0], axis=1).max()),
    }
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
report = {
    "pass": True,
    "blender": bpy.app.version_string,
    "glb_sha256": sha(glb),
    "blend_sha256": sha(blend),
    "max_influences": influences,
    "unweighted_vertices": zero,
    "max_weight_sum_error": error,
    "triangleCount": tris,
    "jointCount": len(names),
    "measuredClips": samples,
    "note": "Reimported and sampled, five poses per clip. Visual review, contact and gameplay lifecycle remain pending.",
}
(OUT / "reimport-report.json").write_text(json.dumps(report, indent=2) + "\n")
xyz = lambda p: [float(p[0]), float(p[2]), -float(p[1])]
center = (lo + hi) / 2
manifest = {
    "id": ID,
    "version": 1,
    "glb": glb.name,
    "frame": {"units": "m", "up": "+Y", "forward": "-Z", "origin": "floor"},
    "root": ID,
    "mesh": ID + "-body",
    "bounds": {"min": pos.min(axis=0).tolist(), "max": pos.max(axis=0).tolist()},
    "skeleton": {
        "root": "root",
        "bones": len(names),
        "joints": names,
        "maxInfluences": influences,
    },
    "rootMotion": "code-owned; root joint fixed",
    "clips": {
        n: {
            "duration": DUR[n] / 30,
            "loop": "repeat" if n in ("idle", "frozen") else "once",
            "events": {"impact": 0.4}
            if n == "attack"
            else {"down": 0.9}
            if n == "death"
            else {},
            **({"held": True} if n == "frozen" else {}),
        }
        for n in ("idle", "attack", "hit", "death", "frozen")
    },
    "intentClips": {m: "intent-" + m for m in MOVES},
    "actionClips": {m: "action-" + m for m in MOVES},
    "actionTimings": {
        m: {
            "duration": 1.2,
            "impact": (0.35 if m == "pincer-snap" else 0.4),
            **({"secondImpact": 0.5833333333333334} if m == "pincer-snap" else {}),
        }
        for m in MOVES
    },
    "sockets": {
        n: {"bone": b, "parent": b, "position": xyz(elevate(Vector(p)))}
        for n, (b, p) in sockets.items()
    },
    "emissive": {
        "material": "amber-core",
        "color": "#FF9126",
        "intensity": 2,
        "nodes": ["socket-eye"],
    },
    "materialSlots": {
        m: {
            "set": None,
            "factorOnly": True,
            **({"emissive": True} if m == "amber-core" else {}),
        }
        for m in ("copper", "aged-brass", "dark-iron", "amber-core")
    },
    "cull": {
        "center": xyz(center),
        "radius": float(np.linalg.norm(hi - center)) + 0.03,
    },
    "budget": {
        "tris": tris,
        "materials": len(g["materials"]),
        "bones": len(names),
        "influences": influences,
    },
}
(OUT / (ID + ".manifest.json")).write_text(json.dumps(manifest, indent=2) + "\n")
for p in (glb, OUT / (ID + ".manifest.json")):
    shutil.copy2(p, PUBLIC / p.name)
print(
    "DONE",
    json.dumps(
        {
            "triangles": tris,
            "bones": len(names),
            "materials": len(g["materials"]),
            "clips": samples,
        }
    ),
    flush=True,
)
