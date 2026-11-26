# 게임 B 불씨 광부 · 제작 기록 점검

점검 2026-11-27, 기준은 [strategy.md](../../strategy.md) 4절 매트릭스와 7-2절 아래 네 항목입니다. 게임 파일과 커밋은 `~/agent-lab/games/ember-miner` 기준, 캡처는 `docs/game-cycles/` 기준입니다. 게임 저장소의 마지막 커밋은 `e0c7041`(01:38)입니다. 그 뒤 바뀐 것은 커밋되지 않은 작업 폴더와 `matrix-art.md` 01:47 갱신에만 있습니다.

## 1. 앱 시도 범위

출처는 [matrix-b.md](../../matrix-b.md), [matrix-art.md](../../matrix-art.md)의 B 부분, [gaps-b.md](../../gaps-b.md), [gaps-art.md](../../gaps-art.md)의 B 줄입니다.

| 줄 | 게임 B 상태 | 근거 한 구절 |
|---|---|---|
| T1 할 일: 에셋 단계 확정 | 불편하지만 됨 | 광부 관절이 끝나고 7초 안에 할 일에 떠 00:26 확정(matrix-art) |
| T2 할 일: 새 동작 확인 | 불편하지만 됨 | 광부 attack을 앱이 "남은 문제 9개"를 보인 채 01:04 등록. 초안 `frame-*.png`를 보고 숯쟁이 idle을 잘못 다시 요청 |
| T3 할 일: 실험 확정 | 앱으로 됨 | 곡괭이 흔들림 160→170ms 제안을 할 일에서 확정, A와 B 항목이 섞이지 않음(matrix-b) |
| S0 게임 추가 | 안 돼서 우회 | macOS "열기" 창을 Playwright와 cua-driver 모두 못 눌러 `ctx.stubDialog`로 경로만 바꿈 |
| K1 캐릭터, 부위 없음 | 불편하지만 됨 | 돌게가 거미 뼈대 8접점 경고를 받고 다리 4개만 보여 다시 요청 |
| K2 캐릭터, 부위로 움직임 | 불편하지만 됨 (기록 불일치) | matrix-b는 "앱으로 됨", matrix-art는 "불편하지만 됨". 첫 방에서 신발이 1px 떠 게임 쪽에서 맞춤 |
| K3 재질 | 불편하지만 됨 | 격자 일치 70%, 72%로 실패한 후보 그림이 할 일에 안 보임 |
| K4 타일셋 | 안 돼서 우회, 미등록 | 47장이 masks 39/47 실패 → 전략 대안 16장(`mine_tiles16`)으로. 04 손질 2차가 사용자 확정 대기 |
| K5 프롭 | 불편하지만 됨 | 손질 중 Workbench 연결이 끊겨 다시 요청. 충돌 상자를 게임 물리에서 쓴 기록 없음 |
| K6 맵 | **시도 안 함** | `mine_room` 요청 없음. 게임은 임시 `placeholder/maps/mine_room/map.json` 사용 |
| K7 아이템 | 불편하지만 됨 | 손질 저장이 끊겨 다시 요청. 잡는 점 없이 만들어짐 |
| K8 여러 개 한꺼번에 | 안 돼서 우회 | 뼈대를 한 종류만 골라 돌게가 사람 뼈대로 저장됨 → 삭제하고 하나씩 요청 |
| N1 `hold` 갈래 | 불편하지만 됨 (적 대상), 주인공은 승인 대기 | 돌게 idle이 hold로 00:08 등록. 광부 idle(hold)은 01:46 검토 상태, 사용자 승인 전 |
| N2 `draw` 갈래 | 불편하지만 됨 | 숯쟁이 idle, 돌게 attack 등록. 숯쟁이 눈을 초안으로 잘못 판단 |
| N3 `rig` 갈래 | 불편하지만 됨 (attack), run은 승인 대기 | attack은 01:04 등록. run은 01:46 검토 상태, "남은 문제 5개" |
| N4 동작 이름 직접 적기 | **시도 안 함** | `jump` 요청 기록 없음(matrix-art "아직 안 함") |
| P1 직접 때림 | 앱으로 됨 (불편 기록 있음) | gaps-b에 화면 번호(1부터)와 저장값(0부터)이 달라 타격 프레임을 옮긴 줄 |
| P2 돌진해서 때림 | 앱으로 됨 | 돌게를 공격자로 골라 내려치기, 맞는 상자 확장 후 회귀 통과 |
| P3 날려서 맞힘 | 안 돼서 우회 | 포물선 높이와 중력 입력이 없어 숯덩이 궤적은 `scripts/enemy_hazard.gd` |
| P4 바닥에 깔림 | 안 돼서 우회 | 공격자 목록에 임시 보스가 없어 게임 코드로 |
| P5 맞는 범위 고치기 | 앱으로 됨 | 기준그림 hurtbox(x=-12, y=-31, 24×30)가 `asset.json`에 남음 |
| P6 Godot로 검사, 직접 싸워 보기 | 앱으로 됨 | 연결 전 스킬 화면은 시험하지 않음 |
| P7 새 이펙트와 값 조정 | 앱으로 됨 | 호, 불똥, 폭발 세 개 |
| P8 Godot용 시트 굽기 | 앱으로 됨 | 게임 Sprite2D와 구운 시트의 픽셀 차이 0개 |
| P9 PNG 시트 가져오기 | 앱으로 됨 | A의 불티 PNG를 시험 입력으로 씀 |
| P10 소리 | 앱으로 됨 (설명 불일치) | 도움말과 달리 게임이 등록 WAV를 재생 |
| L1 게임과 연결 4단계 | 불편하지만 됨 | 설치 직후 GymJudge, GymItem을 못 찾음 → 편집기 가져오기 후 4/4 |
| L2 새 검사 장면 | 불편하지만 됨 | `judge(g)`에 쓸 물리 틱 관측을 파일에서 작성 |
| L3 직접 해 보기 녹화 | 불편하지만 됨 | 앱 화면으로는 Godot 창에 키를 못 넣어 macOS 키 이벤트를 직접 보냄 |
| L4 에이전트에게 고쳐 달라고 하기 | 앱으로 됨 | 실패 녹화로 수정 요청, 23:47 할 일에서 확정 |
| C1 정리 목록과 위치 보기 | 불편하지만 됨 (보기만) | 접은 47장 타일셋이 "확인 중" 5줄로 흩어짐 |
| C2 휴지통 | 해당 없음 | 전략상 A만 |
| E1 에셋 효과 | **시도 안 함** | 대상인 광부 idle이 아직 미등록이라 빛 번짐과 노드 연결 모두 시도 전 |

