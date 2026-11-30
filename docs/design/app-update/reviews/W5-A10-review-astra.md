P1 2건, P2 5건, P3 0건

### P1-1. 다시 넣기가 중단되면 새 바닥과 예전 배치를 한 방으로 등록할 수 있습니다

**재현 순서**　① 이미 넣은 방에서 통행 속성이 같은 두 지형을 골라 바닥 일부를 다시 칠합니다. ② ‘게임에 다시 넣기’를 누르고, 제작 폴더의 `map-ground.png`가 교체된 뒤 `map-preview.png`를 저장하는 동안 앱을 종료합니다. ③ 재시작해 **할 일 → 게임에 다시 넣기**를 누릅니다. 이전 작업의 완료 상태와 출력 목록이 남아 있습니다. PNG 크기와 통행표도 여전히 일치해서, 등록기는 새 바닥과 예전 `map.json`·미리보기를 함께 설치할 수 있습니다. [roomEditor.ts:731](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:731) · [staticRegistration.ts:152](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/staticRegistration.ts:152) · [staticRegistration.ts:437](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/staticRegistration.ts:437)

**고칠 방향**　세 파일을 별도 위치에 모두 생성하고 해시를 기록한 뒤, 등록할 수 있는 출력 묶음을 한 번에 전환합니다. 각 파일 저장 중에 중단한 뒤 할 일에서 재개하는 시험이 필요합니다.

### P1-2. 방 편집과 할 일에서 확정 전 재료를 쓴 방을 등록할 수 있습니다

**재현 순서**　두 경로가 있습니다.

1. 이미 등록한 벽 세트 A를 다시 제작해 마무리 확인 대기로 둡니다. 최초 요청에서 A를 고르지 않은 쿼터뷰 방을 열어 벽 도구에서 A를 칠하고 다시 넣습니다. 벽 도구는 등록된 A를 제공하지만, 확정 검사는 최초 요청의 재료 목록만 읽어 A를 놓칩니다. [roomResources.ts:143](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts:143) · [roomEditor.ts:193](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:193)
2. 05단계를 마치고 게임 반영을 기다리는 방을 둡니다. 다른 창에서 그 방이 쓰는 재료를 다시 확인 대기로 돌린 뒤, 첫 창에서 **할 일 → 게임에 다시 넣기**를 누릅니다. 이 버튼은 공용 등록 함수를 직접 호출합니다. 이 경로는 방의 제작 완료와 통행표를 검사하지만 재료의 현재 확정 상태는 검사하지 않습니다. [ipc.ts:98](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/ipc.ts:98) · [staticRegistration.ts:424](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/staticRegistration.ts:424)

**고칠 방향**　요청에서 선택한 재료와 현재 배치에 추가한 재료를 함께 검사하고, 실제 게임 파일을 쓰는 공용 등록 경로에서도 확정 상태를 다시 확인합니다. 두 화면 모두 막힌 재료의 이름과 확정 화면으로 가는 버튼을 보여줘야 합니다.

### P2-1. 방 그림에 쓰지 않은 재료 버전을 반영했다고 기록합니다

**재현 순서**　① 제작이 끝난 타일셋과 그 타일을 쓰는 등록 방을 준비합니다. ② 게임 폴더의 `tiles.png` 색만 외부에서 바꿉니다. ③ ‘재료가 바뀜’이 뜬 방을 다시 넣습니다. 바닥은 제작 폴더의 예전 PNG로 그리지만 등록 기록에는 게임 폴더의 새 PNG 해시를 저장합니다. 색은 예전 그대로인데 알림이 사라집니다. 방 출력을 만든 뒤 파일 인수·교체 승인을 기다리는 동안 다른 창에서 재료를 다시 등록해도, 승인 시점의 해시가 이미 그린 방에 붙습니다. [roomResources.ts:55](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts:55) · [roomEditor.ts:693](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:693) · [staticRegistration.ts:443](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/staticRegistration.ts:443)

**고칠 방향**　실제로 그리기에 사용한 파일에서 해시를 구해 방 출력과 함께 보관합니다. 승인 시 그 재료가 달라졌으면 방을 다시 그린 뒤 새 미리보기를 보여줍니다.

### P2-2. 벽 세트를 10조각에서 6조각으로 바꾸면 보이지 않는 벽이 남습니다

**재현 순서**　① 10조각 벽 세트로 교차점을 만든 방을 등록합니다. ② 같은 이름의 벽 세트를 6조각으로 다시 넣습니다. ③ 벽을 다시 칠하지 않고 방만 다시 넣습니다. 방은 예전 조각 번호를 유지하고, 그 번호의 그림이 없으면 그 칸을 건너뜁니다. 통행표에는 계속 막힘이 남습니다. 대상 커밋의 함수로 벽 다섯 칸을 확인했을 때 네 칸만 그려졌고, 가운데 칸의 통행값은 `#`였습니다. [roomEditor.ts:724](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:724) · [room.ts:142](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/room.ts:142)

**고칠 방향**　벽 세트가 바뀌면 그 세트를 쓰는 모든 칸의 조각 번호와 벽 높이를 현재 세트 기준으로 다시 계산한 뒤 미리보기와 `map.json`을 만듭니다.

### P2-3. 예전에 등록한 방은 수동으로 다시 넣어도 재료 변경을 추적하지 못합니다

