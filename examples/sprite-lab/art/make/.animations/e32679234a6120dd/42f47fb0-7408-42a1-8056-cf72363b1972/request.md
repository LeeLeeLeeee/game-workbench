# rock_golem · walk 애니메이션

tools/animate/RUNBOOK.md를 읽고 그 순서대로 진행하세요. 다른 문서는 RUNBOOK이 가리킬 때만 봅니다.
작업 폴더: /Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/e32679234a6120dd/42f47fb0-7408-42a1-8056-cf72363b1972
이 폴더에서만 작업합니다. 숫자·색은 request.json이 기준입니다. 명령은 앱 실행용으로 앞에 tools/agent/run을 붙였습니다(터미널에서는 뺍니다).

## 동작
- 이름 walk · 8프레임 · 기본 100ms · 반복 · 캔버스 96×84
- 목적: 제자리에서 이동하는 반복 동작. 게임 속 이동 거리는 코드가 맡는다.
- 방식: 두 발 걷기: 앞발 접지 → 몸이 내려가며 체중을 받음 → 다리 교차 → 몸이 올라감 → 반대 발로 반복
- 방향: 기준 그림과 같은 방향
- 설명: 다시 요청: 남은문제 해결해봐
- 기준 그림: reference.png (등록 전 idle 1번 프레임, 아직 등록하지 않은 동작에서 고름) · 부위: rig/ (clip.py pose로 핵심 자세를 잡을 수 있습니다)

## 시작
tools/agent/run python3 tools/animate/clip.py start '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/e32679234a6120dd/42f47fb0-7408-42a1-8056-cf72363b1972'
draft.aseprite가 이미 있으면 이전 손질을 이어받은 수정 요청입니다. 설명 끝의 "다시 요청:"이 자세·동작 흐름을 바꾸면(팔·다리 위치, 서 있는 자세) 그림을 새로 받고 import --restart로 새 작업본을 만드세요. 색·몇 칸 수준이면 작업본만 고칩니다.
