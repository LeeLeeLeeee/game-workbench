# plan.md — zombie_sheet · m2_idle (method 2: Codex keys 0-3 → Claude Sonnet 5.5 Aseprite redraw)

Written BEFORE any drawing patch was applied. Source of truth for poses: `method-2/zombie_sheet/keys/00..03.png`
(common-transform 96x84 key poses). Registered `reference.png` is used for IDENTITY only (face, hair, shirt, trousers, boots);
its spread-arm production pose is NOT used anywhere in this clip. 8 frames, 160 ms each, loop.

## What the keys give / what is wrong with them (seen at 12x, ASCII dumps)
* key0 / key3 "natural neutral": good hunched silhouette, arms slack at thigh height. BUT the face is lost (no eye pixel at all,
  hair mass swallows the face), interior `#1e171e` speckle everywhere, hands are blobs.
* key1 exhale: head hangs ~5 px lower and forward; key2 inhale: head ~3 px higher, face drawn (eye at 56,25) but different head shape.
* Keys float: key0-3 grounded at y81 already; (walk/attack keys sit at y80 → +1 px scaffold shift, not relevant here).
* No debris in keys 0-3 (rows 1-3 of the sheet have no neighbour bleed).

## Frame roles (eight real poses, understated heavy breathing; hands always low)
| F | ms | role | what changes vs. the previous pose (to be DRAWN) |
|---|----|------|------------------------------------------------|
| 0 | 160 | **natural slack hunch (ANCHOR)** – also becomes attack F0/F7 | identity restored: head redrawn from reference face language (eye `#f0e3bd`, brow, nose, tooth, pointed jaw); shirt/arm/boot clean-up |
| 1 | 160 | exhale begins | head sinks 1 px, jaw tucks, shirt front/hem drops 1 px, hands lag |
| 2 | 160 | deepest exhale (key1) | chest compressed, shoulders slump forward, head lowest, wrists swing slightly forward by inertia |
| 3 | 160 | low hold | stays low, but rib cage starts refilling (front hem +1 px up), hands settle back, hair tuft trails |
| 4 | 160 | rise | chest/shoulders lift, head still trailing low, shirt hem lifts |
| 5 | 160 | full inhale (key2) | chest and shoulders highest, head 1-2 px above neutral, hands drift behind the hip line |
| 6 | 160 | settle | head trails down first, chest eases, hand pendulum swings forward |
| 7 | 160 | return | almost F0 but hem/hand/hair micro-offsets so the loop F7→F0 closes without a pop or a double frame |

## Method
1. scaffold (before/): nearest key per slot + one whole-frame vertical shift to ground y81 (no-op here). NOT counted as drawing.
2. Aseprite Lua patches (`lua/apply_patch.lua`, `Image:drawPixel`) – head identity, shirt/arm/hand redraw on the anchor, then
   deliberate local drawing for F1/F3/F4/F6/F7 (head tilt, jaw, hair strands, shirt hem, wrists/hands, shoulder line) with occlusion resolved.
3. Legs/boots stay planted (breathing only); keep ground row y81.
