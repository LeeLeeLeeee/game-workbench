P1 0건, P2 6건, P3 1건

지난 9건은 두 리뷰에 적힌 재현 조건에서 모두 해결됐습니다. 새 발견 중 가장 중요한 문제는 **기준 PNG의 해시가 맞아도 등록 당시와 다른 부위·편집본을 되살릴 수 있다는 점**입니다.

### 지난 항목 판정

| 지난 항목 | 판정 | 확인 근거 |
|---|---|---|
| 발광 P2 · v2 복구에서 게임의 `prop.json` 검사 누락 | 해결 | PNG만 복구할 때도 게임에 남을 `prop.json`을 검사합니다. ‘빛을 냄’을 켠 소품에서 `light`를 지운 기존 사례는 복구 성공으로 넘어가지 않습니다. `staticRegistration.ts:698` |
| 발광 P2 · v1 이전에서 잘못된 발광 값 인수 | 해결 | 인수할 게임본의 반경과 실제 PNG의 좌표 범위를 검사합니다. 원래 발광 설정이 없던 소품은 이전할 수 있습니다. `staticRegistration.ts:448`, `:603` |
| 발광 P3 · 오류 뒤에 할 일이 불분명 | 해결 | 제작본 오류에는 `05-prop` 재실행을 안내하고, 색·반경이 다르면 실제값과 기대값을 보여 줍니다. 게임본 오류에는 경로와 실패 이유가 붙습니다. `staticRegistration.ts:130`, `:154`, `:454` |
| 흐름 막힘 1 · 되돌리기와 새 이름 복사를 실행할 곳이 없음 | 해결 | 확정 전과 등록이 막힌 뒤에 두 버튼이 있습니다. 기존 도래 자료에서도 `attack`, `idle`, `walk`와 복원 후보가 검출됐습니다. `Progress.tsx:497`, `:659`, `:759` |
| 흐름 헷갈림 1 · 등록할 수 없어도 “게임에 넣기”로 표시 | 해결 | 다시 요청한 직후의 안내, 확정 버튼, 확정 뒤 머리글이 바뀌었습니다. 도래 사례의 버튼은 “확정(게임에는 넣지 못함)”입니다. `Progress.tsx:613`, `:615`, `:620` |
| 흐름 다듬기 1 · 이전할 때 기존 동작 보존 안내 누락 | 해결 | 이전 미리보기에 게임에 있는 동작 이름과 효과를 보존한다는 안내가 나옵니다. `staticRegistration.ts:615`, `Progress.tsx:760` |
| 흐름 다듬기 2 · 부위별 변경량 누락 | 해결 | 게임과 제작본의 부위 PNG를 비교해 각 부위에 “그대로” 또는 “바뀜(n칸)”을 표시합니다. `characterRegistration.ts:50`, `PartReview.tsx:436` |
| 흐름 다듬기 3 · 다시 넣은 부위가 기존 동작에 반영되는지 불분명 | 해결 | 부위 PNG를 교체하면 영향을 받는 기존 동작 이름과 그 동작을 다시 만들어야 한다는 안내가 나옵니다. `staticRegistration.ts:1004`, `transfer.ts:351` |
| 흐름 다듬기 4 · 다시 자를 때 다른 부위의 손질도 사라짐 | 해결(사전 안내) | 다시 요청하기 전에 다른 부위의 손질도 달라질 수 있고 지난 시도에서 되찾을 수 있다고 알립니다. 기존 리뷰가 제시한 두 해결책 중 안내를 적용했습니다. `RedoRequest.tsx:51` |

### 새 발견

1. **P2 · 되돌리기가 등록한 적 없는 부위와 편집본을 선택합니다.** [characterRegistration.ts:38][f38]  
   **재현** 1차 시도를 등록하고, 2차에서는 몸통에 가려진 팔만 칠해 게임에 넣지 않습니다. 3차에서 기준 그림까지 바꾼 뒤 되돌리면, 1·2차의 합성 PNG 해시가 같아 가장 최근인 2차 폴더 전체를 복원합니다. 이 상태로 재등록하면 2차의 팔이 게임에 들어갈 수 있습니다. 실제 `wick_hero` 자료에서도 두 시도의 `recompose.png` 해시는 같았지만 팔 두 곳의 PNG·JSON과 Aseprite 편집본, 총 5개 파일이 달랐습니다.  
   **고칠 방향** 후보마다 기준 PNG와 함께 복원할 부위·리그·편집본을 등록 기록의 파일별 해시와 대조하세요. 일치하는 묶음이 없으면 어느 파일이 다른지 보여 주고 복원을 멈추세요.

2. **P2 · 되돌린 부위와 현재 기준 그림이 달라도 제작을 완료로 표시합니다.** [characterRegistration.ts:143][f143]  
   **재현** 그림 A로 부위를 등록한 뒤 픽셀 단계부터 다시 요청해 그림 B와 그에 맞춘 관절·부위를 만듭니다. 되돌리면 `06-parts`만 A로 돌아가고 `04-touch/base.png`와 `05-joints/fit.json`은 B 기준으로 남습니다. 이때 `06-parts`를 `done`으로 쓰면서 `inputs`를 지우므로, `status.py`는 이후 `fit.json`이 또 바뀌어도 이 단계의 입력 변경을 검출하지 못합니다.  
   **고칠 방향** 이전 시도의 입력 해시를 보관해 복원 시 현재 입력과 대조하세요. 서로 다르면 최신 손질을 보관하고, 사용자가 어느 그림과 관절을 쓸지 확인할 때까지 부위를 완료 처리하지 마세요.

