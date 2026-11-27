P1 0건, P2 0건, P3 0건

리뷰 1(claude-a-2, Opus) · E1 두 번째 재확인 · 브랜치 `app/w4-e1`, 커밋 9e91b98(기준 12642c9). 범위는 둘입니다. (1) astra 재확인의 네 건(P1 2, P2 2)이 고쳐졌는지, (2) 이 커밋이 새로 만든 칠한 칸 손실이나 막힘, 그리고 `any`. 노트에서 "다음으로" 넘긴 두 건(타일 해시가 없는 옛 대기 02, 앱과 Python의 결정 파일 잠금)은 보지 않았습니다. 시험은 불씨 광부를 임시 폴더에 복사해서만 했습니다.

## (1) 네 건: 모두 고쳐짐

| 건 | 판정 | 확인 |
|---|---|---|
| P1 · 다른 창에서 02를 확정하면 보내지 않은 05 칸이 사라짐 | 고쳐짐 | `Progress.tsx`가 시도가 바뀌어도 보내지 않은 지형 칸을 새 05 배치의 초안으로 올리고 칸 수를 알립니다. 프롭 이동은 옛 배치의 순서를 가리키므로 옮기지 않습니다. `codex-final-progress`의 새 시험이 좌표까지 봅니다(통과) |
| P1 · 05를 그리는 중 02 색상표나 제작 폴더의 `map.json`이 바뀜 | 고쳐짐 | `map.py`의 `read()`가 쓰기 직전 잠금 안에서 `02-pixel/terrain.json`을 다시 읽고 그 `edits`를 덮은 바탕으로 다시 그립니다. 제작 폴더의 `map.json`은 이번 실행을 시작할 때의 바이트와 쓰기 직전(작업 파일 쓰기 포함)에 비교합니다. 다르면 쓰지 않고 바뀐 파일을 `_attempt-<n>/output-changed-*/`에 복사해 둔 뒤 멈춥니다 |
| P2 · 읽을 수 없는 05 배치 때문에 다시 요청이 막힘 | 고쳐짐 | 직접 재현했습니다. 깨진 `placement.json`이 있는 방에서 05 다시 요청을 하면 결정이 처리됨으로 닫히고 `placementRecovery`와 이유("…칠한 칸을 읽을 수 없습니다. 파일을 복구한 뒤 배치 초안을 다시 요청하세요. 원본 보관 위치 …")가 남습니다. 미처리 결정은 0개입니다. 이어서 "배치를 버리고 다시 만들기"(`discardPlacement`) 다시 요청을 하면 다음 단계가 05가 되고, 깨진 파일은 지워지지 않고 `_attempt-2/`로 옮겨집니다(`placement-discarded` 표시, 읽기 실패 사본도 `unreadable-*/`에 남음) |
| P2 · 옛 방에서 `pixel.png`가 없으면 02를 다시 요청할 수 없음 | 고쳐짐 | 02 그림과 `terrain.json`이 모두 없으면 `without_colour`로 05에 명시적으로 저장한 칸만 보관하고, 02를 다시 그릴 차례로 돌립니다. `test_map.py`의 새 시험(05 배치가 있는 옛 방) 통과 |

## (2) 새 손실이나 막힘: 없음

- **`map.json` 변경으로 멈춘 뒤.** 다음 실행은 그때의 `map.json`을 새 기준으로 잡으므로 같은 이유로 계속 멈추지 않습니다. 바뀐 내용은 처음 멈출 때 보관 위치에 남습니다. 안내문은 "바꾼 칸은 05 화면에서 칠해 주세요"입니다. 칠한 칸의 원본은 `placement.json`과 `terrain.json`이라 `map.json` 직접 편집을 다시 그리기에 합치지 않는 것은 그 파일의 역할(결과물)과 맞습니다.
- **"배치를 버리고 다시 만들기".** 파일을 지우지 않고 보관소로 옮깁니다. 같은 자리에 이미 파일이 있으면 새 폴더에 넣습니다. 새 시도로 넘겨받는 출처(`placement_sources`)는 버린 시도와 그보다 오래된 보관본, 옛 `map.json`을 건너뜁니다. 그래서 버린 배치가 다음 시도에 되살아나거나 같은 읽기 실패로 다시 막히지 않습니다. 앱은 복구할 다시 요청이 있을 때만 이 선택을 받습니다(`requestRedo`의 `discardPlacement` 검사).
- **`placementRecovery`가 남은 동안.** 확정과 수정은 그 이유로 막히고, 05가 `pending`이어도 다시 요청은 받습니다(`retryPlacement`). 다시 요청이 성공하면 05 기록이 새로 만들어지면서 표시가 지워집니다.
- 커밋에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- `python3 -m pytest -q tools/make/tests/test_map.py tools/make/tests/test_pixel.py tools/make/tests/test_status.py` 184개 통과.
- vitest `maker-maps`, `maker-job`, `maker-usecases`, `maker-store`, `codex-final-progress`, `codex-recheck-progress`, `maker-review-screens`, `maker-files` 225개 통과.
- `npx electron-vite build` 뒤 `maker.spec.ts`의 재질·타일셋·프롭·맵 18개 통과.
- 읽을 수 없는 배치 → 다시 요청 → 버리고 다시 만들기를 불씨 광부 복사본에서 `status.py prepare`로 직접 돌렸습니다. worktree와 게임 원본은 고치지 않았고, worktree `git status`는 깨끗했습니다.
