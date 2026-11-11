# plan.md — werewolf_sheet · m2_walk (method 2: Codex keys 4-7 → Claude Sonnet 5.5 Aseprite redraw)

Written BEFORE any drawing patch was applied. Keys `keys/04..07.png`; 8 frames × 100 ms; loop; in place; to screen-right.
Scaffold: nearest key per slot, whole frame shifted +3 px (keys 4-6) / +4 px (key 7) so paw bottoms sit on y81. Row-above ghost paws
at y1..5 and neighbour bleed are removed first (Lua cleanup step).

## Controlled digitigrade STALK: contact – compress – pass – extend, elbows bent with claws swinging near the hips, tail counters the stride
| F | role | change to be drawn |
|---|------|--------------------|
| 0 | contact A (key4) | front paw lands (x≈60-73), rear leg trails with long thigh-shin line to x≈31; torso leans forward; tail high behind | gold eye, claws, outline |
| 1 | compression | body drops 1-2 px as weight loads the front leg; rear heel lifts, rear foot peels; near arm starts forward, tail tip lowers | legs + tail tip redrawn |
| 2 | passing A (key5) | support leg vertical under pelvis, other foot lifted by the knee (bottom ≤ y76), torso upright and compact | |
| 3 | extension | swing foot reaches forward, support leg pushes, body rises 1 px, arm/claws swing back | swing leg redrawn mid-reach |
| 4 | contact B (key6) | opposite paw lands ahead, rear leg trails | |
| 5 | compression B | as F1 with opposite limbs; tail tip counter-moves | |
| 6 | passing B (key7) | opposite foot lifted high behind the support leg | |
| 7 | extension B → loop | swing paw travelling forward ending one step before F0 contact | |
Rules: only the grounded paw touches y81; lifted paw genuinely lifts; no whole-image bobbing with static legs; tail follows with its own drawing.
