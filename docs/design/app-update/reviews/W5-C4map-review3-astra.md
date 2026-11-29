P1 3건, P2 4건, P3 0건

지난 리뷰의 다섯 건은 당시 재현 순서로 다시 확인했습니다. 사용자 `map.json`을 잘못 인수하던 경로와 통행 확인 전 게시 경로는 막혔고, 끝까지 진행할 수 없던 세 경로는 완료됐습니다. 다만 이번 수정으로 **등록 후 편집본을 등록 당시 원본으로 오인하는 경로**가 생겼습니다. 아래 줄 번호는 `0ed3667` 기준입니다.

## P1

### 등록 후 양쪽에서 고친 `map.json`을 옛 원본으로 인수한다

- **재현 순서** — v1 방을 등록한 뒤 제작 폴더 루트와 게임 방 루트의 `map.json`에서 같은 소품을 같은 칸으로 옮깁니다. 양쪽 `05-map/placement.json`은 그대로 둡니다. 05를 다시 만들어 다른 배치를 확정하고 ‘등록 기록 이전’을 승인합니다. 앱은 **05를 다시 만들 때** 계산한 제작 루트 파일의 해시를 현재 게임 파일과 대조합니다. 두 편집본이 일치하므로 게임 파일을 옛 등록 원본으로 인수합니다. 이어서 일반 ‘게임에 다시 넣기’를 누르면 사용자 배치가 교체됩니다. 이 경로에는 편집본 교체를 알리는 별도 승인이 없습니다.
- **고칠 방향** — 등록 당시 해시와 현재 게임 파일이 일치할 때만 자동 인수해야 합니다. 같은 형식의 v1 배치는 등록된 `placement.json` 해시로 대조할 수 있습니다. 당시 출력을 검증할 수 없으면 게임 파일을 보존하고 교체할지 물어야 합니다. [status.py:213](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/status.py:213) · [registrationState.ts:363](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:363)

### 작업 배치가 없는 옛 방은 첫 05 재요청에서 소품 배치를 이어받지 못한다

- **재현 순서** — 현재·이전 시도에 `placement.json`이 없고, 확정된 제작 루트 `map.json`에 소품 6개가 있는 옛 방에서 05를 다시 요청합니다. 보관 함수는 파일을 `_attempt-1/outputs/map.json`으로 옮깁니다. 다음 실행은 `_attempt-1/map.json`과 제작 루트만 찾습니다. 수정 전에는 소품 6개를 읽었지만 수정 후에는 ‘첫 배치’로 판정해 멈춥니다. `--no-props`로 진행하면 소품이 빠집니다.
- **고칠 방향** — 작업 배치가 없을 때는 방금 보관한 확정 루트 출력을 다음 시도의 배치 원본으로 읽게 해야 합니다. 사용자가 명시적으로 배치를 버린 경우는 기존처럼 제외해야 합니다. [status.py:209](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/status.py:209) · [map_terrain.py:152](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/map_terrain.py:152) · [map.py:120](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/map.py:120)

### 05 보관 파일 이름이 사용자 작업 파일과 겹쳐 원본을 덮어쓴다

- **재현 순서** — 작업 배치가 있는 완료된 방에 `05-map/map-archive.json`이라는 사용자 메모를 두고 05를 다시 요청합니다. 앱이 메모를 이전 시도 폴더로 옮긴 직후 같은 경로에 자체 보관 기록을 써서 메모가 사라집니다. `05-map/outputs/map.json`에 사용자 시안을 둔 경우에는 시안 폴더와 작업 배치를 옮긴 뒤, 제작 루트 `map.json`도 같은 목적지로 옮기려다 멈춥니다. 재요청해도 충돌 파일이 남아 있습니다.
- **고칠 방향** — 단계 폴더에서 가져온 사용자 파일, 확정 루트 출력, 앱의 보관 기록이 서로 다른 경로를 쓰게 해야 합니다. 첫 파일을 옮기기 전에 목적지 충돌도 확인해야 합니다. [status.py:209](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/status.py:209) · [status.py:220](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/status.py:220)

## P2

### 손상된 작업 배치를 열 수 없는 방 편집기로 안내한다

- **재현 순서** — v2 맵을 다시 넣을 준비가 된 방에서 `05-map/placement.json`이 `{`만 남은 상태로 저장되게 합니다. ‘할 일’에서 안내한 ‘방 편집에서 통행 확인’을 누르면 편집기가 같은 파일을 읽다가 JSON 파싱 오류로 끝납니다. 제작 화면에서 별도로 05를 다시 요청하면 기존 배치 복구 절차에 도달할 수 있지만, 안내받은 버튼에서는 그 절차로 갈 수 없습니다.
- **고칠 방향** — 읽을 수 있는 배치가 통행 확인을 기다릴 때만 방 편집기로 보내고, 읽기 실패에는 제작 화면의 배치 복구 동작을 직접 연결해야 합니다. [staticRegistration.ts:421](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:421) · [Progress.tsx:590](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:590) · [roomEditor.ts:119](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/roomEditor.ts:119)

### 옛 보관본을 이전하면 기본 미리보기 프레임이 448픽셀에 고정된다

