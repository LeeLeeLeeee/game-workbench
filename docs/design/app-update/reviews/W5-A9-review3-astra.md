P1 2건, P2 2건, P3 1건

지난 P1 세 건과 P2-1·2·4는 원래 재현 순서에서 모두 막혔습니다. 이번 변경으로 작업 내용이 사라지는 경로는 두 곳입니다. 줄 번호는 `062f97a` 기준입니다.

### P1-1. 두 창에서 서로 다른 출구를 남기면 초안 복구가 두 출구를 모두 지운다

**위치** [RoomEditor.tsx:201](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:201) · [roomEditor.ts:497](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:497) · [roomEditor.ts:589](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:589)

**재현 순서** ① `(2,2)`에 `north`와 `east`가 함께 있는 옛 방을 두 창에서 엽니다. ② 첫 창에서 `north`를 골라 ‘선택한 출구 남기기’를 누르고 자동 저장이 끝날 때까지 기다립니다. ③ 둘째 창에서 `east`를 남긴 뒤 저장 충돌이 뜨면 ‘작업 초안 복구’를 누릅니다. 복구는 두 창의 선택을 각각 상대 출구를 지우라는 편집으로 합칩니다. 작업 파일에는 출구가 **0개** 남고 초안도 삭제됩니다. 어느 창의 선택을 살릴지 묻는 화면은 뜨지 않습니다.

**고칠 방향** 중복을 정리한 칸에서는 각 창이 **남긴 출구**를 비교하세요. 선택이 다르면 두 출구를 보여 주고, 사용자가 하나를 고를 때까지 초안을 보존해야 합니다.

### P1-2. 등록 직후 지형을 칠하면 옛 방에서 먼저 칠한 칸이 다음 맵 제작 때 사라진다

**위치** [roomEditor.ts:663](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:663) · [roomIpc.ts:15](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomIpc.ts:15) · [room.ts:77](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/room.ts:77)

**재현 순서** ① 통행 확인을 마친 미등록 방을 엽니다. `version: 2`인 옛 작업 파일에 지형 수정 목록(`terrainEdits`)이 없고, 02단계 바닥에서 `(1,0)`만 용암으로 고친 상태입니다. ② 그대로 게임에 넣은 뒤 `(2,0)`도 용암으로 칠합니다. 화면에는 두 칸 모두 용암이지만, 등록 직후 다시 읽을 때 옛 지형을 복구하는 함수를 빠뜨려 수정 목록에는 `(2,0)`만 저장됩니다. ③ 저장된 목록으로 맵 제작의 지형 계산을 실행했습니다. `c99ebec`에서는 두 칸 모두 용암이었고, `062f97a`에서는 **`(1,0)`이 바닥으로 돌아갔습니다.**

**고칠 방향** 등록 직후에도 일반 ‘방 열기’와 같은 절차로 옛 지형을 복구하세요. 다시 읽은 작업본과 다음 자동 저장에 기존 수정 칸이 모두 남아야 합니다.

### P2-1. 앱에서 만들어 등록한 문틀 프롭을 새 출구에 지정할 수 없다

**위치** [roomResources.ts:105](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts:105) · [RoomPlacementPanel.tsx:138](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomPlacementPanel.tsx:138) · [prop.py:45](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/tools/make/prop.py:45)

**재현 순서** ① 앱에서 한 칸 크기(`1×1`)의 문틀 그림을 프롭으로 만들어 등록합니다. ② 방에서 새 출구의 ‘닫힌 문틀’이나 ‘열린 문틀’을 고릅니다. 목록은 `prop.json`에 `exitFrame: true`가 있는 프롭만 받는데, 앱의 프롭 제작 과정에는 이 표시를 지정하거나 저장하는 단계가 없습니다. 따로 표시된 프롭이 없는 게임에서는 두 목록이 모두 비활성화되고 ‘등록한 문틀 프롭이 없습니다’가 뜹니다.

