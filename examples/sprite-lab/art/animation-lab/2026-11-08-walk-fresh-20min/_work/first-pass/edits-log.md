# 편집 기록 (walk.aseprite)

모든 픽셀 수정은 Aseprite 안에서 `--script`(Lua `Image:drawPixel`/`drawImage`)로 수행. 스크립트: `_work/step1.lua`, `step2.lua`, `step3.lua`, `export.lua`. 좌표는 논리 96x84 캔버스, 왼쪽 위 (0,0).

## Step 1 — 구조 (step1.lua)
- 전 프레임: 셀을 96x84 전체 캔버스 이미지로 정규화(cel.position=(0,0)). 프레임 시간 110ms 유지.
- **F4**: 전체 셀을 **왼쪽으로 3px** 이동 (x −3, y 0). 잘못 놓인 한 포즈의 위치 보정이며 다른 프레임은 이동하지 않음. 먼 다리 전진 발과 가까운 팔 전진은 그대로. 실측: 가슴 흰 무늬 중심 F3 57.5 / F4 60 / F5 59.75 → 이동 후 F4 57. 앞으로 뻗은 발 끝 x 77→74(F5 접지 발 끝 74와 일치). 허리천 중심 x는 F3 49.6 / F4 49.4 / F5 46.7이라 매니저가 말한 8–10px 차이는 실측되지 않음(가슴 +2.5~3px, 앞발 +3px 정도).
- **F2**: y 0..70 행을 **아래로 1px** 이동(몸통·꼬리·팔·머리), y=71 행은 이동한 행의 불투명 픽셀로 덮음(다리 1px 압축 = 체중 흡수). y≥72(지지 발·바닥)는 변경 없음, 지지 발 바닥 y=79 유지.

## Step 2 — 얼굴 (step2.lua), 프레임별 주둥이 끝(tip) 기준 상대 좌표
tip = 머리 영역(y26–37)에서 가장 오른쪽 불투명 픽셀. 눈(금 #d8b554)=(tip−6, row−2), 코(어두운 #1e171e)=(tip−1,row−1),(tip−2,row−1), 입선(어두움)=y row+1, x tip−7..tip−2, 송곳니 2개(상아색 #f0e3bd) = x tip−3, tip−6 에서 y row+1..row+2 (각 1×2px).
- F1: muzzle tip x=67 row=32; 눈 (61,30)
- F2: muzzle tip x=67 row=32; 눈 (61,30); 기존 흩어진 금색 (60,31) 제거
- F3: muzzle tip x=67 row=31; 눈 (61,29)
- F4: muzzle tip x=66 row=29; 눈 (60,27)
- F5: muzzle tip x=69 row=29; 눈 (63,27)
- F6: muzzle tip x=69 row=31; 눈 (63,29)
- F7: muzzle tip x=69 row=31; 눈 (63,29)
- F8: muzzle tip x=69 row=31; 눈 (63,29)

## Step 3 — 손/발톱 잡티, 허리천 밑단 (step3.lua)
- y≥40의 차가운 회청색 밝은 픽셀(#a6a9b2/#d8dce0)이 손/몸에 떠 있던 곳: 상아색에 닿으면 상아 발톱색으로, 아니면 털 갈색으로 교체.
- 허리천: x38..62, y52..70에서 열마다 가장 낮은 자주색 픽셀을 어두운 자주 #4e3545로 칠해 밑단선을 만듦.
- F1: 잡티 정리 3곳: (57,42) cool-gray stray -> ivory claw; (68,47) cool-gray stray -> ivory claw; (68,48) cool-gray stray -> ivory claw / 밑단 2열 (x 51..52)
- F2: 잡티 정리 3곳: (57,43) cool-gray stray -> ivory claw; (44,59) cool-gray stray -> ivory claw; (37,75) cool-gray stray -> ivory claw / 밑단 3열 (x 53..60)
- F3: 잡티 정리 4곳: (56,40) cool-gray stray -> ivory claw; (59,40) cool-gray stray -> ivory claw; (64,52) cool-gray stray -> ivory claw; (64,54) cool-gray stray -> ivory claw / 밑단 3열 (x 47..49)
- F4: 잡티 정리 4곳: (68,49) cool-gray stray -> ivory claw; (70,75) cool-gray stray -> ivory claw; (31,77) cool-gray stray -> fur brown; (34,78) cool-gray stray -> ivory claw / 밑단 3열 (x 38..44)
- F5: 잡티 정리 4곳: (58,41) cool-gray stray -> ivory claw; (67,50) cool-gray stray -> ivory claw; (67,52) cool-gray stray -> ivory claw; (35,78) cool-gray stray -> ivory claw / 밑단 2열 (x 40..42)
- F6: 잡티 정리 4곳: (65,51) cool-gray stray -> ivory claw; (64,52) cool-gray stray -> ivory claw; (57,77) cool-gray stray -> fur brown; (58,78) cool-gray stray -> ivory claw / 밑단 7열 (x 39..53)
- F7: 잡티 정리 2곳: (54,71) cool-gray stray -> ivory claw; (43,78) cool-gray stray -> ivory claw / 밑단 3열 (x 48..57)
- F8: 잡티 정리 3곳: (45,56) cool-gray stray -> ivory claw; (73,74) cool-gray stray -> fur brown; (36,78) cool-gray stray -> ivory claw / 밑단 4열 (x 43..60)

## 남은 한계 (직접 본 것)
- 얼굴/송곳니/발톱은 1px 단위로 규칙(주둥이 끝 기준 상대 좌표)에 따라 찍은 것이라 프레임별 머리 각도에 완벽히 맞지 않을 수 있음. 특히 F5(머리 기울기)·F4 입 모양은 4배 확대로 매니저 확인 필요.
- 손 발톱은 가져온 원본 픽셀을 유지하고 잡티만 정리함. 발톱 3개가 각 손에서 정확히 3픽셀로 읽히는지는 프레임별로 다름(F1·F3·F7 가까운 손은 3개로 읽힘).
- 팔꿈치/손목 연결은 새로 그리지 않았고 끊김이 관찰된 곳이 없어 수정하지 않음. F4 먼 팔(왼쪽 뒤로 뻗은 팔)은 가늘고 어두움 — 의도된 먼 팔 가림으로 보고 유지.
- F4→F5 가슴 이동이 약 +2.75px로 인접 프레임 대비 가장 큼(F4를 −3으로 두어 F3·F2와 맞춘 결과). 더 부드럽게 하려면 −2가 대안.
- F4/F8 공중 앞발은 바닥(y=79)에서 약 5px 위에 있음(낮게 유지하되 F5/F1 접지로 이어짐). 추가 하강은 하지 않음.
