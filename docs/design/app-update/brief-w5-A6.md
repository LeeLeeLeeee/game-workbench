# Wave 5 구현 A · 6단계: 방 편집에서 놓기

worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w5-a`, 브랜치 `app/w5-a`. 먼저 `brief-common.md`를 읽고 그대로 따릅니다.

## 목표

Wave 4에서 만든 방 편집(지형과 통행 칠하기)에 **프롭과 캐릭터 놓기**를 더합니다. 사용자가 방에 바위, 상자 같은 프롭과 `player` 캐릭터를 놓고, Godot 확인 장면에서 인물이 프롭 앞뒤에 맞게 그려지는지 봅니다.

## 읽을 것

- 맵·벽·배치 설계 7절 6단계(할 일, 테스트, 위험), 3-3절(방 편집), 3-4절(기존 배치 설계와 합치기), 4-6절(확인 장면), 5-1절(방 편집 화면), 8절의 "사용자에게 물을 것"(승인된 답: "Godot 장면 만들기"와 "게임에 넣기"는 따로, 탭 이름 "방 편집", 확인 장면에서 `player`를 방향키로 움직이기는 쿼터뷰와 탑다운에만).
- 승인된 배치 설계 `docs/design/placement/proposal.md`: 프롭, 캐릭터, 발밑, 배율, 충돌 표시, `offset`과 `order`, 출구, 꼬리표, "Godot 장면 만들기"와 번호 폴더.
- 지금 코드: `app/src/shared/maker/room.ts`, `roomGround.ts`, `map.ts`, `app/src/main/maker/roomEditor.ts`, `roomResources.ts`, `app/src/renderer/assets/maker/RoomEditor.tsx`, `tools/make/map.py`, `godot/addons/workbench_play/map.gd`.

## 끝 기준

설계 7절 6단계의 테스트 그대로입니다.
- 인물을 바위 앞과 뒤에 둔 두 배치가 앱 화면과 Godot 캡처에서 같은 앞뒤로 그려짐.
- 같은 높이에 기사와 바위를 번갈아 놓고 저장 전, 다시 연 앱, Godot 세 화면이 같음.
- 바위를 옮겨 둘째 장면을 만든 뒤 두 장면을 다시 열어 각각의 구도와 손으로 고친 것이 남음.
- 장면을 만들어도 게임의 맵 파일은 그대로(게임 맵은 "게임에 넣기" 때만 바뀜).
- 놓은 것은 방의 작업 파일에 바로 저장되고, Wave 4의 칠하기처럼 앱이 꺼져도 잃지 않음.

## 하지 않는 것

벽 칠하기(9단계), 재료 고르기(10단계), 등록 함수 고치기(구현 C의 범위), 벽 세트 종류(구현 B). 128×96칸 큰 맵이 느리면 재 보고 노트에 숫자로 남깁니다.

## 남길 것

`notes/W5-A6.md`(공통 지시의 형식). 마지막 답에 손댄 파일 목록, 시험의 통과·실패·건너뜀 수, 건너뛴 시험을 밖에서 돌릴 명령.
