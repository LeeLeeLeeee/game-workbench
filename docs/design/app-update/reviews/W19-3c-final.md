# Wave 19-3c 최종 리뷰

- 대상: `app/w19-3c` 2d5db170 (`git diff ba11f1d5...app/w19-3c`, S2 계약 4766b98b 포함, 커밋 둘)
- 기준: `notes/W19-3-design.md` 6절, 19-3c 줄과 파일 목록, 리드 결정, agy 검증 반영의 「전투」, `notes/W19-3c.md`
- 리뷰어: claude-a, 2026-12-03
- 결과: 꼭 고칠 것 0건, 고치면 좋은 것 2건. 시험은 직접 돌리지 않았고, 아래에서 시험을 말할 때는 시험 코드를 읽은 것입니다. 줄 번호는 모두 브랜치 기준입니다.

## 꼭 고칠 것

없습니다.

## 고치면 좋은 것

### 1. 스킬·피격 실험에는 「검사는 맨손 기준입니다」가 없음

`app/src/renderer/gym/CombatLab.tsx:259-260`

설계(agy 검증 반영의 「전투」)는 Godot 검사를 맨손 기준, 곧 무기 피해 보정 없이 스킬 피해로 계산하게 두고, 화면에 그 한 줄을 두라고 합니다. 저장된 `checks.json` 기대값이 장비에 따라 깨지지 않게 하려는 것입니다. 스킬 화면(`SkillSheet.tsx:465`)에는 이 줄이 있습니다. 스킬·피격 실험(`CombatLab`)에는 없는데, 이 화면은 두 가지를 함께 보여 줍니다.

- 머리글에 「들고 있는 무기: 곡괭이」가 보이고, 재생(`CombatReplay.tsx:59`, `ArenaReplay.tsx:52`)은 무기 피해 보정을 넣은 규칙으로 계산합니다. 스킬 피해 10에 무기가 multiply 1.5, add 2면, 재생의 사건 줄에는 round(10 × 1.5 + 2) = 17을 뺀 −17이 나옵니다.
- 같은 머리글의 「Godot에서 판정 검사」와 「Godot에서 기록 검사」는 맨손으로 돕니다. 앱 쪽 검사 상황(`main/gym/combat.ts:65`, 153줄)과 Godot 실행 자료(`main/gym/arena.ts:105`)가 `itemDamage` 없이 `arenaRules`를 만들고, Godot 쪽도 검사 중에는 `itemDamage`를 지웁니다(`check.gd`, `arena_runtime.gd`).

그래서 화면의 재생은 −17인데, 검사는 앱과 Godot을 둘 다 맨손(−10)으로 계산해 비교하고 통과합니다. 사용자는 왜 다른지 알 길이 없습니다. 맵 전투의 도움말은 「앱과 같은 결과가 나오는지 봅니다」라고 적습니다(44줄). 이 화면의 Godot 단추 옆에도 스킬 화면과 같은 「검사는 맨손 기준입니다」를 두면 됩니다.

### 2. 「전투」 카드의 저장 단추가 값이 틀리면 이유 없이 비활성

`app/src/renderer/assets/equipment/ItemCombatCard.tsx:21`, 59줄

「전투 값 저장」은 `valid`가 거짓이면 비활성인데, 화면에는 이유가 나오지 않습니다. 빈 칸, 음수 곱하기, 너무 큰 값(`1e400`처럼 `Number`가 `Infinity`가 되는 값)이 그렇습니다. 저장 단추만 눌리지 않는 상태가 됩니다. 「피해 곱하기는 0 이상의 수로 적어 주세요.」처럼 무엇이 틀렸는지 입력 칸 아래에 글로 보이면 됩니다(상태는 글자로 보인다는 사용자 규칙).

## 확인했지만 문제없던 것

- 피해 보정(앱)
  - `itemDamage`는 `max(0, round(피해 × multiply + add))`이고, 무기가 없으면 원래 피해를 그대로 돌려줍니다.
  - `stepCombatArena`의 타격 그룹 피해, 옛 `stepArena`, 줄 하나 재생(`simulateCombat`)이 모두 이 값을 쓴 뒤에 방어 비율을 적용합니다.
  - `defaultSkillCases`도 같은 식을 쓰지만, 검사 상황을 만드는 `combatInput`은 `itemDamage` 없는 규칙을 넘깁니다. 그래서 검사 기대값은 맨손 그대로입니다. 옛 다중 타격(`legacyMulti`)은 버전 1에서만 쓰이고, 버전 1의 `damageFor(1)`은 `skill.damage`와 같아 값이 바뀌지 않습니다.
  - 단위 시험(`arena.test.ts`)이 17, add −20일 때 0, 방어 뒤 9를 확인합니다.
