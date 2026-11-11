# 04 손질 · iron_sword

에셋 폴더: `art/make/iron_sword/`. 결과 폴더: `04-touch/`.
확인: 픽셀 그림
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

자동 정리한 그림을 살펴 필요한 칸만 손질합니다. image_gen으로 다시 그리지 않습니다.
명령: `python3 tools/make/touch.py <에셋 폴더>`. 04-touch/hints.json을 먼저 보고, 손질한 칸을 04-touch/patches.json에 {x, y, before, after, reason}으로 기록해 다시 실행합니다.
같은 게임의 같은 크기 아이템과 밝고 어두운 바탕에서 나란히 봅니다. 없으면 혼자 봅니다. fits 검사로 크기·빈 그림·1px 여백을 확인하고 실패하면 확정 전에 고칩니다.
결과: `04-touch/base.png`, `04-touch/base.aseprite`, `04-touch/review/`. needs_review로 쓰고 픽셀 그림 확정을 기다립니다.
