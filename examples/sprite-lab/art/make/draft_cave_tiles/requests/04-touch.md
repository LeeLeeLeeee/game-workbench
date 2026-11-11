# 04 손질 · draft_cave_tiles

에셋 폴더: `art/make/draft_cave_tiles/`. 결과 폴더: `04-touch/`.
확인: 픽셀 그림
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

견본의 픽셀과 각 경계를 Aseprite로 손질합니다. patches.json에 바꾼 칸을 기록합니다. image_gen으로 다시 그리지 않습니다. 격자·팔레트·알파 검사를 통과하면 needs_review로 멈추고 사용자의 픽셀 그림 확정을 기다립니다.
명령: `python3 tools/make/touch.py <에셋 폴더>`
