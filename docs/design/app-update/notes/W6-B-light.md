# W6-B · 높이와 빛 (할 일 1: 설계 초안과 실험)

**문제.** 일반 쿼터뷰 게임과 다른 점 가운데 "높이와 빛 없음"(`plan-wave6.md`). Wave 5 끝 확인 6절과 다듬기 4: 둘레 앞 낮은 벽이 낭떠러지처럼 보이고, 벽 뒤 인물이 거의 다 가려져 위치를 놓치기 쉬움. 정해 둔 설계가 없음.

**원인.** 애드온 `godot/addons/workbench_play/map.gd`는 바닥, 그림자, 벽, 프롭, 출구만 그리고 빛(`CanvasModulate`, `PointLight2D`)과 가림 표시가 없음. 방 밖은 Godot 기본 배경색(`project.godot` `default_clear_color`)이라, 낮은 벽의 어두운 아래쪽이 배경과 이어져 끝이 안 보임.

**한 것.**
- 설계 초안 `docs/design/light-height/design.md`. 권함: 벽 뒤 인물 실루엣(4표 중 4), 빛 내는 소품과 방 밝기(3). 고르시면: 바깥 바닥(2). 빼기: 단과 계단(2, 큼). 진 것: 방 전체 색만(1), 벽 밑단(1), 통째로 가려졌을 때 앞 벽 옅게(1).
- Godot 실험: 복사본 `~/agent-lab/games/.wb-w6b/ink-archive`(Wave 5 끝 확인 복사본을 `.git` 없이 다시 복사), 서고 첫 방 3, 2배 따라가기 카메라, 480×270 화면 17장.
- 판정: Codex(codex-b, gpt-6.1-terra medium)와 Claude Sonnet 하위 에이전트, 쌍마다 좌우를 바꿔 두 번씩. Codex는 첫 판정 24번 중 20번 오른쪽을 골라 순서에 끌림.

**테스트.** 코드 변경 없음(설계와 실험만). 단위 테스트, typecheck, E2E는 돌리지 않음. Godot 실행 17번 모두 오류 0줄(첫 촛대 그림 불러오기 오류 3줄은 `Image.load_from_file`로 고친 뒤 다시 찍음).

**남은 것.**
- 실루엣을 빛과 함께 쓰는 방법(마스크)은 Godot에서 확인하지 않음. 실험 셰이더는 빛을 켜면 몸 전체를 덮음(`exp/raw/sil-lit-behind2.png`).
- Codex에게 준 판정 그림 파일 이름이 방식 이름을 담고 있었음. Claude에게는 중립 이름으로 줌.
- 빛을 팔레트로 맞춘 화면, 불씨 광부 게임은 찍지 않음.
- 바깥 바닥과 실루엣·빛의 애드온 변경은 `map.gd`를 고치므로 구현 A와 순서를 맞춰야 함.

**손댄 파일.**
- `docs/design/light-height/design.md`
- `docs/design/light-height/exp/` (`godot/` 실험 스크립트와 촛대 그림, `raw/` 화면, `judge/` 판정 쌍과 답, 비교 그림 4장, `sheets.py`)
- `docs/design/app-update/notes/W6-B-light.md`

# W6-B (가) · 높은 단과 계단 자세한 설계

**문제.** 사용자가 높이와 빛 네 방식을 모두 고름(2026-11-30). 높은 단과 계단은 설계가 3-4절 모형뿐이었음.

**한 것.** `docs/design/light-height/design.md` 7절. 칸 높이 0–3단(`heights`, `heightStep`, `stairs`, `heightFaces`, 높이 있는 방만 3판), 계단은 칸에 칠하는 표시(계단 표시 프롭과 비교), 통행은 칸 사이 경계에서 판정, 단 조각은 칸 가운데 기준 정렬, 인물과 프롭은 `c + 4 + (y − c) ÷ 4`, 단 위 그림자, 방 편집 높이 도구, `heightRules.json`으로 앱·Python·Godot 일치 시험, 게임 API(`height_at`, `can_move`, `place`, `ground_of`), 나누기(A: 형식·방 편집·미리보기, B: Godot 그리기·이동).

**확인.** Godot 4.7에서 `y_sort_origin`은 `TileData`에만 있고 `Node2D`, `CanvasItem`, `Sprite2D`에는 없음(`ClassDB.class_get_property_list`로 확인). 그래서 인물은 정렬 자리에 두고 그림만 올리는 `place`로 정함. 정렬 식과 계단 그림은 Godot 화면으로 아직 확인하지 않음.

**테스트.** 문서만. 시험 없음.

**손댄 파일.** `docs/design/light-height/design.md`, `docs/design/app-update/notes/W6-B-light.md`
