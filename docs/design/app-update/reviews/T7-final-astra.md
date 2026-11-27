P1 2건, P2 1건, P3 3건

## 발견

### P1-1. 설정 경로의 대소문자만 바꾸면 등록 에셋을 담은 폴더가 자동 선택됩니다

**재현.** 대소문자를 구분하지 않는 Mac 볼륨에서 게임의 캐릭터 폴더를 `art/make/archive_tiles/05-tileset/_attempt-1`로 지정했습니다. 등록 목록에는 이 폴더의 에셋 `review`가 보였고, 정리 목록에서는 `_attempt-1`이 빠졌습니다. 설정에서 `archive_tiles`만 `ARCHIVE_TILES`로 바꾸자 등록 목록은 그대로인데 `_attempt-1`이 자동 선택됐습니다. 두 경로의 inode는 같았습니다. 기본 선택으로 정리를 요청하자 메인은 `review`를 담은 `_attempt-1`을 휴지통 함수에 전달했습니다.

**고칠 방향.** 현재 검사는 `realpathSync` 결과를 문자열로 비교합니다. 후보 폴더가 보호할 폴더 또는 그 상위 폴더와 같은지 파일시스템 식별자(`dev`, `ino`)로 판정하면, 대소문자를 구분하는 볼륨에서도 서로 다른 폴더를 구별할 수 있습니다. [cleanup.ts:128](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:128)

### P1-2. 일괄 정리 도중 보호 대상이 된 폴더도 휴지통으로 넘어갑니다

**재현.** 지난 시도 A와 B를 함께 골랐습니다. A의 이동을 처리하는 동안 게임의 캐릭터 폴더를 `B/characters`로 바꾸고 등록 에셋 `knight`가 보이는지 확인했습니다. 이때 정리 목록을 새로 조회하면 B는 빠졌지만, 진행 중이던 요청은 B까지 휴지통 함수에 전달했습니다. 메모리 파일시스템에서 이동을 적용하자 등록 목록에서 `knight`가 사라졌습니다. 별도 재현에서 설정은 그대로 두고 B의 단계만 `needs_review`로 바꿔도, 자동 선택됐던 B가 넘어갔습니다.

**고칠 방향.** 메인은 일괄 요청을 시작할 때 후보를 한 번 읽습니다. 각 폴더를 옮기기 직전에 보호 경로, 실행·대기 여부, 선택 당시의 정리 종류를 다시 확인해야 합니다. ‘끝난 작업’ 한 항목에 묶인 폴더에도 같은 검사가 필요합니다. [cleanup.ts:152](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:152) · [cleanup.ts:175](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:175)

### P2-1. 캐릭터 폴더로 쓰는 심볼릭 링크가 지난 시도 안에 있으면 등록 목록이 비게 됩니다

**재현.** `_attempt-1/characters`를 게임의 `assets/characters`로 향하는 심볼릭 링크로 만들고, 게임이 `_attempt-1/characters`를 읽도록 설정했습니다. 등록 목록에는 `knight`가 보였지만 `_attempt-1`은 정리 화면에서 자동 선택됐습니다. 메모리 파일시스템에서 이 후보를 옮기자 링크도 함께 이동했습니다. 원본 `assets/characters/knight`는 남았고 게임의 등록 목록은 비었습니다.

**고칠 방향.** 설정 경로에서 링크를 모두 따라간 최종 폴더만 보호하면 게임이 그곳에 접근하는 데 쓰는 링크를 잃을 수 있습니다. 설정 경로와 개별 등록 에셋 경로에서 거치는 링크도 보호 대상에 포함해야 합니다. [cleanup.ts:119](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:119) · [cleanup.ts:123](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:123)

### P3-1. 브리지 작업 하나가 보호 대상이면 다른 끝난 작업도 정리할 수 없습니다

**재현.** Aseprite 브리지에 끝난 작업 A와 B를 두면 정리 화면에 ‘끝난 작업 2개’가 뜹니다. A 안에만 게임의 캐릭터 폴더를 두자 항목 전체가 사라졌습니다. 이전 목록의 ID로 요청해도 B까지 건너뛰었습니다.

**고칠 방향.** 작업 폴더별로 보호 대상을 먼저 제외하고, 남은 폴더로 개수·용량·목록 ID를 계산해야 합니다. 이 경우 화면에는 ‘끝난 작업 1개’가 남아야 합니다. [cleanup.ts:104](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:104) · [cleanup.ts:134](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:134)

### P3-2. 이전 세션의 실행을 멈출 때 같은 실행에 ‘실패’와 ‘멈춤’이 연달아 통지됩니다

**재현.** 이전 세션의 실행을 `running`으로 복구한 뒤 ‘멈추기’를 요청했습니다. 프로세스가 사라지고 중지 처리가 반환되기 전에 실행 상태를 조회하자, 구독자는 같은 실행에서 `멈추는 중 → 실패 → 멈춤`을 받았습니다. 중지 요청 없이 프로세스가 끝난 경우에는 종료 이벤트가 한 번만 왔습니다.

