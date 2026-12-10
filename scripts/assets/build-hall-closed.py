"""Build the windowless hall with the existing hall geometry and bake pipeline.

Blender -b --factory-startup --python-exit-code 1 -P scripts/assets/build-hall-closed.py -- \\
    --room hall --samples 256 --device GPU --no-renders
"""
from __future__ import annotations

import importlib.util
import json
import math
from copy import deepcopy
from datetime import datetime, timezone
import os
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("build_room_kit", HERE / "build-room-kit.py")
assert spec and spec.loader
roomkit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(roomkit)
kit, S = roomkit.kit, roomkit.S

if os.environ.get("ROGUE_XR_KTX"):
    S.KTX = Path(os.environ["ROGUE_XR_KTX"]).expanduser().resolve()
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if "--room" not in args or args[args.index("--room") + 1] != "hall":
    raise ValueError("This variant only supports --room hall")

PROVENANCE = ROOT / "assets-source/rooms/hall-closed/provenance.json"
previous = json.loads(PROVENANCE.read_text())
cfg = roomkit.ROOMS["hall"]
cfg["slots"].remove("stained-glass")
cfg["slots"] += ["firebox-lining", "jewel-sapphire", "jewel-ruby"]
cfg["const"] = {
    "firebox-lining": ((0.009, 0.006, 0.004), 0.97, 0.0, 0.0),
    "jewel-sapphire": ((0.0262, 0.0685, 0.2918), 0.22, 0.0, 0.15),
    "jewel-ruby": ((0.2918, 0.0152, 0.0242), 0.24, 0.0, 0.12),
}
cfg["emissive"] = {"jewel-sapphire": 0.15, "jewel-ruby": 0.12}
for jewel in ("jewel-sapphire", "jewel-ruby"):
    base = cfg["const"][jewel][0]
    for suffix, tint, emit in (("bevel", 0.40, 0.08), ("glint", 1.15, 0.15)):
        slot = f"{jewel}-{suffix}"
        cfg["slots"].append(slot)
        cfg["const"][slot] = (tuple(c * tint for c in base), 0.18, 0.0, emit)
        cfg["emissive"][slot] = emit
cfg["cameras"].update({
    "bay": {"loc": (1.1, 1.2, 1.2), "look": (2.6, 5.0, 2.15), "vfov": 60.0},
    "firebox": {"loc": (-3.2, 2.8, 1.2), "look": (-3.55, 4.8, 0.42), "vfov": 48.0},
})
ROUND = {"x": 2.6, "z": 2.35, "radius": 0.67, "depth": 0.08}

frieze = roomkit.HALL["frieze"]["N"]
roomkit.HALL["frieze"]["N"] = [frieze[0], (frieze[1][0], frieze[2][1])]
configure = kit.configure

def configure_closed(room, slots, tile, const, cameras):
    configure(room, slots, tile, const, cameras)
    S.SRC = ROOT / "assets-source/rooms/hall-closed"
    S.STAGING = S.SRC / "staging"
    S.BLEND_DIR = S.SRC / "blend"
    S.SCRATCH = ROOT / ".local/rooms/hall-closed"
    S.RUNTIME = ROOT / "public/assets/rooms/hall-closed"

kit.configure = configure_closed
shell = kit.build_shell

def closed_shell(b, room, openings, *args, **kwargs):
    window = roomkit.window_opening()
    assert openings["N"].count(window) == 1
    closed = {wall: [opening for opening in holes if opening != window] for wall, holes in openings.items()}
    wall, center, half_width = roomkit.HALL["fireplace"]
    assert wall == "N" and closed["N"] == [(center - half_width, center + half_width, 0.0, room.height - 0.2)], (
        "Only the fireplace breast opening may remain on the north wall"
    )
    return shell(b, room, closed, *args, **kwargs)

kit.build_shell = closed_shell
S.build_window = lambda *_args, **_kwargs: None

fireplace = kit.fireplace

def dark_firebox(b, room: kit.Room, wall: str, a: float, high: bool) -> tuple:
    before = set(b.bm.faces)
    result = fireplace(b, room, wall, a, high)
    inverse = room.frame(wall).inverted()
    lining = []
    for face in set(b.bm.faces) - before:
        if face.material_index != S.SLOTS.index("stone-floor"):
            continue
        pts = [inverse @ vertex.co for vertex in face.verts]
        if all(a - 0.45001 <= pt.x <= a + 0.45001 and 0.07999 <= pt.y <= 0.45001
               and -0.00001 <= pt.z <= 0.80001 for pt in pts):
            lining.append(face)
    assert len(lining) == 4, f"Expected four firebox lining faces, found {len(lining)}"
    for face in lining:
        face.material_index = S.SLOTS.index("firebox-lining")
    return result

