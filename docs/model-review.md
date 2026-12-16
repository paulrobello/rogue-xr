# Clockwork Spire model review

Astra 6.3 at high effort reviewed the models against the [art bible](art-bible.md) and the project’s 80/100 visual threshold. A separate Astra review checked the revised exports. All scores are visual judgments. Owner approval and physical Quest 3 testing remain open.

## Comparisons

In the paired views, the original is on the left and the revised model is on the right.

- [Scarab, crystal die and three commission springs](verification/model-details.jpg)
- [Encounter and dice tray](verification/model-combat.jpg)
- [All twelve die faces](verification/model-d12.jpg)
- [Workshop fixtures and controls](verification/model-workshop.jpg)
- [Mechanisms at play distance](verification/model-mechanisms.jpg)
- [Instrument close-ups](verification/model-instruments.jpg)
- [All 34 instruments](../assets-source/props/puzzle-instruments/puzzle-instruments-contact.png) and [alternate angles](../assets-source/props/puzzle-instruments/puzzle-instruments-side.png)

## Review coverage

The baseline was `395c647`. The 43 tracked public GLBs contain 41 game exports with geometry, one animation library and one lighting fixture. The review covered 164 subjects from two directions, including the parts of compound kits, both shared XR hands and the procedural d4. The inspection used three.js with the game’s loaders for the rooms, actors, dice and table pieces, and warm inspection lighting for loose props. The camera depth range was adjusted to each subject to rule out false surface artifacts.

For assembled views, GPU Chromium rendered the game at 1440 × 900 and device scale 1. The captures cover Lower Works in `MAPTEST2`, Upper Works in `SPIRE002`, Conservatory in `PN000003` and both lower floors in `DNGS80EC`. Some views used restored floor snapshots and cleared encounters to isolate the fixtures. These are visual checks of the sampled states. They do not establish headset frame budgets or cover every seed or pose.

The contact sheets show one angle for each of the 164 subjects. The shared hands are in their rest pose. The architecture sheet shows individual modules before the game adds dressing, flames and signs.

[Actors and dice](verification/model-catalog-actors.jpg) · [Architecture](verification/model-catalog-architecture.jpg) · [Collections](verification/model-catalog-collections.jpg) · [Furnishings and machinery](verification/model-catalog-furnishings.jpg) · [Instruments](verification/model-catalog-instruments.jpg)

## Public assets

The hash identifies the reviewed GLB by the first 12 characters of its SHA-256. Kept models retain their baseline score.

