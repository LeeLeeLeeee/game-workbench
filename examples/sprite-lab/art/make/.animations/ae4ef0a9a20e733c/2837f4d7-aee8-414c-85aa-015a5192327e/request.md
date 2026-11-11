# bat_cave · walk 애니메이션 제작

먼저 AGENTS.md, docs/asset-production-guide.md, docs/asset-rules.md, tools/animate/RUNBOOK.md, tools/animate/VISUAL_REVIEW.md를 읽으세요.
작업 폴더: /Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/ae4ef0a9a20e733c/2837f4d7-aee8-414c-85aa-015a5192327e
request.json이 기준입니다. 등록 원본과 다른 동작을 수정하지 말고 이 폴더에서만 작업하세요.
기준 그림 reference.png를 직접 보고 얼굴, 옷, 손, 장비, 외곽선, 색 덩어리를 유지하세요.

## 동작
- walk, right (오른쪽을 봄), 8프레임, 기본 90ms, 반복.
- 비행 이동(표시 이름 비행, 앱 키는 walk): 다리로 걷지 않고 날갯짓으로 나아가는 제자리 비행. 강한 다운스트로크, 몸이 약간 앞으로 기욺, 날개를 접어 올리는 회복 업스트로크, 몸이 공기를 잡아 떠올랐다 안정. 게임 내 이동은 코드가 처리. 양쪽 날개·귀·눈·발 유지. 반복.
- 프레임 캔버스 92×72. 몸체 크기와 캔버스 크기를 혼동하지 마세요.
- 기준 그림의 실제 사용 색: #1e171e, #2a2233, #5c4e72, #3f3550, #65204a, #8d3a66, #b25f86, #3a1230, #f4e1a3, #eee6d2, #7f6f96, #c98aa0. 게임 비교 팔레트로 임의 재색칠하지 마세요.
- 모든 프레임에 같은 논리 픽셀 크기·좌표·바닥 기준. 프레임마다 경계 상자에 맞춰 따로 확대하거나 가운데 정렬하지 마세요.
- 움직임은 제자리 기준이며 게임 내 이동 거리는 코드에서 처리합니다. 점프·찌그러짐·쓰러짐의 의도한 자세 변화는 허용합니다.

## 생성과 손질
1. python3 tools/animate/clip.py start '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/ae4ef0a9a20e733c/2837f4d7-aee8-414c-85aa-015a5192327e'
   draft.aseprite가 이미 있으면 이전 손질을 이어받은 수정 요청입니다. previous.json을 읽고 2~4를 건너뛰어 해당 프레임만 고치세요. 기존 작업본을 재생성하지 마세요.
   제작 전 plan.md에 프레임별 단계·목적, 지지 부위·힘의 방향, 다음 프레임까지 보여야 할 변화를 짧게 적으세요. 기존 작업은 실제 그림과 의도가 다른 곳부터 찾으세요. 기준과 참고가 준비된 한 방향 8프레임은 약 10분을 목표로 초안을 일찍 재생하고 기존 도구를 재사용하세요. 생성 대기를 포함한 실제 시간을 기록하며 결함을 시간에 맞춰 통과시키지 마세요.