**시도 안 함: 3줄**(K6, N4, E1). 기준인 "3줄 초과"에는 걸리지 않습니다. 다만 N1과 N3은 계획한 대상(주인공 idle, run)이 승인 전이라, 대상 기준으로 세면 N1까지 4줄이 됩니다.

**matrix-b 뒤 바뀐 줄.** 게임 저장소에는 `e0c7041` 뒤 커밋이 없습니다. 커밋 밖에서 두 줄이 바뀌었습니다.

- N1: "아직 안 함" → "승인 대기". `art/make/.animations/b5cff5cdfac4e567/d3fa4fb0-…/status.json`이 `review`(01:45)이고 `hold.json`이 있습니다.
- N3: run이 "아직 안 함" → "승인 대기". `…/432244a0-…/status.json`이 `review`(01:43), "남은 문제 5개"입니다.

두 폴더 모두 게임 저장소에 커밋되지 않았습니다(`??`). 바뀐 상태는 matrix-art(01:47)와 confirm-queue에만 있고 matrix-b에는 아직 "아직 안 함"으로 남아 있습니다.

**기록끼리 어긋난 곳.**

- K2: matrix-b "앱으로 됨" vs matrix-art "불편하지만 됨".
- 부위 수: matrix-b와 STATUS.md는 12개, CONFIRMATIONS.md 00:52 줄은 13개입니다.
- 광부 부위 등록 시각: matrix-art 00:51, CONFIRMATIONS 00:52.

