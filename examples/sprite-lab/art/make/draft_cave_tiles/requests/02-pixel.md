# 02 픽셀로 옮기기 · draft_cave_tiles

에셋 폴더: `art/make/draft_cave_tiles/`. 결과 폴더: `02-pixel/`.
확인: 검사를 통과하면 다음 단계
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

투명 여백 또는 단색 바탕과 다른 영역의 경계에서 참조 견본을 찾아 자르고 지정한 논리 격자로 되돌려 팔레트에 맞춥니다. 견본 안의 타일 위치는 바꾸지 않습니다. 쿼터뷰는 마름모 면만 불투명하게 남깁니다. 영역을 찾지 못하거나 비율·픽셀 블록이 다르면 원인과 다시 요청할 내용을 확인합니다.
명령: `python3 tools/make/pixel.py <에셋 폴더>`
