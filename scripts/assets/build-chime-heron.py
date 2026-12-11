"""Build the staged Chime Heron review candidate with Blender 5.2."""

from __future__ import annotations
import hashlib, importlib.util, json, math, shutil
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector, Euler, Matrix, Quaternion

ROOT = Path(__file__).resolve().parents[2]
ID = "chime-heron"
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


copper = mat("porcelain", (0.85, 0.80, 0.69), 0.78, 0.34)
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
bone("body", "root", (0, 0, 0.87), (0, 0, 1.08))
ell("body", (0, 0, 0.98), (0.21, 0.15, 0.27), iron, "body", 24, 12)
ell("breastplate", (0, 0.105, 1.01), (0.18, 0.09, 0.22), brass, "body", 24, 12)
ell("core-recess", (0, 0.181, 1.04), (0.082, 0.02, 0.082), iron, "body")
ell("core", (0, 0.201, 1.04), (0.054, 0.014, 0.054), amber, "body")
ring("core-rim", (0, 0.205, 1.04), (0, 1, 0), 0.064, 0.008, brass, "body")
# Each leg is separate from the body so its supporting foot remains on the floor.
for s, side in [(-1, "left"), (1, "right")]:
    hip = (s * 0.13, 0, 0.85)
    knee = (s * 0.14, 0.015, 0.51)
    ankle = (s * 0.15, 0.015, 0.08)
    upper = "leg." + side
    lower = "shin." + side
    bone(upper, "root", hip, knee)
    bone(lower, upper, knee, ankle)
    ell("hip", hip, (0.055, 0.055, 0.055), iron, upper)
    seg("thigh", hip, knee, 0.055, 0.03, brass, upper)
    ell("knee", knee, (0.045, 0.04, 0.045), iron, lower)
    ring("knee-ring", knee, (1, 0, 0), 0.035, 0.006, brass, lower)
    seg("shin", knee, ankle, 0.028, 0.017, brass, lower)
    ell("ankle", ankle, (0.035, 0.035, 0.04), iron, lower)
    for j in range(3):
        a = (s * 0.15, 0.015, 0.035)
        b = (s * (0.15 + (j - 1) * 0.065), 0.16, 0.013)
        seg("toe", a, b, 0.018, 0.006, brass, lower, 8)
    seg(
        "rear-toe",
        (s * 0.15, 0.02, 0.025),
        (s * 0.15, -0.09, 0.012),
        0.015,
        0.004,
        brass,
        lower,
        8,
    )
# Neck curves laterally as well as in depth; the beak points diagonally across the front view.
neck = [
    (0, 0, 1.16),
    (-0.10, 0.00, 1.25),
    (-0.16, 0.01, 1.37),
    (-0.10, 0.03, 1.48),
    (0.02, 0.04, 1.52),
    (0.08, 0.07, 1.59),
]
for i in range(5):
    a, b = neck[i], neck[i + 1]
    n = f"neck.{i}"
    bone(n, "body" if i == 0 else f"neck.{i - 1}", a, b)
    seg("neck-spindle", a, b, 0.038, 0.031, iron, n)
    ell("neck-joint", a, (0.046, 0.046, 0.046), iron, n, 12, 6)
    seg(
        "neck-plate",
        Vector(a).lerp(Vector(b), 0.12),
        Vector(a).lerp(Vector(b), 0.90),
        0.052,
        0.042,
        brass,
        n,
    )
    ring(
        "neck-cuff",
        Vector(a).lerp(Vector(b), 0.14),
        Vector(b) - Vector(a),
        0.049,
        0.006,
        brass,
        n,
    )
bone("head", "neck.4", neck[-1], (0.16, 0.12, 1.60))
ell("head", (0.09, 0.075, 1.59), (0.09, 0.065, 0.06), brass, "head", 20, 10)
seg("beak", (0.14, 0.11, 1.59), (0.38, 0.22, 1.56), 0.042, 0.001, brass, "head", 12)
seg(
    "beak-dark-seam",
    (0.15, 0.13, 1.58),
    (0.365, 0.219, 1.557),
    0.006,
    0.001,
    iron,
    "head",
    8,
)
ell("eye", (0.115, 0.134, 1.61), (0.022, 0.012, 0.019), amber, "head", 12, 6)
for j in range(3):
    seg(
        "crest",
        (0.055 - j * 0.018, 0.03, 1.625),
        (-0.05 - j * 0.035, -0.015, 1.65 - j * 0.017),
        0.014,
        0.001,
        brass,
        "head",
        8,
    )
