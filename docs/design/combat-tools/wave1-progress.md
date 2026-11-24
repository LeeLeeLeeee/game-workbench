# 전투 도구 물결 1 진행 기록

- 범위와 브랜치를 확인했다. 계약 4절의 저장·스캔, 판정·재생, 검사 분리 순으로 진행한다.
- 지정된 타입 검사와 테스트는 구현을 마친 뒤 실행한다.

## 1. 파일 읽기와 저장

- v1 스킬과 실험 묶음을 읽고 v2 스킬만 저장하도록 바꿨다. MCP 저장에 공격 방식, 프레임 상자, 기준점과 에셋 참조 검증을 연결했다.
- 변경 파일은 `shared/{playAssets,combat,arena,experiments,mcpSchemas,mcpCatalog}.ts`, `main/assets/playAssets.ts`, `main/mcp/ops.ts`, `tools/gym/gym.py`다.

## 2. 동작 상자와 시점

- 캐릭터 동작에 맞는 상자를 전달했다. 필드 누락, 빈 배열, 잘못된 형식을 구분한다. 설정에서 시점을 읽고 기본값을 옆보기로 연결했다. 스킬 생성·편집에 공격 방식 선택을 추가했다.
- 변경 파일은 `shared/types.ts`, `main/workbench.ts`, `main/assets/{layout,scan}.ts`, `main/gym/{ipc,service}.ts`, `renderer/assets/play/{PlayNew,SkillFields}.tsx`, `renderer/skills/AttemptStage.tsx`다.
- 앱과 Godot는 검사 사례에 전달된 시점과 맞는 상자를 쓴다.

## 3. 시간·판정·기준점

- 앱과 Godot에 1ms 단위 판정과 그룹별 접촉 기록을 연결했다. 재생에서 활성 도형과 접촉·바닥 기준점을 읽고, 다음 시전이 가능한 시각을 사건으로 남긴다.
- 변경 파일은 `shared/{arena,arenaCombat,arenaGeometry,combat}.ts`, `renderer/gym/{ArenaReplay,CombatReplay}.tsx`, `renderer/gym/combatPlayback.ts`, `tools/gym/{arena_runtime,arena_combat}.gd`다.

## 4. 검사 구성과 저장

- 내 스킬과 고정 프로브가 각자의 입력·로그·결과를 남긴다. 스킬 폴더의 기대값이 있으면 그대로 쓰고, 없으면 기하 조건에서 기본 사례를 만든다.
- 변경 파일은 `main/gym/{arena,arenaRuntime,combat,combatCases,experiments}.ts`, `tools/gym/combat_probe.gd`다. 기존 편집·설정·검사 흐름을 연결한 파일은 `renderer/gym/{ArenaLab,CombatLab,EffectsLab}.tsx`, `renderer/skills/SkillSheet.tsx`, `renderer/settings/SettingsDialog.tsx`다.
- 테스트 폴더의 스킬 저장 픽스처를 v2로 맞췄다. 변경 파일은 `app/tests/unit/{play-assets,experiments,workbench,workbench-mcp}.test.ts`, `app/tests/godot/combat.test.ts`, `app/tests/e2e/{arena,combat-lab,skills,workbench-mcp}.spec.ts`다. 이 작업에서 예제의 등록 에셋은 편집하지 않았다.

## 5. 검증

- 첫 실행에서 단위 테스트 100건 중 97건, Godot 테스트 2건 중 2건, E2E 18건 중 16건이 통과했다.
- 타입 오류를 고친 뒤 타입 검사가 통과했다. 스킬과 실험 픽스처를 고친 뒤 실패한 단위 테스트 3건이 통과했다.
- v1 장판의 벽 앞 사례에서 기존 여러 타를 허용하고, 전투 재생 테스트를 새 접촉 시각 문구에 맞췄다. 실패한 E2E 2건은 재실행에서 모두 통과했다.
- 최종 확인은 타입 검사 통과, 단위 테스트 100/100, Godot 2/2, E2E 18/18이다. 실패한 검사만 재실행했다. 기존 Electron 창은 포트 9333에서 계속 실행 중이다.

## 6. 검사 범위와 후속 작업

- 여러 그룹이 시간차를 두고 닿는 스킬의 기본 ‘앞발 안’ 사례는 첫 그룹의 1회 접촉을 검사한다. 후속 그룹이나 총 피해를 독립적으로 확인하는 기대값은 `checks.json`에 넣을 수 있다. v1 반복 타격의 기본 벽 사례는 벽 정지와 빗나감 여부를 확인한다.
- 맵 전투의 기존 ‘Godot에서 기록 검사’ 버튼도 `gymCombatRun`을 통해 내 스킬과 공통 사례를 실행한다. 맵 조작 기록 자체를 비교하는 옛 사례는 별도의 내부 검사 코드에 있다.
- 이펙트 층·곡선 및 구운 시트, 동작 사건·연출 조각·여러 타 시간표, 일반 gym 사건 연동과 새 MCP 도구는 계약의 후속 물결에서 진행한다.
- `agent-team send claude-a`는 리드의 입력란에 작성 중인 글이 있어 첫 전송과 1분 뒤 재전송 모두 실패했다.

## 7. 리드 확인 (2026-11-24 22:17)

- 앱을 새 코드로 다시 띄운 뒤(포트 9333) `window.wb.gymCombatRun`으로 거미 skill-2를 돌렸다. 파일은 고치지 않고, 메모리에서만 화면의 `withDelivery`와 같은 방식으로 v2 근접(`melee`)으로 바꿨다.
- 파일 그대로(v1, 방식 없음): "공격 방식이 미정입니다" 메시지로 거절한다. 의도한 동작이다.
- 근접으로 바꾼 뒤: 내 스킬 4건(앞발 안, 끝 밖, 벽 앞, 빈 바닥)과 공통 6건이 모두 통과했다. 4건 모두 "앱과 Godot 일치"다. 기록은 `examples/sprite-lab/.workbench/combat-runs/2026-11-24T13-17-07-783Z-c89ee9a0/`에 있다.
- 앞발 안 사례에서 명중은 340ms, 4번 그림(animFrame 3)에서 난다. 다시 시전 가능은 1180ms(동작 910 + 정지 90 + 회복 180)다.
- 거미 skill.json은 그대로 v1이다(방식 없음, 전진 6px).
