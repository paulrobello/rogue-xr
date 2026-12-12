"""Render all Foundry revision checks from one re-import. Arguments: GLB, staging directory."""

import hashlib
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :]
asset = Path(args[0])
out = Path(args[1])
out.mkdir(exist_ok=True, parents=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(asset))
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.eevee.taa_render_samples = 24
scene.render.resolution_x = 640
scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (
    0.13,
    0.095,
    0.07,
    1,
)
scene.render.image_settings.file_format = "PNG"


def point(obj: bpy.types.Object, target: tuple) -> None:
    obj.rotation_euler = (
        (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    )


def light(name: str, loc: tuple, power: float, size: float) -> None:
    data = bpy.data.lights.new(name, "AREA")
    data.energy = power
    data.shape = "DISK"
    data.size = size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = loc
    point(obj, (0, 0, 0.75))


light("key", (2, 3, 4), 560, 2.5)
light("fill", (-3, 2, 2), 230, 3)
light("rim", (0, -3, 3), 600, 2)
data = bpy.data.cameras.new("camera")
cam = bpy.data.objects.new("camera", data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0, 4.7, 2.25)
point(cam, (0, 0, 0.85))
data.type = "ORTHO"
data.ortho_scale = 2.9
piece = asset.stem
if piece == "furnace-mite":
    data.ortho_scale = 2.05
    point(cam, (0, 0, 0.60))
frames = {}


def render(action: str, seconds: float, name: str) -> None:
    arm.animation_data.action = next(
        a for a in bpy.data.actions if a.name.split(".")[0] == action
    )
    frame = seconds * scene.render.fps
    scene.frame_set(int(frame), subframe=frame - int(frame))
    bpy.context.view_layer.update()
    path = out / name
    path.parent.mkdir(exist_ok=True, parents=True)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    frames[name] = {"clip": action, "frame": frame, "seconds": seconds}


if piece == "furnace-mite":
    marks = []
    for mat in bpy.data.materials:
        if mat.name.startswith("foundry-mark"):
            mark = mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"]
            for link in list(mark.links):
                mat.node_tree.links.remove(link)
            mark.default_value = (1, 0.880, 0.571, 1)
            marks.append(mark)
    assert marks
    render("idle", 1.25, "renders/idle.png")
    for intent in ("double-spark", "stoke", "clink"):
        render(f"intent-{intent}", 0.6, f"renders/intent-{intent}.png")
    render("attack", 0.75, "renders/attack.png")
    render("attack", 0.6, "renders/attack-impact.png")
    next(
        o for o in scene.objects if o.name.startswith("furnace-mark-extra")
    ).hide_render = True
    for mark in marks:
        mark.default_value = (0.376, 0.019, 0.033, 1)
    render("idle", 1.25, "variant-single/idle.png")
    cam.location = (3.65, 3.65, 1.95)
    point(cam, (0, 0, 0.60))
    render("idle", 1.25, "variant-single/three-quarter.png")
elif piece == "glasswing-scrivener":
    render("idle", 1.25, "renders/idle.png")
    render("intent-proof", 0.6, "renders/intent-proof.png")
    render("intent-cross-out", 0.6, "renders/intent-cross-out.png")
    cam.location = (4.7, 0.3, 1.35)
    data.ortho_scale = 2.3
    point(cam, (0, 0.25, 0.85))
    render("idle", 1.25, "side/idle.png")
    render("intent-proof", 0.6, "side/intent-proof.png")
else:
    raise ValueError(piece)

report = {
    "glbSha256": hashlib.sha256(asset.read_bytes()).hexdigest(),
    "fps": scene.render.fps,
    "engine": scene.render.engine,
    "frames": frames,
    "camera": "Orthographic seated front, with named side or three-quarter views.",
}
(out / "pose-frames.json").write_text(
    json.dumps(report, indent=2) + "\n", encoding="utf-8"
)