## 2. 기록의 질

gaps-b의 실측 줄은 17개입니다. 근거 경로는 17줄 모두 확인했고, 아래 표는 그중 10줄입니다. 커밋 해시는 `git cat-file -e`로 23개 모두 있었습니다.

| # | 줄(사이클 단계) | 근거 확인 | 그 줄만 읽고 이해되는지 |
|---|---|---|---|
| 1 | 로직 검사 연결 (첫 줄) | STATUS.md B0b, caps/b0b-connection.png 있음 | 됨. 다만 6번째 줄(L1)과 같은 사건을 두 번 적음 |
| 2 | 로직 자동 검사 작성 | gym/coyote_jump.gd, gym/fixtures/miner_probe.gd, 39fd5e0 있음 | 부족. "파일에서 했다"만 있고 앱 화면에 무엇이 없어서 파일로 갔는지가 빠짐 |
| 3 | 직접 해 보기 | gym/inputs/coyote_jump-1.json, 9ecd61c 있음. **/tmp/ember-b7-delay.c** 지금은 있음 | 됨 |
| 4 | 방과 맵 (타일 .import) | CONFIRMATIONS 00:08 줄, registered.json, tiles.png.import, 1cc689f, 741bb7b 있음 | 부족. 해시 두 개만 나오고, 사용자에게 보이는 증상(앱이 "다시 만든 결과"로 띄워 다시 넣어야 함)은 matrix-art를 봐야 앎 |
| 5 | 적 동작 (돌게 idle 내보내기) | .animations/49bed3aa…/result.json(커밋됨), 1d326f3 있음. **.aseprite-bridge/f72dcdcf…/result.json 커밋 안 됨** | 대체로 됨. "브리지", "공식 clip review"는 설명 없는 내부 용어 |
| 7 | 재질 디자인(K3) | caps/art-K3-b-design-failed.png, gaps-art.md 있음 | 됨 |
| 8 | 프롭, 아이템 손질(K5, K7) | confirm-queue.md, CONFIRMATIONS 23:40, 741bb7b 있음 | 대체로 됨. "변환한 두 그림"이 무엇인지 앞 칸을 봐야 앎 |
| 9 | 적 디자인(K1) | art/make/rock_crab/01-design/, caps/art-K1-b-crab-design2.png, 2afd284 있음 | 됨 |
| 13 | 투사체와 장판(P3, P4) | caps/b-map-skill-{3,5,6}.png, skill-{3,5,6}/skill.json, scripts/enemy_hazard.gd 있음 | 됨 |
| 16 | 게임 회귀 검사(B6) | 7bb2d3c, 5efb44c, caps/b6-checks/{move,rooms,loop}.log, caps/b6-checks/5efb44c/ 있음 | 됨 |

나머지 7줄(첫 방 배치, P1, P4 공격자, P10, L1, N2 재생 검토, macOS 내보내기)도 근거가 모두 있었습니다.

**사라질 수 있는 근거: 4개.**

- gaps-b: `/tmp/ember-b7-delay.c` 1개, `.aseprite-bridge/f72dcdcf…` 1개. 브리지 폴더는 작업 트리에서 이미 12개 폴더가 지워진 상태(`D`)라 정리될 위험이 실제로 있습니다.
- matrix-b(참고): `/tmp/ember-final-b7-coyote.json`, `/tmp/ember-b7-playthrough.log` 2개가 B7 최종 근거입니다. 같은 내용이 `eval-runs/b/pck-playthrough.log`에 따로 남아 있습니다.
- 커밋되지 않아 남을지 모르는 근거는 그 밖에도 있습니다: `.workbench/combat-runs`, `.workbench/attempts/coyote_jump/…`(matrix-b P6, L3), `art/make/mine_tiles/04-touch/diagnosis.md`, `mine_tiles16/04-touch/defects.md`(gaps-art B 줄).
- gaps-art B 줄(16장 04 SIGTERM)의 근거 `art/make/mine_tiles16/04-touch/aseprite-error.json`은 그 경로에 없습니다. 지금은 `04-touch/_attempt-1/aseprite-error.json`으로 옮겨져 있습니다. gaps-art의 "scratchpad 재현(tileset.py)"도 경로가 없는 근거입니다.