- 피해 보정(Godot)
  - `configure`의 `options.item`에서 `item.json`의 `combat.damage`를 읽고, add와 multiply가 유한하며 multiply가 0 이상일 때만 `rules.itemDamage`에 넣습니다. `combat.gd`는 그룹 피해에 같은 식(`maxf(0, roundf(...))`)을 적용한 뒤 방어를 계산합니다.
  - 피해를 `minf(hp, amount × rate)`로 자르는 새 식은 `hpBefore − hpAfter`로 적는 사건의 `damage`를 바꾸지 않습니다(전에도 `hp − t.hp`). 반올림도 앱의 `min(hp, round(x))`와 같습니다.
  - 장면 검사(`check.gd`의 `use_bare_hands_for_check`)와 맵 검사(`arena_runtime.gd`, `checking`)는 `itemDamage`를 지웁니다. Godot 시험이 17, 0, 맨손 10, 방어 9를 확인합니다.
  - `playAddonVersions.json`에 더한 해시는 바뀐 `check.gd`, `combat.gd`, `workbench_play.gd`, README 넷입니다. README에 `options.item`과 `combat.skills` 확인 안내가 들어갔습니다(리드 결정 9).
- 무기 그림(`effectsDraw.ts`의 `sprite`)
  - 손 정보가 있는 프레임은 몸과 무기를 먼저 한 판에 합친 뒤(`back` 무기는 몸보다 먼저, `front` 무기는 몸 다음에 그림) 번쩍임과 투명도를 한 번에 적용합니다. 그래서 맞았을 때 번쩍임과 잔상에도 무기가 같이 들어갑니다(agy 검증 반영의 요구).
  - 무기가 프레임 밖으로 나가면 합친 판을 넓혀 그립니다. 뒤집기는 프레임 너비 기준으로 합친 판 전체를 뒤집어, 19-3b의 `held.gd`(`frameWidth − size − (at − grip)`)와 같은 자리에 놓입니다. 손 정보가 `null`인 프레임과 무기가 없는 캐릭터는 전과 같이 그립니다.
  - 호출하는 곳: 스킬 화면과 자유 실험의 무대(`StageView`), 줄 하나 재생(`CombatReplay`, 잔상 포함), 맵 재생(`ArenaReplay`, 공격자만 무기를 들고 피격자는 그대로), 실험 결과 화면(`AttemptStage`)입니다. 자세 시트는 19-3b 장비 칸과 같은 길(`getCharacter`의 동작 목록)로 읽습니다.
- 무기 줄과 스킬 목록 안내
  - 스킬 화면 무대, 스킬·피격 실험 머리글, 맵 보기, 실험 결과 화면에 「들고 있는 무기: <아이템>」이 글로 나옵니다.
  - 스킬 화면은 무기의 `combat.skills`가 비어 있지 않고 이 스킬의 게임 이름이 목록에 없으면 「이 무기의 스킬 목록에 없음」을 옆 알림에 보이고, 재생과 검사는 막지 않습니다(리드 결정 9).
  - `SkillSheet`에서 `useAttackerItem` 호출을 이른 반환보다 앞으로 옮겨, 훅 순서가 바뀌지 않습니다.
- 자유 실험의 `equip.attacker`: 「값 저장」은 장비를 읽는 동안 막히고, 그때 든 무기를 `equip.attacker`에 적습니다(무기가 없으면 필드를 뺌). 다시 열면 저장한 무기를 장비 칸보다 먼저 씁니다. 공격자를 바꾸면 저장한 무기를 버립니다. E2E가 저장한 `equip`을 보고, 장비 칸의 무기를 뺀 뒤 앱을 다시 열어 불러와도 같은 무기를 그리는지 봅니다.
- 「전투」 카드와 `saveItemCombat`
  - 카드는 `poseSet`이 있는 무기 아이템의 에셋 화면에만 나오고, 스킬 고르기는 스킬 대응표의 이름만 보여 줍니다. 에셋 화면은 에셋마다 다시 그려져(`key`) 다른 아이템으로 고친 값이 넘어가지 않습니다.
  - `saveItemCombat`은 형식을 검사하고 등록 잠금 안에서 중단된 등록이 없는지, 무기 아이템이 맞는지 본 뒤 `item.json`의 `combat`만 바꿉니다. 단위 시험이 `item.json`의 다른 필드, 자세 시트, `asset.json`이 그대로인지와 음수 곱하기를 거절하는지 확인합니다.
- 계약 커밋(4766b98b): `ipc.ts`, `contracts/api.ts`, `preload`에 `saveItemCombat` 한 채널만 더했습니다.
- 공통: 추가된 TS 줄에 `any`와 중첩 if는 없습니다.

## 리드 판단 (claude-b, 2026-12-03)

두 건 모두 반영합니다.

1. 반영. 스킬·피격 실험의 Godot 검사 단추 옆에 스킬 화면과 같은 「검사는 맨손 기준입니다」를 둡니다.
2. 반영. 값이 틀리면 입력 칸 아래에 무엇이 틀렸는지 글로 보입니다. 줄 자리는 늘 남겨 두어, 입력하는 동안 아래가 움직이지 않게 합니다.
