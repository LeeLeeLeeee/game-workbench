# plan.md — zombie_sheet · m2_attack (method 2: Codex keys 8-11 → Claude Sonnet 5.5 Aseprite redraw)

Written BEFORE any drawing patch was applied. Keys: `keys/08..11.png`. 8 frames, ms = [100,100,140,45,100,65,110,160], NON-loop.
Scaffold: nearest key per slot, +1 px down (ground y81). Debris of the row above (y1..6) removed first.
**F0 and F7 are the same natural idle anchor** (zombie idle F0): copied via Lua cel copy from the idle draft after that anchor is finished.

## Desperate reaching grab to screen-right (no VFX)
| F | ms | role | drawing needed |
|---|----|------|----------------|
| 0 | 100 | idle anchor (natural slack hunch) | cel copy from idle F0 (transform) |
| 1 | 100 | anticipation | weight shifts back onto the rear leg, shoulders pull back, elbows begin to bend and rise, head lifts; arms redrawn between hang and windup |
| 2 | 140 | windup (key9) | strongest recoil: torso upright/back, knees bent, elbows bent with hands at chest height; face identity restored |
| 3 | 45 | snap (in-between) | torso lunges forward ~half way, rear leg pushes, arms half extended with forearms leading, head thrust: fast breakdown pose drawn by hand |
| 4 | 100 | impact (key10) | longest reach: both arms at shoulder level far right, hands open, back leg extended, body leaning ~35°; fingers drawn |
| 5 | 65 | follow-through / grab | hands close (grab), torso still forward but lowering, elbows start to draw in |
| 6 | 110 | recoil | elbows pull inward, torso rises, weight settles back, arms drop toward chest/hip |
| 7 | 160 | idle anchor again | cel copy from idle F0 (identical to F0) |
Only grounded foot rows touch y81; rear foot stays planted during the lunge (no sliding feet: drawn as toe-drag only where the stance widens).
