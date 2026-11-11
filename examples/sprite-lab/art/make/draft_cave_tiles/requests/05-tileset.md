# 05 타일셋 저장 · draft_cave_tiles

에셋 폴더: `art/make/draft_cave_tiles/`. 결과 폴더: `05-tileset/`.
확인: 마무리
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

명령: `python3 tools/make/tileset.py <에셋 폴더>`. 확정한 04-touch/base.png는 바꾸지 않습니다. 공유 마스크 표의 각 유형이 처음 나오는 칸에서 타일을 추출합니다.
타일은 bitmask 오름차순, 한 줄 8장입니다. tileset.json에 index, bitmask, atlas, source와 Godot terrain peering bit 대응을 저장합니다. 16장은 반 칸 옮긴 별도 레이어에 네 데이터 칸으로 타일을 고르는 dual-grid이며 Godot의 칸별 terrain 칠하기로 만들 수 없습니다. 칸마다 칠하려면 47장 MATCH_CORNERS_AND_SIDES를 씁니다. 47장의 순수 아래 재질은 lower.png로 따로 저장합니다.
최초 조립 때만 공유 경계 픽셀을 union-find로 묶고 각 묶음에서 가장 많은 기존 팔레트 색으로 맞춥니다. 내부 픽셀은 보존합니다. 바뀐 좌표·색과 수는 harmonize.json 및 tileset.json의 harmonized에 남기며 review/harmonized.png의 분홍 표시로 확인합니다.
가능한 모든 이웃 쌍의 맞닿는 RGBA 픽셀을 정확히 비교합니다. 두 재질의 색으로 각 타일의 모서리와 변 구성도 검사합니다. tileset.json의 mismatches와 review/island.png를 확인합니다. 앱이 고른 타일 번호는 0부터 시작하며 아래 재질은 -1입니다. 수정 표시는 05-tileset/edits.json에 전달되며 일반 다시 요청 때 지웁니다.
Aseprite에서 작업본 05-tileset/tiles.png와 필요한 lower.png를 고친 뒤 같은 PNG에 내보내고 재실행합니다. 작업본은 다시 요청해도 유지합니다. 루트 tiles.aseprite는 실행할 때 작업본으로 다시 만듭니다. 확정한 견본은 수정하지 않습니다.
결과: tiles.png, lower.png, tileset.json, tiles.aseprite, 05-tileset/review/island.png. 손수정 뒤 이웃 경계만 실패하면 사용자가 200자 이내 이유를 적어 확정할 수 있습니다. 다른 검사 실패는 고친 뒤 통과해야 합니다. 편집 파일만 실패하면 도구 실행과 PNG 내보내기를 확인하며 타일을 표시할 필요가 없습니다. needs_review로 멈추고 마무리 확정을 기다립니다.
