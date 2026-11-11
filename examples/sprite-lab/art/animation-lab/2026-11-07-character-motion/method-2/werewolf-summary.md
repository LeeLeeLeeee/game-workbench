# werewolf_sheet — method 2, IDLE + ATTACK (Codex key poses → Claude Sonnet 5.5 redraw in Aseprite)

Scope of this file: **idle and attack only**. Walk belongs to a separate worker (`work-walk/`, `werewolf-walk-summary.md`); I did not edit the walk draft, its results, or `work-walk`. (Before the scope change I sent one `clip.py heartbeat` to the walk request and exported its draft frames read-only into my own `work/cur/`; nothing in the walk request was edited.)

## Who/what actually did the work
- Model: Claude Sonnet 5.5 (`claude-sonnet-5-5`), effort max, Claude Code CLI (see `executor.json`, `werewolf-run.jsonl`, `werewolf-revision-run.jsonl`). No image generator, Codex, `gen.sh`, other model or subagent was called by me. All key poses (`keys/00..11.png`) were generated earlier by the parent Codex.
- Drawing/applying: every pixel change was applied **inside Aseprite 1.3.18.6-dev** by `aseprite -b --script lua/apply_patch.lua` (`Image:drawPixel`, cel replaced, `saveAs draft.aseprite`), journalled per pixel (before/after RGBA, reason, kind, patch, step) in `pixel-edits.json`. Python (numpy/Pillow) only planned and previewed. Draft mode is RGB (RGBA), never indexed.
- Aseprite proof: preflight `aseprite_io.py check` → `{"ok": true, "route": "workbench"}`; 10 apply runs (idle 4, attack 6), each followed by an Aseprite re-export and `verify: Aseprite output == compiled expectation`; final `clip.py review` returned `{"ok": true}` for both requests (status `review`, `sheet.png` 768x84 RGBA, `result.json` with matching png/aseprite/request SHA-256, durations exact). Nothing was approved or published.

