# 05 아이템 저장 · iron_sword

에셋 폴더: `art/make/iron_sword/`. 결과 폴더: `05-item/`.
확인: 마무리
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

확정한 픽셀 그림에서 최종 아이콘을 저장합니다. 그림을 바꾸려면 픽셀 그림을 다시 요청합니다.
먼저 04-touch/review/grip.png의 그림과 좌표 눈금을 보고 손잡이의 잡는 점을 정해 --grip X Y로 전달합니다. 실행 뒤 05-item/review/grip.png의 표시를 보고 잡는 위치를 확인합니다. 앱에서 받은 grip 수정은 05-item/grip.json에 반영되어 매 실행 우선 적용됩니다.
명령: `python3 tools/make/item.py <에셋 폴더>`
결과: `iron_sword.png` (1배), `iron_sword.aseprite` (한 레이어), `item.json` { size, grip: [x, y] | null }, `05-item/review/`.
검사: 1px 여백 안에 들어감, 팔레트 밖 색 0개, 외곽선 끊김 없음. 1배·4배로 밝고 어두운 바탕에서 검토합니다.
needs_review로 쓰고 마무리 확정을 기다립니다.
