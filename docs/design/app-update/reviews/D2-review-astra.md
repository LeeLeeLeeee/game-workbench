P1 6건, P2 6건, P3 1건

## P1

**1. 조립된 벽 그림에서는 가려진 조각을 잘라낼 수 없습니다.** 2-6절·7단계  
한 칸이 32px이면 높은 벽 조각은 32×80px인데, 이웃 조각의 시작점은 가로 16px, 세로 8px만 이동합니다. ㄱ자 벽이나 닫힌 방을 한 장에 그리면 앞 조각이 뒤 조각의 픽셀을 덮습니다. 좌표를 정확히 알아도 그 픽셀은 복원할 수 없습니다. **제작 원본에서는 조각을 겹치지 않는 칸에 하나씩 그리고, 잘라낸 조각으로 방을 조립해 이음과 가림을 검사해야 합니다.** [설계:132](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:132) · [설계:158](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:158) · [map_geometry.py:146](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/map_geometry.py:146)

**2. 설계에 적힌 로더 입력으로는 앞쪽 낮은 벽을 그릴 수 없습니다.** 2-2·2-6·4-2절  
`wallPieces`의 번호는 각 벽 세트 안에서만 유효합니다. 어느 세트인지, 높은 벽인지 낮은 벽인지는 `walls`에 있는데, 로더가 읽는 필드 목록에서 `walls`가 빠졌습니다. 벽 층을 만드는 절에도 `walls.png`만 나옵니다. 칸마다 **세트·높이·조각 번호**를 함께 읽도록 정하고, 같은 번호의 높은 벽과 낮은 벽을 한 장면에 놓아 그림과 정렬 기준점을 확인해야 합니다. [설계:86](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:86) · [설계:169](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:169) · [설계:307](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:307)

**3. 먹물 서고의 주인공은 제안된 출구 신호를 발생시키지 않습니다.** 4-1·4-4·4-5절  
도래는 `AnimatedSprite2D`이고, 걸을 수 있는 칸이면 직접 `position`을 바꿉니다. 물리 몸체의 `Area2D` 진입만 기다리면 도래가 문에 와도 신호가 오지 않습니다. 현재 게임은 문이 열린 동안 주인공과 문 사이의 거리를 계속 확인하므로, 이미 문 앞에 서 있을 때 열려도 진행됩니다. 로더에 발밑 좌표로 현재 출구를 조회하는 방법을 두고, **열린 문에 접근하는 경우와 서 있는 자리에서 문이 열리는 경우**를 모두 검사해야 합니다. 불씨 광부의 열린 문 표시도 게임이 바꿀 수 있어야 현재 문 그리기 코드를 걷어낼 수 있습니다. [설계:323](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:323) · [actor.gd:1](/Users/iyeonghyeon/agent-lab/games/ink-archive/scripts/actor.gd:1) · [librarian.gd:37](/Users/iyeonghyeon/agent-lab/games/ink-archive/scripts/librarian.gd:37) · [archive.gd:90](/Users/iyeonghyeon/agent-lab/games/ink-archive/scripts/archive.gd:90) · [mine_room.gd:229](/Users/iyeonghyeon/agent-lab/games/ember-miner/scripts/mine_room.gd:229)

**4. 기존 맵을 읽을 수 있어도 기존 방을 그대로 플레이할 수는 없습니다.** 2-8·4-5절·구현 1–2단계  
맵 형식 1판을 열면 모든 지형이 `walk`이고 출구가 없습니다. 먹물 서고 첫 방의 먹물 통행 금지, 출구 `(15, 6)`, 시작점과 적 출현점은 게임의 별도 방 파일에 있습니다. 옛 등록 타일셋에도 어느 두 지형을 잇는지 기록되어 있지 않습니다. 이 상태에서 2판으로 저장하고 새 로더로 바꾸면 먹물 위를 걷고 방을 나갈 수 없게 됩니다. **두 게임의 첫 방을 각각 전환 사례로 정해** 방 파일과 타일셋 대응표를 옮기고, 바닥·통행·출구·출현점을 전환 전후로 비교해야 합니다. 제작 폴더도 대응표도 없는 맵은 사용자가 재료를 지정한 뒤 다시 내보내도록 해야 합니다. [설계:209](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:209) · [먹물 서고 room_1.json:7](/Users/iyeonghyeon/agent-lab/games/ink-archive/data/rooms/room_1.json:7) · [불씨 광부 room_1.json:7](/Users/iyeonghyeon/agent-lab/games/ember-miner/data/rooms/room_1.json:7) · [map_tiles.gd:9](/Users/iyeonghyeon/agent-lab/games/ink-archive/scripts/map_tiles.gd:9)

