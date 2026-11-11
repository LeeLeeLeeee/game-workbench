# pixel-edits summary - werewolf_sheet / attack (fc41b727-19a8-4bff-b63d-b92a88e52b20)

Counted from `pixel-edits.json` (journal written inside Aseprite by `lua/apply_patch.lua`, one record per changed pixel with before/after RGBA, reason, kind, patch, step). Model: claude-sonnet-5-5 (Claude Sonnet 5.5, effort max).

Total records: **7008** - recolor: 528, redraw: 77, transform: 6403

- **transform** - TRANSFORMED: existing pixels moved/copied/sheared/rebuilt by a rule (block shifts, seam repeat/drop, column compress, shear, anchor copy, debris clear). Not hand drawing.
- **recolor** - RECOLOURED: pixels kept in place but re-mapped to another palette colour inside a stated region (colour consistency with the idle anchor).
- **redraw** - REDRAWN: pixels whose new value was authored by hand (ASCII patch / explicit pixel list) as a drawing decision (ears, chest patch, joints, outline notches, refills, repairs).

## Per frame

| frame | recolor | redraw | transform |
|---|---|---|---|
| F0 | 0 | 0 | 653 |
| F1 | 0 | 15 | 1018 |
| F2 | 111 | 0 | 128 |
| F3 | 141 | 20 | 1789 |
| F4 | 137 | 10 | 256 |
| F5 | 139 | 22 | 971 |
| F6 | 0 | 10 | 933 |
| F7 | 0 | 0 | 655 |

## Per patch (step, frame, kind, pixels, bbox x0,y0,x1,y1, reason)

