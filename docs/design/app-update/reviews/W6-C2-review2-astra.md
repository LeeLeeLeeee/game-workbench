P1 1건, P2 6건, P3 1건

지난 리뷰의 7건은 `397d302`에서 **원래 재현 조건을 기준으로 모두 해결**됐습니다. 새로 발견한 P1은 앱을 여는 것만으로 등록된 캐릭터의 게임 파일이 삭제되는 경로입니다.

### 지난 항목 판정

| 지난 항목 | 판정 | 원래 재현에서 확인한 결과 |
|---|---|---|
| P2 · 합성 PNG가 같은 다른 팔·편집본을 복원 | 해결 | `wick_hero` 자료에서 합성 PNG를 그대로 두고 팔 PNG만 바꾸자 해당 시도가 복원 후보에서 제외됐습니다. 편집본만 바꾼 경우도 제외됐습니다. |
| P2 · 현재 기준 그림·관절과 다른 부위를 `done`으로 복원 | 해결 | `base.png`와 `fit.json`이 달라지면 복원을 막습니다. 일치할 때는 보관한 입력 해시를 복원된 단계의 `inputs`에 남깁니다. |
| P2 · 폴더 교체 도중 종료하면 마지막 단계가 사라짐 | 해결 | 원본을 옮긴 직후와 복원본을 제자리에 놓은 직후에 각각 중단했습니다. 다른 파일 변경 없이 복구하면 두 경우 모두 제작 폴더·상태·보관본이 맞았습니다. |
| P2 · 원본을 옮기기 직전의 Aseprite 저장분 유실 | 해결 | 옮기기 직전에 저장한 내용까지 실제 원본 폴더와 함께 `_attempt-N`에 남았습니다. |
| P2 · 새 이름 복사 후 다시 자르면 옛 이름의 편집본 생성 | 해결 | `wick_hero` 복사본의 뼈대, 현재·보관 리그, 편집본 이름이 바뀌었고 뼈대를 참조한 입력 해시도 갱신됐습니다. 다시 자르기가 출력 이름을 정할 때 읽는 값까지 확인했습니다. |
| P2 · 중단된 최초 등록이 차지한 이름으로 복사 가능 | 해결 | 대상 제작 폴더와 게임 폴더가 모두 없어도 등록 일지가 남아 있으면 잠금 안에서 복사를 거부했습니다. |
| P3 · 복사 도중 종료하면 미완성 임시 폴더가 남음 | 해결 | 새 복사 경로에서는 작업 일지를 먼저 씁니다. 중단 뒤 시작 복구를 실행하자 미완성 복사본이 정리됐습니다. |

### 새 발견

1. **P1 · 시작 복구가 등록된 캐릭터의 게임 폴더를 삭제합니다.** [characterEditTransaction.ts:162][tx162] · [characterEditTransaction.ts:175][tx175]  
   **재현** 게임이 허용하는 `characterDir` 값을 `.workbench/character-edits`로 지정하고 `hero`를 등록합니다. 앱을 다시 열면 복구기가 `hero`를 중단된 작업으로 취급합니다. 등록된 게임 폴더에는 작업용 `journal`이 없으므로 `asset.json`과 `walk.png`를 포함한 폴더 전체를 재귀 삭제합니다.  
   **고칠 방향** 복구기가 만든 작업임을 확인한 폴더만 정리하세요. 등록 경로와 작업 경로가 겹치거나 작업 소유권을 확인할 수 없으면 기존 파일을 보존해야 합니다.

2. **P2 · 복구가 보존한 Aseprite 저장분을 다음 ‘다시 요청’이 덮어씁니다.** [characterEditTransaction.ts:116][tx116] · [status.py:250][py250]  
   **재현** 2차 작업 중 되돌리기를 시작하고 복원본이 제자리에 놓인 직후 중단합니다. 그 복원본을 Aseprite에서 저장하고 기준 입력도 바꾼 뒤 복구하면, 원래 2차 작업이 현재 폴더로 돌아오고 방금 저장한 복원본은 `_attempt-2`에 남습니다. 상태의 시도 번호도 여전히 2입니다. 여기서 ‘다시 요청’을 누르면 현재 편집본이 같은 `_attempt-2`에 들어가 방금 보존한 파일을 덮어씁니다.  
   **고칠 방향** 취소 과정에서 건져 낸 작업에는 다음 시도가 재사용하지 않을 보관 경로를 배정하세요. 보관 대상에 같은 파일이 이미 있으면 덮어쓰기 전에 멈춰야 합니다.

3. **P2 · 복원본을 제자리에 놓은 뒤 편집본이 바뀌어도 등록 당시 상태로 복구했다고 처리합니다.** [characterRegistration.ts:165][cr165] · [characterEditTransaction.ts:99][tx99]  
   **재현** `04-touch` 복원본을 제자리에 놓은 직후 중단하고, 그 폴더의 `base.aseprite`만 수정한 뒤 복구합니다. 기준 입력과 `status.json`이 그대로라서 복구는 `done`을 기록합니다. 편집본은 이미 등록 당시 파일과 다릅니다. 이 시점에 게임 파일은 그대로지만 이후 재등록 대상은 달라졌습니다.  
   **고칠 방향** 복원할 출력 파일의 해시를 일지에 남기고 `done`을 쓰기 직전에 다시 대조하세요. 달라진 편집본은 별도로 보존하고 충돌한 파일을 표시하세요.

