---
name: make
description: 에셋 만들기를 한 에셋에 대해 이어서 돌립니다. 캐릭터는 디자인 → 픽셀 그림(부위로 움직일 캐릭터만 이어서 관절 → 부위), 아이템·프롭·재질·타일셋은 디자인 → 픽셀 그림 → 마무리, 맵은 디자인 → 칸 색상표 → 배치 초안입니다. 사용자가 "/make <char>"를 입력하면(예: /make goblin_sword) 씁니다. 앱의 "요청 저장"이 쓴 <game>/art/make/<char>/ 를 읽습니다. 종류 없는 옛 캐릭터 요청도 이어서 돌립니다.
---

# /make <char> · 에셋 만들기

`tools/make/RUNBOOK.md`를 읽고, 매 단계 `python3 tools/make/status.py prepare "<에셋 폴더>"`가 알려 주는 단계 지침(`tools/make/steps/<단계>.md`)을 따릅니다. 종류별 규칙(재질의 불투명 무늬, 타일셋 견본, 프롭 기준점, 맵 배치 초안 등)은 그 단계 지침에 있습니다. 공통 원칙은 `docs/asset-production-guide.md`, 그림 판단은 `docs/asset-rules.md`입니다.

Claude Code는 그림을 `tools/make/gen.sh`로 **메인 세션에서만** 생성합니다. 하위 에이전트에서는 절대 호출하지 않습니다. 디자인 후보를 만든 뒤에는 단계 지침대로 후보마다 미리보기(`pixel.py --preview`)를 남깁니다. 확인 지점에서는 멈추고 사용자에게 앱에서 확정하거나 후보를 고르라고 안내하며, 사용자를 대신해 확정하거나 이유를 적지 않습니다.
