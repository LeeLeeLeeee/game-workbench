P1 0건, P2 0건, P3 1건

리뷰 1(claude-a-2, Opus) · E1 재확인 · 브랜치 `app/w4-e1`, 커밋 12642c9(기준 c9c6028). 범위는 셋입니다. (1) 제 앞 리뷰의 세 건이 고쳐졌는지, (2) 리드의 두 규칙(쓰기 직전 다시 읽어 합치기, 새 시도는 이전 칠한 칸 넘겨받기)이 칠한 칸을 쓰는 모든 곳에 적용됐는지, (3) 새로 생긴 칠한 칸 손실이나 막힘, 그리고 `any`. 시험은 불씨 광부를 임시 폴더에 복사해서만 했습니다.

## (1) 앞 리뷰 세 건: 모두 고쳐짐

| 앞 발견 | 판정 | 같은 재현으로 다시 돌린 결과 |
|---|---|---|
| P1-1 02에서 칠하면 확정과 되돌리기가 잠김 | 고쳐짐 | `maker.spec.ts`의 재질·타일셋·프롭·맵 시험 18개 모두 통과. 맵 시험 3개 포함(전에는 맵 1개 실패, 2개 실행 안 됨). 버튼 이름도 시험과 맞음 |
| P2-1 확정을 적은 직후 앱이 꺼지고 `pixel.png`가 바뀌면 빠져나갈 수 없음 | 고쳐짐 | 같은 순서(확정 결정 기록 → `prepare` 전 종료 → `pixel.png` 한 픽셀 변경)로 돌렸습니다. 남은 결정은 0개로 정리됐고, 다시 연 확인 화면이 `recovery`(복구한 칸과 이유)를 돌려줬습니다. 그 칸으로 다시 확정하니 성공했고, `terrain.json`에 칠한 칸이 들어가며 다음 단계가 05가 됐습니다. 에이전트의 `prepare`도 트레이스백 대신 안내 문장으로 멈춥니다 |
| P3-1 에이전트가 `status.py finish`로 02를 사람 대신 끝냄 | 고쳐짐 | 02를 `needs_review`로 만든 복사본에서 `status.py finish <에셋> 02-pixel done …`이 "맵의 칸 색상표는 앱에서 확정하세요."로 거절되고 02는 그대로입니다. RUNBOOK에도 맵 02 직접 완료 금지가 들어갔습니다 |

## (2) 두 규칙의 적용 범위

칠한 칸이 들어 있는 파일은 셋입니다. `02-pixel/terrain.json`(`edits`), `05-map/placement.json`(`terrainEdits`), `decisions.json`(02 확정의 `terrainReview.cells`, 05 수정의 `edits.terrain`). 이 파일들을 쓰는 곳을 모두 찾았습니다.

| 쓰는 곳 | 규칙 적용 |
|---|---|
| `pixel.py` 02 결과(`terrain.json`) | `update_painted` + `colour_edits`. 현재 파일과 가장 최근 보관본의 칸을 합쳐 새 색상표에 덮음 |
| `map_terrain.py` 확정 적용, 보관·이동 | `update_painted`. 보관 이동은 대상이 이미 있으면 쓰지 않고 다음 쓰기가 둘을 합치게 둠 |
| `map_terrain.py` 확정 결정 기록(`decisions.json`) | `update_painted`(잠금 안에서 다시 읽고 추가) |
| `map.py` 05 결과(`placement.json`, `map.json`) | `update_painted`. 그리는 사이 바뀌었으면 다시 그림 |
| `status.py` 다시 요청·수정 때 05 작업 파일 넘기기 | `carry_map_paint` → `update_painted`. 맵은 일반 넘기기 변수(`carry`)가 `None`이라 아래의 일반 `write_json_atomic(carry_path, carry)`를 지나지 않음 |
| 앱 `store.ts`의 맵 `decisions.json` | 쓰기 직전 다시 읽어 이번 결정 하나만 덧붙이고, 앞부분이 다르면 거절. 다만 Python과 같은 잠금을 잡지 않음(P3-1) |

새 시도로 넘겨받기는 `recent_files`(현재 파일 다음에 가장 최근 `_attempt-*`의 같은 이름 파일)로 02와 05 모두에 적용됩니다.

## P3-1 · 앱의 맵 결정 쓰기가 Python과 같은 파일 잠금을 잡지 않습니다

[store.ts `writeDecisions`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/maker/store.ts:124) 대 [map_terrain.py `locked`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/map_terrain.py:77) · 이번 변경 · 코드로 확인(재현은 안 함)

Python 쪽은 `.decisions.json.lock`에 `fcntl.flock`을 잡고 다시 읽은 뒤 씁니다. 앱 쪽은 다시 읽고 비교한 뒤 쓰지만 이 잠금을 잡지 않습니다. 한 앱 안에서는 칸 색상표를 저장하는 동안 다른 결정 버튼이 막혀(`terrainBusy`) 문제가 없습니다. 하지만 다른 Workbench 프로세스의 확정(Python)과 이 앱의 05 수정(TS)이 같은 몇 밀리초에 겹치면, 둘 다 같은 "최신" 목록에 하나씩 덧붙여 나중 쓰기가 앞 결정을 덮을 수 있습니다. 덮인 결정이 05 수정이면 그 칠한 칸이 사라집니다.

**왜 낮게 봤나.** 두 프로세스가 같은 맵에 거의 동시에 결정을 적어야 합니다.

**고칠 방향.** 앱도 같은 잠금 파일을 잡으세요(예: Python 잠금 도우미를 호출하거나 같은 이름의 배타적 잠금). 아니면 맵 결정 쓰기를 Python 도구 하나로 모으세요.

## (3) 새 손실이나 막힘, `any`

- 위 재현들에서 칠한 칸이 사라지거나 앱 안에서 빠져나갈 수 없는 상태는 새로 보지 못했습니다.
- 한 창에서 칸을 바꿔 02를 다시 확정하면 다른 창의 보내지 않은 05 초안은 비워집니다. 화면이 비운 칸 수를 알려 줍니다. 저장된 적 없는 화면 초안이라 손실로 세지 않았습니다. 바뀐 칸이 0개인 재확정은 05를 다시 요청하지 않습니다.
- 커밋에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- `python3 -m pytest -q tools/make/tests/test_map.py tools/make/tests/test_pixel.py tools/make/tests/test_status.py` 175개 통과.
- vitest `maker-maps`, `maker-job`, `maker-usecases`, `maker-store`, `codex-final-progress`, `codex-recheck-progress`, `maker-review-screens` 163개 통과.
- `npx electron-vite build` 뒤 `maker.spec.ts`의 재질·타일셋·프롭·맵 18개 통과.
- 앞 P2-1과 P3-1의 재현은 불씨 광부를 scratchpad에 새로 복사해 `map_terrain.py`, `status.py`, `pixel.py`로 다시 돌렸습니다. worktree와 게임 원본은 고치지 않았고, worktree `git status`는 깨끗했습니다.
