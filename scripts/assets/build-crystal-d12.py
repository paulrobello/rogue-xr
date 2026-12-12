"""Build the image-free crystal d12 from its shared runtime hull.

Run in headless Blender with factory startup. The default EEVEE sheet shows
all twelve faces of the reimported GLB. Pass -- --skip-preview for CPU checks.
"""

import hashlib
import json
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets-source/dice/crystal-d12"
STAGE = SOURCE / "staging"
RUNTIME = ROOT / "public/assets/dice/crystal-d12"
for directory in (SOURCE / "blend", STAGE, RUNTIME):
    directory.mkdir(parents=True, exist_ok=True)
DATA = json.loads((ROOT / "src/dice/crystal-d12.json").read_text())
FACES = [{"index": i, "value": i + 1, "normal": f["normal"]} for i, f in enumerate(DATA["faces"])]


def blender_vec(p: list[float]) -> Vector:
    return Vector((p[0], -p[2], p[1]))


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value, indent=2) + "\n")


def material(name: str, roughness: float, metallic: float) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    tree = mat.node_tree
    bsdf = tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
    paint = tree.nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "Enamel"
    tree.links.new(paint.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


scene = bpy.context.scene
scene.name = "crystal-d12-scene"
bpy.context.collection.name = "crystal-d12"
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
body = material("crystal-body", 0.33, 0.38)
marks = material("crystal-marks", 0.42, 0.12)
emission = (1.0, 0.405, 0.045)
marks_bsdf = marks.node_tree.nodes.get("Principled BSDF")
marks_bsdf.inputs["Emission Color"].default_value = (*emission, 1)
marks_bsdf.inputs["Emission Strength"].default_value = 1.0

RGB = tuple[float, float, float]
vertices: list[tuple[float, ...]] = []
polygons: list[tuple[int, ...]] = []
assignments: list[int] = []
colors: list[RGB] = []
indices: dict[tuple[float, ...], int] = {}


def polygon(points: list[Vector], paint: list[RGB], slot: int = 0) -> None:
    ids = []
    for p in points:
        key = tuple(p)
        if key not in indices:
            indices[key] = len(vertices)
            vertices.append(key)
        ids.append(indices[key])
    polygons.append(tuple(ids))
    assignments.append(slot)
    colors.extend(paint)


# Original outlines on a 100-unit cap height. Four coordinates give a quadratic
# control and endpoint. Counters are separate contours with opposite winding.
# fmt: off
glyphs = {
    '0': [[(0,100),(34,100,34,50),(34,0,0,0),(-34,0,-34,50),(-34,100,0,100)],
          [(0,81),(-13,81,-13,50),(-13,19,0,19),(13,19,13,50),(13,81,0,81)]],
    '1': [[(-27,79),(4,100),(15,100),(15,17),(27,14),(29,0),(-25,0),(-23,14),(-8,17),(-8,71),(-24,63)]],
    '2': [[(-34,78),(-23,100,1,100),(32,100,32,74),(32,54,11,36),(-7,19),(19,20),(32,26),(30,0),
           (-33,0),(-33,15),(0,50,5,56),(21,81,0,81),(-10,81,-20,66)]],
    '3': [[(-33,83),(-22,100,2,100),(32,100,32,76),(32,61,16,53),(35,49,35,31),
           (35,0,-3,0),(-25,0,-36,18),(-22,30),(-13,18,-2,18),(13,18,13,31),
           (13,44,-13,43),(-13,59),(10,59,10,73),(10,82,-2,82),(-12,82,-21,72)]],
    '4': [[(3,100),(25,100),(25,41),(38,41),(36,24),(25,23),(25,0),(4,0),(4,23),
           (-38,24),(-38,39)], [(-17,41),(4,41),(4,73)]],
    '5': [[(-26,100),(32,100),(28,80),(-9,80),(-11,62),(35,67,35,33),(35,0,-2,0),
           (-24,0,-36,18),(-22,31),(-12,18,-2,18),(13,18,13,33),(13,52,-30,42)]],
    '6': [[(21,100),(25,83),(-4,77,-11,57),(0,65,12,63),(35,60,35,34),(35,0,0,0),
           (-35,0,-35,40),(-35,88,21,100)],[(0,46),(-14,46,-14,33),(-14,18,0,18),
           (14,18,14,33),(14,46,0,46)]],
    '7': [[(-34,100),(35,100),(35,84),(6,34,2,0),(-23,0),(-19,33,10,79),(-18,79),(-35,72)]],
    '8': [[(0,100),(33,100,33,75),(33,62,19,53),(36,45,36,29),(36,0,0,0),
           (-36,0,-36,29),(-36,45,-19,53),(-33,62,-33,75),(-33,100,0,100)],
          [(0,83),(-12,83,-12,73),(-12,62,0,60),(12,62,12,73),(12,83,0,83)],
          [(0,44),(-14,42,-14,30),(-14,17,0,17),(14,17,14,30),(14,42,0,44)]],
}
# fmt: on
glyphs["9"] = [
    [tuple(-v if k % 2 == 0 else 100 - v for k, v in enumerate(cmd)) for cmd in loop] for loop in glyphs["6"]
]


def outline(commands: list[tuple[int, ...]]) -> list[Vector]:
    pts = []
    for cmd in commands:
        if len(cmd) == 2:
            pts.append(Vector(cmd))
        else:
            start, ctrl, end = pts[-1], Vector(cmd[:2]), Vector(cmd[2:])
            for step in range(1, 6):
                t = step / 5
                pts.append(start * (1 - t) ** 2 + ctrl * (2 * t * (1 - t)) + end * t * t)
    return pts[:-1] if pts[-1] == pts[0] else pts


def lettering(digit: str, offset: float, width: float, height: float, baseline: float) -> None:
    loops = [outline(loop) for loop in glyphs[digit]]
    points = [v for loop in loops for v in loop]
    positions = [
        centre
        - normal * 0.00016
        + xaxis * (offset + v.x * width / 100)
        + yaxis * (baseline + v.y * height / 100)
        for v in points
    ]
    for i, a in enumerate(inner):
        edge = inner[(i + 1) % 5] - a
        assert min(edge.cross(v - a).dot(normal) for v in positions) > 0, (text, digit, i)
    area = 0
    for a, b, c in tessellate_polygon(loops):
        cross = (points[b] - points[a]).cross(points[c] - points[a])
        assert abs(cross) > 1e-6
        area += abs(cross)
        order = (a, b, c) if cross > 0 else (a, c, b)
        polygon(
            [positions[k] for k in order],
            [(1.0, 0.30 + points[k].y * 0.0035, 0.038 + points[k].y * 0.001) for k in order],
            1,
        )
    expected = sum(p.cross(loop[(k + 1) % len(loop)]) for loop in loops for k, p in enumerate(loop))
    assert abs(area - abs(expected)) < 0.01, (digit, area, expected)


for index, face in enumerate(DATA["faces"]):
    outer = [blender_vec(DATA["vertices"][i]) for i in face["vertices"]]
    normal = blender_vec(face["normal"]).normalized()
    centre = sum(outer, Vector()) / 5
    yaxis = (outer[0] - centre).normalized()
    xaxis = yaxis.cross(normal).normalized()
    lip, rail, seat, inner = [
        [centre + (v - centre) * r - normal * depth for v in outer]
        for r, depth in ((0.97, 0.00004), (0.939, 0.00049), (0.916, 0.00054), (0.814, 0.00036))
    ]
    brass = [
        (0.74, 0.41, 0.115),
        (1.0, 0.75, 0.32),
        (0.45, 0.21, 0.054),
        (0.98, 0.62, 0.185),
        (0.70, 0.39, 0.095),
    ]
    blue = [
        (0.034, 0.105, 0.39),
        (0.015, 0.046, 0.195),
        (0.032, 0.097, 0.36),
        (0.05, 0.152, 0.52),
        (0.021, 0.057, 0.245),
    ]
    for i in range(5):
        j = (i + 1) % 5
        glint, shade = brass[i], brass[j]
        polygon([outer[i], outer[j], lip[j], lip[i]], [glint, shade, shade, glint])
        polygon([lip[i], lip[j], rail[j], rail[i]], [shade, glint, (0.215, 0.095, 0.02), (0.43, 0.19, 0.04)])
        mid = (seat[i] + seat[j]) * 0.5 + normal * 0.00017
        for tri in ((rail[i], rail[j], mid), (rail[i], mid, seat[i]), (mid, rail[j], seat[j])):
            polygon(tri, [(0.037, 0.015, 0.004)] * 3)
        polygon([seat[i], mid, inner[i]], [blue[i], blue[j], (0.011, 0.026, 0.12)])
        polygon([mid, seat[j], inner[j]], [blue[i], blue[j], (0.04, 0.088, 0.36)])
        polygon([inner[i], mid, inner[j]], [blue[j], (0.075, 0.201, 0.56), blue[i]])
        polygon(
            [inner[i], inner[j], centre - normal * 0.00036],
            [tuple(c * 0.56 for c in blue[i]), tuple(c * 0.56 for c in blue[j]), (0.004, 0.012, 0.062)],
        )
    text = str(index + 1)
    if len(text) == 2:
        lettering("1", -0.00565, 0.0141, 0.0166, -0.0095)
        lettering(text[1], 0.00445, 0.0149, 0.0166, -0.0095)
    elif text in ("6", "9"):
        lettering(text, 0, 0.019, 0.0176, -0.0073)
        polygon(
            [
                centre - normal * 0.00016 + xaxis * x * 0.001 + yaxis * y * 0.001
                for x, y in [
                    (-4.9, -9.85),
                    (-3.45, -10.9),
                    (3.45, -10.9),
                    (4.9, -9.85),
                    (3.45, -8.95),
                    (-3.45, -8.95),
                ]
            ],
            [(1.0, 0.45, 0.08)] * 6,
            1,
        )
    else:
        lettering(text, 0, 0.0192, 0.0188, -0.0097)

mesh = bpy.data.meshes.new("crystal-d12-mesh")
mesh.from_pydata(vertices, [], polygons)
mesh.update()
obj = bpy.data.objects.new("crystal-d12", mesh)
bpy.context.collection.objects.link(obj)
mesh.materials.append(body)
mesh.materials.append(marks)
for poly, slot in zip(mesh.polygons, assignments):
    poly.material_index = slot
paint = mesh.color_attributes.new(name="Enamel", type="FLOAT_COLOR", domain="CORNER")
for item, rgb in zip(paint.data, colors, strict=True):
    item.color = (*rgb, 1.0)
uv = mesh.uv_layers.new(name="UVMap")
for item in uv.data:
    item.uv = (0.5, 0.5)
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / "blend/crystal-d12.low.blend"))
# No map bake or separate high detail is necessary for this factor-only asset.
bpy.ops.export_scene.gltf(
    filepath=str(STAGE / "crystal-d12.glb"),
    export_format="GLB",
    use_selection=True,
    use_active_scene=True,
    export_vertex_color="ACTIVE",
    export_texcoords=True,
    export_normals=True,
    export_image_format="NONE",
    export_cameras=False,
    export_lights=False,
    export_skins=False,
    export_animations=False,
    export_extras=False,
    export_yup=True,
)

