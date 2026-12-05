# W31-1 지시 · 이어지는 부스러기를 한 번에 확인받기

맡는 사람: codex-b. 리뷰: codex-a. 계획: `plan-w31.md`의 「W31-1」과 「agy 검증 반영」. 출발점은 직접 쓴 조사 `research/w30-head-chain.md`입니다.

## 규칙

- 시험은 돌리지 않고 새 시험도 만들지 않습니다(사용자 지시 「시험 하지마」). `py_compile`, `npm run typecheck`, 일회성 진단 스크립트는 됩니다.
- worktree를 새로 만들어 `app/w31-1` 브랜치에서 일합니다(main에서 갈라짐). main에 합치는 것은 리드가 합니다. push하지 않습니다.
- `examples/`, `games/` 아래 원본 게임(ember-miner, ink-archive, lantern-keeper 포함)은 고치지 않습니다. 확인은 scratchpad 사본으로만 합니다.
- 화면 상태는 글자로 보여 줍니다. 테두리나 줄무늬로 상태를 나타내지 않고, 칸을 칠하는 것은 됩니다. 재생이나 선택 중에 화면이 움직이면 안 됩니다.

## 손대는 곳

- `tools/make/split_pkg/moves.py`, `segment.py`, `cli.py`, `hidden_fill.py`(지운 칸을 다시 채우지 않게 할 때만)
- `tools/make/decisions.py`(`validate_cells_fix`, 관절을 지울 때 `edits.json`을 거르는 곳)
- `app/src/shared/maker/files.ts`(`FIX_PARSERS.cells`, `PartMove` 타입), `shared/contracts`의 부위 고치기 타입
- `app/src/main/maker/partEdits.ts`, `ipc.ts`의 부위 고치기 부분
- `app/src/renderer/assets/maker/PartReview.tsx`, `progress/usePartEdit.ts`, `progress/partReview.ts`, `Progress.tsx`는 `usePartEdit`와 부위 패널 사이에서 값을 넘기는 부분만
- 새 IPC가 꼭 필요하면 `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts`. 먼저 기존 `makerApplyPartMoves`에 방식 인자(예: 확인만, 고른 칸만, 함께)를 두는 쪽을 검토합니다.
- `helpers.ts`와 `StageNotes.tsx`는 W31-3a(codex-a)가 고치므로 손대지 않습니다.

## 할 일

1. **미리 보기(도구).** 사용자 고침과 지금의 안전한 자동 정리(`extend_moves`)를 적용한 뒤, 확인이 필요한 추가 정리를 계산합니다. 시작점은 사용자가 직접 고른 칸의 바로 이웃(8방향)에서 새로 드러난 부스러기입니다. 지금 건너뛰는 세 경우를 허용합니다: 원래 부위가 고른 칸과 다름, 받는 부위의 숨은 색이 다름(덮어씀), 아래 부위를 지워야 함. 매번 합친 그림(기본 자세)이 원래와 같고 부위가 비지 않아야 합니다. 반복과 칸 수 상한은 작게 둡니다. 미리 보기는 PNG 렌더나 Aseprite 저장 없이 메모리에서 계산하고, 바뀌는 내용을 JSON으로 돌려줍니다. 돌려줄 내용은 어느 칸을 어느 부위에서 어느 부위로 옮기는지, 어느 부위의 가려진 칸을 지우는지, 어느 칸의 숨은 색을 덮는지입니다.
2. **적용과 기록.** 「함께 적용」은 미리 보기의 추가 정리까지, 「고른 칸만 적용」은 지금처럼 고른 칸과 안전한 자동 정리까지 적용합니다. 함께 지운 아래 부위와 좌표는 `move`의 선택 필드 하나로 기록합니다. 결정 기록에는 실제로 적용한 칸이 들어갑니다(W30-1과 같은 원칙). 새 형식은 `files.ts`, `decisions.py`의 두 곳, `partEdits.ts`의 대조가 모두 받아야 합니다. 옛 기록의 뜻은 바뀌지 않아야 합니다.
3. **다시 자를 때 남기기.** 기록된 지우기는 `segment.py`의 `underfill()` 뒤와 `cli.py`의 `hidden_fill.complete()` 뒤 모두에 반영합니다(`--recut`, `--fill-hidden`). 이 방식으로 「직접 옮긴 보이는 부스러기의 아래 칸이 다시 자르면 되살아남」(`research/w30-1-recheck.md`)도 고쳐지면 함께 고칩니다. 지금의 `eraseHidden` 기록은 뜻을 바꾸지 않습니다.
4. **앱.** 「적용하기」나 「가려진 부스러기 지우기」를 누르면 먼저 미리 보기를 돌립니다. 추가 정리가 없으면 지금처럼 바로 적용합니다. 있으면 옆 패널에 바뀌는 내용을 한국어 부위 이름으로 적습니다(예: 「머리로 옮김 2칸(가까운 위팔에서 1칸)」, 「가까운 위팔의 가려진 칸 1칸 지움」, 「머리의 숨은 색 1칸 덮음」). 무대에서는 그 칸을 칠해 보여 주고, 단추는 「함께 적용」(주)과 「고른 칸만 적용」(보조)을 둡니다. 미리 보기를 띄운 뒤 선택, 편집, 부위 지도(`basis`)나 단계가 바뀌면 미리 보기를 닫습니다. 적용할 때는 같은 `basis`로 다시 확인합니다. 적용 뒤 안내 「고른 칸 N칸, 함께 정리한 칸 M칸」은 그대로 둡니다(M에 추가 정리 포함).

## 확인

- `py_compile`, `npm run typecheck`.
- 등불지기 사본 `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w30-games/lantern-keeper/art/make/lamplighter/06-parts/_attempt-6`을 scratchpad의 새 폴더로 복사해 씁니다(원래 사본은 건드리지 않음).
  - `_attempt-6`: 머리 [[45,31],[45,32]]를 머리로 옮기고 「함께 적용」 → 부스러기 0칸, 합친 그림 차이 0px.
  - `_attempt-4`: 가까운 아래팔 가려진 부스러기 지우기 → 여전히 한 번에 0칸.
  - 위 결과를 `--recut`으로 다시 잘라도 부스러기가 다시 생기지 않음.
- 끝나면 `agent-team send claude-b`로 한 일, 바꾼 파일, 확인 결과, 남은 문제를 보고합니다.
