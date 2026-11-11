# plan.md — zombie_sheet · m2_walk (method 2: Codex keys 4-7 → Claude Sonnet 5.5 Aseprite redraw)

Written BEFORE any drawing patch was applied. Keys: `keys/04..07.png`. 8 frames × 120 ms, loop, in place.
Scaffold: nearest key per slot, whole frame +1 px down so the grounded boot bottoms on y81 (keys sit on y80).
Known debris to remove first (Lua cleanup step): ghost boots of the row above at y1..6 (x35..43, x47..58) in every key.

## Walk idea: slow alternating SHUFFLE, bent spine, limp wrists, drag/pass/contact (no bounce, no floating feet)
| F | role | pose | what has to be drawn |
|---|------|------|----------------------|
| 0 | contact A (key4) | front foot lands heel-first ahead (x≈52-59), rear foot dragging on its toe behind (x≈35-43), spine bent, rear arm forward-ish / front arm trailing | face identity (eye pixel), hands, outline noise |
| 1 | down / drag | weight rolls onto the front leg, body dips 1 px, rear foot peels off the floor and scuffs forward, rear knee bends | rear shin + foot redrawn lower/closer, torso compressed 1 px, arms start to swing |
| 2 | passing A (key5) | support leg under the pelvis, other foot passing just above the floor, knees bent, torso lowest | lifted foot clearly off y81 (bottom ≤ y78) |
| 3 | reach | the passing foot swings forward, shin extends, body rises 1 px, head/arm lag | swing leg redrawn mid-stride, forearms swinging |
| 4 | contact B (key6) | opposite foot lands ahead; other foot drags behind (mirror of F0 in limb roles) | identity + hands |
| 5 | down / drag B | weight onto the new front leg; rear foot scuffs/peels | as F1 with opposite limbs |
| 6 | passing B (key7) | opposite passing pose; lifted foot behind/under | lifted foot ≤ y78, grounded foot on y81 |
| 7 | reach B → loop | swing leg travelling forward toward the F0 landing | leg ends 1 step before F0 contact so F7→F0 reads as one stride |

Rules: only the grounded foot touches y81; lifted foot genuinely lifts; torso may compress; head/face stamped from the identity template
(offset per pose, seams redrawn); no full-image shifts to fake in-betweens; each in-between frame gets deliberate leg + arm drawing.
