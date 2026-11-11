# lia 설계 (64x64, 키 48, 발바닥 61행, 오른쪽 보기) - 데이터가 기준, 이 글은 요약
| 팔레트 | 어두운→밝은 (기호) |
|---|---|
| outline | #4c2c32 (1) - #101010 대비 1.55:1 |
| skin/hair/eye | 2-5 #b0604c..#ffd9b8 / 6-9 #5c1e22..#c4643e / a #2b1612 홍채, b 흰 반사 |
| dress/trim/leather | c-f #2e4a2c..#74984e / g-i #b8a07e..#f6ecd0 / j-m #5a2a1e..#c08048 (j-k 벨트·가방, k-m 부츠, j 밑창) |
| brass/leggings/ribbon | n-o / p-r #573a2e..#885e46 / s-t #a82830,#d84840 (리본·입술) |
| 부위(뒤→앞) | 타일 / ref / anchors / 모양 |
|---|---|
| hair_back | 12x22 / [8,3] / - / base, sway_a(아래 프레임), sway_b(위 프레임) |
| arm_far, arm_near | 20x15 / [10,2] 어깨 / near만 wrist(down [6,12], fwd [14,11], back_half [4,12], back [2,10]) / far: down, fwd_half, fwd, back(몸 뒤에 완전히 숨김) · near: down, fwd, back_half, back |
| leg_far, leg_near | 22x20 / [10,0] 엉덩이(0행 y43, 61행=18행) / - / stand, reach(+6 뒤꿈치), plant(+3, 1px 짧게), pass(0), trail(-3), push(-6 발끝), back(-4 발끝 들림, 1px 짧게), lift(0, 3px 뜸), swing(+3, 2px 뜸) |
| torso (뿌리 at [26,27]) | 16x21 / [8,16] / neck [8,1], shoulder_near [7,4], shoulder_far [10,3], hip_near [9,16], hip_far [7,16] / base (옷·칼라·벨트·버클·가방·단, 단 아래 다리 위쪽 숨은 곳 포함) |
| head | 14x14 / [7,13] / eye [9,6], mouth [10,10], crown [7,0], nape [2,1] / side (귀·코·목, 머리카락 밑 두피까지) |
| eye, mouth | 3x3, 3x2 / [0,0] / - / open, closed · closed |
| hair, hand_near | 17x14 [9,2] base(앞머리·정수리·리본) · 5x5 [2,0] relaxed, back |
| 프레임 | leg_near / leg_far / arm_near / arm_far / hand / hair_back / 몸 dy |
|---|---|
| walk 1..8 (100ms) | reach/push, plant/back, pass/lift, trail/swing, push/reach, back/plant, lift/pass, swing/trail · 팔 back,back,back_half,down,fwd,fwd,down,back_half / fwd,fwd,fwd_half,down,back,back,down,fwd_half · 손 back,back,back,relaxed,relaxed,relaxed,relaxed,back · 머리채 base,sway_a,base,sway_b 반복 · dy 0,1,0,0,0,1,0,0 · 다리 offset near [-1,0], far [1,0] (두 엉덩이 x34) |
| idle 1..4 (250,250,250,150) | 전부 기본 모양, 2-3은 몸 dy +1·다리 offset [0,-1](다리 고정), 4는 eye closed |
담당: hair = hair, hair_back · face = head, eye, mouth · torso = torso · arms = arm_near, arm_far, hand_near · legs = leg_near (leg_far는 remap으로 따라감, 직접 안 그림)