# Attach the exact gameplay face table as GLB node extras.
path = STAGE / "crystal-d12.glb"
data = path.read_bytes()
jlen = struct.unpack_from("<I", data, 12)[0]
gltf = json.loads(data[20 : 20 + jlen])
binlen = struct.unpack_from("<I", data, 20 + jlen)[0]
binary = data[28 + jlen : 28 + jlen + binlen]
node = next(n for n in gltf["nodes"] if n.get("name") == "crystal-d12")
node["extras"] = {"die": {"faces": FACES}}
js = json.dumps(gltf, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
binary += b"\0" * (-len(binary) % 4)
path.write_bytes(
    struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(binary))
    + struct.pack("<II", len(js), 0x4E4F534A)
    + js
    + struct.pack("<II", len(binary), 0x004E4942)
    + binary
)
assert len(gltf["materials"]) == 2 and len(gltf["meshes"][0]["primitives"]) == 2
assert not gltf.get("images") and all(
    "TEXCOORD_0" in p["attributes"] for p in gltf["meshes"][0]["primitives"]
)
assert all(not m.get("doubleSided", False) for m in gltf["materials"])
tris = sum(gltf["accessors"][p["indices"]]["count"] // 3 for p in gltf["meshes"][0]["primitives"])
print("Triangles:", tris)
assert tris <= 1500
bounds = {
    "min": [min(v[i] for v in DATA["vertices"]) for i in range(3)],
    "max": [max(v[i] for v in DATA["vertices"]) for i in range(3)],
}
manifest = {
    "id": "crystal-d12",
    "version": 1,
    "kind": "d12",
    "glb": "crystal-d12.glb",
    "node": "crystal-d12",
    "frame": {
        "units": "m",
        "up": "+Y",
        "origin": "die centre",
        "convention": "src/dice/crystal-d12.json die-local frame",
        "uv": "TEXCOORD_0 reserved; marks are geometry",
    },
    "collider": {
        "shape": "convexHull",
        "circumradius": DATA["circumradius"],
        "source": "src/dice/crystal-d12.json",
    },
    "bounds": bounds,
    "faces": FACES,
    "materialSlots": {
        "crystal-body": {
            "role": "body",
            "factorOnly": True,
            "roughness": 0.33,
            "metalness": 0.38,
            "envMapScale": 0.65,
        },
        "crystal-marks": {
            "role": "face",
            "factorOnly": True,
            "roughness": 0.42,
            "metalness": 0.12,
            "emissiveFactor": list(emission),
        },
    },
    "budget": {"tris": tris, "materials": 2, "texturesProduced": 0, "texturesSampled": []},
}
write_json(STAGE / "crystal-d12.manifest.json", manifest)
# Import the exact staged bytes, not the source mesh.
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(path))
imported = [o for o in bpy.context.scene.objects if o.type == "MESH"]
imported_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in imported)
assert len(imported) == 1 and imported_tris == tris
assert sorted(m.name.split(".")[0] for m in imported[0].data.materials) == ["crystal-body", "crystal-marks"]
die = imported[0]
assert die.matrix_world == Matrix.Identity(4)
assert len(die.data.uv_layers) == 1 and len(die.data.color_attributes) == 1
assert len(gltf["nodes"]) == len(gltf["meshes"]) == 1
assert gltf["scenes"][0].get("name") != node["name"]
assert all(
    set(p["attributes"]) == {"POSITION", "NORMAL", "COLOR_0", "TEXCOORD_0"}
    for p in gltf["meshes"][0]["primitives"]
)
assert not gltf.get("textures") and not gltf.get("animations")
assert json.loads(path.read_bytes()[20 : 20 + len(js)])["nodes"][0]["extras"]["die"]["faces"] == FACES
hull = [blender_vec(p) for p in DATA["vertices"]]
points = [v.co for v in die.data.vertices]
planes = [(blender_vec(f["normal"]), hull[f["vertices"][0]]) for f in DATA["faces"]]
hull_error = max(min((p - v).length for p in points) for v in hull)
plane_error = max(n.dot(v - p) for n, p in planes for v in points)
assert hull_error < 1e-7 and plane_error < 1e-7
face_counts = [0] * 12
for poly in die.data.polygons:
    assert poly.area > 0 and poly.normal.dot(poly.center) > 0
    if die.data.materials[poly.material_index].name.startswith("crystal-marks"):
        matching = [
            i
            for i, (n, p) in enumerate(planes)
            if poly.normal.dot(n) > 0.9999 and abs((p - poly.center).dot(n) - 0.00016) < 1e-7
        ]
        assert len(matching) == 1, (poly.index, matching)
        face_counts[matching[0]] += 1
