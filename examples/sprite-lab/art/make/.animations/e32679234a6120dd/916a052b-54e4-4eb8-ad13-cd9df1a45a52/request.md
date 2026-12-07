# rock_golem · attack 애니메이션

tools/animate/RUNBOOK.md를 읽고 그 순서대로 진행하세요. 다른 문서는 RUNBOOK이 가리킬 때만 봅니다.
작업 폴더: /Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/e32679234a6120dd/916a052b-54e4-4eb8-ad13-cd9df1a45a52
이 폴더에서만 작업합니다. 숫자·색은 request.json이 기준입니다. 명령은 앱 실행용으로 앞에 tools/agent/run을 붙였습니다(터미널에서는 뺍니다).

## 동작
- 이름 attack · 8프레임 · 기본 90ms · 한 번 재생 후 마지막 자세 유지 · 캔버스 96×84
- 목적: 한 번 치고 시작 자세로 돌아오는 동작. 타격 순간이 읽혀야 한다.
- 방식: 정해 두지 않았습니다. 사용자 설명: "두손 들고 내려찍기". 이 설명을 먼저 따르고, reference.png와 에셋을 보고 이 캐릭터에 맞는 방식을 정하세요(예: 날개가 있으면 날아서 이동, 다리가 없으면 튀어서 이동). plan.md 첫 줄에 "동작 방식: <제목>: <흐름 → 흐름>"으로 적습니다.
- 방향: 기준 그림과 같은 방향
- 설명: 다시 요청: 부위를 다시 만들었습니다: 앞 팔(왼팔)의 둥근 어깨 돌이 이제 몸통에 붙어 있어 팔을 들어도 어깨가 남습니다. 새 부위로 다시 지어 주세요. 이어받은 poses.json 계획(2차, 다른 모델이 자연스럽다고 본 것)은 그대로 쓰고, 작업본은 새 부위로 rigbuild --restart → rigoutline → rigbuild → 모양 손질 → look frames → review 순서. 4→5번 타격 지점이 더 분명하면 좋습니다.

다시 요청: 부위를 한 번 더 고쳤습니다(어깨 돌 아래 줄을 팔에 남겨 팔을 들 때 가는 선이 튀어나오지 않음). 새 부위로 다시 지어 주세요. 계획: 이어받은 poses.json을 바꾸지 말고 그대로 씁니다(다른 모델 보기는 1번만, 결과를 review.md에 적기). 순서: rigbuild --restart → rigoutline → rigbuild → look frames → review. 기본 모양(.base)은 고치지 않습니다(팔을 움직이면 드러나는 자리라 가는 선이 생김).

다시 요청: 부위를 다시 잘랐습니다: 어깨 돌의 윗부분만 몸통에 남고 아랫부분은 위팔과 함께 움직입니다(5~7번에서 앞 팔이 어깨에서 떨어져 보이던 문제). 새 부위로 다시 지어 주세요. 이어받은 poses.json 계획은 바꾸지 않습니다. 순서: rigbuild --restart → rigoutline → rigbuild → look frames → review. 다른 모델의 말은 review.md에 그대로 적습니다.

다시 요청: 부위를 다시 했습니다: 어깨 돌은 원래 그림대로 팔에 붙고, 팔에 가려지던 몸통 어깨·등을 둥글게 채웠습니다(5~7번에서 앞 팔이 어깨에서 잘려 보이던 문제). 새 부위로 다시 지어 주세요. 이어받은 poses.json 계획은 바꾸지 않습니다(5·6·7번 두 팔을 곧게 뻗어 뒤 팔이 이어져 보이게 한 계획). 순서: rigbuild --restart → rigoutline → rigbuild → look frames → review. 다른 모델의 말은 review.md에 그대로 적습니다.

다시 요청: 부위를 새로 확정했습니다(가려진 곳까지 온전한 부위, 가까운 허벅지는 엉덩이부터 무릎까지). 이어받은 poses.json 계획은 그대로 두고 새 부위로 다시 지어 주세요: rigbuild --restart → rigoutline → rigbuild → look frames → review.
- 기준 그림: reference.png (기준그림 1번 프레임) · 부위: rig/ (자세가 바뀌는 동작은 RUNBOOK의 rig 갈래로 부위를 움직여 만듭니다)

## 시작
tools/agent/run python3 tools/animate/clip.py start '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/e32679234a6120dd/916a052b-54e4-4eb8-ad13-cd9df1a45a52'
draft.aseprite가 이미 있으면 이전 손질을 이어받은 수정 요청입니다. 설명 끝의 "다시 요청:"이 자세·동작 흐름을 바꾸면(팔·다리 위치, 서 있는 자세) 그림을 새로 받고 import --restart로 새 작업본을 만드세요. 색·몇 칸 수준이면 작업본만 고칩니다. parts-rig/가 함께 왔으면 부위 리그로 만든 작업본입니다: 자세는 poses.json을, 모양은 parts-rig의 모양 파일을 고쳐 rigbuild를 다시 돌립니다.
