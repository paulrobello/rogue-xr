# Clockwork fauna

[Concept sheet](enemies.png) generated with OpenAI image generation on 2026-12-11 using the [locked automaton reference](../../style/locked/L-automaton.png). This sheet guides original Blender work. The figures are shown at different scales.

## Copper Scorpion

A low Upper Works automaton with a segmented copper shell, eight walking legs and two ruby-set pincers. Leave open space between the arched tail and the shell so the player can see the spring compress from across the table. Offset the tail to one side in the frontal pose so it never hides the eyes or amber core.

The pincers snap twice. For the heavy attack the spring winds tight for a turn before the tail strikes. The shell opens on the strike, giving the player a chance to exploit the exposed stance. On defeat the legs fold outward and the spring unwinds.

## Chime Heron

A tall Conservatory automaton with an articulated S-shaped neck, porcelain wing plates edged in brass and three independently suspended chimes. Keep the head slightly turned so the beak reads at seated eye height. The breast lamp stays visible between the folded wings.

The heron raises one foot and closes its wings to guard. The planted foot anchors the next turn's neck lunge. The chimes trail the body and swing past it as the neck retracts. A hit fans the wing plates apart. On defeat the knees buckle and the neck folds against the breast.

## Combined review, 2026-12-11

[Motion comparison](../../../docs/verification/clockwork-fauna.mp4) shows both exported actors in the Three.js animation mixer under studio lighting. The combat captures below show the actual game in Chromium with Metal at 1600 × 1000. Start a fresh run with seed `GEAR0001`. Earlier saves keep their encounter pools. Eligible solo fights on each floor have a one-in-three chance of drawing that floor's new enemy.

| Encounter | Capture | Triangles | Bones | Independent review |
| --- | --- | ---: | ---: | ---: |
| [Copper Scorpion](../../enemies/copper-scorpion/provenance.json) | [Upper Works, room index 1](../../../docs/verification/copper-scorpion-combat.jpg) | 23,860 | 39 | 92/100 |
| [Chime Heron](../../enemies/chime-heron/provenance.json) | [Conservatory, room index 4](../../../docs/verification/chime-heron-combat.jpg) | 18,300 | 17 | 93/100 |

Both enemies use four image-free materials with vertex colors and metal/roughness factors. Each rig has one joint influence per vertex, a fixed root and 11 clips. Idle, attack, hit, death and frozen are joined by a warning and action for each of three moves. The combat test measures the strike at the authored impact frame. The stinger advances 40 cm and the beak advances 54 cm. The chimes can briefly overlap one another during motion.

The editable Blender files, pose sweeps, reimport reports and five review renders per model are under each enemy's `staging/runtime` directory. To rebuild in an isolated checkout, run Blender 5.2.2 with `--background --factory-startup --python-exit-code 1 --python scripts/assets/build-<id>.py`. Each generator writes both staged and public files. Regenerate review evidence and hashes before accepting a rebuild.

Paul approved both models, rigs and animations in the combined review on 2026-12-11. Physical Quest testing remains open. Desktop captures establish appearance and behavior only.
