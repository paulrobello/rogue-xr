"""Render the Auditor's staged GLB and verify contacts on the reimported skin."""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

stage = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
asset = stage / "null-crown-auditor.glb"
(stage / "renders").mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(asset), disable_bone_shape=True)
scene = bpy.context.scene
arm = next(o for o in scene.objects if o.type == "ARMATURE")
mesh = next(o for o in scene.objects if o.type == "MESH")
scene.render.engine = "BLENDER_EEVEE"
scene.eevee.taa_render_samples = 24
scene.render.resolution_x = scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.world = bpy.data.worlds.new("Umber")
scene.world.color = (0.073, 0.046, 0.028)


def aim(obj: bpy.types.Object, loc: tuple, target: tuple) -> None:
    obj.location = loc
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


for name, loc, power, size in [
    ("Key", (2.4, 3, 4), 530, 2.4),
    ("Fill", (-3, 2, 2), 230, 3),
    ("Rim", (-1, -2, 3), 550, 2),
]:
    light = bpy.data.lights.new(name, "AREA")
    light.energy = power
    light.shape = "DISK"
    light.size = size
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    aim(obj, loc, (0, 0, 0.75))

camera = bpy.data.cameras.new("Auditor")
cam = bpy.data.objects.new(camera.name, camera)
scene.collection.objects.link(cam)
scene.camera = cam
camera.type = "ORTHO"
camera.ortho_scale = 2.04
aim(cam, (0, 4.7, 1.51), (0, 0, 0.764))
frames = {}


def connected_assemblies(coords: list[Vector]) -> int:
    """Join split glTF seams and intersecting solid castings in the evaluated pose."""
    faces = [tuple(f.vertices) for f in mesh.data.polygons]
    trees = list(range(len(coords)))

    def root(i: int) -> int:
        while trees[i] != i:
            trees[i] = trees[trees[i]]
            i = trees[i]
        return i

    seams = {}
    for i, p in enumerate(coords):
        same = seams.setdefault(tuple(p), i)
        trees[i] = same
    for a, b, c in faces:
        trees[root(b)] = root(a)
        trees[root(c)] = root(a)
    bvh = BVHTree.FromPolygons(coords, faces, all_triangles=True)
    for i, j in bvh.overlap(bvh):
        if i < j:
            trees[root(faces[i][0])] = root(faces[j][0])
    return len({root(i) for i in range(len(coords))})


def render(clip: str, sec: float, name: str = "") -> None:
    arm.animation_data.action = bpy.data.actions[clip]
    frame = sec * scene.render.fps
    scene.frame_set(int(frame), subframe=frame - int(frame))
    bpy.context.view_layer.update()
    evaluated = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    coords = [evaluated.matrix_world @ v.co for v in evaluated.data.vertices]
    components = connected_assemblies(coords)
    assert components == 1, (clip, sec, components)
    floor = min(p.z for p in coords)
    assert floor > -0.0001, (clip, floor)
    if clip == "action-levy" and sec == 0.6:
        assert abs(floor) < 0.0001
    file = f"renders/{name or clip}.png"
    frames[file] = {
        "clip": clip,
        "seconds": sec,
        "frame": frame,
        "minZ": round(floor, 6),
        "connectedAssemblies": components,
        "camera": list(cam.location),
        "scale": camera.ortho_scale,
    }
    scene.render.filepath = str(stage / file)
    bpy.ops.render.render(write_still=True)


render("idle", 1.25)
for move in ("levy", "reconcile", "tally"):
    render("intent-" + move, 0.6)
render("action-levy", 0.6, "action-levy-impact")
render("action-levy", 0.75)
aim(cam, (-3.35, 4.3, 1.84), (0, 0, 0.76))
render("idle", 1.25, "three-quarter")
aim(cam, (3.35, -4.3, 1.84), (0, 0, 0.76))
render("idle", 1.25, "rear")
report = {
    "glbSha256": hashlib.sha256(asset.read_bytes()).hexdigest(),
    "fps": scene.render.fps,
    "engine": scene.render.engine,
    "frames": frames,
}
(stage / "pose-frames.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
