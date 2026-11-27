P1 1건, P2 5건, P3 3건

`b248544`에서 ‘만들다 만 에셋’ 항목은 빠졌습니다. 예전 정리 화면이 쓰던 `art/make/hero` ID를 직접 보내도 메인은 건너뜁니다. 다만 게임의 캐릭터 폴더와 ‘지난 시도’ 폴더가 겹치면, 정리 화면에서 **게임이 읽는 등록 에셋을 통째로 옮길 수 있습니다.**

실행 중 등록 거절은 **이미 실행 중인 요청**과 **종료한 요청**을 올바르게 구분했습니다. 앱 재시작 전의 에이전트가 끝난 뒤에도 등록은 풀렸습니다. 남은 문제는 **새 실행을 누르고 프로세스가 뜨기 전**에 등록이 먼저 통과한다는 점입니다. 아래 P2 집계에는 T7 노트에서 후속으로 명시한 맵 문제 2건도 포함했습니다.

## P1

1. **자동 선택된 ‘지난 시도’와 함께 등록 에셋이 휴지통으로 갑니다.** 게임의 캐릭터 폴더를 `art/make/hero/05-joints/_attempt-1/characters`로 지정하고 그 아래 `knight`를 둡니다. 등록 목록에 `knight`가 보이는 상태에서 `05-joints`를 확정하고, 정리에서 기본 선택 그대로 ‘고른 것 휴지통으로’를 누릅니다. 재현 결과 `_attempt-1` 한 폴더가 이동했고 등록 목록에서 `knight`가 사라졌습니다. 심볼릭 링크는 필요하지 않았습니다. 정리 후보를 만들 때와 실제 이동 직전에 실제 경로를 비교해, 후보가 설정된 캐릭터 폴더나 개별 등록 에셋과 같거나 그 상위이면 제외해야 합니다. [cleanup.ts:86](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:86) · [cleanup.ts:139](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:139) · [scan.ts:382](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/scan.ts:382)

## P2

1. **단계가 다시 확인 중으로 바뀐 직후에는 자동 선택됐던 시도를 옮길 수 있습니다.** 확정 단계의 지난 시도가 체크된 상태에서 단계를 `needs_review`로 바꾸고, 정리 목록이 갱신되기 전에 ‘고른 것 휴지통으로’를 누릅니다. 메인은 다시 읽어서 `checking`으로 판정했지만, 선택 당시와 경로 ID가 같아 1개를 옮겼습니다. 이동 요청에 선택 당시 분류를 포함하고, 이동 직전 분류가 달라졌으면 건너뛰어야 합니다. 이렇게 하면 사용자가 ‘확인 중’ 목록에서 직접 고른 시도는 계속 옮길 수 있습니다. [CleanupTab.tsx:65](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/cleanup/CleanupTab.tsx:65) · [CleanupTab.tsx:85](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/cleanup/CleanupTab.tsx:85) · [cleanup.ts:139](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:139)

2. **같은 동작에서 ‘실행’을 누른 직후 ‘게임에 넣기’가 통과합니다.** 검토 가능한 동작에서 에이전트 실행을 누르고, 실행 파일 조회를 지연시킨 뒤 동작을 등록했습니다. 이때 실행 준비 상태는 `starting`, 실행 기록은 `null`이었습니다. 등록 파일이 생긴 뒤 조회를 풀자 같은 요청의 에이전트도 시작했습니다. 등록 IPC가 해당 요청의 `runOf`와 `waiting`을 함께 검사하도록 해야 합니다. 같은 파일의 삭제 경로에서 이미 두 상태를 함께 검사합니다. [assets/ipc.ts:25](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/ipc.ts:25) · [assets/ipc.ts:39](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/ipc.ts:39) · [orchestrator.ts:108](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/agents/orchestrator.ts:108)

3. **등록된 맵에서는 여전히 바탕을 끌 수 없습니다.** 제작 화면에서 바탕을 끌 수 있는 맵을 `에셋 → 맵`에서 다시 열면 불투명한 `map-preview.png`가 표시됩니다. 등록 화면에는 ‘실제 크기’와 ‘기준선’만 있습니다. 맵 등록 시 바탕을 뺀 미리보기도 보존하고 등록 화면에서 두 보기를 전환할 수 있게 해야 합니다. T7 노트에서 T2로 넘긴 기존 발견입니다. [AssetsTab.tsx:545](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/AssetsTab.tsx:545) · [T7.md:67](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/docs/design/app-update/notes/T7.md:67)

