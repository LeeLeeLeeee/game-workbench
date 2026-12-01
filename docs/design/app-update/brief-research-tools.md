# 다른 게임 제작 도구를 참고한 기능 조사 (codex-b)

2026-12-01 · 리드 claude-b. 사용자 요청: "다른 게임 제작 툴을 레퍼런스 삼아서 우리 툴에 있으면 좋을 기능을 조사해 줘. 지금은 픽셀 아트만 되는데, 2D에도 픽셀 아트가 아닌 것들이 있잖아. 그런 게임이나 이펙트, 하여튼 혼합할 수 있는 것." 한국어로 씁니다. 매뉴얼(`brief-manual.md`) 다음에 합니다.

## 알아야 할 지금 상태

- Workbench는 에셋을 픽셀 아트로 만듭니다(디자인 → 픽셀 그림 → 부위 리그 → 애니메이션, 재질·타일셋·프롭, 방 편집, 스킬과 이펙트). 규칙은 `docs/asset-rules.md`, `docs/asset-production-guide.md`, 제작 단계 `tools/make/RUNBOOK.md`.
- 게임은 Godot 4.7이고, 앱이 게임 폴더에 애드온(`godot/addons/workbench_play`)을 넣어 방, 전투, 이펙트를 엽니다.
- 앞으로 할 일 정리: `~/Sync/game-workbench-wave7/next-work.html`(앱이 맡을 범위에 따라 갈리는 큰 일들), `docs/design/app-update/followups.md`.

## 조사할 것

1. **비교 도구:** 2D 게임 제작에 쓰는 도구와 엔진 편집기에서, 에셋을 만들고 게임에 넣는 흐름을 봅니다. 예: Aseprite, Pyxel Edit, LDtk, Tiled, Spine, DragonBones, Live2D, Rive, Godot 편집기 자체(AnimationPlayer, 셰이더, 파티클), GameMaker, Construct, RPG Maker, Unity 2D(스프라이트 셰이프, 2D 라이트, 2D 애니메이션), 이펙트 도구(EmberGen, Effekseer, Pixel FX Designer). 이 목록에 얽매이지 않고 관련 있는 것을 고릅니다.
2. **픽셀 아트가 아닌 2D:** 손그림·벡터·고해상도 일러스트, 뼈대(스켈레탈) 애니메이션, 메시 변형, 2D 조명과 노멀맵, 셰이더 이펙트, 파티클, 화면 후처리(블룸, 색 보정). 그리고 **혼합**: 픽셀 아트 캐릭터 위에 매끄러운 이펙트나 빛, 고해상도 배경과 픽셀 캐릭터, 픽셀 스냅과 해상도 처리. 이런 혼합을 쓴 실제 게임 예시(이름과 무엇을 섞었는지).
3. **Workbench에 맞춰 보기:** 위에서 나온 기능마다 Workbench의 어느 흐름에 들어갈 수 있는지(제작, 애니메이션, 방 편집, 스킬·이펙트, 게임에 넣기), 지금 무엇이 있고 무엇이 없는지(코드와 문서를 읽고 판단), Godot 4.7에서 기본으로 되는지, 에이전트(그림 AI 포함)가 맡을 수 있는 부분과 사람이 해야 하는 부분, 크기(작음/중간/큼).

## 남길 것

- `docs/design/research/tools-and-non-pixel.md`(같은 `docs/manual` 브랜치에 커밋해도 됨). 맨 앞에 권하는 것 다섯 이하와 이유, 그 뒤에 도구별 표와 기능별 표, 혼합 게임 예시, 출처 링크.
- 보여 줄 페이지: `~/Sync/game-workbench-research/index.html`(그림이 있으면 상대 경로).
- `~/.codex/skills/clear-writing/SKILL.md`대로 다듬습니다. 확인하지 못한 사실은 "확인 안 함"이라고 적습니다.
- 끝나면 `agent-team send claude-b`로 페이지 경로와 권하는 것 목록만 보냅니다.
