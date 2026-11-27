P1 1건, P2 1건, P3 1건

리뷰 1(claude-a-2, Opus) · E1 맵 02 칸 색상표 확인 지점과 `terrainEdits` · 브랜치 `app/w4-e1`, 커밋 c9c6028(기준 3a0711f) · 끝 기준은 `docs/design/map-wall/design.md` 3-2절과 7절 4단계입니다. 대비 범위는 `brief-common.md`의 "무엇까지 대비하나"를 따랐습니다. 시험은 불씨 광부를 임시 폴더에 복사해서만 했습니다. 아래 발견은 모두 이번 변경에서 생긴 것입니다. P3-1은 그 구조가 다른 확인 지점에도 이미 있다는 점을 적었습니다.

## 결론

Python 쪽(02의 `terrain.json`, 확정 적용, 05의 `terrainEdits`, 옛 작업 파일 옮기기)은 설계 3-2절대로 칠한 칸을 지킵니다. 그런데 화면에서 칸을 하나라도 칠하면 "칸 색상표 확정"과 "수정 되돌리기"가 모두 잠깁니다. 그래서 사용자가 칠한 칸을 저장할 길이 없습니다(P1-1). 맵 E2E가 바로 그 자리에서 실패합니다. 구현 쪽은 샌드박스 때문에 이 E2E를 돌리지 못했습니다.

## P1-1 · 02에서 칸을 칠하면 확정과 되돌리기가 잠겨, 칠한 칸을 저장할 수 없습니다

[Progress.tsx:201](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/renderer/assets/maker/Progress.tsx:201) · 이번 변경(새로 쓴 02 확인 화면이 기존 조건에 걸림)

**재현.** 맵 E2E를 의존 시험(재질, 타일셋, 프롭)과 함께 직접 돌렸습니다(`npx playwright test tests/e2e/maker.spec.ts --grep '재질|타일셋|프롭|맵|material|tileset|prop'`). 15개가 통과했습니다. `맵: choose finished assets, review a tiny colour map, paint and move props…`는 `maker.spec.ts:3403`의 "칸 색상표 확정" 누르기에서 30초 시간 초과로 실패했고, 뒤의 맵 시험 2개는 실행되지 않았습니다.

실패 순간의 화면(`error-context.md`)은 이렇습니다.
- 칸 (0,0)이 흙으로 칠해져 있습니다("지형 칸 0, 0 · 흙").
- "02 칸 색상표 확정" 버튼, "칠할 지형" 선택, "수정 되돌리기"가 모두 `disabled`입니다.
- 옆 패널에 빈 `alert`가 하나 있습니다.

**원인.**
1. `unsentJoints = fix !== null && !('cells' in fix)`는 "보내지 않은 관절 수정"을 가리키려던 조건입니다. 그런데 맵의 칠하기 수정은 `{ terrain, props }`라서 `cells`가 없고, 칠하는 순간 이 조건이 참이 됩니다.
2. `canConfirmNow`는 `!unsentJoints`를 요구하므로 확정 버튼이 꺼집니다.
3. 새 02 화면은 `MapOutput`에 `editable={canConfirmNow}`를 넘깁니다. 그래서 칠하기 도구와 "수정 되돌리기"(`disabled={!editable || !draft}`)도 함께 꺼집니다.
4. 02 단계에는 `unsentMessage`가 없어(`null`) 빈 `alert`만 보입니다.

**결과.** 사용자는 칠한 칸을 확정도, 되돌리기도 할 수 없습니다. 다른 단계 버튼을 눌렀다 돌아오면 `fix`가 비워지므로, 칠한 칸을 버려야만 확정할 수 있습니다. 설계 3-2절의 "칠한 칸은 확정할 때 앱이 `terrain.json`에 바로 적용"이 화면에서 한 번도 일어나지 않습니다.

