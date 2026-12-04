# Wave 24-1 최종 리뷰

`app/w24-1`의 `a6068c92`를 바탕 `c24b0196`과 비교하고, 계획 R1–R5와 작업 노트를 대조했습니다. 합치기 전 고칠 것 2건, 넘길 것 2건입니다. 앱과 시험은 실행하지 않았습니다.

## 합치기 전 고칠 것

1. **R4 · 할 일에서 후보를 다시 읽기 전에 「모두 실행」을 다시 누를 수 있습니다.** `useRunBatch`는 `await reload()` 뒤 접수 중 상태를 끕니다. 할 일의 `refresh`는 150ms 뒤에 `todoList`를 읽도록 예약하고 바로 돌아옵니다. 그동안 이전 건수로 단추가 다시 켜집니다. 일부 접수로 실제 후보가 한 건만 남았을 때도 이전 목록을 다시 보낼 수 있고, 두 번째 클릭이 일부 접수 안내를 지웁니다. 에셋 탭의 갱신 함수처럼 최신 응답을 받을 때까지 접수 중 상태를 유지해 주세요. 할 일 E2E는 첫 거절 때 기존 후보를 그대로 두므로 이 경우를 잡지 못합니다. 갱신 응답을 늦추고 남은 후보가 두 건 미만일 때 다시 누를 수 없는지 확인해 주세요. (`app/src/renderer/ui/RunBatch.tsx:10–23`, `app/src/renderer/todo/TodoTab.tsx:29–51,70,182–190`, `app/src/renderer/assets/AssetsTab.tsx:103–109`, `app/tests/e2e/todo.spec.ts:835–864`)
2. **R4 · 예약한 결과 줄에서 거절 이유와 일부 접수 내역이 잘립니다.** 두 탭이 쓰는 결과 줄은 높이 34px을 유지합니다. 목록 폭은 240px이고 좁은 창에서는 200px입니다. 단추는 줄어들지 않고 글은 남은 폭 한 줄에서 말줄임됩니다. 단추가 보이는 동안에는 거절 이유를 읽기 어렵고, 단추가 숨은 뒤에도 긴 일부 접수 문구가 잘립니다. 마우스를 올리면 전문이 나오지만 글에 키보드로 초점을 줄 수 없습니다. 예약한 줄에서 접수 건수와 빠진 이유를 읽을 수 있게 배치하고, 필요한 경우 전문을 키보드로도 열 수 있게 해 주세요. 좁은 폭에서 안내가 읽히고 아래 줄 위치가 그대로인지 함께 확인해 주세요. 현재 E2E는 DOM의 글과 줄 위치를 확인합니다. (`app/src/renderer/ui/RunBatch.tsx:14–17,29–32`, `app/src/renderer/ui/run-batch.css:1–4`, `app/src/renderer/ui/layout.css:40–43,76–79`, `app/tests/e2e/todo.spec.ts:856–864`, `app/tests/e2e/animation.spec.ts:1926–1936`)

## 넘길 것

1. **R5 · 할 일의 동작 머리에서 다음 행동이 중복됩니다.** 상태 파일은 작업 중인데 실행 기록이 실패로 끝난 경우 `job.message`가 이미 작업 기록을 보고 실행하라고 안내합니다. 할 일 항목을 만들 때 같은 안내를 한 번 더 붙입니다. 실행할 수 있는 단추와 실패 이유는 남습니다. 이후 머리 글을 정리할 때 공유하는 메시지에서 다음 행동을 한 번만 붙이면 됩니다. (`app/src/main/assets/animation.ts:796–800,828–832`, `app/src/main/assets/animationTarget.ts:65–69`, `app/src/main/todoItems.ts:23–24`)
2. **IPC 주석을 갱신할 수 있습니다.** `agentRunEnqueue`는 동작·제작·실험 후보를 받지만 API 주석은 동작만 넣는다고 설명합니다. (`app/src/shared/contracts/api.ts:371–372`)

## 확인한 범위

- R1 후보는 main에서 정합니다. 동작은 기준 그림과 대체 여부, 대기·실행 기록을 확인합니다. 제작은 첫 실행 전 상태와 작업·실행 기록을 확인하고, 실험은 보관하지 않은 실험의 최신 시도가 실행 전인지 확인합니다. 할 일의 건수는 접힌 동작 묶음의 개별 요청까지 셉니다. (`app/src/main/assets/animationTarget.ts:45–65`, `app/src/main/maker/agentTarget.ts:187–190`, `app/src/main/gym/experimentTarget.ts:12–40`, `app/src/renderer/todo/TodoTab.tsx:189–190`)
- 차례가 오면 손 대기만 자기 대기 항목을 빼고 후보인지 다시 봅니다. 자동 대기(`manual: false`)는 기존 `agentWanted`를 따릅니다. 실험 접수·시작·취소로 대기열이 바뀌면 `gym` 알림을 보내고 실험 화면이 다시 읽습니다. 준비 중인 항목은 할 일에서 작업 중으로 분류합니다. (`app/src/main/agents/orchestrator.ts:85–91,212–235,273–299,369–375`, `app/src/main/todo.ts:15–22`, `app/src/renderer/skills/ExperimentSheet.tsx:118–122,152`, `app/src/renderer/skills/RefinePanel.tsx:101–110,270–275`)
- 거절·일부 접수 글이 남아 있으면 할 일에서 후보가 0건이어도 머리를 그립니다. 단추를 숨겨도 결과 줄의 높이는 유지됩니다. 동작을 멈춘 경우에는 이어서 만드는 행동을, 시작 실패에는 실행 기록의 이유를 표시합니다. 상태 파일에 도구·검사·범위 이유가 있으면 그 기록을 우선합니다. (`app/src/renderer/todo/TodoTab.tsx:306–331`, `app/src/renderer/ui/run-batch.css:1–4`, `app/src/main/assets/animation.ts:794–832`)
- 24-3 `c1a864d4`와 대조한 결과, `Progress.tsx`에서 24-1은 대기 안내를, 24-3은 검사 요약과 상세 글을 고쳤습니다. 24-2 진행분 `8d55045d`와는 `animation.ts`의 머리 글과 비교 자료 읽기, `contracts/api.ts`의 에이전트 API와 에셋 API, 동작 단위·E2E의 관련 시험 블록이 갈립니다. 24-1은 24-2의 비교 화면인 `AnimationPanel.tsx`에 손대지 않았습니다. (`app/src/renderer/assets/maker/Progress.tsx`, `app/src/main/assets/animation.ts`, `app/src/shared/contracts/api.ts`, `app/tests/unit/animation.test.ts`, `app/tests/e2e/animation.spec.ts`)
