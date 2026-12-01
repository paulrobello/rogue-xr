"""Build the staged clockmaker statue from its immutable Tripo GLB source."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Vector

args = argparse.ArgumentParser()
args.add_argument('--source', required=True)
args.add_argument('--out', required=True)
a = args.parse_args(sys.argv[sys.argv.index('--') + 1:])
source = Path(a.source).resolve()
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
assert len(objects) == 1
obj = objects[0]
obj.name = 'ClockmakerStatueMesh'
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
# The provider's front points along Blender +X. Blender -Y exports as glTF +Z.
obj.rotation_mode = 'XYZ'
obj.rotation_euler[2] = -math.pi / 2
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
coords = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
lo = Vector([min(v[i] for v in coords) for i in range(3)])
hi = Vector([max(v[i] for v in coords) for i in range(3)])
scale = 1.55 / (hi.z - lo.z)
obj.scale = (scale,) * 3
obj.location = (-(lo.x + hi.x) * scale / 2, -(lo.y + hi.y) * scale / 2, -lo.z * scale)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for image in bpy.data.images:
    if image.source == 'FILE' and image.size[0] > 1024:
        image.scale(1024, 1024)
        if image.name.startswith('Color_'):
            pixels = np.empty(len(image.pixels), dtype=np.float32)
            image.pixels.foreach_get(pixels)
            pixels = pixels.reshape((-1, 4))
            pixels[:, :3] *= (0.70, 0.65, 0.54)
            image.pixels.foreach_set(pixels.ravel())
        image.pack()
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'clockmaker-high.blend'))
modifier = obj.modifiers.new('ClockmakerReduction', 'DECIMATE')
modifier.ratio = 8150 / sum(len(p.vertices) - 2 for p in obj.data.polygons)
bpy.ops.object.modifier_apply(modifier=modifier.name)
obj.data.normals_split_custom_set([(0.0, 0.0, 0.0)] * len(obj.data.loops))
for material in obj.data.materials:
    principled = next((n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if principled:
        for link in list(principled.inputs['Normal'].links):
            material.node_tree.links.remove(link)
# Decimation can move boundary vertices slightly; restore exact ground and scale.
coords = [v.co for v in obj.data.vertices]
lo = Vector([min(v[i] for v in coords) for i in range(3)])
hi = Vector([max(v[i] for v in coords) for i in range(3)])
correction = 1.55 / (hi.z - lo.z)
for vertex in obj.data.vertices:
    vertex.co = (vertex.co - Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))) * correction
obj.data.update()
# Replace the distorted lower provider pedestal with an octagonal stone plinth.
mesh = bmesh.new()
mesh.from_mesh(obj.data)
bmesh.ops.bisect_plane(mesh, geom=list(mesh.verts) + list(mesh.edges) + list(mesh.faces),
                       plane_co=(0, 0, 0.405), plane_no=(0, 0, 1), clear_inner=True)
mesh.to_mesh(obj.data)
mesh.free()
obj.data.update()
profile = [(0.0, 0.270), (0.025, 0.270), (0.045, 0.248), (0.060, 0.248),
           (0.070, 0.238), (0.320, 0.238), (0.330, 0.248), (0.350, 0.248),
           (0.365, 0.270), (0.382, 0.270), (0.390, 0.250), (0.397, 0.250),
           (0.405, 0.225)]
verts = [(r * math.cos(2 * math.pi * i / 8 + math.pi / 8),
          r * math.sin(2 * math.pi * i / 8 + math.pi / 8), z)
         for z, r in profile for i in range(8)]
faces = [tuple(reversed(range(8)))]
for ring in range(len(profile) - 1):
    for i in range(8):
        j = (i + 1) % 8
        faces.append((ring * 8 + i, ring * 8 + j, (ring + 1) * 8 + j, (ring + 1) * 8 + i))
faces.append(tuple((len(profile) - 1) * 8 + i for i in range(8)))
base_mesh = bpy.data.meshes.new('ClockmakerStonePedestalMesh')
base_mesh.from_pydata(verts, [], faces)
base_mesh.update()
base = bpy.data.objects.new('ClockmakerStonePedestal', base_mesh)
bpy.context.collection.objects.link(base)
stone = bpy.data.materials.new('ClockmakerStone')
stone.diffuse_color = (0.12, 0.085, 0.067, 1.0)
stone.use_nodes = True
shader = stone.node_tree.nodes.get('Principled BSDF')
shader.inputs['Base Color'].default_value = stone.diffuse_color
shader.inputs['Roughness'].default_value = 0.82
base.data.materials.append(stone)
# Assign warm metal only on the visible wheel, whose silhouette lies in a vertical plane.
brass = bpy.data.materials.new('ClockmakerWornBrass')
brass.use_nodes = True
brass.diffuse_color = (0.42, 0.25, 0.09, 1.0)
shader = brass.node_tree.nodes.get('Principled BSDF')
shader.inputs['Base Color'].default_value = brass.diffuse_color
shader.inputs['Metallic'].default_value = 0.65
shader.inputs['Roughness'].default_value = 0.58
obj.data.materials.append(brass)
base.data.materials.append(brass)
for band in (3, 9):
    for i in range(8):
        base.data.polygons[1 + band * 8 + i].material_index = 1
for polygon in obj.data.polygons:
    c = polygon.center
    x, y, z = c.x - 0.035, c.y, c.z - 1.16
    radius = math.hypot(x, z)
    ring = 0.073 < radius < 0.108
    spokes = radius < 0.075 and (
        abs(x) < 0.010 or abs(z - x * 0.58) < 0.010 or abs(z + x * 0.58) < 0.010
    )
    if -0.22 < y < -0.11 and z > -0.055 and (ring or spokes):
        polygon.material_index = 1
# A small, shallow gear medallion marks the front of the new stone pedestal.
verts2 = []
for y in (-0.232, -0.239):
    for i in range(24):
        angle = 2 * math.pi * i / 24
        r = 0.026 if i % 3 == 1 else 0.021
        verts2.append((r * math.cos(angle), y, 0.205 + r * math.sin(angle)))
faces2 = [tuple(range(24, 48))]
for i in range(24):
    j = (i + 1) % 24
    faces2.append((i, j, 24 + j, 24 + i))
medallion_mesh = bpy.data.meshes.new('ClockmakerMedallionMesh')
medallion_mesh.from_pydata(verts2, [], faces2)
medallion_mesh.update()
medallion = bpy.data.objects.new('ClockmakerMedallion', medallion_mesh)
bpy.context.collection.objects.link(medallion)
medallion.data.materials.append(brass)
root = bpy.data.objects.new('ClockmakerStatue', None)
bpy.context.collection.objects.link(root)
obj.parent = root
base.parent = root
medallion.parent = root
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'clockmaker-low.blend'))
bpy.ops.object.select_all(action='DESELECT')
root.select_set(True)
obj.select_set(True)
base.select_set(True)
medallion.select_set(True)
bpy.context.view_layer.objects.active = root
output = out / 'clockmaker-statue.glb'
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True, export_animations=False)
tris = sum(len(p.vertices) - 2 for o in (obj, base, medallion) for p in o.data.polygons)
coords = [o.matrix_world @ Vector(c) for o in (obj, base, medallion) for c in o.bound_box]
lo = [min(v[i] for v in coords) for i in range(3)]
hi = [max(v[i] for v in coords) for i in range(3)]
report = {
    'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
    'output_sha256': hashlib.sha256(output.read_bytes()).hexdigest(),
    'blender': bpy.app.version_string,
    'triangles': tris,
    'blender_bounds_min': lo,
    'blender_bounds_max': hi,
    'materials': sorted({
        material.name for part in (obj, base, medallion) for material in part.data.materials
    }),
    'source_images': {
        image.name: list(image.size) for image in bpy.data.images if image.source == 'FILE'
    },
    'exported_maps': ['base color', 'metallic-roughness'],
    'warnings': [
        'Original tangent normal map removed after topology reduction; rebake required for normal detail.',
        'Provider pedestal replaced with Blender-authored stone plinth; wheel material uses a geometric mask; in-engine evaluation pending.',
    ],
    'owner_visual_approval': 'pending in-engine',
}
(out / 'conversion-report.json').write_text(json.dumps(report, indent=2) + '\n')
assert tris <= 7100 and abs(lo[2]) < 1e-5 and abs(hi[2] - 1.55) < 1e-5
assert hi[0] - lo[0] <= .62 and hi[1] - lo[1] <= .62
print(json.dumps(report, indent=2))
