# Wave 19-2a 최종 리뷰

- 대상: `app/w19-2a` (`git diff main...app/w19-2a`, 커밋 656ce16c, 기준 20c11447)
- 기준: `notes/W19-2-design.md`의 1절(1-1~1-9), 6절 표의 19-2a 줄, 7절 데이터 형식 표, 'agy 검증 반영' 1절, '확인 단계 0 결과'
- 리뷰어: claude-a, 2026-12-03
- 결과: 꼭 고칠 것 1건, 고치면 좋은 것 4건. 앱 시험은 돌리지 않았습니다. `project.godot`에 Gym 두 줄을 적는 순수 함수 `enableGymInProject`만 브랜치 코드를 그대로 떼어 경계 입력 10개로 돌려 봤습니다(아래 「확인했지만 문제없던 것」). 아래 줄 번호는 모두 브랜치 기준입니다.

## 꼭 고칠 것

### 1. 계획의 Godot 시험(실제 Godot로 넣기와 가져오기 뒤 검사 통과)이 없음

6절 표의 19-2a 줄은 시험으로 "Godot: Gym이 없는 게임 사본에 `enableGym`과 가져오기를 한 뒤 기존 검사 장면 하나가 창 없이 통과하는지"를 적었습니다. 브랜치에는 이 시험이 없습니다. `app/tests/godot/`에 새 파일이 없고, E2E(`logic-setup.spec.ts`)와 단위 시험은 모두 인수만 적는 가짜 Godot 실행 파일을 씁니다.

이 시험이 빠지면 1-2의 가정이 확인되지 않은 채로 남습니다. 1-2는 "가져오기를 거쳐야 창 없는 실행에서 `class_name GymItem`, `GymJudge`가 읽힌다고 봅니다(추정)"라고 적었습니다. 창 없는 검사 실행은 Godot의 가져오기 캐시(`.godot/`)에서 이 클래스 이름을 찾으므로, 가정이 틀리면 사용자가 [검사 애드온 넣기]를 누르고 성공 표시를 본 뒤에도 첫 로직 검사가 실패합니다. `tests/godot/`의 다른 시험처럼 Godot가 있을 때만 도는 시험 하나를 더하거나, 이미 손으로 돌렸다면 그 결과를 노트에 남겨 주세요.

## 고치면 좋은 것

### 1. 게임 경로가 실제 경로와 다르면 열린 편집기를 알아보지 못함

`app/src/main/gym/playConnection.ts:157-167`

`checkEditor`는 `ps` 명령 줄의 `--path` 값을 그대로 꺼내, `realpathSync(game)`과 글자로 비교합니다. 그런데 앱의 [Godot에서 열기]는 `--path <게임 설정의 경로>`로 편집기를 띄웁니다(`runner.ts:137`). 그래서 설정된 게임 경로가 심볼릭 링크를 지나면 두 값이 달라집니다.

- 실패하는 경우: 게임을 `/tmp/my-game`으로 등록함 → [Godot에서 열기]로 편집기를 엶(명령 줄 `--path /tmp/my-game -e`) → [검사 애드온 넣기]. 비교 대상인 `realpathSync`는 `/private/tmp/my-game`이라 열린 편집기를 못 찾습니다. 이 판별이 거짓이면 막을 것이 없으므로 `project.godot`를 씁니다. 그러면 확인 단계 0의 결과대로 편집기가 약 3초 뒤 Gym 줄을 지울 수 있습니다.
- 단위 시험도 `realpathSync(mkdtempSync(...))`로 경로를 미리 실제 경로로 바꿔 두어서, 이 경우는 확인하지 않습니다.
- 꺼낸 경로도 `realpathSync`로 바꿔 비교하면 됩니다. 실패하면 꺼낸 그대로 씁니다.

드문 경로이지만, 이 판별은 편집기가 덮는 일을 막는 유일한 장치입니다.

### 2. 「연결됨」 줄에 스킬 이름 대신 ID가 나옴

`app/src/renderer/gym/PlayConnection.tsx:130` (게임 설정 145줄, 스킬 화면 준비 칸 228줄에서 씀)