**5. 방을 다시 열면 승인된 배치의 위치와 앞뒤 순서를 복원할 수 없습니다.** 2-2·3-4·5-1절  
승인안은 칸 맞춤을 끈 픽셀 배치와 배율을 지원하고, 발밑의 **화면 y좌표**가 같으면 나중에 놓은 것이 앞에 섭니다. 그런데 프롭에는 정수 칸 `x, y`만 있고, `actors`와 `props`를 나눠 저장하면 기사와 바위를 어느 순서로 놓았는지 사라집니다. 다시 찍은 발밑 `feet`도 설계상 로더가 읽지 않습니다. 프롭의 기준 칸과 픽셀 오프셋·배율, 두 종류에 공통인 배치 순서, 출력 장면이 쓸 발밑을 명시해야 합니다. 같은 높이에 기사와 바위를 번갈아 놓고 **저장 전·다시 연 앱·Godot** 세 화면을 비교하면 검증할 수 있습니다. 승인된 프롭 충돌 윤곽 표시도 방 편집 화면에 유지해야 합니다. [설계:45](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:45) · [map.ts:69](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/map.ts:69) · [배치 승인안:23](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/placement/design-notes.md:23) · [배치 승인안:61](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/placement/design-notes.md:61) · [설계:351](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:351)

**6. 방을 다시 등록하면 이전 확인 장면의 구도까지 바뀝니다.** 3-4·4-6절  
승인안에서는 바위를 옮겨 두 번째 장면을 내보낸 뒤에도 첫 번째 장면을 이전 구도로 열 수 있어야 합니다. D2의 `room.tscn`은 매번 최신 `map.json`과 바닥 그림을 읽습니다. 따라서 장면 파일 자체를 보존해도 첫 장면의 바위가 움직입니다. 실행 중인 게임은 최신 방을 읽게 두고, 확인용 장면은 내보낸 시점의 배치와 바닥을 참조하게 해야 합니다. 검수할 때는 두 장면을 모두 다시 열어 각각의 구도와 수작업 수정이 남았는지 확인해야 합니다. [설계:340](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:340) · [배치 제안서:38](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/placement/proposal.md:38) · [배치 디자인 메모:88](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/placement/design-notes.md:88)

## P2

**1. 불씨 광부의 충돌 띠를 지우면 적의 순찰과 방 양끝 경계도 사라집니다.** 4-3·4-5·6절  
게임은 한 줄로 이어진 발판의 양 끝을 `passages`에 저장합니다. 적은 그 끝에서 돌아서고, 넉백을 받아도 발판 밖으로 밀려나지 않습니다. 방 좌우에는 맵 바깥까지 뻗는 별도 충돌벽도 있습니다. 새 `pass`에서 연속 발판의 범위를 구하는 방법을 제공하거나 그 계산을 게임에 남긴다고 명시해야 합니다. 발판 아래에서 뛰어오르기, 끝에서 순찰 방향 바꾸기, 방 좌우 이탈을 각각 확인해야 합니다. [설계:315](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:315) · [mine_room.gd:72](/Users/iyeonghyeon/agent-lab/games/ember-miner/scripts/mine_room.gd:72) · [enemy.gd:129](/Users/iyeonghyeon/agent-lab/games/ember-miner/scripts/enemy.gd:129) · [enemy.gd:218](/Users/iyeonghyeon/agent-lab/games/ember-miner/scripts/enemy.gd:218)

