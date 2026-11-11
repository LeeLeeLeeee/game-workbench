# zombie_sheet · m1_attack 애니메이션 제작

먼저 AGENTS.md, docs/asset-production-guide.md, docs/asset-rules.md, tools/animate/RUNBOOK.md를 읽으세요.
작업 폴더: /Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/a5954ca628562e37/f3d4b943-ea6c-4b25-b868-1cd2991b6dd4
request.json이 기준입니다. 등록 원본과 다른 동작을 수정하지 말고 이 폴더에서만 작업하세요.
기준 그림 reference.png를 직접 보고 얼굴, 옷, 손, 장비, 외곽선, 색 덩어리를 유지하세요.

## 동작
- m1_attack, 오른쪽 3/4, 제자리, 8프레임, 기본 100ms, 한 번 재생 후 마지막 자세 유지.
- 세 공정 비교 실험 1: 원본은 외형만 참조. 제작용 팔 벌린 자세를 대기 자세로 사용하지 않음. 자연스러운 대기에서 시작해 캐릭터에 맞는 attack 후 같은 대기 자세로 연결. 방식 1 직접 시트 생성 / 방식 2 Codex 키 포즈와 Claude Sonnet 5.5 max Aseprite 재작화 / 방식 3 자연 대기 기준 확립 후 시트 생성.
- 프레임 캔버스 96×84. 몸체 크기와 캔버스 크기를 혼동하지 마세요.
- 기준 그림의 실제 사용 색: #1e171e, #3e2c29, #61453b, #35323e, #4e7590, #9fbd85, #344c68, #65936a, #3f6550, #294539, #51515e, #777784, #876552, #b39778, #7da5b9, #f0e3bd. 게임 비교 팔레트로 임의 재색칠하지 마세요.
- 모든 프레임에 같은 논리 픽셀 크기·좌표·바닥 기준. 프레임마다 경계 상자에 맞춰 따로 확대하거나 가운데 정렬하지 마세요.
- 움직임은 제자리 기준이며 게임 내 이동 거리는 코드에서 처리합니다. 점프·찌그러짐·쓰러짐의 의도한 자세 변화는 허용합니다.

## 생성과 손질
1. python3 tools/animate/clip.py start '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/a5954ca628562e37/f3d4b943-ea6c-4b25-b868-1cd2991b6dd4'
   draft.aseprite가 이미 있으면 이전 손질을 이어받은 수정 요청입니다. previous.json을 읽고 2~4를 건너뛰어 해당 프레임만 고치세요. 기존 작업본을 재생성하지 마세요.
2. image_gen으로 reference.png를 참조하여 투명 배경의 연속 프레임 PNG 시트를 생성하세요. 같은 크기 칸을 좌→우, 위→아래 시간 순서로 채우고 격자선·글자·번호·그림자 배경은 넣지 마세요. 생성 결과의 실제 배치와 크기를 보고 자를 영역과 열·행 수를 명시하세요.
3. 원본을 raw-v1.png로 보존하고 같은 이름의 .prompt.txt/.json에 RUNBOOK의 필수 생성 기록을 남기세요. 다른 도구를 사용했으면 그 사실을 적으세요.
4. python3 tools/animate/clip.py import '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/a5954ca628562e37/f3d4b943-ea6c-4b25-b868-1cd2991b6dd4' <raw.png> --columns <열 수> [--box X Y W H]. 확대된 픽셀 그림이면 --pixel-scale <정수>로 공통 격자를 지정하세요. 잘라내기나 격자 축소가 필요하면 먼저 원본을 보고 결정하세요.
5. Aseprite draft.aseprite에서 필요한 프레임을 직접 손질하세요. 프레임 수는 유지하고 프레임 시간은 조절할 수 있습니다. 생성·분리 성공만으로 완성하지 마세요.
6. 얼굴·옷·손·장비 동일성, 1배 가독성, 명암 덩어리, 외곽선, 바닥 미끄러짐, 몸통 떨림, 가려진 면, 예비→타격→회수, 끝 자세 유지를 검토하세요. 별도 VFX로 본체 오류를 가리지 마세요.
7. review.md에 실제로 확인한 프레임과 고친 점·남은 한계를 적고 python3 tools/animate/clip.py review '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/a5954ca628562e37/f3d4b943-ea6c-4b25-b868-1cd2991b6dd4' --notes review.md 실행. 앱에서 사용자에게 재생 검토 후 등록하도록 안내하고 멈추세요.

5–10분마다 python3 tools/animate/clip.py heartbeat '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/a5954ca628562e37/f3d4b943-ea6c-4b25-b868-1cd2991b6dd4'. 실패 시 python3 tools/animate/clip.py fail '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/a5954ca628562e37/f3d4b943-ea6c-4b25-b868-1cd2991b6dd4' "원인과 재시도 방법".
앱에서 다시 요청하면 새 작업 폴더가 생깁니다. 예전 요청을 이어서 완료하지 마세요. 앱의 승인·등록 기록은 에이전트가 쓰지 않습니다.
부위·뼈대가 필요한 경우 등록 폴더의 rig/parts를 참고할 수 있지만 회전만 한 결과를 완성 애니메이션이라고 하지 마세요.
