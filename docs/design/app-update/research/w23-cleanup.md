# Wave 23 코드 정리 조사

기준은 main `8ad2bb2c`입니다. 저장소에서 선언과 호출처, 시험을 함께 읽었습니다. 아래 시험 범위는 각 후보를 구현할 때 적용합니다.

## 현재 동작을 유지하는 정리 8건

### 1. 06·07의 확인 대기 조건을 한 곳에서 검사

- 위치 `tools/make/poses.py:245–254`, `tools/make/directions.py:328–341`, `tools/make/directions.py:385–398`
- 변경 두 단계의 반영 진입과 07의 재검사는 현재 단계가 확인 대기인지, 다른 단계가 모두 끝났는지, 처리할 결정이 남았는지 똑같이 봅니다. 이 세 조건을 `status.py`의 함수 하나로 모읍니다. 시도 번호와 파일 변경 여부는 각 호출부에서 봅니다. 07은 반영할 때만 해당 단계의 편집본을 입력 변경 검사에서 제외합니다. 06은 `export.json`에서 편집본의 판 번호와 해시를 읽는 절차를 유지합니다.
- 크기 작음. 동작이 바뀔 위험 있음. 검사 순서가 바뀌면 같은 입력에서 다른 거절 사유가 나오거나 다른 시도에 손질을 반영할 수 있습니다.
- 시험 `tools/make/tests/test_poses.py`, `test_directions.py`, `test_status.py`에서 다른 시도 번호, 처리할 결정, 바뀐 입력의 거절과 확인 대기 중 07 `--check`·`--look`을 확인합니다.

### 2. 06·07에서 Aseprite 내보내기 전후의 해시 확인을 공유

- 위치 `tools/make/poses.py:289–307`, `tools/make/directions.py:368–382`, `tools/make/reflect.py:7–26`
- 변경 내보내기 직전과 직후의 해시를 진입 때 해시와 대조하는 코드를 `reflect.py`에 모읍니다. 각 단계가 내보내기 함수와 오류 문구를 넘깁니다. 06의 네 칸 분리와 투명 RGB 정규화, 07의 방향별 내보내기는 각 단계에서 처리합니다. 현재처럼 패치를 쓰기 직전에 각 단계의 `reflection_basis`를 다시 확인합니다.
- 크기 작음. 동작이 바뀔 위험 있음. 내보내는 동안 다른 저장이 들어오면 준비한 패치를 모두 버리는지 확인해야 합니다.
- 시험 `tools/make/tests/test_poses.py`, `test_directions.py`에서 내보내는 동안 저장한 파일, 반투명 칸 거절, 검사 실패 뒤 두 번째 반영을 확인합니다. 거절되면 편집본과 패치가 그대로인지도 봅니다.

### 3. maker IPC에서 편집본 반영과 미반영 판정을 꺼내기

- 위치 `app/src/main/maker/ipc.ts:76–114`, `:129–165`, `:344–353`, `:557–605`, `:626–628`
- 변경 약 630줄인 `ipc.ts`에서 06·07의 미반영 판정과 04·06·07의 반영 처리를 가까운 제작 모듈로 옮깁니다. 조회와 확정은 같은 미반영 판정 함수를 부릅니다. IPC 등록부는 지금의 두 채널을 같은 에셋 저장 잠금으로 연결합니다. 04의 손질 검증, 경로 검증, 단계별 스크립트 인수와 오류, 변경 알림을 내보내는 시점은 유지합니다.
- 크기 보통. 동작이 바뀔 위험 있음. 잠금이 갈리면 반영과 확정을 동시에 할 수 있고, 알림이 빠지면 반영 뒤 확인 화면이 갱신되지 않습니다.
- 시험 `app/tests/e2e/maker-preview.spec.ts`의 04 반영(656행), 07 반영(749행), 06 반영(837행), 첫 검사에 걸린 07 반영(950행). `architecture-cycles.test.ts`와 타입 검사도 돌립니다.

### 4. 제작 확인 화면의 반영 상태 줄과 단추를 공유

- 위치 `app/src/renderer/assets/maker/Progress.tsx:224`, `:435–461`, `:1148–1164`
- 변경 04와 06·07에 반복되는 상태 줄과 반영 단추를 `progress/`의 작은 컴포넌트로 꺼냅니다. 여는 단추와 단계별 표시 조건은 호출부에 둡니다. 상태 줄의 빈자리와 `role="status"`, 06·07의 오래된 결과에서 반영을 막는 조건, 에셋·단계·시도를 기준으로 반영 결과를 표시하는 조건을 유지합니다.
- 크기 작음. 동작이 바뀔 위험 있음. 화면 높이, 단추 표시 조건, 다른 시도로 옮겼을 때 지난 반영 오류가 남는지 확인해야 합니다.
- 시험 `app/tests/e2e/maker-preview.spec.ts`의 04·06·07 반영 사례에서 안내, 반영 전후 단추, 재검사 결과를 확인합니다. 같은 화면에서 에셋이나 시도를 바꿨을 때 이전 메시지가 남지 않는지도 확인합니다.

