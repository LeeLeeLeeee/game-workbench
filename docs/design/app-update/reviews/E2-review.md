P1 0건, P2 1건, P3 1건

리뷰 1(claude-a-2, Opus) · E2 방 편집 · 브랜치 `app/w4-e2`, 커밋 26042d9(칠하기)와 a4804c6(앱 연결). 사이의 cb10f96(E1)은 보지 않았습니다. 끝 기준은 `docs/design/map-wall/design.md` 3-3, 2-8, 5-1절과 7절 5단계입니다. 대비 범위는 `brief-common.md`의 "무엇까지 대비하나"를 따랐습니다. 아래 발견은 모두 이번 변경에서 생긴 것입니다.

## 결론

칠한 것을 잃거나 게임 파일을 잘못 덮는 경로는 찾지 못했습니다. 리드가 받은 E2E 실패 두 건의 원인은 서로 다릅니다.
- **1번**은 시험의 찾기 방법 문제입니다. 그것만 고친 사본은 끝까지 통과합니다(P3-1).
- **2번**은 제품 문제입니다. 게임에 넣은 옛 방을 방 편집으로 한 번 열면 작업 폴더가 생깁니다. 그 뒤 에셋 목록이 그 방을 "문제 있음 · 같은 이름의 에셋이 이미 게임에 들어 있습니다 · 기존 에셋의 이름을 바꾸거나 옮긴 뒤 게임에 넣기를 다시 누르세요"로 바꾸고, 게임에 들어간 카드를 감춥니다(P2-1).

## E2E 두 건의 원인

**1번 `creates a blank room…` → 시험 문제.**
- 화면의 타일셋 선택은 `<label>타일셋 <select>…</select></label>`처럼 라벨이 선택 상자를 감싸는 구조입니다. 그래서 라벨의 글자는 "타일셋 draft_cave_tiles"가 됩니다.
- 시험의 `getByLabel('타일셋', { exact: true })`는 0개를 찾습니다. 같은 자리에서 직접 세어 보니 exact 0, 느슨한 찾기 1, `getByRole('combobox', { name: '타일셋', exact: true })` 1이었습니다.
- 스크래치 사본에서 이 한 줄만 `getByRole`로 바꾸자 1번 시험이 끝까지 통과했습니다(빈 방 만들기, 칠하기 바로 저장, 되돌리기와 다시 하기, 통행 붓, 재시작 뒤 목록에서 다시 열기, 게임에 넣기).

**2번 `keeps v1 publishing disabled…` → 제품 문제(P2-1).** 실패하는 것은 첫 `openLegacy`가 아니라 재시작 뒤의 두 번째 `openLegacy`(`room-editor.spec.ts:128`)입니다. 스크래치 사본에 기록을 넣어 확인한 순서는 이렇습니다.
1. 앱을 켠 직후에는 `art/make`에 방 폴더가 없습니다(`.aseprite-bridge`만). `registered:draft_cave_arena` 카드가 있습니다. 15초 동안 지켜봐도 그대로였습니다.
2. 방 편집을 열면 `openRoomLocked`가 `createRoomWork`로 `art/make/draft_cave_arena`를 만듭니다.
3. 재시작하면 목록이 이 방을 제작 카드로 보고 "문제 있음"으로 분류합니다. 게임에 들어간 카드는 사라집니다.

## P2-1 · 게임에 넣은 옛 방을 열기만 해도 목록이 "문제 있음"으로 바뀌고, 게임 에셋을 옮기라고 안내합니다

[roomEditor.ts `openRoomLocked`의 `createRoomWork`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/maker/roomEditor.ts), 목록 분류는 [agentTarget.ts `makeEntry`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/maker/agentTarget.ts)의 등록 판정 · 이번 변경

**재현.** E2E 2번과 위 스크래치 기록입니다. 실패 화면의 목록(`error-context.md`)에서 `draft_cave_arena`는 "문제 있음 1"에 있습니다. "게임에 들어간 것 3"에는 바위, 돌, 타일셋만 있습니다. "이 방으로 새 방"도 원본 방을 `openRoom`으로 여니, 대표 방으로 새 방을 만들기만 해도 대표 방이 같은 상태가 됩니다.

**영향.**
- 게임 파일을 지우거나 덮지는 않습니다. 그런데 목록이 사용자에게 게임에 넣은 자기 방의 이름을 바꾸거나 옮기라고 안내합니다. 그대로 따르면 게임이 그 방을 못 찾습니다.
- 리드 결정대로 이미 넣은 방은 다시 넣을 수 없습니다. 그래서 이 "문제 있음"을 앱 안에서 지울 방법이 없습니다.
- 할 일 화면에도 같은 문구가 갈 수 있습니다. 같은 판정(`makeEntry`)을 쓰기 때문입니다.

