P1 0건, P2 1건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 B0 먹물 서고가 앱이 만든 방을 애드온 로더로 엶 · 애드온은 `app/w7-b` 1ae05c17, 게임은 복사본 `~/agent-lab/games/.wb-overnight/w7/ink-archive`의 f3eac10(시험 데이터 90e761c) · 노트 `notes/W7-B0.md`. 기준은 `plan-wave7.md` B0입니다.

끝 기준 셋은 노트대로 통과합니다. 게임 복사본의 복사본에서 `move`, `loop`, `smoke`, `boot`와 `tests/mechanics.gd`를 직접 돌렸고 모두 `ok`였습니다. 표시 파일 `workbench-map.json`을 뺀 게임에서도 `move`, `loop`, `mechanics`가 통과했습니다. 첫 방은 벽, 촛대 빛, 방 밝기, 바닥 변형, 따라가는 카메라와 함께 로더로 열리고, 방 2–5는 예전 그리기로 열립니다. 애드온 고침(지운 인물 정리)은 새 시험이 고치기 전 코드에서 실패하고, 고친 뒤 통과합니다.

꼭 볼 것은 하나입니다. 로더로 연 첫 방에서 책 더미 여섯 개를 지나갈 수 있게 됐습니다(P2-1). 예전 게임은 프롭이 선 칸을 모두 막았고 `mechanics`에도 "책더미 충돌" 검사가 있었는데, B0는 그 검사를 "맵 `pass`와 같은 통행"으로 바꿨습니다. 다른 하나는 게임 방 노드가 만든 애드온 로더(`WorkbenchMap`)를 예전 방에서는 떼어만 두고 풀지 않아, 게임을 끝낼 때 Godot가 누수 오류를 찍는 것입니다(P3-1).

## P2

### P2-1. 로더로 연 첫 방에서 책 더미를 지나갈 수 있습니다

게임 [room.gd](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd) (`walkable`의 `if loaded` 갈래) · [tests/mechanics.gd](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/tests/mechanics.gd) (`check_first_room_art`) · 시험 맵 `assets/characters/archive_room/map.json`

로더 방의 `walkable`은 맵의 `pass`만 봅니다. 시험 맵에서 책 더미 여섯 개는 `pass`가 `walk`(`.`)입니다. 각 프롭에 `"pass": "walk"`가 적혀 있기 때문입니다. 이 방은 1판에서 2판으로 옮겨진 방입니다. 앱은 1판 방을 옮길 때 통행을 모두 걸음으로 시작하고, "통행 확인"은 지형만 묻습니다(`map-wall/design.md` 2-8절). 그래서 프롭의 통행은 확인 없이 걸음으로 남았습니다. 촛대 둘은 `pass` 필드가 없어 기본값인 막힘(`#`)입니다.

같은 방을 두 판으로 열어 프롭 칸의 `room.walkable`을 직접 물었습니다.

| 게임 | 책 더미 여섯 칸 | 촛대 두 칸 |
|---|---|---|
| 90e761c(B0 전, 예전 그리기) | 모두 막힘 | 모두 막힘 |
| f3eac10(B0, 로더) | 모두 걸음 | 모두 막힘 |

예전 `room.gd`는 등록 프롭의 차지 칸을 모두 `blocked_props`에 넣었습니다. 예전 `mechanics.gd` 45행도 "책더미 충돌"을 확인했습니다. B0는 이 검사를 "칸마다 맵 `pass`와 같은 통행"으로 바꿨습니다. 그래서 동작이 바뀐 것을 시험이 잡지 못하고, 노트에도 적혀 있지 않습니다. 실제 게임에서는 주인공과 적이 책 더미 위로 걸어 다니고, 밀려난 적도 책 더미 칸에 멈출 수 있습니다. 끝 기준의 "통행이 지켜진다"는 맵 데이터 기준으로는 맞지만, 기존 게임 동작은 바뀌었습니다.

**고칠 방향.** 게임과 앱 중 어디서 고칠지는 리드가 정할 일입니다.
- 앱 쪽(권함): 1판에서 옮기는 방의 프롭 통행을 새 방과 같은 기본값(막힘)으로 두거나, "통행 확인"이 프롭도 묻게 합니다. 맵 데이터가 게임의 통행을 정한다는 B0의 방향과 맞습니다. 다만 이미 옮겨 게임에 넣은 방(원본 두 방을 포함)은 방 편집에서 프롭 통행을 다시 칠해 넣어야 합니다.
- 게임 쪽: 로더 방에서도 등록 프롭의 차지 칸을 막습니다. 당장 기존 동작을 지키지만, 앱에서 일부러 걸음으로 칠한 프롭도 막게 되어 맵 데이터와 어긋납니다.

어느 쪽이든 `mechanics.gd`에 "책더미 충돌" 검사를 되살려, 이 방이 바뀌면 시험이 알게 합니다.

## P3

### P3-1. 로더가 트리 밖에 있을 때 게임을 끝내면 누수 오류가 찍힙니다

게임 [room.gd](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd) (`var loader := WorkbenchMap.new()`, `_close_loader`)

`room.gd`는 로더를 변수 선언에서 만들고, 로더 방이 아닐 때는 `remove_child`로 떼어 둡니다. 떼어 둔 로더는 아무도 풀어 주지 않습니다. 그래서 게임이 끝날 때 로더가 트리 밖에 있으면, Godot가 로더와 그 빛과 그림을 누수로 알립니다.

