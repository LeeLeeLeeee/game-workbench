# 물결 4 G5 게임 본편 연결

2026-11-24 · codex-b

- 게임 실행 애드온이 저장한 v2 `skill.json`과 캐릭터 `asset.json`을 읽습니다. 직접 때림, 돌진, 투사체, 장판은 Godot 맵 검사와 같은 판정 코드를 씁니다. 공격 상자는 `Area2D`로 활성 프레임을 따라가고, 판정 코드는 공격 그룹마다 피격자에게 피해를 한 번만 줍니다. 타격 정지, 밀림, 경직과 연결된 소리를 처리합니다.
- 게임은 공격 시작, 피격, HP를 애드온에 잇습니다. 연결 함수와 신호는 `godot/addons/workbench_play/README.md`에 적었습니다. Godot 실행 애드온과 맵 검사에서 판정 그림을 무채색으로 그립니다. 구운 이펙트는 E3에서 연결할 자리이며, 지금은 실행 시점과 위치를 신호로 보내고 `구운 이펙트 없음`을 기록합니다.
- 로직 검사의 `게임과 연결`에서 두 애드온을 넣고, 연결 안내를 확인한 뒤 전투 장면을 고릅니다. 장면 루트에 `workbench_combat_case`가 없거나 스크립트 오류가 있으면 04에 이유를 표시합니다. 04를 마치면 스킬 화면의 `실행할 곳`에서 게임 장면을 선택할 수 있습니다. 내 스킬 4건은 선택한 장면에서 돌리고 공통 전투 규칙 6건은 고정 검사 장면에서 돌립니다. 앱이 열려 있는 동안 스킬 머리글에서 결과를 잰 곳을 볼 수 있고, 실행 기록은 게임 폴더의 `.workbench/combat-runs`에 남습니다.

## 바꾼 파일

- `godot/addons/workbench_play/{workbench_play,assets,combat,check,judgment_draw}.gd`, `README.md`
- `tools/gym/arena_runtime.gd`, `app/src/main/gym/{arenaRuntime,combat,ipc,playConnection}.ts`, `app/src/shared/gymPlayConnection.ts`
- `app/src/renderer/gym/{GymTab,GymItemPage,PlayConnection,SkillViews}.tsx`, `app/src/renderer/gym/playConnection.css`, `app/src/renderer/skills/SkillSheet.tsx`의 가져오기와 머리글 한 줄
- `app/src/renderer/gym/combatPlayback.ts`에서 설정이 없는 응답에 옆보기 기본값을 씁니다.

## 확인한 결과

- 임시 Godot 게임에서 네 가지 공격 방식, 투사체 벽 차단, 공격 그룹의 1회 피해, 소리 재생을 확인했습니다. 일반 게임 루프에서도 공격 프레임에 `Area2D`가 켜졌다가 꺼졌고, 피격 후 HP 감소와 밀림을 거쳐 행동 가능 상태로 돌아왔습니다.
- 임시 게임을 Electron 앱에 등록해 4단계를 진행했습니다. 연결 함수가 없는 장면에는 04에 이유가 나왔고, 연결한 장면에서는 내 스킬 4건과 공통 규칙 6건이 통과했습니다. `내 게임에서 통과`와 머리글 날짜, 저장 기록의 장면 경로를 확인했습니다.
- 앱 빌드와 타입 검사, Godot 회귀 시험 10건이 통과했습니다. `codex-skills-renderer`는 55건 중 53건 통과했고 미처리 예외가 사라졌습니다. 이펙트 화면 2건은 `모든 값 펼치기` 버튼을 찾지 못해 실패했습니다.
