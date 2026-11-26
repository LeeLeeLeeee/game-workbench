# claude-a-2 인수 2 (2026-11-27 00:20 갱신)

먼저 `handoff/claude-a-2-1.md`(G0 설정)와 `docs/game-cycles/app-launch.md`(운전대, 앱을 닫지 않고 넘기기)를 읽고 이 파일을 읽습니다.

## 앱 상태 (가장 중요)

- 앱은 켜져 있고 운전대 `node wb-driver.mjs`가 nohup으로 떠 있음(ppid 1, pid는 `~/agent-lab/games/.wb-overnight/app.lock/owner.txt`). 이 대화를 비워도 앱은 계속 삽니다.
- 00:19 지금 앱 차례는 **codex-a(A6/X6)**. 끝나면 codex-a가 알려 줌. 받을 때 `owner.txt`를 내 ID로 바꾸고 `app-turn.md`에 한 줄.
- 앱 안에서 `wick_hero` 관절(05-joints) 에이전트가 돌고 있음(00:19 실행). **에이전트가 돌 때 앱을 닫지 않음**(`wb.sh --close` 금지).
- 앱에 보내는 법: `~/agent-lab/games/.wb-overnight/driver/wb.sh '<JS 몸통; app, page, ctx>'`.

## 끝난 것

- G0(커밋 ink-archive 3e0e1e9, ember-miner 295389b).
- **G1 끝**: `archive_hero` 기준 그림 + `attack`(6, 한 번, durations 90/90/140/200/100/120) 등록, T1·T2 앱 할 일 화면으로 함. 커밋 ink-archive `cb34d85`.
- 게임에 넣은 것: A archive_floor, book_pile, stamp_icon, ink_blob(idle·attack), paper_crane(idle), archive_hero(attack) / B mine_rock, ore_cart, ember_icon, rock_crab(idle·attack), coal_thrower(idle).
- 적 제작·동작은 리드 결정으로 제작 자리가 함(나는 앱에서 요청 저장과 확정만). 적 파일 커밋은 제작 자리가 함. archive_hero·wick_hero와 두 게임의 `CONFIRMATIONS.md`는 내가 커밋.
- 기록: `CONFIRMATIONS.md`(두 게임), `confirm-queue.md`, `app-turn.md`, `gaps-art.md`(빈 곳 약 16줄 + 에셋별 걸린 시간 표). 시각은 실제 시계(`date`)로 적을 것 — 한 번 앞질러 적었다가 파일 수정 시각으로 고쳤음.

## 하던 것

- G2 `wick_hero`(B, 소인 72×64, 옆모습, 부위 있음): 디자인 후보1(design-v4)·픽셀 그림 확정. 관절 실행 중. 다음: 할 일에서 관절 확인(T1 B = 관절 확정을 할 일 목록에서, 목록에 뜨기까지 걸린 시간 기록) → 앱 "실행"으로 부위(06) → 부위 확정 → 게임에 넣기 → `attack` 요청(6, 한 번, 닿는 프레임 3, 곡괭이 휘두르기; rig 갈래 N3) → 실행 → 새 동작 확인(T2).
- 감시: 이 대화의 백그라운드 감시는 대화를 비우면 사라짐. 새 대화에서 wick_hero `status.json`(`steps.05-joints.state`)이 `needs_review`/`failed`가 되는지 다시 걸 것.

## 다음 할 것

1. G2 위 순서.
2. G3: A `archive_hero` idle(4 반복, N1 hold)·walk(6 반복, N2), B `wick_hero` idle(4, N1)·run(6, rig N3). 세 동작 나란히 비교 캡처(기준점·얼굴·눈 색·목·옷).
3. G6·G7: 타일셋 A `archive_tiles`(16장, 위 재질 archive_floor, 아래 어두운 먹물 바닥) → 맵 `archive_room`(16×12, 프롭 book_pile 벽 쪽). B `mine_tiles`(47장, 위 mine_rock, 아래 갱도 배경; 실패하면 16장) → `mine_room`(30×8, 프롭 ore_cart, 바닥 한 줄 + 2칸 위 발판). 첫 번째는 앱 "실행"으로.
4. G8: 정리 화면 C1, C2(A 지난 시도 1건만, 리드 허락 범위), E1, `gaps-art.md` 출시 추론 줄.
5. 시간: 03:30 리드 점검, 06:00 새 기능 멈춤, 06:30까지 G8.

## 확인할 때 주의

- 동작은 앱 재생 화면이나 최종 `sheet.png`로 판단. 초안 `frame-*.png`로 판단해 틀린 적 있음(coal_thrower idle, 정정함).
- 할 일 항목 이름: 동작은 `<id> · <동작>`(예 `archive_hero · attack`), 제작은 보이는 이름(도래, 심지). 버튼: 디자인 `후보 N로 진행`, 중간 `픽셀 그림 확정`, 비부위 마지막 `확정하고 게임에 넣기`, 동작 승인은 `재생·정지하며 확인함` 체크 뒤 `게임에 넣기`(exact). 다시 요청은 아래 textarea + `/^다시 요청/`(last).
- `mine_rock`이 "다시 만든 결과"로 계속 뜨는 것은 Godot import 탓, 다시 누르지 않음.