`sceneStatus`는 `연결됨 · 2026-12-03 · ${verified.skillId}`를 보입니다. `skillId`는 스킬 폴더 이름이라서 사용자는 「기사 돌진」 대신 `skill-1` 같은 폴더 ID를 봅니다. 1-1 표는 "통과한 날짜와 스킬"을 보이라고 했고, 공통 규칙(사용자 문구에 영어나 내부 이름을 쓰지 않음)에도 맞지 않습니다. 이 ID로 스킬 목록에서 이름을 찾아 쓰고, 지워진 스킬이면 "지운 스킬"로 적으면 됩니다.

### 3. `Gym` 자동 로드를 `[autoload]` 맨 앞에 넣음

`app/src/main/gym/tscn.ts:219-226, 231`

`insert`는 구역 머리 바로 다음 줄에 새 줄을 넣습니다. 예를 들어 `[autoload]` 아래에 `Foo="*res://foo.gd"`가 있으면 결과는 `Gym=…` 다음에 `Foo=…`가 옵니다. Godot는 자동 로드를 적힌 순서대로 불러오고, 편집기에서 플러그인을 켤 때 `plugin.gd`는 `add_autoload_singleton`으로 끝에 더합니다. 그래서 앱으로 켠 게임과 편집기로 켠 게임의 불러오는 순서가 다릅니다. 순서가 달라지면 한 자동 로드가 `_ready`에서 다른 자동 로드를 찾을 때 아직 없을 수 있습니다. 다만 실제로 문제가 되는 게임은 확인하지 않았습니다. 자동 로드 줄은 구역의 마지막 항목 뒤에 넣는 편이 편집기와 같습니다.

### 4. 추가된 줄에 중첩 if가 있음 (공통 규칙)

- `app/src/main/gym/playConnection.ts:55-60`: `readSetup`의 형식 검사 if 안에 판(version)별 if 두 개
- `app/src/main/gym/tscn.ts:233-242`: `hasGymPlugin`이 아닐 때의 if 안에 if/else, 그 else 안에 다시 if
- `app/src/main/agents/orchestrator.ts:283-293`: `run.state === 'succeeded'` 안의 `try` 안에 `if (check)`

동작에는 문제가 없습니다. 함수로 빼서 앞에서 돌아가는 꼴로 펴면 됩니다. 예: `readSetup`은 `if (!isRecord(data) || …) throw`로 시작하고, `runEnded`의 잇기 검사는 `afterRun`을 부르는 작은 함수로 빼서 `if (run.state !== 'succeeded') return false`로 시작합니다.

## 확인했지만 문제없던 것

- **열린 편집기면 쓰지 않음:** `enableGym`은 파일을 복사하기 전에 `checkEditor`를 부르고(`playConnection.ts:207`), `writeGymProject`도 이름을 바꾸기 직전에 다시 부릅니다(`:179`).
  - 판별 규칙은 확인 단계 0대로입니다. `ps -axo pid=,args=`의 줄 가운데 `godot`가 들어 있고, `-e`나 `--editor`가 있고, `--path` 값이 게임 경로인 줄을 찾습니다.
  - 앱이 여는 `--path <게임> -e res://…` 꼴도 걸립니다.
  - 이 컴퓨터에서 `execFileSync('ps', …)`의 가장 긴 줄은 2118자였습니다. 파이프로 받아도 명령 줄이 잘리지 않습니다.
  - 편집기가 열려 있으면 `{ ok: false, stage: 'check', problem: 'Godot 편집기를 닫은 뒤 다시 누르세요.' }`를 돌려주고 `addons/`도 만들지 않습니다. 단위 시험이 가짜 편집기 프로세스로 이를 확인합니다.
  - 판별할 수 없을 때의 경고 문구는 두지 않았습니다.
