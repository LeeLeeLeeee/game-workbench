# 05 재질 저장 · draft_cave_stone

에셋 폴더: `art/make/draft_cave_stone/`. 결과 폴더: `05-material/`.
확인: 마무리
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

확정한 04-touch/base.png는 바꾸지 않습니다. 1개 변형을 가로로 만들되 반복 방향의 가장자리 픽셀은 첫 타일과 정확히 같게 유지합니다. 내부에 눈에 보이는 의도적인 무늬 차이를 줍니다.
명령: `python3 tools/make/material_tile.py <에셋 폴더>`. 첫 실행은 팔레트 색으로 작은 무늬 덩어리 초안을 만듭니다. Aseprite에서 05-material/tiles.png의 무늬를 의도적으로 손질하고 재실행하세요. 변형끼리 내부의 최소 1.5%(최소 4칸)가 색 차이 8 이상 달라야 합니다. 앱에서 고른 변은 05-material/edits.json에 전달됩니다. 다시 요청해도 작업본과 수정 표시는 이어받습니다.
각 변의 색 차이를 내부 이웃 차이의 75백분위와 비교합니다. 겹친 가장자리는 주의입니다. material.json의 변별 점수·허용값과 반복 확인 그림을 보고 판단하세요. 이음새만 실패했다면 사용자가 짧은 이유를 적어 확정할 수 있습니다. 크기·색·빈 칸·변형·가장자리는 통과해야 합니다. needs_review로 멈추고 직접 확정하지 않습니다.
결과: `tiles.png` (타일을 가로로 놓은 줄), `material.json` (크기·반복 방향·변형 수·변별 이음새 검사), `05-material/review/tiled-3x3-4x.png`. needs_review로 멈추고 마무리 확정을 기다립니다.
