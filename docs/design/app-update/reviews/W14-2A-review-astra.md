P1 2건, P2 6건, P3 1건

`app/w14-2a`의 `main...a88379cf`를 검토했습니다. P1 두 건 모두 **`map.json`만 유지한다고 승인했는데 다른 PNG의 교체 또는 삭제까지 승인된 경우**입니다. 실제 등록 함수가 만든 쓰기 목록과 승인값을 메모리에서 대조했습니다.

## P1

1. **`map.json` 유지 승인이 사용자 미리보기 PNG의 교체까지 허용합니다.** 1판 등록 기록을 이전하면서 사용자 파일로 보존한 `map-preview.png`를 제작본과 다르게 두고, 게임의 `map.json`을 수정했습니다. 승인 화면에서 선택할 수 있는 파일은 `map.json` 하나였습니다. ‘유지’를 선택하자 등록 코드는 `map-preview.png`를 교체할 쓰기 목록에 넣고 같은 승인값을 받아들였습니다. 보존한 사용자 파일은 해당 경로에서 교체를 명시적으로 승인한 경우에만 쓰기 목록에 넣어야 합니다. [교체 목록 생성](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:971>) · [승인값 적용](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:648>)

2. **승인 화면에서 ‘보존’으로 표시한 방 그림을 삭제합니다.** 기존에 등록한 `pictures/old-sign.png`를 게임에 그대로 두고 새 제작 맵의 그림 목록에서 뺐습니다. 게임에서 수정한 `map.json` 때문에 파일별 승인이 열리자 미리보기에는 그 PNG가 **‘보존’**으로 나왔습니다. `map.json`의 유지만 승인한 뒤 같은 계획을 다시 계산하자 유일한 쓰기 작업은 **`pictures/old-sign.png` 삭제**였습니다. 승인 화면을 만들기 전에 삭제 목록을 확정하고, 삭제할 경로를 사용자에게 표시해 승인받아야 합니다. [승인 전 표시](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:963>) · [승인 후 삭제](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:1064>)

## P2

1. **손질 단계에서 유지한 편집본이 부위 분리 후 재등록을 막습니다.** 2판 등록 기록에 `04-touch/base.aseprite`의 유지 결정을 남긴 뒤 같은 캐릭터의 `06-parts` 결과로 재등록을 시도했습니다. 옛 편집본은 게임에 남아 있지만 새 출력 목록에서 빠집니다. 이때 유일한 필수 선택 항목이 `keep: false, replace: false`여서 어떤 승인값도 통과할 수 없습니다. 새 출력에서 빠진 편집본은 게임 파일을 보존하고 등록 관리만 끝낼 수 있어야 합니다. [선택지 생성](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:955>) · [승인 검사](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:295>)

2. **이전에 유지한 벽 PNG 두 장을 개별적으로 재승인할 수 없습니다.** 기존 형식의 제작·게임 해시 쌍으로 `walls.png`와 `walls-low.png`를 각각 유지한 뒤 제작본 두 장만 바꿨습니다. 미리보기에는 전체 유지와 전체 교체만 나와 한 장을 유지하고 다른 장을 교체할 수 없었습니다. 기존 해시 쌍도 바뀐 경로마다 파일별 선택에 넣어야 합니다. [기존 벽 기록 분기](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:866>) · [전체 승인 버튼](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/maker/Progress.tsx:945>)

3. **캐릭터 복구가 독립 동작의 노멀맵 자리에 옛 선택 자세를 씁니다.** 게임 폴더에 독립 동작 `walk.png`가 있고, 게임 `asset.json`에는 선택 자세 `walk_n.png` 참조만 남긴 상태로 재현했습니다. 게임의 `walk_n.png`는 없고, 제작 폴더에는 마지막 설치본과 같은 PNG가 남아 있습니다. 현재 제작 설정에서 이 자세 참조를 뺐는데도 복구 계획은 `walk_n.png`를 다시 썼습니다. 게임 설정에 남은 자세를 복구할 때도 쓰기 전에 현재 동작의 본체·짝 그림 경로를 검사해야 합니다. [보호 검사를 건너뛰는 조건](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:907>) · [복구 쓰기](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:930>)