**고칠 방향.** 복구한 실행에도 중지 진행 상태를 저장하고, 중지 처리와 상태 조회 중 한쪽만 최종 상태를 기록하고 통지하도록 해야 합니다. [runner.ts:321](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/agents/runner.ts:321) · [runner.ts:344](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/agents/runner.ts:344)

### P3-3. 맵에서 지형 칸을 한 번 이동하면 ‘바탕 재질 빼기’가 꺼진 이유가 사라집니다

**재현.** 타일셋이 둘인 맵과 제작 뒤 소품 PNG가 바뀐 맵을 각각 열었습니다. 두 화면 모두 처음에는 버튼이 비활성화되고 해당 이유가 보였습니다. 지형 칸에서 오른쪽 방향키를 한 번 누르자 이유가 `지형 칸 현재 1, 0`으로 대체됐습니다. 버튼은 계속 비활성 상태였습니다.

**고칠 방향.** 비활성 사유는 버튼 곁에 계속 표시하고, 칸 이동 안내만 별도의 상태 영역에서 갱신해야 합니다. [MapOutput.tsx:157](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/MapOutput.tsx:157) · [MapOutput.tsx:173](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/MapOutput.tsx:173)

## 앞 리뷰 발견별 판정

| 앞 리뷰 (`b248544`) | 판정 | `767a444` 재현 결과 |
|---|---|---|
| P1-1 등록 에셋을 담은 지난 시도 이동 | 덜 고쳐짐 | 일반 경로와 후보 밖에서 안을 가리키는 링크는 보호됩니다. 대소문자 차이, 반대 방향 링크, 일괄 이동 중 설정 변경은 남았습니다. |
| P2-1 확인 중으로 바뀐 시도 이동 | 덜 고쳐짐 | 정리 버튼을 누르기 전에 바뀌면 건너뜁니다. 같은 일괄 요청의 앞 항목을 처리하는 동안 바뀌면 옮깁니다. |
| P2-2 에이전트 실행 직후 동작 등록 | 고쳐짐 | 시작 준비·대기열·실행 중 모두 같은 동작의 등록을 거절했습니다. 다른 에셋의 등록은 성공했습니다. |
| P2-3 등록된 맵에 바탕 빼기 없음 | 후속 동의 | 등록 맵 화면에는 여전히 전환 버튼이 없습니다. 등록 시 사용한 타일셋을 기록하고 등록 화면에 전환을 추가하는 작업은 T2 후속으로 남깁니다. [T7.md:54](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/docs/design/app-update/notes/T7.md:54) |
| P2-4 복수 타일셋에서 다른 지형까지 지움 | 덜 고쳐짐 | 리드 결정대로 버튼을 꺼서 지형 손실은 막았습니다. 칸을 이동하면 비활성 사유가 사라집니다. |
| P2-5 수정 전후 소품 그림이 겹침 | 덜 고쳐짐 | 소품 PNG가 바뀌면 버튼을 꺼서 겹침은 막았습니다. 비활성 사유 표시는 위 P3-3과 같은 문제입니다. |
| P3-1 이전 세션 실행이 끝나도 옆 패널에 ‘작업 중’이 남음 | 덜 고쳐짐 | 자연 종료 후에는 재조회 한 번으로 옆 패널도 갱신됩니다. ‘멈추기’와 재조회가 겹치면 종료를 두 번 통지합니다. |
| P3-2 최초 상태 조회 실패 시 등록이 풀림 | 고쳐짐 | 첫 실패 뒤에는 미확인 상태를 유지했고, 2초 뒤 재조회가 성공한 다음에야 상태가 확정됐습니다. |
| P3-3 같은 소품 파일을 배치 횟수만큼 읽음 | 고쳐짐 | 같은 소품을 1,024곳에 배치해도 미리보기 한 번에 소품 JSON과 PNG를 각각 한 번만 읽었습니다. |

## 확인한 동작

- **등록 IPC**는 같은 게임 안에서도 에셋과 동작 요청을 구별했습니다. 한 에이전트가 시작 준비·대기·실행 중인 세 경우 모두 다른 에셋의 동작 PNG가 등록됐습니다. 해당 에이전트가 성공·실패·중지로 끝난 뒤에는 원래 동작도 등록됐습니다. [assets/ipc.ts:37](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/assets/ipc.ts:37)
- **`cleanupTrash` 인자**는 정리 화면에서 preload를 거쳐 메인까지 `{ id, group }`으로 전달됐습니다. 자동 선택 뒤 요청 전에 ‘확인 중’으로 바뀐 항목은 1개 건너뛰었고, 사용자가 ‘확인 중’에서 직접 고른 항목은 1개 이동 처리했습니다. [api.ts:88](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/shared/contracts/api.ts:88)
- 메인·렌더러 타입 검사와 `git diff --check b248544 767a444`가 통과했습니다. 대소문자 재현은 실제 Mac 볼륨에서 경로와 inode를 읽어 확인했습니다. 이동·등록은 기록용 휴지통 함수와 메모리 파일시스템으로 검증했고, 프로세스 생존 여부와 Electron 통신은 모의 처리했습니다. Electron·Playwright 전체 E2E는 실행하지 않았습니다. 파일 변경은 없으며 작업 트리는 깨끗합니다.