2. image_gen으로 reference.png를 참조하여 plan.md의 단계·이동·다음 자세 준비가 읽히는 투명 배경의 연속 프레임 PNG 시트를 생성하세요. 같은 크기 칸을 좌→우, 위→아래 시간 순서로 채우고 격자선·글자·번호·그림자 배경은 넣지 마세요. 실제 배치와 크기를 확인하고 대표 컷을 분리해 원본과 비교하세요. 손가락·관절·좌우 교대 오류를 그대로 옮기지 말고 자를 영역과 열·행 수, 수정할 오류를 기록하세요.
3. 원본을 raw-v1.png로 보존하고 같은 이름의 .prompt.txt/.json에 RUNBOOK의 필수 생성 기록을 남기세요. 다른 도구를 사용했으면 그 사실을 적으세요.
4. python3 tools/animate/clip.py import '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/ae4ef0a9a20e733c/2837f4d7-aee8-414c-85aa-015a5192327e' <raw.png> --columns <열 수> [--box X Y W H]. 확대된 픽셀 그림이면 --pixel-scale <정수>로 공통 격자를 지정하세요. 잘라내기나 격자 축소가 필요하면 먼저 원본을 보고 결정하세요.
5. 나머지 프레임을 손질하기 전에 대표 자세 한 장을 실제 해상도로 먼저 완성하세요. 원본/Base·분리한 생성 참고 컷·실제 Aseprite 내보내기를 나란히 놓고 1배·정수 배율과 밝고 어두운 배경에서 가까운/먼 손·손목·팔꿈치·발·앞뒤 가림을 직접 보세요. 가려진 부위는 다른 컷도 확인하세요. 생성 컷은 동작 참고이며 외형 기준은 확정 원본입니다. VISUAL_REVIEW.md에 따라 비교 그림·컷 좌표·해시·부위별 관찰을 visual-review.md에 남기고 결함을 수정·재검수한 뒤 진행하세요. 확정 Base부터 잘못됐다면 해당 제작을 멈추고 보고하세요. 수정 요청도 문제 자세와 인접 프레임부터 확인하며 기존 손질을 지우지 마세요.
6. 기본 작업 순서는 핵심 자세를 먼저 그리고 검수한 뒤 사이 프레임을 채우는 방식입니다. 핵심 자세에서 양팔·양다리·손·발의 관절 연결과 굵기·부피를 원본과 같은 배율로 대조하세요. 특히 먼 다리가 가려져 작게 보이는 것과 실제로 가늘어진 것을 구분하고 손목→손바닥→발톱의 방향을 확인하세요. 비교 영역과 수정 전후를 visual-review.md에 남기세요. 영구 관절 리그는 필수가 아닙니다. Aseprite draft.aseprite에서 나머지 필요한 프레임을 손질하고 중간 그림에서도 같은 부위의 부피와 연결을 확인하세요. 검수 전의 결함을 전 프레임에 복제하지 마세요. 프레임 수는 유지하고 프레임 시간은 조절할 수 있습니다. 생성·분리 성공이나 대표 자세 한 장의 통과만으로 완성하지 마세요.
7. 초안을 먼저 재생하고 각 프레임의 단계·목적이 실루엣·지지·힘의 방향에서 읽히는지 plan.md와 대조하세요. 모든 인접 프레임에서 다음 단계를 준비하는 이동·가림·속도 변화가 보이는지 확인하세요. 걷기는 지지발 교대와 든 발의 다음 착지 준비, 공격은 준비→가속→타격→회수를 봅니다. 원래 속도로 리듬을 보고 느린 재생·정지·겹치기로 원인을 찾으세요. 마지막→첫 프레임 전환도 확인하세요. 얼굴·손·장비 동일성, 부피·외곽선·몸통 떨림도 함께 보며 VFX로 본체 오류를 가리지 마세요. 프레임·의도·실제 차이·고칠 부위를 짚고 해당 프레임과 인접 전환만 수정하세요. 결과 그림에 맞춰 의도를 바꾸어 합격시키지 마세요.
8. 기존 프레임 역할표를 재사용하고 의도와 다른 전환만 visual-review.md에 실제 관찰·수정 전후·남은 한계로 짧게 기록한 뒤 review.md에서 링크하세요. 시각 수정이 끝난 최종 작업본에 python3 tools/animate/clip.py review '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/ae4ef0a9a20e733c/2837f4d7-aee8-414c-85aa-015a5192327e' --notes review.md를 한 번 실행해 구조 검사를 묶으세요. 같은 파일을 별도 경로로 중복 검사하지 말고 최종 검사 뒤 작업본이 바뀌었을 때만 다시 실행하세요. 이 명령은 손·발 형태나 동작 의도를 자동 판정하지 않습니다. 미해결 결함은 완료로 제출하지 말고 수정하거나 실패 지점을 보고하세요. 앱에서 사용자에게 재생 검토 후 등록하도록 안내하고 멈추세요.

5–10분마다 python3 tools/animate/clip.py heartbeat '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/ae4ef0a9a20e733c/2837f4d7-aee8-414c-85aa-015a5192327e'. 실패 시 python3 tools/animate/clip.py fail '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/.animations/ae4ef0a9a20e733c/2837f4d7-aee8-414c-85aa-015a5192327e' "원인과 재시도 방법".
앱에서 다시 요청하면 새 작업 폴더가 생깁니다. 예전 요청을 이어서 완료하지 마세요. 앱의 승인·등록 기록은 에이전트가 쓰지 않습니다.
부위·뼈대가 필요한 경우 등록 폴더의 rig/parts를 참고할 수 있지만 회전만 한 결과를 완성 애니메이션이라고 하지 마세요.
