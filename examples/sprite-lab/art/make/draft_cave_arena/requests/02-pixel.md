# 02 칸 색상표 · draft_cave_arena

에셋 폴더: `art/make/draft_cave_arena/`. 결과 폴더: `02-pixel/`.
확인: 검사를 통과하면 다음 단계
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

명령: `python3 tools/make/pixel.py <에셋 폴더>`. 선택한 컨셉을 16×12 색상표로 줄입니다. 타일 한 칸이 픽셀 하나이며 팔레트에 맞춥니다. 쿼터뷰는 투명 여백·단색 배경을 제외한 마름모 테두리로 격자를 찾습니다. 자동 판독이 안 되면 컨셉 픽셀 기준 마름모 경계 상자를 `--box X Y W H`로 지정합니다. 스프라이트가 아니므로 03-clean·04-touch와 외곽선·부스러기 정리를 건너뜁니다.
