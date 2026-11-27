# Wave 4 확인에서 나온 결함 다섯 건

| 결함 | 수정 전 원인 | 처리 |
| --- | --- | --- |
| 1. 게임에 넣은 맵의 02 다시 요청과 05 실행이 막힘 | `app/src/main/maker/agentTarget.ts:50`이 게임의 등록 폴더나 `registered.json`을 발견하면 제작 단계를 읽기 전에 막힘으로 처리했습니다. | 등록 여부와 별개로 제작 단계를 읽어 02 다시 요청, 02 확정, 05 실행을 제공합니다. 최종 등록은 기존 검사(`app/src/main/assets/transfer.ts:256,289`)를 거칩니다. ‘확정하고 게임에 넣기’에서 등록을 거부하면 ‘이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다’를 표시합니다. |
| 2. 02 확정 뒤 05가 ‘에이전트 작업 중’에 머무름 | `app/src/shared/agents.ts:204`는 `status.json`이 실행 종료보다 나중에 갱신되면 종료 판정을 버렸습니다. 02 확정도 `status.json`을 갱신하므로, `app/src/shared/maker/stages.ts:156`이 최근 갱신을 작업 중으로 해석했습니다. | 제작 화면과 할 일이 프로세스 상태와 실행 기록의 종료 시각을 봅니다. 종료 뒤 다른 수동 실행이 시작된 경우는 단계의 시작 기록으로 구분합니다. 02 확정 도구가 05를 준비하고 멈추면 ‘실행’을 표시하고, 자동 이어서 실행을 켠 경우 대기열에서도 05를 이어갑니다. 픽셀 그림 확정 뒤 관절 단계가 기다리는 경우와 실제 실행이 시작된 경우도 검사했습니다. |
| 3. 02 다시 요청 직후 머리글이 ‘확정됨’으로 표시됨 | `app/src/renderer/assets/maker/Progress.tsx:207,507`은 저장된 02 결과가 있으면 지난 결과의 머리글을 표시하고 ‘실행’을 숨겼습니다. | 현재 02가 에이전트 차례면 다른 제작 탭과 같은 머리글과 ‘실행’을 표시합니다. 이전 단계를 열면 확정한 색상표를 다시 볼 수 있습니다. |
| 4. 방 편집에서 등록한 새 방이 할 일의 ‘멈춘 것’에 들어감 | `app/src/main/maker/agentTarget.ts:50–52`가 등록된 맵을 할 일의 막힘 항목으로도 만들었습니다. | 등록을 마치고 남은 제작 단계가 없는 방은 등록 카드에서 열 수 있습니다. 할 일에는 항목을 만들지 않습니다. |
| 5. 새 방의 칸 수가 늘 16×16 | `app/src/renderer/assets/maker/RoomEditor.tsx:28`에서 칸 수 초기값을 고정했습니다. | ‘이 방으로 새 방’이 불러온 원본 방의 가로·세로 칸 수를 초기값으로 씁니다. |

## 시험 결과

| 실행 | 통과 | 실패 | 건너뜀 |
| --- | ---: | ---: | ---: |
| 수정 전 회귀 시험 다섯 건 | 0 | 5 | 63 |
| 수정 후 관련 Vitest 8개 파일 | 124 | 0 | 0 |
| 앱 TypeScript 검사 | 1 | 0 | 0 |
| Electron 빌드 | 1 | 0 | 0 |
| Playwright 화면 시험 | 0 | 3 | 0 |

회귀 시험 다섯 건은 각각 수정 전에 해당 결함으로 실패했고 수정 후 Vitest에서 통과했습니다. Playwright는 Electron이 첫 창을 열기 전에 `SIGABRT`로 종료돼 세 건 모두 앱 실행 준비에서 실패했습니다. 시험은 임시 디렉터리의 예제 사본을 사용했습니다.

앱 디렉터리에서 실행합니다. 방 편집과 맵 제작 도구가 쓰는 `python3`에는 Pillow와 NumPy가 필요합니다.

```sh
cd app
npx vitest run tests/unit/maker-maps.test.ts tests/unit/room-editor.test.ts tests/unit/maker-review-screens.test.ts tests/unit/new-room-form.test.ts tests/unit/maker-stages.test.ts tests/unit/assets-overview-list.test.ts tests/unit/todo-review.test.ts tests/unit/codex-agent-recovery.test.ts
npm run typecheck
npx electron-vite build
npx playwright test tests/e2e/maker.spec.ts tests/e2e/room-editor.spec.ts --workers=1 --grep 'choose finished assets, review a tiny colour map|creates a blank room|keeps the registered v1 card'
```

## 손댄 파일

