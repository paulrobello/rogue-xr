# Enemy rig and animation review

Paul approved the three base models and one combined rig and animation review on November 21, 2026. The game loads the Bailiff, Scarab and Keeper through the normal enemy loader. The gameplay observations and independent scores below describe the earlier rigs. The links point to the latest exports. The December 15 review below covers the new armor and the two new opponents.

| Enemy | Seed and encounter | Independent score | Review evidence |
| --- | --- | --- | --- |
| Lantern Bailiff | `CRYPT004`, Upper Works room 4 | 89/100 | [Sweep](../assets-source/enemies/lantern-bailiff/staging/runtime/review-sweep.mp4) · [Pose sheet](../assets-source/enemies/lantern-bailiff/staging/runtime/review-contact-sheet.png) · [Reimport report](../assets-source/enemies/lantern-bailiff/staging/runtime/reimport-report.json) |
| Mortar Scarab | `CRYPT001`, Upper Works room 6 | 85/100 | [Moves](../assets-source/enemies/mortar-scarab/staging/runtime/review-moves.mp4) · [Pose sheet](../assets-source/enemies/mortar-scarab/staging/runtime/review-contact-sheet.png) · [Reimport report](../assets-source/enemies/mortar-scarab/staging/runtime/reimport-report.json) |
| Trellis Keeper | `TRE10002`, Conservatory room 1 | 87/100 | [Moves](../assets-source/enemies/trellis-keeper/staging/runtime/review-moves.mp4) · [Pose sheet](../assets-source/enemies/trellis-keeper/staging/runtime/review-contact-sheet.png) · [Reimport report](../assets-source/enemies/trellis-keeper/staging/runtime/reimport-report.json) |

The Scarab scored 82/100 in its original motion review and 85/100 after its six articulated plates gained thickness and moving supports. The approved static bases are unchanged.

## December 15 dungeon armor

On `DNGS80EC`, check the Scarab in Upper Works room 3 and the Bailiff in room 4. The Scarab has hooked mandibles, visible amber vents under the sliding plates, brass rims and segmented leg armor. The Bailiff has layered shoulder and thigh guards, a telescoping waist, a spoked belt and a diamond cage around the chest lantern.

Both use the [shared armor generator](../scripts/assets/dungeon_armor.py) for rigid fittings, vertex contact shadows and warm reflected light. The game binds its shared aged brass and stone textures. The Blender pose sheets show the fallback colors. The Scarab uses 19,264 triangles and 27 joints. The Bailiff uses 24,944 triangles and 25 joints. Both keep four material slots and one bone per vertex.

Reimport sampled all 350 Scarab frames and 388 Bailiff frames. Both inverse bind matrices and all Scarab animation channels match the prior exports. Only translation tracks in the Bailiff's death clip changed as the new armor settles on the floor.

## December 15 gameplay checks

Independent review covered the current exports, their pose sheets and motion. All four appeared as articulated models in desktop Chromium with Metal. Physical headset review remains open.

| Opponent | Fresh run and room | GLB SHA-256 prefix | Independent score |
| --- | --- | --- | --- |
| Mortar Scarab | `DNGS80EC` Upper Works 3 | `6760a274` | 88/100 |
| Lantern Bailiff | `DNGS80EC` Upper Works 4 | `08fa98ab` | 91/100 |
| [Vesper Owl](../assets-source/enemies/vesper-owl/staging/runtime/review-contact-sheet.png) | `R0ST0001` Conservatory 4 | `3ada5490` | 91/100 |
| [Coil Snail](../assets-source/enemies/coil-snail/staging/runtime/review-contact-sheet.png) | `R0ST0023` Upper Works 5 | `cb4291ce` | 88/100 |

In runs starting with content version 43, the Coil Snail can replace a Copper Scorpion and the Vesper Owl can replace a Chime Heron. Each has a defensive move and a windup that guarantees its attack next turn. Earlier runs keep their original encounter selection.

Both new rigs use 12 joints and 11 clips. The [generator](../scripts/assets/build-roost-pair.py) embeds base color, packed occlusion, roughness and metallic channels, normal and emission maps. Reimport sampled 353 frames per model. The revised snail recoil keeps the eyes at least 126 mm clear of the shell.

## Authored motion

The Bailiff’s five steel links and pendant have separate joints. Rotation peaks travel from frame 13 at the grip end to frame 16 at the pendant, a lag of 0.10 seconds. The lantern reaches the forward impact at 0.50 seconds and overshoots before settling. Sampled motion kept at least 24 mm of torso clearance and 216 mm of floor clearance. Its weapon socket follows the pendant.

Scarab rake contacts were measured at 0.300 and 0.533 seconds. The shell plates clear one another and four feet stay planted through the rake. Keeper Double Cut closes the left jaw at 0.400 seconds and the right at 0.867 seconds. Reimport checked the tool clearances, planted soles, and the grounded defeat.

The independent review saw a stiff planted lower body on the Bailiff, partial obstruction of the Scarab’s forefeet by the table, and a less distinct head-on Keeper jab. Owner review of the rigs and clips and physical Quest checks remain open.

## Gameplay evidence

Seeded browser encounters mounted the authored actors, played their wind-ups and attacks, reacted to a Strike, and played defeat before returning to exploration. The hit and defeat fixture started the same Strike with the target at 20 and 1 HP. The browser showed the Scarab's two hits 0.250 seconds apart and the Keeper's two hits 0.483 seconds apart, each within one 60 Hz frame of the authored gap. The Bailiff's sweep showed one hit at the lantern's forward contact. Emulated Quest 3 rendered both eyes for each seeded fight and accepted a controller-trigger reward pick after its defeat.

## Exact exports

| Enemy | SHA-256 of current GLB | Source and generation |
| --- | --- | --- |
| Lantern Bailiff | `08fa98abb91cb01649860910005c39389d770435cdd72acf23dad9ef2d14546b` | [Editable rig](../assets-source/enemies/lantern-bailiff/staging/runtime/lantern-bailiff.blend) · [Generator](../scripts/assets/build-lantern-bailiff.py) |
| Mortar Scarab | `6760a274b1e64732b62ca2b2db1d80977f259f9617990f22e9e8e05e8f84254d` | [Editable rig](../assets-source/enemies/mortar-scarab/staging/runtime/mortar-scarab.blend) · [Generator](../scripts/assets/build-mortar-scarab.py) |
| Trellis Keeper | `c0aff4bc245b5e3ee59375b6271911aef1f26a64fa350a434a21e7d4d33e18e4` | [Editable rig](../assets-source/enemies/trellis-keeper/staging/runtime/trellis-keeper.blend) · [Generator](../scripts/assets/build-trellis-keeper.py) |

Run the asset gate against the staging directory with one `--staged-enemy <id>` per enemy. The approved base exports stay in each `staging/base` directory.
