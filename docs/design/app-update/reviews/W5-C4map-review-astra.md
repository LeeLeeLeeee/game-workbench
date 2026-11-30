P1 3건, P2 5건, P3 0건

## P1

**1. v1이 설치하지 않은 사용자 `map.json`을 앱 관리 파일로 인수한다.** [registrationOutput.ts:141](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:141) · [registrationState.ts:290](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:290)

- **재현** — v1 방의 마지막 확정 출력에는 `map-preview.png`만 두고, 사용자가 제작본과 내용이 같은 `map.json`을 게임의 방 폴더에 둔다. 이전 미리보기는 두 파일 모두를 인수 대상으로 표시했다. 사용자가 이전을 승인하면 다음 재등록부터 앱이 이 `map.json`을 덮어쓸 수 있다.
- **수정 방향** — 구버전이 게임 루트에 복사한 대상은 마지막 단계의 `outputs`에 있던 파일이다. 각 경로가 그 목록에 있었는지와 현재 파일의 해시가 일치하는지를 함께 확인해야 한다. 목록에 없던 사용자 파일은 보존한다.

**2. ‘할 일’에서 옛 방의 통행 확인을 건너뛰고 게시할 수 있다.** [staticRegistration.ts:142](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:142) · [map.py:296](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/map.py:296)

- **재현** — 옛 방을 v2 형식으로 내보낸 뒤 `05-map/placement.json`에 `passCheck: "needed"`를 남긴다. 이때 게임용 `map.json`에는 통행 확인 여부가 없고, 옛 지형의 기본값은 `walk`다. 등록 미리보기는 `update`를 반환하고 `map.json`과 `map-ground.png`를 쓰기 대상으로 잡았다. 사용자가 막아야 할 지형을 확인하기 전에도 ‘게임에 다시 넣기’를 진행할 수 있다.
- **수정 방향** — 게임 파일을 게시하는 공통 등록 경로에서 작업 파일의 `passCheck`를 검사하고, 미확인 상태면 방 편집기의 ‘통행 확인’으로 연결한다. 게임 데이터를 바꾸지 않는 v1 소유권 이전은 별도로 처리한다.

**3. 이미 등록한 방은 편집기에서 고쳐도 앱 안에서 다시 넣을 수 없다.** [RoomEditor.tsx:289](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/RoomEditor.tsx:289) · [roomEditor.ts:424](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/roomEditor.ts:424) · [map-registration-notice.spec.ts:24](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/e2e/map-registration-notice.spec.ts:24)

- **재현** — 방 편집기에서 만든 방을 처음 등록하고, 다시 열어 지형 한 칸을 바꾼 뒤 저장한다. ‘게임에 넣기’ 버튼은 등록 이력만으로 비활성화된다. 게시 함수를 직접 호출해도 세 출력 파일을 만들기 전에 거절한다. 저장된 것은 작업 배치뿐이므로 ‘할 일’에서도 새로 넣을 제작본을 찾지 못한다. 현재 E2E는 앱을 열기 전에 시험 코드가 수정본을 만들어 이 구간을 건너뛴다.
- **수정 방향** — 노트에서 구현 A에 맡긴 편집기 연결이 필요하다. 편집기의 배치·통행 검사를 거쳐 세 파일을 생성하고 공통 등록 경로로 넘긴다. E2E도 첫 등록 뒤 **다시 열기 → 한 칸 편집 → 다시 넣기 → 게임 파일 확인**까지 화면에서 수행해야 한다.

## P2

**4. 등록 대상 세 파일 밖의 PNG도 게임 폴더에 쓰고 소유권을 기록한다.** [registrationOutput.ts:145](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:145) · [staticRegistration.ts:290](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:290)

- **재현** — 등록한 방의 제작 `asset.json`에 사용자 애니메이션을 추가하고 `keyPoses.file`로 제작 폴더의 `terrain-ref.png`를 지정한다. 재등록 계획은 게임 쪽에 그 애니메이션을 추가하지 않으면서 `terrain-ref.png`를 방 폴더에 복사하고 v2 관리 목록에도 넣었다.
- **수정 방향** — 맵 등록의 파일 목록은 `map.json`, `map-ground.png`, `map-preview.png`로 닫는다. 기존 게임 애니메이션의 참조는 충돌·보존 검사에만 사용한다.

**5. 등록 폴더 설정을 통해 `res://generated/rooms/` 아래에 쓸 수 있다.** [transfer.ts:32](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts:32) · [transfer.ts:299](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts:299)

