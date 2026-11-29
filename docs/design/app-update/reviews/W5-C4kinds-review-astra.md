P1 1건, P2 4건, P3 0건

### P1-1. v1 등록 뒤에 만든 그림을 등록 당시 원본으로 잘못 인수한다

[registrationState.ts:324](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:324)

**재현 순서**　① `ember_icon`의 첫 번째 제작본을 v1으로 등록한다. ② 두 번째 시도에서 그림을 바꾸고, 등록 기능을 거치지 않고 그 PNG를 게임에 넣는다. 두 시도의 `checks.json`은 같고 그림은 다르다. ③ 세 번째 그림을 확정한 뒤 v1 이전을 연다. 미리보기는 `_attempt-2/ember_icon.png`를 인수 근거로 제시한다. 이전을 승인하면 다음 재등록에서 세 번째 그림이 게임 PNG를 덮어쓰는 대상으로 잡힌다.

**고칠 방향**　현재 게임 파일과 일치한다는 사실만으로는 두 번째 시도가 실제 등록 시도였음을 증명할 수 없다. 먼저 v1 기록과 특정 시도를 연결할 근거를 확인해야 한다. 같은 검사 기록을 가진 시도가 여럿이고 등록 시점을 특정할 수 없다면 게임본을 보존하고, 앱에서 사용자가 두 그림을 비교해 처리 방법을 선택할 수 있게 한다.

### P2-1. 편집본 하나를 복구하면서 타일셋의 일부만 새 세대로 확정한다

[staticRegistration.ts:342](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:342) · [staticRegistration.ts:400](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:400)

**재현 순서**　① v2로 이전한 `mine_tiles16`의 제작 레이아웃을 16에서 47로 바꾸고, 타일 그림을 256×64에서 256×192로 바꾼다. ② 새 `tiles.png`를 게임에도 넣고 게임의 `tiles.aseprite`만 지운다. ③ ‘누락 파일 복구’를 선택한다. 복구 계획은 `tiles.aseprite`와 `asset.json`을 쓴다. 새 PNG를 인수해 자동 프레임 높이를 192로 확정하면서 게임의 `tileset.json`은 레이아웃 16으로 남긴다.

**고칠 방향**　‘누락 파일 복구’는 마지막 설치본으로 빈 경로만 채워야 한다. 새 PNG 인수는 별도 재등록으로 처리하고, 그때 PNG·`tileset.json`·자동 프레임이 서로 맞는지 확인해 한 세대로 게시한다.

### P2-2. 게임의 아이템 설정을 보존해 재등록한 직후에도 할 일이 ‘막힘’으로 남는다

[staticRegistration.ts:440](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:440) · [agentTarget.ts:107](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/agentTarget.ts:107) · [Progress.tsx:521](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:521)

**재현 순서**　① v2 아이템의 게임 `item.json`에 사용자 필드를 추가한다. ② 제작 쪽에서는 PNG만 바꾸고 다시 넣는다. PNG 갱신은 성공하고 사용자 필드도 남는다. ③ 할 일을 다시 열면 `게임에서 변경: …/item.json`으로 막힌다. 적용할 제작 변경은 없는데 완료 화면의 ‘게임에 넣은 에셋 보기’ 버튼까지 사라진다.

**고칠 방향**　제작 쪽이 바꾸지 않았고 새 PNG와도 호환되는 게임 편집은 마지막 설치 해시를 유지한 채 보존한다. 다른 게시 작업이 끝났으면 할 일은 완료로 돌리고, 미리보기에는 보존한 경로를 표시한다.

### P2-3. 게임에서 참조하지 않는 자세 PNG를 설치하고 관리 파일로 기록한다

[registrationOutput.ts:148](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:148) · [staticRegistration.ts:355](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:355)

**재현 순서**　① v2 아이템의 제작 `asset.json`에 `keyPoses.file`로 `unused.png`를 지정하고 해당 PNG를 둔다. ② 재등록하면 `unused.png`가 게임에 추가되고 v2 기록에도 참조 파일로 들어간다. 게임의 `asset.json`에는 해당 `keyPoses`가 반영되지 않는다. 결과적으로 쓰이지 않는 파일이 재등록 때 교체할 수 있는 경로가 된다.

**고칠 방향**　게임에 최종적으로 남을 `asset.json`을 기준으로 참조 경로를 계산한다. 제작 레이아웃에만 있고 게임에 반영되지 않는 자세 PNG는 설치 목록과 소유권 기록에서 제외한다.

### P2-4. 0바이트 `.aseprite`가 정상 게임 편집본의 교체 대상으로 통과한다

[staticRegistration.ts:135](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:135)

**재현 순서**　① 정상 편집본이 등록된 `ember_icon`에서 제작 쪽 `ember_icon.aseprite`만 0바이트로 만든다. ② 재등록 미리보기를 열면 `update`가 되고, 게시 계획에는 길이 0인 편집본이 들어간다. 그대로 게시하면 게임에서 여는 경로에는 빈 파일이 놓인다.

**고칠 방향**　교체를 계획하기 전에 필수 `.aseprite`의 헤더, 선언된 파일 길이와 프레임 구조를 검증한다. 읽을 수 없는 제작본이면 그 경로를 미리보기에 표시하고 기존 게임 편집본을 유지한다.

### 확인한 것

- 세 종류의 최초 등록 미리보기는 각각 구현 직전 커밋에서 `undefined`, `b717fe9`에서 `new`였다. 기존 v1 등록본의 미리보기도 세 종류 모두 구현 전에는 없었고 구현 후에는 `migrate`였다. 새 시험의 해당 기대값이 고치기 전 코드에서 실패하는 것을 대조했다.
- 맵 미리보기 그림을 448에서 896으로 넓히면 같은 게시 계획에서 자동 프레임 폭도 896이 됐다. 게임에서 폭을 447로 손수정한 경우 게시 전에 `motions.map-preview.frameWidth`를 지목하며 멈췄다.
- 아이템 PNG만 바꾼 정상 재등록의 쓰기 목록에는 해당 PNG 하나만 있었다. 사용자 파일과 `.import`의 바이트는 보존됐다. 캐릭터는 기존 등록 진입점을 사용하며, 이미 v2인 에셋이 실패 후 v1 폴더 교체로 넘어가는 경로는 발견하지 못했다.
- 세 종류 모두 시작 시 기존 자동 복구 경로에 들어가며, 복구 코드는 일지의 등록 ID·작업 ID·세대를 대조한다. 이번 검토에서는 읽기 전용 조건에 따라 실제 등록 함수를 메모리상의 게임 복사본에서 호출해 게시 계획과 다음 미리보기를 검증했다. 디스크 게시 중 강제 종료·재시작과 Vitest 전체 실행은 재검증하지 않았다.
- `npm run typecheck`와 `git diff --check 4053e5a..b717fe9`는 통과했다. 변경분에 새 TypeScript `any` 타입은 없었다. 파일은 수정하지 않았다.