4. **한 타일셋의 바탕을 빼면서 다른 타일셋의 지형까지 지웁니다.** A 타일셋의 빨간 지형 픽셀과 B 타일셋의 빨간 바탕 픽셀이 타일 안에서 같은 위치에 오게 한 뒤 바탕을 뺐습니다. A 지형의 불투명도가 `255 → 0`이 됐습니다. 각 타일셋의 바탕을 맵 전체와 비교하기 때문입니다. 맵을 합성할 때 각 지형에 그 타일셋의 바탕 제거 규칙을 적용해야 합니다. T7 노트에 남긴 복수 타일셋 제한을 재현한 결과입니다. [mapBackdrop.ts:35](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/mapBackdrop.ts:35) · [mapBackdrop.ts:131](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/mapBackdrop.ts:131) · [T7.md:71](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/docs/design/app-update/notes/T7.md:71)

5. **맵 제작 후 소품 그림을 고치면 바탕을 끈 화면에 수정 전후 그림이 겹칩니다.** 왼쪽에 빨간 점이 있는 소품으로 맵을 만든 뒤, 소품 PNG만 고쳐 왼쪽을 투명하게 하고 오른쪽에 초록 점을 넣습니다. 바탕을 빼면 두 점이 모두 남았습니다. 저장된 맵에는 옛 소품이 이미 그려져 있고 화면이 그 위에 최신 소품을 한 번 더 그립니다. 맵을 만들 때 같은 버전의 지형과 소품으로 두 미리보기를 함께 생성하면 해결됩니다. [map_geometry.py:276](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/tools/make/map_geometry.py:276) · [mapBackdrop.ts:139](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/mapBackdrop.ts:139)

## P3

1. **재시작 전에 시작한 에이전트가 재시작 후 끝나면 옆 패널에 ‘작업 중’이 남습니다.** 이전 세션의 실행이 살아 있는 상태에서 검토 화면을 열고 프로세스가 끝나게 했습니다. 검토 화면이 다시 조회한 뒤 ‘게임에 넣기’는 풀렸지만, 옆 패널은 ‘작업 중’과 ‘멈추기’를 유지했습니다. 실행 기록은 종료로 바뀌었고 구독자에게 전달된 종료 이벤트는 0건이었습니다. 복구한 실행의 종료를 처음 확인하는 곳에서 구독자에게 한 번 알려야 합니다. [runner.ts:307](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/agents/runner.ts:307) · [AgentHandoff.tsx:103](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/ui/AgentHandoff.tsx:103)

2. **최초 실행 상태 조회가 실패하면 등록 버튼이 풀립니다.** 검토 확인란을 체크하고 첫 `agentRunGet`을 실패시키면 훅은 `{ known: true, run: null }`을 반환합니다. 이후 이벤트가 없으면 재조회도 하지 않습니다. 이미 실행 중인 요청은 메인이 거절해 파일은 보호되지만, 화면에서는 등록할 수 있는 것으로 보입니다. 첫 조회 실패 시에는 상태를 미확인으로 유지하고 재시도해야 합니다. [useAgentRun.ts:26](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/ui/useAgentRun.ts:26) · [AnimationPanel.tsx:342](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/AnimationPanel.tsx:342)

3. **같은 소품을 여러 번 배치하면 배치 횟수만큼 같은 파일을 다시 읽습니다.** 같은 소품을 1,024곳에 둔 맵에서 바탕 빼기를 한 번 실행하자 소품 JSON 조회와 PNG 조회가 각각 1,024회 발생했습니다. 한 번의 미리보기 생성 안에서 소품 이름별로 메타데이터와 디코딩한 그림을 재사용하면 됩니다. [mapBackdrop.ts:139](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/mapBackdrop.ts:139)

## 앞 리뷰 발견별 판정