**같은 시험의 다른 어긋남.** 시험은 버튼 이름을 `칸 색상표 확정`으로 찾지만, 화면은 `step.label`(`02 칸 색상표`)에 "확정"을 붙인 `02 칸 색상표 확정`을 씁니다. 위 문제를 고쳐도 이 이름이 다르면 시험이 다시 실패합니다.

**고칠 방향.**
- `unsentJoints`를 관절 수정일 때만 참이 되게 하세요(`'joints' in fix`처럼). 02 확인 화면에서는 칠한 칸이 확정과 함께 보내지는 것이니 "보내지 않은 수정"으로 보지 마세요.
- 버튼 이름과 시험을 맞추세요.
- 단위 시험에 "02에서 칸을 칠한 뒤 확정 버튼이 켜져 있고, 누르면 `terrainReview.cells`가 넘어간다"를 더하세요. 지금 단위 시험(vitest 187개)은 이 화면 경로를 지나지 않습니다.

## P2-1 · 확정을 결정 파일에 적은 직후 앱이 꺼지고 `pixel.png`가 바뀌면, 그 맵은 앱 안에서 빠져나갈 수 없습니다

[map_terrain.py `confirm`, `apply_confirmation`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/map_terrain.py) · 이번 변경

**재현.** 불씨 광부 복사본의 옛 방 `mine_room`(02, 05 모두 `done`)으로 했습니다.
1. `review`로 받은 `revision`과 한 칸 수정으로 `confirm`을 부르되, `status.prepare` 직전에 프로세스가 끝나게 했습니다. 결정 파일에는 `d4: 02-pixel confirm`, `d5: 05-map redo`가 남습니다.
2. 앱 밖에서 `02-pixel/pixel.png`의 한 픽셀을 바꿨습니다. 범위의 "사용자·편집기가 제작 파일을 바꿈"에 해당합니다.
3. 앱의 확정을 다시 부르면(`map_terrain.py confirm`, 같은 draft) `칸 색상표가 바뀌었습니다. 다시 열어 확인하세요.`로 실패합니다. 화면을 다시 열어 새 `revision`으로 확정해도, 남은 결정(`pending[0].terrainReview`)의 옛 `revision`으로 검사하므로 같은 곳에서 실패합니다.
4. 에이전트의 `status.py prepare`도 `apply_confirmation`에서 같은 오류로 멈춥니다(트레이스백 출력).
5. 02의 "다시 요청"은 `job.ts`의 거절(`저장한 결정이 아직 처리되지 않았습니다`)에 막힙니다. 처리되지 않은 결정을 취소하는 기능은 앱에 없습니다.

**결과.** 확정, 다시 요청, 실행이 모두 막힙니다. 문구는 "다시 열어 확인하세요"라 빠져나갈 방법을 알려 주지 않습니다. 칠한 칸 자체는 결정 파일에 남아 있습니다.

**고칠 방향.**
- 남은 02 확정의 `revision`이 지금과 맞지 않으면, 그 결정을 "처리할 수 없음"으로 정리하세요(예: 02에 `handled`로 넣고 메시지를 남김). 그 결정의 `cells`는 새 확인 화면의 초안으로 다시 보여 주세요. 이렇게 하면 사용자가 다시 열어 확정하거나 다시 요청할 수 있습니다.
- 맵 02 확정이 남아 있을 때는 02 "다시 요청"이 그 확정을 대신하게 해도 됩니다.

## P3-1 · 앱이 띄운 에이전트가 `status.py finish`로 02를 사람 대신 끝낼 수 있습니다

[status.py `finish`, `next_step`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/status.py) · 이번 변경의 새 확인 지점 · 구조는 기존

