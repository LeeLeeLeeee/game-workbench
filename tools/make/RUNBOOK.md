# 에셋 제작 실행 지침

> 이 문서는 이전 에셋 제작 기록을 다룰 때 참고합니다. 새 에셋과 동작은 aixel에서 만들고, 방은 [맵 실행 지침](../map/RUNBOOK.md)을 따릅니다.

모든 단계에 공통인 절차입니다. 단계마다 할 일은 `status.py prepare`가 알려 주는 단계 지침 `tools/make/steps/<단계>.md` 한 파일에 있습니다. 한 번 실행할 때 읽을 것은 이 파일과 그 단계 지침입니다. 그림 판단 기준은 `docs/asset-rules.md`, 공통 원칙과 넘기기 전 확인 목록은 `docs/asset-production-guide.md`, 파일 형식은 `docs/character-maker-architecture.md` 4-1·4-2절에 있으며 필요할 때만 찾아봅니다.

명령은 모두 저장소 맨 위에서 돌립니다. 아래 `D`는 에셋 폴더(`<game>/art/make/<이름>`)입니다. `spec.json`의 `kind`가 없으면 캐릭터, `item`이면 아이템, `prop`이면 프롭, `material`이면 재질, `tileset`이면 타일셋, `wall`이면 벽 세트, `map`이면 맵입니다. 아래 `<char>`는 에셋 이름 자리입니다.

**앱이 실행한 경우 (2026-11-14):** 앱의 “실행”은 이 지침과 같은 지시로 Claude Code(`claude -p`, 권한 `dontAsk`)나 Codex(`codex exec --json`)를 비대화형으로 띄웁니다. 대답할 사람이 없으므로 질문 대신 이유를 남기고 멈춥니다. Claude Code는 에셋 폴더 쓰기와, 아래 도구 명령 앞에 `tools/agent/run`을 붙인 실행(예: `tools/agent/run python3 tools/make/status.py prepare "D"`, `tools/agent/run tools/make/gen.sh "D" design-v1`)만 허용됩니다. 이 진입점은 도구와 대상 폴더가 이번 실행의 것인지 확인합니다. 터미널에서 직접 실행할 때는 아래 명령을 그대로 씁니다.

거절됐거나 사용할 수 없는 도구 때문에 작업을 끝내야 하면 실패 사유를 `status.py finish`에 기록합니다. 앱이 실행했고 상태 파일도 쓸 수 없으면 마지막 응답에 `{"outcome":"blocked","reason":"실행하지 못한 도구와 이유"}`만 보냅니다. 앱은 `reason`을 할 일에 표시합니다.

## 1. 에셋 폴더 찾기

앱의 실행 명령에 에셋 폴더의 절대 경로가 있으면 그 경로를 `D`로 씁니다. 게임 폴더가 이 저장소 밖에 있어도 됩니다. Claude Code의 `/make <char>`처럼 이름만 받았을 때는 아래에서 찾습니다.

```sh
find . -path '*/art/make/<char>/requests/manifest.json' -not -path '*/node_modules/*'
```

`D` = 찾은 파일의 두 단계 위 폴더. 없거나 둘 이상이면 사용자에게 게임 폴더를 한 번만 묻습니다.

## 2. 준비 (매번, 단계마다)

```sh
python3 tools/make/status.py prepare D
```

읽는 순서(manifest → spec, 캐릭터만 skeleton → status → decisions), `spec.json` 지문 검사, 종류별 단계 목록 검사, 결정 처리를 이 명령이 합니다. 아이템·프롭·재질·타일셋·벽 세트·맵에는 `skeleton.json`이 필요 없습니다. 아이템은 실행 전 게임 시점이 저장한 요청과 달라지면 요청을 다시 저장해야 합니다. 새 프롭·재질·타일셋·맵은 생성 당시 시점과 한 칸 크기를 spec에 저장하므로 이후 게임 설정과 관계없이 그 값으로 이어갑니다. 옛 매니페스트에 시점이 없으면 옆모습입니다. 결과 JSON:

- `stop`이 있으면 아무것도 하지 않고 그 문장을 사용자에게 그대로 전하고 끝냅니다(지문이 다르면 "앱에서 요청 다시 저장", 확인 대기, 실패, 모두 끝남, 더 이상 지원하지 않는 옛 `05-split` 요청).
- `handled`: 이번에 처리한 결정. `confirm` → 그 단계 `done`. `pick` → 고른 후보가 결과가 되고 `done`. 픽셀 그림(02)이 실패한 뒤의 `pick`은 다른 후보(또는 같은 후보)로 다시 고른 것이며, 02부터 뒤 단계를 `_attempt-<n>/`에 보관하고 대기로 돌립니다. `redo`·`fix` → 그 단계 `pending`, `attempt + 1`, 이전 결과는 `<단계>/_attempt-<n>/`으로 옮김. 01–04의 `redo`는 뒤 단계도 초기화합니다. 05-joints의 `redo`·`fix`도 뒤의 06-parts를 함께 초기화하며, 방향 그림이 있는 캐릭터는 관절이나 부위를 다시 하면 방향 그림도 초기화합니다. 이미 대기 중인 뒤 단계의 시도 번호는 올리지 않습니다. `running`으로 남은 단계는 끊긴 것으로 보고 `pending`으로 되돌림. 단계별로 이어받는 파일은 각 단계 지침에 있습니다.
- `next`: 할 단계. `guide`(오류 출력에도 `지침: …` 한 줄로 나옴)가 그 단계 지침 파일 `tools/make/steps/<단계>.md`입니다. `reasons`: 이 단계에 온 "다시 요청" 이유(이번 시도에 반영합니다). `fixes`는 이번 `prepare` 호출에서 새로 적용한 것 중 다음 단계의 좌표·칸 수정 요청만 담습니다. `prepare`가 이미 이어받은 파일에 적용했으므로 중복 추가하지 않습니다. `markup`은 01에서 표시대로 다시 요청할 때 보낸 판과 영역별 글입니다. [01 지침](steps/01-design.md#표시대로-다시-요청)의 원본·마스크 검사를 따릅니다.
- 입력 확인: `finish`는 그 단계 입력 파일의 sha256을 `inputs`에 적습니다(02: 고른 디자인, 맵 02: 고른 디자인과 지형 분류에 쓴 타일셋 PNG, 03: `02-pixel/pixel.png`, 04: `03-clean/clean.png`, 05-joints: `04-touch/base.png`·`skeleton.json`, 06: 두 파일과 `05-joints/fit.json`, 아이템·프롭·재질·타일셋·벽 세트 05: `04-touch/base.png`, 일반 맵 05: `02-pixel/pixel.png`와 `02-pixel/terrain.json`, 배치에 쓴 타일셋·프롭의 설정·완성 상태·PNG·메타데이터). 확정 뒤 `04-touch/base.aseprite`가 바뀌어도 05·06의 입력이 바뀐 것으로 봅니다. 끝났거나 확인 대기인 단계의 입력이 그 뒤에 바뀌면 `prepare`가 멈추고 그 단계에 `inputs` 검사(안 맞음)를 남깁니다. 그 문장을 그대로 전합니다. 확정 결정을 처리할 때도 입력을 다시 검사합니다.

`next` 단계를 그 단계 지침대로 하고, 다시 `prepare`를 부릅니다. `stop`이 나올 때까지 반복합니다.

**다시 요청은 앱에서 먼저 누릅니다.** 실패했거나(`failed`) 확인 대기인(`needs_review`) 단계, 끝난 단계를 일반적으로 다시 하려면 사용자가 앱에서 그 단계의 "다시 요청"에 이유를 적어야 합니다. 관절 이동·부위 칸 지정·잡는 점·프롭 기준점/영역·재질 이음새·타일셋 타일·맵 지형/프롭 위치(`fix`)는 확인 대기일 때 보내며 이유는 없어도 됩니다. 관절 수정(옮기기·추가·삭제·조각 합치기)은 부위가 확인 대기이거나 실패했을 때 확정한 관절에도 보낼 수 있습니다. 그 결정이 와야 `prepare`가 그 범위만 초기화하고 지난 결과를 보관합니다. 에이전트가 스크립트를 다시 돌려 끝난 단계의 결과를 덮지 않습니다(입력 확인에 걸리고 기록이 어긋남). 사용자에게는 내부 번호 대신 디자인·픽셀 그림·관절·부위·마무리·칸 색상표·배치 초안이라는 사용자 단계 이름으로 안내합니다. "앱에서 <사용자 단계>를 다시 요청하세요"라고 전하고 끝냅니다. 그 뒤 이어지는 방식은 6절대로 단정하지 않습니다.

### Aseprite 사전 검사

맵 이외에는 `prepare`가 실행할 다음 단계를 반환했을 때, 제작에 들어가기 전에 다음 왕복 검사를 한 번 통과시킵니다. 확인 대기나 실패로 멈춘 에셋의 단계를 이 검사로 재개하지 않습니다.

```sh
python3 tools/make/aseprite_io.py check D
```

먼저 도구들이 쓰는 파이썬 패키지(Pillow·numpy)를 확인합니다. 없다고 알리면 그 설치 안내(`python3 -m pip install -r tools/make/requirements.txt`)를 사용자에게 그대로 전하고 끝냅니다. 에이전트가 패키지를 설치하지 않습니다. 그다음 실제로 작은 PNG를 Aseprite 파일로 저장하고 다시 PNG로 내보내 픽셀이 같은지 검사합니다. Workbench가 켜져 있고 게임이 등록되어 있으면 앱이 고정된 저장·내보내기 작업을 실행합니다(`route: workbench`). 앱이 없으면 현재 환경의 CLI로 검사합니다(`route: direct`). 앱의 Codex 실행 명령은 저장소 밖 게임에도 에셋 폴더와 형제 폴더 `.aseprite-bridge`의 쓰기를 허용합니다. 에이전트가 임의 명령이나 Lua 경로를 앱에 보내지는 못합니다. Codex 샌드박스 전체를 해제하지 않습니다.

**실패하면 생성·변환을 진행하지 않고** 실행 경로·종료 코드·표준 오류를 전하고 끝냅니다. Aseprite 없이 PNG만 만들어 대신하는 제작 경로는 없습니다. macOS의 LaunchServices 차단으로 batch 실행도 종료될 수 있으므로 실행 파일이 있다는 것만으로 성공으로 간주하지 않습니다. 사용자에게 Workbench를 켜고 다시 실행하라고 안내합니다. 검사를 통과한 뒤 단계 도중 저장이 실패하면 그 단계 지침의 실패 처리를 따릅니다.

## 3. 단계 공통

작업 중 사용자에게 보이는 짧은 글은 한국어로 씁니다.

실행할 단계와 순서는 `requests/manifest.json`이 정합니다. 매니페스트에 없는 단계는 하지 않습니다.

- 캐릭터: 01-design → 02-pixel → 03-clean → 04-touch. **부위로 움직일 캐릭터**(`spec.json`의 `parts`가 true, 또는 이 필드가 없는 옛 요청)만 이어서 05-joints → 06-parts가 있습니다. 방향 세트를 켠 캐릭터는 기준 그림을 확정한 뒤 [07 방향 그림](steps/07-directions.md)을 진행합니다.
- 아이템·프롭·재질·타일셋·벽 세트는 01–04 뒤에 각각 `05-item`, `05-prop`, `05-material`, `05-tileset`, `05-wall`을 실행합니다. 벽 세트는 `wall.py`로 `walls.png`, `walls-low.png`, `wall.json`, `walls.aseprite`를 저장합니다. `05-wall/review/room.png`에서 벽의 이음새와 가림을 확인합니다. [벽 세트 단계](steps/05-wall.md)
- 들 캐릭터를 정한 무기 아이템은 05 마무리 확정 뒤 [06 무기 자세](steps/06-poses.md)를 진행합니다.
- 일반 맵 제작은 `01-design → 02-pixel → 05-map` 순서입니다. 칸 색상표는 검사 통과 뒤에도 사용자가 확정할 때까지 기다립니다. 배치 초안에서는 칠한 칸이나 옮긴 소품으로 다시 요청할 수 있습니다. 방 편집기에서 만든 맵은 `05-map`에서 시작하며 배치 입력은 `05-map/placement.json`입니다. 저장 결과는 `map.json`, `map-ground.png`, `map-preview.png`이며, 맵이 참조하는 방 그림은 게임 등록 때 `pictures/`에 설치됩니다. [맵 단계](steps/05-map.md)

모든 단계: 먼저 `python3 tools/make/status.py start D <step>`, 결과 파일을 다 쓴 뒤 마지막에 `python3 tools/make/status.py finish D <step> <state> ...`(원자적 쓰기, 결과 파일이 없으면 거절). start/finish를 도구가 직접 하는 단계는 단계 지침에 적혀 있습니다. 단계 지침의 `start …`, `finish …`는 이 두 명령을 줄인 것이고, `--output`·`--candidate`·`--diagnosis` 경로는 `D` 기준입니다.

**실패로 끝낼 때:** `finish D <step> failed --message "<사용자에게 할 말>" [--cause design|size|tool] [--diagnosis <단계>/diagnosis.md]`. 원인은 `design`(그림 자체: 빈 그림, 불투명 배경, 격자 없음, 틀린 비율·시점), `size`(그림은 맞지만 캔버스·키 기준과 맞지 않음), `tool`(도구·Aseprite·배치 규칙의 문제)입니다. 앱은 `design`이면 디자인, `size`·`tool`이면 픽셀 그림을 다시 요청할 단계로 보여 주며, 원인이 없으면 디자인으로 봅니다. 진단 파일은 사용자가 앱에서 읽으므로 한국어로 결과·원인·판단·사용자가 할 수 있는 것을 짧게 씁니다. `--message`와 진단 파일에는 앱에서 할 수 있는 일만 권합니다(고칠 점을 적어 다시 요청, 이유를 적어 그대로 확정할 수 있을 때 확정, 지우기). 도구나 검사 기준을 바꿔야 하면 “도구를 고쳐야 합니다”라고 씁니다.

**heartbeat:** 앱의 “실행”으로 시작한 에이전트는 앱이 살아 있는지 직접 알므로 필요 없습니다. 복사한 명령으로 터미널·대화에서 실행할 때만 긴 생성·손질·검토 중 5–10분마다 `python3 tools/make/status.py heartbeat D`를 부릅니다(상태 시각만 갱신. 작업 중 `prepare`로 대신하지 않습니다). 이때 앱은 20분 넘게 갱신이 없으면 멈춘 것 같다고 보여 주므로, 이어서 실행하기 전에 기존 에이전트가 아직 작업 중인지 확인합니다.

**검토 의견.** `finish`의 `--check review`에 적습니다. 앞 세 줄은 무엇을 맞췄고 사용자가 무엇을 볼지 화면에서 쓰는 말로 짧게 적습니다. 도구 이름과 좌표는 앞 세 줄에 쓰지 않습니다. 작업 근거와 여기에 필요한 도구 이름, 좌표는 넷째 줄부터 적습니다.

**사람이 볼 것 (2026-12-03).** 캐릭터의 확인 지점(01 디자인, 04 픽셀 그림, 05 관절, 06 부위)에서는 `finish` 바로 전에 `<단계>/human-check.json`을 씁니다. 사람이 그림을 보고 판단할 항목 3–5개입니다. 항목마다 무엇을 볼지(`what`), 왜 그래야 하는지(`why`: 부위끼리의 관계나 물리적 이유), 어디서 볼지(`where`: 그림 경로와 그 그림의 픽셀 상자 `[x, y, w, h]`)를 적습니다. 자동 검사, 다른 모델의 보기(`--look`)가 남은 문제로 올린 것, 사용자가 적은 꼭 남길 디테일은 다시 적지 않습니다. 넘어가기로 한 `--look` 지적(`look-accepted.json`)은 좋은 후보입니다. 이 목록은 참고용이며 확정을 막지 않습니다. 형식이 틀리면 `finish`가 거절합니다.

```json
{
  "version": 1,
  "stage": "04-touch",
  "subject": [
    {"path": "04-touch/base.png", "sha256": "<실제로 본 PNG의 SHA-256>"}
  ],
  "items": [
    {"id": "grip", "what": "손이 방패 손잡이를 감싸는지", "why": "손과 손잡이가 같은 어두운 색이라 겹친 부분이 흐립니다.", "where": [{"image": "04-touch/base.png", "box": [12, 16, 6, 5]}]},
    {"id": "elbow", "what": "팔꿈치가 몸에서 구분되는지", "why": "팔꿈치와 옆구리가 붙으면 자세가 곧게 보입니다.", "where": [{"image": "04-touch/base.png", "box": [9, 13, 6, 8]}]},
    {"id": "cape", "what": "망토 끝이 장화와 구분되는지", "why": "두 윤곽이 맞닿으면 발의 위치가 잘 보이지 않습니다.", "where": [{"image": "04-touch/base.png"}]}
  ]
}
```

- 경로는 에셋 폴더 기준입니다. `subject`에 본 PNG마다 실제 SHA-256을 적습니다(`shasum -a 256 <PNG>`). 01은 남은 후보를 모두 넣습니다.
- `id`는 항목마다 고유하게 소문자·숫자·붙임표로 1–32자, `what`은 1–80자, `why`는 1–160자로 씁니다. `where`에 `subject`의 그림을 하나 이상 적습니다. `box`는 왼쪽 위를 원점으로 한 그림 안의 `[x, y, 너비, 높이]`입니다. 그림 전체를 볼 때는 생략합니다.
- `finish … needs_review`는 목록이 없으면 경고하고, 목록의 형식이 틀리면 중단합니다. 앱에서 사용자가 이상하다고 표시한 항목은 다시 요청할 때 이유에 들어갑니다.

## 4. 그림 생성 기록

01 디자인의 생성(파생 후보 포함)은 Claude Code와 Codex 모두 같은 프롬프트·참조·PNG·기록을 남깁니다. 06 부위의 가려진 곳 그리기(`06-parts/draw/<부위>-v<n>`)도 같은 기록을 남기며, 붙일 그림과 순서는 `steps/06-parts.md`를 따릅니다. 어떤 참조를 어떤 순서로 붙이고 어떤 배경을 요청하는지는 `steps/01-design.md`의 참조 표를 따릅니다. 표시대로 다시 요청했다면 [01의 별도 지침](steps/01-design.md#표시대로-다시-요청)대로 `markup-ref`를 확인하고 `sheet-v1`을 생성합니다.

agy 후보는 앱에서 실행한 첫 캐릭터 01에서만 만듭니다. 터미널에 복사한 실행 명령으로 시작하면 Codex 후보만 만듭니다. 내 `sheet-v1` 생성 시도 뒤 [01 단계 지침](steps/01-design.md)대로 `collect`를 불러 받습니다. 내 그림 생성이 실패해도 agy에서 받은 후보가 있으면 이어서 검사합니다.

- **Claude Code:** `tools/make/gen.sh D design-v<n> [추가 참조 PNG …]`을 **메인 세션에서만** 부릅니다. 하위 에이전트에서 부르지 않습니다(권한 분류기에 막힘). `gen.sh`가 아래 기록을 씁니다.
- **Codex:** `gen.sh`로 다른 Codex를 다시 실행하지 않고 자신의 내장 `image_gen`을 직접 씁니다.
  1. `D/01-design/design-v<n>.prompt.txt`를 먼저 씁니다. 기본은 `requests/01-design.md`의 `text` 코드 블록 원문 전체이며, 다시 할 이유가 있으면 `CHANGE FROM THE LAST TRY` 한 줄만 덧붙입니다(01 지침).
  2. 프롬프트 파일의 **전체 문장을 그대로** `image_gen`에 넣습니다. 참조를 도구로 먼저 보고 01 지침의 순서와 배경을 따릅니다. 캐릭터에 내 그림이 있으면 `python3 tools/make/status.py sketch-ref D`로 확인한 뒤 뼈대 → 내 그림 → 파생할 원본 후보(있을 때) → 게임 그림체(있을 때) 순으로 붙입니다. 맵은 `python3 tools/make/status.py room-doodle-ref D`로 보낸 JSON과 PNG를 확인한 뒤 낙서 → 지형 → 파생할 원본 후보(있을 때) → 게임 그림체(있을 때) 순서로 붙입니다. 명령이 경로를 출력하지 않으면 낙서 없이 진행합니다. 실제 경로가 같은 그림은 한 번만 붙입니다. 검사에 실패하면 생성을 멈추고 명령이 출력한 복구 안내를 전합니다.
  3. 생성된 PNG를 `D/01-design/design-v<n>.png`로 저장합니다. 도구가 준 원본 경로가 있으면 그 파일을 복사합니다. 생성 전후 실제 경과 시간을 초 단위 정수로 재고, 실패해 PNG가 없을 때도 기록은 남깁니다.
  4. 같은 폴더에 `design-v<n>.json`을 UTF-8, 들여쓰기 2칸, 마지막 줄바꿈으로 씁니다. 필드는 `gen.sh`와 같습니다. `asset`·`version`은 이름의 마지막 `-v` 앞부분과 뒤 정수입니다. `references`는 실제로 붙인 순서 그대로의 **절대 경로**입니다(붙인 것이 없으면 `[]`). `codexSource`는 도구가 준 원본 PNG 절대 경로(없으면 `null`), `raw`는 PNG가 존재할 때만 그 파일 이름(없으면 `null`)입니다.

```json
{
  "asset": "design",
  "version": 1,
  "tool": "codex built-in image_gen",
  "prompt": "프롬프트 파일의 정확한 전체 내용",
  "references": ["/absolute/game/art/make/char/skeleton-ref.png"],
  "seconds": 123,
  "codexSource": "/absolute/generated/design.png",
  "raw": "design-v1.png"
}
```

그림을 코드로 그리거나 대신 만들지 않습니다. 도구를 쓸 수 없거나 생성에 실패하면 다른 그림으로 채우지 않습니다. `status.py finish D 01-design failed --message "<이유>"`로 남기고 사용자에게 앱에서 다시 요청하라고 안내합니다.

## 5. 하지 않는 것

- `spec.json`, `skeleton.json`, `skeleton-ref.png`, `.sketch/`, `sketch-ref.png`, `.room-doodle/`, `prop-ref.png`, `tileset-ref.png`, `upper-ref.png`, `lower-ref.png`, `terrain-ref.png`, `style-ref.png`, `_game.json`, `requests/`, `decisions.json`, `_presets/`를 쓰거나 고치지 않습니다(앱의 파일). `status.json`은 `status.py`와 단계 도구로만 씁니다.
- 확인 지점(후보를 고르는 01, 맵 02, 04, 아이템·프롭·재질·타일셋·벽 세트·맵의 05, 05-joints, 06-parts, 06-poses, 07-directions)을 스스로 `done`으로 만들지 않습니다. 사용자의 확정·선택은 `decisions.json`으로 옵니다.
- 뼈 이름·부모·IK 사슬·슬롯은 고치지 않습니다. 관절 위치는 `05-joints/fit.json`으로만 그림에 맞춥니다(`skeleton.json`은 그대로).
- 끝났거나 확인 대기·실패인 단계를 스스로 다시 돌리지 않습니다. 사용자가 앱에서 "다시 요청"이나 다시 고르기를 한 뒤에 합니다(2절). 같은 실행 안에서 방금 돌린 도구를 단계 지침이 허락한 옵션으로 다시 돌리는 것은 예외입니다(예: 맵 `--box`, 재질 `--offset`).
- 크기나 디테일을 맞추려고 image_gen을 다시 부르지 않습니다. 02와 04(Aseprite)에서 맞춥니다. 02가 캔버스·키 기준 때문에 실패하면 `--cause size`로 남기고 디자인 다시 요청을 권하지 않습니다.
- 후보 PNG나 결과 그림을 저장소 밖의 Lua·Python 스크립트나 즉석 코드로 패치·합성·잘라 붙이지 않습니다. 그림을 바꾸는 길은 단계 지침의 도구, Aseprite 손질(`patches.json`), 새 후보 만들기(01 지침)뿐입니다.

## 6. 끝낼 때

도달한 사용자 단계와 앱에서 확인할 파일이나 그림, 직접 볼 부분을 한두 줄로 알립니다. 확인이나 후보 선택을 기다리는 동안 작업을 멈춥니다. 중간 확인 뒤에는 앱 설정에 따라 저절로 이어지거나 사용자가 **실행**을 누르거나 복사한 명령을 실행합니다.

매니페스트의 마지막 확인 지점은 방향 세트를 켠 캐릭터의 **방향 그림**, 그 밖의 부위로 움직이는 캐릭터의 **부위**, 그 밖의 캐릭터의 **픽셀 그림**, 아이템·프롭·재질·타일셋·벽 세트의 **마무리**, 무기 아이템의 **무기 자세**, 맵의 **배치 초안**입니다. 마지막 확인에서는 확정 뒤 앱에서 등록을 진행한다고 알립니다. 등록 확인이 열리면 사용자가 파일 경로와 동작을 검토하고 승인합니다. [등록 파일 소유권](../../docs/design/registration/ownership.md)