kit.fireplace = dark_firebox
build_hall = roomkit.BUILDERS["hall"]

def closed_hall(b, room: kit.Room, high: bool) -> tuple[list, list]:
    colliders, lights = build_hall(b, room, high)
    before = set(b.bm.verts)
    x, z, radius = ROUND["x"], ROUND["z"], ROUND["radius"]
    b.xf = room.frame("N") @ Matrix.Translation((x, 0.025, z)) @ Matrix.Rotation(-math.pi / 2, 4, "X")
    seg = 64 if high else 32
    b.annulus(0, 0, radius - 0.065, radius, 0, 0.045, seg, "brass-aged", sides="tio")
    b.annulus(0, 0, radius - 0.075, radius - 0.055, 0.037, 0.055, seg, "brass-polished", sides="tio")
    b.annulus(0, 0, 0.14, 0.17, 0.035, 0.05, seg, "brass-polished", sides="tio")
    outer = [(0.14 * math.cos(j * math.tau / 16), 0.14 * math.sin(j * math.tau / 16), 0.028) for j in range(16)]
    inner = [(0.11 * math.cos(j * math.tau / 16), 0.11 * math.sin(j * math.tau / 16), 0.047) for j in range(16)]
    b.face(inner, (0, 0, 1), "jewel-ruby")
    for j in range(16):
        b.face([outer[j], outer[(j + 1) % 16], inner[(j + 1) % 16], inner[j]], (0, 0, 1),
               "jewel-ruby-glint" if 2 <= j <= 6 else "jewel-ruby-bevel")
    for i in range(8):
        a0, a1 = i * math.tau / 8, (i + 1) * math.tau / 8
        r0, r1 = 0.17, radius - 0.075
        points = [(r0 * math.cos(a0), r0 * math.sin(a0), 0.035),
                  (r1 * math.cos(a0), r1 * math.sin(a0), 0.035)]
        points += [(r1 * math.cos(a0 + (a1-a0)*j/4), r1 * math.sin(a0 + (a1-a0)*j/4), 0.035) for j in range(1, 5)]
        points.append((r0 * math.cos(a1), r0 * math.sin(a1), 0.035))
        jewel = "jewel-ruby" if i in (1, 5) else "jewel-sapphire"
        centre = Vector((sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points), 0.0))
        inset = [(centre.x + (p[0] - centre.x) * 0.84, centre.y + (p[1] - centre.y) * 0.84, 0.044) for p in points]
        b.face(inset, (0, 0, 1), jewel)
        for j in range(len(points)):
            k = (j + 1) % len(points)
            side = "glint" if j in (2, 3) else "bevel"
            b.face([points[j], points[k], inset[k], inset[j]], (0, 0, 1), f"{jewel}-{side}")
        b.xf = room.frame("N") @ Matrix.Translation((x, 0.025, z)) @ Matrix.Rotation(-math.pi / 2, 4, "X") @ Matrix.Rotation(a0, 4, "Z")
        b.box(r0, r1, -0.009, 0.009, 0.035, 0.054, "brass-aged", drop="b")
        b.xf = room.frame("N") @ Matrix.Translation((x, 0.025, z)) @ Matrix.Rotation(-math.pi / 2, 4, "X")
    b.xf = Matrix.Identity(4)
    added = list(set(b.bm.verts) - before)
    assert added and all(0.024 <= room.hy - v.co.y <= ROUND["depth"] + 0.001 for v in added), "Roundel depth changed"
    assert all(v.co.x > 1.8 and 1.6 < v.co.z < 3.1 for v in added), "Roundel crosses bay or door clearance"
    return colliders, lights

roomkit.BUILDERS["hall"] = closed_hall
build_lights = roomkit.build_lights

def closed_lights(room, lights):
    build_lights(room, lights)
    for name in ("hall_sun", "hall_window_sky"):
        obj = bpy.data.objects.get(name)
        assert obj is not None, f"Expected existing hall light {name}"
        bpy.data.objects.remove(obj, do_unlink=True)
    assert not any(o.type == "LIGHT" and (o.data.type == "SUN" or o.name.startswith("hall_window_sky"))
                   for o in bpy.context.scene.objects)
    assert any(name.startswith("hearth_") for name, *_ in lights), "Fireplace bake lights missing"
    for name, kind, location, target, color, power, size in (
        ("north_warm_fill", "AREA", (2.4, 3.65, 2.95), (2.4, 5.0, 2.1), (1.0, 0.86, 0.68), 65.0, 2.5),
        ("roundel_sapphire", "SPOT", (2.48, 4.88, 2.0), (2.8, 3.45, 0.0), (0.025, 0.10, 1.0), 100.0, 0.055),
        ("roundel_ruby", "SPOT", (2.78, 4.88, 2.0), (3.25, 3.65, 0.0), (1.0, 0.015, 0.025), 32.0, 0.045),
    ):
        data = bpy.data.lights.new(f"hall_closed_{name}", kind)
        data.energy, data.color = power, color
        if kind == "AREA":
            data.shape, data.size = "DISK", size
        else:
            data.shadow_soft_size = size
            data.spot_size, data.spot_blend = math.radians(32), 0.65
        obj = bpy.data.objects.new(data.name, data)
        obj.location = location
        obj.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(obj)