**2. 갱도 지형을 생략하는 것만으로는 불씨 광부의 투명 바닥이 나오지 않습니다.** 2-5·6절·구현 1단계  
현재 Python 도구는 모든 칸에 바닥을 먼저 깔고, 그 바닥의 불투명 영역으로 반 칸 옮긴 경계층을 자른 뒤 겹칩니다. 광부 게임은 갱도 픽셀을 지운 **경계층 한 장만** 씁니다. 기존 합성 순서에서 갱도 칸만 건너뛰면 경계의 바위가 잘리거나, 투명해야 할 곳에 밑의 바위가 보일 수 있습니다. `draw:false`일 때 맵 외곽을 자르는 기준과 밑바닥 합성 순서를 정하고, 광차를 얹기 전의 `map-ground.png`를 현재 게임의 바위층과 투명도까지 비교해야 합니다. [설계:122](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:122) · [map_geometry.py:229](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/map_geometry.py:229) · [map_geometry.py:255](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/map_geometry.py:255) · [mine_room.gd:174](/Users/iyeonghyeon/agent-lab/games/ember-miner/scripts/mine_room.gd:174)

**3. 앱에서 직접 만든 방은 현재 제작 목록의 형식 검사를 통과하지 못합니다.** 3-3절·구현 4·9단계  
D2는 `05-map`만 있는 방을 제작 중 목록에 표시하고 다시 열겠다고 합니다. 현재 앱과 Python은 등록된 단계 순서 전체를 검사하며, 맵에 허용된 순서는 `01-design → 02-pixel → 05-map`입니다. 직접 만든 방을 제작 기록에서 어떻게 구별하고 저장·등록할지 먼저 정해야 합니다. 빈 방 하나로 **생성 → 앱 종료 → 목록에서 다시 열기 → 게임에 넣기**까지 확인하면 벽이나 배치 도구 없이 독립 검증할 수 있습니다. [설계:246](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:246) · [workflowRules.json:9](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/rules/workflowRules.json:9) · [files.ts:584](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/files.ts:584) · [status.py:126](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/status.py:126)

**4. 기존 테스트를 통과해도 새 로더와 쿼터뷰 가림은 검증되지 않습니다.** 4-2·5-3절·구현 2·7·8단계  
서고 검사는 옛 `MapTiles.render()`를 직접 부르고, 광부 검사는 옛 `room.geometry` 아래에서 두께 9px짜리 사각형을 찾습니다. 전자는 새 로더가 고장 나도 통과할 수 있고, 후자는 같은 동작을 `TileMapLayer`로 구현해도 실패할 수 있습니다. 기존 그림은 비교 기준으로 두고 새 로더를 직접 여는 검사를 추가해야 합니다. 벽 제작 UI에 앞서 높은 뒷벽·낮은 앞벽·문틀을 손으로 배치한 작은 방에서 **인물이 뒷벽 앞에 보이는지, 앞벽이 발만 가리는지, 게임 크기에서 출구를 눈으로 찾고 그 칸으로 통과할 수 있는지** 확인하는 편이 좋습니다. 5-3절의 보행 확인에는 조작 가능한 시험용 인물이 필요합니다. 4-6절의 확인 장면은 정지 그림만 세웁니다. [설계:340](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:340) · [설계:402](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:402) · [map_tiles_check.gd:23](/Users/iyeonghyeon/agent-lab/games/ink-archive/tests/map_tiles_check.gd:23) · [mine_map_check.gd:52](/Users/iyeonghyeon/agent-lab/games/ember-miner/tests/mine_map_check.gd:52) · [쿼터뷰 리뷰:10](/Users/iyeonghyeon/agent-lab/game-workbench/docs/game-cycles/review-quarterview-astra.md:10)

