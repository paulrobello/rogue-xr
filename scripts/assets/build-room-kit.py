"""Kit room templates `hall` and `corridor` (P5-T1): high and low builds, UV1 Cycles lightmap,
image-free GLB with sorted indices, KTX2 lightmap, manifest, renders and a build report. Same route
and contract as the study (P4-T4); shared code comes from scripts/assets/room_kit.py, which reuses
the study generator's functions without editing it.

Build (one room per run):
    "$BLENDER" -b --factory-startup --python-exit-code 1 -P scripts/assets/build-room-kit.py -- \
        --room hall|corridor [--skip-bake] [--samples 256] [--device GPU|CPU] [--no-renders]
Determinism (GLB only, written elsewhere):
    ... build-room-kit.py -- --room hall --glb-out /tmp/hall.glb
Clean reimport check (fresh process):
    ... build-room-kit.py -- --room hall --reimport

Hall: 10 x 10 m entry hall, four brass-framed doorways, a 1.2 m panelled walnut wainscot, walnut
pilasters, frieze and panel mouldings over the wallpaper, a walnut cove and coffered ceiling, a
gear-ring chandelier over a brass floor compass, two walnut benches, four corner candelabra, a lit
niche on every wall, a stone fireplace in the north wall and a stained-glass lancet. Corridor: 2 x 8 m
passage, a 1.2 m wainscot, panel mouldings over small-motif wallpaper, a walnut cove, brass pilaster
ribs and walnut beams, three open-bottomed hexagonal lanterns alternating sides (the east one at the
lamp socket), each open on the room side round a candle flame, a ruby banner at the banner socket and
a brass compass medallion in the floor at mid length.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import room_kit as kit  # noqa: E402

S = kit.S
lm = S.lm

TILE = {"stone-floor": 1.5, "wallpaper": 0.75, "walnut": 0.5, "brass-aged": 0.5, "brass-polished": 0.5, "stained-glass": 0.6}
CONST = {  # linear base colour, roughness, metallic, emission strength (study values for wax and flame)
    "wax": ((0.80, 0.68, 0.48), 0.55, 0.0, 0.0),
    "flame": ((1.0, 0.62, 0.22), 0.5, 0.0, 6.0),
    "cloth": ((0.29, 0.03, 0.04), 0.85, 0.0, 0.0),  # ruby (art bible), the study's ruby book cloth
    "lamp-glass": ((1.0, 0.70, 0.32), 0.3, 0.0, 2.0),
    # P5-T2 rework. Coals: deep ember red, a dark albedo with strong emission. The coals sit beside
    # the fire bake lights, so their lightmap term is large: at albedo 0.55 it alone pushed red past 1.0
    # and AgX turned the grate a pale salmon (engine R-B 76). Colour x 0.25 and strength x 4 keep the
    # emitted light (bake and runtime) unchanged and cut the lit term to a quarter. Their emission is
    # ember orange (1.0, 0.29, 0.055), not the earlier blood red (1.0, 0.18, 0.027): the pit is a large
    # emitter and its red bounce turned the gear shaft oxblood. Gilt: a dielectric brass for big gear
    # faces (D3, kept): bound to the kit's metallic brass-polished set instead, the gears measured hue 28
    # (gear shaft) and 27 (vault) and 1.9x their lightmap-only luma, against 36 and 40 for this constant.
    # Its albedo is the gold end of the brass family; the gears are only ever seen under warm light,
    # which drops the lit hue by about 20 degrees.
    "coals": ((0.1375, 0.04, 0.0075), 0.9, 0.0, 12.0),
    "gilt": ((0.70, 0.68, 0.12), 0.42, 0.0, 0.0),
}
EMISSIVE_RUNTIME = {"flame": 3.0, "lamp-glass": 1.5, "coals": 5.6}
# Fire flames in the P5-T2 rooms: the shared flame (white-hot at 3.0, R-B 39 after AgX) made the
# furnace a white light box and the braziers white spikes. Same dark-albedo split as the coals. D6,
# revised: the emitted colour is (1.0, 0.5, 0.14), between the old deep fire (1.0, 0.33, 0.06) and the
# study candle (1.0, 0.62, 0.22), at Blender strength 6 and runtime intensity 1.4 (unclipped red, so
# the flame stays a deeper, more saturated amber than the pale candle flame).
FIRE_FLAME = {"const": {"flame": ((0.25, 0.125, 0.035), 0.5, 0.0, 24.0)}, "emissive": {"flame": 5.6}}
# Bake-light colour of fire (furnace, braziers), D6 revised: the candle amber (1.0, 0.58, 0.26). The
# old (1.0, 0.46, 0.16) put the gilt at hue 27 and the gear shaft at frame saturation 0.82. Fire stays
# hotter than the candles: the P5-T2 rooms bake their candles paler (`candle_color`).
FIRE = {"type": "POINT", "color": (1.0, 0.58, 0.26)}
# Room fixes 2026-11-17 (gear shaft and vault): graded fire flames (kit.graded_flame_cards). Same
# dark-albedo split as FIRE_FLAME, so the runtime cap (1 / peak) shows each colour at full value: a pale
# hot core (1.0, 0.72, 0.30), the candle-amber body #F3BE65 (1.0, 0.575, 0.145), and a deeper rim and tip
# (1.0, 0.45, 0.09) at 2.8 / 4 = 0.7 of full value, so the card's edge falls off.
GRADED_FLAME = {"const": {"hot_flame": ((0.25, 0.18, 0.075), 0.5, 0.0, 24.0), "flame": ((0.25, 0.144, 0.036), 0.5, 0.0, 24.0),
                          "tip_flame": ((0.25, 0.1125, 0.0225), 0.5, 0.0, 20.0)},
                "emissive": {"hot_flame": 5.6, "flame": 5.6, "tip_flame": 2.8}}
# Door aprons (kit.door_panels_apron): the frame panel owns the wall ring and floor strip round its
# architrave and bakes its contact AO there, so the shell stays valid for an open, plugged or boarded door.
DOOR_APRON = {"side": 0.24, "top": 0.24, "floor": 0.2}
# Lightmap packing of the rooms fixed on 2026-11-17: a 6 px pack margin (min island gap measured by
# asset-check-uv1, at least 8 px) and a 4 px bake margin, under half that gap, raise the density
# against the default 10 px / 8 px, which spent most of the 2048 atlas on gutters (UV coverage 0.33).
DENSE_PACK = {"lightmap_gap_px": 6, "bake_margin_px": 4}
# P5-T2 candle and lantern bake colour, paler than the kit default (1.0, 0.58, 0.26): walnut and red
# wallpaper re-saturate whatever light they bounce, and the fire carries the room's amber.
PALE_CANDLE = (1.0, 0.80, 0.60)
# Encode percentile per room: candle flames sit centimetres from wax and brass, and those texels are a
# larger share of a small room's map. Above it they clip; the report records the clipped fraction.
WINDOW = {"wall": "N", "a": 2.6, "half_w": 0.6, "sill": 1.4, "spring": 2.55}

ROOMS = {
    "hall": {
        "height": 4.0,
        "lightmap": 2048,
        "slots": ["stone-floor", "wallpaper", "walnut", "brass-aged", "brass-polished", "stained-glass", "wax", "flame"],
        "cameras": {
            # Runtime eye height 1.6 m. hero: inside the south door looking north at the chandelier and lancet.
            "hero": {"loc": (1.0, -4.2, 1.6), "look": (-0.4, 5.0, 1.9), "vfov": 70.0},
            "bench": {"loc": (3.6, 3.4, 1.6), "look": (-4.2, -1.5, 0.8), "vfov": 70.0},
        },
        "stile_step": 0.9,
        "percentile": 99.0,
    },
    "corridor": {
        "height": 3.4,
        # 2048: at 1024 the corridor sat at 52.8 px/m against the study's 66.3, and the review asked
        # for the kit's density. It lands above the project file's 32-64 px/m guide (see the notes).
        "lightmap": 2048,
        "slots": ["stone-floor", "wallpaper", "walnut", "brass-aged", "brass-polished", "cloth", "lamp-glass", "wax", "flame"],
        # Motifs a third of the hall's size: at 2 m wide the walls are within arm's reach.
        "tile": {"wallpaper": 0.25},
        "cameras": {
            "hero": {"loc": (0.25, -3.5, 1.6), "look": (-0.1, 4.0, 1.5), "vfov": 70.0},
            "lamp": {"loc": (-0.55, 2.9, 1.6), "look": (0.9, -1.0, 1.7), "vfov": 70.0},
        },
        "stile_step": 0.8,
        "percentile": 98.0,
        # Cycles diffuse bounces for the bake (factory default 4). In a 2 m walnut-and-wallpaper tube
        # every bounce multiplies the light by a red albedo, so the frame read as a red monochrome.
        "diffuse_bounces": 1,
        # Rework 3: the glass glows candle amber (1.0, 0.6, 0.2). Same dark-albedo split as the coals
        # (colour x 0.15, Blender strength 2 / 0.15, so the emitted light is unchanged): at the shared
        # amber-white glass its lit term washed it to cream (245,240,177, s 0.28). Runtime 7.0 is capped
        # to 1/0.15 (the untoned cap), so the glass shows the full amber. At x 0.25 the lit term still
        # lifted it to h49.
        # The candle flame inside each lantern is the kit's hot flame core (1.0, 0.72, 0.30), paler than
        # the amber glass behind it (at (1.0, 0.85, 0.55) it read cream-white in engine): same dark-albedo
        # split (colour x 0.25, Blender strength 6 / 0.25), runtime intensity 1 / 0.25, the untoned cap
        # (study-room.ts untonedEmitterIntensity).
        "const": {"lamp-glass": ((0.15, 0.09, 0.03), 0.3, 0.0, 13.3), "flame": ((0.25, 0.18, 0.075), 0.5, 0.0, 24.0)},
        # The glass at 5.5 (below its 1 / 0.15 cap) keeps the flame the brightest thing in the lantern.
        "emissive": {"lamp-glass": 5.5, "flame": 4.0},
        # Wax and flame cards sit on the lanterns' bake lights; shadow rays pass them (shadowless_bake_slot).
        "shadowless": ["wax", "flame"],
        # Linear multiply on the stone floor's baked light (tint_floor_island): the same-day engine read
        # was L* 31-36, sat 0.43 against the hall floor's L* 20.8, sat 0.62; cutting the lantern watts
        # instead darkened the walnut too (seated frame 17.8 % under L* 2, from 8.5 %).
        "floor_tint": (0.58, 0.44, 0.33),
        # Lantern light leaves through clear glass: through the amber lamp-glass colour (1.0, 0.70, 0.32)
        # it reached the walls as (1.0, 0.55, 0.18) and the frame measured saturation 0.84 at best.
        "glass_transmit": (1.0, 1.0, 1.0),
    },
    # P5-T2. The chamber ceiling is at 5 m; `height` bounds the shaft void that rises from a hole over
    # the drive shaft to 8 m (a well with a gallery ring and a gear train).
    "gear-shaft": {
        # Room fixes 2026-11-17: `height` bounds the drive shaft, which now climbs past the open top of
        # the well (GEAR_SHAFT well_top) to 14 m, into the dark out of view.
        "height": 14.0,
        "ceiling": 5.0,
        "lightmap": 2048,
        "slots": ["stone-floor", "wallpaper", "walnut", "brass-aged", "brass-polished", "wax", "flame", "lamp-glass", "coals", "gilt",
                  "bronze", "hot_flame", "tip_flame"],
        # Room fixes 2026-11-17: the gilt slot is bound to the approved brass-aged PBR set (its value
        # variation, scratches and ORM roughness) instead of a flat dielectric colour (L* std 2.9-4.9,
        # sat 0.68-0.71 against #DEC16A at 0.52), and the gears' tooth flanks, rims and spoke sides
        # (kit.wear_gilt) take the polished set as worn, bright edges.
        "pbr_alias": {"gilt": "brass-aged"},
        "gilt_worn": "brass-polished",
        # The rigid nodes' texels hold rotation-invariant light (kit.rigid_invariant_lightmap), so the
        # baked shade no longer turns with the counter gear.
        "rigid_lightmap": "invariant",
        "door_apron": DOOR_APRON,
        **DENSE_PACK,
        # Bronze: a lightmap-lit dielectric for the drive shaft, its bands and the furnace and kerb trim.
        # On the metallic brass sets they read as crumpled foil (shaft luma std 35.4, p95 152).
        "const": {**FIRE_FLAME["const"], **GRADED_FLAME["const"], "bronze": ((0.50, 0.39, 0.16), 0.5, 0.0, 0.0)},
        # Brass scratches at 2.5x the kit scale: fewer, broader marks (the review: "calm the noise").
        "tile": {"brass-aged": 1.25, "brass-polished": 1.25, "gilt": 1.25},
        # The pit's runtime glow: at 5.6 its red channel clipped on top of the lit term, a flat slab;
        # lower, the baked gradient from the furnace grates to the kerb shows.
        "emissive": {**FIRE_FLAME["emissive"], **GRADED_FLAME["emissive"], "coals": 1.5},
        # Bake: two diffuse bounces (factory 4: each bounce off walnut and wallpaper reddens the light;
        # the ceiling, lit only by bounce, read hue 7.5), pale candles, and lantern light passing a pale
        # glass instead of the amber lamp-glass colour.
        "diffuse_bounces": 2,
        "candle_color": PALE_CANDLE,
        "glass_transmit": (1.0, 0.93, 0.82),
        "cameras": {
            "hero": {"loc": (-1.0, -5.0, 1.6), "look": (0.4, 3.0, 3.3), "vfov": 70.0},
            "ring": {"loc": (2.6, 2.4, 1.6), "look": (-0.6, -0.8, 3.5), "vfov": 70.0},
            "void": {"loc": (2.2, -2.6, 1.6), "look": (0.0, 0.0, 6.5), "vfov": 70.0},
        },
        "stile_step": 0.9,
        "percentile": 99.0,
    },
    "guardian-vault": {
        "height": 6.0,
        "lightmap": 2048,
        "slots": ["stone-floor", "wallpaper", "walnut", "brass-aged", "brass-polished", "stained-glass", "wax", "flame", "coals", "gilt",
                  "hot_flame", "tip_flame"],
        "const": {**FIRE_FLAME["const"], **GRADED_FLAME["const"]},
        "emissive": {**FIRE_FLAME["emissive"], **GRADED_FLAME["emissive"]},
        "door_apron": DOOR_APRON,
        **DENSE_PACK,
        "diffuse_bounces": 2,
        "candle_color": PALE_CANDLE,
        "cameras": {
            "hero": {"loc": (1.0, -5.2, 1.6), "look": (0.0, 5.5, 2.7), "vfov": 70.0},
            "brazier": {"loc": (-1.5, -2.5, 1.6), "look": (4.0, 4.0, 1.8), "vfov": 70.0},
        },
        "stile_step": 0.9,
        "percentile": 99.0,
    },
}
# Gear-shaft crown gear: a separate rigid glTF node spun at runtime about its own Y axis (P5-T12).
GEAR_RING = {"node": "gear-shaft_gear_ring", "pivot_z": 3.6, "r_tip": 2.0, "teeth": 56, "thick": 0.12, "hub_r": 0.36, "shaft_r": 0.3,
             "radPerSec": 0.35}
# The meshing train in the shaft void: at both train levels a drive gear on the crown gear's node meshes a
# counter gear on a secondary shaft on the diagonal, its own rigid node. Both stages are 32:20, because a
# two-stage train closes on one drive shaft only when the stage ratios are equal. The counter node turns
# the other way at the inverse tooth ratio. c puts the secondary shaft 1.4906 m off the axis: the 1.474 m
# sum of the pitch radii plus 3 mm, the clearance build-time gear_mesh_check measures over a full turn.
GEAR_TRAIN = {"drive": (0.95, 32, 0.34), "counter": (0.6, 20, 0.84), "thick": 0.08, "at": 45.0}
GEAR_COUNTER = {"node": "gear-shaft_gear_counter", "c": 1.054, "pivot_z": 5.85, "shaft_r": 0.07,
                "radPerSec": round(-GEAR_RING["radPerSec"] * GEAR_TRAIN["drive"][1] / GEAR_TRAIN["counter"][1], 6)}
HALL = {
    "wainscot": 1.2,
    "fireplace": ("N", -3.55, 0.8),  # wall, wall-local centre, half width (kit.fireplace)
    "niches": [("N", 0.9), ("E", -3.75), ("S", -3.75), ("W", -3.75)],
    # Wall-local positions, on the coffer beam lines; N +2.5 is the lancet.
    "pilasters": {"N": [-2.5], "E": [-2.5, 2.5], "S": [-2.5, 2.5], "W": [-2.5, 2.5]},
    "frames": {"E": [(-2.3, -0.1), (2.7, 4.8)], "S": [(0.0, 2.3), (2.7, 4.8)], "W": [(-2.3, -0.1), (2.7, 4.8)]},
    # Frieze runs, clear of the chimney crown and the lancet surround.
    "frieze": {"N": [(-5.0, -4.39), (-2.71, 1.83), (3.37, 5.0)]},
}
CORRIDOR = {
    "wainscot": 1.2,
    # Brass compass at mid length (the rug socket of the hall, at corridor scale): the passage's floor
    # event, between the lamp and the banner. Outer ring radii, inner ring radii, spokes, star radius.
    "medallion": {"outer": (0.49, 0.54), "inner": (0.25, 0.28), "spokes": 8, "star": 0.24},
    "frames": [(-3.75, -2.25), (-1.75, -0.55), (0.55, 1.75), (2.25, 3.75)],  # both side walls
    # Wall lanterns alternate sides: east at the lamp socket, west 3 m either side, outside the hero frame.
    "lanterns": [("lamp", 0.8, 0.0), ("lantern_s", -0.8, -3.0), ("lantern_n", -0.8, 3.0)],
    # Bake energies (W) of each lantern's point and pool spot. At 12 / 28 the engine hero sat at mean
    # L* 5.9 against the study's 17.8. The encode normalises the map, so one factor on both keeps the
    # pool/gap contrast and the clipped share and raises only the lightmap intensity. With one bounce and
    # clear glass, 44 / 104 put the hero at L* 18.5 (over the 15-18 band) and 40 / 95 at L* 17.4 with
    # 15.4% of the frame under L* 5 (over 15%). Rework 3's amber glass and walnut capitals return less
    # light: at 42 / 99 the hero sat at L* 17.3 with 15.6% under L* 5.
    # 2026-12-08 (review 77): the pool spot carries the kit candle colour at lower power, so the stone
    # under each lantern reads warm and dark like the hall floor (it read L* 35, saturation 0.35).
    # 43.5 / 80 W. The pool's spill lights the end-bay wainscot: at 32 W the seated frame had 11.2 %
    # under L* 2 (8.5 % shipped). Cutting watts to darken the floor crushes the walnut too, so
    # ROOMS["corridor"]["floor_tint"] darkens the floor instead.
    "lantern_w": (43.5, 80.0),
    # Lantern bake colour of the point light: near white. The walnut and red wallpaper supply the
    # warmth; at the kit's candle colour the frame saturation stayed above 0.72 whatever the bounces,
    # and a paler warm (1.0, 0.86, 0.70) put 9.5 % of the seated frame's walnut under L* 2 (from 7.5 %).
    "lantern_color": (1.0, 0.92, 0.82),
    "pool_color": (1.0, 0.58, 0.26),
    # Source radius (m) of both bake lights: the lantern cage's shadows on the wall 0.2 m away were
    # hard-edged at the default 0.02 m.
    "light_radius": 0.06,
    # Candle inside each open lantern: wax from z - 0.125 to z - 0.07, a flame card cluster above it
    # round the bake light at z (height, half width).
    "candle": {"r": 0.016, "z0": -0.145, "z1": -0.07, "flame_h": 0.11, "flame_r": 0.024},
}
# A lantern's bake light: a point for the glow on the walls near it, and a downward spot standing in
# for the brass cap that throws its light down through the glass floor, so each lantern bakes its
# own pool. Point lights 2.2 m up and 3 m apart light a 2 m corridor floor almost evenly.
# 2026-12-08: at 70 degrees and blend 0.35 the spot met the wall 0.2 m away as a hard hourglass (review
# 77: left wall L* 8 to 68). A wider cone blended over its full width fades out before the wall edge.
CORRIDOR_POOL = {"type": "SPOT", "spot_size": math.radians(90.0), "spot_blend": 1.0}
VAULT_WINDOWS = [{"wall": "N", "a": a, "half_w": 0.55, "sill": 1.7, "spring": 3.1} for a in (-2.6, 0.0, 2.6)]
VAULT_SCONCES = [("E", -2.2), ("E", 2.2), ("W", -2.2), ("W", 2.2)]
VAULT_SCONCE_W = 80.0
# Gear-shaft void: ceiling hole half size (the crown gear's tip radius is 2.0), gallery ring height,
# and the two levels of the static gear train.
GEAR_SHAFT = {"hole": 2.1, "gallery_z": 7.0, "train_z": (5.55, 6.15), "candle_in": 1.53, "well_top": 8.0, "shaft_top": 14.0}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--room", choices=sorted(ROOMS), required=True)
    p.add_argument("--samples", type=int, default=256)
    p.add_argument("--device", choices=["GPU", "CPU"], default="GPU")
    p.add_argument("--skip-bake", action="store_true")
    p.add_argument("--no-renders", action="store_true")
    p.add_argument("--glb-out", default="", help="write only the GLB here (determinism runs)")
    p.add_argument("--reimport", action="store_true")
    return p.parse_args(argv)


# ---------------------------------------------------------------------------------------------
# Rooms
# ---------------------------------------------------------------------------------------------


def window_opening() -> tuple:
    apex = WINDOW["spring"] + math.sqrt((2 * WINDOW["half_w"]) ** 2 - WINDOW["half_w"] ** 2)
    return (WINDOW["a"] - WINDOW["half_w"], WINDOW["a"] + WINDOW["half_w"], WINDOW["sill"], apex)


def room_tile(p: str) -> dict:
    """TILE for a room's slots, with the room's own overrides (the corridor's smaller wallpaper)."""
    return {k: v for k, v in {**TILE, **ROOMS[p].get("tile", {})}.items() if k in ROOMS[p]["slots"]}


def room_const(p: str) -> dict:
    """CONST for a room's slots, with the room's own overrides (the P5-T2 fire flame)."""
    return {k: v for k, v in {**CONST, **ROOMS[p].get("const", {})}.items() if k in ROOMS[p]["slots"]}


def build_hall(b, room: kit.Room, high: bool) -> tuple[list, list]:
    """Returns runtime colliders and (name, Blender point, watts[, light options]) bake lights."""
    T = room.height
    fw, fa, fh = HALL["fireplace"]
    breast = (fa - fh, fa + fh, 0.0, T - 0.2)  # the shell leaves the wall open behind the chimney breast
    openings = {"N": [window_opening()]}
    openings.setdefault(fw, []).append(breast)
    kit.build_shell(b, room, openings, ROOMS["hall"]["stile_step"], cornice=False, wainscot=HALL["wainscot"])
    kit.cove_cornice(b, room, {fw: [(-room.half(fw), breast[0]), (breast[1], room.half(fw))]})
    # The study's lancet is authored centred on its wall: shift its frame to the window's centre.
    S.WIN = {"x0": -WINDOW["half_w"], "x1": WINDOW["half_w"], "sill": WINDOW["sill"], "spring": WINDOW["spring"]}
    S.WIN["apex"] = window_opening()[3]
    S.wall_frame = lambda wall: room.frame(wall) @ Matrix.Translation((WINDOW["a"], 0, 0))
    S.build_window(b, high)
    S.wall_frame = room.frame
    # Panelled bays: pilasters on the beam lines, a frieze under the cove, mouldings in the free bays.
    W = HALL["wainscot"]
    for wall in "NSEW":
        b.xf = room.frame(wall)
        for a in HALL["pilasters"].get(wall, []):
            kit.pilaster(b, a, W + 0.05, T - 0.3)
        for a0, a1 in HALL["frieze"].get(wall, [(-room.half(wall), room.half(wall))]):
            b.box(a0, a1, 0, 0.025, T - 0.56, T - 0.3, "walnut", drop="y")
        for a0, a1 in HALL["frames"].get(wall, []):
            kit.moulding_frame(b, a0, a1, W + 0.25, T - 0.76)
        b.xf = Matrix.Identity(4)
    # Coffered ceiling: walnut beams both ways at +-2.5 m, ends buried in the walls.
    for c in (-2.5, 2.5):
        b.box(-room.hx, room.hx, c - 0.14, c + 0.14, T - 0.3, T, "walnut", drop="txX")
        b.box(c - 0.14, c + 0.14, -room.hy, room.hy, T - 0.26, T, "walnut", drop="tyY")
    kit.medallion(b, high)
    lights = [(f"chandelier_{i}", p, 12.0) for i, p in enumerate(kit.chandelier(b, room, high, 2.85))]
    colliders = []
    for sx, sy in ((-1, 1), (1, -1), (1, 1), (-1, -1)):  # sconce-nw, sconce-se sockets first
        flames, box = kit.candelabrum(b, sx * 4.6, sy * 4.6, 2.2, high)
        lights += [(f"torchere_{len(colliders)}_{k}", f, 15.0) for k, f in enumerate(flames)]
        colliders.append(box)
    colliders.append(kit.bench(b, -4.0, -2.0, 0.9, high))
    colliders.append(kit.bench(b, 4.0, 2.0, 0.9, high))
    fire_lights, fire_box, _ = kit.fireplace(b, room, fw, fa, high)
    colliders.append(fire_box)
    lights += fire_lights
    for wall, a in HALL["niches"]:
        lights.append((f"niche_{wall}", kit.wall_niche(b, room, wall, a, high), 5.0))
    return colliders, lights


def build_corridor(b, room: kit.Room, high: bool) -> tuple[list, list]:
    kit.build_shell(b, room, {}, ROOMS["corridor"]["stile_step"], cornice=False, wainscot=CORRIDOR["wainscot"])
    kit.cove_cornice(b, room)
    T = room.height
    for y in (-2.0, 2.0):  # walnut pilasters and a walnut rib that follows the vault
        kit.corridor_rib(b, room, y)
        for wall, a in (("W", y), ("E", -y)):
            b.xf = room.frame(wall)
            # Walnut shaft: a metal has no diffuse lobe, so a tall brass strip reads dark under the
            # lightmap and the dim probe. Brass stays on the plinth and capital.
            b.box(a - 0.09, a + 0.09, 0, 0.06, 0.18, T - 0.32, "walnut", drop="ybt")
            b.box(a - 0.12, a + 0.12, 0, 0.08, 0, 0.18, "brass-aged", drop="yb")  # plinth
            b.box(a - 0.12, a + 0.12, 0, 0.08, T - 0.32, T - 0.24, "walnut", drop="y")  # capital (walnut: brass read cream)
            b.xf = Matrix.Identity(4)
    for wall in "WE":
        b.xf = room.frame(wall)
        for a0, a1 in CORRIDOR["frames"]:
            kit.moulding_frame(b, a0, a1, CORRIDOR["wainscot"] + 0.2, T - 0.45)
        b.xf = Matrix.Identity(4)
    lights = []
    radius = CORRIDOR["light_radius"]
    point = {"color": CORRIDOR["lantern_color"], "radius": radius}
    pool = {**CORRIDOR_POOL, "color": CORRIDOR["pool_color"], "radius": radius}
    for name, x, y in CORRIDOR["lanterns"]:
        flame = kit.lantern_open(b, x, y, 2.2, room.hx if x > 0 else -room.hx, high)
        open_lantern_front(b, x, y, 2.2, 1.0 if x > 0 else -1.0, high)
        lights += [(name, flame, CORRIDOR["lantern_w"][0], point),
                   (f"{name}_pool", flame - Vector((0, 0, 0.05)), CORRIDOR["lantern_w"][1], pool)]
    kit.banner(b, -room.hx, -room.hx + 0.04, 0.0, high)
    corridor_medallion(b, high)
    assert (lights[0][1] - Vector((0.8, 0.0, 2.2))).length < 0.05, lights[0]  # the lamp light socket
    return [], lights


def open_lantern_front(b, x: float, y: float, z: float, wall_sign: float, high: bool) -> None:
    """Opens a kit.lantern_open cage on the room side so its candle shows: the four glass panes that face
    the room or along the corridor are removed, and the two wall-side panes are turned to face in, so
    they glow behind the flame. The runtime glass is opaque and emissive, so a flame behind any pane is
    hidden. A wax candle stands on the floor pane with a soft flame round the bake light at z."""
    glass = S.SLOTS.index("lamp-glass")
    drop, flip = [], []
    for f in b.bm.faces:
        c = f.calc_center_median()
        if f.material_index != glass or abs(f.normal.z) > 0.5 or math.hypot(c.x - x, c.y - y) > 0.1 or abs(c.z - z) > 0.14:
            continue
        (flip if f.normal.x * wall_sign > 0.5 else drop).append(f)
    assert len(drop) == 4 and len(flip) == 2, (x, y, len(drop), len(flip))
    for f in flip:
        f.normal_flip()
    bmesh.ops.delete(b.bm, geom=drop, context="FACES")
    c = CORRIDOR["candle"]
    b.cylinder(x, y, c["r"], z + c["z0"], z + c["z1"], 12 if high else 6, "wax", caps="t")
    kit.soft_flame(b, x, y, z + c["z1"] + 0.004, c["flame_h"], c["flame_r"], cards=3, yaw=math.pi / 6)


def corridor_medallion(b, high: bool) -> None:
    """Brass compass inlaid flush in the floor at the corridor centre (CORRIDOR["medallion"]): two aged
    rings joined by spokes round a polished eight-point star, the hall's floor compass at corridor scale.
    At most 7 mm proud, under the 9 mm the runtime gives dropped notes."""
    m = CORRIDOR["medallion"]
    seg = 64 if high else 32
    b.annulus(0, 0, *m["outer"], 0.0, 0.006, seg, "brass-aged", sides="tio")
    b.annulus(0, 0, *m["inner"], 0.0, 0.006, seg, "brass-aged", sides="tio")
    for k in range(m["spokes"]):
        b.xf = Matrix.Rotation(2 * math.pi * (k + 0.5) / m["spokes"], 4, "Z")
        b.box(m["inner"][1], m["outer"][0], -0.012, 0.012, 0.0, 0.005, "brass-aged", drop="bxX")
        b.xf = Matrix.Identity(4)
    pts = []
    for k in range(16):
        r = m["star"] * (1.0 if k % 4 == 0 else 0.58 if k % 2 == 0 else 0.23)
        a = 2 * math.pi * k / 16
        pts.append((r * math.cos(a), r * math.sin(a)))
    z = 0.007
    for i in range(16):
        (ax, ay), (bx_, by_) = pts[i], pts[(i + 1) % 16]
        b.face([(0, 0, z), (ax, ay, z), (bx_, by_, z)], (0, 0, 1), "brass-polished")
        b.face([(ax, ay, 0), (bx_, by_, 0), (bx_, by_, z), (ax, ay, z)], (ax + bx_, ay + by_, 0), "brass-polished")


def lancet_opening(w: dict) -> tuple:
    apex = w["spring"] + math.sqrt((2 * w["half_w"]) ** 2 - w["half_w"] ** 2)
    return (w["a"] - w["half_w"], w["a"] + w["half_w"], w["sill"], apex)


def build_gear_shaft(b, room: kit.Room, high: bool) -> tuple[list, list]:
    """Furnace-driven gear shaft: masonry firebox with four coal grates at the centre in a grated coal
    pit behind a stone kerb, polished drive shaft rising through a hole in the 5 m ceiling into a shaft
    void to 8 m, with a static gear train meshing up the shaft and a gallery ring with four candles; a
    parts crate, two lanterns and four candle sconces. The turning crown gear is built separately
    (rigid_parts)."""
    C, H = ROOMS["gear-shaft"]["ceiling"], GEAR_SHAFT["hole"]
    kit.build_shell(b, room, {}, ROOMS["gear-shaft"]["stile_step"], cornice=False, ceiling_z=C, ceiling_hole=H, apron=ROOMS["gear-shaft"]["door_apron"])
    kit.cove_cornice(b, room, top=C)
    for c in (-3.5, 3.5):  # walnut beams across the chamber, clear of the shaft hole
        b.box(-room.hx, room.hx, c - 0.14, c + 0.14, C - 0.3, C, "walnut", drop="txX")
    # Rework 3: the shaft runs up into a bearing bridge at the top of the well (no free end), on bronze.
    # Room fixes 2026-11-17: the shaft climbs on through the bearing bridge past the open top of the
    # well into the dark (no visible end), and the fire bake lights sit 9 cm out from the grate mouths
    # (clear of the bars), so the pale plinth stone (L* 46.5) round them is lit at a grazing angle.
    furnace = kit.furnace_shaft(b, high, GEAR_SHAFT["shaft_top"], GEAR_RING["shaft_r"], shaft_slot="bronze", trim="bronze", bands=(2.2, 2.9, 4.4),
                                light_out=0.09)
    colliders = [kit.crate(b, 3.0, -4.5, 0.8)]  # crate socket (runtime 3, 4.5)
    colliders.append(kit.furnace_pit(b, high, trim="bronze"))
    # Candles inboard of the gallery ledge, so the void camera sees one lit (on the ledge they were hidden).
    gallery = kit.shaft_well(b, C, GEAR_SHAFT["well_top"], H, GEAR_SHAFT["gallery_z"], high, candle_in=GEAR_SHAFT["candle_in"])
    kit.bearing_bridge(b, H, GEAR_SHAFT["well_top"], GEAR_RING["shaft_r"])
    # The drive gears ride the crown gear's node and the counter gears their own (rigid_parts). The
    # secondary shaft turns in two static bearing arms to the well corner (end 2.93 m out on the diagonal).
    gc = GEAR_COUNTER
    for z in (GEAR_SHAFT["train_z"][0] - 0.3, GEAR_SHAFT["train_z"][1] + 0.3):
        b.xf = Matrix.Translation((gc["c"], gc["c"], 0)) @ Matrix.Rotation(math.pi / 4, 4, "Z")
        b.box(gc["shaft_r"] + 0.005, 2.93 - gc["c"] * math.sqrt(2), -0.03, 0.03, z - 0.03, z + 0.03, "brass-aged", drop="xX")
        b.xf = Matrix.Identity(4)
    lamps = [kit.lantern(b, 3.6, 5.6, 2.4, room.hx, high), kit.lantern(b, -3.6, -5.6, 2.4, -room.hx, high)]  # lamp-n, lamp-s
    S.SCONCES = [("E", 3.0), ("E", -3.0), ("W", 3.6), ("W", -3.8)]
    sconces = S.build_sconces(b, high)
    lights = [(f"furnace_{i}", p, 40.0, FIRE) for i, p in enumerate(furnace)]
    lights += [(n, p, 40.0) for n, p in zip(("lamp_n", "lamp_s"), lamps)]
    lights += [(f"sconce_{i}", p, 18.0) for i, p in enumerate(sconces)]
    # Hurricane candles: 4-fold symmetric about the ring axis. 12 W (was 6) so the gallery reads as lit.
    lights += [(f"gallery_{i}", p, 12.0) for i, p in enumerate(gallery)]
    return colliders, lights


def build_guardian_vault(b, room: kit.Room, high: bool) -> tuple[list, list]:
    """Guardian arena: 6 m vault, four stone pillars with brazier troughs at the light sockets, three
    stained-glass lancets and a brass gear rosette behind the reward, walnut ceiling grid, a gear
    chandelier over the brass duelling circle."""
    # The apse piers and altar steps stand on the north wall: the wall is left open behind them.
    north = [lancet_opening(w) for w in VAULT_WINDOWS] + kit.apse_openings()
    kit.build_shell(b, room, {"N": sorted(north)}, ROOMS["guardian-vault"]["stile_step"], cornice=False, apron=ROOMS["guardian-vault"]["door_apron"])
    p1 = kit.APSE["p1"]
    kit.cove_cornice(b, room, {"N": [(-room.hx, -p1), (p1, room.hx)]})  # the apse sides close the cove ends
    for w in VAULT_WINDOWS:
        S.WIN = {"x0": -w["half_w"], "x1": w["half_w"], "sill": w["sill"], "spring": w["spring"], "apex": lancet_opening(w)[3]}
        kit.lancet_frame(b, room, w["a"], high, mullion="walnut")  # rework 3: the brass mullion read 131.8 against glass 69
    T = room.height
    # Three walnut diaphragm arches span east-west (springing over the wall gears and the pillars), so
    # the flat deck reads as a vaulted hall; the two north-south beams stay.
    for c in (-4.0, 0.0, 4.0):
        kit.diaphragm_arch(b, "x", c, room.hx, 4.55, T - 0.3, T, 0.16, high)
    for c in (-4.0, 4.0):
        b.box(c - 0.16, c + 0.16, -room.hy, room.hy, T - 0.28, T, "walnut", drop="tyY")
    # Gilt wall gears; the apse oculus gear over the centre lancet is polished brass (the kit's metal).
    # Room fixes 2026-11-17: the polished oculus gear read ivory (saturation 0.36) against the stone;
    # gilt like its wall-gear pair.
    kit.wall_gear(b, room, "N", 0.0, 4.8, 0.6, 24, high, slot="gilt")
    kit.wall_gear(b, room, "W", 0.0, 3.4, 1.0, 32, high, slot="gilt")
    kit.wall_gear(b, room, "E", 0.0, 3.4, 1.0, 32, high, slot="gilt")
    kit.arena_circle(b, 0.0, 3.0, high)  # guardian socket (runtime 0, -3)
    # Pack the historical approach geometry into UV1 before removing it, preserving the floor atlas.
    y0 = -room.hy + 0.9
    for x in (0.35, 1.65):
        b.box(x - 0.03, x + 0.03, y0, 0.95, 0.0, 0.005, "brass-aged", drop="bxXyY")
    b.box(0.29, 1.71, y0 - 0.06, y0, 0.0, 0.005, "brass-aged", drop="b")
    lights = [(f"chandelier_{i}", p, 14.0) for i, p in enumerate(kit.chandelier(b, room, high, 4.3))]
    colliders, apse_lights = kit.apse(b, room, high)
    kit.apse_ribs(b, room, (5.05, 5.6), high)  # rework 3: the diaphragm arches carried into the apse barrel
    lights += apse_lights
    for name, (x, z) in zip(("nw", "ne", "sw", "se"), ((-4, -4), (4, -4), (-4, 4), (4, 4))):  # runtime pillar sockets
        pts, box = kit.pillar(b, float(x), float(-z), T)
        colliders.append(box)
        lights += [(f"brazier_{name}_in", pts[0], 30.0, FIRE), (f"brazier_{name}_out", pts[1], 15.0, FIRE)]
    # Candle sconces on the side walls, between the wall gear and the pillars: the side wallpaper read
    # luma 30-40 against the study's 52-78. Inside the walkable inset, so no colliders.
    S.SCONCES = VAULT_SCONCES
    lights += [(f"sconce_{i}", p, VAULT_SCONCE_W) for i, p in enumerate(S.build_sconces(b, high))]
    return colliders, lights


BUILDERS = {"hall": build_hall, "corridor": build_corridor, "gear-shaft": build_gear_shaft, "guardian-vault": build_guardian_vault}


def rigid_parts(room: kit.Room, high: bool) -> list:
    """Separate rigid objects a template animates at runtime (each its own glTF node)."""
    if room.piece != "gear-shaft":
        return []
    g, gc, t = GEAR_RING, GEAR_COUNTER, GEAR_TRAIN
    # The drive gears at both train levels turn with the crown gear (one drive shaft, one rate); each
    # meshes a counter gear on the secondary shaft, which is the second rigid node.
    coaxial = [(z - g["pivot_z"], *t["drive"], t["at"], t["thick"]) for z in GEAR_SHAFT["train_z"]]
    sfx = "_high" if high else ""
    ring = kit.gear_ring_stack(f"{g['node']}{sfx}", g["pivot_z"], high, g["r_tip"], g["teeth"], g["thick"], g["hub_r"], coaxial)
    levels = [z - gc["pivot_z"] for z in GEAR_SHAFT["train_z"]]
    counter = kit.counter_gear(f"{gc['node']}{sfx}", (gc["c"], gc["c"], gc["pivot_z"]), high, gc["shaft_r"], levels,
                               *t["counter"], t["at"] + 180.0, t["thick"])
    return [ring, counter]


def gear_mesh(rigid: list) -> dict:
    """Build-time mesh check of the train's two pairs over a full turn of the crown gear (kit.gear_mesh_check)."""
    g, gc, t = GEAR_RING, GEAR_COUNTER, GEAR_TRAIN
    ring, counter = rigid
    half = t["thick"] / 2
    pairs = [(z - g["pivot_z"] + half, z - gc["pivot_z"] + half) for z in GEAR_SHAFT["train_z"]]
    out = kit.gear_mesh_check(ring, counter, pairs, t["drive"][0], t["counter"][0], g["radPerSec"], gc["radPerSec"])
    out["rate_ratio"] = round(gc["radPerSec"] / g["radPerSec"], 6)
    out["inverse_tooth_ratio"] = round(-t["drive"][1] / t["counter"][1], 6)
    return out


def build(room: kit.Room, high: bool):
    b = S.Builder(f"{room.piece}_high" if high else room.piece)
    colliders, lights = BUILDERS[room.piece](b, room, high)
    obj = b.finish()
    rigid = rigid_parts(room, high)
    cfg = ROOMS[room.piece]
    worn = cfg.get("gilt_worn", "gilt-worn")
    if worn in cfg["slots"] and "gilt" in cfg["slots"]:
        for o in (obj, *rigid):
            kit.wear_gilt(o, worn=worn)
    wainscot = {"hall": HALL["wainscot"], "corridor": CORRIDOR["wainscot"]}.get(room.piece)
    if "door_apron" in cfg:
        door = kit.door_panels_apron(room, high, cfg["stile_step"], cfg["door_apron"], wainscot)
    else:
        door = kit.door_panels(room, high, cfg["stile_step"], wainscot)
    return obj, colliders, lights, rigid, door


def build_lights(room: kit.Room, lights: list) -> None:
    scene = bpy.context.scene
    world = bpy.data.worlds.new(f"{room.piece}_world")
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.05, 0.035, 0.022, 1.0)
    bg.inputs["Strength"].default_value = 0.5
    for name, loc, energy, *opts in lights:
        o = opts[0] if opts else {}
        data = bpy.data.lights.new(f"{room.piece}_{name}", o.get("type", "POINT"))
        data.energy = energy
        data.shadow_soft_size = o.get("radius", 0.02)
        data.color = o.get("color", ROOMS[room.piece].get("candle_color", (1.0, 0.58, 0.26)))
        if "spot_size" in o:  # a SPOT points down -Z unrotated
            data.spot_size = o["spot_size"]
            data.spot_blend = o["spot_blend"]
        obj = bpy.data.objects.new(f"{room.piece}_{name}", data)
        obj.location = loc
        scene.collection.objects.link(obj)
    if room.piece == "hall":  # late sun and sky through the north lancet, as in the study
        sun_data = bpy.data.lights.new("hall_sun", "SUN")
        sun_data.energy = 7.0
        sun_data.angle = math.radians(1.0)
        sun_data.color = (1.0, 0.86, 0.66)
        sun = bpy.data.objects.new("hall_sun", sun_data)
        sun.rotation_euler = Vector((0.12, -0.75, -0.65)).normalized().to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(sun)
        area_data = bpy.data.lights.new("hall_window_sky", "AREA")
        area_data.shape = "RECTANGLE"
        area_data.size, area_data.size_y = 1.2, 2.2
        area_data.energy = 60.0
        area_data.color = (1.0, 0.8, 0.6)
        area = bpy.data.objects.new("hall_window_sky", area_data)
        o = window_opening()
        area.location = (WINDOW["a"], room.hy + 0.4, (o[2] + o[3]) / 2)
        area.rotation_euler = (math.radians(-90), 0, 0)
        scene.collection.objects.link(area)
    if room.piece == "guardian-vault":  # the same late sun, and sky behind each of the three lancets
        sun_data = bpy.data.lights.new("guardian-vault_sun", "SUN")
        sun_data.energy = 7.0
        sun_data.angle = math.radians(1.0)
        sun_data.color = (1.0, 0.86, 0.66)
        sun = bpy.data.objects.new("guardian-vault_sun", sun_data)
        sun.rotation_euler = Vector((0.12, -0.75, -0.65)).normalized().to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(sun)
        for i, w in enumerate(VAULT_WINDOWS):
            o = lancet_opening(w)
            area_data = bpy.data.lights.new(f"guardian-vault_window_sky_{i}", "AREA")
            area_data.shape = "RECTANGLE"
            area_data.size, area_data.size_y = 1.1, o[3] - o[2]
            area_data.energy = 60.0
            area_data.color = (1.0, 0.8, 0.6)
            area = bpy.data.objects.new(f"guardian-vault_window_sky_{i}", area_data)
            area.location = (w["a"], room.hy + 0.4, (o[2] + o[3]) / 2)
            area.rotation_euler = (math.radians(-90), 0, 0)
            scene.collection.objects.link(area)


