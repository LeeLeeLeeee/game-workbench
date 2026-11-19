# 03 자동 정리 · iron_sword

에셋 폴더: `art/make/iron_sword/`. 결과 폴더: `03-clean/`.
확인: 검사를 통과하면 다음 단계
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

팔레트·알파·외곽선·부스러기를 자동 정리합니다. 뼈대는 쓰지 않습니다.
명령: 02의 `python3 tools/make/pixel.py <에셋 폴더>`가 02 성공 바로 뒤에 이어서 실행하고 03으로 기록합니다. `python3 tools/make/clean.py <에셋 폴더>`는 03만 따로 다시 돌릴 때만 씁니다.
결과: `03-clean/clean.png`
