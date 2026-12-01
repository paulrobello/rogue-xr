import bpy, bmesh, sys, argparse, time, json, hashlib, math
from pathlib import Path
from mathutils import Vector

p = argparse.ArgumentParser()
p.add_argument("--source", required=True)
p.add_argument("--low", required=True)
p.add_argument("--out", required=True)
p.add_argument("--device", choices=["CPU", "GPU"], required=True)
a = p.parse_args(sys.argv[sys.argv.index("--") + 1 :])
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
start = time.time()
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=a.source)
high = [o for o in bpy.context.scene.objects if o.type == "MESH"]
assert len(high) == 1
h = high[0]
bpy.context.view_layer.objects.active = h
h.select_set(True)
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
coords = [h.matrix_world @ Vector(c) for c in h.bound_box]
lo = Vector([min(v[i] for v in coords) for i in range(3)])
hi = Vector([max(v[i] for v in coords) for i in range(3)])
s = 1.55 / (hi.z - lo.z)
h.scale = (s,) * 3
h.location = (-(lo.x + hi.x) * s / 2, -(lo.y + hi.y) * s / 2, -lo.z * s)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
h.name = "HighSource"
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.import_scene.gltf(filepath=a.low)
low = [o for o in bpy.context.scene.objects if o.type == "MESH" and o != h]
assert len(low) == 1
l = low[0]
l.name = "ClockmakerMesh"
bpy.context.view_layer.objects.active = l
bpy.ops.object.select_all(action="DESELECT")
l.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# Finalize the exact triangles before calculating tangent space.
mod = l.modifiers.new("FinalTriangulation", "TRIANGULATE")
bpy.ops.object.modifier_apply(modifier=mod.name)
assert len(l.data.polygons) == 7000, len(l.data.polygons)
assert l.data.uv_layers.active
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 1
scene.cycles.device = a.device
if a.device == "GPU":
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    print("DEVICES", [(d.name, d.type) for d in prefs.devices], flush=True)
    for d in prefs.devices:
        d.use = d.type == "METAL"
    assert any(d.use for d in prefs.devices)
img = bpy.data.images.new("ClockmakerNormal", width=1024, height=1024, alpha=False)
img.colorspace_settings.name = "Non-Color"
for mat in l.data.materials:
    nodes = mat.node_tree.nodes
    node = nodes.new("ShaderNodeTexImage")
    node.name = "BakedNormalTarget"
    node.image = img
    nodes.active = node
bpy.ops.object.select_all(action="DESELECT")
h.select_set(True)
l.select_set(True)
bpy.context.view_layer.objects.active = l
scene.render.bake.use_selected_to_active = True
scene.render.bake.cage_extrusion = 0.003
scene.render.bake.max_ray_distance = 0.01
scene.render.bake.margin = 8
print("BAKE START", flush=True)
bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
print("BAKE END", time.time() - start, flush=True)
img.filepath_raw = str(out / "normal.png")
img.file_format = "PNG"
img.save()
img.pack()
for mat in l.data.materials:
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    tex = nodes["BakedNormalTarget"]
    n = nodes.new("ShaderNodeNormalMap")
    n.inputs["Strength"].default_value = 0.5
    links.new(tex.outputs["Color"], n.inputs["Color"])
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    links.new(n.outputs["Normal"], shader.inputs["Normal"])
# Keep the editable high source, but export only the identity root and receiver.
bpy.data.objects.remove(h, do_unlink=True)
bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
root = bpy.data.objects.new("ClockmakerStatue", None)
scene.collection.objects.link(root)
l.parent = root
bpy.ops.object.select_all(action="DESELECT")
root.select_set(True)
l.select_set(True)
bpy.context.view_layer.objects.active = l
bpy.ops.wm.save_as_mainfile(filepath=str(out / "clockmaker-statue.blend"))
bpy.ops.export_scene.gltf(
    filepath=str(out / "clockmaker-statue.glb"),
    export_format="GLB",
    use_selection=True,
    export_animations=False,
    export_tangents=True,
)
print("EXPORT END", flush=True)
# Inspect the saved export independently in a cleared scene.
for existing in list(bpy.data.objects):
    bpy.data.objects.remove(existing, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=str(out / "clockmaker-statue.glb"))
objs = list(bpy.context.scene.objects)
meshes = [o for o in objs if o.type == "MESH"]
assert len(meshes) == 1
obj = meshes[0]
bm = bmesh.new()
bm.from_mesh(obj.data)
split_nonmanifold = sum(not e.is_manifold for e in bm.edges)
bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
nonmanifold = sum(not e.is_manifold for e in bm.edges)
welded_vertices = len(bm.verts)
bm.free()
coords = [obj.matrix_world @ v.co for v in obj.data.vertices]
bounds = [[min(v[i] for v in coords), max(v[i] for v in coords)] for i in range(3)]
report = {
    "source_sha256": hashlib.sha256(Path(a.source).read_bytes()).hexdigest(),
    "low_sha256": hashlib.sha256(Path(a.low).read_bytes()).hexdigest(),
    "output_sha256": hashlib.sha256(
        (out / "clockmaker-statue.glb").read_bytes()
    ).hexdigest(),
    "blender": bpy.app.version_string,
    "device": a.device,
    "triangles": len(obj.data.polygons),
    "vertices": len(obj.data.vertices),
    "nonmanifold_edges_after_position_weld": nonmanifold,
    "nonmanifold_edges_before_position_weld": split_nonmanifold,
    "welded_vertices": welded_vertices,
    "bounds": bounds,
    "objects": [(o.name, o.type) for o in objs],
    "images": [
        (i.name, list(i.size), i.packed_file is not None)
        for i in bpy.data.images
        if i.users
    ],
    "elapsed_seconds": time.time() - start,
    "cage_extrusion": 0.003,
    "max_ray_distance": 0.01,
    "normal_strength": 0.5,
}
(out / "report.json").write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(report), flush=True)