작업 번호만 있고 설명이 없는 줄은 없었습니다. B6, B7, X8 같은 번호가 붙은 줄에도 하려던 일과 막힌 곳이 문장으로 있습니다. 캡처 이름은 전략의 `<b>-<줄 번호>-…` 대신 `b0b-`, `b7-`처럼 작업 번호를 쓴 것이 섞여 있습니다.

## 3. 확정 기록

`assets/characters/` 아래 등록 에셋은 6개입니다. 기준그림을 뺀 동작은 4개입니다.

| 에셋 | 종류 | 기준그림 밖 동작 | CONFIRMATIONS의 "게임에 넣기" 줄 |
|---|---|---|---|
| coal_thrower | 적 | idle | 23:57 기준그림, 00:11 idle |
| rock_crab | 적 | idle, attack | 23:59 기준그림, 00:08 idle, 00:12 attack |
| wick_hero | 주인공(부위) | attack | 00:52 부위 확정과 게임에 넣기, 01:04 attack |
| ore_cart | 프롭 | 없음 | 23:44 |
| ember_icon | 아이템 | 없음 | 23:44 |
| mine_rock | 재질 | 없음 | 23:46, 00:08 다시 넣기 |

등록 10건(에셋 6, 동작 4)이 모두 CONFIRMATIONS에 있습니다. 표의 줄은 33개입니다.

**빠진 확정 줄: 2건.**

- wick_hero 픽셀 그림(04 손질) 확정. `status.json`은 `done`이고 app-turn.md 00:19 줄에 "wick_hero 픽셀 확정"이 있지만 CONFIRMATIONS에는 없습니다.
- T3 게임 B 스킬 제안 확정(곡괭이 흔들림 160→170ms). matrix-b에는 "B에서 확정됐다"고 있지만 CONFIRMATIONS에 줄이 없습니다. 같은 스킬 쪽 확정인 L1(23:38)과 L4(23:47)는 적혀 있습니다.

**01:32 대리 확정 중단 뒤.** 01:32 뒤 시각의 줄은 없어 결정과 맞습니다. 남은 세 건(mine_tiles16 04, wick_hero idle, wick_hero run)은 confirm-queue.md에 "사용자 확정 대기"(01:35, 01:47)로 적혀 있습니다. 마지막 줄 `01:12 mine_tiles16 디자인`은 중단 전 확정이지만 게임 저장소에 **커밋되지 않았습니다**(`git diff`로 1줄 추가만 있음).

## 4. 베끼지 않음

게임 저장소(`.git`, `.godot` 제외)를 다음 이름으로 찾았습니다: hades, 하데스, skul, 스컬, zagreus, 자그레우스, megaera, thanatos, cerberus, persephone, nyx, hypnos, little bone, supergiant 등과 각 한글 표기. 파일 이름과 커밋 메시지, 커밋 내용(`git log -S`)도 찾았습니다.

- 단어 경계로 찾으면 걸린 곳이 0건입니다. 경계 없이 찾을 때 걸린 것은 PNG base64 문자열 속 글자(`06-parts/look/r2-all.codex.log`)와 `tests/smoke_check.gd.uid`의 `nyx` 조각뿐이라 오탐입니다.
- `skul`은 `skull`을 포함해도 0건입니다. `shades` 29건은 모두 디자인 프롬프트의 "Select the shades needed for the chosen shading"(팔레트 명암)입니다.
- README.md는 게임을 "갱도 네 곳을 지나 큰 풀무를 멈추는 횡스크롤 게임"으로 소개하고 예시 게임을 언급하지 않습니다.
