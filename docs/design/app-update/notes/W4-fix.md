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