## Files
Request folders (`examples/sprite-lab/art/make/.animations/c0ee59683e84c838/…`):
- idle `729ebd95-1a1d-41df-a4ff-194ace85b39c`, attack `fc41b727-19a8-4bff-b63d-b92a88e52b20`: `draft.aseprite` (editable), `sheet.png`, `result.json`, `status.json` (=review), `plan.md` (+Addendum A before drawing, +as-built notes), `review.md`, `review/` (1x/4x light/dark strips, onion overlays, `claw-path.png` for attack), `pixel-edits.json`, `pixel-edits-summary.md/.json`, `before/` (scaffold evidence).
- Comparison copies (byte-identical to the reviewed files): `method-2/werewolf_sheet/idle.png`, `idle.aseprite`, `attack.png`, `attack.aseprite`.
- Work folder `method-2/werewolf_sheet/work/`: `tool.py` (apply/export/view driver), `wwlib.py`, `idle_plan.py`, `attack_plan.py`, `qa.py`, `review_images.py`, `summarize_edits.py`, `lua/apply_patch.lua` (+ root's `plain()` logging fix, see `ROOT-LOGGING-FIX.md`), `lua/export_frames.lua`, `patches/{idle,attack}/*.patch.txt` + `*.job.json`, `history/` (draft + journal backup before every step), `logs/`.

## What was drawn (honest breakdown)
Journal counts: **idle 6378 records = 6292 transform + 86 redraw**; **attack 7008 records = 6403 transform + 528 recolour + 77 redraw**. Most pixels in every frame are *transformed* source pixels (moved/sheared/rebuilt by a rule); hand-authored decisions are a small share. Kinds are kept separate in the journal (`pixel-edits-summary.md` lists every patch with bbox and reason).

IDLE (8 × 160 ms, loop) — built on ONE body drawing, the K0 anchor (K1/K2/K3 pixels not pasted: ±4 px amplitude, different fur, K3 had no eye). Transform: head/chest blocks move 1 px with a neck seam (y41/42) and waist seam (y54) that squash/stretch, tail-tip block ±1, far claws ±1 with one frame of lag. Redraw: ear lean (back / half / one row taller), cream chest patch (17 W px at deepest exhale … 27 at full inhale), closed the 1px ear gap, F3 changed so it is not a duplicate of F2 (10 px). Result: subtle 1 px breathing, planted feet identical in all frames, eye + claws kept.

ATTACK (100,100,140,45,100,65,110,160 ms, non-loop) — F0 and F7 are byte-identical to idle F0.
- F1 anticipation: crouch, torso rock-back shear, tail raised, far arm lifted/tucked 4 px, near wrist+claws lifted 2 px (haunch refill drawn).
- F2 windup = key 9 (debris removed, far claw sheared up to shoulder height).
- F3/F4/F5 = key 10 body with the strike arm split off and rebuilt per frame (shortened, bent, two-slope shear, composited behind the torso): measured claw centroids F2 (60.9, 47.3) → F3 (77.8, 42.5) high-forward → F4 (77.8, 52.5) mid-height contact with bent elbow → F5 (73.8, 59.5) lower and inward; head rears in F3, squashes in F5. Hand-drawn: elbow/forearm/wrist connection and right-hand outline (F4 10 px, F5 22 px), notches, throat shadow, tail seam (F3), toe repair (F6).
- F6 recoil: idle anchor crouched with forward lean, rear foot toward the lunge stance.
- Recolour: keys 9/10 over-used rose `o` (10.5–11.8 % vs 5.8 % anchor, 2.9 % registered reference); near arm + tail `o→r`, thighs `o→B` (region-limited), so F2..F5 match the idle palette balance.
- The first prototype (F3/F4/F5 = same horizontal arm) was rejected by the parent and replaced; two further F3 variants (hand 2 px higher / wrist-cocked) were tried in preview and **not applied** because the claw collided with the nose/jaw.

## Validation (all measured from Aseprite-exported frames)
Both clips: 8 frames, 96x84, exact timings, exact 11 source colours (0 off-palette), alpha only 0/255, 1 connected component and 0 enclosed holes per frame, gold eye pixel in every frame, lowest row y81, no identical frames (except attack F0=F7 by design). QA found and I repaired: ear gap (idle F2/F3, attack F1), tail/hip pocket (attack F3), detached toes (attack F6), throat pocket (attack F3). Validator success is not a claim of visual quality.

## Remaining limitations (exact)
Idle: motion is only 1 px (as the prompt asked, but subtle); hand-drawn share is small (86 px); F2→F3 differs by only 10 px; legs, near claws and mane are static; the near ear's back edge has no outline (inherited from K0).
Attack: hand/claw pixels in F3/F4/F5 are key 10's hand translated, not re-oriented (claws always point down-right; F5 should turn more inward); arm fur texture is the same source arm in all three frames; F3's apex is only 4.8 px above F2 and F3/F4 claws share the same x (F3→F4 reads as a chop); rear foot slides up to 9 px (x31..42 → 22..32 → 31..42) and the front foot steps 3 px forward for F2..F5 with a 4 px longer toe than idle; F2 (key 9: chest toward camera, curled tail) to F3 (key 10: profile lunge) pops in torso/tail drawing; F5→F6 is the largest jump (1443 px); F1/F6 are transform-heavy (F1 ears not flattened); the recolour flattened thigh rim highlights and F2..F5 still carry a bit more plum (p 8.6–9.0 % vs 7.8 %); on a dark background the near-black outline disappears (palette property).

## Command failures / incidents
- System `python3` has no Pillow → used `/Users/iyeonghyeon/.pyenv/shims/python3` throughout (not an Aseprite error).
- `lua/apply_patch.lua`: Aseprite `json.decode` returns userdata; the original journal append could reset records / null nested metadata. Root patched it (`plain()`); I re-verified the idle journal afterwards (3 steps, 6368 records intact at that time; now 4 steps, 6378). Root planned to merge earlier history journals; `history/*.pixel-edits.json` are untouched.
- Two harmless shell slips during analysis (BSD `sed -i` argument order with no file written; `ls --time-style` unsupported on macOS).
- No Aseprite crash, no failed apply, no restored-from-history rollback.

## If rework is requested (cheapest first)
1. Re-orient the F5 claws (down/inward) and fan the F3 claws — ASCII patch on the hand windows only. 2. Redraw the F2 torso/tail to the F3..F5 drawing (or vice versa) to remove the key 9/10 pop. 3. Hold the rear foot nearer x25..36 across F2..F5 to shorten the lunge slide. 4. Add 1–2 px of near-arm/knee motion to idle.
