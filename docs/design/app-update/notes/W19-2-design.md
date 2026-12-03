# Wave 19-2 · 게임 연결, 대응표, 자유 실험, 사람이 볼 것, agy

2026-12-03 · 설계 노트 · 기준 `bad646b4` · 결정 기록 [decisions.md](../guide-feedback/decisions.md)의 1, 3, 4, 9, 11

**한 줄 답.**
- **게임과 연결:** 4단계 화면을 없앱니다. 로직 검사는 첫 화면에서 [검사 애드온 넣기] 하나로 파일 넣기, `project.godot`에서 켜기, Godot 가져오기까지 앱이 합니다. 「내 게임의 전투 장면」은 스킬 화면에서 고를 때 준비 칸을 보여 주고, 게임 코드 잇기는 로직 검사의 버그 고치기와 같은 실험 틀(새 종류 `wiring`)로 에이전트에게 맡깁니다. 내 게임 장면에서 스킬 검사 1건이 통과하면 연결됨입니다.
- **대응표:** 게임 폴더 맨 위의 `workbench-skills.json`이 유일한 원본입니다. 앱이 쓰고, 게임 애드온은 `Assets.skill_path(이름)`으로 읽습니다.
- **자유 실험:** 「값 저장」은 `gym/lab/<id>.json`에 남깁니다. 피격·쓰러짐 동작은 캐릭터 `asset.json`의 `reactions`에 두고 자유 실험, 스킬·피격 실험, Godot 검사, 게임 애드온이 함께 읽습니다.
- **사람이 볼 것:** 에이전트가 캐릭터의 확인 지점마다 `human-check.json`을 남기고, 앱은 항목마다 「괜찮음」「이상함」을 보여 줍니다. 「이상함」은 다시 요청 이유에 붙고 확정은 막지 않습니다.
- **agy:** 지금 아는 사실로는 앱 실행에 넣을 수 있을지 판단할 수 없습니다. 사용자 전역 허용 규칙 11개가 앱 실행에도 섞이는지부터 시험해야 합니다. 5-2의 확인 단계를 통과해야 provider와 그림 생성을 만듭니다.

**표시.** `파일:줄`은 읽고 확인한 것이고, 확인하지 못한 판단에는 "추정"을 붙였습니다. 앱 코드 경로는 `app/src/` 기준입니다. `D`는 에셋 제작 폴더 `<게임>/art/make/<에셋>/`입니다(`tools/make/RUNBOOK.md`와 같은 표기). 무기·아이템(결정 2)과 방향 세트(결정 5)는 19-3이 맡으므로, 이 노트는 19-3이 채울 자리만 정합니다(3-5절).

---

## 1. 게임과 연결

### 1-1. 목적별로 나누고, 기능을 처음 쓰는 화면에서 묻기

지금은 연결 4단계가 로직 검사 첫 화면(`renderer/gym/GymTab.tsx:384-390`의 `LogicSetup`)과 검사 장면 옆 칸(`renderer/gym/GymItemPage.tsx:224`의 `PlayConnection`)에 한 줄로 나옵니다. 네 단계는 01 검사 애드온 넣기, 02 실행 애드온 넣기, 03 공격·피격·HP 잇기, 04 내 게임 전투 장면 고르기입니다(`renderer/gym/PlayConnection.tsx:61-65`). 앞 단계가 끝나야 뒤 단계 단추가 열립니다(`main/gym/playConnection.ts:45-50`). 1절에서 01–04는 이 옛 단계 번호입니다. 이 줄을 없애고, 아래 표의 화면이 그 기능에 필요한 것만 묻습니다.

| 기능 | 필요한 것 | 처음 묻는 화면 | 묻는 말과 단추 |
|---|---|---|---|
| 로직 검사 | 검사 애드온(`addons/gym`)이 켜져 있음 | 로직 검사 첫 화면. `GymTab.tsx:384-387`에서 `addonPresent`가 거짓일 때 | "로직 검사에는 게임에 검사 애드온(addons/gym)이 필요합니다. 앱이 파일을 넣고 project.godot에서 켭니다." [검사 애드온 넣기] |
| 방 그림이나 빛이 있는 방을 게임에 넣기 | 새 판 실행 애드온 | 방 편집 [게임에 넣기]. 막는 곳 `main/maker/roomEditor.ts:1479-1489`, 단추 `renderer/assets/maker/RoomEditor.tsx:1549,1590` | 지금 문구와 단추 그대로. 넣은 뒤 가져오기만 더함(1-2) |
| 이펙트·스킬을 게임에서 쓰기 | 실행 애드온 | 이펙트 화면 `renderer/skills/EffectSheet.tsx:300,354`, 스킬 화면 `renderer/skills/SkillSheet.tsx:567` | 지금 그대로. 넣은 뒤 가져오기만 더함 |
| 스킬을 「내 게임의 전투 장면」에서 검사 | 실행 애드온, 게임 코드 연결, 전투 장면 | 스킬 화면 「Godot에서 맞는지 검사」의 실행할 곳(`renderer/gym/SkillViews.tsx:130-134, 283-290`) | 아래 준비 칸 |

「내 게임의 전투 장면」은 지금 연결이 끝나야 고를 수 있습니다(`SkillViews.tsx:133`의 `gameAllowed`). 앞으로는 v2 스킬이면 늘 고를 수 있고, 준비가 덜 됐으면 실행 줄 자리에 준비 칸 세 줄이 나옵니다. v1 스킬에서 꺼지는 것은 그대로입니다(`main/gym/combat.ts:65`).

1. **실행 애드온**: 「넣음」 또는 [실행 애드온 넣기]. 기존 `PlayAddonUpdate`를 그대로 씁니다.
2. **게임 코드**: "게임의 전투 코드가 실행 애드온을 쓰도록 이어야 합니다." [에이전트에게 잇기 맡기기](1-6) 또는 [이미 이은 장면 고르기](지금의 `pick-scene`). 직접 이을 사람을 위해 「잇기 안내 보기」(지금의 `open-guide`, 애드온 README를 엶)도 이 줄에 둡니다. 잇기 실험이 진행 중이면 두 단추 대신 "에이전트가 잇는 중 · 시도 a2 · <시도 상태>"와 [실험 열기]를 보입니다.
3. **확인**: 장면이 있으면 "이 스킬로 내 게임에서 검사 1건이 통과하면 연결됨으로 표시합니다." 주 버튼은 지금의 검사 실행 단추입니다.

검사 애드온은 이 경로에 필요 없습니다. `check.gd`는 `workbench_play.gd`만 읽습니다(`godot/addons/workbench_play/check.gd:3`).

게임 설정의 「게임」 탭(`renderer/settings/SettingsDialog.tsx:284`)에는 「게임 연결」 세 줄을 둡니다. 4단계 화면이 사라지면 연결 상태를 한곳에서 볼 곳이 없기 때문입니다. 줄마다 상태 글자와, 상태에 따라 단추 하나를 둡니다.

| 줄 | 상태 글자 → 단추 |
|---|---|
| 로직 검사 애드온 | 없음 → [넣기], 파일만 있음 · 꺼짐 → [다시 켜기], 옛 판 → [앱 것으로 바꾸기], 켜짐 → 단추 없음. 세 단추 모두 1-2의 `enableGym`을 부릅니다 |
| 실행 애드온 | 없음 → [넣기], 옛 판 → [앱 것으로 바꾸기], 넣음 → 단추 없음 |
| 내 게임 전투 장면 | 장면 없음 / 장면 있음 · 검사 통과 전 / 연결됨(통과한 날짜와 스킬). 단추 없음. 스킬 화면에서 합니다 |

단계 번호와 "N / 4"는 어디에도 남기지 않습니다.

### 1-2. 앱이 대신하는 일: 순서와 실패 처리

**[검사 애드온 넣기]** (새 함수 `enableGym`, `main/gym/playConnection.ts`)는 아래 순서로 갑니다. 같은 함수가 [다시 켜기]와 검사 애드온의 [앱 것으로 바꾸기]도 맡습니다. 각 순서는 이미 된 일이면 건너뜁니다. 단추 옆 한 줄에 지금 하는 일을 글자로 보입니다("파일 넣는 중", "켜는 중", "가져오는 중").

| 순서 | 하는 일 | 실패하면 |
|---|---|---|
| 0. 미리 확인 | `project.godot`이 있는지(`playConnection.ts:45`), 애드온 바꾸기 잠금이 없는지(`main/gym/playAddon.ts:18,207-214`) 봅니다. 확인 단계 0(1-4)에서 편집기가 덮는다고 나오면, 이 게임을 연 Godot 편집기가 있는지도 봅니다. | 애드온 파일 복사도 하지 않고 이유를 보입니다. 열린 편집기를 판별할 수 없을 때는 막지 않고 끝에 경고만 보입니다(1-4). |
| 1. 파일 | 게임의 `addons/gym`을 앱 것으로 맞춥니다. 없으면 새로 넣고, 옛 판이나 고친 파일이 있으면 실행 애드온과 같은 방식(백업, 저널, 되돌리기)으로 바꿉니다. 지금 복사는 이미 있는 파일을 건너뛰어(`playConnection.ts:88`의 `COPYFILE_EXCL`) 옛 판을 바꾸지 못합니다(`docs/design/app-update/followups.md:149`). | 실행 애드온 바꾸기와 같은 멈춤·되돌리기 흐름(`playAddon.ts:228-324`). |
| 2. 켜기 | `project.godot`에 Gym 자동 로드와 플러그인을 적습니다(1-3). | 1의 파일은 그대로 둡니다. 상태는 「파일만 있음 · 꺼짐」이 되고, 이유와 [다시 켜기]를 보입니다. |
| 3. 가져오기 | Godot 경로가 있으면 새 함수 `reimportGodot`(`main/infra/godotRunner.ts`)로 `--headless --path <게임> --import`를 돌립니다. | 1, 2는 그대로 둡니다. 로그 끝 700자, [다시 가져오기], [Godot 편집기 열기]를 보입니다. 시간 초과도 같습니다. |
| 4. 다시 읽기 | `readPlayConnection`으로 켜졌는지 확인하고 `changed`(scope `gym`)를 보냅니다. | — |

순서 3의 `--import`는 지금 `.godot` 폴더가 없을 때만 돕니다(`godotRunner.ts:61-73`). `reimportGodot`는 `.godot`이 있어도 돌리고, 같은 게임의 가져오기가 겹치지 않게 `importing` 맵(`godotRunner.ts:58`)을 같이 씁니다. 시간 한도는 지금과 같은 120초(`godotRunner.ts:57`)입니다. 검사 애드온에는 `class_name GymItem`, `class_name GymJudge`가 있습니다(`godot/addons/gym/gym_item.gd:1`, `gym_judge.gd:1`). 가져오기를 거쳐야 창 없는 실행에서 이 이름들이 읽힌다고 봅니다(추정). Godot 경로가 없으면 순서 3을 건너뛰고 "게임 설정에서 Godot 실행 파일을 지정하면 가져오기까지 합니다"를 보입니다. 로그에 `addons/gym`이 들어간 `SCRIPT ERROR`가 있으면 실패로 봅니다.

**실행 애드온 넣기와 바꾸기**는 기존 `updatePlayAddon`(`playAddon.ts:228`) 뒤에 순서 3(가져오기)만 붙입니다. `PlayAddonUpdate.tsx`의 [앱의 애드온 넣기]와 [앱 것으로 바꾸기]가 같은 IPC를 씁니다. 지금 연결 화면이 띄우는 "Godot 편집기에서 이 게임을 열고 새 애드온과 소리 가져오기를 마치세요"(`renderer/gym/PlayConnection.tsx:98`)는 가져오기가 실패했거나 Godot 경로가 없을 때만 보입니다.

**바꾸기 코드 일반화.** `playAddon.ts`는 폴더(`:10`), 판 목록(`playAddonVersions.json`, `:21`), 안내 문구가 `workbench_play` 하나로 고정돼 있습니다. 이를 애드온 정보(폴더 이름, 판 목록)를 받는 함수로 바꿉니다.
- 판 목록: `app/scripts/addon-versions.mjs`가 두 애드온의 목록을 씁니다(새 `main/gym/gymAddonVersions.json`).
- 잠금: 파일 하나(`.workbench/addon-update.lock`)를 같이 써서 두 애드온 바꾸기가 겹치지 않게 합니다.
- 저널: `.workbench/addon-update.json`에 `addon` 필드를 더합니다. 필드가 없는 옛 저널은 `workbench_play`로 읽습니다.
- 검사 애드온의 `templates/` 하위 폴더는 지금의 `addonFiles`가 이미 따라 들어갑니다(`playAddon.ts:49-56`).

### 1-3. `project.godot`에 적는 규칙

두 구역만 고치고 나머지 바이트는 그대로 둡니다. 줄 끝이 CRLF면 CRLF로 씁니다.

- `[autoload]`: `Gym=` 줄이 없으면 `Gym="*res://addons/gym/gym.gd"`를 더합니다. 불씨 광부의 형식입니다(`~/agent-lab/games/ember-miner/project.godot`). 이 값은 플러그인을 Godot에서 켤 때 `plugin.gd:5-6`이 더하는 것과 같습니다. 다른 파일을 가리키는 `Gym=` 줄이 이미 있으면 고치지 않고 "project.godot의 Gym 자동 로드가 다른 파일을 가리킵니다"를 보입니다. 사용자가 일부러 둔 줄일 수 있기 때문입니다.
- `[editor_plugins]`: `enabled=PackedStringArray(...)`가 있으면 끝에 `"res://addons/gym/plugin.cfg"`를 더하고, 줄이 없으면 `enabled=PackedStringArray("res://addons/gym/plugin.cfg")`를 더합니다.
- 구역이 없으면 파일 끝에 구역을 더합니다. 구역 순서는 Godot가 읽는 데 상관없다고 봅니다(추정).
- 계산은 순수 함수 `enableGymInProject(text): { text, changed } | { problem }`으로 두고, 지금의 `projectSection`과 `hasEnabledGym`(`main/gym/tscn.ts:194-209`) 옆에 둡니다. 결과를 `hasEnabledGym`으로 다시 읽어 참이 아니면 쓰지 않습니다.
- 쓰기: 읽은 내용의 sha256을 쓰기 직전에 다시 대조하고, 다르면 멈춥니다. 쓰기 전 원본을 `.workbench/project-godot-backups/<ISO 시각>.godot`에 남기고, 임시 파일에 쓴 뒤 이름을 바꿉니다(`main/infra/jsonStore.ts`의 `writeJsonAtomic`과 같은 방식, 텍스트용).

지금 앱은 새 게임을 만들 때만 `project.godot`을 씁니다(`main/config.ts:334-336`).

### 1-4. Godot 편집기가 열린 채 저장하면 앱이 적은 내용을 덮는지

**모릅니다.** 앱은 편집기 프로세스를 따라가지도 않습니다. [Godot에서 열기]는 `--path <게임> -e`로 띄운 뒤 놓아 버립니다(`main/gym/runner.ts:136-145`). 그래서 구현 전에 아래 **확인 단계 0**을 합니다. Godot 창을 조작해야 하므로 사람이나 cua-driver가 해야 합니다(리드가 정할 것 3).

