P1 3건, P2 6건, P3 0건

### P1 1. 첫 벽을 되돌리면 다른 창에서 칠한 벽과 초안을 합칠 수 없다

- **재현 순서**　A창에서 빈 방에 첫 벽을 저장한다. B창에서 그 방을 열고 같은 세트의 벽을 다른 칸에 저장한다. A창에서 첫 벽을 되돌린 뒤 A의 초안을 복구하면 `고친 방의 배치 파일을 읽을 수 없습니다.`에서 막힌다. A의 되돌리기가 먼저 저장되고 B가 나중에 자기 초안을 복구하는 순서에서도 같은 오류가 났다.
- **원인과 고칠 방향**　복구 함수가 벽 칸과 `wallSets`를 따로 합쳐서, 남아 있는 벽에 필요한 세트 선언을 제거한다. 칸별 복구 결과가 정해진 뒤 그 칸들이 참조하는 세트 선언을 보존해야 한다. 두 저장 순서 모두에서 B의 벽만 남는지 검사한다. [roomEditor.ts:482](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:482)

### P1 2. 방의 작업 폴더가 다른 방을 가리키면 벽 자동 저장이 그 방의 배치를 바꾼다

- **재현 조건**　같은 게임에 규격이 같은 A·B 방이 있고, A의 `05-map`이 B의 `05-map`을 가리키는 상태에서 A를 열어 벽을 칠한다. 경로 검사는 두 폴더가 모두 게임 안에 있으므로 통과한다. ‘게임에 넣기’를 누르기 전에 A의 자동 저장이 B의 `placement.json`에 기록되는 경로다. 코드 추적으로 확인했다.
- **고칠 방향**　자동 저장과 초안 복구에 앞서 배치 파일의 실제 상위 경로가 선택한 방의 작업 폴더인지 검사한다. 다른 방을 가리키는 경우에는 두 방의 배치 파일이 모두 보존되는지 시험한다. [roomEditor.ts:32](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:32) · [pathGuard.ts:40](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/infra/pathGuard.ts:40) · [roomEditor.ts:533](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:533)

### P1 3. `map.py --wall` 실행 중 같은 칸에 저장한 벽을 경고 없이 덮어쓴다

- **재현 순서**　높은 벽을 칠하는 명령이 배치를 읽은 뒤, 그림을 만드는 동안 다른 편집기에서 같은 칸에 낮은 벽을 저장한다. CLI는 변경을 감지해 최신 배치를 다시 읽지만, 그 위에 원래 붓질을 그대로 실행한다. 재시도 함수에 두 배치를 순서대로 넣자 최종값은 높은 벽 `gray_wall`이었다. 덮어쓴 칸 집계에는 지형만 들어간다.
- **고칠 방향**　명령 시작 시점과 재시도 시점의 대상 칸을 비교한다. 벽이나 출구가 서로 다르게 바뀐 칸은 먼저 저장한 값을 보존하고 좌표를 알려야 한다. 다른 칸의 편집은 그대로 합친다. [map.py:220](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/tools/make/map.py:220) · [map_terrain.py:98](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/tools/make/map_terrain.py:98)

### P2 1. 두 창에서 같은 칸에 서로 다른 출구를 놓으면 둘 다 저장된다

- **재현 순서**　같은 방을 두 창에서 연다. 한 창은 같은 벽 칸에 `north`, 다른 창은 `east` 출구를 놓는다. 먼저 한쪽을 저장하고 다른 쪽 초안을 복구하면 충돌 표시 없이 두 ID가 같은 좌표에 남는다. Godot의 `exit_at()`은 먼저 찾은 ID 하나만 반환한다.
- **고칠 방향**　출구를 합칠 때 ID와 점유 칸을 함께 검사한다. 같은 칸을 두 출구가 요구하면 사용자에게 남길 출구를 고르게 하고, 최종 배치에서도 칸 중복을 검사한다. [roomEditor.ts:445](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:445) · [map.gd:111](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/godot/addons/workbench_play/map.gd:111)

### P2 2. 1판 형식의 방을 다시 열면 저장한 벽이 기본 화면에서 사라져 보인다

- **재현 순서**　등록 당시 미리보기만 있고 별도 바닥 PNG가 없는 1판 쿼터뷰 방을 연다. 연결할 타일셋이 남아 있고 인물·출구가 없는 상태에서 벽을 칠해 저장한 뒤 다시 연다. 기본 ‘지형’ 도구는 등록 당시 그림을 표시한다. ‘벽’ 도구로 바꾸면 저장한 벽이 보인다.
- **고칠 방향**　다시 열 때 `map.walls`와 `initial.placement.walls`는 같은 작업 배치에서 왔으므로 둘의 참조 비교로는 등록 그림이 최신인지 알 수 없다. 등록 당시 배치와 현재 배치의 벽을 비교해 원본 미리보기를 쓸지 결정한다. [RoomEditor.tsx:141](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:141) · [RoomEditor.tsx:628](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:628)

### P2 3. 옆 칸을 칠했다 지우면 TS와 Python이 서로 다른 벽 조각을 남긴다

