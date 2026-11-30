P1 0건, P2 3건, P3 1건

지난 리뷰 7건 중 **1번과 3~7번은 원래 재현 순서에서 해결됐다.** 2번은 새로 등록한 방에서는 해결됐지만, 비교 기록이 없는 기존 방에서는 여전히 알림 없이 지나간다.

### [P2 · 지난 리뷰 2번] 비교 기록이 없는 방은 벽이 바뀌어도 할 일이 생기지 않는다

**파일** [roomMaterialRevisions.ts:91](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomMaterialRevisions.ts:91), [agentTarget.ts:79](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/agentTarget.ts:79)

**재현 순서** ① 비교 기록이 없는 기존 방 세 개를 준비한다. 하나는 높은 벽, 하나는 같은 세트의 낮은 벽을 쓰고, 나머지는 벽을 쓰지 않는다. ② 방을 다시 넣기 전에 `walls-low.png`를 바꿔 벽 세트를 다시 넣는다. ③ 세 방 모두 할 일 없이 등록 완료로 남는다. 높은 벽과 낮은 벽을 쓴 방을 각각 열어도 재료 안내가 없다. 사용자가 스스로 `게임에 다시 넣기`를 누르면 그때부터 비교가 가능하지만, 어느 방에서 눌러야 하는지는 앱이 알려주지 않는다. `125def5`의 기존 방 시험은 벽을 바꾸기 **전에** 방을 다시 넣어서 이 순서를 놓친다.

**고칠 방향** 비교 기록 없이 해당 벽을 쓰는 두 방에는 `재료 확인 필요`를 표시하고 방 편집의 `게임에 다시 넣기`로 연결한다. 벽 없는 방은 제외하고, 두 방 중 하나를 다시 넣으면 그 방의 안내만 지워지는지 시험한다.

### [P2 · 신규] 한 번 유지한 게임 PNG가 다시 손상되면 정상 제작본으로 복구할 수 없다

**파일** [staticRegistration.ts:469](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:469), [maker-wall.spec.ts:212](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/e2e/maker-wall.spec.ts:212)

**재현 순서** ① 벽을 등록한 뒤 게임의 `walls-low.png` 한 픽셀만 고친다. ② `게임 파일 유지하고 다시 넣기`를 선택한다. ③ 제작본은 그대로 두고 게임 PNG만 일부 저장된 파일로 바꾼다. 미리보기는 `PNG를 읽을 수 없습니다`로 막히고 `게임 파일을 보관하고 다시 넣기` 버튼도 나오지 않는다. 이번 화면 시험은 ③에서 제작 PNG까지 바꾸므로 통과한다.

**고칠 방향** 유지 결정을 내릴 때 게임 PNG와 제작 PNG의 해시를 각각 기록한다. 이후 게임 PNG가 그때와 달라졌다면 다시 선택할 수 있게 하고, 손상된 경우에도 원본 바이트를 보관한 뒤 정상 제작본으로 교체할 수 있게 한다.

### [P2 · 신규] 벽 폴더의 추가 그림을 선택해도 Aseprite가 높은 벽을 연다

**파일** [aseprite.ts:42](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/aseprite.ts:42), [AssetsTab.tsx:494](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/AssetsTab.tsx:494)

**재현 순서** ① 등록된 벽 폴더에 `alternate.png`를 둔다. ② 에셋 화면의 `이미지 파일` 목록에서 `alternate`를 선택한다. ③ `Aseprite로 열기`를 누르면 `walls.png`가 열린다. 선택한 그림이라고 생각하고 저장하면 게임의 높은 벽을 수정하게 된다.

**고칠 방향** `walls`와 `walls-low`를 선택했을 때만 해당 등록 PNG를 우선해서 연다. 다른 그림을 선택했으면 그 이름에 맞는 파일을 연다.

### [P3 · 신규] 화면 시험이 할 일 목록을 닫은 상태에서 항목이 사라졌는지 검사한다

**파일** [map-registration-notice.spec.ts:113](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/e2e/map-registration-notice.spec.ts:113), [App.tsx:217](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/App.tsx:217)

**재현 순서** ① 맵 등록 기록을 이전한다. ② `제작 화면 열기`를 누르면 할 일 목록 전체가 화면에서 사라진다. ③ 제작 화면에서 다시 넣은 뒤 시험은 할 일 행이 0개인지 검사한다. 실제 할 일이 남아 있어도 이 검사는 통과한다.

**고칠 방향** 다시 넣은 뒤 `할 일` 탭으로 돌아가 목록이 보이는지 먼저 확인하고, 그 안에서 해당 방의 행이 사라졌는지 검사한다.

### 확인한 것

- 지난 P1의 순서대로 v1 벽을 손질하고 다시 제작한 뒤 등록 기록을 이전했다. 게임의 손질본은 보존됐고, 교체하려면 사용자가 선택해야 했다.
- 지난 3~7번에서 게임본 유지 후 할 일 해제, 손상 PNG 백업 후 교체, 지난 시도에서 누락 PNG 복구, 제작용 견본의 등록·복구 대상 제외, 이번 확정 목록에서 빠진 출력의 등록 차단을 확인했다.
- A의 `a03dd9f`와 `125def5`를 메모리에서 결합했다. 비교 기록이 있는 경우에는 낮은 벽 PNG 하나를 바꿔도 같은 세트의 높은 벽·낮은 벽을 쓴 두 방에만 알림이 생겼고, 한 방을 다시 넣으면 그 방의 알림만 사라졌다.
- 메모리 파일시스템에서 저장소 단위 시험 **16건 통과, 실패 0건, 건너뜀 0건**. 별도 재현 4건에서 위 P2 세 건의 증상과 견본 PNG의 중단·복구 동작을 확인했다. Node·렌더러 타입 검사와 `git diff --check`는 통과했다. Electron 화면 시험은 실행하지 않고 화면 전환 코드와 검증 조건을 대조했다. 파일은 수정하지 않았다.