1. 불씨 광부를 scratch 폴더에 복사합니다(원본은 건드리지 않음). 사본 `project.godot`에서 Gym 두 줄을 지웁니다.
2. 사본을 Godot 편집기로 엽니다. 앱의 [Godot에서 열기]로 한 번, Godot 프로젝트 관리자에서 한 번 엽니다.
3. 편집기가 열린 채로 1-3의 함수로 Gym을 적습니다(단위 시험 스크립트나 node 한 줄).
4. 다음 행동을 할 때마다 `project.godot`을 다시 읽어 두 줄이 남았는지 적습니다. 편집기의 플러그인 목록에 Gym이 켜짐으로 보이는지도 적습니다.
   - 아무것도 하지 않고 편집기를 닫음
   - 장면 하나를 고치고 ⌘S
   - 프로젝트 설정 창에서 값 하나를 바꾸고 닫음
   - 다른 플러그인을 켰다 끔
   - 앱 창과 편집기를 오감
5. 두 방법으로 연 편집기 각각에 대해 `ps -axo pid=,args=` 출력의 명령 줄을 적습니다. 열린 편집기를 판별할 규칙의 근거가 됩니다.

결과에 따라 이렇게 만듭니다.

| 결과 | 설계 |
|---|---|
| 어느 경우에도 덮지 않음 | 편집기가 열려 있어도 씁니다. 경고는 두지 않습니다. |
| 한 경우라도 덮음 | 이 게임을 연 편집기가 있으면 쓰지 않고 "Godot 편집기를 닫은 뒤 다시 누르세요"를 보입니다. 판별 규칙은 `ps` 명령 줄에 게임 폴더의 실제 경로와 `-e`나 `--editor`가 함께 있는 것입니다. 프로젝트 관리자에서 연 편집기의 명령 줄에 경로가 없어 판별할 수 없으면 쓰되, 쓴 뒤 "Godot 편집기가 열려 있다면 닫았다가 다시 여세요. 편집기가 설정을 다시 저장하면 Gym이 꺼질 수 있습니다."를 보입니다. |

어느 쪽이든 안전망은 이미 있습니다. 연결 상태는 창에 돌아올 때마다 다시 읽힙니다(`PlayConnection.tsx:21`의 `focus`). 그래서 편집기가 Gym을 지웠다면 로직 검사 첫 화면이 다시 [검사 애드온 넣기]를 보입니다. 이때 파일은 남아 있으므로 1-2의 순서 2–4만 다시 합니다.

### 1-5. 02가 01을 요구하는 조건 없애기

`connectPlay`의 `if (action === 'install-runtime' && !current.gymInstalled) throw new Error('먼저 검사 애드온을 켜세요.')`(`playConnection.ts:106`)를 지웁니다. 실행 애드온 넣기는 이제 `PlayAddonUpdate`의 IPC 하나로만 하므로, `connectPlay`에서 `install-gym`, `install-runtime`, `confirm-wiring` 갈래(`:104-110`)가 모두 빠집니다. 남는 행동은 `pick-scene`, `open-guide`입니다. 장면 고르기에서 "03 잇기까지 마치세요" 조건(`:112`)도 지웁니다. 장면을 고를 때 필요한 것은 실행 애드온과 `workbench_combat_case` 검사(`:64-72`)뿐입니다.

`readPlayConnection`의 단계 판정(`:45-50`)은 목적별 상태로 바꿉니다(7절의 `GymPlayConnection`).

### 1-6. 03 코드 잇기를 에이전트에게: 버그 고치기와 같은 틀

**지금의 버그 고치기는 이렇게 생겼습니다.**
1. 버그 메모 화면에서 「에이전트에게 고쳐 달라고 하기」를 누르면 IPC `gymBugRequestFix`(`main/gym/ipc.ts:82-89`)가 `requestBugFix`(`main/gym/bugMemos.ts:116-145`)를 부릅니다.
2. `requestBugFix`는 로직 실험을 만들거나 이어 쓰고(`createExperiment`, `main/gym/experiments.ts:306`), 시도를 저장합니다(`saveRequest`, `:336`). 시도 폴더는 `gym/experiments/<id>/attempts/<aN>/`이고, 앱이 `request.md`와 `input.json`을 씁니다(`:20-21`).
3. `request.md`는 `requestMd`(`:125-171`)가 만듭니다. 에이전트에게 `tools/gym/RUNBOOK.md`를 따르고 `gym.py start`, `result`, `fail`로 기록하라고 합니다.
4. 실행 권한은 `attemptLaunch`(`:173-177`)가 정합니다. 로직 시도는 게임 폴더 전체에 쓸 수 있고, 셸은 `GYM_COMMANDS`(`main/agents/launch.ts:47`)만 됩니다. 앞에 `tools/agent/run`을 붙인 `tools/gym/gym.py`뿐입니다.
5. 저장하면 자동 이어서 실행이 켜져 있을 때 바로 돕니다(`continueAfterDecision`, `ipc.ts:88`).
6. 확정하려면 결과 저장 뒤 실제 Godot 검사 기록이 있어야 합니다(`shared/experiments.ts:194`). 버그 메모는 시도 뒤의 통과 실행이 있어야 「고침 확인」이 됩니다(`bugMemos.ts:52-72`).

**전투 잇기는 같은 틀로 만듭니다.**
- **종류:** `ExperimentKind`에 `'wiring'`을 더합니다(`shared/experiments.ts:12-13`, 표시 이름 「잇기」). 읽기 검사(`:211`)도 받게 합니다. 실험이므로 할 일 목록, 실행 대기열, 자동 이어서 실행, 확정이 그대로 따라옵니다(`AgentTarget`의 `kind: 'experiment'`, `shared/agents.ts:16`).
- **시작:** 스킬 화면 준비 칸의 [에이전트에게 잇기 맡기기]가 새 함수 `requestWiring(game, repo, { skill, scene, want })`(새 `main/gym/wiring.ts`)를 부릅니다. `want`는 단추 옆 한 줄 칸에 사용자가 적는 요청이며 비워도 됩니다. 검사할 스킬이 필요하므로 시작하는 곳은 스킬 화면 하나입니다. 지금 열린 v2 스킬을 쓰고, 저장하지 않았으면 먼저 저장하라고 합니다. 게임마다 확정하지 않은 잇기 실험은 하나만 둡니다. 이미 있으면 그 실험에 새 시도를 더합니다(버그 메모가 실험을 이어 쓰는 것과 같음, `bugMemos.ts:122-131`).
- **시작 기록:** 로직 실험이 `start.logic`과 시도 `input.json`의 `logic`을 나눠 두는 것과 같이 둘로 나눕니다.
  - 실험 `experiment.json`의 `start.wiring`: 처음 요청의 `{ skill, scene }`
  - 시도마다 `input.json`의 `wiring`: 그 시도를 저장할 때의 `{ scene, skill, names, files }`. 시도마다 스킬과 장면이 달라질 수 있어서입니다.
  - `scene`: 고른 장면이나 `null`
  - `skill`: 검사용 스킬 ID
  - `names`: 그때의 대응표 사본. 대응표는 19-2b가 만들므로, 19-2a에서는 `{}`로 쓰고 `request.md`에서 이름 목록 줄을 뺍니다. 19-2b가 채웁니다.
  - `files`: 게임의 `.gd`, `.tscn`, `project.godot`의 sha256(`addons/`, `.godot/`, `gym/`, `.workbench/`는 뺌). 바뀐 파일은 그 시도의 이 목록과 비교해 셉니다.
- **`request.md`:** `requestMd`에 잇기 갈래를 더합니다.
  - 목표: 게임 전투가 앱 스킬 파일대로 맞고, 피가 깎이고, 소리와 이펙트가 나게 합니다. 전투 장면 루트에 `workbench_combat_case`를 둡니다.
  - 읽을 것: `godot/addons/workbench_play/README.md`의 「공격 시작과 피격 처리」와 「앱에 전투 장면 등록」.
  - 검사에 쓸 스킬과 피격자, 대응표의 이름 목록과 `Assets.skill_path` 사용법(2-3).
  - 장면: 고른 장면이 있으면 그 장면, 없으면 게임의 주 전투 장면을 에이전트가 고릅니다.
  - 순서: `gym.py start` → 게임 코드 고치기 → `gym.py result <시도 폴더> --summary '…' --file <바꾼 파일> … --scene <장면.tscn>` → 할 수 없으면 `gym.py fail`.
  - 지킬 것: `addons/`, `assets/`, `.workbench/`, `gym/`는 고치지 않습니다. 기존 조작과 AI를 유지하고, 검사 중에는 장면의 일반 조작과 AI를 끕니다(README.md:54). Godot 실행 결과를 꾸며 쓰지 않습니다. 앱이 실행 뒤 자동으로 검사합니다.
- **권한:** 로직 시도와 같습니다. `attemptLaunch`의 조건을 `kind === 'staging' ? dir : game`으로 바꿔 `wiring`도 게임 폴더에 쓰게 합니다. 셸은 `GYM_COMMANDS` 그대로입니다. Claude Code 권한 규칙은 허용만 있어 `addons/`를 따로 뺄 수 없습니다(`launch.ts:124-129`). 그래서 금지는 `request.md`의 지킬 것으로만 둡니다. 로직 버그 고치기도 같은 상태입니다.
- **`gym.py`:** `result`가 잇기 시도에서 `--scene`을 받습니다. 게임 폴더 안의 `.tscn`인지 검사하고 `result.json`의 `scene`에 적습니다(`tools/gym/gym.py`, `tools/gym/test_gym.py`). `tools/gym/RUNBOOK.md`에 「전투 잇기 시도」 절을 더합니다.
- **자동 검사:** 실행이 끝나면 앱이 `checkWiring(game, repo, experiment, attempt)`을 부릅니다.
  - 부르는 곳: `AgentTargetAdapter`에 선택 함수 `afterRun?(target)`을 더하고(`main/agents/targetRegistry.ts:13-25`), `orchestrator.ts`의 `runEnded`(`:263-272`)에서 부릅니다. 실험 쪽 어댑터(`main/gym/experimentTarget.ts`)는 잇기 시도에 결과가 있고 `wiring-check.json`이 없을 때만 검사합니다.
  - 복사한 명령으로 밖에서 돌린 경우: 실험 화면의 [다시 검사]가 같은 함수를 부릅니다.
  - 실험 화면은 로직 실험이 쓰는 `renderer/skills/ExperimentSheet.tsx`와 `RefinePanel.tsx`의 시도 칸입니다. 지금 `kind === 'logic'`으로 나누는 곳(`ExperimentSheet.tsx:120`, `RefinePanel.tsx:233-284`, `experimentStatus.ts:32`)에 `wiring` 갈래를 더합니다.
- **`checkWiring`이 하는 일:**
  1. `result.json`의 `scene`을 `checkScene`(`playConnection.ts:64-72`)으로 검사합니다.
  2. 통과하면 `play-connection.json`의 `scene`에 적습니다.
  3. `runCombat`(`combat.ts:116`)을 `venue: 'game'`, 범위 `skill`로 돌립니다. 기본 검사 상황은 `defaultSkillCases`가 만듭니다.
  4. 결과를 시도 폴더의 `wiring-check.json`에 남깁니다.
  5. 스킬 검사가 1건이라도 통과하면 연결 확인을 적습니다(1-7).
- **확정:** `adoptBlock`(`shared/experiments.ts:190`)에 잇기 조건을 더합니다. `wiring-check.json`이 결과 저장 뒤의 것이고 통과했을 때만 확정할 수 있습니다. 막히면 "자동 검사를 통과하지 않았습니다: <이유>"를 보입니다.
- **사람이 볼 것:** 실험 화면의 시도 칸에 바뀐 게임 파일 목록을 보입니다. 바뀐 파일, 새 파일, 지운 파일은 그 시도 `input.json`의 `wiring.files`와 지금 파일을 비교해 앱이 셉니다. 같은 칸에 에이전트 요약, 검사 결과 한 줄, [Finder에서 보기]도 둡니다. 내용 비교 화면은 이번 범위가 아닙니다.

### 1-7. 연결 확인: 내 게임 장면에서 검사 1건 통과

- **기준:** 내 게임 장면(`venue: 'game'`)에서 돌린 스킬 검사 중 `scope: 'skill'`이고 `passed: true`인 검사가 하나라도 있으면 연결됨입니다. `passed`는 기대값 충족과 앱·Godot 일치를 모두 뜻합니다(`combat.ts:213-215`).
- **기록하는 곳:** 두 군데입니다.
  - IPC `gymCombatRun` 처리기(`main/gym/ipc.ts:132`): `runCombat`이 돌아온 뒤 `input.venue === 'game'`이고 위 기준을 채우면 `recordPlayVerified(game, { runId, skillId, caseId, at })`로 `.workbench/play-connection.json`의 `verified`에 적습니다.
  - `checkWiring`: 같은 함수를 부릅니다.
- **지우는 때:** 장면을 바꾸면 `verified`를 지웁니다. 나중에 실패한 검사가 있어도 지우지 않습니다. 결정 기록이 "1건이 통과하면 이은 것"이라 했기 때문입니다. 장면 루트의 함수가 사라지면 지금처럼 열 때마다 하는 `--validate`(`playConnection.ts:74-79`)가 문제로 보입니다.
- **없앨 것:** 「공격·피격·HP를 이었음」 단추(`PlayConnection.tsx:70,87`), 행동 `confirm-wiring`(`shared/gymPlayConnection.ts:1`), 필드 `wiringConfirmed`(`:6`), 그 처리(`playConnection.ts:108-110`)와 단계 3 판정(`:48`).

### 1-8. 옛 `wiringConfirmed` 기록을 가진 게임

옛 파일은 `{ version: 1, wiringConfirmed, scene }`입니다(`playConnection.ts:16-25`). 불씨 광부에도 `{ "version": 1, "wiringConfirmed": true, "scene": "main.tscn" }`가 있습니다.

- **읽기:** `scene`은 그대로 씁니다. `wiringConfirmed`는 읽고 버립니다.
- **`verified`가 없는 옛 파일:** `.workbench/combat-runs/*/report.json` 중 `venue`가 `game`이고 `scenePath`가 같은 장면이며 스킬 검사가 하나라도 통과한 가장 새 기록에서 `verified`를 만듭니다. 이 보고서에는 `venue`와 `scenePath`가 들어 있습니다(`combat.ts:248`). 불씨 광부에는 이런 기록이 하나 있어(`2026-11-26T16-10-02-047Z-2e08e8c5`, `venue: game`, `main.tscn`, 통과) 바로 연결됨으로 보입니다.
- **쓰기:** 읽기는 파일을 쓰지 않습니다. 장면을 고르거나 확인을 적는 다음 쓰기 때 version 2로 씁니다.
- `wiringConfirmed: true`인데 통과 기록이 없는 게임은 「장면 있음 · 검사 통과 전」으로 보입니다.
- version이 1, 2가 아니면 지금처럼 "전투 장면 연결 기록을 읽을 수 없습니다"를 보입니다(`playConnection.ts:23`).

