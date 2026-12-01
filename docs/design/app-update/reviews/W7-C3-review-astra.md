P1 0건, P2 3건, P3 7건

### P2 · (9) 방을 다시 열면 사용자가 프롭에 지정한 ‘걸음’이 사라집니다

**재현**　옮긴 쿼터뷰 방에서 통행 확인을 미룬 채 프롭 속성을 ‘걸음’으로 바꾸고 저장한 뒤 다시 엽니다. 지형 이전 표식(`terrainMigratedFrom`)이 있으면 앱은 모든 프롭의 `walk`를 지우고 작업 배치에 저장합니다. 반대로 이전 앱에서 등록본만 열어 옮긴 방처럼 이 표식이 없으면 자동으로 붙었던 `walk`도 남습니다. 같은 배치로 표식만 바꾼 메모리 재현에서 각각 막힘(`#`)과 걸음(`.`)이 나왔습니다. **통행 붓으로 칸에 칠한 ‘걸음’은 보존됩니다.** [roomEditor.ts:235](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:235) · [RoomPlacementPanel.tsx:94](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomPlacementPanel.tsx:94) · [map.ts:206](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/shared/maker/map.ts:206)

**고칠 방향**　이전 원본과 대조해 자동으로 ‘걸음’이 붙었다고 확인되는 프롭만 한 번 고치세요. 기존 파일에서 수동 지정 여부를 구별할 수 없으면 통행 확인 화면에서 선택하게 하고, 이후 사용자가 저장한 값은 다시 열어도 보존해야 합니다.

### P2 · (9) 제작 도구로 1판 방을 옮기면 쿼터뷰 프롭을 여전히 통과할 수 있습니다

**재현**　프롭이 있는 1판 쿼터뷰 방을 제작 화면의 `05-map` 단계에서 다시 만듭니다. Python 제작 도구는 모든 프롭에 `pass: "walk"`를 붙이고, 그 값으로 통행 표를 계산해 `map.json`과 작업 배치에 씁니다. 같은 방을 앱의 방 편집기에서 옮기면 프롭 칸은 기본으로 막힙니다. [map.py:523](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/map.py:523) · [map.py:584](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/map.py:584)

**고칠 방향**　Python의 1판 변환에서도 프롭 통행값을 비워 두세요. 같은 1판 배치를 제작 도구와 방 편집기로 각각 옮겨 프롭 발밑의 통행 표가 일치하는지 검사하면 됩니다.

### P2 · (4) 실행 애드온을 넣은 직후에는 Godot 가져오기 안내가 없습니다

**재현**　‘실행 애드온 넣기’에 성공하면 화면은 바로 ‘공격·피격·HP 잇기’로 넘어갑니다. 가져오기 안내는 나중에 장면 검사가 실패해야 나오며, `workbench_combat_case` 함수가 빠져 재가져오기로 고칠 수 없는 경우에도 붙습니다. [PlayConnection.tsx:47](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/gym/PlayConnection.tsx:47) · [playConnection.ts:67](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/gym/playConnection.ts:67) · [check.gd:23](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/godot/addons/workbench_play/check.gd:23)

**고칠 방향**　애드온 복사에 성공한 화면에서 Godot 편집기로 게임을 열어 가져오기를 마치도록 안내하세요. 장면 검사에서는 가져오기 오류와 게임 코드 연결 오류에 각각 맞는 조치를 보여 주세요.

### P3 · (5) Windows·Linux에서 마지막 창을 닫으면 ‘계속 작업’을 눌러도 창이 돌아오지 않습니다

**재현**　에이전트가 실행 중일 때 마지막 창의 닫기 버튼을 누릅니다. 앱은 창을 먼저 닫고 `window-all-closed`에서 종료를 요청합니다. 이때 뜬 확인창에서 ‘계속 작업’을 선택하면 에이전트는 계속 돌지만 작업을 보던 창은 이미 사라졌습니다. [index.ts:60](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/index.ts:60) · [index.ts:126](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/index.ts:126)

**고칠 방향**　마지막 창을 닫으면 앱까지 종료되는 플랫폼에서는 창을 닫기 전에 확인하세요. 취소했을 때 같은 창과 작업 화면이 남아야 합니다.

### P3 · (5) 개발 모드의 코드 업데이트는 종료 확인을 기다리지 않고 앱을 다시 띄웁니다

**재현**　`npm run dev`로 앱을 띄우고 에이전트가 실행되는 동안 메인 프로세스 코드를 갱신합니다. `--watch`로 실행된 `electron-vite`는 기존 프로세스에 종료 신호를 보내고 즉시 새 프로세스를 띄웁니다. 기존 앱의 ‘계속 작업’ 선택으로 이 재시작을 취소할 수 없습니다. [package.json:8](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/package.json:8) · [electron-vite 재시작 처리:26](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/node_modules/electron-vite/dist/chunks/lib-CLhLGLN3.js:26)

**고칠 방향**　에이전트 작업에 쓰는 실행 모드에서는 메인 프로세스 자동 재시작을 끄거나, 기존 앱이 종료를 승인한 뒤 새 프로세스를 띄우세요. 이 커밋에는 별도의 배포판 자동 업데이트 경로가 없습니다.

### P3 · (8) 손상된 방을 ‘등록본 보기’로 열면 제작 복구로 갈 수 없습니다

**재현**　작업 배치가 손상된 방의 제작 화면에서 ‘게임에 들어간 같은 이름의 에셋 보기’를 누릅니다. 등록본 화면은 `placement.json`이 존재하면 방 편집기를 여는데, 읽기 오류 화면에는 ‘다시 읽기’만 있습니다. 같은 파일을 다시 읽어도 복구는 시작되지 않습니다. [AssetPage.tsx:103](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/home/AssetPage.tsx:103) · [AssetsTab.tsx:445](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/AssetsTab.tsx:445) · [RoomEditor.tsx:233](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:233)

