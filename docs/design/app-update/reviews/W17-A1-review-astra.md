P1 1건, P2 3건, P3 3건

## P1

**1. 새 맵의 가로 칸을 32에서 128로 늘리면 칠한 칸이 사라집니다.** 32×24 맵에서 `(25, 2)`에 벽을 칠하고, 가로 칸의 `32`를 선택한 뒤 `128`을 한 글자씩 입력합니다. 중간값 `12`가 유효한 너비여서 화면이 범위 밖의 벽을 지운 초안으로 덮어씁니다. 마지막 `8`을 입력하고 [만들기 시작]을 눌러도 벽은 돌아오지 않습니다. 크기 입력을 마칠 때까지 원래 칸을 보관하고, 확정한 크기로 한 번만 잘라야 합니다. [NewAsset.tsx:243](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/home/NewAsset.tsx:243) · [KindSettings.tsx:193](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/home/KindSettings.tsx:193)

## P2

**2. [낙서 저장] 뒤 맵을 넓히면 같은 요청의 JSON과 PNG가 서로 다른 크기를 담습니다.** 32×24 맵에 벽을 칠해 [낙서 저장]을 누르고, 가로 칸의 증가 버튼으로 33을 만든 뒤 추가로 칠하지 않고 제작을 시작합니다. 잘린 칸이 없어 새 판은 저장되지 않습니다. 요청에 복사한 `doodle.json`은 32×24이고 `layout-ref.png`는 33×24 격자로 만들어집니다. 02·05 검토 화면은 JSON 크기가 맵과 다르면 낙서를 숨깁니다. 요청 저장 전에 현재 크기와 저장한 판을 비교하고, 크기가 바뀌었으면 기존 칸을 보존한 새 판에서 두 첨부를 만들어야 합니다. [NewAsset.tsx:516](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/home/NewAsset.tsx:516) · [roomDoodle.ts:155](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomDoodle.ts:155) · [MapOutput.tsx:44](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/MapOutput.tsx:44)

**3. 01 다시 요청에서 낙서를 고친 뒤 기존 후보로 진행하면 저장 전 획을 잃습니다.** 후보를 고르는 화면에서 낙서에 한 획을 추가하고 [낙서 저장] 전에 ‘후보 1로 진행’을 누릅니다. 미저장 상태는 [다시 요청]만 막으므로 후보 확정은 통과합니다. 확정 직후 편집기가 닫히고 낙서가 잠깁니다. 후보 버튼과 숫자 단축키가 함께 쓰는 `pick`에서 미저장 상태를 확인하고, 편집을 계속하거나 수정분을 버리고 진행할 수 있게 해야 합니다. [Progress.tsx:345](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/Progress.tsx:345) · [Progress.tsx:1042](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/Progress.tsx:1042)

**4. 작은 맵에서는 [확대]를 누르면 오히려 칠할 칸이 작아집니다.** 8×8 맵을 96px 이상 표시할 공간에서 열면 [맞춤]은 한 칸을 12px로 그립니다. [확대]를 누르면 한 칸이 8px로 줄어 캔버스 너비가 96px에서 64px가 됩니다. 확대 배율은 현재 맞춤 배율보다 크게 정해야 합니다. [RoomDoodleCanvas.tsx:129](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/RoomDoodleCanvas.tsx:129)

## P3

**5. 생성 직전에 manifest가 이전 파일로 바뀌면 낙서 없이 01을 진행합니다.** 낙서가 있는 요청에서 `prepare`를 마친 뒤 `requests/manifest.json`만 낙서가 없던 이전 판으로 복원합니다. `gen.sh`가 호출하는 `room-doodle-ref`는 경로를 출력하지 않고 성공 코드 `0`을 반환합니다. 첨부 자체의 해시는 검사하지만, 현재 manifest가 이 요청에서 승인한 파일인지는 검사하지 않습니다. 첨부 유무를 판단하기 전에 현재 manifest의 SHA-256을 제작 상태 또는 유효한 다시 요청 결정에 기록한 값과 대조해야 합니다. [status.py:1101](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/status.py:1101) · [gen.sh:67](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/gen.sh:67)

**6. 낙서 없는 맵도 제작을 시작하면 `spec.json` 해시 불일치를 통과합니다.** 옆모습이나 탑다운 맵을 낙서 없이 시작하고 `spec.json`의 들여쓰기만 바꾸면 `spec_matches`가 참을 반환합니다. 같은 원본에 `roomDoodle: {"revision":0,"sha256":"bad"}`를 넣어도 통과합니다. 저장한 초안 참조를 예외로 허용하는 코드가 해당 필드를 통째로 빼고 나머지 JSON 값만 비교하기 때문입니다. 참조가 그대로면 기존 바이트 해시 검사를 유지하고, 참조가 바뀌었으면 실제 판 파일의 번호와 해시를 확인해야 합니다. 01 다시 요청에서 같은 판인지 판단할 때도 해시와 판 번호를 함께 비교해야 합니다. [status.py:194](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/status.py:194) · [usecases.ts:634](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/usecases.ts:634)

**7. 첨부 JSON의 `revision: true`가 1번 판 검사를 통과합니다.** manifest의 판 번호를 정수 `1`로 두고, `doodle.json`의 판 번호를 `true`로 바꾼 뒤 해당 바이트에 맞춰 해시와 경로를 갱신하면 `verified_room_doodle`이 PNG 경로를 반환합니다. Python에서 `True == 1`이어서 앱이 거부하는 판을 생성 도구는 받아들입니다. JSON 본문의 `version`과 `revision`도 정수형인지 먼저 검사해야 합니다. [status.py:187](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/status.py:187)

## 확인한 동작

- **직접 검사 10건 통과.** 저장한 벽 한 칸의 요청 첨부, 빈 낙서와 쿼터뷰의 첨부 생략, 변조한 판 파일 거부를 확인했습니다. 낙서 없는 예시 맵의 01·02·05 요청문은 기준 커밋과 각각 일치했습니다. 그림체 파일이 없는 예시에서 `gen.sh`의 첨부 순서는 낙서 → 지형 → 기존 후보였습니다. `git diff --check`와 `zsh -n tools/make/gen.sh`도 통과했습니다.
- **직접 검사 6건 실패.** 중간 너비에서 칸 소실, 요청 JSON·PNG 크기 불일치, 이전 manifest 허용, 낙서 없는 spec의 공백 변경 허용, 잘못된 초안 참조 허용, 불리언 판 번호 허용을 실제 함수로 재현했습니다.
- **Electron E2E 1개 묶음 건너뜀.** 읽기 전용 작업공간이어서 임시 게임을 만드는 E2E는 실행하지 못했습니다. 3번은 후보 확정 호출 경로로, 4번은 캔버스와 CSS의 실제 배율로 확인했습니다. 같은 제약으로 `reviews/W17-A1-review-astra.md`는 저장하지 못했습니다.