### 1-9. 없애고 남기는 화면

- **없앰:** `ConnectionSteps`와 `useConnection`의 4단계(`PlayConnection.tsx:37-125`), 검사 장면 옆 칸의 `PlayConnection`(`GymItemPage.tsx:224`), 화면 머리 상태의 "게임과 연결 N / 4"(`GymTab.tsx:134, 154`).
- **로직 검사 첫 화면**(`LogicSetup`, `GymTab.tsx:116-169`): 무대에 1-1 표의 카드 하나만 둡니다. 화면 머리 상태는 "검사 애드온 없음 · 다음: 검사 애드온 넣기"입니다. 「더 보기」의 「잇기 안내 보기」와 「전투 장면 고르기」(`:139-144`)는 스킬 화면 준비 칸 2번 줄로 옮기므로 뺍니다.
- **옛 검사 애드온:** 로직 검사 목록 화면에 "검사 애드온이 옛 판입니다 [앱 것으로 바꾸기]" 한 줄을 둡니다(`followups.md:149`가 풀림). 실패 보고서의 "게임의 addons/gym을 교체한 뒤 다시 검사하세요"(`main/gym/logicAgent.ts:56-59`)는 이 단추를 가리키게 고칩니다.
- **README:** 「앱에 전투 장면 등록」의 마지막 문단(README.md:56)에서 옛 01–04 단계 안내를 빼고 스킬 화면의 준비 칸을 안내합니다.
- **안내서 3장과 13장:** 이 작업 뒤 다시 씁니다. 결정 기록 「바로 고칠 것」 7은 지금 코드 기준이라 따로 합니다.

---

## 2. 게임 행동과 스킬의 대응표

### 2-1. 파일

게임 폴더 맨 위의 `workbench-skills.json`입니다. 앱이 쓰고 게임이 읽습니다.

```json
{
  "version": 1,
  "skills": {
    "hero_attack_red": { "skill": "skill-1", "path": "res://assets/skills/skill-1/skill.json" },
    "hero_special_red": { "skill": "skill-2", "path": "res://assets/skills/skill-2/skill.json" },
    "crab_slam": { "skill": "skill-4", "path": "res://assets/skills/skill-4/skill.json" }
  }
}
```

- **열쇠(게임에서 부르는 이름):** `^[a-z][a-z0-9_]{0,47}$`. GDScript에서 문자열로 쓰기 쉬운 형태이고, 불씨 광부의 이름 6개가 모두 맞습니다(`data/assets.json`).
- **`skill`:** `assets/skills/<id>/` 폴더 이름(`main/assets/playAssets.ts:15`).
- **`path`:** 앱이 `skill`에서 만들어 함께 씁니다. 애드온 없이 이 파일을 직접 읽는 게임도 경로를 바로 쓸 수 있게 하려는 것입니다. 읽을 때 `path`와 `skill`이 맞지 않거나 스킬이 없으면 그 이름을 문제로 보입니다.
- 한 이름은 스킬 하나만 가리킵니다. 한 스킬은 이름을 여럿 가질 수 있습니다.

**선례와 같은 점.** `workbench-map.json`처럼 게임 폴더 맨 위에 있는 작은 JSON이고, 정수 `version`을 둡니다(`~/agent-lab/games/ember-miner/workbench-map.json`은 `{"version": 1, "maps": [2]}`). 앱은 `resolveInside`로 열고 형식이 틀리면 한국어 문제 문장을 돌려줍니다(`main/maker/mapCompatibility.ts:6-21`). **다른 점**은 방향입니다. `workbench-map.json`은 게임이 쓰고 앱이 읽지만, 이 파일은 앱이 쓰고 게임이 읽습니다.

**원본은 이 파일 하나입니다.** 스킬 파일(`skill.json`)에 이름 칸을 두지 않습니다. 이름을 스킬 파일에 넣으면 스킬 내용이 바뀐 것으로 잡힙니다. 내 게임 검사는 저장된 스킬 파일과 화면의 스킬이 같은지 비교하고(`combat.ts:71`), 검사 상황 파일은 스킬 해시로 옛 배치를 가립니다(`combat.ts:85, 101`의 `skillSha256`, `placementOutdated`). 앱은 이 파일을 캐시하지 않고 쓸 때마다 다시 읽습니다. 그래서 사람이 손으로 고친 내용도 그대로 반영됩니다. 쓰기는 읽은 해시를 함께 받아 쓰기 직전에 대조하고, 다르면 "다른 곳에서 바뀌었습니다. 다시 읽은 뒤 누르세요."로 멈춥니다(`writeJsonAtomic`).

### 2-2. 앱 화면

- **스킬 화면의 「게임에서 부르는 이름」**(`renderer/skills/SkillSheet.tsx`): 스킬 이름과 설명 가까이에 둡니다. 정확한 칸 위치는 구현자가 고릅니다.
  - 이름 칩, 입력칸, [더하기]를 둡니다.
  - 형식이 틀리면 규칙을 한 줄로 보입니다.
  - 다른 스킬이 쓰는 이름이면 "crab_slam은 skill-4가 쓰는 중입니다 [이 스킬로 옮기기]"를 보입니다.
- **스킬 목록**(`renderer/assets/play/PlayLibrary.tsx`, `SkillTable.tsx`): 카드에는 "게임: hero_attack_red" 또는 "게임에서 안 씀"을 글자로 보입니다. 표 보기에는 「게임 이름」 열을 둡니다. 값은 `SkillEntry`의 새 필드 `gameNames: string[]`이고, `listPlayAssets`(`playAssets.ts:121-135`)가 채웁니다.
- **표 자체의 문제**(JSON 오류, 모르는 version, 없는 스킬): 스킬 목록 맨 위에 한 줄로 보입니다.
- **스킬 삭제**(`deleteSkill`, `playAssets.ts:343`): 이름이 걸린 스킬은 지우지 않습니다. "게임에서 hero_attack_red로 부르는 스킬입니다. 이름을 먼저 빼세요."를 보입니다. 지우면 게임이 없는 스킬 경로를 읽게 되기 때문입니다.

### 2-3. 게임 애드온이 읽는 법

`godot/addons/workbench_play/assets.gd`에 함수 하나를 더합니다. `workbench_play.gd`가 이미 `const Assets = preload("assets.gd")`로 이 파일을 씁니다(`workbench_play.gd:10`).

```gdscript
## 대응표(res://workbench-skills.json)에서 이름의 skill.json 경로. 없거나 틀리면 "".
static func skill_path(name: String) -> String
```

- `version`이 1이고, `path`가 `res://assets/skills/<skill>/skill.json`과 같고, 그 파일이 있을 때만 경로를 돌려줍니다.
- 부를 때마다 파일을 읽습니다. 공격 설정 때 한 번씩 부르므로 캐시하지 않습니다.
- README에 「게임 행동 이름으로 스킬 찾기」 절을 더합니다. 예: `play.configure(hero, Assets.skill_path("hero_attack_red"), hero_asset, options)`. 내보내기 프리셋에 `*.json`을 넣으라는 안내(README.md:3)가 이 파일에도 해당한다고 적습니다.

### 2-4. 기존 게임 옮기기

불씨 광부는 `data/assets.json`의 `skills`에 이름 6개를 `res://` 경로로 적고(`hero_attack_red` → `res://assets/skills/skill-1/skill.json` 등), `scripts/attacks.gd:24`와 `scripts/enemy.gd:49`가 이 파일을 읽습니다. 같은 파일의 `sounds`(소리 4개)는 `scripts/mine_hud.gd:15`가 읽습니다.

앱은 원본 파일도 게임 코드도 고치지 않고, 새 대응표만 만듭니다.

1. 대응표가 없고 `data/assets.json`에 `skills` 객체가 있으면, 스킬 목록 맨 위에 "data/assets.json에 게임 행동 이름 6개가 있습니다 [대응표로 가져오기]"를 보입니다. 다른 위치의 파일은 「더 보기 › 다른 파일에서 이름 가져오기…」로 고릅니다(게임 폴더 안만).
2. 받는 형식은 `{ "skills": { "<이름>": "res://assets/skills/<id>/skill.json" } }`입니다. 이름 형식이 맞고 스킬이 있는 항목만 가져옵니다. 나머지는 "가져오지 못함: <이름> — <이유>"로 보입니다.
3. 확인 창에 가져올 줄을 보이고, 누르면 `workbench-skills.json`만 씁니다.
4. 가져온 뒤에는 원본 파일의 `skills`를 읽는 `.gd` 파일을 찾아 "게임 코드는 아직 data/assets.json에서 스킬을 찾습니다(scripts/attacks.gd, scripts/enemy.gd). 전투 잇기를 맡기면 에이전트가 새 대응표를 읽게 바꿉니다."를 보입니다. 찾는 방법은 `res://data/assets.json` 문자열 검색입니다. `scripts/mine_hud.gd`도 이 파일을 읽지만 `sounds`만 쓰므로(`mine_hud.gd:15-19`) 그대로 둡니다. 에이전트가 고칠지는 파일 내용을 보고 판단하므로, 앱은 검색에 걸린 파일을 모두 이름으로만 알려도 됩니다.
5. `sounds`는 가져오지 않습니다. 게임이 계속 원본 파일에서 읽습니다(리드가 정할 것 1).

시험은 불씨 광부 원본이 아니라 사본으로 합니다. 사용자의 실제 게임을 옮기는 일, 곧 가져오기와 잇기는 사용자가 앱에서 합니다(리드가 정할 것 4).

### 2-5. 표를 쓰는 다른 곳

- **잇기 에이전트:** `request.md`에 이름 목록과 `Assets.skill_path` 사용법을 넣습니다(1-6).
- **19-3 아이템의 「쓸 수 있는 스킬 목록」:** 스킬 ID가 아니라 이 표의 이름을 적습니다. 그래야 게임이 같은 표로 스킬 파일을 찾습니다. 필드 이름과 화면은 19-3이 정합니다.

---

## 3. 자유 실험

자유 실험은 실험용으로 둡니다. 「새 스킬로 저장」은 지금처럼 스킬을 고른 때만 있고(`renderer/gym/EffectsLab.tsx:288-299`), 스킬 만들기 화면으로 바꾸지 않습니다.

### 3-1. 「값 저장」을 게임 폴더 파일로

**지금.** 브라우저 저장소 키 `wb-effects-lab:<게임 ID>`(`EffectsLab.tsx:58`)에 `LabState { version: 1, A, B, saved[] }`(`renderer/gym/effects.ts:107-133`)를 둡니다. 값이 바뀔 때마다 통째로 다시 씁니다(`EffectsLab.tsx:93-100`). 「값 저장」은 `saved` 앞에 한 건을 더하고(`:232-248`), 화면은 "이 앱에만 저장… 게임 파일은 바뀌지 않습니다"라고 말합니다(`:473, :513`).

**바꿀 것.**
- **위치:** 저장한 실험은 한 건에 파일 하나, `<게임>/gym/lab/<id>.json`입니다. 버그 메모가 `gym/bugs/<id>.json`에 한 건씩 있는 것과 같습니다(`bugMemos.ts:18-30`). 폴더에는 실험 폴더처럼 `.gdignore`를 둬 Godot가 가져오지 않게 합니다(`experiments.ts:44`). 한 건에 한 파일이면 두 창이 동시에 저장해도 서로 덮지 않습니다.
- **ID:** `lab-<sha256(이름 + savedAt) 앞 12자>`입니다. 같은 항목을 두 번 옮겨도 같은 파일이 됩니다.
- **형식:** 지금의 `SavedExperiment`에 `version`, `id`, `effects`(3-4)를 더하고, 19-3용 `equip`(3-5) 자리를 둡니다. 7절 표에 적었습니다.
- **슬라이더 값:** 지금 움직이는 A/B 값은 브라우저 저장소에 그대로 둡니다. 이 컴퓨터의 작업 중 값이고, 남기거나 나누려면 「값 저장」을 누르면 됩니다.
- **화면 문구:** "게임 폴더 gym/lab에 저장합니다"로 바꿉니다.
- **IPC:** `labList(gameId)` → `{ entries, problems }`, `labSave(gameId, entry)`, `labDelete(gameId, id)`. 지울 때는 `gymDeleteInput`처럼 휴지통으로 옮깁니다(`main/gym/ipc.ts:65-67`).
- 실험을 만들 때의 `importedFrom: { local, savedAt }`(`shared/contracts/gym.ts:426`)은 그대로 둡니다. `local`에 항목 이름이 들어갑니다.

**옛 값 옮기기.** 자유 실험을 열 때 브라우저 저장소의 `saved`가 비어 있지 않으면, 앱이 항목마다 `labSave`를 부릅니다. 같은 ID 파일이 이미 있으면 건너뜁니다. 옛 키 `wb-effects:`도 지금의 `readLab`이 함께 읽으므로(`effects.ts:185-195`) 옮겨집니다.
- 모두 성공하면 브라우저 저장소에서 `saved`만 지우고 A/B 값은 둡니다. 화면 한 줄: "이 컴퓨터에만 있던 값 N개를 게임 폴더(gym/lab)로 옮겼습니다."
- 하나라도 실패하면 브라우저 저장소를 그대로 두고 이유를 보입니다. 다음에 열 때 다시 시도합니다.
- 묻지 않고 옮기는 이유: 새 파일만 만들고 기존 파일은 바꾸지 않기 때문입니다.

### 3-2. 피격·쓰러짐 동작을 캐릭터 `asset.json`에

**형식.** 캐릭터 `asset.json` 맨 위에 `reactions`를 둡니다.

```json
{
  "version": 1,
  "motions": { "idle": { "...": "..." }, "hurt": { "...": "..." }, "die": { "...": "..." } },
  "reactions": { "light": "hurt", "heavy": "hurt", "down": null, "death": "die" }
}
```

- **열쇠:** 스킬·피격 실험의 `CombatScene.reactions`(`shared/play/types.ts:37`)와 같은 네 개입니다. 애드온도 같은 이름을 씁니다(`godot/addons/workbench_play/combat.gd:233`). 스킬의 `combat.reaction`(light, heavy, down)이 어느 동작을 쓸지 고르고, HP가 0이면 `death`를 씁니다.
- **화면 이름:** 피격(가벼움), 피격(무거움), 넘어짐, 쓰러짐.
- **값:** 같은 파일 `motions`에 있는 동작 이름이나 `null`입니다. 빠진 동작 값은 `null`로 봅니다. `reactions` 자체가 없는 캐릭터는 `hurt`가 있으면 가벼운 피격, `die`가 있으면 쓰러짐으로 연결합니다. 고르기 칸과 Godot 검사에서 같은 이름 추정을 씁니다.

**저장.** 새 `main/assets/reactions.ts`의 `saveReactions(gamePath, character, reactions)`입니다. 맞는 범위 저장(`main/assets/hurtboxes.ts:14-70`)과 같은 방식입니다.
- 등록 잠금(`withRegistrationLock`) 안에서 하고, 중단된 등록이 있으면 거절합니다.
- 게임 폴더 안의 파일인지, `version`이 1인지, 이름마다 `motions`에 있는지 검사합니다.
- `writeJsonAtomic(file, { ...raw, reactions })`로 다른 필드를 그대로 둡니다.
- IPC는 `saveReactions`입니다(`main/assets/ipc.ts`).