# Overlapping individually rimmed porcelain plates form readable folded wings.
for s, side in [(-1, "left"), (1, "right")]:
    n = "wing." + side
    bone(n, "body", (s * 0.17, -0.01, 1.12), (s * 0.34, -0.04, 0.82))
    ell("shoulder", (s * 0.19, 0, 1.10), (0.09, 0.11, 0.10), brass, n)
    for row in range(3):
        for j in range(3):
            x = s * (0.22 + 0.075 * j + 0.035 * row)
            z = 1.08 - 0.09 * row - 0.035 * j
            length = 0.20 + 0.035 * row + 0.015 * j
            rim = ell(
                "feather-rim",
                (x, 0.025 - row * 0.014, z),
                (0.065, 0.038, length),
                brass,
                n,
                16,
                8,
            )
            rim.rotation_euler[1] = s * -0.42
            plate = ell(
                "porcelain-feather",
                (x, 0.061 - row * 0.014, z + 0.008),
                (0.052, 0.019, length * 0.91),
                copper,
                n,
                16,
                8,
                (0.85, 0.80, 0.69, 1),
            )
            plate.rotation_euler[1] = s * -0.42
    for j in range(3):
        x = s * (0.235 + 0.078 * j)
        z = 1.10 - 0.035 * j
        ell("sapphire-bezel", (x, 0.078, z), (0.027, 0.013, 0.027), brass, n, 12, 6)
        ell(
            "sapphire",
            (x, 0.09, z),
            (0.018, 0.008, 0.018),
            copper,
            n,
            12,
            6,
            (0.025, 0.075, 0.35, 1),
        )
# Three independently swinging chimes, visible laterally at the left wing.
seg(
    "chime-support",
    (-0.33, -0.045, 0.91),
    (-0.735, -0.045, 0.71),
    0.012,
    0.009,
    brass,
    "wing.left",
    8,
)
for i in range(3):
    x = -0.60 - 0.058 * i
    z = 0.78 - 0.035 * i
    n = f"chime.{i}"
    bone(n, "wing.left", (x, -0.045, z), (x, -0.045, z - 0.18))
    ring("suspension", (x, -0.045, z), (0, 1, 0), 0.022, 0.004, brass, n)
    seg(
        "chime",
        (x, -0.045, z - 0.025),
        (x, -0.045, z - 0.21 - i * 0.025),
        0.025,
        0.025,
        brass,
        n,
        12,
    )
    for dz in (0.045, 0.19):
        ring("chime-band", (x, -0.045, z - dz), (0, 0, 1), 0.026, 0.004, iron, n)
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


ground = min(v.co.z for piece in pieces for v in piece.data.vertices)
for piece in pieces:
    for vertex in piece.data.vertices:
        vertex.co.z = (vertex.co.z - ground) * 0.94
bones = [
    (
        n,
        parent,
        a if n == "root" else Vector((a.x, a.y, (a.z - ground) * 0.94)),
        b if n == "root" else Vector((b.x, b.y, (b.z - ground) * 0.94)),
    )
    for n, parent, a, b in bones
]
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
    "socket-hit": ("body", (0, 0.20, 1.04)),
    "socket-eye": ("head", (0.115, 0.134, 1.61)),
    "socket-weapon": ("head", (0.38, 0.22, 1.56)),
}
nodes = []
for name, (parent, point) in sockets.items():
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.parent = arm
    o.parent_type = "BONE"
    o.parent_bone = parent
    bpy.context.view_layer.update()
    o.matrix_world = Matrix.Translation(
        Vector((point[0], point[1], (point[2] - ground) * 0.94))
    )
    nodes.append(o)