**재현 순서**　① `roomMaterials` 필드가 생기기 전에 v2로 등록한 방에서, 사용 중인 재료를 다시 등록합니다. ② 배치를 수정하지 않고 방 편집에서 ‘게임에 다시 넣기’를 누릅니다. 비교할 과거 해시가 없어 변경 목록은 비고, 배치가 같다는 이유로 즉시 성공을 반환합니다. 방을 새로 그리지 않고 비교 기준도 저장하지 않아 다음 재료 변경 역시 표시되지 않습니다. [roomMaterialRevisions.ts:68](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomMaterialRevisions.ts:68) · [roomEditor.ts:709](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:709)

**고칠 방향**　비교 기준이 없는 방은 사용자가 명시적으로 다시 넣을 때 한 번 새로 그려 기준을 저장합니다. 이후 같은 방을 반복해서 넣었을 때는 기존 성공 처리를 유지할 수 있습니다.

### P2-4. 할 일의 ‘재료가 바뀜’ 항목에서 기본 버튼이 방을 열지 않습니다

**재현 순서**　① 벽 세트를 바꿔 할 일에 ‘재료가 바뀜’이 뜨게 합니다. ② 해당 방을 선택해 **게임에 넣은 에셋 보기**를 누릅니다. 할 일 화면이 이 버튼에 빈 함수를 전달해 방 편집이 열리지 않습니다. 사용자는 ‘이 에셋 전체 보기’를 따로 누르거나 에셋 목록으로 돌아가야 합니다. 기존 화면 시험도 할 일에서 문구만 확인하고 목록으로 돌아가 다시 넣습니다. [TodoTab.tsx:263](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/todo/TodoTab.tsx:263) · [Progress.tsx:544](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/Progress.tsx:544) · [room-editor.spec.ts:226](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/tests/e2e/room-editor.spec.ts:226)

**고칠 방향**　이 항목의 기본 동작을 ‘방 편집 열기’에 연결합니다. 할 일에서 출발해 해당 방을 다시 넣고 그 방의 알림만 사라지는 데까지 화면 시험을 이어갑니다.

### P2-5. 다른 창이 방을 저장하면 다시 읽으라는 안내만 뜨고 버튼은 나오지 않습니다

**재현 순서**　① 두 창에서 같은 방을 엽니다. ② 둘째 창에서 배치를 바꾸고 저장합니다. ③ 첫 창에서 ‘게임에 다시 넣기’를 누릅니다. 오래된 배치의 등록은 차단되지만 충돌 메시지는 등록 미리보기에만 들어갑니다. ‘최신 방 다시 읽기’ 버튼은 별도의 저장 실패나 알림이 있을 때만 나타나므로, 같은 화면에서 다시 넣기를 반복해도 같은 충돌이 납니다. [RoomEditor.tsx:646](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:646) · [RoomEditor.tsx:1087](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:1087)

**고칠 방향**　방 버전 충돌을 등록 결과에서 구분하고, 그 메시지 옆에 ‘최신 방 다시 읽기’를 연결합니다.

### 확인한 것

- **쓰기 범위와 통행** — 두 diff에서 다른 방, 사용자 파일, `.import`, `generated/rooms`를 교체하거나 삭제하는 새 경로는 발견하지 못했습니다. 맵 출력은 `map.json`, `map-ground.png`, `map-preview.png` 세 파일이며, 소유권 설계가 허용한 등록 표식·기록과 `asset.json`의 자동 프레임 필드는 별도로 갱신됩니다. `passCheck`가 남은 방은 편집 화면과 공용 등록 양쪽에서 차단하며, 공용 등록은 확인한 통행표와 출력의 통행표도 대조합니다. [staticRegistration.ts:402](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/staticRegistration.ts:402) · [staticRegistration.ts:432](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/staticRegistration.ts:432)
- **새 방 상속** — 타일셋·벽 세트·프롭 선택을 물려받고, 기본 생성에서는 벽 칸을 비웁니다. 둘레 복사는 사용자가 선택했을 때만 적용됩니다. [roomEditor.ts:243](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:243)
- **수정 전 실패 여부** — `2e9156f`와 `fb24a89`의 실제 재료 검사 함수에 같은 입력을 넣었습니다. 제작 폴더 없이 정상 등록본만 남은 타일셋은 수정 전에는 거절되고 수정 후에는 통과했습니다. PNG 누락·손상은 두 버전 모두 거절하므로 이 두 음성 사례만으로는 수정을 검증할 수 없습니다. 첫 diff의 v1 방 다시 넣기 시험은 `80fb6a8`에서 첫 승인 기대값에 도달하기 전에 기존 등록 방 가드가 거절하는 것을 코드로 확인했습니다. [map-registration-notice.test.ts:71](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/tests/unit/map-registration-notice.test.ts:71) · [map-registration.test.ts:118](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/tests/unit/map-registration.test.ts:118)
- **검증 범위** — `npm run typecheck`는 통과했습니다. 추가된 TypeScript `any` 타입은 없었고 `expect.any(String)`은 테스트 매처입니다. 읽기 전용으로 검토해 파일은 수정하지 않았으며, 게임 복사본을 쓰는 전체 단위·Electron·Godot 시험은 재실행하지 않았습니다.