4. **P2 · 상태 파일 교체 뒤 한 번의 `heartbeat`만 있어도 중단 복구가 반복해서 실패합니다.** [characterEditTransaction.ts:96][tx96] · [characterEditTransaction.ts:122][tx122]  
   **재현** `status.next`를 `status.json`으로 옮긴 직후, `previous`의 보관본을 옮기기 전에 중단합니다. `status.py heartbeat`가 `updatedAt`을 갱신하면 상태 파일의 해시가 달라집니다. 복구기는 상태 교체가 아직 안 됐다고 판단해 이미 옮긴 `status.next`를 찾습니다. 재시도해도 같은 오류가 나고 원본과 이전 시도들은 `previous`에 남습니다.  
   **고칠 방향** 상태 교체의 완료 여부를 `status.json` 전체 해시만으로 판정하지 마세요. 교체가 끝난 경우에는 이후 상태 갱신을 보존하면서 남은 보관 작업을 마칠 수 있어야 합니다.

5. **P2 · `kind`를 생략한 기존 캐릭터는 새로 보관한 시도도 되돌릴 수 없습니다.** [status.py:242][py242] · [characterRegistration.ts:65][cr65]  
   **재현** `spec.json`에 `kind`가 없는 유효한 캐릭터에서 단계의 `inputs`를 채운 채 ‘다시 요청’을 실행합니다. 제작 절차는 이 에셋을 캐릭터로 처리하지만, 보관 코드는 `kind`가 명시된 경우에만 `_attempt-character-inputs.json`을 씁니다. 나중에 되돌리면 등록 당시 파일이 모두 같아도 입력 기록이 없다는 이유로 거부합니다.  
   **고칠 방향** 보관할 때도 제작 절차와 같은 기본값인 `spec.get("kind", "character")`를 사용하세요.

6. **P2 · 등록된 키 포즈 PNG가 빠진 보관본도 복원 후보가 됩니다.** [characterRegistration.ts:46][cr46] · [staticRegistration.ts:278][sr278]  
   **재현** `기준그림` 동작의 `keyPoses.file`을 `04-touch/poses/idle.png`로 지정해 등록합니다. 보관본에서 이 PNG만 지우고 되돌리면 후보 검사를 통과합니다. 검사가 등록 기록의 `reference` 파일을 제외하기 때문에 게임 쪽 PNG는 남지만 현재 제작 폴더에서는 등록 당시 포즈가 사라집니다.  
   **고칠 방향** 교체할 단계 폴더 안에 원본이 있는 활성 `reference` 파일은 등록 해시와 대조하거나 복원 과정에서 보존하세요.

7. **P2 · 상위 단계의 Aseprite 손질이 PNG에 반영되지 않았어도 부위를 `done`으로 복원합니다.** [characterRegistration.ts:65][cr65] · [status.py:709][py709]  
   **재현** `04-touch/base.aseprite`만 수정해 저장하고 PNG는 다시 내보내지 않습니다. `base.png`, `fit.json`, `skeleton.json`의 해시는 그대로여서 앱은 `06-parts` 복원을 허용합니다. 같은 상태에서 `status.py prepare`를 실행하면 `touch.json`과 편집본의 해시가 달라 입력 변경으로 중단합니다.  
   **고칠 방향** 부위 복원 전과 중단 복구를 마치기 전에 `prepare`와 같은 기준으로 편집본이 마지막 PNG 내보내기 이후 바뀌었는지 확인하세요.

8. **P3 · 실패했던 과거 시도의 깨진 `rig.json` 하나가 정상 캐릭터의 새 이름 복사를 막습니다.** [characterRegistration.ts:249][cr249]  
   **재현** 현재 뼈대와 리그는 정상이고 `06-parts/_attempt-1/rig.json`만 잘린 JSON인 캐릭터를 복사합니다. 이름을 바꾸는 코드가 모든 보관 리그를 파싱하다 예외를 내므로 새 제작본이 만들어지지 않습니다.  
   **고칠 방향** 현재 제작에 필요한 파일은 검증하되, 읽을 수 없는 과거 시도는 원래 바이트로 복사하고 해당 시도만 복원 불가로 표시하세요.

**실행한 시험은 서로 다른 20건입니다.** TypeScript 16건과 Python 4건을 메모리 파일시스템 또는 파일 입출력 대역에서 실행했습니다. 실제 `wick_hero` 자료는 읽기 전용으로 사용했습니다. 중단은 파일 이동 사이에 오류를 주입해 재현했고, Electron 강제 종료와 Aseprite 재자르기 자체는 실행하지 않았습니다. 파일은 수정하지 않았습니다.

[tx162]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterEditTransaction.ts:162
[tx175]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterEditTransaction.ts:175
[tx116]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterEditTransaction.ts:116
[py250]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/tools/make/status.py:250
[cr165]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterRegistration.ts:165
[tx99]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterEditTransaction.ts:99
[tx96]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterEditTransaction.ts:96
[tx122]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterEditTransaction.ts:122
[py242]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/tools/make/status.py:242
[cr65]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterRegistration.ts:65
[cr46]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterRegistration.ts:46
[sr278]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/assets/staticRegistration.ts:278
[py709]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/tools/make/status.py:709
[cr249]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c5/app/src/main/maker/characterRegistration.ts:249