# 물결 3 E5 새 재료 진행 기록

2026-11-24 · claude-a-2. 지시: 리드 claude-a. 근거: `plan.md` E5, `design.md` E5, 시안 `#effect`, 프로젝트 `CLAUDE.md`(휘두르기 궤적은 무기와 다른 층).

## 한 일 (끝남)

캐릭터에 거는 찌그러짐·떨림·색 덧칠은 지시대로 하지 않았다.

### 재료 넷 (effect v2 층의 `style`, v1 단일 이펙트로도 읽힘)

| style | 화면 이름 | 값 | 그림 |
|---|---|---|---|
| `slash` | 휘두르기 궤적 | color, lifeMs, radius, thickness, fromDeg, toDeg, sweep(%), squash(%) | 머리가 수명의 sweep% 동안 fromDeg에서 toDeg로 쓸고 간다. 꼬리는 따라오다 남은 시간에 머리까지 줄어든다. 머리 쪽이 두껍다. 0° = 바라보는 앞, +는 아래 |
| `lines` | 충격선 | color, lifeMs, count, inner, length, speed, spreadDeg | 선이 한 점에서 바깥으로 밀려나며 짧아지고 옅어진다. 선마다 시드로 각도·길이가 조금씩 다르다. 360°가 아니면 앞쪽을 가운데로 퍼진다 |
| `orb` | 투사체 몸통 | color, core, lifeMs, radius, pulse(%), pulseMs | 꽉 찬 픽셀 원이고 안쪽 절반은 core 색이다. 반지름이 맥동한다 |
| `streak` | 투사체 꼬리 | color, lifeMs, length, thickness, fade(%) | 나아가는 방향의 반대쪽으로 끌리는 줄. flip이면 오른쪽으로 끌린다. 끝으로 갈수록 가늘고 옅다 |

- 형식(`shared/playAssets.ts` 이펙트 부분):
  - EffectBody·PARAM_SPECS(값 범위)·TEMPLATES·STYLE_LABEL·새 STYLE_HINT(한 줄 설명)
  - 기본 붙는 곳: 궤적·몸통·꼬리는 공격자, 충격선은 접촉점
  - 검증(readParams, 슬래시의 시작 각도 = 끝 각도는 거절)
- 그리기(`shared/effectPixels.ts` `paintMaterial`):
  - 픽셀 콜백으로 그려서 앱 캔버스(playDraw)와 굽기(E3)가 같은 그림이 된다. 굽기의 테두리 계산도 같은 함수를 돌리므로 따로 고칠 곳이 없다(codex-a 확인).
  - 한 칸을 두 번 칠해도 진하기가 겹치지 않도록, 칸마다 가장 진한 값 하나만 낸다.
  - `effectsDraw.ts`는 재료별 분기가 없어 고치지 않았다.
- MCP(`shared/mcpSchemas.ts`): PARAM_SCHEMAS에 넷을 더했다. save_effect(v1·v2 층)와 시도 묶음의 이펙트 정의도 받는다.
- 화면:
  - `PlayNew.tsx` 새 이펙트 종류: 9개라 카드 격자 대신 칩 줄과, 고른 종류의 미리보기·설명 칸 하나(높이 고정)로 바꿨다.
  - `EffectFields.tsx` 값 칸: 색(몸통은 바깥 색·가운데 색), 숫자 칸은 PARAM_SPECS에서 나온다. 궤적에는 각도 규칙과 '무기 그림과 다른 층(fx.<이름>)에 둡니다', 몸통·꼬리에는 '날아가는 몸통 이펙트로 붙이면 공격 물체를 따라 그려짐 · 수명은 공격 물체 수명 이상'을 쓴다. 충격선도 시드 칸이 보인다.
  - 이펙트 화면의 층 재료 목록은 `STYLE_LABEL`에서 만들어져 새 재료가 저절로 나온다. EffectSheet.tsx는 고치지 않았다.
- 투사체 몸통·꼬리 재생:
  - 맵·Godot 검사 재생(`CombatReplay`, `ArenaReplay`, codex-b 파일)이 이미 `delivery.bodyEffect`를 공격 물체 자리에 `drawEffect(flip = 왼쪽으로 날아감)`로 그린다. 새 재료도 그 경로로 그려져서 호출을 고칠 것이 없었다.
  - 다만 bodyEffect를 고르는 화면이 없었다. 스킬 화면 `모든 값`의 공격 방식 아래에 `날아가는 몸통 이펙트`(없음 · 점으로 표시 / 이펙트 목록)를 더했다(`SkillFields.tsx`, `SkillSheet.tsx`가 이펙트 목록을 넘김). 몸통과 꼬리를 함께 쓰려면 한 이펙트에 두 층으로 둔다.

### 바꾼 파일

`shared/playAssets.ts`(이펙트 부분), `shared/effectPixels.ts`, `shared/mcpSchemas.ts`(PARAM_SCHEMAS·이펙트 유니온), `renderer/assets/play/{PlayNew,EffectFields,SkillFields}.tsx`, `play.css`, `renderer/skills/SkillSheet.tsx`(이펙트 목록 한 줄), 새 시험 `tests/unit/effect-materials.test.ts`, `tests/unit/workbench-mcp.test.ts`(재료 키 비교를 8종으로), `tests/e2e/skills.spec.ts`(E5 시험 1건).

### 테스트 (수정 끝난 뒤)

- 단위: effect-materials·workbench-mcp·play-assets·skill-feedback 28건 통과.
- e2e: skills.spec과 effects-lab을 함께 돌렸을 때 새 E5 시험 1건만 실패했다. 실패한 확인은 '끝 각도' 글자였는데, 이 값은 `모든 값`에 접혀 있어 화면에 없었다. 화면에 보이는 '반지름' 칸 확인으로 바꾼 뒤 skills.spec 12건이 통과했다. effects-lab은 첫 실행에서 통과했다.
- 타입: node·web 통과.

## 남은 것

- Godot 게임 쪽에서 새 재료를 그리는 일은 G5(codex-b)다. 굽기(E3)는 `paintMaterial`로 그대로 된다.
- 몸통·꼬리의 길이는 속도와 상관없이 값으로 정한다. 꼬리를 빠르기에 맞추려면 길이를 직접 맞춘다.
- 1440·1100px 캡처는 하지 않았다.
