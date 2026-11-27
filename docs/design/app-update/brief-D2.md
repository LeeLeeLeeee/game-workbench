# 설계 D2: 맵·벽·배치 통합

당신은 Workbench 앱(Electron, TypeScript, 게임 제작 도구)의 설계자입니다. 한국어로 씁니다. 코드와 문서는 읽기만 하고, 설계 문서 하나만 씁니다: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md`. 다른 파일은 만들거나 고치지 않습니다.

## 배경

사용자는 이 앱으로 장르 게임 두 개(먹물 서고: 2.5D 쿼터뷰, 불씨 광부: 2D 횡스크롤)를 만들어 앱의 빈 곳을 찾았습니다. 빈 곳 순위 1위가 "맵과 방"(14건)입니다. 사용자는 쿼터뷰 게임이 "전혀 쿼터뷰 같지 않다"고 했고, 리뷰와 논의 끝에 벽은 타일로 만들고 문과 기둥만 프롭으로 두기로 했습니다. 자료(모두 `/Users/iyeonghyeon/agent-lab/game-workbench/` 아래):
- `docs/game-cycles/features.md`의 보완 3(맵 형식과 제작·배치 단계), 추가 1(쿼터뷰 벽), 추가 4(바닥 타일 변형 섞기)
- `docs/game-cycles/gaps-grouped.md`의 "6. 맵과 방"과 "5. 타일셋" 절, `docs/game-cycles/gaps.md`의 해당 줄
- `docs/game-cycles/review-quarterview-astra.md`(쿼터뷰답지 않은 이유 리뷰)
- 기존 배치 설계: `docs/design/placement/`(proposal.md, brief.md, design-notes.md, 사용자 답)
- 지금 맵 형식: `docs/character-maker-architecture.md` 4-8절(타일셋), 4-9절(맵)만. 코드는 `tools/make/map.py`, `tools/make/map_geometry.py`, `tools/make/tileset.py`와 앱의 맵 화면
- 두 게임이 맵을 붙이며 게임 코드로 채운 것: `~/agent-lab/games/ink-archive/scripts/map_tiles.gd`, `data/rooms/room_1.json`, `~/agent-lab/games/ember-miner/scripts/mine_room.gd`

## 문서에 담을 것

1. 한 문단 결론
2. 맵 형식(`map.json`)과 타일셋 형식의 바뀌는 칸: 막힌 칸(지형별 통행), 출구 자리, 소품을 뺀 바닥 그림, 쿼터뷰 벽(키 큰 벽 타일: 뒤쪽 두 면 곧은 벽, 바깥·안쪽 모서리, 끝 마감 6–10장, 정렬 기준), 문틀 프롭, 바닥 타일 변형과 섞는 비율. 예전 맵과의 호환
3. 제작 흐름: 대표 방 하나는 디자인 → 칸 색상표 → 배치로 AI가 만들고, 나머지 방은 완성된 타일셋, 벽, 프롭으로 앱에서 직접 칠하고 놓는 "방 편집·배치" 모드. 칸 색상표 단계에 사람 확인 지점 두기. 기존 배치 설계(캐릭터와 소품 놓기)와 합치는 방법
4. Godot 내보내기: `TileMapLayer`와 y-sort로 벽과 인물의 가림, 막힌 칸의 충돌, 출구. 게임 코드가 지금 직접 채우는 것을 앱이 대신 하게
5. 화면 스케치(글로): 방 편집 화면, 벽 칠하기, 미리보기에서 인물을 놓아 가림 확인
6. 횡스크롤(옆모습) 게임에서는 어떻게 되는지
7. 구현 단계 나누기(작게, 순서대로)와 각 단계의 테스트, 위험
8. 정하지 못한 것과 사용자에게 물을 것

특정 상용 게임의 이름, 그림, 화면을 베끼지 않습니다. 추측은 추측이라고 쓰고, 코드에서 확인한 것은 파일:줄을 붙입니다.
