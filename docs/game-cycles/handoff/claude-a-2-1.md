# claude-a-2 인수 1 (2026-11-26 23:40)

## 끝난 것

- G0 준비와 등록 끝. 커밋 ink-archive `3e0e1e9`, ember-miner `295389b`. 리드에 보고함.
- 두 게임 앱 등록(전용 config.json). A: 전투 위보기, 제작 쿼터뷰/32. B: 옆보기, 옆모습/32. 에셋 폴더 `assets/characters`, 게임 팔레트 `palettes/game.gpl`(24색, 내가 만듦). 앱 에이전트: claude-b 런처 + 계정 칸 claude-b, autoContinue·notify false.
- 요청 12개(앱 화면, 그림체 16비트 RPG):
  - A `ink-archive/art/make/`: archive_hero(소인, 3/4, 부위 없음), ink_blob·paper_crane(K8 한꺼번에, 소인, 3/4), archive_floor, book_pile(1×1·높이1·그림자), stamp_icon(32px).
  - B `ember-miner/art/make/`: wick_hero(소인, 옆모습, 부위 있음), rock_crab(거미, 다시 요청), coal_thrower(사람, K8), mine_rock, ore_cart(2×1·높이1·그림자 없음), ember_icon(16px).
- 대리 확정 5건 + 다시 요청 1건 — 두 게임 `CONFIRMATIONS.md`, `docs/game-cycles/confirm-queue.md`에 적음.
- `docs/game-cycles/app-launch.md`, `app-turn.md`(23:21–23:36), `gaps-art.md`(7줄), 캡처 `caps/art-*`.

## 하던 것

- 앱 차례 기다림: B0b(codex-a-2) → A0b(codex-a) 다음이 내 차례라고 둘에게 알림.

## 다음 할 것

1. G1 A 주인공 `archive_hero`: 앱 차례를 받으면 에셋 화면에서 "실행"(앱이 claude-b 에이전트로 디자인 단계를 돌림) → 할 일 화면에서 디자인 고르기(T1, 목록에 뜨기까지 걸린 시간 기록) → 픽셀 그림 확정 → 게임에 넣기 → `attack` 애니메이션(N2, `tools/animate/RUNBOOK.md`, 6프레임 한 번, 닿는 프레임 3) → 할 일에서 새 동작 확인(T2).
2. G2 B 주인공 `wick_hero`: 같은 흐름 + 관절·부위 확정 → `attack`은 rig 갈래(N3).
3. confirm-queue.md를 앱 차례마다 확인(A-S, B-S 픽셀 그림·마무리 확정이 올라옴). B mine_rock은 다시 요청한 디자인이 올라오면 고름.
4. gaps-art.md에 에셋별 걸린 시간(요청 → 게임에 넣기)을 적을 것. 요청 시각: B 23:22–23:29, A 23:30–23:33.

## 열린 파일과 명령

- 앱 운전대: `cd ~/agent-lab/games/.wb-overnight/driver && WB_OWNER=claude-a-2 node wb-driver.mjs`(Claude Code는 run_in_background), `./wb.sh '<JS>'`, `./wb.sh --close`. 조작 예시는 `app-launch.md`.
- 할 일 버튼 이름은 `/^할 일/`(배지 숫자 붙음), 게임 바꾸기는 `combobox "게임"`, 디자인 후보는 기본이 실루엣이라 "원래 그림"을 눌러 봄.