| 실행(헤드리스, 시드 1234) | B0 전 | B0 |
|---|---|---|
| 표시 파일 있음, `loop`(마지막이 예전 방) | 오류 0, 경고 0 | `ERROR` 5줄, `WARNING` 3줄(`CanvasLight` 8개 등) |
| 표시 파일 있음, `move`, `smoke`, `boot`, `mechanics` | 0 | 0 |
| 표시 파일 없음(로더 방을 한 번도 열지 않음), `move`, `loop`, `mechanics` | — | 각각 `ERROR` 1줄, `WARNING` 2줄 |

`loop`는 마지막이 예전 방이라 끝날 때 로더가 떼어진 상태이고, 표시 파일이 없으면 로더는 변수 선언에서 만들어지기만 하고 트리에 한 번도 붙지 않습니다. 판정에는 영향이 없고, 모두 종료할 때만 찍힙니다. 로더는 하나를 다시 쓰므로 방을 오갈 때 늘어나지는 않습니다. 다만 먹물 서고는 지금까지 "오류·경고 0줄"을 통과 기준으로 기록해 왔습니다(`STATUS.md`). 게다가 표시 파일이 없는 원본 상태의 게임에서도 매 실행마다 오류 줄이 생깁니다.

**고칠 방향.** 로더를 처음 로더 방을 열 때 만들고, 방 노드가 지워질 때(`_exit_tree` 또는 `NOTIFICATION_PREDELETE`) 트리 밖에 있는 로더를 `free()`합니다.

## 목표 대조

| B0 끝 기준 | 결과 |
|---|---|
| 앱에서 벽, 빛, 문틀, 바닥 변형을 넣은 2판 방이 실제 게임 화면에 나옴 | 됨. 노트의 창 모드 캡처 셋을 봤습니다. 벽, 촛대 빛, 방 밖 바닥, 따라가는 카메라, 화면 고정 HUD가 맞게 나옵니다. 출구 칸 (15, 6)까지 걸어가 다음 방으로 가는 것은 `mechanics`의 `check_door`가 봅니다. 앱 확인 장면과 나란히 비교하지는 않았습니다(노트의 남은 것과 같음) |
| 임시 1판 방 넷이 전처럼 열림 | 됨. `loop`에서 방 2–5가 예전 그리기로 열렸고, 표시 파일이 없을 때는 첫 방도 예전 그리기로 열립니다 |
| 게임 `tests/`의 `loop`, `move`, `mechanics` 통과 | 됨(아래 확인한 동작). 다만 `mechanics`의 첫 방 검사가 바뀌어 P2-1을 잡지 못합니다 |

아래 둘은 문제가 없음을 확인한 것입니다. 게임 코드는 노트대로 `room.gd`의 `place`, `place_marks`, `spawn_points`, `door_point`를 거쳐 인물, 바닥 표시, 출현점, 문을 다룹니다. 흔들기는 로더 방에서 카메라 `offset`으로, 예전 방에서는 전과 같은 방 위치와 화면 변환으로 갑니다. 예전 방으로 돌아갈 때 `_apply_shake`가 화면 변환을 다시 쓰므로, 꺼진 카메라의 변환이 남지 않습니다. 걷기를 묻는 곳(`combat.gd` 128, 192, 205행, `librarian.gd` `travel`)은 모두 게임 방의 `walkable`로 갑니다.

애드온 고침: 키 타입을 지정한(typed) 사전 `_ghosts`, `_lifted`와 인자 타입을 지정한 걸러내기 람다가 지운 인물에서 스크립트 오류를 냈습니다. 그래서 이 둘을 타입 없는 사전과 `_drop_gone()`으로 바꿨습니다. `_process`의 `_ghosts` 정리도 `is_instance_valid`를 먼저 봅니다. 게임 복사본의 애드온 파일 아홉 개는 `app/w7-b` 1ae05c17의 것과 해시가 같습니다.

## 확인한 동작

- 게임: 복사본 `ink-archive`(f3eac10)를 임시 폴더에 다시 복사해 돌렸습니다. 복사본은 고치지 않았습니다. Godot 4.7 `--headless --fixed-fps 60`.
  - 표시 파일 있음: `move`, `loop`, `smoke`, `boot`가 모두 `ok: true`, `tests/mechanics.gd`는 `failed: []`.
  - 표시 파일을 지운 복사본: `move`, `loop`가 `ok: true`, `mechanics`는 `failed: []`.
  - 같은 복사본을 90e761c로 되돌린 것: `loop`, `smoke`의 오류와 경고가 0줄(P3-1 비교).
  - 책 더미 탐침: 임시 스크립트로 `archive.gd`를 띄워 프롭 칸마다 `room.walkable`을 물었습니다(P2-1 표).
- 앱(1ae05c17, 임시 복제본):
  - vitest `play-addon`, `play-addon-failure`, `height-rules` 32개 통과, `npm run typecheck` 오류 0.
  - E2E `room-height`, `room-light`, `room-shadow`, `room-silhouette` 25개 통과.
  - `map.gd`만 1ae05c17^로 되돌리면 새 시험 "an actor the game frees …"가 실패합니다.