assert min(face_counts) > 0
painted = [item.color for item in die.data.color_attributes[0].data]
assert any(b > 0.25 and r < 0.1 for r, g, b, a in painted)
assert any(r > 0.9 and g > 0.65 and b < 0.35 for r, g, b, a in painted)

report = {
    "maxHullVertexErrorM": hull_error,
    "maxPlaneExcessM": plane_error,
    "markTrianglesPerFace": face_counts,
    "glb_sha256": sha(path),
    "glb_bytes": path.stat().st_size,
    "triangles": tris,
    "materials": ["crystal-body", "crystal-marks"],
    "bounds": bounds,
    "errors": [],
    "pass": True,
    "blender_reimport": {
        "objects": 1,
        "meshes": 1,
        "triangles": imported_tris,
        "materials": ["crystal-body", "crystal-marks"],
    },
}
write_json(STAGE / "reimport.json", report)
write_json(
    STAGE / "report.json",
    {
        "pieceId": "crystal-d12",
        "blender": bpy.app.version_string,
        "reimport": report,
        "modeling": "Cut sapphire enamel in a brass setting. Custom amber numeral outlines with underlined 6 and 9.",
        "bake": "none; image-free corner colors and emissive factors",
        "lods": "LOD0 only",
    },
)
for filename in ("crystal-d12.glb", "crystal-d12.manifest.json"):
    (RUNTIME / filename).write_bytes((STAGE / filename).read_bytes())