| Model | SHA-256 | Before | After | Observation |
|---|---|---:|---:|---|
| Brass d6 | `3c2c7d7a091a` | 85 | Kept | Warm pips read cleanly against recessed walnut. Brass relief is coarse under magnification but holds at tray size. |
| Crystal d12 | `c6606135d667` | 72 | **88** | Large amber numerals and thin brass settings distinguish the sapphire facets. A steeply angled adjacent face can still catch glare. |
| Glass d8 | `582953e4206a` | 87 | Kept | Crisp triangular frames, dark fields and luminous numerals produce the strongest small-scale read. |
| Bellows Golem | `32830c78c9c1` | 87 | Kept | Excellent furnace grille, ribbing and massive knuckles. Round lights and broad shoulders match the approved exception. |
| Chime Heron | `db82f23586e6` | 85 | Kept | Articulated neck, layered pale wings, chimes and sapphire studs read distinctly. Fine ankles are weaker against a busy floor. |
| Cog Sentry patrol | `ac0b9ef05d7a` | N/A | N/A | No mesh or materials. Five clips load. The checked-in patrol strip shows the same Sentry in transition and turns. Retain the rig contract. |
| Cog Sentry | `6025f67d33f6` | 80 | Kept | The silhouette, narrow mask, segmented waist, knee plates and amber core clear the threshold. The spherical pauldrons and barrel chest remain less sculpted than the board. |
| Copper Scorpion | `d977c78b5572` | 86 | Kept | Rich copper, articulated arch, claw profiles and luminous face hold across the combat table. The far leg tips are thin. |
| Furnace Mite | `db5f8f497a45` | 84 | Kept | Twin shutters and alternate bands carry the identity. The warning poses clearly show zero, one and two lit openings. Rear surface is sparse. |
| Glasswing Scrivener | `9077abb1b0de` | 88 | Kept | Jewel panes and gold tracery keep a distinctive silhouette through the two opposing wing and quill poses. |
| Grand Escapement | `a10026672250` | 82 | Kept | Two-sided case, rich wood, phase reveal and turret head give a clear guardian identity. Closed glazing mutes the interior. |
| Lantern Bailiff | `2363b7e7bb5d` | 85 | Kept | The bright ribbed chest and independent pendant read at different scales. Squared shoes are less refined than the upper body. |
| Mortar Scarab | `dea6ecdab57b` | 69 | **85** | Six solid limestone plates now ride on dark, brass-banded supports. The nearest feet remain partly hidden behind the table. |
| Null Crown Auditor | `b2c3bd0c4ebb` | 81 | Kept | Ledger, half-crown, beads and moving press remain highly legible. The white mask is featureless at close range, with a simpler reverse than the concept. |
| Orrery Warden | `808229372eda` | 86 | Kept | Orbital silhouette, tiny colored planets and fluted armor clearly separate the elite from the Sentry. |
| Spring Hound | `00748db1eb01` | 85 | Kept | Ribbed spine, articulated legs and ruby bearings distinguish it immediately. The core is partially obscured from three-quarter angles. |
| Room proof | `228a4c748b34` | N/A | N/A | Intentionally simple wall, window aperture, column and table for lightmap verification. Preserve the fixture. |
| Alchemy kit | `467e242f013b` | 83 | Kept | All 15 roots inspected. The grandfather clock, clue dial, cauldron, owl, broom, vial, lift medallion and paired thorn wards have distinct silhouettes. The crystal, crescent and flower match the three relief tiles. Broom bristles and the owl's repeated breast scales are the weakest small details. |
| Architectural finishes | `1941fedbae7d` | 85 | Kept | The four boiler bays including door, three timber bays including door and two-sided encounter leaf use readable joint lines, hinges, copper runs and molded profiles. Single-facing wall backs are hidden by construction. |
| Archive kit | `a8da92c89a92` | 84 | Kept | All 13 roots inspected. Paired ink, mirror and grille leaves compose cleanly with latch, trace, silver and rotor. Hand mirror, rubbing and chart carry clear seed-specific clue surfaces. |
| Brass key kit | `f351ca649ba7` | 87 | Kept | Rack, three-bar badge and open-bow key share a convincing worn finish. Teeth and hook are distinct from the calibration key. |
| Calibration kit | `f0d70f03f102` | 85 | Kept | All 19 roots inspected. Pan, chain, beam, case, weights and reference hang coherently in the seated view. Framed cabinet, orrery bed, control, rings, arbor parts, coupling and cradle read as matching instruments. The sharply textured highlights are near the limit. |
| Clockmaker statue | `be22a1d805e4` | 89 | Kept | The face, robe folds, handheld wheel, boots and plinth read as cast bronze at game scale. This is the selected Meshy-derived Blender reduction. |
| Combat table | `174163a2c3e3` | 84 | Kept | The opening leaves, inset tray, walnut figure, keylines and central gear make a strong playing surface. The foot looks simpler than the top. |
| Commission kit | `805100b909e9` | 73 | **87** | The spiral is anchored, the winding meets its post and the crosspin meets the bow. All three pickups read distinctly at their perches. |
| Conservatory specimens | `b2a459d5e872` | 84 | Kept | Bellcap's layered scalloped caps and Silverleaf's pale, folded leaves match both inlaid tiles. Readable in pairs. |
| Interior furnishings | `b11894a2e921` | 82 | Kept | Eleven roots. The bookcase and painting receive their images in the game. Folded curtains, chair and table trim, candelabrum, armor, three door types and clock are proportionate. Plain doors and dial are modest secondary pieces. |
| Panel kit | `6e650003189e` | 83 | Kept | Deliberately restrained service leaf, jamb and small catch. The rough metal and warm latch differentiate a hidden panel without advertising it. |
| Accumulator bank | `628b3bcaab8a` | 85 | Kept | Shoulder fittings, paired tanks, pressure needles and sight-fluid slot read against the dark backing. |
| Gallery pipes | `55f9d8a7ce3a` | 81 | Kept | Couplings, oxidized lines, bends and three ivory dials direct the eye around the clue space. Thin straight stretches look uniform. |
| Manifold | `a95bdd72eff9` | 85 | Kept | Three separately readable wheels, inset casework and pressure indicators give the assembled pump a credible control hierarchy. |
| Pump drive | `d003c019e2d2` | 74 | **85** | Both gears share the new spokes and turned hubs. The pump loader uses the derivative hash. |
| Service compartment | `70d3d2d7c900` | 84 | Kept | Tray, cog reward and separate primer handle read well in the pump assembly. The dark interior and moving drawer explain the depth. |
| Puzzle instruments | `d166f54d4bd3` | 61 | **86** | All 34 parts have a brushed finish, shaped hardware and visible edge wear. The helical spring clears the indicator. |
| Stairwell | `1e589b6d132b` | 83 | Kept | Both stair directions have well-spaced rail supports, clear contrasting step edges, readable door landings and warm lamps. Inspect from inside, since exterior occlusion volumes are intentional. |
| Stone dungeon kit | `334e0a863a93` | 80 | Kept | All ten roots. Arch, niche, regular bay, floor, ceiling and skylight work as a restrained modular set. The shelf, torch, planter and dishes are simple in isolation. Runtime foliage, flame and material dressing matter. Repeating courses remain obvious on empty walls. |
| Table decor | `c9b4e3472c85` | 85 | Kept | Three book arrangements, candle with wick and drip, and glossy ruby vase share consistent warm detailing. |
| Corridor | `5dc0cdbc8a29` | 83 | Kept | Lantern pools, textile banner, medallion and walnut rails preserve a clear path. |
| Gear shaft | `b84bced740ab` | 82 | Kept | The fired central plinth, rotating ring and overhead countergear establish a distinct warm industrial setting. The neutral camera is close to the fire, so the checked-in longer view is also important. |
| Guardian vault | `97d979de11c2` | 86 | Kept | Stained-glass triptych, raised arch, candle banks, piers and radial floor inlay focus on the boss without competing with it. |
| Hall, closed | `bdc8a4eac849` | 82 | Kept | The opaque jewel roundel and hearth keep a distinct interior silhouette and warm light without a false exterior vista. |
| Hall, windowed | `da48daf828a2` | 82 | Kept | Lit hearth, stained-glass pool, bench and ceiling gear frame the playable floor. Pattern repetition is strongest on the rear wall. |
| Study | `70f1514008ef` | 85 | Kept | Layered clock shaft and shelving, spill from the lancet and a credible desk give the clearest link to the canonical interior. The central shaft hides the window on a straight axial shot. |

