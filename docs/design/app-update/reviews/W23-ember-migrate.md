막을 것 0, 고칠 것 0, 넘길 것 1

# 불씨 광부 스킬 대응표 이전 리뷰

- 대상: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/emb-migrate.patch`(15파일). 검사 기록은 같은 폴더의 `emb-before/`와 `emb-after/`입니다. 원본 `~/agent-lab/games/ember-miner`의 작업 폴더를 바탕으로 만든 패치입니다. 원본에 `git apply --check`로 그대로 들어가는 것을 확인했습니다.
- 방법: 패치와 원본 파일, 앱 main(c3b66f00)의 애드온과 앱 코드를 읽기만 했습니다. 원본과 사본은 고치지 않았습니다. 게임 검사와 창 모드 화면 비교는 직접 돌리지 않았고, 리드가 남긴 검사 기록만 읽었습니다.
- 줄 번호는 원본 기준입니다. 패치가 더한 코드는 「패치 N행(파일)」처럼 패치 파일의 줄 번호와 바뀐 파일을 함께 적었습니다.
- 「대응표」는 이번에 게임 폴더에 생긴 `workbench-skills.json`입니다. 게임 행동 이름(예: `crab_slam`)마다 스킬 id와 `skill.json` 경로를 적습니다.

두 스크립트는 전과 같은 스킬 파일을 찾고, 소리를 읽는 곳은 영향을 받지 않습니다. 갱신한 애드온은 앱 main과 바이트까지 같고, 이 게임이 부르는 애드온 함수와도 맞습니다.

## 넘길 것

### 1. 대응표에서 `crab_slam` 이름을 빼면 바위게 준비가 오류로 멈춥니다

이제 앱 스킬 화면의 **게임에서 부르는 이름**에서 이름을 빼거나 바꿀 수 있습니다(`skillNames.ts` `setSkillNames`). `crab_slam`이 대응표에서 빠지면 `Assets.skill_path("crab_slam")`은 빈 문자열을 돌려줍니다. 그런데 `enemy.gd`는 바위게의 공격을 애드온 노드(`crab_play`, `WorkbenchPlay`)로 돌리면서, 이 값을 확인하지 않고 바로 그 노드의 `configure`에 넘깁니다(패치 1168행(`enemy.gd`)). 그러면 `WorkbenchPlay.configure`는 「v2 skill.json이 필요합니다」 오류를 남기고 거절하고, `skill`은 빈 사전으로 남습니다. 이어지는 `crab_play.skill.damage`(`enemy.gd:51`)가 없는 키를 읽어 스크립트 오류가 나고, 바위게 준비 함수가 그 자리에서 멈춥니다.

전에도 `data/assets.json`에 `crab_slam`이 없으면 `roles.crab_slam`에서 같은 식으로 멈췄으므로, 이번 이전으로 나빠진 것은 아닙니다. 다만 전에는 앱이 그 표를 고치지 않았고, 이제는 사용자가 앱에서 고칠 수 있습니다. 주인공 쪽 `attacks.gd`는 빈 경로면 `null`을 돌려 그 공격만 나가지 않으므로 멈추지 않습니다.

이름을 일부러 빼야 생기는 일이라 넘깁니다. 고친다면 README 예시처럼 경로가 비었는지 먼저 보고 바위게 공격 연결을 건너뛰면 됩니다. 이때 `enemy.gd:177`도 `crab_play`를 `null` 확인 없이 쓰므로 함께 봐야 합니다. 바위게를 공격 연결 없이 돌리는 경로가 맞게 도는지는 확인하지 않았습니다.

## 리드가 보라고 한 것

| 물은 것 | 결과 | 근거 |
| --- | --- | --- |
| 두 스크립트가 전과 같은 스킬 경로를 찾는지 | 찾습니다. 대응표의 이름 6개(`hero_attack_red`, `hero_special_red`, `hero_attack_blue`, `hero_special_blue`, `hero_swap`, `crab_slam`)는 `data/assets.json` `skills`의 키와 같고, 각 `path`도 같은 `skill-N/skill.json`입니다. `Assets.skill_path`는 이름과 스킬 id의 형식, 대응표의 `version`이 1인지, 저장된 `path`가 스킬 id로 만든 경로(`res://assets/skills/<id>/skill.json`)와 같은지, 그 파일이 있는지를 차례로 보고 그 경로를 돌려줍니다. 여섯 항목 모두 이 조건을 통과합니다(`skill-1`–`skill-6`이 원본에 있음). 게임이 넘기는 이름은 `data/forms/red.json`과 `blue.json`의 `skills`, `main.gd`의 `"hero_swap"`, 시험의 `hero_attack_red`이고, 모두 대응표에 있습니다 | 패치 113-131행(`assets.gd`), 1172-1206행(`workbench-skills.json`), `data/assets.json`, `data/forms/*.json` |
| 못 찾을 때 동작 | `attacks.gd`는 전과 같습니다. 전에도 표에 없으면 빈 문자열을 받아 `_runtime`이 `null`을 돌려줬습니다. 지금은 파일이 없거나 표가 틀린 경우에도 빈 문자열을 받으므로, 전처럼 빈 파일을 JSON으로 읽다가 오류가 나는 일이 없어졌습니다. 실패한 이름은 캐시하지 않아 부를 때마다 대응표를 다시 읽지만, 이름이 빠졌을 때만 그렇습니다. `enemy.gd`는 위 넘길 것 1입니다 | `attacks.gd:70-76`, 패치 1146행(`attacks.gd`) |
| `roles`를 지운 영향 | 없습니다. `roles`는 `attacks.gd` 안 세 곳(선언, `bind`, `_runtime`)과 `enemy.gd` 한 곳에서만 썼고, 다른 스크립트와 시험은 `combat.roles`를 읽지 않습니다 | `grep` 결과 |
| `data/assets.json`을 계속 읽는 곳(소리) | 영향이 없습니다. 패치는 `data/assets.json`을 고치지 않습니다. `mine_hud.gd`는 이 파일의 `sounds`만 읽습니다(`player_hurt`, `swing`, `hit`, `swap`). 이 파일을 읽는 스크립트는 원래 `attacks.gd`, `enemy.gd`, `mine_hud.gd` 셋뿐이었습니다 | `mine_hud.gd:15-22` |
| 애드온 갱신이 앱 것과 같은지, 게임에서 손본 코드가 사라지지 않는지 | 같고, 사라지지 않습니다. 갱신 뒤 애드온 파일 10개(README 포함)는 앱 main의 `godot/addons/workbench_play/`와 git 해시가 같습니다. 갱신 전 게임의 애드온 파일 8개도 모두 앱의 지난 판(2026-11-24–12-01)과 해시가 같았습니다. 그래서 게임 쪽에서 손본 곳은 없었습니다. `judgment_draw.gd`는 바뀌지 않았습니다. 새로 생긴 `.uid` 두 개는 게임 안의 다른 uid와 겹치지 않습니다 | `git hash-object`와 `git log --find-object` 대조 |
| 맵 로더(`map.gd`)와 게임이 맞는지 | 맞습니다. 게임은 `mine_room.gd:151`에서 `open(folder, {collision_layer, platform_thickness: 9, side_boundaries, asset_root})`로만 부르고, 이 옵션들은 그대로입니다. 바뀐 것은 세 가지입니다. 첫째, `map.json`을 읽을 때 크기를 더 엄격하게 봅니다. 게임과 시험의 맵 19개는 모두 크기가 양의 정수 두 개여서 통과합니다. 둘째, 방 그림(`pictures`)을 그리게 됐습니다. 이 맵들에는 `pictures`가 없어 아무것도 더하지 않습니다. 셋째, 바깥 바닥 규칙이 바뀌었습니다. 이 규칙은 쿼터뷰에서만 돌고 이 게임의 맵은 모두 옆모습입니다. 이름이 바뀐 `_build_outside_floor`는 애드온 안에서만 부릅니다 | `mine_room.gd:151`, 패치 494-590행, 881-995행(`map.gd`) |
| 전투 쪽 변경과 게임이 맞는지 | 맞습니다. 무기 피해 보정은 `options.item`을 넘길 때만 켜지는데, 게임은 넘기지 않습니다. 피해 계산은 피해량을 남은 HP로 자르도록 바뀌었습니다. 하지만 게임이 읽는 `event.damage`는 전에도 `hpBefore - hpAfter`였고, `hpAfter`도 같습니다. 그래서 `main.gd:174`, `enemy.gd:54`, 시험이 받는 값이 같습니다. 피격 동작을 `asset.json`의 `reactions`에서 기본으로 읽게 됐지만, 이 게임 캐릭터의 `asset.json`에는 `reactions`가 없습니다. 장면 검사(`check.gd`)가 새로 부르는 `use_bare_hands_for_check`는 `Play`로 확인한 노드에서만 부르고, `main.gd`의 `workbench_combat_case`는 애드온의 `WorkbenchPlay`를 돌려줍니다 | 패치 246-276행(`combat.gd`), 1060-1117행(`workbench_play.gd`), `attacks.gd:176-206` |
| 검사 기록 | 리드가 남긴 바꾸기 전과 뒤의 기록 16개씩(가져오기, 검사 5개, 장면 시험 8개, 창 모드 2개)에는 `SCRIPT ERROR`, `Parse Error`, `ERROR`, `WARNING` 줄이 하나도 없습니다(읽기만 함) | `emb-before/*.log`, `emb-after/*.log` |

