P1 1건, P2 5건, P3 0건

첫 줄은 **이번 수정에서 새로 생긴 결함**만 센 결과입니다. 지난 12건은 10건 해결, 2건 부분 해결입니다. 일지가 온전하고 한 프로세스만 교체하면, 두 폴더 이동 사이에서 앱이 종료돼도 다음 조회가 옛 판을 복원했습니다.

## 신규 결함

| 등급 | 항목 | 근거 |
|---|---|---|
| **P1** | **상태 조회만으로 복구 코드가 게임 밖의 파일을 옮기거나 삭제할 수 있음** | 일지의 `staging`과 `backup`은 문자열 접두어로 검사합니다. 실제 폴더인지 확인하는 범위는 `addons`와 `.workbench/addon-backups`까지입니다. 일지가 가리키는 경로의 중간에 링크가 있으면 `renameSync`가 게임 밖의 원본 폴더를 옮기거나 `rmSync`가 외부 디렉터리를 재귀 삭제할 수 있습니다. 정상 교체를 시작할 때 검사하는 세 상위 폴더와는 별개의 복구 경로입니다. 코드로 확인했습니다. [playAddon.ts:124](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:124) |
| **P2** | **옛 판을 옮긴 뒤 일지가 깨지면 실행 애드온이 사라진 상태에서 복구가 멈춤** | JSON이 잘리면 조회할 때마다 `SyntaxError`가 나고, 옛 판과 새 판은 각각 보관 폴더와 임시 폴더에 남습니다. JSON은 읽히지만 `backup` 필드가 빠졌거나 해당 경로에 보관본이 없으면 결과가 더 나쁩니다. 다음 조회가 완성된 임시본과 일지를 지우고 `installed: false`를 반환했습니다. 두 경우 모두 실제 옛 판은 보관 폴더에 남았지만 `addons/workbench_play`는 없었습니다. [playAddon.ts:121](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:121) |
| **P2** | **실행 폴더가 다시 생기면 불완전한 애드온을 그대로 남김** | 옛 판을 옮긴 직후 `addons/workbench_play`에 게임 전용 파일 하나만 있는 상태에서 조회했습니다. 복구 코드는 실행 경로가 존재한다는 이유로 옛 판을 복원하지 않고 임시본과 일지를 지웠습니다. 실행 폴더에는 그 파일 하나만 남았습니다. 정상 교체 경로도 일지를 먼저 지우므로, 새 판을 넣은 직후 `room_preview.gd`가 누락되면 최종 검사는 실패를 반환하지만 불완전한 설치는 그대로입니다. [복구 판정](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:132) · [최종 검사](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:203) |
| **P2** | **게임에만 있는 파일은 임시 복사 뒤 저장하면 실행본에서 최신 내용이 빠짐** | 게임 전용 `extra.gd`를 임시 폴더에 복사한 뒤 `v1`에서 `v2`로 저장했습니다. 교체는 성공했고 실행본에는 `v1`, 보관본에만 `v2`가 남았습니다. 같은 시점에 새로 만든 파일은 실행본에서 빠졌고, 삭제한 파일은 실행본에 다시 생겼습니다. 승인 토큰과 최종 검사가 모두 앱 배포 파일만 보기 때문입니다. [토큰 대상](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:150) · [게임 파일 복사](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:185) |
| **P2** | **다른 앱 프로세스의 조회가 진행 중인 교체의 임시본과 일지를 삭제함** | 두 프로세스의 파일 접근 순서를 모의했습니다. 두 번째 프로세스가 실행 폴더의 존재를 확인한 직후 첫 번째 프로세스가 옛 판을 옮기면, 두 번째 프로세스는 복원을 건너뛰고 임시본과 일지를 지웁니다. 첫 번째 프로세스는 새 판을 넣을 수 없고 다음 조회도 복구할 일지를 찾지 못합니다. 옛 판은 보관 폴더에만 남았습니다. [조회 시 복구](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:132) · [두 폴더 이동](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:199) |
| **P2** | **게임 경로 검사에 실패한 뒤에도 그 위치에 파일을 씀** | 옛 판을 보관한 상태에서 `project.godot`를 제거하고 교체를 호출했습니다. `checkGame`은 거부했지만 예외 처리에서 곧바로 복구를 실행했습니다. 호출은 실패를 반환하면서 프로젝트 파일이 없는 경로에 옛 애드온을 옮겨 놓고 임시본과 일지를 지웠습니다. 상태 조회도 `checkGame` 없이 같은 복구를 실행합니다. [조회 진입점](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:141) · [실패 처리](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6badd2/app/src/main/gym/playAddon.ts:209) |

## 지난 12건 재판정