## Stations and related mechanisms

| Station | Baseline | Revised | Finding |
|---|---:|---:|---|
| Astral lift | 65 | 89 | Strongest procedural recovery. Walnut stiles, stepped plinth, recessed leaves, amber stars and handles tie the doors to the call medallion. Both destination variants work against their surrounding architecture. |
| Spring Tension | 72 | 87 | The gauge, coil, indicator and clutch now have separate space. The entire “Clutch ready” line is visible, and the lamp sits within a mounted box. The timber posts and turned sockets give the lever support. |
| Dispatch sender and return | 74 | 86 | The matched cabinet fronts, copper flanges, fitted saddles, arrow button and banded capsule read as one pneumatic system. The shell of the trough is still clear. |
| Valvehouse | 76 | 83 | In DNGS80EC the two feeds terminate below their respective fittings. A separate rim and graduations restore the gauge. The gasket shelf and feed have proper trim and supports. The plain lever remains simple but readable. |
| Dark Circuit | 76 | 85 | The final header and inset footer are fully within the case. All glyphs have dark clearance above ringed sockets. This resolves the first revision (78) where the footer crossed the rail and traces crossed the symbols. The parked bridges sit close to the footer, but leave the text visible. |
| Music box, drum gallery and speaking pipes | 76 | 83 | The wooden cylinder, bright end caps, winding key and selector now carry the material language across all three instruments. The drum sits close beneath the header. |
| Reservoir and shadow stencil | 80 | 82 | The dressed float and lamp preserve a clear level scale and bright aperture. The back wall and controls remain subdued. |
| Pendulum gallery | 78 | 85 | The reference weight has a machined face with graphic relief. It separates from the walnut backing and the empty adjustable arm is clearly distinguishable. |
| Prism Signal and Borrowed Light | 78 | 83 | Sapphire optics, fine brass settings and the unchanged light paths stay clear against the colorful targets and surrounding masonry. |
| Calibration, loose wheels and key stand | 84 | 87 | The dressed gear board and loose matching cog make the missing positions clear. The jewel and shaped handle improve the small rack view. |

