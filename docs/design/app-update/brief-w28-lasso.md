# Wave 28-C 부위 올가미 · 조사와 계획 지시

2026-12-04 · 리드 claude-b. 한국어로 씁니다.

## 사용자 요청

"부위 같은 경우에는 올가미 툴 같은 걸로 사용자가 변경하게 해 줄 수 있어?"

등불지기의 부위 단계(06)는 몸통 칸이 다리 부위로 들어가고 부스러기가 남아 네 번 실패했습니다. 사람이 칸을 골라 맞는 부위로 보내면 바로 고칠 수 있습니다.

## 지금 있는 것 (리드가 확인)

- `app/src/renderer/assets/maker/progress/usePartEdit.ts`: 「부위 고치기(끌어서 밀기)」. 고른 부위의 경계를 끌어 넓히고(`pushBorder`), Alt로 돌려주며(`giveBack`), 「적용하기」가 `window.wb.makerApplyPartMoves(gameId, char, moves)`로 `{part, cells}[]`를 보냅니다. 받는 쪽은 `app/src/main/maker/ipc.ts`.
- 이 고치기는 **통과한 부위 화면에서만** 켜집니다. 실패한 06 화면은 부위 그림과 검사 결과를 보기만 합니다.
- 올가미 자체는 `app/src/renderer/assets/markup/MarkupEditor.tsx`(디자인과 동작의 「표시하기」)에 있습니다.

## 이번 단계

**조사와 계획만** 합니다. 코드는 고치지 않습니다.

- 작업 폴더 `~/agent-lab/game-workbench-w13-c`에서 상태가 깨끗한지 보고 `git switch -c app/w28-c main`으로 새 브랜치를 만든 뒤 읽습니다. 깨끗하지 않으면 건드리지 말고 보고합니다.
- 시험용 게임 `~/agent-lab/games/lantern-keeper`(등불지기 `art/make/lamplighter/06-parts`), 원본 게임 `ember-miner`, `ink-archive`, 저장소 `examples/`는 읽기만 합니다.
- 사용자가 시험을 돌리지 말라고 했습니다. 단위, E2E, Python 시험을 돌리지 않고 새로 쓰지도 않습니다.

## 조사할 것

1. 끌어서 밀기의 흐름 전체(파일:줄): 화면 → `usePartEdit` → `makerApplyPartMoves` → main이 부위 PNG와 부위 지도를 바꾸는 곳 → 검사 다시 돌리기 → 확정. 합친 그림이 원래와 같게 유지되는지 어디서 지키는지.
2. 실패한 06에서 이 고치기가 왜 꺼져 있는지(조건 위치), 켰을 때 막히는 것(실패한 시도의 파일 위치, `_attempt-n`, 상태 기록, 확정 막기).
3. 올가미를 부위 화면에 붙이는 가장 작은 방법: 올가미로 닫은 영역 안의 보이는 칸을 모아 「보낼 부위」를 고르고 같은 `{part, cells}` 이동으로 보냅니다. `MarkupEditor`의 올가미 코드를 다시 쓸 수 있는지.
4. 부스러기(떨어진 칸 무더기)를 그 자리에서 보이고 한 번에 고르는 방법(`dropIslands` 등 이미 있는 것).
5. 화면 규칙: 상태는 글자로(테두리, 줄무늬 금지), 고르고 끄는 중 화면이 움직이지 않음. 마우스 올림 외곽선과 반투명 칠은 조작 표시라 됩니다.

## 결과

`~/agent-lab/game-workbench/docs/design/app-update/research/w28-lasso.md`(main 저장소 폴더에 파일로, 커밋하지 않음)에 씁니다.

1. 지금 동작(파일:줄)
2. 고치는 계획: 바꿀 파일과 순서, 가장 작은 것 먼저, 대안 하나까지
3. 확정한 결과와 손수정을 지키는 데 걸리는 곳, 화면이 움직일 위험
4. 시험 계획(글로만)
5. 이번에 하지 않을 것

끝나거나 막히면 `agent-team send claude-b "<결과 파일 경로>, 세 줄 요약"`.