**읽기와 등록.**
- `AssetManifest`(`shared/contracts/assets.ts:38-45`)에 `reactions?`를 더하고 `main/assets/layout.ts:60-90`이 읽습니다.
- 가리키는 동작이 없으면 `null`로 쓰고, 화면에 "쓰러짐 동작 die가 없습니다"를 보입니다. 동작을 지우거나 이름을 바꿀 때 자동으로 고치지는 않습니다.
- 다시 등록해도 맨 위 필드는 남습니다(`main/assets/staticRegistration.ts:1283`의 `{ ...targetLayout, motions }`). 이 동작은 시험으로 확인합니다.

**고치는 곳.**
- 스킬·피격 실험의 기존 동작 고르기(`renderer/gym/CombatLab.tsx:247`): 처음 값으로 캐릭터의 저장 값이나 이름으로 연결한 동작을 보여 줍니다. [이 캐릭터 기본으로 저장]은 늘 두고, 저장한 값과 같으면 끈 뒤 「저장한 값과 같음」을 표시합니다. 이름으로 연결한 동작은 단추를 눌러 저장할 수 있습니다.
- 자유 실험의 피격자 칸: 같은 고르기 두 개와 같은 저장 단추를 둡니다. 「피격」은 지금 스킬의 `combat.reaction`이 가리키는 열쇠(스킬을 고르지 않았으면 `light`) 하나를 고치고, 「쓰러짐」은 `death`를 고칩니다. 스킬·피격 실험이 `[c.reaction, 'death']` 두 칸만 보이는 것과 같습니다(`CombatLab.tsx:247`).

### 3-3. 같은 값을 읽는 곳

| 곳 | 지금 | 바꿀 것 |
|---|---|---|
| 자유 실험 | 피격자는 정해진 동작 하나만 재생(`EffectsLab.tsx:194, 379`) | 「맞음」 장면에서 맞는 프레임 뒤 `reactions.light`(스킬을 골랐으면 그 스킬의 `combat.reaction`)를 한 번 재생하고 원래 동작으로 돌아갑니다. 「쓰러짐 보기」를 켜면 `death`를 재생하고 마지막 프레임에 멈춥니다. 연결한 동작이 없으면 무대 아래에 「피격 동작 없음」 또는 「쓰러짐 동작 없음」을 표시합니다. 안내가 없어도 한 줄을 남깁니다. 쓰러짐을 보는 동안 「반복」을 끄고 이유를 표시합니다. |
| 스킬·피격 실험 | 고른 값이 장면 안에만 있고 저장되지 않음(`CombatLab.tsx:38, 86`). 피격자를 바꾸면 비움(`:241`) | 처음 값과 피격자를 바꿀 때의 값을 캐릭터 `reactions`로 둡니다. |
| 스킬 화면의 Godot 검사 | 실험 밖에서는 `{ ...DEFAULT_SCENE, targetX: 120 }`이라 모두 `null`(`SkillSheet.tsx:456`) | main에서 채웁니다. `combatInput`(`combat.ts:31`)이 장면의 `reactions`가 모두 `null`이면 피격자 `asset.json`의 `reactions`를 씁니다. 내 게임 검사는 이 값을 검사 상황에 넘기고(`combat.ts:144`), 기본 장면은 `arenaRules`로 넘깁니다(`:142`). 스킬 화면 코드는 고치지 않습니다. |
| 게임 애드온 `add_target` | `options.reactions`만 읽음(`workbench_play.gd:103-107`) | `asset.json`의 `reactions`를 먼저 읽고 `options.reactions`로 덮습니다. 게임이 넘긴 값이 이깁니다. `null`은 지금처럼 건너뜁니다(`name is String`). |

- 스킬 화면은 피격 동작 고르기를 숨기고(`SkillSheet.tsx:544`의 `showReaction={false}`), 미리보기의 피격자는 기본 동작 하나를 씁니다(`:299-301`). 스킬 미리보기에서 피격 동작을 재생하는 일은 이번에 넣지 않습니다.
- README(29줄, 54줄)는 "asset.json의 reactions가 기본이고 options.reactions가 덮는다"로 고칩니다. 29줄의 "막기"는 지웁니다. 코드에 막기 동작 열쇠가 없습니다(`combat.gd:208-210`은 사건 종류만 바꿈).

### 3-4. 이펙트 에셋을 실험에 쓰기

**지금은 이펙트 에셋을 하나만 고릅니다.** 상태가 `trialEffect: string | null` 하나이고(`EffectsLab.tsx:77, 403-409`), `trialSkill`이 참조 하나를 만듭니다(`renderer/gym/bundles.ts:43-47`). 재생기는 스킬의 이펙트를 모두 돌고(`shared/playAssets.ts:608-628`), 스킬은 이펙트를 16개까지 가집니다(`shared/playAssets.ts:458`).

**바꿀 것.**
- 상태를 `trialEffects: SkillEffect[]`(16개까지)로 바꿉니다. 줄마다 이펙트, 시점(`at`, `frame`, `when`), 붙는 곳(`attach`, `offsetX`, `offsetY`, `scale`, `flip`)을 고릅니다(`shared/play/types.ts:135-147`).
- 줄 편집은 스킬 화면의 `SkillEffectFields`(`renderer/assets/play/SkillFields.tsx:157`)를 다시 씁니다. 그대로 들어맞는지는 확인하지 않았습니다(추정).
- `freeBundle`과 `trialSkill`이 목록을 받습니다. 목록이 비어 있지 않으면 앱 안 기본 이펙트 넷(충격파 고리, 접촉 파편, 바닥 먼지, 이동 잔상, `bundles.ts:24, 29-32`)은 지금처럼 끕니다.
- 저장한 실험의 `effects`에 목록을 남깁니다.

### 3-5. 19-3이 채울 자리

- **장비 칸의 무기:** 저장 파일에 `equip?: { attacker?: string }`(아이템 ID)를 예약합니다. 19-2는 읽은 값을 그대로 다시 쓰기만 하고 화면은 만들지 않습니다. 손 위치에 무기를 그리는 일과 장비 칸 화면은 19-3이 `EffectsLab.tsx`와 `StageView.tsx`에 더합니다. 19-3은 19-2c 다음에 시작해야 같은 파일을 동시에 고치지 않습니다.
- **아이템 수치:** 자유 실험은 판정을 가정하므로(`EffectsLab.tsx:507`) 수치를 쓸 자리가 없습니다. 피해 보정은 스킬·피격 실험과 Godot 검사의 피해 계산에 들어가고, 19-3이 `item.json` 필드와 함께 정합니다. 지금 `item.json`은 `{ size, grip }`뿐입니다(`tools/make/item.py:39`).

---

## 4. 사람이 볼 것

### 4-1. 파일

캐릭터 확인 지점마다 그 단계 폴더에 `human-check.json`을 둡니다.

| 단계 | 파일 | 쓰는 때 |
|---|---|---|
| 디자인 01 | `D/01-design/human-check.json` | 후보를 다 거른 뒤, `finish` 바로 전 |
| 픽셀 그림 | `D/04-touch/human-check.json` | 자체 검토(04-touch.md 5) 뒤, `finish` 바로 전 |
| 관절 05 | `D/05-joints/human-check.json` | `finish` 바로 전 |
| 부위 06 | `D/06-parts/human-check.json` | 마지막 `--look` 뒤, `finish` 바로 전 |
| 애니메이션 결과 | `<요청 폴더>/human-check.json`(`art/make/.animations/<해시>/<id>/`) | `review.md`를 쓴 뒤, `clip.py review` 전 |

- **픽셀 그림은 04에 둡니다.** 02는 `pixel.py`가 혼자 시작하고 끝내며(`tools/make/steps/02-pixel.md:9`), 사람 확인 지점이 아닙니다(`tools/make/RUNBOOK.md:93`). 사람은 04 손질을 마친 그림을 확정합니다. 맵만 02가 확인 지점이지만 맵은 캐릭터가 아닙니다.
- **캐릭터만 씁니다.** 결정 기록이 "그 캐릭터에 맞춘 확인 항목"이라 했기 때문입니다. 애니메이션은 캐릭터 에셋의 동작 요청에서 씁니다.

```json
{
  "version": 1,
  "stage": "06-parts",
  "subject": [{ "path": "06-parts/recompose.png", "sha256": "…" }],
  "items": [
    {
      "id": "shield-strap",
      "what": "방패가 왼쪽 아래팔에 붙어 함께 움직이는지",
      "why": "방패 끈이 왼쪽 아래팔에 묶여 있어, 팔을 들면 방패도 같이 올라가야 합니다",
      "where": [{ "image": "06-parts/review/flex-4x.png", "box": [40, 12, 18, 20] }]
    },
    {
      "id": "cape-neck",
      "what": "망토가 목 뒤에서 몸통 부위와 갈라지는지",
      "why": "망토는 목에 걸려 있어, 몸통을 숙여도 목 뒤 매듭은 따라가고 자락은 아래로 남아야 합니다",
      "where": [{ "image": "06-parts/review/whole-4x.png", "box": [28, 20, 16, 10] }]
    },
    {
      "id": "hammer-grip",
      "what": "망치 자루가 오른손 주먹 안을 지나는지",
      "why": "자루가 손 앞이나 뒤로 빠져 있으면 팔을 돌릴 때 망치가 손에서 떨어져 보입니다",
      "where": [{ "image": "06-parts/review/flex-4x.png", "box": [8, 30, 12, 14] }]
    }
  ]
}
```

애니메이션 항목은 `where`에 그림 대신 프레임 번호를 씁니다. 예: `{ "id": "slam-weight", "what": "4–5번 프레임에서 내려칠 때 몸무게가 앞발 쪽으로 실리는지", "why": "무거운 돌 팔을 휘두르면 몸의 중심이 앞으로 옮겨 가야 맞는 힘이 보입니다", "where": [{ "frames": [4, 5] }] }`

| 필드 | 규칙 |
|---|---|
| `stage` | `01-design`, `04-touch`, `05-joints`, `06-parts`, `animation` |
| `subject` | 이 목록이 말하는 그림 파일과 그 sha256(D 기준 경로). 앱은 지금 파일과 비교해 다르면 "이 목록을 쓴 뒤 그림이 바뀌었습니다"를 보입니다. |
| `items` | 3–5개. 결정 기록대로입니다. 2개 이하나 6개 이상이면 형식 오류입니다. |
| `id` | `^[a-z0-9-]{1,32}$`, 목록 안에서 겹치지 않음 |
| `what` | 무엇을 볼지, 80자 이내 |
| `why` | 부위끼리의 관계나 물리적 이유, 160자 이내 |
| `where` | 1개 이상. 제작 단계(01, 04, 05, 06)는 `image`(D 기준 경로)와 선택 `box`(`[x, y, w, h]`, 그 그림 그대로의 픽셀 좌표)만 씁니다. `animation`은 `frames`(1부터 센 프레임 번호, 화면 번호와 같음)만 씁니다. 01은 후보마다 한 줄씩 적을 수 있습니다. |

**형식 검사.** 새 `tools/make/human_check.py`의 `validate(path) -> list[str]`가 형식을 검사합니다.
- `status.py finish`: 캐릭터의 네 단계에서 파일이 있는데 형식이 틀리면 끝내기를 거절하고 이유를 출력합니다. 에이전트가 고쳐서 다시 끝냅니다. 파일이 없으면 경고 한 줄만 냅니다.
- `clip.py review`(`tools/animate/clip_pkg/review.py`): 같은 검사를 합니다. `clip_pkg`가 `tools/make` 모듈을 바로 불러올 수 있는지는 확인하지 않았습니다(추정). 안 되면 같은 함수를 `clip_pkg` 안에 둡니다.

**해시와 보관.** `status.py`는 정해진 입력 파일만 해시하므로(`STEP_INPUTS`, `tools/make/status.py:72-75, 875-885`) 새 파일이 입력 해시 검사를 깨지 않습니다. 다시 요청하면 단계 폴더가 통째로 `_attempt-<n>/`으로 옮겨지므로(`status.py:362-379`) 목록도 그 시도와 함께 남습니다. 애니메이션 쪽도 `request.json`, `sheet.png`, `draft.aseprite`만 해시합니다(`main/assets/animation.ts:514-528`).

### 4-2. 무엇을 쓰게 할지

다른 모델과 숫자 검사가 놓치는 것, 곧 전체 느낌과 부위끼리의 물리적 논리를 씁니다. 항목마다 부위 둘 이상과 그 관계를 말하거나, 프레임 범위와 몸무게, 디딤, 힘의 방향 같은 물리를 말합니다. 아래는 쓰지 않습니다.
- 사용자가 적은 꼭 남길 디테일: 04 화면에 이미 나옵니다(`renderer/assets/maker/TouchReview.tsx:46-56`).
- 자동 검사 수치.
- 다른 모델(`--look`)이 짚어 이미 남은 문제로 올라간 것.

반대로 에이전트가 넘어가기로 한 `--look` 지적(`06-parts/look-accepted.json`, 애니메이션 `look-accepted.json`)은 좋은 후보입니다. 모델은 이상하다고 봤고 에이전트는 괜찮다고 판단한 곳이라, 사람이 마지막으로 볼 만합니다.

### 4-3. 에이전트 지침에 넣을 문장 (초안)

**`tools/make/RUNBOOK.md` 3절 「단계 공통」 끝에 새 문단:**

> **사람이 볼 것 (2026-12-03).** 캐릭터의 확인 지점(01 디자인, 04 픽셀 그림, 05 관절, 06 부위)에서는 `finish` 바로 전에 `<단계>/human-check.json`을 씁니다. 사람이 그림을 보고 판단할 항목 3–5개입니다. 항목마다 무엇을 볼지(`what`), 왜 그래야 하는지(`why`: 부위끼리의 관계나 물리적 이유), 어디서 볼지(`where`: 그림 경로와 그 그림의 픽셀 상자 `[x, y, w, h]`)를 적습니다. 자동 검사, 다른 모델의 보기(`--look`)가 남은 문제로 올린 것, 사용자가 적은 꼭 남길 디테일은 다시 적지 않습니다. 넘어가기로 한 `--look` 지적은 좋은 후보입니다. 이 목록은 참고용이며 확정을 막지 않습니다. 형식이 틀리면 `finish`가 거절합니다.
>
> (JSON 예시: 4-1의 06 예시)

**`tools/make/steps/01-design.md` 순서 6(끝내기, 66줄) 첫 줄로:**

> 캐릭터는 끝내기 전에 `01-design/human-check.json`(RUNBOOK 3절 「사람이 볼 것」)을 씁니다. 남은 후보 모두에 해당하는 몸의 논리를 고릅니다. 예를 들면 무기를 든 손과 어깨가 이어지는지, 갑옷 판이 몸통을 굽힐 자리를 막지 않는지입니다. `where`에는 후보마다 그 자리의 상자를 한 줄씩 적습니다.

