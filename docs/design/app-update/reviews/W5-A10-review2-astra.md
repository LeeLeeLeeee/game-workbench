P1 0건, P2 3건, P3 0건

위 건수는 **새 발견**입니다. 지난 7건은 원래 재현 경로에서 수정된 것으로 판정했습니다. 이 중 화면 버튼 2개의 연결은 코드로 확인했습니다.

### 지난 리뷰 7건

| 항목 | 결과 | 확인 방법 |
|---|---|---|
| P1-1. 중단 뒤 새 바닥과 예전 배치를 함께 등록 | 수정 | 방 출력 세 파일을 각각 교체하기 직전에 오류를 냈습니다. 세 경우 모두 할 일에서 등록을 거부했고, 게임에 설치된 파일의 해시는 그대로였습니다. 편집기에서 다시 넣으면 복구됐습니다. |
| P1-2. 확인 대기 재료를 쓴 방 등록 | 수정 | 최초 요청에 없던 확인 대기 벽을 칠하자 편집기가 등록을 막았습니다. 방 출력이 완성된 뒤 타일셋을 확인 대기로 돌리자 할 일의 등록도 막혔습니다. 게임 파일과 등록 기록 모두 그대로였습니다. |
| P2-1. 바닥 그림과 등록 기록의 재료 버전 불일치 | 편집기 경로 수정 | 게임 폴더의 타일 색만 바꾸고 편집기에서 다시 넣자 바닥에 새 색이 반영됐습니다. 교체 승인 대기 중 타일을 또 바꾸자 이전 승인이 거부됐고, 새 승인으로 등록됐습니다. 할 일에서 중단된 등록을 재개하는 경우는 아래 새 발견 1번입니다. |
| P2-2. 벽 세트를 10조각에서 6조각으로 줄이면 교차점이 사라짐 | 수정 | 10조각 세트로 만든 십자 벽을 6조각 세트로 바꾸고, 벽을 다시 칠하지 않은 채 등록했습니다. 가운데를 포함한 5칸 모두 그려졌고 가운데 통행값은 `#`였습니다. |
| P2-3. 옛 방을 수동으로 다시 넣어도 재료 추적이 시작되지 않음 | 수정 | 비교 기록이 없는 v2 방의 타일을 바꾸고 배치 수정 없이 다시 넣었습니다. 바닥이 다시 그려지고 재료 해시가 기록됐으며, 그다음 타일 변경은 방에 표시됐습니다. |
| P2-4. 할 일의 기본 버튼이 해당 방을 열지 않음 | 코드상 수정 | 선택한 방 이름이 기본 버튼에서 방 편집기로 전달되는 것을 확인했습니다. 해당 방을 다시 넣고 그 방의 알림만 사라지는 화면 시험도 추가돼 있습니다. Electron 화면 시험은 실행하지 않았습니다. |
| P2-5. 다른 창에서 저장한 뒤 ‘최신 방 다시 읽기’ 버튼이 없음 | 로직 수정·버튼 연결 확인 | 둘째 창의 배치를 저장한 뒤 첫 창의 등록이 충돌로 거부되고, 다시 읽으면 둘째 창의 배치가 열리는 것까지 실행했습니다. 충돌 메시지 옆 버튼이 이 동작을 호출하는 것은 코드로 확인했습니다. |

### 새 발견 3건

**1. P2 · 할 일에서 등록을 재개하면 예전 바닥에 새 타일 해시가 기록됩니다.** [ipc.ts:105](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/main/maker/ipc.ts:105) · [staticRegistration.ts:324](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/main/assets/staticRegistration.ts:324)