| 항목 | 판정 | 원래 재현 조건에서 확인한 근거 |
|---|---|---|
| Astra 1 · P1 상위 폴더 링크 | 해결 | 일지가 없는 원래 조건에서 `addons`, `.workbench`, `addon-backups` 중 하나가 링크이면 `gameDir`가 해당 경로에서 교체를 중단합니다. 신규 P1은 일지를 읽은 뒤 그 아래 경로를 처리할 때 발생합니다. |
| Astra 2 · P1 복사 실패로 두 판 혼재 | 해결 | 새 `room_preview.gd` 복사에 `ENOSPC`를 주자 실패를 반환했습니다. 실행 중인 `map.gd`는 옛 판이었고 원래 없던 `assets.gd`도 생기지 않았습니다. 새 폴더 이동에 `EBUSY`를 준 경우에도 옛 판이 복원됐습니다. |
| Astra 3 · P1 경고 후 게임 수정 덮어쓰기 | **부분 해결** | 경고를 본 뒤 또는 임시 복사 중 `combat.gd`를 저장하면 교체를 중단합니다. 다만 **마지막 토큰 검사 뒤 옛 폴더를 옮기기 직전**에 저장하면 경고 없이 성공했습니다. 마지막 저장분은 보관본에 남아 양쪽에서 사라지던 문제는 풀렸지만, 실행본에는 앱 파일이 들어갑니다. |
| Astra 4 · P2 Git 없는 앱에서 옛 `combat.gd` 누락 | 해결 | 실제 `86c279b`의 `combat.gd`만 넣자 내장 해시 목록으로 `old: ['combat.gd']`, `edited: []`를 반환했습니다. 판정에 Git을 사용하지 않았습니다. |
| Astra 5 · P2 API 줄 끝 주석 | 해결 | `const LIGHT_API := 2 # game`인 `map.gd`는 `edited`에만 들어갔습니다. 방 넣기도 같은 `addonApi` 판독 함수를 사용합니다. |
| Astra 6 · P2 같은 밀리초에 보관본 덮어쓰기 | 해결 | 시각을 고정하고 서로 다른 `map.gd`로 두 번 교체했습니다. 보관 경로가 달랐고 각 경로에서 첫 번째와 두 번째 원문을 각각 읽었습니다. |
| Astra 7 · P2 조회 오류를 파일 없음으로 처리 | 해결 | `combat.gd` 조회에 `EIO`를 한 번 주자 교체가 실패했고 옛 파일이 유지됐습니다. `look`은 `ENOENT`만 파일 없음으로 처리합니다. |
| Astra 8 · P2 누락 상태에서 자동 방 넣기 | **부분 해결** | 교체 응답의 `state.old`에 `room_preview.gd`가 있으면 자동 방 넣기는 **0회**였습니다. 다만 화면은 성공 응답 뒤 다시 조회하지 않습니다. 메인 프로세스의 최종 검사가 끝난 뒤 응답이 화면에 도착하기 전에 그 파일을 제거하자, 실제 조회 결과는 누락이었고 자동 방 넣기는 **1회**였습니다. |
| Astra 9 · P3 이동한 게임 경로 재생성 | 해결 | 일지가 없는 원래 조건에서 게임을 옮긴 뒤 호출하면 실패했고 예전 경로는 생기지 않았습니다. `project.godot`만 없는 경우도 쓰기 전에 중단했습니다. |
| Opus 1 · P2 보관 위치와 복원 안내 소실 | 해결 | 방 편집은 교체 안내를 머리 줄에 보존합니다. 연결 화면 02는 다시 열 때 보관 위치를 읽어 `workbench_play` 폴더 교체 방법과 Finder의 숨은 폴더 단축키를 표시합니다. 화면 코드와 해당 E2E 단언을 대조했습니다. |
| Opus 2 · P3 Git 없는 먹물 서고에서 수정 파일 오표시 | 해결 | 먹물 서고 원본 파일을 메모리로 복사해 읽었습니다. `map.gd`, `room_preview.gd`, `README.md`가 옛 판이었고 게임에서 고친 파일은 0개였습니다. |
| Opus 3 · P3 연결 화면에서 옛 판의 제약 누락 | 해결 | 원래 조건인 옛 `map.gd`에서는 방 밝기와 빛 내는 프롭을 그릴 수 없어 해당 방을 넣을 수 있다고 안내하던 문제가 풀렸습니다. 화면에는 **그런 방을 게임에 넣을 수 없다**고 표시하며 `.gd` 파일이 `README.md`보다 먼저 나옵니다. |

## 중단 시점별 다음 조회 결과

| 중단 시점 | 일지가 온전하고 다른 프로세스가 개입하지 않았을 때 |
|---|---|
| 새 판 복사 중 또는 완성 후, 일지 게시 전 | 옛 판이 계속 실행됩니다. 다음 조회 후에도 숨은 임시 폴더가 남습니다. 이미 만든 빈 보관 폴더나 쓰던 일지 임시 파일도 남을 수 있습니다. |
| 일지 게시 후, 옛 판 이동 전 | 옛 판을 유지하고 새 임시본·빈 보관 폴더·일지를 정리했습니다. |
| 옛 판 이동 후, 새 판 이동 전 | 보관한 옛 판을 실행 경로로 복원하고 임시본과 일지를 정리했습니다. 복원 도중 다시 중단한 네 지점에서도 재조회 후 옛 판이 남았습니다. |
| 새 판 이동 후, 일지 삭제 전 | 실행 경로의 새 판과 보관 폴더의 옛 판을 유지하고 일지만 지웠습니다. |
| 일지 삭제 후 | 다음 조회에서 새 판과 옛 보관본을 그대로 유지했습니다. |
| 기존 애드온이 없는 최초 설치 | 새 판 이동 전 중단하면 미설치로 돌아갔고, 이동 후 중단하면 설치를 유지했습니다. |

`FIX-DIFF.patch`는 `7140e71..0188766`의 실제 Git diff와 SHA-256이 일치했습니다. 중단·오류 시험은 스냅샷의 실제 함수를 메모리 파일시스템에서 실행했습니다. 프로세스 간 접근 순서와 UI 콜백은 모의했고, Electron·Godot 전체 실행과 전원 차단에 따른 디스크 기록 순서는 검증하지 않았습니다. 스냅샷과 게임 파일은 수정하지 않았습니다.