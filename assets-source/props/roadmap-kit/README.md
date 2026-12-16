# Clockwork Spire puzzle mechanisms

These nine assemblies cover the unmarked rows of [Twenty more recipes](../../../docs/puzzle-recipe-book.md#twenty-more-recipes). The existing instrument library supplies static studies and the balance. This kit adds manipulable parts and visible results. The game does not load this staged library yet.

[Three.js view](staging/review-three.jpg) · [Blender high detail](staging/review-high.jpg) · [Reimported GLB](staging/review-reimport.png) · [Changed positions](staging/review-motion.jpg)

The sheets read left to right in table order. The display pose shows every part, including completed clues. Hide the result layers described below before presenting an unsolved mechanism.

| Recipe | GLB root | Assembly and controls |
| --- | --- | --- |
| 3. Cancelled inscription | `CancelledInscription` | Rotate `PolarizerBezel` on Z. Fade `CrossedEngraving` to expose `ShelfMark`. Replace the sample III at `ShelfFace` for a different shelf. |
| 9. Counterfeit counterweight | `CounterfeitCradle` | Either identical `CrestWeight` fits either `TwinSeat`. Pick up by the numbered `TwinEye` and use the existing balance. The rules assign mass. The live three-weight puzzle uses a different set. |
| 12. Ratchet handoff | `RatchetHandoff` | Alternate the left and right stroke handles and release the corresponding pawls. One 36 mm rise of `ClimbingRack` turns the left wheel +22.5° and the right wheel −22.5° about Z. `RackCatch` follows the rack. |
| 13. Mirror-type press | `MirrorTypePress` | Hide `Impression`. Turn `PressSheet` 180° on Y for stamping. Flip `MirrorType` +90° on X, lower `PressRam` 126 mm and turn its windlass on Y. Withdraw the ram and turn the sheet back to read F7. |
| 15. Key behind the grille | `MagneticGrille` | Move `Horseshoe` across the front and align `MagnetFollow` with `KeyBow`. Route the key below the first barrier and above the second. Move its origin to `RetrievalSlot`, then pull it forward. |
| 17. Wax rubbing | `WaxRubbing` | Start with `LaidSheet` and its child `WaxTransfer` hidden. Fit the sheet against `RubbingBed`. Use `WaxTip` on `RubbingFace` to reveal the matching owl. |
| 18. Model and building | `ModelAndBuilding` | Raise `MiniPortcullis` 100 mm by `GatePull`. Use normalized travel for the remote floor gate. The miniature sits on a tabletop. |
| 19. Wrong-floor delivery | `WrongFloorDelivery` | Set `SealedParcel` on `CargoRest` and use its star seal for identification. Press one of the three landing buttons 10 mm inward. Move `DeliveryBasket` 120 mm per local stop. |
| 20. Breath on glass | `BreathOnGlass` | Hide `Condensation` initially. Rotate `SteamValve`, emit from the three `SteamJet` sockets, then fade the frosted layer and its child `TracedDirection` together. Rotate the trace on Z to select a direction. |

## Mounting and materials

Clone individual roots from [roadmap-kit.glb](staging/roadmap-kit.glb). They share the origin in the library. The Blender sources spread them out for editing. The GLB uses metres, +Y up and +Z facing the viewer. Recipes 9, 13 and 18 stand on Y = 0. The other roots lie on the rear mounting plane at Z = 0. The [build report](staging/report.json) records root bounds in metres and each control and socket offset in local millimetres.

The high and low sources use the same original 12-finish atlas. The procedural finish generator writes a 768 × 576 sRGB [albedo](staging/roadmap.albedo.png), linear [tangent normal](staging/roadmap.normal.png) and linear [ORM](staging/roadmap.orm.png) with occlusion, roughness and metallic in RGB. Both sources pack their maps. The library embeds the same PNG bytes. Curved parts use more segments in the high source. There is no high-to-low projection bake. Keep the shared material immutable and clone only the material of a layer that needs a per-instance fade.

## Reproduction and checks

Run from the repository root with Blender 5.2.2 and the installed project dependencies.

```sh
"$BLENDER" -b --factory-startup -t 2 --python-exit-code 1 -P scripts/assets/build-roadmap-kit.py
node scripts/assets/review-roadmap-kit.mjs
```

The generator checks closed mesh edges, triangle area, budgets, embedded maps, reimported transforms and socket parents. It tests the gate inside its arch, the rack against both wheels and a complete key route including extraction. The [browser review](staging/three-review.json) independently loads the staged bytes in Chromium using three.js r187, decodes each texture, compares bounds, validates controls and sockets, and checks pixels in each of the nine views. The kit has 39,822 triangles in 40 primitives, with 2–8 primitives per assembly. Two fresh Blender runs produced the same GLB hash.

All geometry and textures are original scripted work. No external models or paid generation were used. The kit is staged for review. Room placement, interactions, persistence, fallback behavior, headset performance and owner acceptance remain open.
