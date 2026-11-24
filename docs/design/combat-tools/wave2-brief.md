# 물결 2 지시서 (화면)

2026-11-24 · 리드 claude-a. 물결 1(형식·판정 통일·내 스킬 Godot 검사)은 끝났다: `wave1-progress.md`.

## 근거

- 화면 설계: `design.md` 2부(작업별 화면), 2-5(결정), 2-6(계약 이름 대응), 3부(시안 노트, 특히 3-3 바꾼 것·3-4 구현 주의)
- 시안: `proposal.html`(+`proposal.css`, `proposal.js`). 로컬로 열기: `python3 -m http.server 8431 --bind 127.0.0.1 --directory docs/design/combat-tools` → `/proposal.html`. 캡처는 `screenshots/`
- 형식·계산: `data-contract.md`. 물결 2에서 새로 넣는 형식은 이펙트 층·곡선·색 띠뿐이다(1절 이펙트 표)
- 지금 앱 디자인 기준: `design.md` 1부. 새 부품을 만들기 전에 거기 있는 부품을 쓴다

## 세 갈래와 파일 범위

같은 파일을 두 팀원이 고치지 않는다. 범위 밖 파일이 필요하면 고치지 말고 리드에게 말한다.

| 갈래 | 팀원 | 작업 | 파일 |
|---|---|---|---|
| 스킬 화면 | claude-b | S1 화면, S2 공격 범위 편집기, S3 프레임 미터 | `renderer/skills/*`(EffectSheet.tsx 빼고), `renderer/assets/play/{PlayNew,SkillFields,PlayLibrary}.tsx`, `play.css`, `renderer/gym/StageView.tsx`, `main/assets/hurtboxes.ts` |
| 이펙트 | codex-a | E1 층 묶음, E2 시간 곡선·색 띠, E4 쓰이는 자리에서 보기 | `renderer/skills/EffectSheet.tsx`, `renderer/assets/play/{EffectFields,EffectThumb}.tsx`, `renderer/gym/{effects.ts,effectsDraw.ts,effects.css,EffectsLab.tsx,playDraw.ts}`, `shared/playAssets.ts`의 이펙트 부분, `main/assets/playAssets.ts`의 이펙트 저장, `shared/mcpSchemas.ts`·`main/mcp/ops.ts`의 `save_effect` |
| gym 화면 | codex-b | G1 검사 표, G2 사건 줄, 판정 그림 무채색 통일(재생 쪽) | `renderer/gym/{SkillViews,CombatReplay,ArenaReplay,combatPlayback,ValueGraph,CombatLab,ArenaLab,GymTab,GymItemPage}.tsx·ts`, `combat.css`, `gym.css`, `main/gym/*`, `shared/{combat,arena,arenaCombat,arenaGeometry}.ts` |

- 리드가 미리 해 둔 것:
  - `SkillSheet.tsx`에 있던 `GodotView`·`MapView`·`GodotGuide`를 `renderer/gym/SkillViews.tsx`로 옮겼다. 스킬 화면은 그 둘을 가져다 쓴다.
  - 새 IPC 두 개를 만들었다. `saveHurtboxes`(스킬 화면 담당이 `main/assets/hurtboxes.ts`를 채움)와 `saveSkillChecks`(gym 담당이 `main/gym/checks.ts`를 채움)다. 지금은 둘 다 "아직 만들지 않았습니다"를 돌려준다.
- `shared/ipc.ts`·`shared/types.ts`·`preload/index.ts`는 리드 파일이다. 자기 IPC 한 줄의 타입만 고칠 수 있고, 새 채널이 필요하면 리드에게 요청한다.
- 스킬 화면 안의 "Godot에서 맞는지 검사"·"맵에서 싸워 보기" 보기 내용은 gym 담당이 만든다. 바깥 틀(보기 버튼, 오른쪽 열, 머리글)은 스킬 화면 담당이 만든다. `SkillViews.tsx`의 props를 바꾸면 두 사람이 `agent-team send`로 직접 맞춘다.

## 공통 규칙

- 브랜치 `combat-tools`. 커밋·push 하지 않는다.
- `examples/`의 등록 에셋(그림·동작·asset.json)과 거미 스킬·이펙트 파일을 고치거나 v2로 다시 저장하지 않는다. 거미 스킬의 공격 방식·4번 프레임·게임 시점은 사용자가 정한다. 시험은 테스트 픽스처나 새 시험용 파일로 한다.
- 상태는 글자로 보인다(테두리·줄무늬·색으로만 알리지 않음). 재생·선택 중 화면이 움직이지 않는다(자리 고정). 1440px·1100px에서 가로 넘침이 없어야 한다.
- 판정 그림(결정 1): 공격 = 흰 실선, 맞는 범위 = pearl 실선, 바닥점·닿은 곳 = 흰 십자, 늘 글자 표시. 맵 대상은 글자 A/B/C.
- 테스트는 "기능만": 바꾼 기능의 단위 테스트, 관련 e2e, 타입 검사. 수정이 다 끝난 뒤 한 번만 돌리고, 실패하면 고친 뒤 실패한 것만 다시 돌린다. 디버그용·캡처용 임시 실행은 하지 않는다.
- 포트 9333의 앱 창을 끄지 않는다. main 쪽 변경을 앱에서 확인하는 재시작은 리드가 한다.
- 진행 기록: `docs/design/combat-tools/wave2-<skills|effects|gym>.md`. 한 일, 바꾼 파일, 남은 일을 적는다. 한도가 차 가면 깔끔한 지점에서 멈추고 이 기록을 남긴다(이어받는 팀원이 읽는다).
- 끝나거나 막히면 `agent-team send claude-a`로 보고한다. 리드 입력란이 막혀 보내지지 않으면 진행 기록에 쓰고 끝낸다.