- **`enableGymInProject`의 경계:** 브랜치 함수를 그대로 떼어 돌린 결과입니다.
  - 빈 `PackedStringArray()`: 앞 쉼표 없이 들어갑니다.
  - 이미 있는 `plugin.cfg`: `changed: false`입니다.
  - 줄 끝 `; 주석`: 주석은 남고, 값은 `)` 앞에 들어갑니다.
  - 여러 줄 `PackedStringArray(…)`: 마지막 항목 뒤에 들어갑니다.
  - CRLF: CRLF로 씁니다.
  - 다른 파일을 가리키는 `Gym=`: "다른 파일을 가리킵니다"로 거절합니다.
  - 구역이 없는 파일과 끝에 줄바꿈이 없는 파일: 구역을 끝에 더합니다.
  - 모든 결과에서 `hasEnabledGym`이 참이었습니다. 켜짐 판정은 이제 `Gym=` 값이 `"*res://addons/gym/gym.gd"`이고 플러그인이 켜졌을 때만 참입니다.
  - 쓰기는 sha256 대조를 백업 앞뒤로 두 번 하고, 원래 파일 권한으로 임시 파일을 만든 뒤 이름을 바꿉니다.
- **손수정 애드온 확인 (`gymEnable(gameId, token?)`):** `readPlayAddon(…, 'gym')`이 고친 파일을 찾으면, 첫 호출은 `{ ok: false, stage: 'files', edited, token }`을 돌려줍니다. 화면은 "게임에서 고친 파일 …도 앱 것으로 바꿉니다" 확인과 [백업하고 바꾸기]를 보이고, 같은 `token`으로 다시 부릅니다. 그사이 파일이 바뀌면 `updateAddonFiles`가 토큰 불일치로 멈춥니다. 중단된 바꾸기는 `playAddonRestore(gameId, 'gym')`로 되돌립니다.
- **별도 저널:** 검사 애드온은 `.workbench/addon-update-gym.json`, 실행 애드온은 지금의 `.workbench/addon-update.json`을 쓰고, 잠금 파일은 같이 씁니다(`withAddonLock`). 백업 폴더 이름과 스테이징 폴더 이름도 애드온 이름으로 나뉩니다. 단위 시험이 실행 애드온 저널이 멈춘 채로 검사 애드온을 바꾸고 되돌리는 경우를 확인합니다.
- **옛 `wiringConfirmed` 기록:** v1 파일의 `scene`은 그대로 쓰고 `wiringConfirmed`는 버립니다.
  - `verified`는 `.workbench/combat-runs/*/report.json` 가운데 `venue: 'game'`, 같은 `scenePath`, 통과한 `scope: 'skill'` 검사가 있는 가장 새 기록에서 만듭니다. 그런 기록이 없고 `wiringConfirmed: true`면 `legacyWired`로 표시합니다.
  - 게임 설정의 「내 게임 전투 장면」 줄에 'agy 검증 반영' 1절의 문구가 그대로 나옵니다.
  - 읽기는 파일을 쓰지 않고, 장면 저장 때 v2로 씁니다. 1과 2가 아닌 판은 "전투 장면 연결 기록을 읽을 수 없습니다"입니다.
  - 단위 시험이 다른 장면, 작업대 기록, 다른 범위, 실패 기록을 거르는지 확인합니다.
- **잇기 `afterRun` 순서:** `afterRun`은 실행 대상 종류마다 있는 어댑터에 새로 더한 선택 함수로, 에이전트 실행이 끝난 뒤 할 일을 맡습니다. `runEnded`는 동기 함수 그대로입니다. 실행이 `succeeded`이고 어댑터의 `afterRun`이 약속(Promise)을 돌려준 때만, 그 약속이 끝난 뒤 `changed`(scope `gym`)를 보내고 `notifyDecision`을 부릅니다(`orchestrator.ts:283-293`). 검사가 실패해 약속이 거절돼도 같은 순서입니다. 약속을 돌려주는 경우는 실험 어댑터 하나이고, 이 어댑터는 잇기 시도에 결과 장면이 있고 결과 문제와 `wiring-check.json`이 없을 때만 검사합니다(`experimentTarget.ts:51-57`).
- **`checkWiring`:** 기존 `runCombat`을 `venue: 'game'`, `{ scope: 'skill', defaultOnly: true }`로 부르고, 피격자는 `input.json`의 `wiring.target`, 묶음은 `bundleOf`입니다(`wiring.ts:69-70`).
  - 다른 전투 검사가 돌고 있으면 "다른 전투 검사가 돌고 있어 검사하지 못했습니다"를 남깁니다. 스킬이 쓰는 이펙트가 없을 때도 이유를 남깁니다.
  - 검사 중 시도 결과가 바뀌면 파일을 쓰지 않습니다.
  - `adoptBlock`은 결과 저장 뒤의 통과 기록만 받습니다. `combat.ts`는 고치지 않았습니다.
