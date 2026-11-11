# 02 픽셀로 옮기기 · draft_cave_stone

에셋 폴더: `art/make/draft_cave_stone/`. 결과 폴더: `02-pixel/`.
확인: 검사를 통과하면 다음 단계
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

디자인을 알려진 32×32 격자로 되돌린 뒤 16×16 타일을 고릅니다. 이음새 점수와 대표 질감을 비교하며 인물 배치나 투명 여백은 없습니다.
명령: `python3 tools/make/pixel.py <에셋 폴더>`. 꼭 남길 무늬를 놓쳤다면 `--offset X Y`로 논리 격자의 잘라낼 왼쪽 위 위치를 직접 정합니다.