### 5. 등록 파일 찾기와 파일 선택을 제작 화면에서 분리

- 위치 `app/src/renderer/assets/maker/Progress.tsx:110–156`, `:1068–1133`, `:1210–1268`, `app/src/renderer/assets/maker/RoomEditor.tsx:23`, `:1596–1600`
- 변경 1,268줄인 `Progress.tsx`에서 `RegistrationFinder`와 `RegistrationFileChoiceForm`을 `progress/` 아래로 옮깁니다. 방 편집기는 두 컴포넌트를 새 파일에서 직접 가져옵니다. 등록 미리보기는 같은 위치로 옮길 수 있고, 화면을 새로 읽거나 등록 결정을 내리는 코드는 `Progress`에 둡니다.
- 크기 보통. 동작이 바뀔 위험 있음. 파일 찾기 화면을 닫을 때 요청을 취소하는 시점과 선택을 초기화하는 토큰이 달라질 수 있습니다.
- 시험 `app/tests/e2e/asset-registration.spec.ts`에서 등록 위치 찾기·취소, 기존 파일 유지·교체를 확인합니다. `room-editor.spec.ts`의 방 등록 승인과, 미리보기도 옮기면 `map-registration-notice.spec.ts`를 확인합니다.

### 6. 사용처가 없는 제작 상수와 상태 문구 제거

- 위치 `app/src/shared/maker/kinds.ts:68`, `app/src/shared/maker/steps.ts:211–217`
- 변경 저장소 전체에서 `ASSET_KIND_IDS`와 `STATE_LABELS`는 선언만 나옵니다. 두 export와 `STATE_LABELS`에만 든 상태 문구를 삭제합니다. 종류와 상태를 검증하는 기존 목록은 유지합니다.
- 크기 작음. 저장소 기준 동작이 바뀔 위험 없음.
- 시험 `app/tests/unit/maker-spec.test.ts`, `maker-stages.test.ts`와 타입 검사.

### 7. 현재 화면과 맞지 않는 주석 정리

- 위치 `app/src/main/maker/ipc.ts:121–125`, `app/src/renderer/assets/maker/Progress.tsx:1184`, `app/src/renderer/assets/maker/progress/StepDetails.tsx:66`
- 변경 IPC 등록부의 캐릭터 전용 설명과 예전 채널 열거를 현재 제작 IPC 범위에 맞춥니다. 「자세히」를 띄운 옛 화면과 시안을 설명하는 주석은 없애고, 설명이 필요하면 현재 단계의 내용을 옆 패널에서 접어 보인다는 점만 남깁니다.
- 크기 작음. 동작이 바뀔 위험 없음.
- 시험 주석을 현재 핸들러와 JSX에 대조하고 diff에서 실행 코드가 바뀌지 않았는지 확인합니다.

### 8. 06·07 지침에서 반영 명령의 판 번호와 검사 결과를 설명

- 위치 `tools/make/steps/06-poses.md:16`, `:21`, `tools/make/steps/07-directions.md:5`, `:16`. 구현 근거 `tools/make/poses.py:273–278`, `:361–366`, `tools/make/directions.py:317–325`, `:447–455`
- 변경 06의 「모든 `poses.py` 실행에 같은 `--version N`」을 원본을 읽는 준비·손질·검사 명령으로 좁힙니다. 반영은 `export.json`에 적힌 판을 씁니다. 06과 07 모두 저장한 픽셀을 반영하면 검사에 걸려도 반영 명령은 종료 코드 0을 돌려준다고 적습니다. 결과는 각 단계의 `checks.json`과 앱의 확정 가능 여부로 확인합니다.
- 크기 작음. 동작이 바뀔 위험 없음.
- 시험 단계 지침을 CLI 분기 및 `tools/make/tests/test_poses.py`, `test_directions.py`의 기존 반영 시험에 대조합니다. 문서만 바꾸면 별도 실행 시험은 필요 없습니다.

## 동작이나 계약이 바뀌는 후보 2건

### 9. 호출처가 없는 공개 팔레트 읽기 IPC 제거

- 위치 `app/src/shared/ipc.ts:160`, `app/src/preload/index.ts:158`, `app/src/shared/contracts/api.ts:251`, `app/src/main/maker/ipc.ts:524`, `docs/character-maker-architecture.md:317–322`
- 변경 `makerReadPalette`와 `wb:maker-read-palette`는 저장소 안에서 채널 등록과 통과 연결, 계약, 설명에만 나옵니다. 외부 호출처가 없다는 확인을 거쳐 두 이름을 계약과 문서에서 제거하고, `app/src/main/maker/ports.ts:56`과 `app/tests/unit/maker-palette.test.ts:1`에 남은 설명을 고칩니다. 설정과 새 에셋 화면에서 쓰는 `makerPickPalette`, 요청을 검증하는 저장소의 팔레트 읽기는 유지합니다.
- 크기 작음. 동작이 바뀔 위험 있음. 저장소의 앱 호출은 없지만, 외부에서 `window.wb.makerReadPalette`를 쓰면 호출이 깨집니다. 공개 계약을 줄이는 변경입니다.
- 시험 타입 검사, `app/tests/unit/maker-palette.test.ts`, `app/tests/e2e/maker.spec.ts:791–802`의 팔레트 선택 흐름. 채널 이름과 메서드 이름으로 다시 검색해 남은 참조를 확인합니다.

