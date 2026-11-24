# 물결 3 S4 판정 기록 · 2026-11-24

앱과 Godot는 `hits`의 그룹별 피해를 사용한다. 투사체와 장판은 생성 후 경과 시간이 `[fromAgeMs, toAgeMs)` 안에 있을 때 해당 그룹을 판정한다. 한 시전에서 같은 대상과 그룹의 접촉은 한 번 처리하고, 방어 중 사망해도 HP는 접촉에서 한 번만 바꾼다.

동작 사건은 지정 프레임에 들어갈 때 시전당 한 번 기록한다. 연출 조각은 지연 뒤 실제 실행 시간에 원인 사건 번호와 함께 기록한다. 조각을 지정한 타격 정지·흔들림·번쩍임은 같은 역할의 기본값을 대체한다. 실행 애드온은 소리와 구운 이펙트를 재생하며, 게임이 맡는 카메라 흔들림과 캐릭터 번쩍임은 `combat_event` 신호에 실행 값과 함께 전달한다.

E3 구운 층은 같은 시전의 `motionId`를 읽는다. 연출 조각이 그 동작 사건을 조건으로 이펙트를 실행하면 같은 조건의 층은 조각이 실행된 시점부터 자신의 지연을 센다. 나머지 층은 실행 이후 같은 시전의 조건에 맞는 사건을 기다린다.

## 바꾼 파일

- 앱 판정과 검사 · `app/src/shared/{arena.ts,arenaCombat.ts,combat.ts}`, `app/src/main/gym/combatCases.ts`
- 앱 재생과 검사 화면 · `app/src/renderer/gym/{CombatReplay.tsx,ArenaReplay.tsx,SkillViews.tsx,combatPlayback.ts,playDraw.ts}`
- Godot 판정과 재생 · `tools/gym/arena_runtime.gd`, `godot/addons/workbench_play/{combat.gd,workbench_play.gd,baked_effects.gd,README.md}`. Godot 검사기는 실행 애드온의 `combat.gd`를 `arena_combat.gd`로 복사해 같은 판정을 쓴다.
- 사건 계약과 Godot 회귀 시험 · `data-contract.md`, `app/tests/godot/{s4-judgment.test.ts,effect-bake.test.ts}`

## 검증

- 임시 게임을 실제 Electron 앱에서 열어 G1 네 사례가 모두 통과하고 ‘앱 계산 같음’으로 표시되는 것을 확인했다. 앞발 안 사례에 `HP 60 → 57`, 400ms 동작 사건과 403ms 흔들림 조각이 표시됐다.
- Godot 4.7 시험 4건이 통과했다. 직접 때림의 중복 상자·방어·사망·타격 정지, 투사체와 장판의 100ms·101ms 구간 경계에서 앱과 Godot 사건 기록을 비교했다.
- E3 고리와 E5 `slash`·`lines`·`orb`·`streak`를 임시 Godot 프로젝트에서 가져와 재생했다. E5 네 층은 10ms 동작 사건으로 예약된 조각이 15ms에 실행된 뒤 각각의 지연을 거쳐 17ms에 나타났다. 가져온 셀에 픽셀이 있고 재생 중 다음 셀로 넘어가는 것도 확인했다.
- 관련 단위 시험 75건, Electron 회귀 시험 3건, TypeScript 검사, `git diff --check`가 통과했다. 실행과 시험에 임시 게임을 사용했으며 예제 게임은 원본 자료를 읽는 데만 썼다.