4. **첫 벽 등록에서 다른 동작의 본체를 선택 자세로 지정할 수 있습니다.** `walls` 동작의 선택 자세를 `walls-low` 동작의 본체인 `walls-low.png`로 지정했습니다. 등록 계획은 `new`를 반환했고 게임에 게시할 `asset.json`에도 그 참조가 남았습니다. 벽의 제작 전용 자세를 제외한 뒤, 실제 게시할 자세는 첫 등록과 재설치에서도 동작 경로와 대조해야 합니다. [벽 검사 제외](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:380>) · [게시할 자세 검사](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/staticRegistration.ts:733>)

5. **한글 등록 폴더를 올바르게 옮겨도 연결이 막힐 수 있습니다.** 새 전역 설정에는 완성형 `그림`을 넣고, 파일시스템이 같은 폴더 이름을 자모 분해형으로 반환하도록 재현했습니다. 탐색은 일치하는 등록 표식을 정확히 한 곳에서 찾았지만 경로 문자열이 달라 `blocked`를 반환했습니다. 기존 등록 경로 검사처럼 두 표기가 같은 실제 폴더로 해석되는지 확인한 뒤 정규화해서 비교해야 합니다. [이동 판정](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/registrationSearch.ts:194>) · [기존 한글 경로 처리](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/registrationOutput.ts:79>)

6. **콜론이 든 폴더로 옮긴 등록본을 삭제된 것으로 판정합니다.** 전역 설정을 그대로 두고 등록본을 게임 안의 `back:up/demo_asset`으로 옮겼습니다. 탐색기는 해당 폴더를 건너뛰고, 확인하지 못한 위치도 표시하지 않은 채 원래 자리에 `reinstall`을 허용했습니다. 그대로 진행하면 같은 등록 표식이 두 곳에 생길 수 있습니다. 연결 대상으로 쓸 수 없는 폴더라도 표식은 찾거나, 검사하지 못한 경로로 표시해 재설치를 보류해야 합니다. [탐색 대상 필터](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/registrationSearch.ts:154>) · [재설치 판정](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/registrationSearch.ts:210>)

## P3

1. **앱과 Python 애니메이션 도구가 손상된 옛 벽 기록을 다르게 읽습니다.** 같은 2판 벽 등록 기록에서 `retainedMakerHashes`는 유효하게 두고 `retainedGameHashes["walls.png"]`만 `bad`로 바꿨습니다. 앱은 기록을 거부했지만 Python의 `_valid_registration`은 `True`를 반환했습니다. Python에서도 기존 형식의 제작·게임 해시와 허용 경로를 앱과 같은 규칙으로 검사해야 합니다. [Python 판독](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/tools/animate/clip_pkg/request.py:167>) · [앱 판독](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/registrationState.ts:171>)

## 확인한 동작

- **통과 4건.** 기록 없는 동명 게임 폴더에서는 쓰기 계획 없이 ‘새 에셋’으로 안내했습니다. 일반 경로로 등록 루트를 옮기고 설정을 바꾸면 연결 승인을 제안했고, 등록본을 실제로 제거한 경우에는 탐색을 마친 뒤 재설치를 제안했습니다. 앱 시작 복구 함수에 `probing`, `prepared`, `complete`, `restored` 일지를 함께 주자 `probing`과 `prepared`만 복구 함수로 전달됐습니다. `probing`을 전용 복구 함수로 보내는 분기도 확인했습니다. [새 이름 검사](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/maker/ipc.ts:143>) · [시작 시 일지 선별](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/transfer.ts:223>) · [`probing` 복구 분기](</Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/registrationTransaction.ts:952>)
- **실패 9건.** 위 발견을 각각 작은 입력으로 재현했습니다. 덮어쓰기·삭제는 실제 등록 코드가 승인 후 반환한 트랜잭션에서 확인했습니다.
- **건너뜀 1개 시험군.** 요청대로 전체 시험은 실행하지 않았습니다. 코드와 게임 파일은 변경하지 않았으며, 작업공간이 읽기 전용이어서 리뷰는 이 답변으로 전달합니다.