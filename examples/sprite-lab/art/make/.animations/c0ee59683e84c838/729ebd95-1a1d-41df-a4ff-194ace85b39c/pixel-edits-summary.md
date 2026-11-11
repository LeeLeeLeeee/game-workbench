# pixel-edits summary - werewolf_sheet / idle (729ebd95-1a1d-41df-a4ff-194ace85b39c)

Counted from `pixel-edits.json` (journal written inside Aseprite by `lua/apply_patch.lua`, one record per changed pixel with before/after RGBA, reason, kind, patch, step). Model: claude-sonnet-5-5 (Claude Sonnet 5.5, effort max).

Total records: **6378** - redraw: 86, transform: 6292

- **transform** - TRANSFORMED: existing pixels moved/copied/sheared/rebuilt by a rule (block shifts, seam repeat/drop, column compress, shear, anchor copy, debris clear). Not hand drawing.
- **redraw** - REDRAWN: pixels whose new value was authored by hand (ASCII patch / explicit pixel list) as a drawing decision (ears, chest patch, joints, outline notches, refills, repairs).

## Per frame

| frame | redraw | transform |
|---|---|---|
| F1 | 9 | 187 |
| F2 | 19 | 1090 |
| F3 | 29 | 1090 |
| F4 | 7 | 1161 |
| F5 | 2 | 1136 |
| F6 | 17 | 1128 |
| F7 | 3 | 500 |

## Per patch (step, frame, kind, pixels, bbox x0,y0,x1,y1, reason)

- `idle-01-warp.patch` / warp-F1 / F1 / transform / 187 px / [35, 42, 62, 54] - F1: rebuilt on the K0 anchor: head dy=+0, chest dy=+1 (seam rows squash/stretch), tail-tip block dy=+0, far-claw block dy=+0
- `idle-01-warp.patch` / warp-F2 / F2 / transform / 1090 px / [18, 26, 73, 81] - F2: rebuilt on the K0 anchor: head dy=+1, chest dy=+1 (seam rows squash/stretch), tail-tip block dy=-1, far-claw block dy=+1
- `idle-01-warp.patch` / warp-F3 / F3 / transform / 1090 px / [18, 26, 73, 81] - F3: rebuilt on the K0 anchor: head dy=+1, chest dy=+1 (seam rows squash/stretch), tail-tip block dy=-1, far-claw block dy=+1
- `idle-01-warp.patch` / warp-F4 / F4 / transform / 1161 px / [18, 21, 71, 81] - F4: rebuilt on the K0 anchor: head dy=+1, chest dy=+0 (seam rows squash/stretch), tail-tip block dy=-1, far-claw block dy=+1
- `idle-01-warp.patch` / warp-F5 / F5 / transform / 1136 px / [18, 21, 71, 81] - F5: rebuilt on the K0 anchor: head dy=+0, chest dy=-1 (seam rows squash/stretch), tail-tip block dy=+0, far-claw block dy=+0
- `idle-01-warp.patch` / warp-F6 / F6 / transform / 1128 px / [18, 21, 71, 81] - F6: rebuilt on the K0 anchor: head dy=-1, chest dy=-1 (seam rows squash/stretch), tail-tip block dy=+1, far-claw block dy=-1
- `idle-01-warp.patch` / warp-F7 / F7 / transform / 500 px / [18, 24, 71, 81] - F7: rebuilt on the K0 anchor: head dy=-1, chest dy=+0 (seam rows squash/stretch), tail-tip block dy=+1, far-claw block dy=+0
- `idle-02-redraw.patch` / redraw-F1 / F1 / redraw / 9 px / [54, 25, 60, 46] - F1: hand-drawn ear shape (half) and cream chest-patch pixels (m2) for the breathing phase
- `idle-02-redraw.patch` / redraw-F2 / F2 / redraw / 18 px / [54, 26, 62, 49] - F2: hand-drawn ear shape (back) and cream chest-patch pixels (m4) for the breathing phase
- `idle-02-redraw.patch` / redraw-F3 / F3 / redraw / 18 px / [54, 26, 62, 49] - F3: hand-drawn ear shape (back) and cream chest-patch pixels (m4) for the breathing phase
- `idle-02-redraw.patch` / redraw-F4 / F4 / redraw / 7 px / [54, 26, 60, 27] - F4: hand-drawn ear shape (half) and cream chest-patch pixels (base) for the breathing phase
- `idle-02-redraw.patch` / redraw-F5 / F5 / redraw / 2 px / [54, 44, 58, 46] - F5: hand-drawn ear shape (base) and cream chest-patch pixels (p2) for the breathing phase
- `idle-02-redraw.patch` / redraw-F6 / F6 / redraw / 17 px / [54, 23, 62, 47] - F6: hand-drawn ear shape (tall) and cream chest-patch pixels (p6) for the breathing phase
- `idle-02-redraw.patch` / redraw-F7 / F7 / redraw / 3 px / [54, 45, 60, 47] - F7: hand-drawn ear shape (base) and cream chest-patch pixels (p3) for the breathing phase
- `idle-03-cleanup.patch` / earhole-F2 / F2 / redraw / 1 px / [59, 29, 59, 29] - fill enclosed 1px hole between the leaned-back ears (QA: holes)
- `idle-03-cleanup.patch` / earhole-F3 / F3 / redraw / 1 px / [59, 29, 59, 29] - fill enclosed 1px hole between the leaned-back ears (QA: holes)
- `idle-04-F3-distinct.patch` / hold-break-F3 / F3 / redraw / 10 px / [54, 28, 62, 49] - F3 was pixel-identical to F2 (a held pose). F3 now starts the recovery: ears begin to return (half lean instead of full lean) and the cream chest patch refills 2 px (ribs start to refill), 10 px redrawn