- **재현 순서**　새 방의 출력 세 파일이 완성된 직후, 첫 게임 등록 직전에 중단합니다. 게임 폴더의 `tiles.png` 색을 바꾼 뒤 **할 일 → 게임에 넣기**를 누릅니다. 등록은 성공하지만 `map-ground.png`와 `map.json.materialRevisions`는 이전 버전이고, `registered-v2.json`의 `roomMaterials`에는 새 해시가 들어갑니다. 방을 다시 열어도 재료 변경 알림이 없습니다. 두 비교 기록이 모두 있는 상태에서 재현했습니다.
- **고칠 방향**　공용 등록 함수가 게임 파일을 쓰기 직전에 출력에 저장된 재료 해시와 현재 해시를 대조해야 합니다. 다르면 방을 다시 그리도록 하고, 등록 기록에는 실제 그림에 사용한 해시를 저장합니다.

**2. P2 · 타일 PNG가 없으면 옛 방의 등록 기록 이전이 막혀 편집기를 열 수 없습니다.** [RoomEditor.tsx:104](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/renderer/assets/maker/RoomEditor.tsx:104) · [ipc.ts:104](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/main/maker/ipc.ts:104) · [staticRegistration.ts:410](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/main/assets/staticRegistration.ts:410)

- **재현 순서**　v1 등록 방을 열어 기록 이전 승인을 띄웁니다. 제작 폴더가 없는 등록 타일셋에서 `tiles.png`를 제거한 뒤 승인하면, 재료를 다시 완성하라는 오류가 나오고 `registered-v2.json`이 생기지 않습니다. 편집기로 들어가 다른 타일셋을 고를 수도 없습니다. 같은 승인값으로 하위 등록 함수 `registerMake`를 직접 실행하면 이전에 성공했고, 기존 게임 파일은 바이트 단위로 일치했습니다.
- **고칠 방향**　등록 잠금 안에서 기록 이전과 새 방 출력 설치를 구분합니다. 기록 이전에서는 승인값과 인수할 파일의 해시를 검증하고, 재료 완성 검사는 방 출력을 설치할 때 적용합니다.

**3. P2 · 방을 다시 넣으면 손질해 둔 벽 조각이 작업본과 게임 양쪽에서 바뀝니다.** [roomWalls.ts:72](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/shared/maker/roomWalls.ts:72) · [roomEditor.ts:785](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/main/maker/roomEditor.ts:785) · [roomEditor.ts:803](/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/a10r2/app/src/main/maker/roomEditor.ts:803)

- **재현 순서**　6조각 벽 세트로 `(7, 7)`에 독립된 높은 벽을 놓고, 유효한 조각 `0`을 지정해 저장합니다. `placement.json`에 `0`이 남은 것을 확인한 뒤 벽 세트와 이웃 칸을 그대로 두고 게임에 넣습니다. 작업본 `placement.json`과 설치된 `map.json` 모두 조각 `3`으로 바뀝니다. 작업본을 덮어쓰는 시점은 게임 파일 교체 승인보다 앞섭니다.
- **고칠 방향**　벽 세트나 이웃 연결이 달라져 조각을 다시 골라야 하는 칸만 계산합니다. 같은 세트와 배치에서 여전히 유효한 조각 번호는 보존합니다.

### 검증 범위

- 등록·복구 시험 **31개 중 29개 실행, 26개 통과, 3개 실패, 2개 건너뜀**. 실패 3개는 위 새 발견을 각각 재현한 경우입니다. 건너뛴 2개는 Electron 화면 시험입니다. `npm run typecheck --prefix app`은 통과했습니다.
- 새 방은 기본 생성 시 벽이 비었습니다. 둘레 벽 이어받기를 선택하면 원래 출구 자리는 벽으로 메워지고, 출구가 아니었던 빈칸은 유지됐습니다. 생성 전후로 원본 방과 비교용 제3의 방의 파일 해시가 일치했고, 손질한 `.import`와 메모 파일도 보존됐습니다. 다른 방을 가리키는 심볼릭 링크를 통한 쓰기는 거부됐습니다.
- 게임 파일 쓰기는 메모리 파일시스템에서 실행했습니다. 중단은 실제 프로세스 종료 대신 파일 교체·등록 직전 오류로 재현했습니다. 스냅샷 파일은 수정하지 않았습니다.