- **재현** — 등록 폴더를 `generated/rooms`로 지정하고 같은 이름의 폴더가 없는 방을 처음 등록한다. 미리보기는 `new`를 반환했고 `generated/rooms/<방>/` 아래 세 출력 파일과 등록 메타데이터 두 개를 쓰기 대상으로 잡았다. 이후 이 방의 재등록도 같은 경로를 사용한다.
- **수정 방향** — 맵의 최종 등록 경로가 `generated/rooms`이거나 그 아래면 미리보기와 실제 등록에서 모두 차단한다. 기존 시험의 기본 등록 경로 외에, 설정으로 확인 장면 폴더를 지정한 경우도 검사한다.

**6. v1 등록 뒤 이미 다시 만든 방은 과거 원본을 찾아도 이전을 끝낼 수 없다.** [registrationState.ts:299](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:299) · [staticRegistration.ts:235](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:235)

- **재현** — 게임에는 옛 `map.json`을 두고 제작본을 갱신한다. 게임 파일과 같은 옛 원본을 `05-map/_attempt-1234/map.json`에 두면 미리보기는 그 경로를 후보로 표시하지만 상태는 `blocked`다. 등록 시점과 파일 역할을 확인하거나 후보를 승인할 동작이 없다.
- **수정 방향** — 과거 시도와 등록 시점의 대응, 원래 경로, 파일 역할, 게임 해시를 대조하고 근거가 확인된 후보에만 이전 승인을 제공한다. 이름과 해시만 일치하는 후보는 계속 보존한다.

**7. 게임 쪽에 새 제작본을 먼저 반영하면 나머지 파일의 재등록도 막힌다.** [staticRegistration.ts:273](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:273) · [Progress.tsx:519](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:519)

- **재현** — v2 방의 새 제작본을 확정하고, 등록을 시작하기 전에 게임의 관리 대상 `map.json`만 새 제작본과 똑같이 바꾼다. 미리보기는 `게임에서 변경`으로 차단한다. 사용자가 두 파일의 일치를 확인해 승인할 수 없어 아직 반영하지 않은 바닥 PNG도 넣을 수 없다.
- **수정 방향** — 기존 관리 파일에 한해 현재 게임 해시와 새 제작본 해시가 같으면 명시적으로 인수할 수 있게 한다. 승인한 JSON은 다시 쓰지 않고 기준 해시만 갱신한 뒤 나머지 출력을 게시한다.

**8. 미리보기 PNG가 그대로면 잘못된 수동 프레임 너비를 검사하지 않는다.** [staticRegistration.ts:305](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:305) · [map-registration.test.ts:147](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/map-registration.test.ts:147)

- **재현** — 게임의 미리보기 PNG는 너비 448로 두고 `asset.json`의 수동 프레임 너비만 447로 바꾼다. 미리보기 PNG의 바이트는 그대로 둔 채 맵 JSON과 바닥 PNG를 갱신하면 판정은 `update`다. 기존 시험은 미리보기 PNG도 896으로 바꾸므로 이 조건을 잡지 못한다.
- **수정 방향** — 맵을 게시할 때는 게시 후 게임에 남을 PNG와 수동 프레임 설정을 함께 검증한다. 불일치하면 `motions.map-preview.frameWidth`를 표시하고 쓰기 전에 멈춘다.

## 확인한 것

- **보존·복구** — 기본 등록 경로의 시험은 게임 `assets/`와 `generated/` 전체를 바이트 단위로 비교해 사용자 장면, `.import`, 다른 방, 확인 장면을 함께 검사한다. 앱 시작 시 자동 복구가 연결되어 있고, 맵 시험은 원본 확보·게시·세대 확정 각각의 전후 여섯 지점에서 중단한다. 확정 전에는 직전 세대, 확정 후에는 새 세대의 파일과 등록 기록을 기대한다. [map-registration.test.ts:97](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/map-registration.test.ts:97) · [map-registration.test.ts:178](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/map-registration.test.ts:178) · [index.ts:87](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/index.ts:87)
- **기존 진입점** — 타일셋·아이템·소품은 기존 등록기로 들어간다. 맵의 v2 등록이 실패해도 v1 폴더 교체로 넘어가지 않는다. 추가된 TypeScript에 `any` 타입은 없었다. 검색된 두 건은 Vitest의 `expect.any(String)`이다. [registrationOutput.ts:8](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:8) · [transfer.ts:301](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts:301)
- **검증 범위** — 첫 v1 이전에 승인을 요구하는 시험 조건은 두 커밋의 실제 `registerMake`로 대조했다. `2592a94`는 기존 방이라는 이유로 거절해 해당 단언에 실패했고, `f6c1fa7`은 승인을 안내해 통과했다. 위 등록 판정은 먹물 서고 자료를 메모리에서 변형해 재현했다. `npm run typecheck`와 `git diff --check`는 통과했다. 읽기 전용 검토여서 임시 게임에 쓰는 전체 단위·E2E 시험은 재실행하지 않았고 파일은 수정하지 않았다. [map-registration.test.ts:70](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/map-registration.test.ts:70)