**5. 색상표 단계에서 고친 칸이 기존 배치에 반영되는 규칙이 없습니다.** 3-2절·구현 3단계  
현재 배치 도구는 `05-map/placement.json`이 있으면 그 파일을 먼저 읽습니다. 배치 단계의 입력 변경 검사도 `02-pixel/pixel.png`만 봅니다. 새 `terrain.json`을 추가하더라도, 이미 배치한 방에서는 사용자가 색상표 단계에서 바로잡은 발판이 예전 갱도로 남을 수 있습니다. 확정한 `terrain.json`을 배치의 입력으로 기록하고, 이후 배치 단계에서 사람이 따로 칠한 칸을 어떻게 유지할지 정해야 합니다. 두 단계에서 서로 다른 칸을 한 번씩 고친 뒤 다시 열어 보면 두 수정의 보존 여부가 드러납니다. [설계:234](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:234) · [map.py:188](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/map.py:188) · [status.py:65](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/status.py:65)

**6. 47장 타일셋은 현재 견본에서 위 재질의 변형을 한 장도 더 얻을 수 없습니다.** 2-7절·구현 6단계  
저장소의 섬 견본 전체에 현재 연결값 계산을 적용해 셌습니다. 16장 형식은 순수 위 재질 칸이 20개지만, 47장 형식에서 이웃까지 전부 위 재질인 칸(`255`)은 **기본 타일로 쓸 한 칸뿐**입니다. 47장에서는 그림이 비슷해서 탈락하기 전부터 추가 후보가 없습니다. 47장에도 위 재질 변형을 제공하려면 견본에 순수 영역을 늘리거나 별도로 그린 변형을 받을 자리가 필요합니다. 옛 타일셋은 변형 없이 기본 한 장으로 그리는 검사를 유지하면 됩니다. [설계:183](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:183) · [tilesetRules.json:202](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/tilesetRules.json:202) · [tileset_geometry.py:42](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/tileset_geometry.py:42) · [tileset.py:35](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/tileset.py:35)

## P3

**1. 지금 사용자에게 필요한 질문은 확인 장면과 실제 게임 등록을 합칠지입니다.** 8절  
질문 3은 “버튼 이름을 바꿀까요?”보다 **“배치를 확인하는 순간 실제 게임의 방 데이터도 교체되어도 될까요?”**라고 물어야 선택의 결과가 드러납니다. 색상표 확인은 이미 D2 지시사항입니다. 낮은 벽은 두 방식의 견본을 본 뒤 외형 선호가 갈릴 때 묻고, 벽 세트의 내부 형식과 출현점 조회 방식은 설계자가 정할 수 있습니다. 실제 게임 프로젝트 전환은 복사본 검증 뒤에 별도로 결정하면 됩니다. [설계:422](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md:422) · [brief-D2.md:19](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-D2.md:19) · [배치 사용자 답:59](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/placement/proposal.md:59)

## 확인한 것

프롭을 뺀 바닥을 한 장 내보내고 프롭을 별도로 세우는 방향은 두 게임이 직접 작성한 타일 그리기를 대체할 수 있습니다. 먹물 서고에 높은 뒷벽·낮은 앞벽·읽히는 출구를 두는 방향도 기존 리뷰가 지적한 **방 구조의 깊이 부족**에 맞습니다. 인물 그림의 시점과 공격 방향은 기존 리뷰에서 별도로 확인된 원인입니다. [map_geometry.py:261](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/map_geometry.py:261) · [먹물 서고 room.gd:29](/Users/iyeonghyeon/agent-lab/games/ink-archive/scripts/room.gd:29) · [불씨 광부 mine_room.gd:181](/Users/iyeonghyeon/agent-lab/games/ember-miner/scripts/mine_room.gd:181) · [쿼터뷰 리뷰:3](/Users/iyeonghyeon/agent-lab/game-workbench/docs/game-cycles/review-quarterview-astra.md:3)

실제 등록본도 읽어 확인했습니다. 먹물 서고 첫 맵은 16×12칸·프롭 6개, 불씨 광부 첫 맵은 30×8칸·프롭 1개이며 둘 다 맵 형식 1판과 16장 타일셋을 씁니다. 파일 변경 없이 검토했고, Godot 실행과 새 벽의 실제 가림은 검증하지 않았습니다. [archive_room/map.json:2](/Users/iyeonghyeon/agent-lab/games/ink-archive/assets/characters/archive_room/map.json:2) · [mine_room/map.json:2](/Users/iyeonghyeon/agent-lab/games/ember-miner/assets/characters/mine_room/map.json:2)