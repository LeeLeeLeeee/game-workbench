P1 2건, P2 1건, P3 0건

### P1 · B2 — 요청에서 첨부 항목을 지우면 세 검사 모두 고정 자세 변경을 놓칩니다

골렘 공격의 2·3번 컷을 고정하고, 계획에서 3번 컷의 몸통 각도를 8도에서 9도로 바꿨습니다. `user-poses.json`을 그대로 둔 채 `request.json`에서 `attachments.userPoses` 항목만 지우자 `rigplan`이 통과했습니다. `rigbuild`가 만든 3번 컷은 변경 전보다 157픽셀이 달랐고, `review`는 고정 자세 확인 기록(`fixedPoses`) 없이 결과를 검토 상태로 넘겼습니다.

세 명령 모두 작업용 `request.json`으로 첨부 여부를 판단합니다. 앱이 요청을 만들 때 확정한 첨부 목록과 해시를 작업용 사본 밖에 보관하고, 세 명령이 그 기록을 기준으로 누락을 검사해야 합니다. [user_poses.py:11](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/animate/clip_pkg/user_poses.py:11) · [review.py:309](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/animate/clip_pkg/review.py:309)

### P1 · B2 — 부위의 앞뒤 순서가 바뀐 그림에도 `review`가 고정 자세 확인 기록을 남깁니다

고정 자세 첨부와 계획을 유지한 채 `rigbuild`를 마친 뒤, 작업용 `parts/parts.json`에서 부위의 기본 레이어 순서를 뒤집고 같은 자세로 초안을 다시 그렸습니다. 순서를 바꾸기 전과 비교해 고정 컷 2번은 178픽셀, 3번은 206픽셀이 달라졌습니다. 그런데도 `review`는 검토 상태로 넘기고 `fixedPoses`에 원래 첨부의 해시를 기록했습니다.

검사는 컷별 순서 보정값 `z`만 대조하지만, 실제로 그리는 순서는 기본 레이어와 `z`를 더해 정합니다. 등록 리그와 고정 자세에서 기대하는 부위 순서를 계산해 작업 리그의 실제 그리기 순서와 비교해야 합니다. [user_poses.py:173](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/animate/clip_pkg/user_poses.py:173) · [outline_rules.py:128](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/animate/outline_rules.py:128)

### P2 · B2 — 계획의 `ground` 값 하나로 발 미끄러짐 충돌을 해제할 수 있습니다

골렘 공격의 고정 컷 2번에서 3번으로 넘어갈 때 디딘 발이 6픽셀 밀리도록 했습니다. `rigplan`은 두 컷 번호와 미끄러진 거리를 `poseConflict`에 남기고 상태를 `failed`로 바꿨습니다. 자세와 첨부를 그대로 두고 계획 최상위에 `"ground": "none"`만 추가해 다시 실행하자, 같은 전환이 통과했고 상태도 `working`으로 돌아갔습니다.

지상 동작의 접지 검사 여부를 작업 계획만으로 바꿀 수 있습니다. 이미 기록한 고정 컷 충돌은 같은 접지 조건으로 재검사하고, 이동 방식을 바꾸려면 앱에서 변경을 확정하도록 해야 합니다. [motion_check.py:245](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/animate/motion_check.py:245) · [rig_ops.py:139](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/animate/clip_pkg/rig_ops.py:139)

### 확인한 동작

재현 시나리오 기준 **통과 8건, 실패 3건, 건너뜀 2건**입니다. 실패는 위 B2 결함 세 건입니다.

| 범위 | 직접 확인한 결과 |
|---|---|
| A2 · 04 손질 보존 | Aseprite 저장 내용을 반영하자 기존 패치와 손으로 고친 픽셀이 함께 남았습니다. 표시를 붙여 다시 요청할 때 `base.aseprite`, `patches.json`, `touch.json`이 이전 시도와 바이트 단위로 같았고, 새 패치를 적용한 그림에도 세 수정이 모두 남았습니다. |
| A2 · 표시와 파일 감시 | 표시 안팎을 한 칸씩 바꾸자 바깥 한 칸만 집계해 강조했습니다. 파일 감시 필터는 `.markup` 폴더와 그 안의 저장을 제외하고 `status.json` 변경은 통과시켰습니다. |
| B2 · 정상 차단 | 8프레임 요청은 고정 컷 8개를 허용하고 9개를 거부했습니다. 첨부 항목을 유지하면 몸통 각도 1도 변경과 `user-poses.json` 파일 누락을 각각 세 명령 모두 거부했습니다. 고정 컷 비교 함수는 마스크 안의 픽셀 수정을 허용하고 바깥 한 칸의 수정은 거부했습니다. |
| 건너뜀 | Electron 화면 조작과 Aseprite 실행 파일 연동. 파일 입출력과 Aseprite 내보내기는 메모리에서 대체했습니다. |