P1 0건, P2 2건, P3 4건

줄 번호는 게임 커밋 `ac3726f` 기준입니다. 픽셀 좌표는 방 안에서 잰 발밑 위치입니다.

### P2 · 감독관과 다른 높이에 방울이 소환됨

**재현** — 3판 시험 방 `height_room`에서 감독관을 `(272, 137)`에 두고 세 번째 공격을 끝낸다. 첫 방울 후보 `(288, 143)`은 계단 입구다. 감독관에서 그 자리까지 걸어갈 수 있어 소환 판정을 통과하지만, 감독관의 발밑은 0px이고 방울의 발밑은 1px다. 현재 높이 시험에는 감독관 소환이 없어 이 판정을 되돌려도 실패하지 않는다. [scripts/combat.gd:206](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/combat.gd:206)

**고칠 방향** — 후보까지 걸어갈 수 있고 양쪽 발밑 높이도 같을 때만 후보를 쓴다. 계단 입구에서 세 번째 공격을 실행해 소환된 두 방울의 높이를 감독관과 비교한다.

### P2 · 2판 접수실에서 예전에 통과하던 촛대 모서리에 걸림

**재현** — 맵 버전 2인 `room_1`에서 `(207, 56)`에 서서 60Hz 기준 한 프레임 오른쪽으로 걷는다. 출발 칸 `(3, 3)`과 도착 칸 `(4, 2)`는 모두 걸을 수 있다. 이전 판정은 도착점을 허용했지만, 새 판정은 두 칸이 만나는 꼭짓점 옆에 촛대 `(4, 3)`가 있어 걸음을 막는다. `can_walk`가 로더로 연 2판에도 3판과 같은 경로 검사를 적용한 결과다. [scripts/room.gd:262](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd:262)

**고칠 방향** — 경로 전체 검사는 3판에 적용하고, 2판은 기존 `walkable(to)` 판정을 유지한다. 위 좌표에서 오른쪽 한 걸음이 통과하는지 회귀 시험에 넣는다.

### P3 · 맵에 출구가 없으면 단 위에 대체 문이 잡혀 진행이 막힘

**재현** — `height_room`의 맵 출구 `exits`를 비우고 방 데이터의 `doors[0].cell`을 단 가운데 `(10, 3)`으로 둔다. 게임은 그 칸을 문으로 쓰지만, 문 중심에서 13px 안은 전부 높이 16px다. 문은 발밑 높이 0에서만 열리므로 전투와 보상을 마쳐도 다음 방에 갈 수 없다. [scripts/room.gd:240](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd:240) · [scripts/archive.gd:92](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/archive.gd:92)

**고칠 방향** — 3판의 대체 문은 시작점에서 걸어갈 수 있는 높이 0 칸 중 원래 문과 가장 가까운 곳에 둔다.

### P3 · 로더가 거절한 3판 방에서도 높이 없이 전투가 시작됨

**재현** — `workbench-map.json`의 `maps`가 `[2, 3]`인 상태에서 시험 방의 계단 방향을 지원하지 않는 `E`로 두고 방을 연다. 로더가 오류를 내면 게임은 `loaded = false`로 바꾸고 옛 방식으로 방을 그린다. 이후 `floor_height`는 어디서나 0을 반환하고 이동은 끝 칸만 보므로 절벽을 넘을 수 있다. [scripts/room.gd:58](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd:58) · [scripts/room.gd:268](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd:268)

**고칠 방향** — 지원 대상으로 표시한 3판 방을 로더가 거절하면 입장을 중단하고, 로더가 찾은 맵 오류를 표시한다.

### P3 · 구르기 시험이 한 프레임 안에 절벽 모서리를 넘는 오류를 놓침

**재현** — 이동 판정을 ‘출발·도착 높이가 같거나 어느 한쪽이 계단이면 허용’으로 바꿔 계산해도 기존 구르기 시험은 `(10, 5)`, 높이 0에서 멈춰 통과한다. 하지만 `(302, 88.5)`에서 오른쪽으로 320px/초로 한 프레임 구르면 도착점 `(307.33, 88.5)`까지 양 끝은 높이 0이고 중간만 단 위다. 현재 경로 판정은 제자리에서 막고, 양 끝만 보는 판정은 통과시킨다. 같은 잘못된 판정은 `(10, 5)`에서 계단 `(11, 5)`의 옆면으로도 진입시킨다. [tests/height_check.gd:120](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/tests/height_check.gd:120)

**고칠 방향** — 위 좌표에서 구르기 한 프레임 뒤 위치가 그대로인지 검사한다. 계단 옆면도 양방향 이동이 막히는지 별도로 검사한다.

### P3 · 2판을 로더로 열지 못해도 2판→3판 연속 열기 시험이 통과함

**재현** — `workbench-map.json`의 `maps`를 `[3]`으로 줄이면 첫 2판 접수실은 옛 그리기로 열린다. `height_check`는 `begin_run()` 직후 접수실의 로더 상태를 확인하지 않고 3판 시험 방을 연다. 마지막 문 검사도 다음 방 번호만 확인하므로 2판 지원이 빠진 것을 잡지 못한다. [tests/height_check.gd:26](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/tests/height_check.gd:26) · [tests/height_check.gd:188](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/tests/height_check.gd:188)

**고칠 방향** — 같은 게임에서 첫 방을 연 직후 `room.loaded`와 버전 2를 확인하고, 문을 통해 3판 방에 들어간 뒤 `room.loaded`와 버전 3을 확인한다.

### 확인한 동작

- 커밋의 맵 데이터와 저장소의 통행 참조 구현으로 좌표를 검산했다. 3판에서는 계단 정면으로 오를 수 있고, 같은 절벽을 위아래에서 걸어도 막힌다. 320px/초 구르기도 위 모서리에서 멈춘다. 끝 칸의 통행 여부만 보도록 되돌리면 기존 절벽 걷기 두 건과 구르기 한 건이 모두 기대 위치를 벗어났다.
- 게임 코드에서 주인공과 적은 x축 이동 뒤 갱신된 위치로 y축을 검사한다. 피격 밀려남은 전후 위치 사이에 닫힌 경계가 있으면 되돌린다. 1판 걷기는 기존 끝 칸 판정을 유지한다. 단 아래 적이 단 위 주인공을 맞히는 동작은 정해진 평면 공격 규칙에 맞는다.
- Godot는 읽기 전용 환경에서 로그 파일을 열지 못해 시험 시작 전에 종료했다. 전체 시험 통과와 기존 판정 복원 시 **7개 실패**는 제출 노트의 실행 기록이다. 이번 리뷰에서는 두 커밋의 코드·맵·캡처를 읽고 좌표 비교를 메모리에서 수행했다. [W7-B2.md](/Users/iyeonghyeon/agent-lab/game-workbench-w6-b/docs/design/app-update/notes/W7-B2.md)