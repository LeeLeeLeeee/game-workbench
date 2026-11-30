P1 0건, P2 6건, P3 0건

지난 P1 1건과 P2 5건은 원래 재현 순서에서 모두 해소됐습니다. 아래 6건은 이번 변경에서 재현한 문제입니다. 파일 줄 번호는 `db18d3f` 기준입니다.

### P2-1. ‘게임 편집본 유지’를 눌러도 제작 편집본으로 교체됩니다

**재현 순서**　① 게임과 제작 쪽 `ember_icon.aseprite`를 서로 다르게 고치고 제작 PNG도 바꿉니다. ② 등록 미리보기를 연 뒤, Aseprite에서 게임 편집본을 마지막 설치 상태로 되돌려 저장합니다. ③ 열어 둔 미리보기에서 ‘게임 편집본 유지하고 다시 넣기’를 누릅니다. 등록 함수는 성공을 반환하고, 유지하기로 한 게임 편집본까지 제작본으로 교체합니다. [transfer.ts:316](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts:316)

**고칠 방향**　화면에서 승인값을 보냈으면 다시 계산한 계획의 승인값과 일치할 때만 실행하세요. 사용자가 비교하는 동안 충돌이 사라졌으면 미리보기를 갱신해 바뀐 쓰기 목록을 보여 주세요.

### P2-2. v1 이전 뒤 아이템 크기가 달라지면 유지와 교체가 모두 막힙니다

**재현 순서**　① v1으로 등록한 `ember_icon`에서 `checks.json`이 같은 보관 시도 두 개를 만들고, 게임에는 두 번째 16×16 그림을 둡니다. ② 세 번째 제작본을 24×24로 확정하고 v2 이전을 승인합니다. ③ ‘게임 파일 유지’는 기존 16×16 PNG를 새 제작 크기 24와 대조해 거절합니다. ‘교체’도 새 PNG를 기존 16픽셀 프레임으로 검사해 거절합니다. 할 일은 ‘막힘’이 되고, 화면에 두 선택 버튼을 표시할 승인값이 모두 없습니다. [staticRegistration.ts:525](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:525) · [Progress.tsx:636](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:636)

**고칠 방향**　유지를 선택하면 게임에 남을 PNG·`item.json`·프레임 설정끼리 검증하세요. 이 재현에서는 세 파일 모두 16×16에 맞으므로 사용자가 기존 아이템을 그대로 쓸 수 있습니다.

### P2-3. 새 타일셋을 선택해도 게임에는 옛 프레임 높이가 남습니다

**재현 순서**　① v1 `mine_tiles16`에서 `checks.json`이 같은 보관 시도 두 개를 만들고, 게임에는 256×64 타일셋을 둡니다. ② 세 번째 제작본을 레이아웃 47, 256×192로 확정합니다. ③ v2 이전 후 ‘게임 파일을 보관하고 다시 넣기’를 선택합니다. 게임의 `tiles.png`와 `tileset.json`은 새 버전이 되지만 `asset.json`에는 `frameHeight: 64`, `frameCount: 1`이 남습니다. 새 그림 전체를 한 프레임으로 쓰려면 높이가 192여야 하는데 할 일은 완료됩니다. [registrationState.ts:426](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:426) · [staticRegistration.ts:536](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:536)

**고칠 방향**　후보가 여럿이라 이전 때 PNG를 인수하지 않았더라도, 사용자가 교체를 선택할 때 기존 PNG와 프레임 값으로 자동 설정 근거를 다시 확인하세요. 근거가 부족하면 프레임 높이 변경도 함께 승인받으세요.

### P2-4. 게임에서 쓰는 자세 PNG가 없어져도 ‘누락 파일 복구’가 나오지 않습니다

**재현 순서**　① `ember_icon` 동작의 `keyPoses.file`이 `pose.png`를 가리키도록 최초 등록합니다. ② 게임 쪽 `pose.png`만 지우고, 마지막 설치본과 같은 제작 원본은 남깁니다. ③ `b717fe9`는 `pose.png` 하나를 복구 대상으로 냈습니다. `db18d3f`는 미리보기에 ‘기존 선택 자세 누락’을 표시하면서도 등록 상태를 `current`로 판정합니다. 할 일도 완료되어 앱에서 복구할 수 없습니다. [staticRegistration.ts:162](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:162)

