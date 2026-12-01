P1 1건, P2 4건, P3 1건

### P1 · S4. 등록 기록만 옮긴 방도 목록에서 다시 누르면 작업 배치를 덮어쓴다

먹물 서고의 `archive_room`에서 **등록 기록 이전만**을 누르면 그 순간에는 1판 작업 배치가 보존된다. 하지만 **방 편집 열기**를 누르지 않고 에셋 목록으로 돌아가 ‘작업 파일 있음’이 표시된 같은 방 카드를 누르면, 앱이 편집기를 자동으로 열면서 `art/make/archive_room/05-map/placement.json`을 2판으로 교체한다. 기존 시험은 완료 화면에서 **방 편집 열기**를 누르는 경로만 확인한다. 목록에서 카드를 다시 열어도 사용자가 편집을 선택할 때까지 작업 배치를 보존해야 한다. [AssetsTab.tsx:221](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/AssetsTab.tsx:221) · [roomEditor.ts:261](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/maker/roomEditor.ts:261) · [room-editor.spec.ts:573](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/e2e/room-editor.spec.ts:573)

### P2 · S1. 촛대가 계단을 막은 방을 열어도 첫 화면에는 경고가 없다

통행 확인을 이미 마친 3판 방에서 계단 꼭대기 칸에 촛대를 놓고 방을 다시 연다. 기본 도구는 ‘배치’이고, 화면 상단의 경고는 `map.passCheck`가 있을 때만 나온다. 그래서 처음 쓰는 사람은 높은 단에 올라갈 수 없다는 사실을 ‘통행 붓’이나 ‘높이’ 도구로 바꾼 뒤에야 알 수 있다. 도달할 수 없는 칸이 있으면 통행 확인을 마친 방에서도 등록 단추 옆에 칸 수와 좌표를 표시해야 한다. [RoomEditor.tsx:272](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomEditor.tsx:272) · [RoomEditor.tsx:1140](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomEditor.tsx:1140) · [원래 촛대 사례](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/docs/design/app-update/notes/W7-B2.md:33)

### P2 · S1. 평평한 방에서 실제로 갈 수 있는 칸을 경고한다

2판 쿼터뷰 방에서 `(0, 0)`과 `(1, 1)`만 ‘걸음’으로 칠하고 나머지는 ‘막힘’으로 둔다. 첫 칸 중앙에서 화면 아래로 곧장 걸으면 두 번째 칸으로 넘어간다. 2판 미리보기는 이동할 때 도착 칸만 검사하지만, 편집기는 상하좌우로 연결된 칸만 찾아 `(1, 1)`을 갈 수 없다고 표시한다. 2판의 도달 범위는 미리보기와 같은 이동 규칙으로 계산하고, 높이와 계단이 있는 3판은 기존 칸 경계 판정을 유지해야 한다. [heightGeometry.ts:97](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/shared/maker/heightGeometry.ts:97) · [room_preview.gd:116](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/godot/addons/workbench_play/room_preview.gd:116)

### P2 · S6. 제작 중인 게임을 목록에서 빼면 앱에서 그 작업을 멈출 수 없다

에셋 제작을 실행한 뒤 설정에서 **게임 목록에서 빼기**를 확인한다. 앱은 실행 중인 에이전트를 그대로 둔 채 게임 ID를 목록에서 지운다. 같은 폴더를 다시 추가해도 새 ID가 생기므로, 다시 연 화면에서는 예전 ID로 실행 중인 작업을 조회하거나 멈출 수 없다. 에이전트는 그동안 게임 폴더에 계속 쓸 수 있다. 실행 중인 작업이 있으면 목록에서 빼기 전에 해당 작업을 보여 주고 중단하거나 끝날 때까지 기다릴 수 있게 해야 한다. [config.ts:245](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/config.ts:245) · [index.ts:112](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/index.ts:112) · [orchestrator.ts:292](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/agents/orchestrator.ts:292)

### P2 · S6. Finder에서 비어 보이는 폴더로 새 게임을 시작할 수 없다

**게임 폴더 추가**에서 `.DS_Store` 하나만 들어 있는 폴더를 고르면 앱이 다시 빈 폴더를 고르라고 한다. Finder에서는 지울 파일이 보이지 않아 사용자가 같은 안내를 반복해서 받는다. 빈 폴더를 판별할 때 `.DS_Store`만 제외하고, 해당 파일은 그대로 둔 채 `project.godot`을 만들면 된다. [config.ts:221](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/config.ts:221)

### P3 · S6. 게임 이름은 ‘입력하면 바로 저장’이라는 안내대로 저장되지 않는다

설정에서 **목록에 표시할 이름**을 입력하고 하단 안내에 따라 **닫기**를 누르면 예전 이름이 남는다. 이름은 **이름 바꾸기** 단추나 Enter로 제출할 때만 저장된다. 이름을 입력한 상태로 닫아도 저장하거나, 하단 안내에서 이름을 저장하는 방법을 정확히 알려 줘야 한다. [SettingsDialog.tsx:296](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/settings/SettingsDialog.tsx:296) · [SettingsDialog.tsx:449](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/settings/SettingsDialog.tsx:449)

### 확인한 동작

- **S3·S5는 기존 화면 구현이 맞다.** 실제 React 화면 코드를 정적으로 렌더링한 검사 2건이 통과했다. S3는 기존 동작 이름 `idle`, `walk`와 새 부위가 앞으로 만드는 동작에 쓰인다는 문구를 확정 단추 바로 옆에 표시했고, 단추의 접근성 설명에도 연결했다. S5는 타일에서 숨기는 ‘크기’와 ‘프레임 수’만 실패하도록 했을 때 머리글에 ‘자동 검사 모두 통과’, 본문에 ‘1개 모두 통과’를 표시했다. [Progress.tsx:701](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/Progress.tsx:701) · [AssetsTab.tsx:500](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/AssetsTab.tsx:500)
- **S4 파일 보존 범위**는 코드로 확인했다. 이전 단추는 기존 `registered.json`을 대조하고 별도 `registered-v2.json`을 만든다. 게임에 설치된 배치·맵·미리보기는 보존한다. P1에서 교체되는 파일은 목록에서 방을 다시 열 때 읽는 **제작 중인 배치**다. [staticRegistration.ts:651](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/assets/staticRegistration.ts:651) · [registrationState.ts:17](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/assets/registrationState.ts:17)
- **직접 실행한 검사**는 타입 검사 통과, 높이 단위 시험 6건 통과, 추가 검사 7건 통과·2건 실패다. 추가 검사에서는 위 화면 2건과 게임 생성, 파일이 든 폴더 보호, 이름 변경, 목록 제거, 재추가가 통과했다. 게임 목록 검사는 메모리 파일시스템에서 실행했고, 이름을 바꾸거나 게임을 뺐다가 다시 추가해도 게임 파일 내용이 보존됐다. 실패한 2건은 S1의 대각선 이동과 S6의 `.DS_Store` 폴더다.
- **Electron 화면 시험 6건은 건너뜀.** 게임 복사본과 앱 설정을 디스크에 쓰는 시험이라 읽기 전용 조건에서 실행하지 않았다. S4의 목록 재진입, S1의 첫 화면, S6의 실행 중 제거와 설정 닫기는 코드 경로로 확인했다.