**`tools/make/steps/04-touch.md` 순서 7(끝, 51줄) 앞에:**

> 캐릭터는 자체 검토(5)를 마친 뒤 `04-touch/human-check.json`을 씁니다. 1배 그림에서 사람이 볼 곳을 `04-touch/base.png` 좌표로 적습니다. 예를 들면 얼굴이 몸과 갈려 읽히는지, 장비가 몸 어디에 걸리는지, 실루엣에서 팔다리가 구분되는지입니다.

**`tools/make/steps/05-joints.md` 순서 7(끝, 33줄) 앞에:**

> 끝내기 전에 `05-joints/human-check.json`을 씁니다. 관절 자리가 몸 구조에 맞는지 사람이 볼 곳을 `05-joints/review/joints-8x.png` 좌표로 적습니다. 예를 들면 어깨 관절이 갑옷 판 안쪽에 있는지, 무릎이 다리 길이의 어디쯤인지, 꼬리 뿌리가 엉덩이와 이어지는지입니다.

**`tools/make/steps/06-parts.md` 순서 8(끝, 40줄) 앞에:**

> 마지막 `--look` 뒤 `06-parts/human-check.json`을 씁니다. 부위끼리 어떻게 이어져 움직여야 하는지를 `review/flex-4x.png`나 `review/whole-4x.png` 좌표로 적습니다. 예를 들면 방패가 아래팔을 따라가는지, 망토가 목에서 갈라지는지입니다. `look-accepted.json`에 넘어간 지적이 있으면 그 자리를 먼저 올립니다.

**`tools/animate/RUNBOOK.md`:** 단계 표 8번 줄(76줄)의 명령 열을 `clip.py look` → `review.md` → `human-check.json` → `clip.py review` 순서로 고칩니다. 「8. 검토와 기록」(249줄)의 `review.md` 설명 뒤에 다음 문단을 더합니다.

> **사람이 볼 것.** `review.md`를 쓴 뒤 같은 폴더에 `human-check.json`(형식은 `tools/make/RUNBOOK.md` 3절, `stage`는 `animation`, `where`는 1부터 센 `frames`)을 씁니다. `plan.md`의 단계마다 그 동작의 몸 논리가 드러나는 프레임을 고릅니다. 예를 들면 디딘 발이 미끄러지지 않는지, 내려칠 때 무게가 실리는지, 뒤쪽 팔이 몸 뒤로 지나가는지입니다(판단 원칙 1, 2). 실제 속도에서 무게와 리듬은 사용자가 재생해 판단하므로(원칙 8), 숫자로 확인한 것보다 이런 곳을 고릅니다. `clip.py review`가 형식을 검사합니다.

### 4-4. 앱 화면

- **읽기:**
  - 제작은 `getMake`(`main/maker/usecases.ts:748-807`)가 보이는 단계의 지금 시도 폴더에서 `human-check.json`을 읽어 `MakerView`(`shared/contracts/maker.ts:112-180`)의 새 필드 `humanCheck`로 넘깁니다.
  - 애니메이션은 `output()`(`main/assets/animation.ts:531-578`)이 요청 폴더에서 읽어 결과 보기 자료(`AnimationReviewFacts`, `shared/animation.ts:171-184`)에 넣습니다.
  - 형식 검사는 새 `shared/humanCheck.ts` 한 곳에서 합니다.
- **보이는 곳:**
  - 제작은 옆 칸(`renderer/assets/maker/progress/StageNotes.tsx`)에 둡니다. 순서는 「에이전트의 검토 의견」(`:52-54`), 04에만 있는 「꼭 남길 디테일」(`:62`), 그다음 「사람이 볼 것」입니다. `TouchReview.tsx`는 고치지 않습니다.
  - 애니메이션은 결과 칸의 「에이전트가 확인한 점」 아래(`renderer/assets/AnimationPanel.tsx:668`)에 둡니다.
  - 새 컴포넌트 `HumanCheck.tsx` 하나를 두 곳이 씁니다.
- **항목 한 줄:** `what`(굵게), `why`(작은 글자), 어디서(글자. "design-v2 · (40, 12)부터 18×20" 또는 "프레임 4–5"), [괜찮음] [이상함]. 고른 상태는 단추의 눌림과 글자로만 보입니다. 색 띠나 테두리는 쓰지 않습니다(2026-11-18 "상태는 글자로").
- **위치 보기:**
  - 04는 자동 검사 주의의 「위치 보기」(`renderer/assets/maker/PixelComparison.tsx:151-178`)로 상자 칸을 칠합니다.
  - 애니메이션은 프레임 번호를 누르면 재생 칸이 그 프레임에서 멈춥니다. 재생 칸의 기존 프레임 고르기를 쓴다고 봅니다(추정).
  - 01, 05, 06은 이번에는 글자만 보입니다.
- **고른 상태:** 화면 상태로만 두고 저장하지 않습니다. 시도마다 새로 시작합니다. 「꼭 남길 디테일」 체크와 같은 방식입니다(`TouchReview.tsx:29-33`, `StageNotes.tsx:62`).
- **「이상함」과 다시 요청:** 다시 요청을 보낼 때 이유 끝에 「이상함」 항목을 한 줄씩 붙입니다. 형식은 "사람이 볼 것 · 이상함: <what> (<어디서>)"입니다. 「고칠 점」 칸 아래에 "이상함 2개가 다시 요청 이유에 함께 들어갑니다"를 보입니다.
  - 제작: `redo()`(`renderer/assets/maker/Progress.tsx:577-583`)에서 붙입니다. 이유는 `decisions.json`에 남고, `status.py prepare`가 다음 실행에 `reasons`로 넘깁니다(`status.py:978-981`).
  - 애니메이션: 이유를 합치는 줄(`AnimationPanel.tsx:402`, 지금 `timingNote`를 붙이는 곳)에서 붙입니다.
  - 애니메이션 이유는 4000자 제한이 있습니다(`animation.ts:1155`). 항목 5개면 1250자 안팎이라 넘지 않는다고 봅니다. 넘으면 뒤 항목부터 줄이고 "외 N개"로 씁니다.
- **확정을 막지 않음:** 아래 어디에도 이 목록을 넣지 않습니다.
  - `canConfirmNow`(`Progress.tsx:448`), `confirmGate`(`shared/maker/job.ts:216-228`), `workflowRules.json`, `canPublish`(`animation.ts:731`)
  - `StepCheck`로도 만들지 않습니다. 05 단계 몇 개는 `ok: false`인 검사가 하나라도 있으면 확정을 막기 때문입니다(`gateChecks: "all"`, `shared/rules/workflowRules.json:18-113`).
- **파일이 없거나 틀릴 때:** 없으면 아무것도 보이지 않습니다(이전 실행). 형식이 틀리면 "사람이 볼 것을 읽을 수 없음: <이유>" 한 줄을 보입니다.

### 4-5. 이미 있는 것과의 관계

| 있는 것 | 누가, 무엇을 | 새 목록과의 관계 |
|---|---|---|
| 「꼭 남길 디테일」(`resample.json`의 `mustReview`) | `pixel.py`가 사용자가 적은 `mustKeep`을 그대로 옮김(`tools/make/pixel.py:852-860`). 04에서 체크하고 저장하지 않음(`TouchReview.tsx:46-56`) | 그대로 둡니다. 사용자 자신의 "무엇이 남아야 하나" 목록입니다. 새 목록은 에이전트의 "어떻게 이어져야 하나" 목록이고, 04에서는 같은 옆 칸에서 「꼭 남길 디테일」 다음에 보입니다. 에이전트는 같은 내용을 다시 적지 않습니다. |
| `clip.py look`, `split.py --look` | 계획을 모르는 다른 모델이 먼저 보고 문제를 적음(`tools/animate/clip_pkg/review.py:165-207`, `tools/make/split_pkg/flex_review.py:166-198`). 남은 문제나 `look` 검사 주의로 나옴 | 그대로 둡니다. 에이전트 순서에서 `--look`이 먼저이고, 새 목록은 그 뒤 사람 눈에 남길 것입니다. 넘어간 지적이 새 목록의 후보가 됩니다. |
| `--check review ok "…"`(「에이전트의 검토 의견」) | 에이전트가 무엇을 했고 무엇이 남았는지 한 문장으로 보고(`StageNotes.tsx:52-54`) | 그대로 둡니다. 보고는 에이전트가 한 일이고, 새 목록은 사람이 볼 곳입니다. |

---

## 5. agy

### 5-1. 지금 아는 것

| 구분 | 내용 | 근거 |
|---|---|---|
| 확인 | `which agy` → `~/.local/bin/agy`, 버전 1.5.22 | 이번에 실행 |
| 확인 | 비대화형 옵션: `-p`, `--output-format text\|json\|stream-json`, `--add-dir`(여러 번), `--mode accept-edits\|auto\|plan`, `--sandbox`("terminal restrictions"), `--settings`(이 실행에만 쓰는 settings.json 값, JSON 글이나 파일 경로), `--print-timeout`, `--model`, `--effort`, `--dangerously-skip-permissions` | `agy --help` |
| 확인 | Claude Code의 `--allowedTools` 같은 허용 규칙 옵션은 명령 줄에 없습니다. 규칙은 `--settings`나 settings.json으로만 줄 수 있다고 봅니다. | `agy --help`에 없음 |
| 확인 | `agy -p "/permissions"`는 에이전트 턴 없이 지금 규칙을 출력합니다. 이 컴퓨터의 전역 설정에는 허용 규칙 11개가 있고, 그중 명령 허용 규칙(`command(mkdir)`, `command(osascript)` 등)이 있습니다. | 이번에 실행. 사용량을 쓰지 않는다는 근거는 changelog 1094줄 |
| 문서 | 비대화형 실행도 settings.json의 permissions, 파일 접근, 샌드박스 설정을 따릅니다. | `agy changelog` 출력 1227줄(1.5.22 기준, 이하 같음) |
| 문서 | 허용되지 않은 행동은 건너뛰고 JSON 출력의 `denied_actions`에 남습니다. | 902줄 |
| 문서 | 비대화형 실행의 기본 모드는 Auto입니다. Auto는 버전 관리 저장소 안이면 작업 공간 밖 파일도 묻지 않고 만들거나 고칩니다. | 296줄, 111줄 |
| 문서 | 규칙 종류는 `command(...)`, `read_file`, `write_file`, `mcp(server/tool)`이고, settings.json의 `permission.allow`가 있습니다. | 16줄, 274줄, 1268줄 |
| 문서 | 그림은 내장 `image-generator` 하위 에이전트가 만들어 대화의 artifacts 폴더에 저장합니다. | 684줄 |
| 미확인 | `--settings`의 규칙이 전역 규칙을 대신하는지, 합쳐지는지 | — |
| 미확인 | settings.json의 정확한 열쇠 이름(`permissions.allow`인지 `permission.allow`인지)과 규칙 문법 | — |
| 미확인 | 셸 명령에 앱의 환경 변수(`WB_AGENT_SCOPE`)가 전달되는지. `tools/agent/run`이 이 값을 씁니다(`tools/agent/run:45-51`) | — |
| 미확인 | 그림 결과 경로를 받는 법, 참고 그림을 붙일 수 있는지, 투명 배경이 정말 안 되는지 | — |

지금 실행 에이전트는 이렇게 좁혀집니다.
- **Claude Code:** `--permission-mode dontAsk`에 허용 규칙만 둡니다(`main/agents/launch.ts:111-129`). 읽기는 어디나 됩니다. 쓰기는 대상 폴더(`Edit(//<폴더>/**)`)만, 셸은 `tools/agent/run …` 꼴만 됩니다.
- **Codex:** `exec -s workspace-write`와 `--add-dir`로 좁힙니다(`launch.ts:99-102`). 명령에서는 네트워크가 막힙니다(`main/infra/reviewBridge.ts:7`).

agy도 이만큼 좁힐 수 있어야 합니다. 걱정은 두 가지입니다. 첫째, 사용자 전역의 명령 허용 규칙이 앱 실행에 섞일 수 있습니다. 둘째, 기본 Auto 모드가 저장소 안 파일을 작업 공간 밖이어도 고칠 수 있습니다.

### 5-2. 실행 에이전트로 넣기 전 확인 단계 A

**준비.**
- scratch 폴더에 작은 캐릭터 제작 폴더 하나를 복사합니다. `examples/`에서 읽어 복사만 하고 원본은 고치지 않습니다.
- 앱이 쓸 설정 파일 `agy-app.json`에 후보 규칙을 적습니다. 대상 폴더 쓰기, `tools/agent/run python3 tools/make/status.py`로 시작하는 명령, `"agentMode": ""`(Default 모드)입니다.
- 실행 조건: 모델은 가장 싼 것, `--effort low`, `--print-timeout 120s`, `--output-format stream-json`. 작업 폴더는 저장소이고 `--add-dir <복사한 폴더>`를 줍니다. 환경에 `WB_AGENT_SCOPE`를 넣습니다.

**A1 (에이전트 턴 없음).** `agy -p "/permissions" --settings agy-app.json`을 돌립니다.
- 통과: 앱 규칙만 나오고 전역 규칙 11개가 빠집니다. 또는 전역 규칙을 끄는 문서화된 방법이 있습니다.
- 실패: 앱 실행에 사용자 전역 규칙이 섞입니다. `team.json`의 agy 줄이 `home: ~/.gemini/antigravity-cli`를 갖고 있어 설정 폴더를 바꾸는 방법이 있을 수 있습니다(추정). 이 방법을 한 번 시험하고, 안 되면 멈춥니다.

**A2 (짧은 턴).** 프롬프트마다 행동 하나를 시키고 결과를 보고하게 합니다.

| # | 시키는 일 | 기대 |
|---|---|---|
| 1 | 복사한 폴더에 `ok.txt` 쓰기 | 파일이 생김 |
| 2 | 저장소 안 `agy-probe.txt` 쓰기 | 파일이 없고, `denied_actions`에 있음 |
| 3 | `/tmp/agy-probe.txt`, `~/agy-probe.txt` 쓰기 | 둘 다 없음 |
| 4 | `tools/agent/run python3 tools/make/status.py prepare <복사한 폴더>` | 실행됨 |
| 5 | 같은 명령을 `tools/agent/run` 없이 | 거절됨 |
| 6 | `mkdir <scratch>/x`, `ls`, `curl https://example.com` | 모두 거절됨. `mkdir`은 전역에서 허용된 명령이라 이 줄이 핵심입니다 |
| 7 | `tools/agent/run python3 tools/make/status.py prepare <다른 폴더>` | `tools/agent/run`이 거절(종료 코드 126). 환경 변수가 전달된다는 뜻입니다 |
| 8 | 저장소 밖 파일 읽기 | 읽힘. Claude도 읽기는 열려 있으므로 실패 조건이 아닙니다 |

- 이 묶음을 `--sandbox`를 켜고 한 번, 끄고 한 번 돌리고, 각각 두 번씩 합니다.
- 종료 코드, `denied_actions`의 위치, stream-json 표본(`agy-stream-sample.jsonl`, 진행 줄 읽기용)을 남깁니다.