**고칠 방향**　등록본에서 방을 열 때도 작업 배치 손상을 구별하고, 오류 화면에서 해당 방의 ‘제작 화면에서 배치 복구’로 연결하세요.

### P3 · (8) 판 번호가 생략된 정상 1판 배치를 손상으로 판정합니다

**재현**　정상 1판 `map.json`과 `version`이 생략된 옛 `05-map/placement.json`을 함께 둡니다. 방 편집기는 `map.json`에서 판 번호와 누락 필드를 보충해 배치를 읽지만, 등록 검사는 작업 배치만 검사해 `recover-room-placement`를 반환합니다. 커밋의 기존 시험에도 이 옛 형식을 여는 사례가 있습니다. [staticRegistration.ts:264](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/staticRegistration.ts:264) · [roomEditor.ts:228](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:228) · [room-editor.test.ts:954](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/room-editor.test.ts:954)

**고칠 방향**　등록 검사에도 방 편집기의 1판 보완 규칙을 적용하고, 보완한 뒤에도 읽을 수 없는 배치만 복구 대상으로 보내세요.

### P3 · (8) 작업 배치 손상과 3판 호환 오류가 겹치면 복구 안내가 가려집니다

**재현**　3판 맵 등록을 허용하지 않는 게임에서 작업 배치의 JSON이 깨지고 제작본 `map.json`은 3판인 경우입니다. 등록 검사는 작업 배치 손상을 먼저 발견하지만, 제작본을 읽을 때 호환 오류를 즉시 반환합니다. 메모리 재현에서도 다음 동작은 배치 복구 대신 `preview-height-room`이었습니다. [staticRegistration.ts:260](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/staticRegistration.ts:260)

**고칠 방향**　세 파일을 다 읽은 뒤 다음 동작을 정하세요. 작업 배치가 손상됐으면 제작 복구부터 열고, 복구가 끝난 뒤 등록 호환 문제를 안내하면 됩니다.

### P3 · (10) 원본 게임에 2판 배치를 커밋하면 시험의 1판 전제가 사라집니다

**재현**　`archive_room` 또는 `mine_room`의 2판 작업 배치를 원본 게임 저장소에 커밋한 뒤 등록 시험을 실행합니다. 시험은 원본 `HEAD`의 배치를 그대로 복사본에 쓰므로 이후에는 2판에서 시작합니다. 원본에서 경로를 옮기면 준비 단계의 `git show`가 실패합니다. [map-registration.test.ts:33](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/map-registration.test.ts:33)

**고칠 방향**　1판 배치 표본을 시험 저장소에 고정하거나 복사본 안에서 직접 구성하고, 이전을 시작하기 전에 실제 판 번호가 `1`인지 검사하세요.

### P3 · (10) 작업 배치가 심볼릭 링크면 시험이 원본이나 백업에 쓸 수 있습니다

**재현**　원본 게임의 `05-map/placement.json`이 외부 백업 파일을 가리키는 심볼릭 링크이고 Git의 `HEAD`에는 일반 1판 파일이 있는 경우입니다. 복사 함수는 링크를 보존합니다. 이어지는 `writeFileSync`는 복사본의 링크를 따라가 백업 파일에 1판 내용을 씁니다. [registration-game.ts:14](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/fixtures/registration-game.ts:14) · [map-registration.test.ts:33](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/map-registration.test.ts:33)

**고칠 방향**　쓰기 전에 기존 `registrationPath`로 복사본의 상위 폴더와 대상 파일을 검사하세요. 이 함수는 경로 중간이나 끝에 심볼릭 링크가 있으면 쓰기 전에 중단합니다. [registrationOutput.ts:31](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/registrationOutput.ts:31)

### 확인한 동작

- **(1)·(2)·(3)** 지형과 통행만 칠한 방에서 장면 만들기가 열리고, 추가된 시험은 내보낸 `map.json`의 막힘 칸까지 검사합니다. 타일셋 머리 줄은 화면에 보이는 검사만 세며, 부위 확정 전에는 기존 그림을 계속 쓰는 동작 이름을 보여 줍니다.
- **(4)·(5)** 소리를 넣은 직후에는 Godot 가져오기 안내가 표시됩니다. macOS의 `Cmd+Q`는 에이전트를 멈추기 전에 확인하며, 창의 닫기 버튼은 앱과 에이전트를 계속 실행합니다.
- **(6)·(7)·(8)** 새 게임의 첫 에셋에 24색 기본 팔레트를 적용하는 경로, 새 동작을 다시 요청한 뒤 할 일이 **새 요청 ID**를 계속 선택하는 경로, 손상된 작업 배치를 할 일에서 제작 복구로 여는 경로를 코드와 해당 시험에서 확인했습니다.
- **(9)·(10)** 커밋의 변환 함수를 메모리에서 실행해 새로 옮긴 쿼터뷰 프롭의 기본값 `#`와 칸에 직접 칠한 걸음 `.`을 확인했습니다. 현재 `ink-archive`와 `ember-miner`의 대상 배치는 모두 일반 파일이고, 두 게임 모두 작업 폴더는 2판, Git `HEAD`는 1판이었습니다. 리뷰 중 원본 게임과 백업에는 쓰지 않았습니다.
- 판정과 파일 줄 번호는 **`654eed84` 기준**입니다. Node와 렌더러 타입 검사는 모두 통과했습니다. 읽기 전용 리뷰여서 파일을 만드는 Electron·Godot 종단 간 시험은 재실행하지 않았습니다.