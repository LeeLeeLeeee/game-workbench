# werewolf_sheet · m2_idle — review notes (method 2, Claude Sonnet 5.5 Aseprite redraw of Codex keys)

Reviewed from frames exported by Aseprite (batch Lua export of draft.aseprite): 1x and 4x on light (214,214,214) and dark (34,36,44) backgrounds, 4x two-row strip, onion overlay (`review/`), plus ASCII/zoom (8-14x) of head, chest, tails and claws. Timing 8 x 160 ms, loop. Canvas 96x84, RGBA.

## What each frame is (built on ONE body drawing: the K0 "natural alert coil" anchor)
| F | chest dy | head dy | tail tip dy | far claws dy | ears | cream chest patch | role |
|---|---|---|---|---|---|---|---|
| 0 | 0 | 0 | 0 | 0 | base | 21 W px | natural alert coil = anchor (also attack F0/F7) |
| 1 | +1 | 0 | 0 | 0 | half lean | -2 px | exhale begins, chest drops first, head lags |
| 2 | +1 | +1 | -1 (up) | +1 | back | smallest, -4 px | deepest exhale, head lowest, ears back, tail tip counter-moves up |
| 3 | +1 | +1 | -1 | +1 | half lean | -2 px | low, ribs start refilling, ears start to return (10 px different from F2) |
| 4 | 0 | +1 | -1 | +1 | half lean | base | chest rises, head trails |
| 5 | -1 | 0 | 0 | 0 | base | +2 px | inhale |
| 6 | -1 | -1 | +1 (down) | -1 | one row taller | largest, +6 px | full inhale, head highest, ears most attentive, tail tip lowest |
| 7 | 0 | -1 | +1 | 0 | base | +3 px | settle; differs from F0 by head -1 / tail +1 so the loop does not double a frame |

## Checked and passed
- 8 frames, 96x84, durations 160 x 8, RGB mode (no indexed transparency), alpha strictly 0/255, 0 off-palette colours (exact 11 source colours), 1 connected component and 0 enclosed holes in every frame.
- Gold eye pixel (#d8b554) present in every frame (K3 had lost it; F7 was rebuilt from the K0 face). Ivory claw pixels on both hands and toes kept.
- Planted feet identical in all 8 frames (rear foot x31..42, front foot x54..65, lowest row y81): no sliding, no popping.
- No two frames are identical (consecutive change: 194, 301, 10, 176, 476, 313, 222 px; F7->F0 267 px).
- Seams: waist squash/stretch at y54 and neck seam at y41/42 show no visible jog at 1x or 4x; ear lean created a 1px enclosed gap between the ears in F2/F3, closed by hand (59,29).

## Strengths
- One consistent fur drawing in all frames, so the fur does not "boil"; breathing is carried by chest block, head block (one frame of lag), tail tip counter-move, ears and chest patch, not by a whole-body bob.
- Loop closes sensibly: F6 (inhale peak) -> F7 (chest settled, head still up) -> F0.
- Matches the prompt's restraint ("chest lowers 1 logical pixel"): all offsets are 1 px.

## Defects / honest limitations
- Genuine hand-drawn pixels are few: 86 `redraw` records (ear shapes, chest-patch pixels, ear gap, F3 hold-break). The other 6292 records are `transform` (rebuilding F1..F7 on the K0 body with block shifts, seam repeat/drop, tail-tip block, far-claw block). The keys K1/K2/K3 pixels were NOT pasted (K1/K2 moved head/chest +-4 px and had different fur clusters; K3 had no eye) - they served only as pose direction.
- Motion is subtle (1 px). At 1x the breath is visible mainly in the head/chest patch and tail tip; it is not a dramatic idle.
- F2->F3 differs by only 10 px (near-hold of the deepest exhale).
- Legs and near-hand claws are static (planted stance); no knee flex or weight shift; mane tufts do not move. Far claws drift +-1 px only.
- The near ear's back edge has no dark outline (inherited from the Codex K0 drawing, kept for identity).
- On the dark background the K outline (#1e171e) is nearly invisible; legibility there comes from the fur tones (palette property, not changed).
- Walk and attack are separate requests; this file covers idle only.


## 관리자 최종 시각 검토

귀·주둥이·밝은 가슴과 낮은 발톱이 안정적이고 팔을 벌린 제작 자세가 사라졌다. 호흡과 꼬리 변화가 작아 대기 동작은 상당히 조용하다.

원본·키 자세의 부위 이동과 국소 픽셀 재작화를 함께 사용한 결과다. 자동 파일 검사와 별도로 판단했으며 최종 승인·등록은 하지 않는다.
