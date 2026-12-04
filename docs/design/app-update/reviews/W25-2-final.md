# Wave 25-2 최종 리뷰

합치기 전 꼭 고칠 것 3건, 넘길 것 1건입니다. `git diff main...app/w25-2`로 「고칠 곳 표시」 자리 수정이 들어간 `48a38b7c`까지 검토했습니다. 앱과 시험은 직접 실행하지 않았습니다.

## 합치기 전 꼭 고칠 것

1. **C1·C2. 두 번째 컷의 검사가 실패하면 첫 번째 되돌리기도 취소할 수 없게 됩니다.** 첫 컷을 되돌린 뒤 다른 컷을 되돌리면 `_snapshot`이 기존 `.restore-cut`을 먼저 지웁니다. 두 번째 검사가 실패하면 작업본과 손 정보는 두 번째 시도 직전으로 돌아가고 새 스냅샷은 삭제됩니다. 첫 번째 되돌리기의 `restoredCut`은 결과에 남지만, 그때의 스냅샷이 사라져 취소할 수 없습니다. 새 스냅샷은 따로 만들고 검사에 성공한 뒤 기존 스냅샷과 바꿔 주세요. 첫 컷 성공 → 두 번째 컷 검사 실패 → 첫 컷 취소 순서로 다섯 파일이 처음과 바이트까지 같은지 시험해 주세요. (`tools/animate/clip_pkg/restore.py:33–45,87–104`, `tools/animate/test_clip.py:473–479,495–512`)

   파일을 쓰다가 실패할 때도 다섯 파일을 작업 직전 상태로 돌려놔야 합니다. 지금은 작업본을 바꾼 뒤 `hand.json` 쓰기가 실패하면 지난 시트·결과와 다른 작업본이 남습니다. 취소에서도 두 번째 이후 파일을 쓰다 실패하면 일부 파일만 돌아갑니다. 두 경로에 쓰기 실패를 넣어 확인해 주세요. (`tools/animate/clip_pkg/restore.py:48–51,91–104,128–132`)

2. **C3. 「고치기 전으로」를 쓴 뒤 컷을 되돌리면 새 완료 글이 가려집니다.** 같은 요청에서 작업본 전체를 「고치기 전으로」 돌린 뒤 비교 화면의 「3번 수정 전으로」를 누를 수 있습니다. 기존 완료 글을 고르는 `revertedKey`는 같은 요청에서 유지되고 새 컷 작업의 `checkedNote`보다 먼저 읽힙니다. 진행 글은 보이지만, 끝나면 「3번을 수정 전 그림으로 되돌렸습니다」나 「3번 되돌리기를 취소했습니다」 자리에 이전 완료 글이 남을 수 있습니다. 마지막으로 마친 작업의 글을 쓰고, 두 기능을 이어서 써도 컷 번호가 담긴 새 완료 글이 나오는지 확인해 주세요. (`app/src/renderer/assets/AnimationPanel.tsx:449–456,527–531,552–572,776–784`)

3. **C4. 손수정 뒤 다시 검사한 요청에서는 재생 확인 안내가 두 줄 나옵니다.** 「고친 그림 다시 검사」가 남은 문제에 「손으로 고친 그림을 재생해서 확인하세요.」를 씁니다. 이어서 컷을 되돌리면 그 글도 복사하고 「n번을 수정 전 그림으로 되돌렸습니다. 재생해서 확인하세요.」를 덧붙입니다. 계획대로 일반 재생 확인 안내만 컷 안내로 바꾸고, 사람이 적은 남은 문제는 살려 주세요. 취소하면 되돌리기 직전의 글이 돌아와야 합니다. (`docs/design/app-update/plan-wave25.md:71–72`, `tools/animate/clip_pkg/review.py:404–413`, `tools/animate/clip_pkg/restore.py:82–97`, `tools/animate/test_clip.py:502–505`)

## 넘길 것

1. `.restore-cut`이 일반 파일로 바뀌면 화면은 「되돌리기 취소」를 보여 주고 CLI는 거절합니다. CLI는 디렉터리인지도 확인합니다. 앱에서 폴더가 손상된 경우까지 숨길 때 두 판정을 맞추면 됩니다. (`app/src/main/assets/animation.ts:631–640`, `app/src/main/infra/pathGuard.ts:41–48`, `tools/animate/clip_pkg/restore.py:108–114`)

## 확인한 범위