# ---------------------------------------------------------------------------------------------
# Manifest, reimport
# ---------------------------------------------------------------------------------------------


def manifest_entry(room: kit.Room, colliders: list, lightmap: dict | None, budget: dict) -> dict:
    spec = kit.SPECS[room.piece]
    p = room.piece
    materials = {}
    tile = room_tile(p)
    const = room_const(p)
    emissive = {**EMISSIVE_RUNTIME, **ROOMS[p].get("emissive", {})}
    for slot in ROOMS[p]["slots"]:
        if slot in tile:
            materials[f"{p}_{slot}"] = {"pbr": ROOMS[p].get("pbr_alias", {}).get(slot, slot), "tileMeters": tile[slot]}
        else:
            color, rough = const[slot][0], const[slot][1]
            entry = {"color": S.srgb_hex(color)}
            if slot in emissive:
                entry.update({"emissive": S.srgb_hex(color), "emissiveIntensity": emissive[slot]})
            else:
                entry["roughness"] = rough
            materials[f"{p}_{slot}"] = entry
    entry = {
        "template": p,
        "glb": S.GLB_NAME,
        "lightmap": lightmap,
        "id": p,
        **{k: spec[k] for k in ("kinds", "footprint", "doors", "rotations", "enemySockets", "lootSockets", "dressingSockets", "lightSockets", "probe")},
        "walkable": kit.walkable(spec),
        "colliders": [*kit.greybox_colliders(spec), *colliders],
        "budget": budget,
        "materials": materials,
        "glassEmissiveIntensity": 0.8,
    }
    if p == "gear-shaft":
        g, gc, t = GEAR_RING, GEAR_COUNTER, GEAR_TRAIN
        entry["rigidNodes"] = [{
            "node": g["node"], "pivot": [0, g["pivot_z"], 0], "axis": [0, 1, 0], "radPerSec": g["radPerSec"],
            "note": "spin node.rotation.y; lightmap baked at rest with the node invisible to shadow rays, so turning it breaks no baked shadow",
        }, {
            "node": gc["node"], "pivot": [gc["c"], gc["pivot_z"], -gc["c"]], "axis": [0, 1, 0], "radPerSec": gc["radPerSec"],
            "meshesWith": {"node": g["node"], "teeth": t["counter"][1], "partnerTeeth": t["drive"][1]},
            "note": "counter-rotates at the inverse tooth ratio from the same clock; at rest its teeth sit in the drive gears' gaps",
        }]
    return entry


