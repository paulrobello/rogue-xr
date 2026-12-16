# Clockwork Spire salon displays

[Reimported GLB](staging/review-reimport.jpg) · [High detail](staging/review-high.jpg) · [Reverse view](staging/review-rear.jpg) · [Build report](staging/report.json)

The EEVEE sheets show each room's main display above its companion. The first two sheets use the same camera and lights.

| Room | Upper row | Lower row | Pair triangles |
| --- | --- | --- | ---: |
| Meridian Observatory | `MeridianGlobe` | `SurveyScope` | 20,168 |
| Music Salon | `GrandOrgan` | `SalonHarp` | 21,576 |
| Glasshouse | `GlassGarden` | `BotanicalBench` | 24,832 |

Clone individual roots from the [runtime library](../../../public/assets/props/salon-kit/salon-kit.glb). All six share floor-centred origins in metres, +Y up and +Z forward. The editable sources spread them apart for review. The displays are static scenery. Each mesh uses one primitive and shares the same opaque material. Keep the material and maps immutable across clones.

The geometry and textures are original scripted work based on [Gilded Lamplight](../../../docs/art-bible.md) and the [study reference](../../style/locked/L-study.png). No external model, paid generation or third-party texture was used. The high and low meshes use the same procedural twenty-finish atlas. Tessellation changes with detail level. Surface detail comes directly from the atlas and vertex shading, without a high-to-low projection pass. The glasshouse uses an open front, arched brass ribs and opaque painted glass on the sides, canopy and back.

The four embedded 640 × 800 PNGs encode sRGB albedo and emission, linear tangent normals and a linear ORM map with occlusion, roughness and metallic in RGB. A twelve-ray contact test per vertex supplies local cavity shading through `COLOR_0`. Blender packs the maps into both source files. The GLB uses 7,045,428 bytes. The uncompressed textures occupy 10,922,512 bytes as RGBA8 including mip levels.

## In-game review

The [seated views](../../../docs/dungeon-showcase.md#three-furnished-side-rooms) use the shipped GLB in the game’s timber rooms. Each floor loads its own rug and pair of backlit stained glass panels from the [six original designs](../salon-rugs/review.jpg). The [surface generator](../../../scripts/assets/build-salon-rugs.py) produces their SVG sources and WebPs. Run it with `uv run --script scripts/assets/build-salon-rugs.py` from the repository root.

Independent Astra review of the desktop gameplay views used the project's 80/100 minimum. The column pairs below count the complete room geometry, including instancing, for two fresh runs in Chromium with Metal. Each room used 16 materials. The figures describe room content, not headset frame rate.

| Room | Score | `DNGS80EC` triangles | `W0000000` triangles |
| --- | ---: | ---: | ---: |
| Music Salon | 84 | 83,596 | 70,028 |
| Meridian Observatory | 87 | 82,524 | 68,956 |
| Glasshouse | 87 | 82,158 | 95,726 |

The side pipes read flatter than the main organ. The telescope foot shadow remains dark between the legs. The larger plants overlap slightly from the entrance. Owner review and physical Quest checks are pending.

## Rebuild

Run the [generator](../../../scripts/assets/build-salon-kit.py) from the repository root with Blender 5.2.2 LTS.

```sh
"$BLENDER" -b --factory-startup -t 2 --python-exit-code 1 -P scripts/assets/build-salon-kit.py
```

Append `-- --geometry` for a low-detail geometry pass or `-- --promote` to replace the runtime GLB after validation. The generator checks closed edges and triangle areas, embedded image bytes and channel bindings, budgets, ground contact, centred pivots and every imported root's identity transform. It joins coincident seam vertices for the support test and checks that each display forms one connected assembly within 0.1 mm. Two independent exports produced identical GLB bytes. Owner approval and headset performance are separate from the Blender checks.