- **재현 순서** — 미리보기가 448×224 한 프레임이고 프레임 설정을 손댄 적이 없는 v1 방을 엽니다. 이번 수정 전 만들어져 `map-archive.json`이 없는 05 보관본에서 ‘등록 기록 이전’을 승인합니다. 새 미리보기 너비가 449픽셀이면 기존 `frameWidth: 448` 검증에서 막혀 교체 승인을 할 수 없습니다. 896픽셀이면 등록은 끝나지만 `asset.json`에는 너비 448, 프레임 1개가 남아 새 PNG의 절반만 한 프레임으로 지정됩니다.
- **고칠 방향** — PNG를 자동 인수할 근거와 프레임이 자동 설정이었는지 판단할 근거를 따로 확인해야 합니다. 기존 설정의 출처가 불확실하면 현재 값을 보여 주고 새 이미지 전체를 한 프레임으로 쓸지 앱에서 선택하게 해야 합니다. [registrationState.ts:381](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:381) · [staticRegistration.ts:357](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:357)

### ‘보관하고 다시 넣기’가 게임에서 자세 그림으로 쓰는 PNG까지 교체한다

- **재현 순서** — 게임의 `asset.json`에서 `map-preview`의 `keyPoses.file`을 사용자가 그린 `map-ground.png`로 지정합니다. 옛 출력의 출처를 확인할 수 없는 v1 등록 기록을 이전하면 이 PNG는 보존 대상으로 표시됩니다. 이어서 ‘게임 파일을 보관하고 다시 넣기’를 승인하면 같은 경로에 새 바닥 PNG가 설치됩니다. 자세 설정은 여전히 그 경로를 가리키므로 게임의 자세 그림도 바뀝니다.
- **고칠 방향** — 보존 파일을 교체 대상으로 올리기 전에 게임의 모든 `keyPoses.file` 참조를 확인해야 합니다. 같은 경로를 쓰고 있다면 사용자 그림을 새 경로에 보존하고 자세 참조도 함께 옮길 수 있게 해야 합니다. [staticRegistration.ts:286](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:286) · [registrationOutput.ts:93](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:93) · [registrationOutput.ts:193](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:193)

### ‘보관하고 다시 넣기’가 성공하면 등록 화면에서 보관본을 찾을 수 없다

- **재현 순서** — 게임에서 고친 바닥 PNG를 옛 등록 기록 이전 때 보존하고, ‘게임 파일을 보관하고 다시 넣기’를 승인합니다. 원본 바이트는 보관되지만 성공 응답에는 위치가 없고 ‘할 일’ 항목도 사라집니다. ‘원본 보관 폴더 열기’는 복구 중에만 나타납니다. 사용자는 등록 화면에서 어느 파일이 방금 보관한 바닥인지 확인하거나 열 수 없습니다.
- **고칠 방향** — 교체 결과에 원래 파일명과 보관 경로를 함께 반환하고, 완료 화면과 다시 연 등록 화면에서 해당 보관본을 열 수 있게 해야 합니다. [Progress.tsx:104](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:104) · [transfer.ts:315](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts:315) · [Progress.tsx:606](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:606)

## 확인한 것

| 지난 리뷰 | 같은 순서로 다시 확인한 결과 |
|---|---|
| P1-1 · 단계 폴더의 사용자 `map.json` | 05를 먼저 다시 만들어도 단계 파일을 확정 루트 출력으로 인수하지 않았습니다. 게임 파일 교체에는 별도 승인이 필요했습니다. |
| P1-2 · v1 작업 배치로 게시 | 작업 배치만 v1으로 되돌리자 실제 등록 호출이 게임 파일을 쓰기 전에 차단됐습니다. |
| P2-1 · v1 등록기로 설치한 v2 맵 | 05를 먼저 다시 만든 뒤에도 기록 이전과 필요한 교체 승인을 거쳐 등록 완료 상태에 도달했습니다. |
| P2-2 · 중단 중 새 바닥 PNG 편집 | 편집본을 보관하고 이번 등록을 취소할 수 있었습니다. 직전 등록 기록이 복구됐고 편집한 PNG도 남았습니다. |
| P2-3 · 게임 바닥 편집과 독립적인 JSON 수정 | `seed` 변경만 게시됐습니다. 게임에서 고친 바닥 PNG와 마지막 설치 해시가 유지됐고 ‘할 일’도 남지 않았습니다. |

대상 커밋의 맵 등록 단위 시험을 실제 게임 자료와 메모리 파일시스템으로 실행해 **30통과·0실패·0건너뜀**, 별도 등록·편집기 재현은 **5통과·0실패·0건너뜀**을 확인했습니다. Python 보관·배치 탐색은 파일 I/O를 메모리로 대체해 수정 전후의 세 경우를 대조했습니다. `git diff --check`는 통과했습니다. 전체 시험과 Electron E2E는 실행하지 않아 화면 동선은 버튼 연결 코드와 실제 등록·편집기 함수 호출로 확인했습니다. 요청에서 제외한 지난 P1-3은 집계하지 않았고 파일은 수정하지 않았습니다.