def reimport(room: kit.Room) -> None:
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    glb = S.RUNTIME / S.GLB_NAME
    bpy.ops.import_scene.gltf(filepath=str(glb))
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    mats = sorted({m.name for o in meshes for m in o.data.materials if m})
    uv_layers = sorted({tuple(uv.name for uv in o.data.uv_layers) for o in meshes})
    corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = [round(min(c[i] for c in corners), 4) for i in range(3)]
    hi = [round(max(c[i] for c in corners), 4) for i in range(3)]
    images = len([i for i in bpy.data.images if i.source == "FILE"])
    maps = {}
    for p in sorted(S.RUNTIME.glob("*.ktx2")):
        bts = p.read_bytes()
        maps[p.name] = {"width": int.from_bytes(bts[20:24], "little"), "height": int.from_bytes(bts[24:28], "little")}
    slots = {f"{room.piece}_{s}" for s in ROOMS[room.piece]["slots"]}
    result = {
        "glb": S.GLB_NAME,
        "glb_sha256": S.sha256(glb),
        "blender": bpy.app.version_string,
        "meshes": [o.name for o in meshes],
        "triangles": tris,
        "materials": mats,
        "material_count": len(mats),
        "uv_layers": [list(u) for u in uv_layers],
        "embedded_images": images,
        "bounds_blender": {"min": lo, "max": hi},
        "texture_px": maps,
        "checks": {
            "triangles_le_100k": tris <= 100_000,
            "materials_le_16": len(mats) <= 16,
            "materials_are_manifest_slots": set(mats) <= slots,
            "textures_le_2048": all(m["width"] <= 2048 and m["height"] <= 2048 for m in maps.values()),
            "two_uv_layers_every_mesh": all(len(u) == 2 for u in uv_layers),
            "no_embedded_images": images == 0,
            "floor_at_zero": abs(lo[2]) < 1e-3,
            "inside_ceiling": hi[2] <= room.height + 1e-3,
            "footprint_x": abs(lo[0] + room.hx) < 0.06 and abs(hi[0] - room.hx) < 0.06,
            "footprint_y": abs(lo[1] + room.hy) < 0.06 and abs(hi[1] - room.hy) < 0.06,
            "inside_footprint": lo[0] >= -room.hx - 1e-3 and hi[0] <= room.hx + 1e-3 and lo[1] >= -room.hy - 1e-3 and hi[1] <= room.hy + 1e-3,
        },
    }
    if room.piece == "gear-shaft":
        result["rigid_nodes"] = {}
        for name, pivot, check in ((GEAR_RING["node"], (0, 0, GEAR_RING["pivot_z"]), "gear_ring_node_on_axis"),
                                   (GEAR_COUNTER["node"], (GEAR_COUNTER["c"], GEAR_COUNTER["c"], GEAR_COUNTER["pivot_z"]), "gear_counter_node_on_axis")):
            node = bpy.data.objects.get(name)
            found = node is not None
            loc = node.matrix_world.to_translation() if found else Vector((9, 9, 9))
            angle = node.matrix_world.to_quaternion().angle if found else 9.0
            result["rigid_nodes"][name] = {"found": found, "location_blender": [round(v, 4) for v in loc], "rotation_angle": round(angle, 6),
                                           "parent": node.parent.name if found and node.parent else None,
                                           "triangles": sum(len(p.vertices) - 2 for p in node.data.polygons) if found else 0}
            result["checks"][check] = found and node.parent is None and (loc - Vector(pivot)).length < 1e-4 and angle < 1e-6
    facts, checks = kit.panels.reimport_checks({o.name: o for o in bpy.data.objects},
                                                kit.panels.door_slots(room.doors, S.DOOR_W, S.DOOR_H))
    result["panels"] = facts
    result["checks"].update(checks)
    result["pass"] = all(result["checks"].values())
    (S.STAGING / "reimport.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    if not result["pass"]:
        raise SystemExit("reimport check failed")


# ---------------------------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------------------------


def uv0(obj, report: dict, build_name: str) -> None:
    """UV0: the study's tiled projection, lengthwise walnut grain on mouldings and beams (P5 rework),
    the gilt slot projected like a tiled slot (so it can be bound to a PBR brass set at runtime), and
    the corridor's narrow walnut sides moved inside a plank (rework 2)."""
    S.uv0_tiled(obj)
    key = f"lengthwise_grain_{build_name}"
    report[key] = report.get(key, 0) + kit.lengthwise_grain(obj)
    if "gilt" in S.SLOTS and "gilt" not in S.TILE:  # a tiled gilt (pbr_alias) is already projected at its room tile
        kit.tiled_uv_slot(obj, "gilt", TILE["brass-polished"])
    if S.PIECE == "corridor":
        key = f"narrow_side_uv_{build_name}"
        report[key] = report.get(key, 0) + kit.narrow_side_uv(obj, tile=TILE["walnut"])


def shadowless_bake_slot(slot: str) -> None:
    """Lets shadow rays pass a slot (Light Path 'Is Shadow Ray' mixes in a clear transparent BSDF), so
    the corridor's candle and flame, which sit on their lantern's bake lights, cast no shadow. Camera,
    bake and bounce rays still see the slot as before. Applied after export; the GLB never sees it."""
    mat = S.material(slot)
    nt = mat.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    surface = out.inputs["Surface"].links[0].from_socket
    path = nt.nodes.new("ShaderNodeLightPath")
    clear = nt.nodes.new("ShaderNodeBsdfTransparent")
    clear.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(path.outputs["Is Shadow Ray"], mix.inputs["Fac"])
    nt.links.new(surface, mix.inputs[1])
    nt.links.new(clear.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])


