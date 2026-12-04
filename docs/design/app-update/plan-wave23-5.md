# Wave 23-5 계획: 코드 정리

2026-12-04 · 리드·계획 claude-b. 사용자 지시: "우선 거기까지 하고 코드 정리 함 가자". Wave 23의 기능 넷(23-1–23-4) 다음 묶음입니다. 재료는 codex-b의 조사 `research/w23-cleanup.md`(main 8ad2bb2c 기준, 10건)입니다. 파일:줄과 시험 범위는 조사에 있고, 이 계획은 무엇을 어디까지 할지만 정합니다.

목표는 Wave 21–23에서 06·07 반영을 붙이며 두 번 쓴 코드와 커진 파일을 줄이는 것입니다. 사용자가 보는 화면과 글은 바꾸지 않습니다. 단 하나의 예외는 10번의 안내 문구입니다.

## 담당과 흐름

- 구현 codex-b · `~/agent-lab/game-workbench-w13-a` · main에서 새 브랜치 `app/w23-5`. 노트 `notes/W23-5.md`.
- 23-2(codex-a)와 같은 때 진행합니다. 겹치는 파일은 아래 「23-2와 겹치는 곳」에 적었습니다. 뒤에 합치는 쪽이 main 위로 맞춥니다.
- 흐름은 Wave 23과 같습니다: 구현 → claude-a 최종 리뷰 → 리드 사본 앱 확인 → main.
- 항목마다 커밋합니다. 시험은 항목에 걸린 것만 돌리고, 보고 전에 `npm run typecheck`와 `tests/unit/architecture-cycles.test.ts`를 돌립니다.

## 할 것

순서는 위험이 낮은 것부터입니다. 조사 번호를 그대로 씁니다.

### 문서와 죽은 코드 (6, 7, 8, 9)

- 6: `ASSET_KIND_IDS`, `STATE_LABELS`와 그것에만 든 문구를 지웁니다.
- 7: 현재 핸들러와 화면에 맞지 않는 주석을 고치거나 지웁니다. 실행 코드는 바꾸지 않습니다.
- 8: 06·07 단계 지침에 반영 명령의 판 번호(`export.json`의 판을 씀)와 「검사에 걸려도 종료 코드 0, 결과는 `checks.json`과 앱의 확정 가능 여부로 봄」을 적습니다.
- 9: 앱 안에서 부르는 곳이 없는 `makerReadPalette`, `wb:maker-read-palette`를 계약, preload, 채널, 문서에서 지웁니다. 이 IPC는 앱의 렌더러만 쓰는 내부 계약이라 바깥 사용자는 없습니다. `makerPickPalette`와 저장소 쪽 팔레트 읽기는 둡니다.

### 06·07 반영 도구 (1, 2, 10)

- 1: 확인 대기 여부, 다른 단계 완료, 처리 안 된 결정, 이 세 조건을 `status.py`의 함수 하나로 모읍니다. 시도 번호, 파일 변경, 07의 편집본 입력 제외는 호출부에 둡니다. 거절 문구와 검사 순서는 지금과 같게 둡니다. 같은 입력에서 같은 거절 글이 나오는지 시험으로 확인합니다.
- 2: 내보내기 직전과 직후의 해시 대조를 `reflect.py`로 모읍니다. 06의 네 칸 나누기와 투명 칸 정리, 07의 방향별 내보내기는 각 단계에 둡니다. 패치를 쓰기 직전의 `reflection_basis` 재확인도 그대로 둡니다.
- 10(줄임): 조사의 임시 파일 방식 대신 안내만 고칩니다. 06이 확인 대기가 아닌데 편집본 해시가 기록과 다르면, 가드는 실행을 계속 막되 「Aseprite에서 저장한 무기 자세를 먼저 반영하세요」 대신 「무기 자세 편집본이 기록과 다릅니다. 무기 자세를 다시 요청하세요.」로 멈춥니다. 반영은 확인 대기에서만 되기 때문입니다(W23-4 최종 리뷰의 넘길 것). 확인 대기일 때의 글과 동작은 그대로입니다. 단위 시험 하나를 더합니다(상태 `failed`와 다른 해시 → 새 글, 편집본과 기록 그대로).

### 앱 (3, 4, 5)

- 3: `main/maker/ipc.ts`에서 06·07 미반영 판정과 04·06·07 반영 처리를 가까운 제작 모듈로 옮깁니다. 조회와 확정은 같은 판정 함수를 부릅니다. 같은 에셋 저장 잠금, 스크립트 인수와 오류 글, 변경 알림 시점은 그대로입니다.
- 4: 04·06·07에 되풀이된 반영 상태 줄과 반영 단추를 `progress/`의 작은 컴포넌트 하나로 꺼냅니다. 줄 높이를 지키는 빈칸, `role="status"`, 오래된 결과에서 반영을 막는 조건, 에셋·단계·시도가 바뀌면 지난 글을 지우는 조건은 그대로입니다. 화면이 움직이지 않아야 합니다.
- 5: `RegistrationFinder`, `RegistrationFileChoiceForm`을 `progress/` 아래 파일로 옮기고 방 편집기는 새 파일에서 가져옵니다. 화면을 새로 읽거나 등록을 결정하는 코드는 `Progress`에 둡니다. 등록 미리보기까지 옮길지는 codex-b가 판단하되, 옮기면 `map-registration-notice.spec.ts`도 돌립니다.

## 하지 않을 것

- 23-1·23-2 구역(`AnimationPanel.tsx` 검토 줄, `AnimationLiveFrames`, `exportLiveDraft`, `AssetsTab.tsx` 동작 목록 글, 오케스트레이터 대기열, `AgentHandoff`)은 건드리지 않습니다. 23-2가 main에 들어간 뒤 codex-b가 그 구역만 짧게 다시 보고, 정리할 것이 있으면 이 브랜치에 덧붙입니다. 없으면 「없음」으로 노트에 적고 끝냅니다.
- 새 기능, 화면 배치 변경, 검사 기준 변경은 하지 않습니다.
- 지금 시험이 덮지 않는 드문 경우를 쫓지 않습니다. 찾으면 노트에 적고 넘깁니다.

## 23-2와 겹치는 곳

| 파일 | 23-5 | 23-2 |
| --- | --- | --- |
| `app/src/shared/ipc.ts`, `app/src/preload/index.ts`, `app/src/shared/contracts/api.ts` | 9: 팔레트 읽기 줄 삭제 | 대기열 IPC를 더할 수 있음 |
| `app/tests/e2e/` | maker-preview, asset-registration, room-editor | animation.spec.ts |

같은 줄을 고치지 않으므로 뒤에 합치는 쪽이 main 위로 맞추면 됩니다.

## 시험

항목마다 조사에 적힌 시험만 돌립니다. 묶음 끝에 한 번 더 돌릴 것:

- `npm run typecheck`, `tests/unit/architecture-cycles.test.ts`
- `tools/make/tests/test_poses.py`, `test_directions.py`, `test_status.py`
- `app/tests/e2e/maker-preview.spec.ts`, `asset-registration.spec.ts`, `room-editor.spec.ts`

## 리드 앱 확인

사본 `.wb-overnight/w23-check/`에서 06 반영(한 칸 바꿔 반영 → 안 맞음 → 되돌려 반영 → 확정 켜짐)과 07 반영을 23-3·23-4 확인과 같은 순서로 한 번씩 다시 봅니다. 등록 위치 찾기 화면을 한 번 열고 닫습니다. 화면 글이 23-4 병합 때와 같으면 통과입니다.