## 그 밖에 확인한 것

- **두 곳에 남는 표:** `data/assets.json`의 `skills`는 그대로 남지만 이제 읽는 코드가 없습니다. 앞으로 앱에서 이름을 바꾸면 `workbench-skills.json`만 바뀌고 이 표는 옛 값으로 남습니다. 앱의 「대응표로 가져오기」 안내는 `workbench-skills.json`이 없을 때만 나오므로 다시 뜨지 않습니다(`PlayLibrary.tsx:78-82`). 동작에는 영향이 없어 세지 않았습니다.
- **`attacks.gd`의 애드온 의존:** `attacks.gd`는 애드온이 없으면 `null`을 돌리도록 `ResourceLoader.exists(PLAY_PATH)`를 먼저 봤습니다. 이제 `assets.gd`를 `preload`하므로 애드온 없이는 스크립트를 읽지 못합니다. `enemy.gd`가 이미 애드온을 `preload`하고 있어 게임 전체로는 달라지지 않습니다.
- **내보내기:** `export_presets.cfg`의 `include_filter`에 `*.json`이 있어 `workbench-skills.json`도 들어갑니다.
- **코드 규칙:** 더한 GDScript는 단계마다 바로 빈 문자열을 돌려주는 식이고, 중첩 if는 없습니다.