**재현.** 불씨 광부 복사본에서 02 다시 요청과 `pixel.py`로 02를 `needs_review`로 만들었습니다.
1. `status.py prepare`는 "칸 색상표 단계가 확인을 기다립니다"로 멈춥니다.
2. 같은 에이전트가 허용 명령(`tools/agent/run`의 `tools/make/status.py`)인 `status.py finish <에셋> 02-pixel done --output 02-pixel/pixel.png 칸색상표`를 부르면 02가 `done`이 됩니다.
3. 다음 `prepare`는 `next: 05-map`을 줍니다. `terrain.json`에는 확정 표시(`decision`)가 없고, `map.py`는 그것을 보지 않으므로 05가 확인하지 않은 자동 분류로 배치를 만듭니다.

`map_terrain.py` 자체는 허용 명령에 없어서 에이전트가 앱의 확정을 흉내 낼 수는 없습니다.

**왜 낮게 봤나.** 칠한 칸을 잃지는 않습니다. 사용자는 `done`인 02를 다시 열어 확정할 수 있고, 그 확정은 05 다시 요청을 함께 적습니다. `finish`가 확인 지점을 검사하지 않는 것은 다른 확인 지점(04 픽셀 그림 등)에도 이미 있는 구조입니다.

**고칠 방향.** 맵 05를 시작할 때(`map.py`나 `next_step`) `02-pixel/terrain.json`에 이 02 시도의 확정 표시가 있는지 보세요. 없으면 "앱에서 칸 색상표를 확정하세요"로 멈추세요. 옛 방(02가 `done`이고 `terrain.json`이 없음)은 지금처럼 둡니다.

## 설계와 다른 곳

- 3-2절 3번(색 집합 분류)은 적용하지 않고 평균색을 유지했습니다. 노트의 비교(불씨 광부 전체 42 → 61칸, 먹물 서고 38 → 38칸에 새 오분류 5칸)는 7절 4단계 위험 칸의 "나빠지면 평균색으로 되돌리고 확인 지점만 둠"에 맞습니다.
- 그 밖에 3-2절의 입력 기록(`STEP_INPUTS`에 `terrain.json`), 05 다시 요청 결정 함께 적기(이유 `칸 색상표에서 n칸 고침`), `terrainEdits` 덧칠, 옛 작업 파일 두 경우(입력이 같으면 옛 분류와 다른 칸만, 다르면 전부 지키고 `옛 배치에서 지킨 지형 n칸`)는 코드에서 설계와 맞게 읽힙니다. 02를 다시 만들 때 앞 시도의 `edits`를 새 분류에 다시 덮는 것(`pixel.py`)은 설계에 없던 보호인데, 칠한 칸을 지키는 방향입니다.

## 테스트가 실제로 잡는지

- Python 161개와 vitest 187개는 통과하지만, P1-1의 화면 경로는 지나지 않습니다. 이것을 잡는 것은 맵 E2E뿐이고, 그 E2E는 실패합니다. 병합 전 이 E2E가 통과해야 합니다.
- P2-1(결정을 적은 뒤 끊김 + 입력 변경)과 P3-1(에이전트의 `finish`)은 시험이 없습니다.

## `any`

커밋에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- `python3 -m pytest -q tools/make/tests/test_map.py tools/make/tests/test_status.py tools/make/tests/test_pixel.py` 161개 통과.
- vitest `maker-maps`, `maker-job`, `maker-requests`, `maker-stages`, `maker-usecases` 187개 통과. `npm run typecheck` 오류 0.
- `npx electron-vite build` 뒤 `maker.spec.ts`의 재질·타일셋·프롭·맵 시험: 15개 통과, 맵 1개 실패, 2개 실행 안 됨(P1-1).
- P2-1과 P3-1은 불씨 광부를 scratchpad에 복사해 `map_terrain.py`, `status.py`, `pixel.py`로 직접 재현했습니다. worktree와 게임 원본은 고치지 않았고, worktree `git status`는 깨끗했습니다.
- 확인하지 않은 것: 디자인(01) 다시 요청 뒤 02의 옛 `edits`가 새 디자인의 분류에 덮이는 경우의 화면.
