# 02 픽셀로 옮기기 · draft_cave_rock

에셋 폴더: `art/make/draft_cave_rock/`. 결과 폴더: `02-pixel/`.
확인: 검사를 통과하면 다음 단계
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

16×24 논리 픽셀로 맞춥니다. 위와 양옆은 1px를 비우고 비율을 유지해 줄인 뒤 가운데 맞춰 맨 아래 바닥선에 놓습니다. 키 대신 fits를 검사합니다.
명령: `python3 tools/make/pixel.py <에셋 폴더>`