- **재현 순서**　6장 세트에서 고립된 벽의 `wallPieces`를 수동으로 `0`에 맞춘다. 앱에서 바로 옆 칸을 칠했다 지우면 원래 벽은 대체 조각 `3`이 된다. 같은 시작 배치에 Python 명령 한 번으로 같은 칠하기와 지우기를 차례로 주면 원래 벽은 `0`으로 남는다. 두 구현에서 이 값을 직접 확인했다.
- **고칠 방향**　Python은 명령 전후의 최종 벽 값만 비교해, 도중에 칠했다 지운 칸을 놓친다. 각 붓질에서 실제로 바뀐 칸을 기록해 그 칸과 네 이웃의 조각을 다시 고른다. 범위 밖의 수동 조각은 보존한다. [map.py:237](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/tools/make/map.py:237) · [RoomEditor.tsx:242](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx:242)

### P2 4. Python이 만든 벽 미리보기에서 배치한 인물이 빠진다

- **재현 순서**　인물이 놓인 방에서 `map.py --wall`로 인물 옆에 벽을 만든다. 출력 JSON에는 `actors`가 남지만, `map-preview.png`를 그리는 함수에는 프롭·벽·문틀만 전달된다. 이 그림으로는 인물이 벽 앞에 있는지 뒤에 있는지 확인할 수 없다.
- **고칠 방향**　인물의 등록 그림과 발밑 좌표, 배율, 배치 순서를 Python 미리보기에도 적용한다. 인물이 벽 앞뒤에 선 두 장면의 픽셀을 검사하면 인물 누락도 잡을 수 있다. [map.py:382](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/tools/make/map.py:382) · [map_geometry.py:398](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/tools/make/map_geometry.py:398)

### P2 5. 사용 중인 벽 세트가 없어도 ‘Godot 장면 만들기’가 성공한다

- **재현 순서**　벽을 칠해 저장한 뒤 그 벽 세트의 등록 그림을 사용할 수 없는 상태에서 방을 다시 연다. 방 편집에는 경고가 뜨지만 ‘Godot 장면 만들기’는 프롭과 인물만 확인하고 장면을 만든다. Godot은 해당 벽을 그리지 않아, 배치에 기록된 막힌 칸이 빈칸처럼 보인다.
- **고칠 방향**　장면 파일을 쓰기 전에 현재 벽 칸에서 사용한 세트 이름을 `room.wallSets`와 대조한다. 읽을 수 없는 세트가 있으면 그 이름을 표시하고 장면 생성을 중단한다. [roomResources.ts:176](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts:176) · [roomEditor.ts:619](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts:619) · [map.gd:188](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/godot/addons/workbench_play/map.gd:188)

### P2 6. 벽 재시작 시험은 자동 저장이 끝나기 전 강제 종료를 검증하지 않는다

- **재현 순서**　새 E2E 시험은 실제 `05-map/placement.json`에 기대한 벽 조각이 기록될 때까지 기다린 뒤 `app.close()`로 정상 종료한다. 벽을 화면에 표시하기 전 초안을 남기는 코드가 빠져도, 일반 저장만 성공하면 이 검사는 통과할 수 있다.
- **고칠 방향**　일반 저장을 보류한 상태에서 벽이 화면에 나타난 직후 앱 프로세스를 종료한다. 재실행 후 앱 안에서 초안을 복구해 벽·이웃 조각·기존 배치가 남고 등록 맵도 보존되는지 확인한다. [room-editor.spec.ts:454](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/tests/e2e/room-editor.spec.ts:454) · [room-editor.spec.ts:51](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/tests/e2e/room-editor.spec.ts:51)

### 확인한 것

- 6장·10장 세트 각각에서 네 방향 이웃 조합 16개를 대조했다. **32개 모두** TS와 Python의 조각 번호와 대체 조각 사용 여부가 일치했다. Python 조각 표 시험 2개도 통과했다.
- 1판 방에 프롭을 놓은 입력과 벽 없는 2판 방에 인물을 추가한 입력으로 두 커밋의 앱 미리보기를 비교했다. 두 사례 모두 이미지 바이트, 크기, 원점이 같았다.
- 같은 칸의 벽과 출구가 충돌할 때 복구 선택지가 생기는지 두 커밋의 복구 함수로 대조했다. `826bef5`에서는 충돌이 나오지 않았고 `20f4099`에서는 `wall:1,1`이 나왔다. 이전 CLI는 새 `--wall`·`--exit` 인자를 거부했다. 추가된 TS·TSX 줄에서 명시적 `any`는 발견하지 않았다.
- 일반 저장 경로는 화면 갱신 전에 초안을 남기고 방의 `05-map/placement.json`을 갱신한다. 등록 맵 쓰기는 ‘게임에 넣기’ 경로에 있다. 이번 읽기 전용 리뷰에서는 파일을 수정하지 않았으며, 전체 Electron E2E·Godot 실행과 실제 프로세스 강제 종료는 재실행하지 않았다.