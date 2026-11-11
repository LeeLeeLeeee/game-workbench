# plan.md — werewolf_sheet · m2_attack (method 2: Codex keys 8-11 → Claude Sonnet 5.5 Aseprite redraw)

Written BEFORE any drawing patch was applied. Keys `keys/08..11.png`; 8 frames, ms = [100,100,140,45,100,65,110,160], NON-loop.
Scaffold: nearest key per slot, +4 px so paws sit on y81. Row-above ghost paws and neighbour-cell tail/claw fragments are removed first.
**F0 and F7 are the same natural idle anchor** (wolf idle F0) – Lua cel copy after the idle anchor is finished.

## Torso-coiled rightward claw slash (body and claws only, no slash VFX)
| F | ms | role | drawing needed |
|---|----|------|----------------|
| 0 | 100 | idle anchor | cel copy (transform) |
| 1 | 100 | anticipation | weight rocks back, near elbow folds and rises, shoulders/torso start to coil away from target, ears flatten 1 px |
| 2 | 140 | windup (key9) | deepest coil: torso twisted back, elbow folded, claws at chest, tail curled up, knees low |
| 3 | 45 | snap | torso uncoils forward, near arm half-swung (elbow leading, claws trailing), tail whips down: hand-drawn breakdown |
| 4 | 100 | impact (key10) | near arm fully extended to the right at shoulder height, claws spread (ivory pixels), other claw guarding ribs, rear leg driving |
| 5 | 65 | follow-through | claw sweeps down and through, torso over front foot, head low |
| 6 | 110 | recoil | arm recoils to the waist, torso rising, weight settling back, tail settling |
| 7 | 160 | idle anchor again | cel copy (identical to F0) |


## Addendum A — claw-ARC design and drawing method (written by the werewolf animator BEFORE the first attack patch was applied; revised after the parent's review of the first prototype)

Review finding that drives this addendum: the first prototype made F3/F4/F5 the same straight horizontal source arm (key 10 is a ~28 px stretched tube) -> it read as a push. This is a compact predator's claw SWIPE, so the strike claw must travel on an arc and the arm must be shorter and bent.

Claw (hand-centre) targets, 96x84 px, y grows downward:
| F | ms | hand centre | forearm direction | what is drawn |
|---|----|-------------|-------------------|---------------|
| 0 | 100 | (63,62) idle hang | down | exact copy of idle frame 0 (anchor) |
| 1 | 100 | far claw lifted to ~(63,56) | up-forward | crouch, torso rocks back, far arm lifted/tucked behind torso, tail raised |
| 2 | 140 | (61,~46) near the shoulder | up-right, elbow tucked | key 9 coil; far forearm tilted up 3 px so the claw is at shoulder height |
| 3 | 45 | (~72,43) HIGH-FORWARD | rising | key-10 arm split off, shortened 6 columns, upper arm rising / forearm rising, head rears up so the arm clears the jaw |
| 4 | 100 | (~79,51) MID, furthest forward | sloping down ~45 deg | same arm shortened 6 columns with a bent elbow (no straight tube), claws spread |
| 5 | 65 | (~72,58) LOWER and INWARD | steep, down | arm shortened 9 columns, forearm steep, head/chest squash over the front foot |
| 6 | 110 | (63,62) waist | down | crouched settle, forward-lean shear, arm back at the waist |
| 7 | 160 | (63,62) idle hang | down | exact copy of idle frame 0 (anchor) |
Counter-arm: the near (tan) arm stays folded at the ribs in F2..F5 (it moves with the torso block); torso: coil (F2) -> uncoil/rear (F3) -> lunge (F4) -> compress over the front foot (F5) -> forward-lean settle (F6).
Method: (1) TRANSFORM step in Aseprite Lua: anchor copies, debris removal, key-10 strike arm split into its own layer, column compression + two-slope vertical shear (shoulder->elbow, elbow->wrist; hand rigid), composited behind the torso, block shifts, rear-foot shear. (2) RECOLOUR step: keys 9/10 over-use rose 'o' (10-12 % vs 5.8 % in the anchor / 2.9 % in the registered reference); on near arm + tail 'o'->'r', on thighs 'o'->'B' (region-limited, logged as kind=recolor). (3) REDRAW steps: hand-authored pixels for elbow/wrist/claw connections, thin upper arm in F5, outline notches, ears, seam rows. Every pixel is journalled; transform/recolor/redraw are kept separate in pixel-edits.json.


## As-built notes (written after the clip was finished and reviewed)
- Applied through Aseprite in 6 steps: attack-01-bases (transform), attack-02-harmonize (recolour), attack-03-redraw (hand-authored joint/outline/repair pixels), attack-04-F3-arc (F3 re-split with a longer low-slope forearm after the claw-path measurement showed only ~3 px apex), attack-05-redraw (throat pocket under the raised arm), attack-06-F1-neararm (near wrist+claws lifted 2 px, then haunch refill by hand).
- Measured claw centroids (cream claw pixels) vs the targets in Addendum A: F2 (60.9,47.3) [target (61,46)], F3 (77.8,42.5) [(72,43)], F4 (77.8,52.5) [(79,51)], F5 (73.8,59.5) [(72,58)]. F3 ended further forward than planned because a longer, flatter forearm was the only way to get the claw clearly above F2 without touching the jaw; consequently F3 and F4 share the same x.
- F1 additionally lifts the near wrist/claws 2 px; F6 became a forward-leaning crouch (head +2, chest +1, lean shear) instead of the plain exhale settle first sketched.
- Final journal: 7008 records = 6403 transform + 528 recolour + 77 redraw. Attack F0/F7 are byte-identical to idle F0. See review.md for the limitations.