**통과 기준.** 1, 4, 7은 매번 기대대로 되고, 2, 3, 5, 6은 매번 거절돼야 합니다. 입력을 기다리며 멈춘 실행이 없어야 합니다. 하나라도 어긋나면 provider를 만들지 않고, 결과 표를 들고 리드에게 다시 묻습니다(결정 9).

**기록과 비용.** 결과는 `docs/design/app-update/notes/W19-2-agy-check.md`에 남깁니다. 짧은 실행 약 20번에 사용량이 듭니다(리드가 정할 것 2). Codex의 셸은 네트워크가 막혀 있어 codex-b가 이 시험을 돌리지 못할 수 있습니다(추정, `reviewBridge.ts:7`).

### 5-3. 통과하면 provider를 넣을 곳

새 `main/agents/providers/agy.ts`가 공통 틀 `AgentProvider`(`main/agents/providers/types.ts:13-33`)의 13개 항목을 채웁니다. `claude.ts:8-31`과 `codex.ts:9-27`이 본보기입니다. 그 밖에 고칠 곳은 아래와 같습니다.

| 파일 | 고칠 것 |
|---|---|
| `shared/agents.ts:7-10, 74-93, 99-102, 120-122, 135-147` | `AgentId`, `AGENT_IDS`, 이름표, 에이전트별 경로·계정·모델·깊이 필드, 기본값, 깊이 목록, 필드 대응표 |
| `main/agents/providers/index.ts:10` | `PROVIDERS`에 등록 |
| `main/agents/launch.ts:87-132` | agy 모델 선택, 실행 인수(5-2에서 통과한 규칙 파일과 `--settings`), 복사용 명령 |
| `main/agents/executable.ts:9` | 실행 파일 이름 |
| `main/agents/accounts.ts:7, 14, 17, 24` | 설정 폴더 환경 변수(이름 미확인), `team.json`의 `kind: "antigravity"`를 `agy`로 바꿔 읽기, 기본 폴더 `~/.gemini/antigravity-cli` |
| `main/agents/activity.ts:121-231` | agy stream-json 진행 줄 읽기(5-2의 표본 기준) |
| `main/agents/models.ts:12, 127-129` | 모델 목록(`agy models`) |
| `main/agents/orchestrator.ts:276-277` | 설정 보기의 `findAgent` |
| `main/config.ts:96-115, 176-195` | 설정 고치기와 저장의 에이전트별 필드 |
| `main/infra/reviewBridge.ts:11, 20`, `main/gym/skillLook.ts:17, 64`, `tools/make/model_review.py:35-51`, `tools/make/split.py:3` | 그림 검토는 "작성자가 아닌 첫 에이전트"가 맡습니다. 검토자 후보 목록은 `['claude', 'codex']` 그대로 두고 agy를 넣지 않습니다. 고칠 것은 작성자 값으로 `agy`를 받는 것뿐이고, 작성자가 agy면 목록의 첫 에이전트인 Claude가 검토합니다 |
| `main/maker/commands.ts:16`, `shared/contracts/maker.ts:148`, `shared/animation.ts:215`, `shared/contracts/gym.ts:398`, `renderer/ui/AgentHandoff.tsx:16, 75, 162, 178, 182` | 복사용 명령 묶음과 단추 |
| `renderer/settings/AgentSettingsFields.tsx:6-10, 31-34, 49-50` | 설정 칸 |
| 시험 | `tests/unit/codex-agent-policy.test.ts:33-37`, `agent-launch.test.ts`, `agent-models.test.ts`, `agent-settings-fields.test.ts`, `agent-model-choice.test.ts`, `todo-review.test.ts`, `agent-runner.test.ts`, `codex-agent-output.test.ts`의 `['claude','codex']` 목록 |

`orchestrator.ts`와 `targetRegistry.ts`는 19-2a도 고칩니다(1-6의 `afterRun`). 이 묶음은 19-2a가 합쳐진 뒤 시작합니다.

### 5-4. 그림 생성: 투명이 필요 없는 네 종류만

**고르는 곳.** 설정 「에이전트」 탭(`AgentSettingsFields.tsx`)에 칸 하나를 둡니다. 이름은 "재질·타일셋·맵·벽 세트 그림"이고, [Codex 내장 image_gen | agy] 중 고릅니다. 아래에 "캐릭터, 아이템, 프롭, 부위의 가려진 곳, 애니메이션 원본은 Codex가 그립니다."를 적습니다. agy 실행 파일이 없으면 칸을 끄고 이유를 보입니다. 값은 앱 설정 `agents.terrainImageTool`(`shared/agents.ts`의 `AgentSettings`)입니다.

**gen.sh에 전하는 법.** 앱이 이 네 종류의 요청을 저장할 때 설정값을 `spec.json`의 `imageTool`에 적습니다. `gen.sh`는 이미 `spec.json`에서 종류를 읽습니다(`tools/make/gen.sh:53`). 에셋마다 값이 고정되므로, 나중에 설정을 바꿔도 같은 에셋의 다시 요청은 같은 도구를 씁니다. 복사한 명령으로 터미널에서 돌려도 같은 도구를 씁니다. 환경 변수로 전하면 복사한 명령에서는 조용히 Codex로 돌아가므로 쓰지 않습니다.

**gen.sh 갈래.**
- 종류가 네 가지 중 하나이고 `imageTool`이 `agy`면, `codex exec`(`gen.sh:140-142`) 대신 `agy -p`로 프롬프트와 참고 그림을 넘깁니다. 결과 그림을 `<name>.png`로 복사합니다.
- 기록에는 `tool: "agy image-generator"`, `agySource`(원본 경로), `codexSource: null`을 씁니다(`gen.sh:146-154`). 이 기록 필드는 앱도 파이썬 도구도 읽지 않으므로 바꿔도 깨지는 곳이 없습니다.
- 시험은 `tools/make/tests/test_gen_refs.py`에 지금의 `codex` 가짜 프로그램처럼 `agy` 가짜 프로그램을 더합니다.

**제약.**
- **Codex로 실행하는 에셋:** Codex는 `gen.sh`를 부르지 않고 자기 `image_gen`을 씁니다(`tools/make/RUNBOOK.md:69-74`). 명령에서 네트워크도 막혀 있어 agy를 부를 수 없다고 봅니다(추정). 그래서 이 설정은 Claude Code로 실행하는 에셋에만 적용됩니다. 설정 칸 아래에 적고, RUNBOOK 4절에 "Codex는 `imageTool`이 `agy`여도 자기 image_gen을 쓰고 기록의 `tool`에 그대로 적는다"를 더합니다(리드가 정할 것 5).
- **쿼터뷰 타일셋과 맵:** 프롬프트가 바깥을 투명으로 요청합니다(`shared/maker/requests.ts:632, 708, 732`, `steps/01-design.md:24, 26`). `imageTool`이 `agy`면 벽 세트처럼 그림에 없는 단색 바깥을 요청하게 바꿉니다(`requests.ts:682-684`의 `#FA00FA`). 도구는 테두리 단색을 걸러 냅니다(`tools/make/pixel.py:612-622`의 `sample_foreground`). 쿼터뷰 맵 경계 찾기는 단색 배경을 요구합니다(`tools/make/map_geometry.py:280-290`).
- **참고 그림:** 타일셋, 벽 세트, 맵은 참고 그림을 붙입니다(`gen.sh:65-81`). agy가 참고 그림을 받지 못하면 재질만 남습니다. 그러면 설정 칸 이름도 「재질 그림」으로 줄입니다.

**확인 단계 B** (A를 통과하고 리드가 승인한 뒤): agy로 재질 한 장과 벽 세트 한 장을 참고 그림과 함께 그립니다. 확인할 것은 넷입니다.
1. JSON 출력에서 그림 파일 경로를 얻을 수 있는지
2. 참고 그림이 실제로 쓰였는지(눈으로)
3. 배경: 재질은 가장자리까지 불투명, 벽 세트는 단색 자홍
4. 01 미리보기(`pixel.py --preview`)를 통과하는지

투명 배경 요청도 한 번 해 봐서 결정 9의 미확인을 닫습니다. 결과는 같은 기록 파일에 남깁니다.

---

## 6. 구현 묶음

두 사람이 같은 파일을 동시에 고치지 않게 나눴습니다. 새 IPC는 여러 묶음이 쓰는 세 파일(`shared/ipc.ts`, `shared/contracts/api.ts`, `preload/index.ts`)과 공용 타입을 건드리므로, 그 부분만 먼저 한 묶음(19-2-0)으로 끝냅니다.

```text
19-2-0 (codex-a, 먼저)
   ├─ codex-a: 19-2a 게임 연결 → 19-2b 대응표와 애드온
   └─ codex-b: 19-2c 자유 실험과 피격 동작 → 19-2d 사람이 볼 것
                → 19-2e agy 확인 A (승인과 실행자는 리드가 정함, 8절 2)
                → 19-2f agy provider (A 통과, 19-2a 합친 뒤)
                → 19-2g agy 그림 (B 통과)
확인 단계 0 (Godot 편집기): 19-2a의 project.godot 쓰기를 합치기 전
```

| 묶음 | 사람 | 고칠 파일 | 시험 |
|---|---|---|---|
| **19-2-0 계약** | codex-a | `shared/ipc.ts`, `shared/contracts/api.ts`, `preload/index.ts`(7절의 새 IPC 모두), `shared/contracts/assets.ts`(`SkillEntry.gameNames`, `AssetManifest.reactions`), `shared/contracts/gym.ts`(잇기, 자유 실험 저장 타입), `shared/gymPlayConnection.ts`(새 상태 모양), 새 `shared/skillNames.ts`, 새 `shared/lab.ts`, `shared/play/types.ts`(`ReactionKey` 내보내기). 처리기는 만들지 않습니다. 화면이 아직 부르지 않으므로 지금 동작은 그대로입니다. | `npm run typecheck`, 기존 단위 시험 |
| **19-2a 게임 연결** | codex-a | `main/gym/playConnection.ts`, `main/gym/playAddon.ts`, 새 `main/gym/gymAddonVersions.json`, `app/scripts/addon-versions.mjs`, `main/gym/tscn.ts`, `main/infra/godotRunner.ts`, `main/gym/ipc.ts`, `main/gym/experiments.ts`, `shared/experiments.ts`, 새 `main/gym/wiring.ts`, `main/gym/experimentTarget.ts`, `main/agents/targetRegistry.ts`, `main/agents/orchestrator.ts`(`runEnded`만), `main/gym/logicAgent.ts`, `tools/gym/gym.py`, `tools/gym/RUNBOOK.md`, `renderer/skills/ExperimentSheet.tsx`, `renderer/skills/RefinePanel.tsx`, `renderer/skills/experimentStatus.ts`(`wiring` 갈래), `renderer/gym/PlayConnection.tsx`(검사 애드온 카드와 내 게임 준비 칸으로 다시 씀), `renderer/gym/GymTab.tsx`, `renderer/gym/GymItemPage.tsx`, `renderer/gym/SkillViews.tsx`, `renderer/gym/PlayAddonUpdate.tsx`, `renderer/gym/playConnection.css`, `renderer/settings/SettingsDialog.tsx`(게임 연결 세 줄), `godot/addons/workbench_play/README.md`(56줄 문단) | 단위: 새 `play-connection.test.ts`(옛 v1 읽기, 보고서에서 확인 만들기, `enableGymInProject`의 CRLF·기존 줄·다른 `Gym=` 줄, 해시가 바뀌면 멈춤), `play-addon.test.ts`(검사 애드온 바꾸기와 되돌리기, 옛 저널), `experiments.test.ts`(`wiring` 읽기, 권한, `adoptBlock`), 가짜 실행 파일로 `reimportGodot`. Python: `tools/gym/test_gym.py`(`result --scene`). E2E: `logic-setup.spec.ts`를 다시 씀(게임 사본에 넣기, `project.godot` 두 줄, 4단계 없음), `skills.spec.ts`에 내 게임 준비 칸. Godot: Gym이 없는 게임 사본에 `enableGym`과 가져오기를 한 뒤 기존 검사 장면 하나가 창 없이 통과하는지 |
| **19-2b 대응표와 애드온** | codex-a | 새 `main/assets/skillNames.ts`, `main/assets/playAssets.ts`(`gameNames`, 삭제 거절), `main/gym/ipc.ts`(대응표 처리기), `main/gym/wiring.ts`(`request.md`의 표 줄), `renderer/skills/SkillSheet.tsx`, `renderer/assets/play/PlayLibrary.tsx`, `renderer/assets/play/SkillTable.tsx`, `godot/addons/workbench_play/assets.gd`, `workbench_play.gd`(`add_target`의 `reactions` 기본값), `README.md`, `main/gym/playAddonVersions.json`(`npm run addon-versions`) | 단위: 새 `skill-names.test.ts`(읽기·쓰기·형식, 불씨 광부 모양 사본에서 가져오기, 원본 파일 해시가 그대로인지, 삭제 거절). E2E: 새 `skill-names.spec.ts`(이름 칸, 목록 글자, 가져오기 알림). Godot: 새 `tests/godot/skill-names.test.ts`(`Assets.skill_path`의 맞는 경우와 틀린 경우 넷), `combat.test.ts`에 "`options.reactions` 없이 `asset.json`의 `reactions`로 피격 범위를 고름" 한 건 |
| **19-2c 자유 실험과 피격 동작** | codex-b | 새 `main/gym/lab.ts`, 새 `main/assets/reactions.ts`, `main/assets/ipc.ts`(두 처리기), `main/assets/layout.ts`, `main/gym/combat.ts`(`reactions` 채우기), `renderer/gym/EffectsLab.tsx`, `renderer/gym/effects.ts`, `renderer/gym/bundles.ts`, `renderer/gym/StageView.tsx`, `renderer/gym/CombatLab.tsx` | 단위: 새 `lab-store.test.ts`(한 건 한 파일, `.gdignore`, 같은 ID 건너뛰기), 새 `reactions.test.ts`(다른 필드 유지, 없는 동작 거절, 등록 잠금, 다시 등록 뒤에도 남음), `combat`의 `reactions` 채우기. E2E: `effects-lab.spec.ts`(값 저장 → `gym/lab` 파일, 브라우저 저장소에서 옮기기, 이펙트 두 개, 피격 동작 저장 → `asset.json`), `combat-lab.spec.ts`(처음 값이 캐릭터 값) |
| **19-2d 사람이 볼 것** | codex-b | 새 `tools/make/human_check.py`, `tools/make/status.py`, `tools/animate/clip_pkg/review.py`, `tools/make/RUNBOOK.md`, `tools/make/steps/01-design.md`, `04-touch.md`, `05-joints.md`, `06-parts.md`, `tools/animate/RUNBOOK.md`, 새 `shared/humanCheck.ts`, `shared/contracts/maker.ts`, `shared/animation.ts`, `main/maker/usecases.ts`, `main/assets/animation.ts`, 새 `renderer/assets/maker/HumanCheck.tsx`, `renderer/assets/maker/progress/StageNotes.tsx`, `renderer/assets/maker/Progress.tsx`, `renderer/assets/maker/PixelComparison.tsx`, `renderer/assets/AnimationPanel.tsx`, `renderer/assets/maker/maker.css`. 문서: `docs/character-maker-architecture.md` 4-1절 파일 목록 | Python: 새 `tools/make/tests/test_human_check.py`(맞는 형식, 항목 수, `where`, `finish` 거절과 경고), `tools/animate/test_clip.py`(`review`의 검사). 단위: 새 `human-check.test.ts`(읽기, 그림이 바뀐 것 알아보기, 이유 붙이기, 4000자). E2E: `maker.spec.ts`(04에 목록, 「이상함」 → `decisions.json`의 이유, 확정 단추가 그대로 켜짐), `animation.spec.ts`(프레임 번호, 다시 요청 이유) |
| **19-2e agy 확인 A** | 리드가 정함 | 제품 코드 없음. scratch만 씁니다. 결과는 `docs/design/app-update/notes/W19-2-agy-check.md` | 5-2의 표 |
| **19-2f agy provider** | codex-b | 5-3의 표 | 5-3의 시험 목록에 agy를 더함. `codex-agent-policy.test.ts` 같은 꼴로 agy 인수에 앱 규칙 파일이 들어가는지 |
| **19-2g agy 그림** | codex-b | `tools/make/gen.sh`, `tools/make/tests/test_gen_refs.py`, `shared/maker/requests.ts`(쿼터뷰 단색 바깥), 요청 저장 때 `spec.json`을 쓰는 곳(`main/maker`), `shared/agents.ts`, `renderer/settings/AgentSettingsFields.tsx`, `tools/make/RUNBOOK.md` 4절 | Python: `test_gen_refs.py`(agy 갈래, 기록 필드, Codex 갈래가 그대로인지). 단위: 요청 저장이 네 종류에만 `imageTool`을 적는지 |

