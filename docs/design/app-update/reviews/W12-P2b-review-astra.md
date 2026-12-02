P1 2건, P2 3건, P3 0건

## P1. `anim_undo`가 수정 범위 밖의 손수정까지 되돌립니다

3·6번 부분 요청에서 에이전트가 3번을 고친 뒤, 사용자가 Aseprite에서 2번을 손질해 저장합니다. 이때 `anim_read`로 최신 SHA를 읽고 `anim_undo`를 호출하면 2번과 3번이 함께 되돌아갑니다. `anim_undo`는 최신 SHA만 확인하고 작업본 전체를 과거 파일로 교체합니다. 2번이 요청 시작 당시 그림으로 돌아가므로 마지막 `review`도 손수정 손실을 잡지 못합니다. [anim.py:310](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/partrig/partrig/anim.py:310) · [scope.py:51](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/scope.py:51)

되돌릴 편집이 끝났을 때 기록한 SHA와 현재 작업본의 SHA를 비교해 주세요. 그 사이에 사용자가 저장했다면 파일을 교체하기 전에 멈춰야 합니다.

## P1. 부분 `rigbuild`가 시간만 바꿀 때도 손으로 칠한 셀을 덮습니다

3·6번의 `body`에 손수정이 있는 작업본에서 `poses.json`의 3번 시간만 130ms로 바꾸고 `rigbuild`를 실행하면, 3번과 6번 모두 리그에서 다시 그린 PNG로 교체됩니다. **그림과 시간을 모두 그대로 둘 6번도 손수정을 잃습니다.** 전체 빌드에 있는 손수정 검사에서 부분 요청을 제외하고, 선택된 모든 컷의 그림과 시간을 교체하기 때문입니다. 기존 회귀 시험도 같은 시간 변경을 실행하지만 3·6번의 픽셀은 비교하지 않습니다. [rig_ops.py:160](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/rig_ops.py:160) · [rig_ops.py:215](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/rig_ops.py:215) · [test_clip.py:691](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/test_clip.py:691)

시간만 달라진 컷은 기존 셀을 유지하고 시간만 적용해 주세요. 리그 그림까지 바뀐 컷에 손수정이 있으면 교체 전에 멈춰야 합니다.

## P2. P2a에서 저장한 부분 요청은 시작에 실패하고 전체 재요청으로도 복구되지 않습니다

P2a에서 저장한 실제 3·6번 요청에는 `previous.json`과 이전 작업본이 있고 SHA도 일치했지만, `.baseline/draft.aseprite`가 없어 `start`의 첫 검사에서 실패했습니다. 실패 상태에서 고칠 점을 적어 전체 동작으로 다시 요청해도, `retryAnimation`은 이전 요청이 부분 요청이었다는 이유로 같은 `.baseline`을 열다가 실패합니다. [request.py:262](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/request.py:262) · [animation.ts:734](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/assets/animation.ts:734)

옛 요청은 `previous.json`이 가리키는 이전 작업본의 SHA를 검증해 기준 사본을 복원해 주세요. 일치하는 사본이 없을 때는 실패 화면에서 전체 요청을 새로 시작할 수 있어야 합니다.

## P2. 시간 문구 뒤에 설명을 쓰면 체크를 해제한 컷의 시간도 요청에 남습니다

3·6번에 각각 150ms와 120ms를 넣고 **바꾼 시간을 고칠 점에 넣기**를 누릅니다. 문구 끝에 `팔을 천천히`를 덧붙인 뒤 6번 체크를 해제하면 `targetFrames`는 `[3]`인데 사유에는 `6번 120ms`가 남습니다. 자동 문구와 정확히 같은 줄을 찾지 못하면 줄 전체를 사용자 입력으로 전환하기 때문입니다. [AnimationPanel.tsx:322](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/AnimationPanel.tsx:322)

사용자가 쓴 설명과 자동 시간 문구를 따로 보관하고, 다시 요청하는 시점에 최종 선택 컷으로 시간 문구를 만들어 주세요.

## P2. `body`가 그룹 안에 있으면 `anim_*`가 장비 레이어를 고를 수 있습니다

그룹 안에 `body`가 있고 최상위에 `장비` 이미지 레이어가 있는 초안에서 `anim_shift`의 `layer`를 생략하면 장비가 이동합니다. `layer: "body"`를 명시해도 이름 검색이 최상위에서 끝나므로 몸을 찾지 못합니다. 같은 작업본에서 `patch-frames`는 그룹 안까지 찾아 `body`를 교체합니다. [anim_ops.lua:28](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/partrig/lua/anim_ops.lua:28) · [lib.lua:64](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/partrig/lua/lib.lua:64) · [patch_frames.lua:11](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/make/patch_frames.lua:11)

`anim_*`도 그룹을 재귀적으로 탐색하고, 수정할 레이어를 하나로 정할 수 없으면 저장 전에 명시를 요구해 주세요.

## 확인한 동작

직접 검사 **통과 9건, 실패 5건**입니다. 파일 교체·재요청·리그 적용 검사는 디스크 쓰기를 메모리로 대체했습니다.

- **통과 9건** — 메인·렌더러 타입 검사 2건, 프레임을 생략한 부분 `anim_timing` 거절, 미지정 컷의 RGBA 변경과 시간 변경 감지 각 1건, 지정 컷의 픽셀 변경 허용, 미지정 리그 컷의 변형 배정 유지, 정상 기준 사본에서 `[2, 3, 6]`으로 범위를 넓혀 재시도, 설명을 편집하지 않았을 때 체크 해제한 컷의 시간 문구 제거.
- **실패 5건** — `anim_undo`의 미지정 컷 손수정 보존, 부분 `rigbuild`의 손수정 보존, P2a 요청 시작, 해당 요청 실패 후 전체 재요청, 설명을 덧붙인 뒤 시간 문구와 수정 범위 일치.
- **실물 검증을 완료하지 못한 시험 2묶음** — Aseprite 배치 실행이 종료 코드 134로 끝나 그룹 레이어 선택은 코드로 확인했습니다. Electron E2E는 읽기 전용 조건에서 재실행하지 않았습니다. 16컷 넘침과 배치 이동은 원인에 해당하는 CSS 수정 및 1100·1440px 문서 폭, 16번 선택 후 가로 위치, 재생·체크·시간 변경 전후 배치를 비교하는 시험을 확인했습니다. [animation.css:9](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/animation.css:9) · [animation.spec.ts:348](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/animation.spec.ts:348)