3. **P2 · 되돌리는 도중 앱이 종료되면 마지막 제작 단계 폴더가 사라집니다.** [characterRegistration.ts:144][f144]  
   **재현** `06-parts`를 `.basis-*/previous`로 옮긴 직후, 복원본을 `06-parts`로 옮기기 전에 앱을 강제 종료합니다. 재시작하면 `status.json`은 기존 단계를 가리키지만 그 경로에는 파일이 없습니다. 원본은 숨은 폴더에 남아 있고, 등록 복구 화면은 이 이동을 알지 못합니다. 두 번째 이동 뒤 `status.json`을 쓰기 전에 종료해도 파일과 상태 기록이 어긋납니다.  
   **고칠 방향** 첫 이동 전에 원본·복원본 경로와 상태 기록을 복구 일지에 남기고, 재시작할 때 두 파일 작업과 상태 갱신을 끝내거나 함께 되돌리세요.

4. **P2 · 되돌리기와 겹친 Aseprite 저장분이 보관본에서도 사라집니다.** [characterRegistration.ts:124][f124]  
   **재현** 현재 `06-parts/<캐릭터>.aseprite`를 열어 둡니다. 되돌리기가 이 파일을 `_attempt-N`에 복사한 직후, 현재 폴더를 옮기기 전에 Aseprite에서 저장합니다. `_attempt-N`에는 저장 전 파일이 있고, 방금 저장한 파일은 `previous`로 이동한 뒤 159행에서 삭제됩니다. 앱은 손질을 보관했다고 알립니다.  
   **고칠 방향** 실제 원본 폴더를 보관본으로 남기거나, 교체 중 바뀐 파일을 검사해 별도로 보존하세요. 최신 저장분을 보관한 뒤에만 임시 원본을 지워야 합니다.

5. **P2 · 새 이름으로 복사한 캐릭터의 부위를 다시 만들면 옛 이름의 편집본이 생깁니다.** [characterRegistration.ts:184][f184]  
   **재현** 부위가 있는 `wick_hero`를 `wick_copy`로 복사한 뒤 복사본에서 부위를 다시 요청해 자릅니다. 기존 편집 파일 이름은 바뀌지만 `skeleton.json`과 `06-parts/rig.json`의 `char`는 `wick_hero`입니다. 부위 도구는 그 값으로 `wick_hero.aseprite`를 쓰고, 등록은 `wick_copy.aseprite`를 요구해 막힙니다. 옛 이름의 파일이 생기는 위치는 복사본 안입니다. `flex_review.py:390`, `registrationOutput.ts:185`  
   **고칠 방향** 복사할 때 현재·보관 시도의 리그와 뼈대에 든 캐릭터 이름도 바꾸고, 바뀐 뼈대를 입력으로 기록한 단계의 해시를 함께 맞추세요.

6. **P2 · 중단된 등록이 차지한 이름으로 새 제작본을 복사할 수 있습니다.** [characterRegistration.ts:170][f170]  
   **재현** 새 이름 `X`의 최초 등록에서 일지를 쓴 뒤 게임 폴더를 만들기 전에 앱을 종료하고, 기존 `X` 제작 폴더를 파일 관리자에서 옮깁니다. 다른 캐릭터를 `X`로 복사하면 활성 잠금과 두 경로가 비어 있어 복사가 성공합니다. 복사본을 열면 옛 등록의 복구를 요구하고, 복구는 제작 폴더가 일지에 기록된 원본과 달라 실패합니다. `registrationState.ts:219`, `registrationTransaction.ts:296`  
   **고칠 방향** 대상 이름의 잠금을 잡은 안에서 일반 등록과 같이 `pendingRegistration(game, maker, dir)`을 확인하세요. 미완료 일지가 있으면 복사 전에 해당 등록의 복구를 안내하세요.

7. **P3 · 복사 도중 강제 종료하면 숨은 폴더에 미완성 복사본이 남습니다.** [characterRegistration.ts:174][f174]  
   **재현** 보관 시도가 많은 캐릭터를 복사하면서 재귀 복사가 끝나기 전에 앱을 강제 종료합니다. 최종 이름의 폴더는 아직 생기지 않지만, `art/make/.character-*/<새 이름>`에 이미 복사한 파일이 남습니다. 다시 시도하면 다른 임시 폴더를 만들기 때문에 앞선 복사본도 남습니다.  
   **고칠 방향** 임시 폴더에 작업 식별자를 남기고, 앱을 다시 열 때 실행 중인 복사를 제외한 중단 작업의 임시 폴더를 정리하세요.

파일은 수정하지 않았습니다. 도래·심지 자료로 등록 상태 조회와 파일 해시 비교를 실행했습니다. 강제 종료와 동시 저장 사례는 실제 파일을 바꾸지 않고 호출 순서와 복구 코드로 판정했습니다.

[f38]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c4/app/src/main/maker/characterRegistration.ts:38
[f143]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c4/app/src/main/maker/characterRegistration.ts:143
[f144]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c4/app/src/main/maker/characterRegistration.ts:144
[f124]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c4/app/src/main/maker/characterRegistration.ts:124
[f184]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c4/app/src/main/maker/characterRegistration.ts:184
[f170]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c4/app/src/main/maker/characterRegistration.ts:170
[f174]: /private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/753f437a-9859-495f-a4e5-99f1ae114f7c/scratchpad/w6c4/app/src/main/maker/characterRegistration.ts:174