**고칠 방향.** 방 편집이 게임의 옛 방에서 만든 작업 폴더는 "게임에 들어 있고 작업 파일이 있는 방"으로 분류하세요. 예: `spec`이 방 편집에서 생겼고 같은 이름의 게임 방이 있음. 목록에는 게임에 들어간 카드를 남기고 "작업 파일 있음 · 다시 넣기는 아직 지원하지 않음"처럼 지금 결정에 맞는 글을 보이세요. 2번 E2E의 재시작 뒤 `card('registered', …)` 기대도 이 분류에 맞추세요.

## P3-1 · 1번 E2E의 타일셋 찾기 방법

[room-editor.spec.ts:75](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/tests/e2e/room-editor.spec.ts:75) · 이번 변경(시험)

위 "1번" 그대로입니다. 시험을 `getByRole('combobox', { name: '타일셋', exact: true })`로 바꾸세요. 아니면 화면의 세 선택 상자를 `htmlFor`/`id`로 라벨과 이으세요. 다른 화면들처럼 따로 잇는 편이 화면 읽기 프로그램에도 낫습니다.

## 칠한 것과 게임 파일

- **칠하기 저장(`saveRoom`).** 들어온 배치를 먼저 `.workbench/room-drafts/<방>--<창>.json`에 남깁니다. 그다음 잠금 안에서 열 때의 판(`revision`)을 쓰기 전후 두 번 확인한 뒤 `placement.json`을 원자적으로 교체합니다. 다른 창이나 에이전트가 바꿨으면 쓰지 않고, 남긴 초안을 화면에서 엽니다. 그래서 거절된 칠하기도 잃지 않습니다.
- **열기.** 작업 파일이 없거나 옛 1판일 때만 `placement.json`을 씁니다. 저장한 2판 작업 파일은 열 때 덮지 않습니다.
- **게임에 넣기(`publishRoom`).**
  - 이미 넣은 방은 쓰기 전에 멈춥니다(리드 결정). 확인 대상인 통행, 경고, 연결 안 된 타일셋도 쓰기 전에 막습니다.
  - 새 방은 제작 폴더에 그림 둘과 `map.json`을 쓴 뒤 기존 등록 경로(`registerMake`)로 넣습니다. 이 경로는 목적지가 있으면 쓰지 않습니다.
  - "이 방으로 새 방"은 같은 이름의 게임 방이 있으면 거절합니다.
- 1판 방의 `passCheck`는 프롭을 옮겨 저장해도 남고, "통행 확인"으로만 지워집니다(2-8절). 2번 E2E의 앞부분과 단위 시험이 봅니다.

## TS와 Python 바닥 그림

`room-ground.test.ts`는 16장과 47장, 쿼터뷰와 옆모습 네 조합에서 무작위 맵 16개씩을 TS(`roomGround.ts`)와 Python(`map_geometry.render_ground`)으로 그려 RGBA, 빠진 타일셋 쌍, 세 지형 교차 수를 비교합니다. 그리지 않는 지형(`draw: false`)도 표본마다 켜고 끕니다. Python 실행이 실패하면 `execFileSync`가 예외를 내므로 시험이 건너뛰어지지 않고 실패합니다. 직접 돌려 통과를 확인했습니다.

## 설계와 다른 곳

리드 결정(이미 넣은 방은 다시 넣지 않음) 말고는 찾지 못했습니다. 7절 5단계의 시험 항목(두 언어 픽셀 비교, 칠하기 → 파일, 빈 방 → 앱 끄기 → 다시 열기 → 게임에 넣기, 1판 방 프롭 이동 뒤 재시작해도 "게임에 넣기" 꺼짐, "통행 확인" 뒤 켜짐)은 단위 시험과 두 E2E에 들어 있습니다. 2번 E2E는 P2-1 때문에 재시작 뒤 단계를 지나지 못합니다.

## 테스트가 실제로 잡는지

단위 시험(vitest 126, Python 237)은 통과하지만 P2-1을 보지 않습니다. 목록 분류는 2번 E2E만 잡고, 그 E2E가 정확히 그 자리에서 실패합니다. 1번 E2E의 실패는 시험 쪽 찾기 문제라, 고치면 그 시험이 보는 흐름은 모두 동작합니다.

## `any`

두 커밋에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- `PYTHONPATH=tools/make python3 -m pytest -q tools/make/tests/test_map.py tools/make/tests/test_status.py tools/make/tests/test_tileset.py` 237개 통과.
- 노트의 vitest 10개 파일 126개 통과. `npm run typecheck` 오류 0.
- `npx electron-vite build` 뒤 `room-editor.spec.ts`: 리드와 같이 2개 실패를 재현했습니다. 원인 확인은 scratchpad의 사본 시험(절대 경로로 옮긴 같은 spec과 별도 설정)과 앱 시작 관찰 스크립트로 했습니다. worktree는 고치지 않았고, `git status`는 깨끗했습니다.