def tint_floor_island(rgba, obj, size: int, tint: tuple, pad_px: int) -> dict:
    """Multiplies the baked irradiance of `obj`'s stone-floor texels (UV1, with `pad_px` of its bake
    margin) by `tint`, in place on the denoised bake (row 0 at the top). The corridor's stone takes the
    shared stone-floor set, so its warmer, darker read against the kit floor is carried by its own bake."""
    import numpy as np

    index = S.SLOTS.index("stone-floor")
    uv = obj.data.uv_layers[S.lm.LIGHTMAP_UV].data
    mask = np.zeros((size, size), dtype=bool)
    ys, xs = np.mgrid[0:size, 0:size]
    px, py = xs + 0.5, ys + 0.5
    tris = 0
    for poly in obj.data.polygons:
        if poly.material_index != index:
            continue
        pts = [(uv[i].uv.x * size, (1.0 - uv[i].uv.y) * size) for i in poly.loop_indices]
        for k in range(1, len(pts) - 1):
            (ax, ay), (bx, by), (cx, cy) = pts[0], pts[k], pts[k + 1]
            x0, x1 = int(max(0, min(ax, bx, cx) - 1)), int(min(size, max(ax, bx, cx) + 2))
            y0, y1 = int(max(0, min(ay, by, cy) - 1)), int(min(size, max(ay, by, cy) + 2))
            sx, sy = px[y0:y1, x0:x1], py[y0:y1, x0:x1]
            d1 = (sx - bx) * (ay - by) - (ax - bx) * (sy - by)
            d2 = (sx - cx) * (by - cy) - (bx - cx) * (sy - cy)
            d3 = (sx - ax) * (cy - ay) - (cx - ax) * (sy - ay)
            neg = (d1 < 0) | (d2 < 0) | (d3 < 0)
            pos = (d1 > 0) | (d2 > 0) | (d3 > 0)
            mask[y0:y1, x0:x1] |= ~(neg & pos)
            tris += 1
    for _ in range(pad_px):  # dilate into the bake margin, so mip and bilinear taps take the same tint
        grown = mask.copy()
        grown[1:] |= mask[:-1]
        grown[:-1] |= mask[1:]
        grown[:, 1:] |= mask[:, :-1]
        grown[:, :-1] |= mask[:, 1:]
        mask = grown
    rgba[mask, :3] *= np.asarray(tint, dtype=rgba.dtype)
    return {"slot": "stone-floor", "tint_linear": list(tint), "triangles": tris, "texels": int(mask.sum()), "pad_px": pad_px,
            "why": "warm and darken the corridor stone toward the kit floor in its own bake (review 2026-12-07: L* 35, sat 0.35 against the hall's 17-21, 0.64-0.71)"}


