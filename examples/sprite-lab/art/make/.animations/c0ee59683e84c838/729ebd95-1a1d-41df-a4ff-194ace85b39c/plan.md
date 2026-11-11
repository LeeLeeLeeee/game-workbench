# plan.md — werewolf_sheet · m2_idle (method 2: Codex keys 0-3 → Claude Sonnet 5.5 Aseprite redraw)

Written BEFORE any drawing patch was applied. Keys: `keys/00..03.png`, identity from `reference.png` (muzzle, upright ears, yellow eye,
rose-brown fur + dark tufts, cream chest patch, curved tail to the left, ivory claws). The registered spread-arm pose is NOT used.
8 frames × 160 ms, loop. Scaffold: nearest key per slot, whole frame shifted +2 px so the paw bottoms sit on y81 (keys float at y79).

## Compact coiled alert stance: elbows DOWN close to ribs, claws dangling at/below waist, bent knees, low shoulders, restrained breathing
| F | role | change to be drawn |
|---|------|--------------------|
| 0 | natural alert coil (ANCHOR, also attack F0/F7) | eye pixel (gold), muzzle + nose, ears, 1x claw pixels on both hands and toes, fur outline clean-up |
| 1 | exhale begins | chest/mane drop 1 px, head eases down, ear tips lean back 1 px, tail tip starts lifting |
| 2 | deepest exhale (key1) | chest lowest, shoulders low, head lowest; tail tip counter-moves up/left |
| 3 | low hold | stays low; ribs start refilling; claws hang 1 px lower (relaxed) |
| 4 | rise | chest lifts, mane lifts, head trailing; tail tip eases back |
| 5 | full inhale (key2) | chest expanded and highest, head/ears most attentive, cream chest patch largest; tail tip lowest |
| 6 | settle | chest eases, head trails, claws drift up 1 px |
| 7 | return | near F0 with micro-offsets (mane, claws, tail tip) so the loop closes without a doubled frame |
Hands stay below the waist in every frame; legs keep planted digitigrade stance (grounded paws on y81).


## Addendum A — measured facts and chosen drawing method (written by the werewolf animator AFTER studying the keys, BEFORE the first patch was applied)

Measured on the 12 keys (shifted to ground y81):
- Idle keys K0..K3 keep both planted feet within ±1 px of x31-42 / x54-65, so the lower body (legs, tail root) can stay planted in every idle frame.
- K3 has **no gold eye pixel** (identity lost); K1/K2 move head and chest ±4 px from K0 (ear tips y29 / y21 vs y25) and K1 contains an enclosed hole between arm and torso; their fur clusters differ from K0. The prompt asked for a restrained loop ("chest lowers 1 logical pixel").
- Therefore the clip is built on ONE body drawing (the K0 anchor) and the key poses K1/K2 are used as pose *direction* (K1 = chest/head lowest, ears back, tail tip up, smaller cream patch (16 W px); K2 = chest/head highest, ears alert, tail tip down, larger patch (26 W px)); their pixels are not pasted, so fur does not boil between frames.

How the 8 frames are produced (all applied inside Aseprite through Image:drawPixel, every pixel journalled):
1. TRANSFORM step: rows above the waist (y<=54) move as a block and rows above the neck seam (y<=41) move by a second offset, torso squashes/stretches by repeating/dropping the seam row; the tail tip block (x<=27) moves 1 px vertically. Schedule (TD=chest/shoulders, HD=head, both px; + = down): TD 0,+1,+1,+1,0,-1,-1,0 ; HD 0,0,+1,+1,+1,0,-1,-1 ; tail tip 0,0,-1,-1,-1,0,+1,+1 (counter-move with one-frame lag); far claws follow the chest with one-frame lag.
2. REDRAW step (hand-authored pixels): cream chest patch grows/shrinks (target 17 W px at deepest exhale, 27 at full inhale), ear tips lean back (exhale) / one pixel taller (full inhale), plus seam clean-up wherever the transform left a jog.
F0 stays the anchor (and is the exact source of attack F0/F7); F7 differs from F0 by head +/-1 and the tail tip so the loop closes without a doubled frame.


## As-built notes (written after the clip was finished and reviewed)
- Applied through Aseprite in 4 steps: idle-01-warp (transform: rebuild F1..F7 on the K0 anchor), idle-02-redraw (ear shapes + chest-patch pixels), idle-03-cleanup (1px ear gap), idle-04-F3-distinct.
- Difference from the schedule above: F3 had come out pixel-identical to F2 (same parameters). idle-04 changed F3 to ears 'half lean' + chest patch refilled by 2 px (10 px redrawn), so no two frames are identical (F2->F3 is still only 10 px: a near-hold).
- F0 is the K0 anchor, unchanged except the scaffold's ground shift; attack F0/F7 are exact copies of it.
- Final journal: 6378 records = 6292 transform + 86 redraw. See review.md for the honest limitations (subtle 1 px amplitude, few hand-drawn pixels, K1/K2/K3 pixels not pasted).
