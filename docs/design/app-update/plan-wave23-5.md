# Wave 23-5 계획: 코드 정리

2026-12-04 · 리드·계획 claude-b. 사용자 지시: "우선 거기까지 하고 코드 정리 함 가자". Wave 23의 기능 넷(23-1–23-4) 다음 묶음입니다. 재료는 codex-b의 조사 `research/w23-cleanup.md`(main 8ad2bb2c 기준, 10건)입니다. 파일:줄과 시험 범위는 조사에 있고, 이 계획은 무엇을 어디까지 할지만 정합니다. agy 검증(`reviews/W23-5-plan-agy.md`: 틀린 곳 2, 빠진 것 5, 겹침 2, 줄일 것 4)을 모두 반영한 판입니다. 줄인 것: 2번(해시 대조 공유), 4번(반영 줄 컴포넌트), 5번의 등록 미리보기 옮기기, 이 브랜치에 23-1·23-2 구역 정리 덧붙이기.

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
- 9: 앱 안에서 부르는 곳이 없는 `makerReadPalette`, `wb:maker-read-palette`를 계약, preload, 채널, 문서에서 지웁니다. 이 IPC는 앱의 렌더러만 쓰는 내부 계약이라 바깥 사용자는 없습니다. 이것만 쓰던 import(`contracts/api.ts`의 `PaletteReadResult`, `main/maker/ipc.ts`의 `readPaletteFile`)도 지웁니다. `docs/character-maker-architecture.md`에서는 IPC 선언 줄만 지우고, 그 아래 `MakeStore.readPalette`의 팔레트 파일 검증 규칙 설명은 남깁니다. `makerPickPalette`와 저장소 쪽 팔레트 읽기는 둡니다.

### 06·07 반영 도구 (1, 2, 10)

- 1: 확인 대기 여부, 다른 단계 완료, 처리 안 된 결정, 이 세 조건을 `status.py`의 함수 하나로 모읍니다. 함수는 예외 대신 참·거짓을 돌려줍니다. 06과 07은 거절 글이 서로 다르고, `directions.run`은 이 값을 `revisiting`으로 그대로 쓰기 때문입니다. 시도 번호, 파일 변경, 07의 편집본 입력 제외는 호출부에 둡니다. 거절 문구와 검사 순서는 지금과 같게 둡니다. 같은 입력에서 같은 거절 글이 나오는지 시험으로 확인합니다.
- 2(뺌): 해시 대조는 각 5줄이라 함수로 빼면 호출부가 오히려 길어집니다. 그대로 둡니다.
- 10(줄임): 조사의 임시 파일 방식 대신 안내만 고칩니다. 06이 확인 대기가 아닌데 편집본 해시가 기록과 다르면, 가드는 실행을 계속 막되 「Aseprite에서 저장한 무기 자세를 먼저 반영하세요」 대신 「무기 자세 편집본이 기록과 다릅니다. 무기 자세를 다시 요청하세요.」로 멈춥니다. 반영은 확인 대기에서만 되기 때문입니다(W23-4 최종 리뷰의 넘길 것). `require_pose_step`은 지금 `status.prepare`만 불러 06의 상태를 모르므로, `export.json`이 있을 때 `status.load(d)`로 06의 `state`를 읽어 글을 고릅니다(`read_status`는 파일이 없으면 예외라 쓰지 않음). 확인 대기일 때의 글과 동작은 그대로입니다. 단위 시험은 두 갈래를 모두 봅니다: `failed`와 다른 해시 → 새 글, `needs_review`와 다른 해시 → 지금 글, 두 경우 모두 편집본과 기록 그대로.

### 앱 (3, 4, 5)

- 3: `main/maker/ipc.ts`에서 06·07 미반영 판정과 04·06·07 반영 처리를 독립 파일(예: `main/maker/editorReflection.ts`)로 옮깁니다. `usecases.ts`, `store.ts`, `management.ts`에 넣으면 안 됩니다: 판정이 `assets/transfer`의 `assetFile`을 부르고 `transfer.ts`가 그 셋을 가져와 순환이 생깁니다. 잠금 `pixelSaves`는 10여 개 핸들러가 함께 쓰는 Map이므로 새 파일이 따로 갖지 않고, `ipc.ts`가 잠금과 `ctx?.emit`(성공과 실패 모두 `finally`에서 알림)을 넘깁니다. 조회와 확정은 같은 판정 함수를 부릅니다. 스크립트 인수와 오류 글, 변경 알림 시점은 그대로입니다.
- 4(뺌): 04 줄은 상태 줄과 반영 단추 사이에 「Aseprite로 열기」가 있고 확정 뒤에도 상태 줄이 남아, 06·07 줄과 배치와 조건이 다릅니다. 06·07은 23-4에서 이미 한 블록입니다. 그대로 둡니다.
- 5: `RegistrationFinder`(지금 `Progress.tsx:1210-1268`)와 `RegistrationFileChoiceForm`(`132-156`)만 `progress/` 아래 파일로 옮기고 방 편집기는 새 파일에서 가져옵니다. 조사의 `110-130`은 등록 미리보기만 쓰는 `RegistrationPictures`라 옮기지 않습니다. 등록 미리보기는 `Progress`의 지역 변수를 많이 써서 그대로 둡니다.

## 하지 않을 것

- 23-1·23-2 구역(`AnimationPanel.tsx` 검토 줄, `AnimationLiveFrames`, `exportLiveDraft`, `AssetsTab.tsx` 동작 목록 글, 오케스트레이터 대기열, `AgentHandoff`)은 건드리지 않습니다. 23-5는 이 범위로 끝내고 합칩니다. 그 구역은 23-2가 main에 들어간 뒤 리드가 짧은 조사를 따로 맡기고, 정리할 것이 있을 때만 작은 작업으로 합니다.
- 새 기능, 화면 배치 변경, 검사 기준 변경은 하지 않습니다.
- 지금 시험이 덮지 않는 드문 경우를 쫓지 않습니다. 찾으면 노트에 적고 넘깁니다.

## 23-2와 겹치는 곳

| 파일 | 23-5 | 23-2 |
| --- | --- | --- |
| `app/src/shared/ipc.ts`, `app/src/preload/index.ts`, `app/src/shared/contracts/api.ts` | 9: 팔레트 읽기 줄 삭제 | 대기열 IPC를 더할 수 있음 |
| `app/tests/e2e/` | maker-preview, asset-registration, room-editor, maker(팔레트 선택) | animation.spec.ts |

같은 줄을 고치지 않으므로 뒤에 합치는 쪽이 main 위로 맞추면 됩니다.

## 시험

항목마다 조사에 적힌 시험만 돌립니다. 묶음 끝에 한 번 더 돌릴 것:

- `npm run typecheck`, `tests/unit/architecture-cycles.test.ts`
- `tools/make/tests/test_poses.py`, `test_directions.py`, `test_status.py`
- `app/tests/unit/maker-spec.test.ts`, `maker-stages.test.ts`(6), `maker-palette.test.ts`(9)
- `app/tests/e2e/maker-preview.spec.ts`, `asset-registration.spec.ts`, `room-editor.spec.ts`, `maker.spec.ts`의 팔레트 선택(9)

## 리드 앱 확인

사본 `.wb-overnight/w23-check/`에서 06 반영(한 칸 바꿔 반영 → 안 맞음 → 되돌려 반영 → 확정 켜짐)과 07 반영을 23-3·23-4 확인과 같은 순서로 한 번씩 다시 봅니다. 등록 위치 찾기 화면을 한 번 열고 닫습니다. 화면 글이 23-4 병합 때와 같으면 통과입니다.