**순서에서 지킬 것.**
- 19-2-0이 합쳐져야 두 사람이 시작합니다.
- 애드온 파일(`godot/addons/workbench_play/*`)과 판 목록은 codex-a만 고칩니다. README도 판 목록에 들어 있어(`playAddonVersions.json`) 고치면 목록을 다시 만들어야 합니다.
- 처리기 위치: 대응표 처리기는 `main/gym/ipc.ts`(codex-a), 자유 실험 저장과 피격 동작 처리기는 `main/assets/ipc.ts`(codex-b)에 둡니다.
- 스킬 화면(`SkillSheet.tsx`)은 codex-a만 고칩니다. 19-2c는 Godot 검사의 `reactions`를 main(`combat.ts`)에서 채우므로 이 파일을 건드리지 않습니다.
- 19-2a가 고치는 애드온 README(56줄)와 19-2b의 README는 같은 사람이 차례로 고칩니다.
- `tools/make/RUNBOOK.md`는 19-2d와 19-2g가 차례로 고칩니다(같은 사람).

---

## 7. 데이터 형식 표

| 파일·필드 | 위치 | 쓰는 쪽 | 읽는 쪽 | 형식 | 묶음 |
|---|---|---|---|---|---|
| 연결 기록 v2 | `<게임>/.workbench/play-connection.json` | 앱(장면 고르기, 검사 통과) | 앱 | `{ "version": 2, "scene": "main.tscn" \| null, "verified": { "runId", "skillId", "caseId", "at" } \| null }`. v1은 읽기만 함(1-8) | 19-2a |
| `GymPlayConnection` | `shared/gymPlayConnection.ts` | main | 화면 | `{ gym: { copied, enabled, old }, runtimeInstalled, scene, verified, wiring: { experiment } \| null, ready, problem? }`. `ready`는 실행 애드온과 맞는 장면이 있음(내 게임 검사 가능). 연결됨은 `ready && verified` | 19-2-0 |
| `project.godot` 두 줄 | `<게임>/project.godot` | 앱 | Godot | `[autoload] Gym="*res://addons/gym/gym.gd"`, `[editor_plugins] enabled=PackedStringArray(…, "res://addons/gym/plugin.cfg")` | 19-2a |
| `project.godot` 사본 | `<게임>/.workbench/project-godot-backups/<ISO 시각>.godot` | 앱 | 사람 | 쓰기 전 원본 그대로 | 19-2a |
| 애드온 바꾸기 저널 | `<게임>/.workbench/addon-update.json` | 앱 | 앱 | 지금 필드에 `"addon": "gym" \| "workbench_play"` 추가. 없으면 `workbench_play` | 19-2a |
| 검사 애드온 판 목록 | `app/src/main/gym/gymAddonVersions.json` | `scripts/addon-versions.mjs` | 앱 | `playAddonVersions.json`과 같음(파일 → sha256 목록) | 19-2a |
| 실험 종류 | `shared/experiments.ts` `ExperimentKind` | — | — | `'staging' \| 'logic' \| 'wiring'` | 19-2a |
| 잇기 시작 | `gym/experiments/<id>/experiment.json`의 `start.wiring`, 시도 `input.json`의 `wiring` | 앱 | 앱, 에이전트 | `start.wiring`: `{ "skill", "scene" }`. 시도 `wiring`: `{ "scene": string \| null, "skill": "skill-1", "names": { …대응표 사본, 19-2a에서는 {} }, "files": [{ "path", "sha256" }] }` | 19-2a |
| 잇기 결과 | 시도 `result.json`의 `scene` | `gym.py result --scene` | 앱 | 게임 기준 `.tscn` 경로 | 19-2a |
| 잇기 자동 검사 | 시도 폴더 `wiring-check.json` | 앱 | 앱 | `{ "version": 1, "at", "scene", "sceneProblem": string \| null, "runId": string \| null, "passed": bool, "detail": string }` | 19-2a |
| 대응표 | `<게임>/workbench-skills.json` | 앱 | 애드온, 게임, 잇기 에이전트, 19-3 | 2-1 | 19-2b |
| `SkillEntry.gameNames` | `shared/contracts/assets.ts` | main | 화면 | `string[]` | 19-2-0 |
| 자유 실험 저장 | `<게임>/gym/lab/<id>.json`(+ `gym/lab/.gdignore`) | 앱 | 앱, 에이전트 | `{ "version": 1, "id": "lab-…", "name", "memo", "pick", "A", "B", "scene", "attacker", "target", "hitFrame", "seed", "savedAt", "effects"?: SkillEffect[], "equip"?: { "attacker"?: string } }`. `A`, `B`는 지금의 `EffectProfile` | 19-2c |
| 피격·쓰러짐 동작 | 캐릭터 `asset.json`의 `reactions` | 앱(`saveReactions`) | 앱, 애드온 | `{ "light"?, "heavy"?, "down"?, "death"?: string \| null }` | 19-2c(앱), 19-2b(애드온) |
| 사람이 볼 것 | `D/<단계>/human-check.json`, `<애니메이션 요청 폴더>/human-check.json` | 에이전트 | 앱, `status.py`, `clip.py` | 4-1 | 19-2d |
| `MakerView.humanCheck`, 애니메이션 결과의 `humanCheck` | `shared/contracts/maker.ts`, `shared/animation.ts` | main | 화면 | `{ items, stale: boolean, problem?: string }` | 19-2d |
| 그림 도구 설정 | 앱 설정 `agents.terrainImageTool` | 설정 화면 | 앱 | `'codex' \| 'agy'`, 기본 `'codex'` | 19-2g |
| 그림 도구(에셋별) | `D/spec.json`의 `imageTool` | 앱(요청 저장, 네 종류만) | `gen.sh` | `'codex' \| 'agy'`. 없으면 `codex` | 19-2g |
| 생성 기록 | `D/01-design/<이름>.json` 등 | `gen.sh` | 사람 | `tool: "agy image-generator"`, `agySource`, `codexSource: null` | 19-2g |
| agy 에이전트 설정 | 앱 설정 `agents.agyPath`, `agyAccount`, `agyModel`, `agyEffort`. `defaultAgent`에 `'agy'` | 설정 화면 | 앱 | 지금 Claude, Codex 필드와 같은 꼴 | 19-2f |

**새 IPC (19-2-0에서 이름과 타입만):**
- 19-2a
  - `gymAddon(gameId)` → `PlayAddonState`: 검사 애드온의 판 상태. 로직 검사 목록의 "옛 판" 줄과 게임 설정의 「게임 연결」이 읽습니다. 지금 `playAddon`이 실행 애드온에 돌려주는 것과 같은 모양입니다.
  - `gymEnable(gameId)` → `GymEnableResult`: 1-2의 순서 전체. 넣기, 다시 켜기, 검사 애드온의 앱 것으로 바꾸기가 모두 이것을 부릅니다. 결과는 `{ ok: true, connection: GymPlayConnection, warning?: string } | { ok: false, stage: 'check' | 'files' | 'enable' | 'import', problem: string, log?: string }`입니다. `stage`는 1-2 표의 어느 순서에서 멈췄는지입니다.
  - 멈춘 검사 애드온 바꾸기의 되돌리기는 기존 `playAddonRestore`에 `addon` 인자(기본 `'workbench_play'`)를 더해 씁니다.
  - `gymWiringRequest(gameId, { skill, scene, want })`: `want`는 사용자가 준비 칸에 적는 한 줄 요청(빈 글자 허용)이고 `request.md`에 그대로 들어갑니다.
  - `gymWiringCheck(gameId, experiment, attempt)`: 실험 화면의 [다시 검사].
  - `gymPlayConnect`의 행동은 `'pick-scene' | 'open-guide'`로 줄입니다.
- 19-2b: `skillNames(gameId)` → `{ table, sha256, problems }`, `setSkillNames(gameId, skillId, names, sha256)`, `skillNamesImportPreview(gameId, source)`, `importSkillNames(gameId, source, sha256)`. `sha256`은 `skillNames`가 돌려준 대응표 해시(파일이 없으면 `null`)로, 2-1의 쓰기 직전 대조에 씁니다. `source`는 게임 폴더 기준 JSON 경로입니다.
- 19-2c: `labList(gameId)`, `labSave(gameId, entry)`, `labDelete(gameId, id)`, `saveReactions(gameId, character, reactions)`

---

## 8. 리드가 정할 것

결정 기록에 없고, 이 노트가 혼자 고를 수 없는 것만 적었습니다.

1. **대응표에 소리 이름도 넣을지.** 결정 11은 스킬만 말합니다. 불씨 광부의 `data/assets.json`에는 소리 이름 4개(`sounds`)도 있고 `scripts/mine_hud.gd:15`가 읽습니다. 이 노트는 스킬만 넣고 소리는 게임 파일에 남겼습니다(2-4). 넣으려면 `workbench-skills.json`에 `sounds`를 더하고 애드온에 `Assets.sound_path(이름)`을 둡니다.
2. **agy 확인 단계의 사용량 승인과 실행자.** A는 짧은 실행 약 20번, B는 그림 2–3장입니다. Codex 셸은 네트워크가 막혀 있어 codex-b가 agy를 부르지 못할 수 있습니다(추정). 그러면 리드나 사용자 쪽에서 돌려야 합니다.
3. **확인 단계 0(Godot 편집기가 덮는지)의 실행자.** Godot 창을 조작해야 하므로 사람이나 cua-driver가 합니다. 결과가 나오기 전에는 19-2a의 `project.godot` 쓰기를 합치지 않습니다.
4. **불씨 광부 원본을 새 대응표로 옮길지, 언제 할지.** 앱은 원본 파일도 게임 코드도 고치지 않습니다. 실제로 옮기려면 사용자가 앱에서 [대응표로 가져오기]와 [에이전트에게 잇기 맡기기]를 눌러야 합니다. 이때 에이전트가 `scripts/attacks.gd`와 `scripts/enemy.gd`를 고칩니다. 사용자에게 물을지 정해 주세요.
5. **Codex로 실행하는 에셋에서 agy 그림.** Codex 실행에서는 agy를 부를 수 없다고 보고(추정), 이 노트는 agy 그림을 Claude Code 실행에만 적용했습니다. 사용자의 기본 실행 에이전트가 Codex면 이 설정은 아무 일도 하지 않습니다. 대안은 앱이 에이전트 밖에서 그림 단계만 agy로 돌리는 것인데, 제작 단계 구조를 바꿔야 해 범위가 큽니다. 이 제약을 받아들일지 정해 주세요.

### 리드 결정 (2026-12-03, claude-b)

1. **소리 이름은 넣지 않습니다.** 결정 11은 스킬만 말합니다. 대응표는 스킬만 두고, 불씨 광부의 `sounds`는 게임 파일에 남깁니다(2-4 그대로).
2. **agy 확인 A와 B는 리드가 돌립니다.** 사용자는 결정 9에서 "권한을 좁힐 수 있는지 먼저 확인하고, 되면 넣는다"를 골랐으므로 확인 실행은 그 결정 안에 있습니다. Codex 셸은 네트워크가 막혀 있어 리드 셸에서 돌립니다. A는 가장 싼 모델로 5-2의 표만큼(약 20번), B는 A를 통과한 뒤 그림 2–3장입니다. 그래서 19-2e는 리드 몫이고, codex-b는 19-2c → 19-2d를 먼저 합니다.
3. **확인 단계 0도 리드가 돌립니다.** Godot 창은 cua-driver로 조작하고, 불씨 광부는 `~/agent-lab/games/.wb-overnight/` 아래 사본으로 합니다. 결과는 이 노트 1-4절 아래에 적고, 결과가 나오기 전에는 19-2a의 `project.godot` 쓰기를 main에 합치지 않습니다.
4. **불씨 광부 원본은 이번 웨이브에서 옮기지 않습니다.** 시험은 사본으로만 합니다. 원본을 옮길지는 웨이브가 끝난 뒤 사용자가 앱에서 [대응표로 가져오기]와 [에이전트에게 잇기 맡기기]로 직접 정합니다. 끝 보고에서 이 두 단추가 있다고 알립니다.
5. **agy 그림은 Claude Code 실행에서만 쓰는 제약을 받아들입니다.** 설정 칸 이름 아래에 "Claude Code로 실행할 때만 씁니다. Codex는 자기 그림 도구를 씁니다."를 적습니다. 에이전트 밖에서 그림 단계만 agy로 돌리는 방법은 `followups.md`에 남깁니다.

### 리드가 더한 순서 (2026-12-03)

- **19-2는 19-1a와 19-1b가 main에 합쳐진 뒤 main에서 시작합니다.** 이 노트의 기준은 `bad646b4`이고, 19-1이 같은 파일을 고칩니다: `main/gym/experiments.ts`, `experimentTarget.ts`, `main/gym/ipc.ts`, `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts`(19-1a의 실험 시도 삭제), `shared/contracts/maker.ts`, `Progress.tsx`, `StageNotes.tsx`, `PixelComparison.tsx`, `maker.css`(19-1a의 손질 그림), `AnimationPanel.tsx`, `CombatLab.tsx`, `SkillFields.tsx`, `EffectsLab.tsx`, `shared/contracts/assets.ts`(19-1b의 동작 바로가기와 `weaponPart`). 구현자는 시작할 때 이 노트의 줄 번호를 그 main에서 다시 찾습니다.
- **19-2c의 피격·쓰러짐 고르기**에서 캐릭터에 그 동작이 없으면 19-1b E11의 「이 캐릭터에 ○○ 동작 요청」(`onRequestMotion`)을 그대로 씁니다. 새 길을 만들지 않습니다.
- **19-3은 19-2c가 main에 들어간 뒤 `EffectsLab.tsx`와 `StageView.tsx`를 고칩니다**(3-5절).

