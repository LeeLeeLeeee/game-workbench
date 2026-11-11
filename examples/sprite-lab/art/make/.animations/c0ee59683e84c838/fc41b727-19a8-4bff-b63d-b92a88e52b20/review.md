# werewolf_sheet · m2_attack — review notes (method 2, Claude Sonnet 5.5 Aseprite redraw of Codex keys)

Reviewed from frames exported by Aseprite (batch Lua export of draft.aseprite): 1x and 4x on light and dark backgrounds, 4x two-row strip, onion overlay and a measured claw-path picture (`review/`), plus 8-12x zooms of every arm joint. Timings [100,100,140,45,100,65,110,160] ms, non-loop. Canvas 96x84, RGBA.

## Revision made after the parent's first review
First prototype: F3/F4/F5 were the same straight horizontal key-10 arm (a ~28 px stretched tube) -> a push, not a swipe. Now the strike arm is split from key 10, shortened and bent per frame, and its claw travels on an arc. Measured with the cream claw pixels (centroid x,y; y down):
| F | ms | claw centroid | forearm / elbow | notes |
|---|---|---|---|---|
| 2 | 140 | (60.9, 47.3) | up-right, elbow tucked | key 9 coil; far forearm tilted up 3 px so the claw is at the shoulder |
| 3 | 45 | (77.8, 42.5) | long, low slope, rising | HIGH-FORWARD: passes under and beyond the nose tip; head reared 2 px; throat pocket filled |
| 4 | 100 | (77.8, 52.5) | bent elbow, forearm sloping down ~45 deg | CONTACT at middle height, claws spread, arm 20 px not 28 px |
| 5 | 65 | (73.8, 59.5) | steep, short, inward-down | FOLLOW-THROUGH lower (+7 px) and inward (-4 px); head +2 / chest +1 squash |
Hand height changes: F2->F3 -4.8 px, F3->F4 +10.0 px, F4->F5 +7.0 px. Counter-arm (tan) stays folded at the ribs in F2..F5; torso: coil (F2) -> uncoil, head rears (F3) -> lunge (F4) -> compress over the front foot (F5) -> forward-lean settle (F6). F1 anticipation: crouch, torso rock-back shear (head -4 px), tail tip raised, far arm lifted/tucked 4 px, near wrist+claws lifted 2 px (elbow starts to fold). No slash VFX.

## Checked and passed
- 8 frames, 96x84, exact durations, RGB mode, alpha strictly 0/255, 0 off-palette colours, 1 connected component and 0 enclosed holes in every frame, lowest row y81 in every frame.
- Frame 0 and frame 7 are byte-identical to idle frame 0 (np.array_equal on Aseprite-exported frames) - the natural idle anchor.
- Gold eye pixel in every frame (keys 8 and 11 had lost it; the anchor replaced them), ivory claw pixels on both hands and toes in every frame.
- No identical frames except the intended anchors F0/F7. Consecutive change (px): 710, 1613, 1576, 1062, 859, 1443, 603, F7->F0 0.
- Tears created by shears were found by QA and repaired by hand: enclosed ear gap (F1), tail/hip seam pocket (F3, 3 px), detached toes after the rear-foot shear (F6, 5 px moved), throat pocket under the raised arm (F3, 15 px).

## Strengths
- The claw now reads as a swipe: three clearly different arm shapes and hand heights (high-forward, bent mid-height contact, low inward), elbow visible in F4/F5, not a straight tube.
- Palette is consistent across all frames after a region-limited recolour (keys 9/10 over-used rose 'o': 10.5-11.8 % vs 5.8 % anchor / 2.9 % registered reference; now r ~13.9 %, o ~3 % in F2..F5 like the anchor).
- Muzzle, ears, cream chest patch, tail and proportions follow the source; no VFX hides body errors.

## Defects / honest limitations
- Provenance is mostly transform: 6403 `transform`, 528 `recolor`, 77 `redraw` records. Hand-authored pixel records: F1 15, F3 20 (2 of them, the first notch fills, were superseded by the F3 arc revision), F4 10, F5 22, F6 10 (elbow/forearm/wrist connections, outline notches, haunch refill, throat shadow, toe repair). The upper arms/forearms are bent versions of ONE source drawing (key 10's arm), so fur texture is the same in F3, F4, F5.
- Claws: the hand/claw pixels in F3/F4/F5 are key 10's hand translated, not re-oriented; claws always point down-right. F5 should turn more inward/down - not redrawn.
- F3's apex is only 4.8 px above F2: raising it further (tested: hand 2 px higher / 2 px forward) made the forearm and hand merge with the nose and jaw. F3 and F4 claws share the same x (the F3->F4 move is nearly a vertical chop).
- Feet: the rear foot slides 31..42 -> 29..39 -> 25..36 -> 22..32 -> 25..36 -> 29..40 -> 31..42 (up to 9 px lunge slide); the front foot steps from x54..65 to x57..69 for F2..F5 (key 9/10 foot is 4 px longer) and back in F6.
- Torso pops: F2 comes from key 9 (chest faces the camera, tail curled up) and F3..F5 from key 10 (profile lunge), so torso shading, tail shape and chest position change abruptly F2->F3; F5->F6 is the biggest jump (1443 px, the recoil snaps back in 110 ms).
- F1 and F6 are transform-heavy (warp/shear/lift): ears are not flattened in F1, F6 claws are unchanged from the anchor.
- The recolour moved arm/tail/thigh 'o' to 'r'/'B': thigh rim highlights are flatter than the idle thigh; F2..F5 torso still carries slightly more plum 'p' (8.6-9.0 %) than the anchor (7.8 %).
- Near-arm claws in F2..F5 are key 9/10 art (shape differs from the idle near hand).
- On the dark background the K outline is nearly invisible (palette property).
- Walk and idle are separate requests.


## 관리자 최종 시각 검토

모은 예비 → 높은 발톱 → 아래로 훑기 → 회수가 구분되고 시작·끝은 대기와 같다. 발톱 방향이 고정돼 내리찍는 느낌이 남으며, 6→7번의 팔·몸통 회수가 빠르고 발이 미끄러진다.

원본·키 자세의 부위 이동과 국소 픽셀 재작화를 함께 사용한 결과다. 자동 파일 검사와 별도로 판단했으며 최종 승인·등록은 하지 않는다.
