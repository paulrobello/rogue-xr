# Puzzle controls with tracked hands

Use either hand. Bring thumb and index finger together to pinch. The small aiming dot shows where a distance pinch will land. The thumb and middle finger control the travel rings separately.

A near pinch uses the midpoint between thumb and index finger. Once a nearby action takes the pinch, releasing it cannot also select the object behind it. The raised reservoir key keeps its original pickup range and waits for pinch completion. A nearby hand can pull the maker’s mark in Pressure Works. Aiming at it and pinching also opens the drawer.

## Interaction review

The table records the input paths in the game. It does not measure comfort or reach on a physical headset.

| Puzzle | Direct pinch | Point and pinch |
| --- | --- | --- |
| Pressure Works | Collect readings, turn valves, prime the pump, pull the maker’s mark and take the reward | Select the slips, controls, mark and reward |
| Watchmaker’s Music Box and Upper Works Chimes | Wind, strike each bell and take the seal | Select the same targets |
| Music Salon | Pinch the music book or a key | Select the book by the harp to keep a copy, then play the numbered keys |
| Light window and brass cache | Take the loose brass key | Reveal and collect the window cache, then select the lock and lid |
| Book secret and Keeper’s commissions | Take the book key, operate the cabinet, handle the ledger and supplies | Select the same objects and stamp |
| Calibration order | Take the chart, winding key and parts, operate the gear train or orrery | Select the diagram, parts, controls and reward |
| Counterweight and Pendulum Rendezvous | Take and place weights, operate the balance, arms and trial | Select the same controls |
| Service door | Knock the required count and pull the catch | Select the brass circle, wait for the catch, then select it |
| Dispatch and Speaking Pipes | Set and send, then operate the receiver | Read the return slip and select the controls |
| Valvehouse and Armory Alcove | Take and fit the gasket, operate the valve, wind or challenge the harness | Select the same controls |
| Spring Tension, Dark Circuit and Drum Gallery | Set and test the mechanism | Read the score and operate the controls |
| Reservoir and Shadow Stencil | Operate the valves and key, fit the plate and adjust the projector | Select the service note, controls, key, locks and lid |
| Glasshouse, clock, alchemy, formula and archive | Collect ingredients, inspect evidence, brew, take and apply the potion | Select the same targets, including the portrait and record |
| Prism Annex | Operate the prism, latches and Light Bench | Read the order slip, turn the prism and select each lit mark |
| Stone Reliquary | Use the aiming dot for the rubbing and seal | Select the rubbing, then pinch and hold to trace the seal |
| Borrowed Light | Collect and fit parts, turn mirrors and adjust the dial | Copy the glyph, pinch and hold on the seal, trace and release |

## Regression checks

Run the [emulated Quest journeys](../scripts/xr-emu/README.md) against the development server. The organ journey alternates hands, plays a wrong key, retries, switches to distance input and checks that free play pays no second reward. The reservoir journey tests both direct pickups and the key and label at range. The general hand journey covers menu, travel and combat input that shares the same select events.
