# rock_golem · idle 애니메이션

tools/animate/RUNBOOK.md를 읽고 그 순서대로 진행하세요. 다른 문서는 RUNBOOK이 가리킬 때만 봅니다.
작업 폴더: /Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/e32679234a6120dd/94ac6a0b-1960-4060-b7bf-fe921c7a358a
이 폴더에서만 작업합니다. 숫자·색은 request.json이 기준입니다. 명령은 앱 실행용으로 앞에 tools/agent/run을 붙였습니다(터미널에서는 뺍니다).

## 동작
- 이름 idle · 6프레임 · 기본 160ms · 반복 · 캔버스 96×84
- 목적: 제자리에서 쉬는 반복 동작. 마지막에서 처음으로 자연스럽게 이어진다.
- 방식: 서서 숨쉬기: 들이쉼: 몸통이 살짝 올라감 → 멈춤 → 내쉼: 몸통이 내려감 → 장비·털이 한 박자 늦게 따라옴
- 방향: 기준 그림과 같은 방향
- 설명: 팔을 몸 옆에 곧게 내리고 다리를 모은 차렷 자세에서 숨쉬기
- 기준 그림: reference.png (기준그림 1번 프레임) · 부위: rig/ (clip.py pose로 핵심 자세를 잡을 수 있습니다)

## 시작
tools/agent/run python3 tools/animate/clip.py start '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/e32679234a6120dd/94ac6a0b-1960-4060-b7bf-fe921c7a358a'
draft.aseprite가 이미 있으면 이전 손질을 이어받은 수정 요청입니다. 설명 끝의 "다시 요청:"이 자세·동작 흐름을 바꾸면(팔·다리 위치, 서 있는 자세) 그림을 새로 받고 import --restart로 새 작업본을 만드세요. 색·몇 칸 수준이면 작업본만 고칩니다.
