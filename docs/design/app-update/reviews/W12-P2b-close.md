닫는 확인 · 안 고쳐짐 0건, 새 P1 1건, 새 P2 2건

## 기존 지적 5건

| 기존 지적 | 판정 | 근거 |
|---|---|---|
| P1. `anim_undo`가 범위 밖 손수정까지 되돌림 | **고쳐짐** | 마지막 도구 편집 직후의 SHA와 현재 작업본의 SHA를 비교합니다. 사용자가 다른 컷을 저장한 뒤 최신 SHA로 `undo`를 호출해도 파일을 교체하기 전에 `E_STALE`로 멈췄습니다. [anim.py:342](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/partrig/partrig/anim.py:342) |
| P1. 부분 `rigbuild`가 시간만 바꿀 때도 손으로 칠한 셀을 덮음 | **고쳐짐** | 3·6번 중 3번 시간만 130ms로 바꾸자 교체 목록에는 3번 시간만 들어갔습니다. 그림을 바꿀 때는 현재 `body`를 마지막 리그 그림과 대조한 뒤 교체합니다. 회귀 시험도 8컷 전체의 픽셀과 시간을 비교합니다. [rig_ops.py:222](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/rig_ops.py:222) · [test_clip.py:737](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/test_clip.py:737) |
| P2. P2a에서 저장한 부분 요청을 시작하거나 전체로 다시 요청할 수 없음 | **고쳐짐** | `start`는 이전 요청의 작업본 SHA가 `previous.json`의 기록과 일치하면 기준 사본을 복원하고 현재 손수정본을 보존했습니다. SHA가 달라지자 부분 재요청은 거절했고, 전체 재요청은 새로 시작했습니다. [scope.py:34](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/scope.py:34) · [animation.ts:751](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/assets/animation.ts:751) |
| P2. 설명을 덧붙이면 선택을 해제한 컷의 시간도 요청에 남음 | **고쳐짐** | 앱은 사용자가 쓴 설명을 따로 보관하고 최종 선택에서 시간 문구를 만듭니다. 6번 선택을 풀자 `팔을 천천히`와 `3번 150ms`만 남았습니다. [AnimationPanel.tsx:318](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/AnimationPanel.tsx:318) |
| P2. `body`가 그룹 안에 있으면 `anim_*`가 장비를 고름 | **고쳐짐** | 레이어 선택 코드가 중첩 그룹까지 탐색해 이름이 `body`인 이미지 레이어를 우선합니다. 대상을 하나로 정할 수 없으면 편집 전에 멈춥니다. 회귀 시험은 몸을 옮긴 뒤 장비 픽셀의 위치도 확인합니다. [anim_ops.lua:27](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/partrig/lua/anim_ops.lua:27) · [test_core_anim.py:107](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/partrig/tests/test_core_anim.py:107) |

## 새 P1. ‘현재 작업으로 재시도’가 손수정 전 그림과 시간을 가져옵니다

P2a에서 저장한 3·6번 부분 요청에서 3번을 빨강·100ms에서 파랑·150ms로 손질한 뒤 Aseprite 도구 오류가 난 경우를 재현했습니다. **‘현재 작업으로 재시도’를 누른 새 요청의 3번은 빨강·100ms였습니다.** 파랑·150ms 작업본은 실패한 요청 폴더에만 남았습니다. 재시도 코드는 부분 요청의 상태가 `failed`이면 원인을 가리지 않고 수정 전 사본을 복사합니다. 이번 수정으로 이전 요청 폴더에서 사본을 찾아 복구할 때도 이 경로를 탑니다. [animation.ts:733](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/assets/animation.ts:733) · [animation.ts:767](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/assets/animation.ts:767)

도구 오류 뒤에는 현재 작업본을 이어받고, 비대상 컷의 픽셀과 시간을 검사할 기준 사본은 별도로 유지해 주세요. 범위 충돌 뒤 범위를 넓힐 때만 수정 전 사본에서 다시 시작하면 됩니다.