roomkit.build_lights = closed_lights
roomkit.main()

if not any(flag in args for flag in ("--glb-out", "--skip-bake", "--reimport")):
    report_path = S.STAGING / "report.json"
    report = json.loads(report_path.read_text())
    report["generator"] = "scripts/assets/build-hall-closed.py (wraps scripts/assets/build-room-kit.py)"
    report["variant"] = "hall-closed"
    report["closedHallRepair"] = {
        "roundel": ROUND, "fireboxLiningFaces": 4,
        "materials": cfg["const"], "emissive": cfg["emissive"],
        "bakeLights": [{"name": o.name, "type": o.data.type, "watts": o.data.energy,
                       "color": list(o.data.color), "location": list(o.location)}
                      for o in bpy.context.scene.objects if o.type == "LIGHT" and o.name.startswith("hall_closed_")],
    }
    report["window"] = "north lancet opening and frame omitted; hall sun and window sky removed"
    report_path.write_text(json.dumps(report, indent=2) + "\n")
    source_files = [HERE / "build-room-kit.py", HERE / "room_kit.py", HERE / "build-room-study.py",
                    HERE / "lightmap_helpers.py", HERE / "room_panels.py", HERE / "build-cog-sentry.py"]
    output_files = [S.RUNTIME / name for name in ("hall.glb", "hall.manifest.json", "hall.lightmap.ktx2")]

    def digest(path):
        return {"path": str(path.relative_to(ROOT)), "sha256": S.sha256(path)}

    provenance = {
        "pieceId": "hall", "variant": "hall-closed", "route": "scripted",
        "blender": bpy.app.version_string,
        "generator": digest(Path(__file__)),
        "generatorDeps": [digest(path) for path in source_files],
        "derivedFiles": [digest(path) for path in output_files],
        "validation": {"pass": False, "status": "pending orchestrator asset-check and reimport"},
        "blendFiles": report["blend"], "bake": {"size": report["lightmap_size"], "samples": report["samples"],
                                                  "device": report["device"], "ktx2": report["ktx2"]},
        "geometry": "Closed north bay with shallow brass-framed sapphire and ruby roundel; four dark firebox lining faces; unchanged fireplace surround, door seams and colliders.",
        "lighting": "No sun or window sky; warm north-wall fill and two jewel spots bake a local coloured floor patch; original hearth lights retained.",
    }
    history = deepcopy(previous.get("independentScoreHistory", []))
    if previous.get("independentScore"):
        old_score = deepcopy(previous["independentScore"])
        if old_score not in history:
            history.append(old_score)
    provenance["independentScoreHistory"] = history
    provenance["independentReview"] = {"status": "pending", "build": S.sha256(S.RUNTIME / "hall.glb"), "acceptanceBar": 80}
    provenance["license"] = previous["license"]
    provenance["approvalHistory"] = deepcopy(previous.get("approvalHistory", []))
    for approval in previous["approvals"]:
        if approval["gate"] not in ("concept", "rights"):
            record = deepcopy(approval)
            record.setdefault("revision", previous["derivedFiles"][0]["sha256"])
            if record not in provenance["approvalHistory"]:
                provenance["approvalHistory"].append(record)
    provenance["approvals"] = [deepcopy(a) for a in previous["approvals"] if a["gate"] in ("concept", "rights")]
    revision = S.sha256(S.RUNTIME / "hall.glb")
    for gate in ("technical", "creative", "owner"):
        provenance["approvals"].append({"gate": gate, "status": "pending", "revision": revision,
            "notes": "Closed-hall roundel, warm wall fill and dark lining revision requires new checks and review."})
    provenance["authoringAgent"] = {"harness": "Codex", "role": "closed-hall asset author"}
    provenance["revisionDate"] = datetime.now(timezone.utc).isoformat()
    PROVENANCE.write_text(json.dumps(provenance, indent=2) + "\n")