| 앞 리뷰 | 판정 | 재확인 결과 |
|---|---|---|
| P1-1 옛 등록 에셋의 제작 원본 이동 | 기능 제거로 없어짐 | `registered.json` 유무와 관계없이 제작 루트가 후보에서 빠짐 |
| P1-2 게임이 읽는 에셋 폴더 이동 | 덜 고쳐짐 | `characterDir=art/make`에서 `hero`를 통째로 옮기던 경로는 사라짐. 캐릭터 폴더와 지난 시도가 겹치는 경우는 남음 |
| P1-3 확인 대기·터미널 작업 에셋 전체 이동 | 기능 제거로 없어짐 | 해당 에셋의 제작 루트를 선택할 수 없음 |
| P1-4 다른 맵이 쓰는 타일셋·소품 전체 이동 | 기능 제거로 없어짐 | 재료의 제작 루트를 선택할 수 없음 |
| P1-5 일괄 이동 중 작업을 시작한 에셋 전체 이동 | 기능 제거로 없어짐 | 제작 루트 여러 개를 일괄 이동하는 경로가 사라짐 |
| P2-1 ‘전체’ 선택과 확인 중 시도의 자동 선택 | 덜 고쳐짐 | 한 종류만 남아도 전체 선택은 안전하고, 갱신 후에는 체크가 풀림. 갱신 전 이동은 통과 |
| P2-2 실행 상태 응답 전 동작 등록 | 덜 고쳐짐 | 첫 응답이 늦는 원래 재현은 차단. 새 실행 준비 중에는 메인에서 등록이 통과 |
| P2-3 재시작한 앱에서 종료 후에도 등록 잠김 | 고쳐짐 | 복구된 실행이 끝난 뒤 등록 성공. 옆 패널 표시는 별도 P3 |
| P2-4 등록 맵에 바탕 빼기 없음 | 덜 고쳐짐 | 등록 화면에서 재현. T2 후속 |
| P2-5 바탕색과 같은 소품 픽셀 손실 | 고쳐짐 | 원래 재현의 불투명 소품 픽셀은 보존됨. 복수 타일셋과 소품 수정 후에는 별도 오류가 남음 |
| P2-6 사라진 선택 때문에 다른 제작 항목으로 이동 | 고쳐짐 | A가 사라진 뒤 표시된 B에서 다시 요청하면, B가 작업 중으로 바뀌어도 B에 머묾 |
| P3-1 상위 에셋과 하위 시도 용량 이중 합산 | 기능 제거로 없어짐 | 상위 제작 루트와 하위 시도를 함께 고를 수 없음 |
| P3-2 새 동작과 맞지 않는 ‘다시 요청’ 도움말 | 고쳐짐 | 도움말은 에셋 제작으로 한정됐고, 새 동작 `hit`에서 다시 요청하면 다음 항목 `walk`로 이동 |

## 확인한 동작

- 정상 등록은 실행 기록이 없을 때와 `succeeded`, `failed`, `stopped`일 때 모두 성공했습니다. 이전 세션의 실행 기록으로도 프로세스가 살아 있을 때는 등록을 거절했고, 종료를 확인한 뒤에는 같은 요청을 등록했습니다. [animation.ts:498](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/animation.ts:498)
- 기존 테스트는 실행 중 등록 거절, 바탕과 같은 색의 소품 보존, 목록 갱신 후 체크 해제, 사라진 제작 항목에서의 선택 복구를 직접 검사합니다. 반면 등록 단위 테스트는 실행 상태를 인자로 넘기고, 애니메이션 E2E는 실행 조회 응답을 교체합니다. 그래서 실제 실행 준비 중 등록과 재시작 후 옆 패널에 남는 상태를 잡지 못합니다. 정리 E2E도 체크가 풀릴 때까지 기다려서 그 전에 누르는 경우를 놓칩니다. [animation.test.ts:266](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/unit/animation.test.ts:266) · [animation.spec.ts:259](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/e2e/animation.spec.ts:259) · [cleanup.spec.ts:143](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/e2e/cleanup.spec.ts:143) · [todo.spec.ts:408](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/e2e/todo.spec.ts:408) · [map-backdrop.test.ts:40](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/unit/map-backdrop.test.ts:40)
- 파일을 쓰지 않도록 메모리 파일시스템에서 기존 단위 테스트 4개 파일 **41건을 실행해 모두 통과**했습니다. 별도 재현에는 실제 정리·등록 함수와 실행 조정 코드, React 컴포넌트를 사용했습니다. 파일 이동과 프로세스 생존 여부는 모의 처리했고 Electron·Playwright E2E는 재실행하지 않았습니다. 메인·렌더러 타입 검사와 `git diff --check`가 통과했고 작업 트리는 깨끗했습니다.