## 새 P2. 별도 장비 레이어가 보이면 `rigbuild`가 몸의 자세 변경을 거절합니다

3번의 `body`를 그대로 두고 별도 장비 레이어에 보이는 픽셀을 하나 추가한 뒤 3번 자세를 바꾸면, 손수정 검사에서 멈춥니다. 교체 대상은 `body`인데 검사 코드는 먼저 **장비까지 합성한 그림**을 이전 리그의 몸 그림과 비교합니다. 장비 픽셀 하나만 달라도 실제 `body` 셀을 비교하기 전에 충돌로 판정합니다. [patch_frames.lua:32](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/make/patch_frames.lua:32) · [RUNBOOK.md:87](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/RUNBOOK.md:87)

손수정 검사는 교체할 `body` 셀의 픽셀과 위치를 기준으로 해 주세요. 장비를 표시한 채 몸을 다시 그린 뒤, 장비 픽셀이 그대로인지 확인하는 시험이 필요합니다.

## 새 P2. 복구한 P2a 리그 요청은 범위를 넓힌 뒤 `rigbuild`를 이어갈 수 없습니다

P2a 리그 요청을 `start`하면 기준 폴더에 작업본, 부위 모양, 자세 계획이 복원되지만 `import.json`은 빠집니다. 이후 3·6번 요청에서 2번에도 영향을 주는 수정을 시도해 충돌이 나고, 앱에서 2·3·6번으로 범위를 넓히면 문제가 드러납니다. 앱은 `import.json`이 없어 부위 모양과 자세 계획의 복사를 건너뜁니다. 새 요청에는 작업본만 넘어가고, 다음 `rigbuild`는 기준 자세 계획과 부위 리그가 없어 멈춥니다. [scope.py:77](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/scope.py:77) · [animation.ts:642](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/assets/animation.ts:642) · [rig_ops.py:70](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/rig_ops.py:70)

기준 사본을 복원할 때 해당 리그의 `import.json`도 함께 보존하고, 범위를 넓힌 새 요청에서 부분 `rigbuild`까지 이어지는지 확인해 주세요.

## 이번 변경 전부터 남은 손수정 손실

부분 `hold`에도 손수정 손실 경로가 있습니다. 3·6번을 선택하고 기존 `hold.json`에서 3번 시간만 130ms로 바꿨는데도 두 컷 모두 등록 원본에서 다시 그린 PNG가 교체 목록에 들어갔습니다. 6번에는 요청 기본값 100ms도 들어가므로, 손으로 칠한 픽셀과 따로 맞춘 140ms가 함께 덮입니다. 이전 `hold` 계획과 비교해 달라진 그림과 시간만 적용해야 합니다. 이 동작은 비교 기준 `4311d6ee`에도 있어 새 P1 건수에서는 제외했습니다. [hold.py:109](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/animate/clip_pkg/hold.py:109) · [patch_frames.lua:63](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/make/patch_frames.lua:63)

## 확인한 동작

- **통과 13건** — 메인·렌더러 타입 검사 2건, 비대상 2번의 픽셀 변경과 시간 변경 거절 및 대상 3번의 픽셀 변경 허용 3건, 손수정 뒤 `undo` 거절 1건, 부분 `rigbuild`의 그림만·시간만 교체 2건, P2a 기준 사본 복원 1건, 이전 작업본의 SHA 일치·불일치에 따른 부분 재요청과 전체 재요청 3건, 선택 해제 뒤 시간 문구와 사용자 설명 보존 1건.
- **실패 3건** — 도구 오류 재시도에서 현재 손수정본 보존, P2a 복원 후 범위 확대에서 리그 자료 보존, 부분 `hold`에서 그대로 둘 그림과 시간 보존.
- **건너뜀 2묶음** — 읽기 전용 조건으로 Aseprite 실물 배치 시험과 Electron E2E는 실행하지 않았습니다. 파일 교체와 재요청은 메모리에서 검사했습니다. 장비 합성으로 인한 충돌과 그룹 안 `body` 선택은 Lua 코드로 확인했습니다.