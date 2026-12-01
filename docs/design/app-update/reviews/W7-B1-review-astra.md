P1 0건, P2 1건, P3 4건

**P2 · 발 위치 시험은 동작별 `offset` 갱신이 빠져도 통과합니다.** [게임 mechanics.gd:102](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/tests/mechanics.gd:102) · [애드온 actor-offset.gd:24](/Users/iyeonghyeon/agent-lab/game-workbench-w6-b/app/tests/fixtures/actor-offset.gd:24)

- **재현 순서** — 첫 방의 주인공·먹물 방울·종이학은 모든 동작의 프레임 높이가 64px입니다. `idle`에서만 `offset.y = -32`를 설정하고 다른 동작에서 갱신을 생략해도 `check_feet`의 발 위치 식은 전부 통과합니다. 시험은 `body`가 실제로 재생하는 프레임 대신 요청한 동작의 첫 프레임을 읽습니다. 애드온 시험도 `picture.offset`을 직접 써서 게임의 `play_motion`을 거치지 않습니다.
- **고칠 방향** — 높이가 다른 두 동작을 가진 게임 인물로 A → B → A를 재생하세요. 매번 `body.animation`이 바뀌었는지 확인하고, `body.frame`에 실제로 표시되는 그림의 아래 끝이 `뿌리 y − 바닥 높이`와 일치하는지 검사하세요.

**P3 · 높은 칸에서 그림의 x만 바꾸면 y 보정이 매번 쌓입니다.** [애드온 map.gd:1118](/Users/iyeonghyeon/agent-lab/game-workbench-w6-b/godot/addons/workbench_play/map.gd:1118)

- **재현 순서** — 높이 16px인 칸에서 기준 위치가 `(0, 0)`인 `body`는 정렬을 위해 `(0, 8)`에 놓입니다. 게임이 `body.position.x`만 1씩 늘리면 `_lift`는 `(1, 8)` 전체를 새 기준으로 저장하고 y에 8을 다시 더합니다. 두 프레임 만에 y가 8 → 16 → 24로 내려갑니다. `offset.x`만 바꾸면 그림이 반대로 위로 밀립니다. 먹물 서고의 현재 `play_motion`은 `offset` 전체를 대입하므로 이 경로를 밟지 않습니다.
- **고칠 방향** — 게임이 정한 그림 위치와 로더의 높이 보정을 별도로 보관하세요. 시험에서는 x만 연속 두 번 바꾸고 평지로 내려와 원래 y가 복원되는지 확인하세요.

**P3 · 새 동작의 기준값이 로더가 직전에 쓴 값과 같으면 변경을 놓칩니다.** [애드온 map.gd:1120](/Users/iyeonghyeon/agent-lab/game-workbench-w6-b/godot/addons/workbench_play/map.gd:1120)

- **재현 순서** — 기준 `offset.y`가 `-10`이면 높이 16px인 칸에서 로더는 바닥 높이 16px와 정렬 보정 8px를 빼서 `-34`를 씁니다. 평지로 내려오는 프레임에 새 동작이 자기 기준으로 `-34`를 쓰면, 로더는 값이 그대로라고 판단해 예전 기준 `-10`을 복원합니다. 그 프레임의 발이 24px 아래에 그려집니다.
- **고칠 방향** — `play_motion`이 새 기준을 로더에 명시적으로 전달하거나, 게임이 쓰는 속성과 로더가 보정하는 속성을 분리하세요. 높이와 동작이 같은 프레임에 바뀌는 경우를 시험에 넣으세요.

**P3 · 높은 칸에서 1판 방으로 바로 옮기면 그림이 발 좌표보다 8px 낮게 남습니다.** [게임 room.gd:156](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd:156) · [게임 archive.gd:69](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/archive.gd:69)

- **재현 순서** — 3판 방을 연 시험 장면에서 주인공을 높이 16px인 칸에 한 프레임 세운 뒤 1판 방으로 전환합니다. `_home`은 인물의 부모만 바꾸고, 입장 때 호출하는 `play_motion("idle")`은 `offset`만 다시 정합니다. 이전 방의 `body.position.y = 8`이 남습니다. B1 복사본이 로더로 여는 방은 평지 2판뿐이어서 기존 `loop`에서는 나타나지 않습니다.
- **고칠 방향** — 인물을 로더에서 꺼낼 때 마지막 높이 보정을 제거하고 게임이 정한 `position`과 `offset`을 복원하세요.

**P3 · 그림을 위로 옮기면 벽이 인물을 가려도 실루엣이 나오지 않을 수 있습니다.** [애드온 map.gd:508](/Users/iyeonghyeon/agent-lab/game-workbench-w6-b/godot/addons/workbench_play/map.gd:508) · [map.gd:1135](/Users/iyeonghyeon/agent-lab/game-workbench-w6-b/godot/addons/workbench_play/map.gd:1135)

- **재현 순서** — 평지에서 뿌리 y가 102인 인물을 정렬 y가 100인 벽과 겹치게 놓고 `body.position.y = -4`로 바꿉니다. 그림은 y 98로 정렬되어 벽에 가려집니다. 실루엣 검사는 여전히 뿌리 y 102를 사용해 그 벽을 제외합니다.
- **고칠 방향** — 그림을 그릴 때와 실루엣을 판정할 때 같은 정렬 좌표를 사용하세요. 벽의 정렬 y를 뿌리와 그림 사이에 두면 시험에서 차이를 잡을 수 있습니다.

## 확인한 동작

- **픽셀 동등성** — 인물 분리 전후에 보관한 `smoke` 19장과 `loop` 22장의 PNG를 직접 대조했습니다. 41쌍 모두 바이트 단위로 같았습니다. 첫 2판 방 전투와 기존 1판 방 넷이 포함됩니다.
- **게임 호출 경로** — 지정 커밋에서 `attack_frame`의 재생·정지·프레임 지정과 `librarian.gd`의 좌우 반전은 `body`까지 전달됩니다. 보스 색과 동작별 셰이더도 `body`에 적용됩니다. `move_body`는 뿌리의 땅 좌표를 옮기며, `app_case.gd`와 `gym/`에서 분리 때문에 끊긴 속성 접근은 찾지 못했습니다.
- **앱 확인 장면** — 2판은 기존 두 인자 호출을 쓰고, 3판은 그림의 기준점을 한 번 설정한 뒤 세 인자로 등록합니다. 방향키 이동은 뿌리에만 적용하므로 위의 기준값 충돌을 일으키는 쓰기가 없습니다. [room_preview.gd:67](/Users/iyeonghyeon/agent-lab/game-workbench-w6-b/godot/addons/workbench_play/room_preview.gd:67)
- **검증 범위** — `83f6877e`와 `6d2b7b7`의 소스, 보관된 PNG, `boot`·`move`·`smoke`·`loop`의 성공 기록을 확인했습니다. 위 재현값은 지정 커밋의 코드로 추적한 결과이며, 이번 읽기 전용 리뷰에서 Godot과 Playwright를 새로 실행하지는 않았습니다.