def remove_vault_approach(obj) -> None:
    """Retain the packed atlas while removing the former processional inlay."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    faces = [face for face in bm.faces if all(
        0.2899 <= v.co.x <= 1.7101 and -5.1601 <= v.co.y <= 0.9501 and -0.0001 <= v.co.z <= 0.0051
        for v in face.verts
    )]
    assert len(faces) in (7, 14, 47), f"unexpected vault approach face count: {len(faces)}"
    bmesh.ops.delete(bm, geom=faces, context="FACES_ONLY")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def export(objs: list, path: Path) -> int:
    """The room, its rigid nodes and its panels, each its own glTF node."""
    kit.export_glb_multi(objs, path)
    return CANONICALIZE(path)


def shown(objs: list) -> list:
    """What the renders show: doors open, so no plug (a plugged view is an engine shot)."""
    return [o for o in objs if not o.name.startswith("door-plug-")]


def gltf_exporter() -> str:
    """The glTF exporter that ran: Blender's own version and its bundled io_scene_gltf2 add-on's."""
    import addon_utils

    mod = next((m for m in addon_utils.modules() if m.__name__ == "io_scene_gltf2"), None)
    info = getattr(mod, "bl_info", None) or (addon_utils.module_bl_info(mod) if mod is not None else {})
    ver = ".".join(str(v) for v in info.get("version", ())) or "unknown"
    return f"Blender {bpy.app.version_string} bundled io_scene_gltf2 {ver}"


def main() -> None:
    args = parse_args()
    cfg = ROOMS[args.room]
    room = kit.Room(args.room, cfg["height"])
    kit.configure(room, list(cfg["slots"]), room_tile(args.room), room_const(args.room), cfg["cameras"])
    kit.GRADED_FLAME = "hot_flame" in cfg["slots"]
    if args.reimport:
        reimport(room)
        return
    for slot, src in cfg.get("pbr_alias", {}).items():  # a slot bound to another slot's PBR set (same maps, own name)
        mat = S.material(src).copy()
        mat.name = f"{room.piece}_{slot}"
        S._MATS[slot] = mat
    P = room.piece
    for d in (S.STAGING, S.BLEND_DIR, S.SCRATCH, S.RUNTIME):
        d.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    scene = bpy.context.scene
    size = cfg["lightmap"]
    report: dict = {"piece": P, "blender": bpy.app.version_string, "gltf_exporter": gltf_exporter(), "host_load_start": S.load_avg(), "lightmap_size": size, "samples": args.samples,
                    "generator": "scripts/assets/build-room-kit.py", "helper": "scripts/assets/room_kit.py (reuses build-room-study.py functions)"}

    high, _, _, high_rigid, high_door = build(room, True)
    for slot in ("hot_flame", "tip_flame"):  # two-sided like the study's crossed flame cards (glTF doubleSided)
        if slot in S._MATS:
            S._MATS[slot].use_backface_culling = False
    high_all = [high, *high_rigid, *high_door["door-frame"], *high_door["door-plug"]]
    for obj in high_all:
        uv0(obj, report, "high")
        S.apply_bevel(obj)
    if P == "guardian-vault":
        remove_vault_approach(high)
    report["high"] = {"triangles": sum(S.count_tris(o) for o in high_all), "slots": len(S.SLOTS)}

    low, colliders, lights, rigid, door = build(room, False)
    frames, plugs = door["door-frame"], door["door-plug"]
    low_all = [low, *rigid, *frames, *plugs]
    backing = S.build_door_backing()
    build_lights(room, lights)
    cams = {name: S.make_camera(name) for name in cfg["cameras"]}
    for obj in low_all:
        uv0(obj, report, "low")
    bpy.context.view_layer.update()
    if not args.glb_out:
        S.set_visible(low_all, False)
        bpy.ops.wm.save_as_mainfile(filepath=str(S.BLEND_DIR / f"{P}_high.blend"), copy=True, compress=True)
        S.set_visible(low_all, True)

    # One atlas for the shell, its rigid nodes and its panels (PRD lightmap contract: at least 4 px
    # padding; asset-check-uv1 gates the measured gap at 8 px). 10 px pack margin unless the room sets one.
    gap_px, margin_px = cfg.get("lightmap_gap_px", 10), cfg.get("bake_margin_px", 8)
    kit.unwrap_lightmap_uv_multi(low_all, size, gap_px=gap_px)
    if P == "guardian-vault":
        remove_vault_approach(low)
    tris = sum(S.count_tris(o) for o in low_all)
    report["low"] = {
        "triangles": tris,
        "vertices": sum(len(o.data.vertices) for o in low_all),
        "materials": len({p.material_index for o in low_all for p in o.data.polygons}),
        "lightmap_density": lm.lightmap_texel_density(low, size),
        "lightmap_density_by_slot": S.density_by_slot(low, size),
    }
    if rigid:
        report["low"]["rigid_nodes"] = {o.name: {"triangles": S.count_tris(o), "lightmap_density": lm.lightmap_texel_density(o, size),
                                                 "location_blender": [round(v, 4) for v in o.location]} for o in rigid}
        report["gear_mesh"] = gear_mesh(rigid)
        print(f"[{P}] gear mesh {json.dumps(report['gear_mesh'])}")
        assert report["gear_mesh"]["pass"], "gear train interpenetrates"
    report["low"]["panels"] = {o.name: {"triangles": S.count_tris(o), "lightmap_density": lm.lightmap_texel_density(o, size)} for o in (*frames, *plugs)}
    print(f"[{P}] high tris={report['high']['triangles']} low tris={tris} density={report['low']['lightmap_density']} by_slot={report['low']['lightmap_density_by_slot']}")
    assert tris <= 100_000 and len(S.SLOTS) <= 16, "PRD room budget exceeded"
    assert report["low"]["materials"] == len(S.SLOTS), "every slot must be used (manifest lists all)"

    glb = Path(args.glb_out) if args.glb_out else S.STAGING / S.GLB_NAME
    report["canonicalized_primitives"] = export(low_all, glb)
    report["glb_bytes"] = glb.stat().st_size
    if args.glb_out:
        print(f"[{P}] determinism GLB {glb} {S.sha256(glb)}")
        return

    S.set_visible(high_all, False)
    if "lamp-glass" in S.SLOTS and "glass_transmit" in cfg:  # after export, so the GLB's material factors do not depend on it
        kit.bake_transmitting_glass_tint("lamp-glass", cfg["glass_transmit"])
        report["bake_glass_transmit"] = list(cfg["glass_transmit"])
    elif "lamp-glass" in S.SLOTS:
        kit.bake_transmitting_glass("lamp-glass")
    for slot in cfg.get("shadowless", []):
        shadowless_bake_slot(slot)
    lightmap = None
    if not args.skip_bake:
        report["device"] = lm.select_device(args.device)
        if "diffuse_bounces" in cfg:
            scene.cycles.diffuse_bounces = cfg["diffuse_bounces"]
        S.set_metal_links(False)
        load0 = S.load_avg()
        if margin_px == 8:
            raw, passes = kit.panels.bake_with_panels([low, *rigid], frames, plugs, size, args.samples, no_shadow=rigid)
        else:
            raw, passes = kit.bake_panels([low, *rigid], frames, plugs, size, args.samples, rigid, margin_px)
        S.set_metal_links(True)
        report["lightmap_bake"] = {"seconds": round(sum(passes), 2), "pass_seconds": passes, "host_load": [load0, S.load_avg()],
                                   "timing_valid": max(load0, S.load_avg()) <= 15, "diffuse_bounces": scene.cycles.diffuse_bounces,
                                   "margin_px": margin_px, "island_pad_px": gap_px,
                                   "panels": "pass 1: shell, rigid nodes and door frames, every door frame and plug invisible to shadow, "
                                             "diffuse, glossy, transmission and volume rays; pass 2: door plugs only into the same image, "
                                             "plugs fully visible, frames hidden from render (room_panels.bake_with_panels)"}
        lm.save_exr(raw, S.SCRATCH / f"{P}.lightmap.raw.exr")
        image = lm.denoise_image(raw, S.SCRATCH)
        if "floor_tint" in cfg:  # 2026-12-08: the corridor's own stone tint, on the denoised bake
            rgba = lm.image_rgba(image)
            report["floor_tint"] = tint_floor_island(rgba, low, size, cfg["floor_tint"], gap_px // 2 - 1)
            image.pixels.foreach_set(rgba[::-1].astype("float32").ravel())
            image.update()
        if cfg.get("rigid_lightmap") == "invariant" or "door_apron" in cfg:  # room fixes 2026-11-17: edit the denoised bake
            rgba = lm.image_rgba(image)
            if rigid and cfg.get("rigid_lightmap") == "invariant":
                before = {o.name: kit.azimuth_uniformity(o, rgba, size) for o in rigid}
                report["rigid_invariant"] = kit.rigid_invariant_lightmap(rgba, rigid, size, args.samples, margin_px)
                for name, value in before.items():
                    report["rigid_invariant"][name]["azimuth_before"] = value
            if "door_apron" in cfg:
                report["door_contact_ao"] = {"apron": cfg["door_apron"], **kit.frame_contact_ao(rgba, frames, size, args.samples, margin_px)}
            image.pixels.foreach_set(rgba[::-1].astype("float32").ravel())
            image.update()
        if rigid:
            rgba = lm.image_rgba(image)
            report["rigid_lightmap"] = {o.name: {"azimuth": kit.azimuth_uniformity(o, rgba, size), "casts_baked_shadow": False} for o in rigid}
        report["denoise"] = "compositor OIDN, HDR, accurate prefilter, high quality"
        encoded, scale, stats = lm.encode_scaled_srgb(lm.image_rgba(image), percentile=cfg["percentile"])
        stats["percentile"] = cfg["percentile"]
        cov = lm.image_rgba(image)[..., 3] > 0.5
        enc_peak = encoded.max(axis=2)[cov]
        stats["encoded_p05_255"] = int(sorted(enc_peak.tolist())[len(enc_peak) // 20])
        stats["encoded_median_255"] = int(sorted(enc_peak.tolist())[len(enc_peak) // 2])
        lm.write_png_rgb(S.STAGING / f"{P}.lightmap.png", encoded)
        report["lightmap"] = stats
        lightmap = {"file": f"{P}.lightmap.ktx2", "uv": 1, "encoding": "srgb-scaled", "scale": scale, "intensity": round(math.pi * scale, 6)}

    budget = {"tris": tris, "materials": len(S.SLOTS), "texturePx": size}
    if lightmap is not None:
        mpath = S.STAGING / f"{P}.manifest.json"
        mpath.write_text(json.dumps(manifest_entry(room, colliders, lightmap, budget), indent=2) + "\n")
        formatted = subprocess.run([str(S.ROOT / "node_modules/.bin/biome"), "format", f"--stdin-file-path=public/assets/rooms/{P}/{mpath.name}"],
                                   input=mpath.read_text(), capture_output=True, text=True, check=True, cwd=S.ROOT).stdout
        mpath.write_text(formatted)
        encodes = {f"{P}.lightmap.ktx2": S.ktx2(S.STAGING / f"{P}.lightmap.png", S.STAGING / f"{P}.lightmap.ktx2", color=True)}
        report["ktx2"] = {"tool": subprocess.run([str(S.KTX), "--version"], capture_output=True, text=True, check=True).stdout.strip(), "encodes": encodes}
        for name in [S.GLB_NAME, mpath.name, *encodes]:
            shutil.copyfile(S.STAGING / name, S.RUNTIME / name)

    if not args.no_renders:
        renders = S.STAGING / "renders"
        renders.mkdir(exist_ok=True)
        S.render_settings("BLENDER_EEVEE", 64)
        S.set_visible([backing], True)
        for name, cam in cams.items():
            S.set_visible(low_all, False)
            S.set_visible(shown(high_all), True)
            S.render_to(cam, renders / f"{name}.high.png")
            S.set_visible(high_all, False)
            S.set_visible(shown(low_all), True)
            S.render_to(cam, renders / f"{name}.low.png")
        if lightmap is not None:
            originals = S.lightmapped_preview_materials(low, S.STAGING / f"{P}.lightmap.png", lightmap["scale"])
            for obj in (*rigid, *frames, *plugs):  # same slot order: they take the same preview materials
                for i, mat in enumerate(low.data.materials):
                    obj.data.materials[i] = mat
            scene.view_settings.view_transform = "Standard"
            for name, cam in cams.items():
                S.render_to(cam, renders / f"{name}.lightmapped.png")
            for obj in low_all:
                for i, mat in enumerate(originals):
                    obj.data.materials[i] = mat
            S.render_settings("CYCLES", 96)
            scene.view_settings.view_transform = "Standard"
            S.set_metal_links(False)
            for mat in low.data.materials:
                S.bsdf_of(mat).inputs["Specular IOR Level"].default_value = 0.0
            S.render_to(cams["hero"], renders / "hero.reference-diffuse.png")
            for mat in low.data.materials:
                S.bsdf_of(mat).inputs["Specular IOR Level"].default_value = 0.5
            S.set_metal_links(True)
        report["renders"] = sorted(p.name for p in renders.glob("*.png"))

    S.set_visible(high_all, False)
    for obj in high_all:
        bpy.data.objects.remove(obj)
    bpy.ops.wm.save_as_mainfile(filepath=str(S.BLEND_DIR / f"{P}_low.blend"), copy=True, compress=True)
    report["blend"] = {p.name: {"sha256": S.sha256(p), "bytes": p.stat().st_size} for p in sorted(S.BLEND_DIR.glob("*.blend"))}
    report["colliders_added"] = colliders
    report["bake_lights"] = [{"name": n, "blender": [round(v, 4) for v in p], "watts": w, **({"light": o[0]} if o else {})} for n, p, w, *o in lights]
    if "candle_color" in cfg:  # the colour of every bake light above without its own
        report["bake_candle_color"] = list(cfg["candle_color"])
    report["cameras_runtime"] = {k: {"eye": [v["loc"][0], v["loc"][2], -v["loc"][1]], "look": [v["look"][0], v["look"][2], -v["look"][1]], "vfov": v["vfov"]}
                                 for k, v in cfg["cameras"].items()}
    report["host_load_end"] = S.load_avg()
    report["files"] = {p.name: S.sha256(p) for p in sorted(S.STAGING.iterdir()) if p.suffix in {".glb", ".png", ".json", ".ktx2"} and p.name not in ("report.json", "reimport.json")}
    (S.STAGING / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: report[k] for k in ("low", "high")}, indent=2))


CANONICALIZE = kit.load_canonicalize()

if __name__ == "__main__":
    main()
