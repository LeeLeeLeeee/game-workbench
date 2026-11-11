# 02 픽셀로 옮기기 · iron_sword

에셋 폴더: `art/make/iron_sword/`. 결과 폴더: `02-pixel/`.
확인: 검사를 통과하면 다음 단계
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

고른 디자인을 논리 픽셀로 되돌리고 팔레트에 맞춥니다. 16×16 캔버스 안에서 1px 여백을 남겨 비율을 유지해 맞추고 가운데 놓습니다. 키 대신 fits를 검사합니다.
명령: `python3 tools/make/pixel.py <에셋 폴더>`
결과: `02-pixel/pixel.png`