**고칠 방향**　기존 등록에서는 게임의 `asset.json`이 실제로 참조하는 경로를 확인하세요. 그 경로에 설치한 기록이 있고 제작 원본의 해시도 마지막 설치값과 같으면 누락 파일 복구에 포함하세요.

### P2-5. 픽셀 데이터가 깨진 제작본으로 정상 게임 편집본을 교체할 수 있습니다

**재현 순서**　① 등록된 게임의 `ember_icon.aseprite`를 수정합니다. ② 제작 쪽 편집본에서 압축 픽셀 데이터의 첫 두 바이트만 0으로 바꿉니다. 파일·프레임·청크 길이는 그대로지만 픽셀 압축 해제는 `Z_DATA_ERROR`로 실패합니다. ③ 같은 입력에서 `b717fe9`는 양쪽 편집본이 달라 등록을 막았습니다. `db18d3f`는 ‘게임 편집본을 보관하고 새 편집본 넣기’를 허용하고, 선택하면 깨진 파일이 게임 경로에 놓입니다. [staticRegistration.ts:102](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:102)

**고칠 방향**　제작 편집본을 교체 후보로 제시하기 전에 압축 픽셀을 실제로 읽고, 풀린 데이터의 길이가 선언된 그림 크기와 색상 깊이에 맞는지 확인하세요.

### P2-6. 새 편집본을 인수한 뒤에도 과거의 ‘게임 편집본 유지’ 선택이 적용됩니다

**재현 순서**　① 게임과 제작 편집본이 다를 때 ‘게임 편집본 유지’를 고릅니다. ② 이후 양쪽을 같은 새 편집본으로 맞추고 ‘인수하고 게임에 다시 넣기’를 눌러 그 파일을 마지막 설치본으로 기록합니다. ③ 제작 쪽만 ①에서 보류한 버전으로 되돌립니다. 앱은 과거 유지 선택의 해시를 다시 적용해 `current`로 판정합니다. 게임에는 ②의 파일이 남고, 사용자는 ③의 제작본을 선택할 수 없습니다. [staticRegistration.ts:404](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:404) · [staticRegistration.ts:469](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:469)

**고칠 방향**　새 편집본을 인수해 마지막 설치 해시를 바꿀 때, 같은 경로에 남은 이전 유지 선택의 제작 해시도 지우세요.

### 확인한 것

| 지난 지적 | 원래 순서로 다시 확인한 결과 |
|---|---|
| 여러 후보 중 두 번째 그림을 v1 등록 원본으로 오인 | 이전은 게임 파일을 보존했습니다. 할 일에서 비교할 두 PNG를 읽었고, 유지와 교체 각각 선택한 그림으로 완료됐습니다. |
| 편집본 누락 복구가 타일셋 일부를 새 버전으로 확정 | 복구는 `tiles.aseprite` 하나만 썼습니다. 레이아웃 16과 프레임 높이 64는 다음 재등록 때 함께 47과 192로 바뀌었습니다. |
| 호환되는 게임 설정을 남긴 뒤 할 일이 막힘 | `item.json`의 사용자 필드가 남고 새 PNG가 반영됐으며, 할 일은 완료됐습니다. |
| 게임에서 쓰지 않는 자세 PNG가 설치됨 | 제작 `asset.json`에만 있는 `unused.png`는 게임 폴더와 등록 기록 양쪽에서 제외됐습니다. |
| 0바이트 제작 편집본이 교체 대상으로 통과 | 미리보기가 제작 파일 경로를 표시했고 등록 함수도 교체를 거절했습니다. |
| 양쪽에서 고친 편집본을 앱에서 처리할 수 없음 | 타일셋 `archive_tiles`, 아이템 `stamp_icon`, 소품 `ore_cart` 모두 유지·교체 양쪽에서 새 PNG를 반영하고 완료됐습니다. |

두 게임의 파일을 메모리에 복사해 등록 함수, 쓰기 목록, 다음 미리보기와 할 일 판정을 확인했습니다. 이전 지적 6건과 새 발견 6건의 재현 검사는 **통과 12, 실패 0, 건너뜀 0**이었습니다. 대상 커밋의 Node·렌더러 타입 검사와 `git diff --check`도 통과했습니다. 읽기 전용 검토여서 디스크 게시와 Electron E2E는 실행하지 않았고, 버튼 표시 여부는 렌더러 조건으로 확인했습니다.