The instrument kit has 29,660 triangles across 34 roots. The two pump gears have 3,908 triangles. Blender and three.js reimport confirmed the mounting bounds and the per-vertex finish. The three gear pairs retained their original 96 samples per tooth with no sampled edge intersections. The spring test casts 12 sight lines to the label and lamp from three seated positions.

The remaining procedural review covered the Upper Works bells, hearth, coffer variants, tracing surfaces, book and painting displays, planter foliage, clockwork owl, broom, waking armor and the iron d4. Each met the visual threshold in the inspected views. The shared hands retain their toolkit geometry.

## Combat models

In Upper Works room 3 of `DNGS80EC`, the Scarab’s leading plates show a solid bevel over the brass supports. The [rig review](enemy-rig-batch-review.md) records the new export. Reimport verified six closed 45 mm plates and continuous saddle contact at all 350 sampled frames. The December 15 armor revision brings the 27-joint model to 19,264 triangles and four material slots. All 891 animation channels and the inverse bind matrices matched the previous export byte for byte.

The d12 uses 1,130 triangles and two materials. Its convex hull, numbering and face normals are unchanged. Two Blender builds produced identical GLB and manifest bytes. The game loader and tray test exercised each of the twelve seeded results. The desktop pair landed on 6 and 9 with the authored mesh.

Before the December 15 armor revision, the desktop Scarab scene reported 203 draw calls both before and after the shell correction. The triangle count rose from 445,608 to 449,496. These desktop counts exceed the numerical targets of 200 calls and 350,000 triangles in the [Quest budget](../PRD.md). They do not measure the headset view. The project’s physical performance check remains open.

## Commission kit

The [spring contact check](../assets-source/props/commission-kit/review.md) found that all 94 parts connect to their respective mounting plates. The spiral, barrel and bow retain their distinct profiles and original 220 × 170 mm footprints. The assembly uses 27,577 triangles and retains all 24 embedded texture images.

## Source variants

Of the 19 tracked source GLBs at baseline, 14 matched public files byte for byte. The remaining five are the original Lantern Bailiff and Mortar Scarab bases, both stages of the Trellis Keeper and the earlier Tripo Clockmaker study. The 61 Blender files include high and low detail versions and rig stages. This review used their exports and available source renders. The revised generators were also run in Blender. At this review the Keeper was still staged. The subsequent December 12 Quest corrections packaged the rig for playtesting.

The asset checker reports existing differences between the recorded generator hashes and the current helpers for the gear shaft, vault, hall and study. Those rooms were judged from the shipped files. Their bakes and source records have not been replaced.