files = [
    RUNTIME / "crystal-d12.glb",
    RUNTIME / "crystal-d12.manifest.json",
    SOURCE / "blend/crystal-d12.low.blend",
    STAGE / "report.json",
    STAGE / "reimport.json",
]


def render_preview(output: Path) -> None:
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 1200, 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.filepath = str(output)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.036, 0.026, 0.021, 1)
    bpy.ops.object.camera_add(location=(0, 0, 0.42))
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 0.265
    scene.camera.data.clip_start = 0.001
    for location, power, size, tint in [
        ((-0.20, 0.22, 0.29), 5.0, 0.16, (1, 0.84, 0.65)),
        ((0.22, -0.08, 0.17), 2.1, 0.19, (1, 0.96, 0.9)),
        ((0.04, 0.22, -0.03), 3.1, 0.07, (1, 0.72, 0.35)),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.rotation_euler = (-light.location).to_track_quat("-Z", "Y").to_euler()
        light.data.energy, light.data.size, light.data.color = power, size, tint
        light.data.specular_factor = 0.08 if location[2] < 0 else 0.65
    for i, (n, vertex) in enumerate(planes):
        copy = die.copy()
        scene.collection.objects.link(copy)
        up = (vertex - n * vertex.dot(n)).normalized()
        basis = Matrix((up.cross(n), up, n))
        copy.matrix_world = (
            Matrix.Translation(((i % 4 - 1.5) * 0.066, (1 - i // 4) * 0.066, 0))
            @ Matrix.Rotation(-0.18, 4, "Y")
            @ Matrix.Rotation(0.22, 4, "X")
            @ basis.to_4x4()
        )
    die.hide_render = True
    bpy.ops.render.render(write_still=True)


preview = STAGE / "crystal-d12.preview.png"
if "--skip-preview" not in sys.argv:
    render_preview(preview)
    files.append(preview)

provenance = {
    "pieceId": "crystal-d12",
    "version": 1,
    "route": "original scripted Blender geometry, no external assets",
    "generator": {"path": "scripts/assets/build-crystal-d12.py", "sha256": sha(Path(__file__))},
    "authoringAgent": {"harness": "codex subagent", "model": "gpt-6.3-astra", "effort": "high"},
    "blender": bpy.app.version_string,
    "license": "Original work authored for the project; no third-party asset inputs.",
    "sourceContract": {
        "path": "src/dice/crystal-d12.json",
        "sha256": sha(ROOT / "src/dice/crystal-d12.json"),
    },
    "derivedFiles": [
        {"path": str(p.relative_to(ROOT)), "sha256": sha(p), "bytes": p.stat().st_size} for p in files
    ],
    "budgets": manifest["budget"],
    "validation": {
        "pass": True,
        "scope": "Blender reimport and structural checks; runtime and owner review remain pending",
    },
    "approvals": [
        {"gate": g, "status": "pending"}
        for g in ("technical", "creative", "rights", "owner", "independent visual score")
    ],
}
provenance["reviewEvidence"] = [r for r in provenance["derivedFiles"] if r["path"].endswith(".preview.png")]
write_json(SOURCE / "provenance.json", provenance)
print("CRYSTAL_D12", json.dumps(report))