**고칠 방향** 등록한 `1×1` 프롭을 앱 안에서 문틀로 지정할 수 있게 하세요. 이미 만든 프롭에도 같은 선택을 제공하면 그림을 다시 만들 필요가 없습니다.

### P2-2. 게임에 넣는 순간 작업본의 되돌리기 기록이 사라진다

**위치** [RoomEditor.tsx:102](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:102) · [RoomEditor.tsx:162](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:162) · [RoomEditor.tsx:991](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:991)

**재현 순서** ① 미등록 방에서 통행을 확인하고 벽을 여러 칸 끌어 칠합니다. ② 자동 저장이 끝나고 ‘되돌리기’가 켜진 상태에서 ‘게임에 넣기’ → ‘확인하고 넣기’를 누릅니다. ③ 외부 편집이 없고 다시 읽은 배치가 같아도 편집 화면이 새로 생성되면서 기록이 비워집니다. 방금 칠한 벽을 작업본에서 되돌리려면 직접 지워야 합니다.

**고칠 방향** 등록 뒤 최신 작업본을 읽되, 배치가 같으면 되돌리기·다시 하기 기록을 유지하세요. 외부에서 배치가 바뀐 경우에만 기존 기록을 무효화하면 됩니다.

### P3-1. 배치를 그대로 등록해도 Godot 장면을 다시 만들라고 한다

**위치** [RoomEditor.tsx:144](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:144) · [RoomEditor.tsx:655](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:655) · [roomEditor.ts:47](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:47)

**재현 순서** ① 통행을 확인하고 출구를 놓은 방의 Godot 장면을 만듭니다. ② 아무것도 편집하지 않고 게임에 넣습니다. ③ 등록 전후의 배치는 같지만 등록 결과 파일이 바뀌면서 방의 버전값도 달라집니다. 등록 직후 화면에 ‘배치가 바뀌었습니다. Godot 장면을 다시 만드세요.’가 뜹니다. 기존 장면은 그대로 열 수 있습니다.

**고칠 방향** 장면을 다시 만들라는 안내는 장면 생성에 쓰는 배치나 재료가 달라졌을 때 표시하세요.

### 확인한 것

- **지난 P1 세 건** — 등록 도중 프롭을 `x=2`에서 `x=5`로 외부 편집한 뒤 앱에서 `x=6`에 프롭을 추가하자 작업본에는 `5, 6`, 등록본에는 `2`가 남았습니다. 중복 출구가 있는 옛 방은 한 창에서 열어 하나를 골라 저장할 수 있었습니다. A의 `05-map`이 B 방을 가리키는 경우 Python `--wall` 명령은 쓰기 전에 종료했습니다.
- **지난 P2-1·2·4** — 마지막 프롭을 끌다가 Delete 또는 Cmd+Z를 누르고 마우스를 놓아도 남은 프롭의 좌표는 그대로였습니다. ‘새 방 만들기’ 양식에서는 Delete·Backspace·Cmd+Z가 원래 방을 바꾸지 않았습니다. 옛 방에서 프롭을 지우고 다시 열면 ‘지형’과 ‘통행’ 모두 지운 프롭이 그려진 등록 미리보기를 사용하지 않습니다.
- **게임에 넣기 전 확인** — 첫 클릭은 확인 창만 엽니다. 창에는 재등록 제한, 출구 수 또는 강조된 ‘출구 없음’, 캐릭터 꼬리표, 벽 칸 수가 표시됩니다. 취소하면 편집을 계속할 수 있고 ‘확인하고 넣기’에서만 등록을 호출하는 것을 코드에서 확인했습니다.
- **검증 범위** — 지난 재현 여섯 건의 메모리 검사 결과는 **통과 6·실패 0·건너뜀 0**입니다. Node·Web TypeScript 진단은 각각 0건이었고 `git diff --check`도 통과했습니다. 파일은 수정하지 않았습니다. 전체 단위 시험과 Electron·Godot 실구동은 실행하지 않았습니다.