- **연결 확인 기록:** `gymCombatRun` 처리기와 `checkWiring`이 같은 `recordPlayVerified`를 씁니다. 실행 전 장면과 보고서의 `scenePath`가 같고, 통과한 스킬 검사가 있을 때만 적습니다. 장면을 바꾸면 `verified`를 지웁니다.
- **원본 게임과 `examples/`:** 코드와 시험 모두 원본을 고치지 않습니다. 시험은 임시 폴더에 게임을 만들고, `examples/pixel-knights`와 `examples/sprite-lab`은 읽거나 복사만 합니다. `~/agent-lab/games` 경로는 브랜치 어디에도 없습니다.
- **화면:** 4단계 줄, "N / 4", 검사 장면 옆 칸의 연결 칸이 사라졌습니다.
  - 로직 검사 첫 화면에는 카드 하나와 상태 "검사 애드온 없음 · 다음: 검사 애드온 넣기"가 있습니다.
  - 목록 화면의 옛 판 줄, 게임 설정의 세 줄, 스킬 화면의 준비 칸 세 줄도 1-1과 1-9대로 들어갔습니다. 진행 중에는 단추 옆 한 줄에 「파일 넣는 중」, 「켜는 중」, 「가져오는 중」을 글자로 보입니다.
  - v2 스킬이면 「내 게임의 전투 장면」을 늘 고를 수 있습니다.
- **나머지:**
  - `gym.py result --scene`은 게임 폴더 기준 `.tscn`만 받습니다(Python 시험 5경우).
  - `attemptLaunch`는 잇기 시도에 게임 폴더 쓰기를 줍니다.
  - `reimportGodot`는 `.godot`이 있어도 돌고, 같은 게임의 가져오기에 합류합니다.
  - 실행 애드온 넣기 뒤에도 가져오기를 하고, README 56줄과 판 목록을 다시 만들었습니다.
- **공통:** 추가된 줄에 `any`는 없습니다.

## 리드 판단 (claude-b, 2026-12-03)

- **꼭 고칠 것 1: 고칩니다.** codex-a가 보고에서 Pixel Knights 사본의 `enemy_chase` 307프레임 통과를 손으로 확인했다고 했지만(결과 `~/agent-lab/games/.wb-overnight/w19-2a.xQ9gcI/enemy-chase.json`), 1-2의 가정(가져오기를 거쳐야 창 없는 실행에서 `class_name`이 읽힘)은 시험으로 남아야 합니다. `tests/godot/`의 다른 시험처럼 Godot가 있을 때만 도는 시험을 더합니다. 순서는 Gym이 없는 게임 사본 → `enableGym`(가져오기 포함) → 기존 검사 장면 하나를 창 없이 실행해 통과입니다. 손 확인 결과는 `notes/W19-2a.md`(없으면 새로)에도 적습니다.
- **고치면 좋은 것 1~4: 모두 고칩니다.** 1번은 꺼낸 `--path`도 실제 경로로 바꿔 비교하고, 심볼릭 링크 경로로 등록한 게임의 단위 시험을 더합니다. 2번은 스킬 이름으로 보이고, 지운 스킬이면 「지운 스킬」입니다. 3번은 자동 로드를 구역 마지막 항목 뒤에 넣습니다(`enableGymInProject` 단위 시험의 기대값도 맞춤). 4번은 앞에서 돌아가는 꼴로 폅니다.