- `app/src/main/assets/overview.ts`
- `app/src/main/maker/agentTarget.ts`
- `app/src/renderer/assets/AssetsTab.tsx`
- `app/src/renderer/assets/home/AssetsHome.tsx`
- `app/src/renderer/assets/maker/Progress.tsx`
- `app/src/renderer/assets/maker/RoomEditor.tsx`
- `app/src/shared/agents.ts`
- `app/src/shared/maker/stages.ts`
- `app/src/shared/overview.ts`
- `app/tests/e2e/maker.spec.ts`
- `app/tests/e2e/room-editor.spec.ts`
- `app/tests/unit/maker-maps.test.ts`
- `app/tests/unit/maker-review-screens.test.ts`
- `app/tests/unit/maker-stages.test.ts`
- `app/tests/unit/new-room-form.test.ts`
- `app/tests/unit/room-editor.test.ts`
- `docs/design/app-update/notes/W4-fix.md`

## 두 번째

### 원인

`makerConfirm`과 `makerFinish`는 모두 `finishMake`를 호출했습니다(`app/src/main/maker/ipc.ts:168,172`). `app/src/main/maker/finish.ts:31`이 거절 문구 뒤에 `(모든 단계가 끝났습니다.)`를 붙였고, `app/src/renderer/assets/maker/Progress.tsx:360`의 문자열 비교가 어긋났습니다. 확정이 끝난 방은 `app/src/main/maker/agentTarget.ts:102`에서 할 일 없이 등록 상태로 돌아갔고, `app/src/renderer/assets/home/AssetsHome.tsx:195`의 등록 카드에는 ‘작업 파일 있음’만 표시됐습니다.

### 처리

- 두 확정 경로가 `room-already-registered`를 전달합니다. 제작 화면은 이 코드로 등록 거절을 판단합니다. 기존 등록 검사에서 복사 전에 반환하며, 05 확정은 제작 기록에 남깁니다.
- 화면을 다시 열면 확정된 05의 배치 JSON·바닥·미리보기를 게임 파일과 비교합니다. 제작본이 다르면 제작 화면 머리와 등록 카드, 할 일의 ‘알림’에 ‘제작본이 게임보다 새로움 · 다시 넣기는 아직 지원하지 않음’을 표시합니다.

### 시험

| 실행 | 통과 | 실패 | 건너뜀 |
| --- | ---: | ---: | ---: |
| 수정 전 회귀 시험 | 1 | 3 | 0 |
| 수정 후 관련 Vitest 5개 파일 | 67 | 0 | 0 |
| 앱 TypeScript 검사 | 1 | 0 | 0 |
| Electron 빌드 | 1 | 0 | 0 |
| Playwright 화면 시험 | 0 | 1 | 0 |

단위 시험은 임시 예제 사본에서 두 확정 경로의 거절 코드와 등록 파일의 바이트 보존을 확인합니다. 확정 전과 변경 없는 확정에 대한 대조 시험도 포함합니다. Playwright는 Electron의 첫 창이 열리기 전에 `Process failed to launch!`가 발생해 화면 검증까지 도달하지 못했습니다. 리드는 빌드 후 아래 마지막 명령으로 화면 시험 한 건을 실행할 수 있습니다. `python3`에는 Pillow와 NumPy가 필요합니다.

```sh
cd app
npx vitest run tests/unit/map-registration-notice.test.ts tests/unit/maker-maps.test.ts tests/unit/room-editor.test.ts tests/unit/assets-overview-list.test.ts tests/unit/todo-review.test.ts
npm run typecheck
npx electron-vite build
npx playwright test tests/e2e/map-registration-notice.spec.ts --workers=1
```

### 손댄 파일

- `app/src/main/assets/overview.ts`
- `app/src/main/assets/transfer.ts`
- `app/src/main/maker/agentTarget.ts`
- `app/src/main/maker/finish.ts`
- `app/src/main/maker/ipc.ts`
- `app/src/main/todo.ts`
- `app/src/renderer/assets/home/AssetsHome.tsx`
- `app/src/renderer/assets/maker/Progress.tsx`
- `app/src/renderer/todo/TodoTab.tsx`
- `app/src/renderer/todo/todo.css`
- `app/src/renderer/ui/ScreenHeader.tsx`
- `app/src/renderer/ui/layout.css`
- `app/src/shared/contracts/api.ts`
- `app/src/shared/contracts/maker.ts`
- `app/src/shared/overview.ts`
- `app/src/shared/todo.ts`
- `app/tests/e2e/map-registration-notice.spec.ts`
- `app/tests/fixtures/rooms.ts`
- `app/tests/unit/maker-maps.test.ts`
- `app/tests/unit/map-registration-notice.test.ts`
- `app/tests/unit/room-editor.test.ts`
- `docs/design/app-update/notes/W4-fix.md`

