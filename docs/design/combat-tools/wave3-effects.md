# 물결 3 이펙트

- 굽기 전 화면 수정. 보기 버튼 줄의 크기를 고정하고 비활성 사유는 아래에 한 번 표시합니다. 크기 곡선은 세 점과 가운데 점 끌기, 실제 픽셀 크기 띠를 표시합니다. 관련 스킬 E2E 2건 통과.
- MCP README의 `save_skill` 바로 아래에 `bake_effect`를 추가했습니다. `workbench-mcp` 단위 시험 8건 통과.

## E3 굽기와 Godot 재생

- 이펙트 화면의 **굽기** 카드에서 시드를 정하고 마지막 굽기 시각, 현재 설정과 일치 여부, 층별 칸 수·크기·기준점을 봅니다. `bake_effect`는 해시, 층별 산출물과 건너뛴 이유를 반환합니다.
- 층마다 `baked/<sourceHash>/`에 PNG와 SpriteFrames를 쓰고, 모든 파일을 쓴 뒤 `baked/latest.json`을 갱신합니다. 같은 입력은 이전 시각과 손수정까지 보존해 재사용합니다. 원본 `sheet.png`도 보존합니다. 피격자 색을 쓰는 층과 공격자의 이동 이력이 필요한 잔상은 이유를 반환합니다.
- Godot 애드온은 최근 굽기와 원본이 맞으면 저장된 시간에 셀을 재생합니다. 층별 전투·동작 사건, 지연, 기준점, 따라가기와 앞뒤 순서를 적용합니다. 이미 설치한 애드온은 게임 코드를 보존하도록 새 버전과 합쳐야 합니다. Godot 내보내기에서 동적으로 읽는 JSON과 시트 리소스를 포함하는 방법을 애드온 README에 적었습니다.
- 확인 결과는 관련 단위 시험 65건, Godot 1건, 이펙트 화면 E2E 2건 통과입니다. Node·렌더러 타입 검사와 `git diff --check`도 통과했습니다. Godot 시험에서는 가져오기 전 PNG와 가져온 SpriteFrames 재생, 동작 사건의 지연과 중복 제거, 뒤집힌 기준점의 추적, 굽기가 낡았을 때 건너뛰는 동작을 확인했습니다.

## 바꾼 파일

- 굽기와 공용 픽셀 그리기. `app/src/main/assets/{effectBake,playAssets,ipc}.ts`, `app/src/shared/{effectBake,effectPixels,ipc,types}.ts`, `app/src/preload/index.ts`, `app/src/renderer/gym/{playDraw,effectsDraw}.ts`.
- 화면과 MCP. `app/src/renderer/skills/{EffectSheet,EffectBakeCard}.tsx`, `app/src/shared/{mcpCatalog,mcpSchemas}.ts`, `app/src/main/mcp/ops.ts`, `tools/workbench-mcp/README.md`.
- 실행 애드온. `godot/addons/workbench_play/{workbench_play.gd,baked_effects.gd,README.md}`, `app/src/main/gym/playConnection.ts`.
- 검증. `app/tests/unit/effect-bake.test.ts`, `app/tests/godot/effect-bake.test.ts`, `app/tests/e2e/skills.spec.ts`의 이펙트 템플릿 시험.

새 재료 E5는 claude-a-2가 맡았습니다. 앱 미리보기와 굽기가 공용 픽셀 그리기를 호출하는 위치를 전달했습니다.