- Lua는 두 원본의 최상위 레이어 목록을 대조하고 그룹과 타일맵을 거절합니다. 대상 컷의 셀만 복사합니다. Python에서 그 컷은 보존 사본과, 나머지 컷과 시간은 직전 결과와 대조합니다. 계획 밖 브리지 변경은 앱에서 같은 Lua를 실행하는 데 필요합니다. 브리지는 고정 스크립트와 파일명을 쓰고 컷 번호를 프레임 수 안으로 제한합니다. (`tools/make/restore_frames.lua:9–38`, `tools/animate/clip_pkg/restore.py:54–81`, `tools/make/aseprite_io.py:220–247`, `app/src/main/maker/asepriteBridge.ts:48–57,224–232`, `app/tests/unit/maker-aseprite-bridge.test.ts:90–106`)
- `restore-cut`과 `--undo`의 거절·검사 예외에서 `cli.py`는 실패 상태를 새로 기록하지 않습니다. 기존 `recheck`의 범위 충돌 글과 기록은 유지됩니다. `checkJob`에도 기존 다시 검사의 문구와 중복 검사, 실행·대기, 요청 상태, 오래된 요청에 대한 거절이 남아 있습니다. 작성자 Python 시험은 첫 되돌리기의 검사 실패와 정상 취소에서 다섯 파일의 바이트를 비교합니다. (`tools/animate/clip_pkg/cli.py:25,133–164`, `app/src/main/assets/ipc.ts:108–152`, `tools/animate/test_clip.py:473–479,495–512`)
- 부분 수정에서만 되돌리기 자리를 그리고, 숨겨 둔 두 문구로 폭을 잡습니다. `48a38b7c`는 처리 중에도 「고칠 곳 표시」를 꺼진 채 두어 뒤 항목의 위치를 유지합니다. E2E는 IPC 응답을 보류한 채 두 단추의 위치와 진행 글을 확인하고, 완료·취소 전후 무대와 프레임 줄의 위치도 잽니다. 작성자 노트에는 Python 39건, `animation.spec.ts` 13건, `animation-stage-scale`, `architecture-cycles`, 타입 검사 통과가 기록돼 있습니다. (`app/src/renderer/assets/AnimationPanel.tsx:745–750,1052–1083`, `app/src/renderer/assets/animation.css:27,92–94`, `app/tests/e2e/animation.spec.ts:1007–1084`, `docs/design/app-update/notes/W25-2.md:37–47`)

## 재리뷰

`d1fa551e`까지 합치기 전 꼭 고칠 것 1건입니다. 임시 사본에서 관련 Python 시험 2건과 다시 검사 작업 기록 보존을 확인했습니다. 앱과 E2E는 직접 실행하지 않았습니다.

### 합치기 전 꼭 고칠 것

1. **스냅샷을 마지막에 옮기다 실패하면 새 결과가 저장되고 기존 취소도 사라집니다.** `_review_export`가 작업본·손 정보·시트·결과·상태를 바꾼 뒤, `restore_cut`이 기존 `.restore-cut`을 임시 폴더로 옮기고 새 스냅샷을 제자리에 둡니다. 새 스냅샷을 옮기다 실패하면 CLI는 실패를 알리고 임시 폴더를 지웁니다. 첫 컷을 되돌린 뒤 두 번째 컷에서 마지막 이동에만 오류를 넣어 재현했습니다. 디스크에는 두 번째 컷을 되돌린 결과가 남았고 `.restore-cut`은 사라져 취소할 수 없었습니다. 스냅샷 교체까지 복원 범위에 넣고, 실패하면 다섯 파일과 직전 스냅샷이 함께 돌아오는지 확인해 주세요. `.restore-cut` 자리에 일반 파일이 있으면 다섯 파일을 쓰기 전에 거절해 주세요. (`tools/animate/clip_pkg/restore.py:82–86,113–136`, `tools/animate/clip_pkg/review.py:533–557`, `tools/animate/clip_pkg/cli.py:152–164`)

### 확인한 범위

- `_replace_all`은 새 파일을 먼저 준비하고, 중간 이동이 실패하면 이미 옮긴 파일을 역순으로 복원합니다. 기존 Python 시험은 작업본·손 정보 설치와 취소 중 이동 실패, 두 번째 컷 검사 실패에서 다섯 파일의 바이트를 모두 대조합니다. 일반 재생 안내만 컷 안내로 바뀌며, 사람이 적은 문제는 남고 취소하면 직전 글이 돌아옵니다. 전체 되돌리기와 컷 작업은 같은 완료 줄을 쓰며, E2E에 두 작업을 잇는 확인이 들어갔습니다. (`tools/animate/clip_pkg/restore.py:40–62,106–115`, `tools/animate/test_clip.py:508–546`, `app/src/renderer/assets/AnimationPanel.tsx:550–572`, `app/tests/e2e/animation.spec.ts:1025–1030,1073–1080`)
- 컷 되돌리기는 임시 작업본과 손 정보를 검사한 뒤 시트·결과 교체 직전에 실제 작업본을 놓습니다. 검사 도중에는 기존 작업본을 유지하고, 파일을 차례로 옮기는 짧은 구간만 남습니다. E2E는 되돌리기와 취소 중 「고칠 곳 표시」와 고정 자리의 가로 위치를 화면 프레임마다 확인합니다. (`tools/animate/clip_pkg/restore.py:86–105,118–126`, `tools/animate/clip_pkg/review.py:539–552`, `app/tests/e2e/animation.spec.ts:1031–1050,1073–1076,1095–1098`)
- 일반 다시 검사는 기존 작업본을 읽고 컷 시간, 검사 중 저장, 결과 쓰기 실패를 기존과 같이 처리합니다. 작업 기록이 있으면 지난 값을 쓰고, 최초 에이전트 검토에서는 기록을 새로 계산합니다. 기존 다시 검사 시험의 성공 경로에서 `metrics()`가 호출되면 실패하도록 하고, 기록이 지난 결과와 같은지도 임시 사본에서 확인했습니다. (`tools/animate/clip_pkg/review.py:373–381,404–413,516–521,533–560`, `tools/animate/test_clip.py:346–422`)