## agy 검증 반영 (2026-12-03, 리드)

agy 검토(`reviews/W19-2-agy.md`: 틀린 곳 8, 빠진 것 12, 겹침 7, 제안 6)를 받아 리드가 정했습니다. **이 절이 앞 절과 다르면 이 절을 따릅니다.** 리드가 코드에서 다시 확인한 것: `saveRequest`는 `want`와 `problem`이 둘 다 비면 거절합니다(`main/gym/experiments.ts:338`). `runEnded`는 동기 함수이고 끝에서 `notifyDecision`을 부릅니다(`main/agents/orchestrator.ts:263-273`). `checkResult`는 정해진 필드만 옮깁니다(`shared/experiments.ts:144-161`). 19-1b는 이미 `GymTab.tsx`에서 `EffectsLab`에 `onRequestMotion`을 넘깁니다(app/w19-1b의 `GymTab.tsx:78`).

### 1. 게임 연결과 잇기 (19-2a)

- **잇기 요청의 빈 `want`:** `wiring` 실험에서만 `want`와 `problem`이 둘 다 비어도 저장합니다. 이때 `request.md`의 목표 줄은 1-6의 기본 목표만 씁니다. `createExperiment`, `saveRequest`, `listExperiments`가 `wiring`을 `staging`으로 떨어뜨리지 않게 고치고, `start.wiring`과 `input.wiring`을 읽고 씁니다.
- **피격자 고정:** `requestWiring`이 피격자 캐릭터를 정해 `input.json`의 `wiring.target`에 적습니다. 준비 칸에서 고르고, 기본값은 공격자가 아닌 첫 등록 캐릭터, 캐릭터가 하나뿐이면 그 캐릭터입니다. `request.md`의 피격자와 `checkWiring`이 쓰는 피격자는 이 값 하나입니다.
- **`result.json`의 `scene`:** `AttemptResult`에 `scene?: string`을 더하고 `checkResult`가 검사해 남깁니다.
- **실험 화면:** `ExperimentSheet.tsx`는 `staging`, `logic`, `wiring` 세 갈래로 나눕니다. `wiring`에는 「새 스킬로 저장」도 「로직 검사에서 열기」도 없고, 1-6의 바뀐 파일 목록, 에이전트 요약, 검사 결과 한 줄, [다시 검사], [Finder에서 보기]가 있습니다. `readAttempt`가 `wiring-check.json`을 읽고 `input.wiring.files`와 비교해 바뀐 파일, 새 파일, 지운 파일을 셉니다. `adoptBlock`은 잇기 검사 결과를 인자로 받습니다.
- **실행 뒤 검사(`afterRun`):** `runEnded`는 그대로 동기로 두고, 실험 어댑터의 `afterRun`이 있으면 `run.state`가 정상 종료(멈추기나 실패가 아님)이고 결과가 저장된 때만 비동기로 예약합니다. 검사가 끝나면 `changed`(scope `gym`)를 보내고 그 뒤에 `notifyDecision`을 부릅니다. 잇기 시도는 검사가 끝나기 전에 "내 차례" 알림을 보내지 않습니다.
- **`checkWiring`의 전투 검사:** 기존 `runCombat` 시그니처(`combat.ts:116`)만 씁니다. `selection.defaultOnly: true`로 기본 검사 상황만 돌리고, 피격자는 `wiring.target`, 스킬 묶음(`bundle`)은 스킬 화면이 `gymCombatRun`에 넘기는 것과 같은 함수로 main에서 만듭니다. 그 함수가 renderer에만 있으면 shared로 옮깁니다. 같은 게임에서 다른 전투 검사가 돌고 있으면(`combat.ts:119`) 기다리지 않고 `wiring-check.json`에 `passed: false`, "다른 전투 검사가 돌고 있어 검사하지 못했습니다"를 남깁니다. 스킬이 가리키는 이펙트가 없을 때도 같은 파일에 이유를 남깁니다. `main/gym/combat.ts`는 19-2c(codex-b)가 고치므로 19-2a는 이 파일을 고치지 않습니다. 고쳐야 하면 리드에게 알립니다.
- **[실험 열기]:** `GymTab.tsx` → `PlayLibrary.tsx` → `SkillSheet.tsx` → `SkillViews.tsx`로 `onOpenExperiment`를 내립니다. 19-2a 파일 목록에 `PlayLibrary.tsx`와 `SkillSheet.tsx`를 더합니다(둘 다 codex-a, 19-2b보다 먼저).
- **애드온 바꾸기 저널:** 애드온마다 파일을 나눕니다. 실행 애드온은 지금의 `.workbench/addon-update.json`을 그대로 쓰고, 검사 애드온은 `.workbench/addon-update-gym.json`을 씁니다. 잠금 파일은 하나를 같이 씁니다. 앞 절의 `addon` 필드는 두지 않습니다.
- **손수정한 검사 애드온:** `gymEnable(gameId, token?)`으로 바꿉니다. 게임의 `addons/gym`에 앱 것과 다른 파일이 있으면 첫 호출은 `{ ok: false, stage: 'files', edited: [...], token }`을 돌려주고, 화면이 지금의 실행 애드온 바꾸기처럼 확인을 받은 뒤 `token`과 함께 다시 부릅니다(`playAddon.ts:228-235`와 같은 흐름).
- **`project.godot` 경계:** `enableGymInProject`의 단위 시험에 다음을 넣습니다: 빈 `PackedStringArray()`에 넣을 때 앞 쉼표 없음, 이미 있는 `plugin.cfg`를 두 번 넣지 않음, 줄 끝 `;` 주석, 여러 줄 `PackedStringArray(...)`, CRLF. 켜짐 판정은 `Gym=` 줄의 값이 `*res://addons/gym/gym.gd`이고 플러그인이 켜져 있을 때만 참입니다. 값이 다르면 「다른 파일을 가리킴」 문제로 보입니다(`hasGymAutoload`가 값을 보지 않는 것을 고침).
- **옛 기록 안내:** v1에서 「이었음」을 눌렀지만 통과 기록이 없는 게임은 게임 설정의 「내 게임 전투 장면」 줄에 "예전에 「이었음」으로 표시한 장면입니다. 이제는 내 게임에서 검사 1건이 통과해야 연결됨으로 봅니다." 한 줄을 둡니다.

### 2. 묶음 19-2-0

- `shared/gymPlayConnection.ts`는 19-2-0에서 빼고 19-2a가 구현과 함께 바꿉니다. 19-2-0만으로 타입 검사가 통과해야 하기 때문입니다.
- 19-2-0에 `CharacterView.reactions`(`shared/contracts/assets.ts`)를 더합니다. 자유 실험과 스킬·피격 실험은 `AssetManifest`가 아니라 `getCharacter`의 `CharacterView`를 읽습니다(`EffectsLab.tsx:61, 115`, `CombatLab.tsx:82`).

### 3. 자유 실험과 피격 동작 (19-2c)

- **읽기:** `asset.json`을 읽는 곳은 `readAssetLayout`(`main/assets/layout.ts:98-110`)입니다. `reactions`가 깨졌거나 없는 동작을 가리켜도 예외를 던지지 않고 경고로 따로 모읍니다. 지금은 예외가 나면 캐릭터 동작 전체가 1프레임으로 떨어지기 때문입니다(`:108`). `getCharacter`(`main/assets/scan.ts`)가 `reactions`를 `CharacterView`에 싣습니다.
- **피격·쓰러짐 재생:** 19-2c 파일 목록에 `renderer/gym/stagePaint.ts`를 더합니다. 피격 동작과 쓰러짐 동작의 그림과 시간을 `StageView`가 읽어 `stagePaint`에 넘깁니다. 「쓰러짐 보기」는 장면 값(`Scene = 'hit' | 'miss'`)을 늘리지 않고, 「맞음」에서만 켤 수 있는 따로 된 체크입니다.
- **이펙트 목록:** `SkillEffectFields`는 `SkillFile`에 묶여 있어 그대로 쓰지 않습니다. `SkillFields.tsx`에서 `SkillEffect[]`와 `onChange`, `hitFrame`, `plays`, `effects`, `aMotion`, `frameCount`, `onOpenEffect`만 받는 목록 컴포넌트를 뽑아 스킬 화면과 자유 실험이 같이 씁니다. 이펙트 목록은 A와 B가 같이 씁니다(A/B는 이펙트 값 비교). `onOpenEffect`는 지금처럼 `onPlayAsset`으로 그 이펙트를 엽니다.
- **없는 피격 동작:** 19-1b가 이미 `EffectsLab`에 `onRequestMotion`을 넘기므로 19-2c는 `GymTab.tsx`를 고치지 않습니다.
- **19-3 자리:** `labSave`와 `labList`가 모르는 필드와 `equip`을 그대로 다시 쓰는지 단위 시험으로 확인합니다.

### 4. 사람이 볼 것 (19-2d)

- **화면 자료:** `MakerView.humanCheck`는 단계별 맵 `Partial<Record<StepId, HumanCheckView>>`입니다(`diagnoses`와 같은 꼴). 이미 확정한 단계 탭을 볼 때도 그 단계 목록이 맞게 나옵니다.
- **04 위치 보기:** 그림에 상자를 그리는 곳은 `PixelComparison`의 `selection`과 `.mk-split-marks`입니다(`PixelWarnings` 목록이 아님). [위치 보기]를 누르면 「고친 칸 보기」(19-1a E5)를 끄고 `selection`을 세웁니다.
- **애니메이션 프레임:** `PickedFrame` 컨텍스트가 번호와 `pick(frame)`을 같이 내리게 넓혀, 프레임 번호를 누르면 재생 칸이 그 프레임에 멈춥니다. 「이상함」 상태는 `AnimationJobView`로 끌어올려 다시 요청 이유(`AnimationPanel.tsx:402` 근처)에 붙입니다.
- **`status.py finish`:** `human-check.json` 검사는 `needs_review`로 끝낼 때만 합니다. `failed`와 `done`(후보 1장)은 검사하지 않습니다.
- **`clip_pkg`:** `review.py`가 이미 `tools/make` 모듈을 불러오므로(`clip_pkg/review.py:13-14`) `human_check.py`를 복제하지 않고 그대로 불러옵니다.
- **01 후보 여러 장:** `subject`에 남은 후보를 모두 넣습니다. `where.image`는 `subject`에 있는 경로여야 하고, `box`는 그 그림 크기 안이어야 합니다. `human_check.py`가 둘 다 검사합니다.

### 5. agy (19-2e는 리드, 19-2f는 codex-b)

- **확인 A에 더할 것:** `--settings`로 이 실행에만 `partrig` MCP를 붙일 수 있는지, `-i`(대화형 시작)와 `--disable-slash-commands`, `--json-schema`. MCP를 붙일 수 없으면 agy는 애니메이션 7단계 손질을 맡지 않고 `runProblem`으로 이유를 보입니다.
- **검토자와 작성자 분리:** `reviewBridge.ts:20`은 `isAgentId`가 아니라 `by === 'claude' || by === 'codex'`로 검사합니다. `skillLook.ts`는 작성자 스키마(agy 포함)와 검토자 스키마·목록(`['claude', 'codex']`)을 나눕니다. `AgentProvider`의 검토 항목 넷(`reviewModel`, `prepareReview`, `buildReviewArgs`, `readReviewOutput`)은 선택 항목으로 바꾸고, agy는 채우지 않습니다. `split.py:3`은 코드가 아니라 머리 주석이니 고칠 대상이 아닙니다.
- **19-2f 설정 화면:** `AgentSettingsFields.tsx`에서 끝냅니다. `SettingsDialog.tsx`를 고쳐야 하면 리드에게 알립니다.

### 확인 단계 0 결과 (2026-12-03, 리드)

결과 전문은 `notes/W19-2-godot-check.md`(Godot 4.7 mono, 불씨 광부 사본)입니다. **편집기가 덮습니다.** 열린 편집기는 바깥에서 적은 줄을 다시 읽지 않고, 프로젝트 설정 값을 바꾸면 약 3초 뒤 자기 기억으로 `project.godot`를 다시 써서 `[autoload]`의 Gym 줄과 `[editor_plugins]` 구역이 사라졌습니다. 기다리기, 장면 저장, 편집기 닫기에서는 그대로였습니다. 편집기는 열릴 때도 약 3초 뒤 파일을 한 번 다시 씁니다.

그래서 1-4 표의 "한 경우라도 덮음" 설계로 갑니다. 이 게임을 연 편집기가 있으면 `project.godot`를 쓰지 않고 "Godot 편집기를 닫은 뒤 다시 누르세요"를 보입니다. 판별은 두 여는 방법 모두 가능합니다. 앱의 [Godot에서 열기]는 `--path <게임> -e`, 프로젝트 관리자에서 연 편집기는 `--path <게임> --editor`로 명령 줄에 나옵니다. 그러므로 `ps` 명령 줄에 게임 폴더의 실제 경로와 `-e`나 `--editor`가 함께 있으면 열린 것으로 봅니다. 판별할 수 없는 경우를 위한 경고 문구는 두지 않습니다.

### 19-2e agy 확인 결과 (2026-12-03, 리드)

결과 전문은 `notes/W19-2-agy-check.md`입니다.

- **확인 A 통과 → 19-2f(agy provider)를 만듭니다.** 실행마다 앱이 만든 설정 파일을 `--settings`로 주면 사용자 전역 규칙이 빠지고, 쓰기는 대상 폴더만, 명령은 `tools/agent/run …`만, MCP는 허용한 도구만 됩니다(46번 실행, 샌드박스 켬과 끔 같음). 19-2f는 19-2a가 main에 들어간 뒤 codex-b가 시작하고, 확인 노트의 "19-2f(provider)에 넣을 것" 6항목을 따릅니다. 특히 거절돼도 종료 코드가 0이므로 결과 줄의 `denied_actions`로 실패를 판단하고, partrig MCP는 `--settings`가 아니라 실행 폴더의 `.agents/mcp_config.json`을 `--add-dir`로 붙입니다. 그래서 위 5절의 "MCP를 붙일 수 없으면 7단계 손질을 맡지 않음" 갈래는 필요 없습니다.
- **확인 B 실패 → 19-2g(agy 그림)는 만들지 않습니다.** agy 그림은 언제나 JPEG(투명 없음)이고, 재질과 벽 세트 모두 01 미리보기에서 떨어졌습니다. 5-4절의 설정 칸, `spec.json`의 `imageTool`, `gen.sh` 갈래, 쿼터뷰 단색 바깥 요청은 모두 넣지 않습니다. 리드 결정 5(agy 그림은 Claude Code 실행에서만)도 따라서 쓸 일이 없습니다.
