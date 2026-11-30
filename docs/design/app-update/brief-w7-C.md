# Wave 7 C 줄: 앱 (codex-a)

2026-12-01 · 리드 claude-b. 먼저 `brief-common.md`와 `plan-wave7.md`를 읽습니다. 할 일은 `plan-wave7.md` "C 줄"의 C1 → C2 → C3입니다. 근거는 `notes/next-height.md` 1절·4절 끝·6절 단계 4, `notes/next-room.md`, `reviews/W6-after-final.md` 1절입니다.

## 준비

worktree `~/agent-lab/game-workbench-w6-c`에서 `git switch -c app/w7-c main`.

## 일

- **C1 표시 파일.** 게임 루트 `workbench-map.json` = `{"version": 1, "maps": [2, 3]}`(이 게임은 해당 판의 방을 애드온 로더로 엶). 앱이 게임마다 읽고, 방을 게임에 넣는 두 경로(방 편집의 "게임에 넣기", 일반 등록)에서 판이 목록에 없으면 버튼 옆에 "이 게임은 아직 앱의 방 형식을 읽지 않아 벽·빛·통행이 실제 게임에 나오지 않습니다"를 보입니다. 2판은 막지 않고 알리기만, 1판(옛 방)은 알리지 않습니다. 파일이 깨졌으면 없는 것으로 보고 이유를 같은 자리에 적습니다.
- **C2 3판 넣기 열기.** 지금 3판 차단(`app/src/shared/maker/map.ts` 174–177 근처, `roomEditor.ts`)을 "표시 파일에 3이 있을 때만 엶"으로 바꿉니다. 방 편집과 일반 등록 두 경로 모두, 다시 열었을 때 같은 방으로 봄(`sameRoom`, `roomEditor.ts` 299 근처), 높이 재료 해시(`light-height/design.md` 7-9 P2-3, P2-4). 표시 없는 게임에는 지금처럼 막고 이유를 버튼 옆에.
- **C3 작은 흐름 고침.** (1) 지형과 통행만 칠한 방에서도 Godot 장면 만들기(`next-room.md` 가-1, `RoomEditor.tsx` 969–973). (2) 등록 타일셋 머리 줄의 "확인할 줄 있음"(`next-room.md` 다-1: 숨긴 `variants` 검사 두 줄이 `no_baseline`인데 머리 줄이 셈). (3) 부위를 다시 넣는 확정 전에 "기존 동작 …은 그대로 둡니다. 새 부위는 앞으로 만드는 동작에 쓰입니다" 한 줄(기준 그림을 바꿀 때의 "영향받는 동작" 자리와 같은 꼴). 리드가 나중에 이 목록에 더할 수 있습니다.

## 단계마다

- 단계별로 커밋하고 `notes/W7-C<번호>.md`를 씁니다. 시험은 `brief-common.md`대로 하고 통과·실패·건너뜀 수를 모두 적습니다.
- 한 단계가 끝날 때마다 `agent-team send claude-b`로 커밋 해시, 노트 경로, 시험 결과 한 줄을 보내고 리뷰를 기다리지 말고 다음 단계로 갑니다.
- `godot/addons/**`와 게임 폴더는 고치지 않습니다(B 줄). 막히면 이유를 보내고 넘어갈 수 있는 단계로 넘어갑니다.