### 10. 06의 보통 검사에서 내보내기가 실패해도 이전 편집본 보존

- 위치 `tools/make/poses.py:85–97`, `:149–161`, `:209–229`, `tools/make/aseprite_io.py:145–161`, `app/src/renderer/assets/maker/Progress.tsx:435–439`, `:1157–1164`. 기존 보고 `docs/design/app-update/reviews/W23-4-final.md:14`
- 변경 손수정 반영 뒤 검사에 걸리면 `export.json`이 남습니다. 같은 시도의 그림을 고쳐 보통 검사를 돌릴 때 새 편집본을 먼저 쓰고 내보내기가 두 번 실패하면, 옛 해시로 새 편집본을 검사해 「먼저 반영하세요」에서 막힙니다. 이때 상태는 `failed`라 반영을 열 수 없습니다. 임시 파일에서 새 편집본을 만들고 내보내기 검증까지 끝낸 뒤 정식 파일과 해시를 갱신합니다. 갱신 직전에도 편집본을 확인해 검사 도중 사용자가 저장한 파일을 보존합니다.
- 크기 보통. 동작이 바뀔 위험 있음. 내보내기 실패 뒤 남는 편집본과 다시 실행했을 때의 결과가 바뀝니다. 정식 파일과 해시를 갱신하는 중 오류가 나도 편집본이 막다른 상태에 남지 않아야 합니다.
- 시험 `tools/make/tests/test_poses.py`에 같은 시도의 기존 해시가 있고 편집본 생성만 성공한 뒤 내보내기가 두 번 실패하는 경우를 추가합니다. 이전 편집본과 기록 보존, 이후 재실행, 검사 도중 사용자 저장 보호를 확인합니다. 기존 06 반영 단위 시험과 `app/tests/e2e/maker-preview.spec.ts`의 06 반영도 다시 확인합니다.

## 23-1·23-2 뒤에 다시 볼 것

| 묶음 | 구역 |
| --- | --- |
| 23-1 | `app/src/renderer/assets/AnimationPanel.tsx:1129`의 바뀐 컷 검토 줄, `app/src/shared/animation.ts:295`의 `AnimationLiveFrames`, `app/src/main/assets/animation.ts:1295`의 `exportLiveDraft` |
| 23-2 | `app/src/renderer/assets/AssetsTab.tsx:701`의 동작 목록 상태 글, `app/src/main/agents/orchestrator.ts:84`의 `notifyQueue`와 `:222`의 `drainQueue`, `app/src/renderer/ui/AgentHandoff.tsx:94` |

## 23-1·23-2 구역

main `a4b9336c` 기준. 세 건 모두 작은 정리이며 기존 동작을 유지합니다.

| 위치 | 변경 | 위험과 시험 범위 |
| --- | --- | --- |
| `app/src/shared/animation.ts:297–301`, `app/src/main/assets/animation.ts:1316–1363`, `app/src/renderer/assets/AnimationPanel.tsx:834–852` | `AnimationLiveFrames.changed`에 1부터 세는 컷 번호이며 그림 픽셀을 비교한 결과라고 적습니다. `[]`는 그림이 그대로라는 뜻이고, 비교 대상이 아니거나 비교할 수 없으면 필드를 생략합니다. | 주석만 추가합니다. `app/tests/unit/animation.test.ts:988`의 컷 번호, 시간만 변경, 비교 불가 사례와 대조합니다. |
| `app/src/renderer/assets/AssetsTab.tsx:102–128`, `:343–353` | 동작 목록의 「실행 기다림」과 「모두 실행」 대상 선별에 같은 지역 함수를 씁니다. 대기열에 들어갔거나 실행 기록이 있는 요청을 가르는 기존 조건을 그대로 옮깁니다. | 조건을 옮길 때 대기·멈춤 상태 글과 일괄 실행 건수가 그대로인지 `app/tests/e2e/animation.spec.ts:1884`의 「모두 실행」 시험으로 확인합니다. |
| `app/src/main/agents/orchestrator.ts:85`, `:206–229`, `:270–283` | `notifyQueue`에 게임 ID를 넘기고 수동 일괄 추가도 이 함수로 알립니다. 대기열 항목을 빼거나 자동 항목을 걷어낼 때는 영향받는 게임 ID만 `Set`에 모읍니다. 대기열을 바꾸기 전에 모으고, 바꾼 뒤 기존 순서대로 게임마다 한 번 알립니다. | 알림 순서와 대기 번호 갱신에 주의합니다. `app/tests/e2e/animation.spec.ts:1884`에서 일괄 추가와 취소 뒤 대기 안내를 확인하고, 여러 게임이 섞인 대기열에서 자동 이어 가기를 끌 때 수동 항목이 남고 게임마다 한 번 알리는지 확인합니다. |