MOVES = ("bell-guard", "beak-lunge", "chime-peal")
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
    guard = lunge = peal = hit = dead = breath = 0.0
    if name.startswith("intent-"):
        v = smooth(t, [(0, 0), (12, 1), (20, 1)])
        guard = v if name.endswith("bell-guard") else 0
        lunge = -0.35 * v if name.endswith("beak-lunge") else 0
        peal = v if name.endswith("chime-peal") else 0
    elif name.startswith("action-") or name == "attack":
        move = "beak-lunge" if name == "attack" else name[7:]
        v = smooth(t, [(0, 1), (8, 1), (12, 1.5), (21, 0.45), (36, 0)])
        guard = v if move == "bell-guard" else 0
        lunge = (
            smooth(
                t,
                [
                    (0, 0 if name == "attack" else -0.35),
                    (8, -0.35),
                    (12, 1),
                    (21, 0.25),
                    (36, 0),
                ],
            )
            if move == "beak-lunge"
            else 0
        )
        peal = v if move == "chime-peal" else 0
    elif name == "hit":
        hit = smooth(t, [(0, 0), (3, 1), (8, -0.2), (15, 0)])
    elif name == "death":
        dead = smooth(t, [(0, 0), (10, 0.3), (27, 1), (42, 1)])
    elif name == "idle":
        breath = math.sin(t * math.tau / 60)
    result = {}

    def world_rot(n, axis, degrees):
        local_axis = arm.data.bones[n].matrix_local.to_3x3().inverted() @ Vector(axis)
        result[n] = Quaternion(local_axis, math.radians(degrees))

    world_rot("body", (0, 1, 0), 3 * breath + 8 * hit + 10 * dead)
    world_rot("leg.left", (0, 1, 0), 55 * dead)
    world_rot("shin.left", (0, 1, 0), -100 * dead)
    world_rot("leg.right", (0, 1, 0), 60 * guard - 55 * dead)
    world_rot("shin.right", (0, 1, 0), -110 * guard + 100 * dead)
    for side_sign, side in [(-1, "left"), (1, "right")]:
        world_rot(
            "wing." + side, (0, 1, 0), side_sign * (40 * guard - 22 * hit - 15 * peal)
        )
    for i in range(5):
        name = f"neck.{i}"
        basis = arm.data.bones[name].matrix_local.to_3x3().inverted()
        pitch = Quaternion(
            basis @ Vector((1, 0, 0)), math.radians((-26 if i < 3 else 9) * lunge)
        )
        fold = Quaternion(
            basis @ Vector((0, 1, 0)),
            math.radians((22 if i < 3 else -10) * dead + breath),
        )
        result[name] = pitch @ fold
    world_rot("head", (0, 1, 0), 18 * dead)
    if lunge > 0:
        parent_rotation = Quaternion()
        for parent_name in ["body", *(f"neck.{i}" for i in range(5))]:
            rest = arm.data.bones[parent_name].matrix_local.to_quaternion()
            parent_rotation @= rest @ result[parent_name] @ rest.inverted()
        direction = parent_rotation @ Vector((0.24, 0.11, -0.03))
        yaw = math.atan2(direction.x, direction.y) * min(1.0, lunge)
        rest_head = arm.data.bones["head"].matrix_local.to_quaternion()
        axis = (parent_rotation @ rest_head).inverted() @ Vector((0, 0, 1))
        result["head"] = Quaternion(axis, yaw) @ result["head"]
    for i in range(3):
        swing = math.sin((t / 36) * math.tau * 2 - i * 0.65) * peal * 38
        world_rot(f"chime.{i}", (0, 1, 0), swing)
    return result, dead, lunge


# Reimported floor contacts, measured at the authored 30 frames per second.
CONTACT_CORRECTIONS = {
    "intent-bell-guard": {1: 0.001017, 2: 0.002368, 3: 0.000413},
    "action-bell-guard": {
        30: 0.000297,
        31: 0.001954,
        32: 0.002386,
        33: 0.001954,
        34: 0.001112,
        35: 0.000332,
    },
    "death": {
        1: 0.000401,
        2: 0.001262,
        3: 0.002019,
        4: 0.002187,
        5: 0.001538,
        6: 0.000140,
    },
}
arm.animation_data_create()
for name, length in DUR.items():
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    arm.animation_data.action = action
    for frame in range(length + 1):
        pose, dead, lunge = values(name, frame)
        for n, _, _, _ in bones:
            pb = arm.pose.bones[n]
            pb.rotation_quaternion = pose.get(n, Matrix.Identity(4).to_quaternion())
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            world_shift = (
                Vector((0, 0, -0.2285 * dead * dead * dead))
                if n in ("body", "leg.left", "leg.right")
                else Vector((0, 0, 0))
            )
            correction = CONTACT_CORRECTIONS.get(name, {}).get(frame, 0)
            if correction:
                correction += 0.00018 if name == "death" else 0.0007
            if (name == "death" and n in ("body", "leg.left", "leg.right")) or (
                name.endswith("bell-guard") and n == "leg.right"
            ):
                world_shift.z += correction
            if n.startswith("neck."):
                world_shift += Vector((0, 0.035 * lunge, 0))
            pb.location = (
                arm.data.bones[n].matrix_local.to_3x3().inverted() @ world_shift
            )
            pb.keyframe_insert(data_path="location", frame=frame)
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
            "impact": (0.35 if m == "chime-peal" else 0.4),
        }
        for m in MOVES
    },
    "sockets": {
        n: {
            "bone": b,
            "parent": b,
            "position": xyz(Vector((p[0], p[1], (p[2] - ground) * 0.94))),
        }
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
        for m in ("porcelain", "aged-brass", "dark-iron", "amber-core")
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