- `attack-01-bases.patch` / base-F0 / F0 / transform / 653 px / [18, 4, 73, 81] - F0 = exact copy of the natural idle frame 0 (shared anchor); scaffold key 8 had lost the gold eye pixel
- `attack-01-bases.patch` / base-F1 / F1 / transform / 976 px / [18, 4, 73, 81] - F1 anticipation base: idle anchor, chest+head crouch +1, torso rock-back shear (head -4 px, chest -1), tail tip raised 1-2 px, far arm lifted/tucked (-2,-4) behind the torso; neighbour-key ghost paws removed
- `attack-01-bases.patch` / base-F2 / F2 / transform / 128 px / [46, 4, 95, 65] - F2 windup (key 9): neighbour-cell debris removed; far forearm+claw sheared up 3 px so the claw sits near the shoulder
- `attack-01-bases.patch` / base-F3 / F3 / transform / 1661 px / [9, 4, 95, 81] - F3 snap base from key 10: upper body shifted (-3,-1), head reared up 2 px, strike arm split off, shortened 6 columns and bent so the claw is HIGH-FORWARD (~y43); rear foot sheared +4
- `attack-01-bases.patch` / base-F4 / F4 / transform / 256 px / [24, 4, 86, 56] - F4 impact (key 10): debris removed; strike arm split off, shortened 6 columns, bent at the elbow with the forearm sloping down so the claw lands at MID height (~y51) instead of the straight horizontal source arm
- `attack-01-bases.patch` / base-F5 / F5 / transform / 971 px / [19, 4, 86, 81] - F5 follow-through base from key 10: head +2 / chest +1 squash, strike arm shortened 9 columns with a steep inward-down forearm, claw ~y58; rear foot sheared +4
- `attack-01-bases.patch` / base-F6 / F6 / transform / 933 px / [0, 4, 73, 81] - F6 recoil base: idle anchor crouched (head +2, chest +1), forward-lean shear (head +3), tail tip +1, rear foot 2 px toward the lunge stance
- `attack-01-bases.patch` / base-F7 / F7 / transform / 655 px / [0, 4, 71, 81] - F7 = exact copy of the natural idle frame 0 (same anchor as F0)
- `attack-02-harmonize.patch` / harmonize-F2 / F2 / recolor / 111 px / [19, 43, 60, 69] - F2: colour consistency with the idle anchor: rose o->r on near arm and tail, o->B on thighs (key 9/10 over-used o; anchor r~14 %, o~6 %)
- `attack-02-harmonize.patch` / harmonize-F3 / F3 / recolor / 141 px / [13, 43, 47, 70] - F3: colour consistency with the idle anchor: rose o->r on near arm and tail, o->B on thighs (key 9/10 over-used o; anchor r~14 %, o~6 %)
- `attack-02-harmonize.patch` / harmonize-F4 / F4 / recolor / 137 px / [13, 43, 47, 70] - F4: colour consistency with the idle anchor: rose o->r on near arm and tail, o->B on thighs (key 9/10 over-used o; anchor r~14 %, o~6 %)
- `attack-02-harmonize.patch` / harmonize-F5 / F5 / recolor / 139 px / [13, 43, 47, 70] - F5: colour consistency with the idle anchor: rose o->r on near arm and tail, o->B on thighs (key 9/10 over-used o; anchor r~14 %, o~6 %)
- `attack-03-redraw.patch` / ear-gap-F1 / F1 / redraw / 1 px / [56, 29, 56, 29] - close the 1px enclosed gap between the two ears created by the rock-back shear (QA hole)
- `attack-03-redraw.patch` / strike-outline-F3 / F3 / redraw / 2 px / [65, 39, 68, 40] - F3 high-forward claw: close notches in the top outline of the forearm (65,40) and above the hand back (68,39)
- `attack-03-redraw.patch` / tail-crease-F3 / F3 / redraw / 3 px / [31, 58, 33, 58] - fill the 3px see-through pocket where the shifted upper block meets the tail root (QA holes) with dark fur
- `attack-03-redraw.patch` / strike-forearm-F4 / F4 / redraw / 10 px / [68, 45, 71, 48] - F4 contact: draw a real forearm between the elbow and the hand (top outline sloping down from the elbow, fur fill B/b, old thin wrist outline opened up) instead of the thin source wrist
- `attack-03-redraw.patch` / strike-arm-F5 / F5 / redraw / 22 px / [63, 47, 68, 55] - F5 follow-through: widen the thin diagonal upper arm to 4-5 px, add the missing right-hand outline, bring the elbow bulge into the wrist and open the notch between forearm and palm
- `attack-03-redraw.patch` / toe-repair-F6 / F6 / redraw / 10 px / [39, 79, 42, 81] - repair: the rear-foot shear tore the front toes (41..42,79..81) off the foot; re-drew them 2 px left so claw/outline pattern W-K-W is restored
- `attack-04-F3-arc.patch` / F3-arc-revision / F3 / transform / 128 px / [60, 37, 80, 49] - F3 revision 2 after reviewing the measured claw path: strike arm re-split from key 10 with only 3 columns removed and a long low-slope forearm (shoulder->elbow -0.4 px/col, elbow->wrist -0.6 px/col, hand rigid) so the claw centroid rises from y47 (F2) to y42.5 (F3) and then drops to y52.5 (F4); replaces the revision-1 arm
- `attack-05-redraw.patch` / throat-shadow-F3 / F3 / redraw / 15 px / [60, 38, 66, 41] - fill the 15px enclosed see-through pocket between jaw, chest and raised arm with dark fur (throat shadow) - QA holes
- `attack-06-F1-neararm.patch` / near-hand-lift-F1 / F1 / transform / 42 px / [41, 58, 47, 65] - F1 anticipation: near wrist+claw block (x41..47,y60..65) lifted 2 px so the near elbow starts to fold (forearm foreshortened 2 rows)
- `attack-06-F1-neararm.patch` / near-haunch-refill-F1 / F1 / redraw / 14 px / [41, 64, 47, 65] - F1: hand-drawn dark brown haunch fur (b, p accent, K) filling the pixels the lifted near hand uncovered (rows 64-65, x41..47)