## 세 번째

### 가져오기 규칙

`shared/maker`는 같은 폴더의 모듈, 공용 검증기, 제작 규칙만 가져올 수 있습니다(`app/tests/unit/maker-imports.test.ts:18–19`). `64e9b6e`는 `app/src/shared/maker/stages.ts:2`에 `../agents` 가져오기를 추가했습니다. `makerAgentLiveness`를 `app/src/shared/agents.ts:208`로 옮겼습니다. 할 일과 제작 화면은 옮긴 함수를 호출하고, 단계 판정에 그 반환값을 넘깁니다.

### 에셋 목록과 할 일

5,800개 조합 모두에서 에셋 목록과 할 일의 안내 문구가 일치했습니다. 상태값이 달랐던 8개 조합은 `02-pixel=done`을 설정한 맵과 `05-map=pending`을 설정한 맵, 두 시험 데이터에서 나왔습니다. 둘 다 05가 첫 미완료 단계입니다. 실행 기록과 대기열 항목이 없는 경우에 두 데이터 각각에서 거절 플래그와 자동 이어서 실행 설정의 네 조합이 모두 실패했습니다. 이 시험은 실행 기록이 없으면 거절 플래그를 사용하지 않습니다(`app/tests/unit/codex-assets-overview.test.ts:79`).

`64e9b6e`부터 05를 준비한 맵에 실행 중인 에이전트가 없으면 `status.json`을 갱신한 직후에도 에이전트 차례(`agent_turn`)로 판정합니다(`app/src/shared/maker/stages.ts:84–86,162–163`). 두 화면은 `makeEntries`가 만든 할 일 항목을 읽습니다. 할 일은 항목의 `stopped` 그룹을 ‘멈춘 것’으로 표시합니다. 에셋 목록은 같은 항목에 `waitsForRun`이 표시되어 있으면 ‘실행 기다림’(`idle`)으로 보여 줍니다(`app/src/main/maker/agentTarget.ts:155–159,207`, `app/src/main/assets/overview.ts:17,27–28`). 화면별 상태 정의가 이 구분을 명시합니다(`app/src/shared/todo.ts:4–10`, `app/src/shared/overview.ts:5–16`). 조합 시험의 비교식은 `queued`만 `running`으로 대응합니다(`app/tests/unit/codex-assets-overview.test.ts:87`). 화면 설계에 맞추려면 비교식에서 `idle`을 할 일의 `stopped`에도 대응시켜야 하므로, 요청에 따라 이 실패를 남겼습니다.

### 시험

| 실행 | 통과 | 실패 | 건너뜀 |
| --- | ---: | ---: | ---: |
| 수정 전 `maker-imports`, `codex-assets-overview` | 12 | 2 | 0 |
| `64e9b6e` 직전 사본의 상태 조합 시험 | 1 | 0 | 10 |
| 임시 시험에서 5,800개 안내 문구 검사 및 상태 차이 집계 | 1 | 0 | 10 |
| 수정 후 관련 단위 시험 11개 파일 | 126 | 1 | 0 |
| 앱 TypeScript 검사 | 1 | 0 | 0 |

조합 시험만 실행한 두 행은 필터로 다른 10개 시험을 제외했습니다. 임시 시험은 상태가 다른 조합을 모아 출력했습니다. 첫 수정 후 실행에서는 기본 `python3`에 Pillow가 없어 맵 등록 시험 4건이 추가로 실패했습니다. 아래 단위 시험은 Pillow와 NumPy가 설치된 Python 3.13.5를 `PATH` 앞에 두고 실행했습니다.

```sh
cd app
PATH="$HOME/.pyenv/versions/3.13.5/bin:$PATH" npx --no-install vitest run \
  tests/unit/maker-imports.test.ts tests/unit/codex-assets-overview.test.ts \
  tests/unit/maker-stages.test.ts tests/unit/todo-review.test.ts \
  tests/unit/map-registration-notice.test.ts tests/unit/assets-overview-list.test.ts \
  tests/unit/maker-maps.test.ts tests/unit/codex-agent-recovery.test.ts \
  tests/unit/maker-review-screens.test.ts tests/unit/real-run-followups.test.ts \
  tests/unit/architecture-cycles.test.ts
npm run typecheck
```

### 손댄 파일

- `app/src/main/maker/agentTarget.ts`
- `app/src/renderer/assets/maker/Progress.tsx`
- `app/src/shared/agents.ts`
- `app/src/shared/maker/stages.ts`
- `app/tests/unit/maker-stages.test.ts`
- `docs/design/app-update/notes/W4-fix.md`
