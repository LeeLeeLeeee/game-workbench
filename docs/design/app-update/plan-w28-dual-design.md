# Wave 28-B 계획 · 캐릭터 디자인 후보를 Codex와 agy가 함께 그리기

2026-12-04 · 리드 claude-b. 조사: `research/w28-dual-design.md`(codex-a). 한국어로 씁니다.

## 목표

캐릭터 첫 01 디자인에서, 요청에 「agy 후보도 만들기」를 켜면 같은 요청문과 같은 참조(뼈대, 내 그림, 그림체)로 agy도 시트를 그립니다. agy 그림은 배경을 지워 투명하게 만든 뒤 Codex 후보와 같은 자르기와 검사를 거치고, 사용자는 후보 화면에서 「Codex 후보 1」, 「agy 후보 4」처럼 출처가 글자로 붙은 후보를 함께 보고 고릅니다.

조사에서 본 품질: 실제 등불지기 요청으로 agy는 오른쪽 보기와 안 3개는 지켰지만 팔 자세를 뼈대보다 덜 따랐고(앞팔이 몸에 붙음, 뒤팔이 망토에 가림), 한 번은 인물 6개를 그렸습니다. 그래서 agy 후보도 지금의 01 후보 거르기(순서 4)를 그대로 거치고, 고르는 것은 사람이 합니다.

## 범위

- 캐릭터의 **첫** 01 요청만. 다시 요청(표시하고 다시 요청 포함), 아이템·프롭·재질·맵, 02 이후는 이번 범위 밖입니다.
- 실행 에이전트가 Codex든 Claude든 같은 도구를 부릅니다(아래 1). 앱의 실행 에이전트 설정은 바꾸지 않습니다.
- 기본은 꺼짐. 켜지 않은 요청은 지금과 똑같이 동작해야 합니다.

## 바꿀 것 (순서대로)

1. **`tools/make/agy_design.py` (새 도구)**: `agy_design.py <에셋 폴더> sheet-v<n>`.
   - `status.py prepare`가 확정한 요청문과 참조 순서를 그대로 씁니다. 요청문에서 바뀌는 곳은 배경 문장 하나(투명 → `#ff00ff` 한 색, 칸 사이 간격도 같은 색)뿐이고, 바꾼 문장을 기록에 남깁니다.
   - agy를 그림 요청 하나로 부르고(`gemini-4-neon-high`, 조사의 호출 형식), 결과 파일은 조사 3-2의 방식으로 회수합니다: 보고된 경로 → 없으면 **이번 실행의 세션 폴더**에서 실행 시작 뒤에 생긴 `candidate*.{jpg,png}`만. 여러 장이고 어느 것이 최종인지 확인되지 않으면 짐작하지 않고 실패로 끝냅니다(시트 여러 장을 모두 후보로 올리지 않음). 정해진 시한(기본 300초)을 넘기면 실패.
   - 원본은 `01-design/sheet-agy-v<n>.jpg`(또는 `.raw.png`)로 복사하고, 배경을 지운 시트를 `01-design/sheet-v<m>.png`(Codex 시트 다음 번호)로 씁니다. `sheet-v<m>.json`에 `tool: "agy <모델>"`, 실제 요청문, 참조와 해시, 원본 해시, 배경 지우기 설정을 기록합니다. 이미 있는 파일은 덮어쓰지 않습니다.
   - 배경 지우기: 그림 테두리에서 시작해 `#ff00ff`와 RGB 거리 30 이내인 상하좌우 이웃만 따라가 투명으로 바꿉니다. 바깥과 이어지지 않은 비슷한 색은 둡니다. 지운 뒤에도 테두리에 불투명 칸이 남거나 인물이 시트 끝에 닿으면 그 시트는 실패로 기록합니다(문턱을 자동으로 올리지 않음). 조사에서 열마다 배경색이 달랐으므로(239,1,246) 거리는 열이 아니라 칸마다 잽니다.
   - 끝나면 한 줄 JSON으로 결과(성공 경로 또는 실패 이유)를 출력합니다.
2. **`tools/make/steps/01-design.md`와 `RUNBOOK.md` 4절**: 요청의 `spec.json`에 agy 후보가 켜져 있으면 자기 그림 요청과 **동시에** `tools/agent/run python3 tools/make/agy_design.py …`를 백그라운드로 돌리고, 둘이 끝난 뒤 시트마다 `design_sheet.py`로 자르고 지금의 후보 거르기를 합니다. agy가 실패하면 Codex 후보만으로 진행하고 실패 이유를 `status.json`의 안내 줄에 남깁니다. Codex 쪽이 실패하고 agy 후보가 있으면 agy 후보로 진행합니다.
3. **`design_sheet.py`와 `.main.json`**: 본체 기록에 시트의 `tool`을 이어 적어(`source: "codex" | "agy"`) 앱이 출처를 읽게 합니다. 출처가 없는 옛 후보는 `codex`로 봅니다.
4. **요청 화면** `app/src/renderer/assets/home/NewAsset.tsx` 세부 설정: 캐릭터에만 「agy 후보도 만들기」 켜기(기본 꺼짐), `spec.json`에 저장. agy가 설치·로그인되지 않은 환경이면 켜기를 막고 이유를 글로 보입니다.
5. **후보 화면** `CandidateReview.tsx`: 후보 카드 이름을 「Codex 후보 1」, 「agy 후보 4」로(번호는 지금처럼 숫자 키와 같음). 한 줄 최대 세 장, 넘치면 같은 무대 안에서 줄을 감습니다. 후보 목록은 01이 끝날 때 한 번에 나타나므로 고르는 중에 카드가 밀리지 않습니다. 상태는 글자로만. agy 실패 안내 줄이 있으면 무대 위 고정 안내 줄에 「agy 그림을 받지 못해 Codex 후보만 보입니다: <이유>」.

## 지킬 것

- 확정한 후보, 보관한 시도, 손수정, `decisions.json`의 선택을 덮어쓰지 않습니다. 01을 중지하거나 다시 요청한 뒤 늦게 도착한 agy 결과는 후보로 올리지 않습니다(실행 시작 때 시도 번호를 적어 두고 공개 직전에 확인).
- 원본 게임(ember-miner, ink-archive), 저장소 `examples/`를 고치지 않습니다.
- 사용자가 시험을 돌리지 말라고 했습니다. 시험을 돌리지 않고 새로 쓰지 않습니다. 확인은 등불지기 사본에서 실제 01을 한 번 돌려 보는 것으로 하되, 그것도 리드가 정합니다.

## 하지 않을 것

다시 요청과 표시하고 다시 요청에서의 agy, 다른 에셋 종류, agy가 01 작업 전체를 실행하는 방식, 후보 자동 선택, 등록된 에셋 바꾸기.

## 검증 요청 (agy)

이 계획에서 빠진 실패 경우, 순서가 틀린 곳, 사용자 작업을 덮어쓸 위험, 더 작은 방법이 있는지.

## 검증 반영 (agy, `research/w28-dual-design-review.md`) · 위 「바꿀 것」보다 이 절이 우선

**구조를 바꿉니다: agy 호출은 앱(main)이 맡습니다.** 앱은 Codex를 `workspace-write` 샌드박스로 띄우므로, 그 안에서 `agy`는 네트워크와 `~/.gemini`에 닿지 못할 수 있습니다. 또 `tools/agent/run`은 백그라운드 실행을 받지 않습니다. 그래서:

1. **계약 먼저**: `spec.json` 캐릭터 옵션 `agyCandidates`(`files.ts` `SPEC_PARSERS.character`에 `optional(isBool)`), 요청 저장. 일괄 만들기와 파생 만들기는 지금 `parts` 같은 옵션을 다루는 방식 그대로 따릅니다. 시작된 에셋에서는 다른 옵션처럼 잠급니다.
2. **앱이 병렬 실행**: 캐릭터의 첫 01 실행을 시작할 때 `agyCandidates`가 켜져 있으면, main(`orchestrator.ts` 쪽)이 실행 에이전트와 **동시에** `python3 tools/make/agy_design.py run <에셋 폴더> --run <실행 ID>`를 띄웁니다. 실행 에이전트가 무엇이든(Codex, Claude, agy) 같습니다. agy 실행 파일은 앱이 이미 쓰는 `findAgent('agy', …)`(설정의 `agyPath`, 로그인 셸 PATH)로 찾아 넘깁니다. 01을 멈추면 이 프로세스도 같이 끝냅니다.
3. **`agy_design.py run`**: 앱이 요청 저장 때 만든 요청문(`requests/01-design.md`의 그림 요청)과 참조(뼈대 → 내 그림 → 그림체 순)를 씁니다. 배경 문구는 두 곳(`separated by wide transparent gaps`, `Truly transparent background`)을 모두 바꾸고, 하나라도 못 찾으면 실패. 배경색은 `#ff00ff`가 기본이고, 요청 팔레트에 그 색과 가까운 색이 있으면 `#00ff00`, `#00ffff` 중 팔레트에서 가장 먼 색을 씁니다. 결과는 에셋 폴더 안 임시 폴더 `.agy-design/<실행 ID>/`에만 씁니다(원본 JPG, 투명 시트, 기록 JSON, 결과 `result.json`: 성공 또는 실패 이유). 시한 기본 300초.
4. **배경 지우기**: 네 변이 배경색 계열인지 확인하고(아니면 실패), 테두리 칸의 중앙값 색을 기준으로 거리 50 이내를 테두리에서부터 이어 칠해 투명으로. 그다음 투명에 닿은 1px 띠에서 배경색 기운이 뚜렷한 칸만 투명으로 바꾸고 그 수를 기록합니다. 테두리에 불투명 칸이 남거나 인물이 시트 끝에 닿으면 실패. 조사의 실제 등불지기 시트(최대 거리 49.3, 열마다 다른 자홍)가 통과해야 합니다.
5. **실행 에이전트 쪽 (`01-design.md`, `RUNBOOK.md` 4절)**: 자기 그림을 `sheet-v1`로 받은 뒤, `agyCandidates`가 켜져 있으면 `tools/agent/run python3 tools/make/agy_design.py collect <에셋 폴더>`를 부릅니다. `collect`는 이번 실행의 `result.json`을 시한까지 기다리고, `status.json`의 01이 `running`이며 시도 번호와 `startedAt`이 실행 시작 때와 같고 `decisions.json`에 처리 안 된 고르기나 다시 요청이 없을 때만 투명 시트를 `01-design/sheet-v2.png`, 기록을 `sheet-v2.json`(`tool: "agy <모델>"`), 원본을 `sheet-agy-v1.jpg`로 옮깁니다. 이미 있는 파일은 덮어쓰지 않고 실패로 끝냅니다. 번호는 첫 요청에서 Codex `sheet-v1`, agy `sheet-v2`로 고정합니다. `agy_design.py`를 `app/src/shared/rules/agentTools.json`에 등록합니다.
6. **그다음은 지금 절차 그대로**: 시트마다 `design_sheet.py`로 자르고, 후보 거르기를 하고, 남은 후보 전부(Codex와 agy)를 `pixel.py --preview`와 `human-check.json`에 넣습니다. 시트 하나에서 후보는 최대 3개입니다(인물 여섯 시트는 3개만 남기거나 시트째 뺌). agy가 실패하거나 결과가 없으면 `01-design/checks.json`에 `{"id":"agyDesign","ok":true,"severity":"warning","detail":"agy 그림을 받지 못해 Codex 후보만 보입니다: <이유>"}` 한 건을 남기고 Codex 후보로 진행합니다.
7. **출처 표시**: `design_sheet.py`는 고치지 않습니다. 앱(`usecases.ts` `designTries`)이 `.main.json`의 `sheet` → 그 시트의 `.json` `tool`을 읽어 출처를 정합니다(없으면 Codex). 후보 이름 「Codex 후보 1」, 「agy 후보 4」.
8. **화면**: 요청 화면은 캐릭터 옵션 줄(`NewAsset.tsx` 오른쪽 열의 `parts`, `weapon`, `view` 근처)에 「agy 후보도 만들기」. agy가 설치되지 않았으면(`findAgent` 결과) 막고 이유를 글로. 로그인 검사는 하지 않고 실행 때 실패 안내로 넘깁니다. 후보 화면은 출처별로 한 줄씩(위 Codex, 아래 agy) 최대 세 장, `CandidateReview.tsx`의 열 수 인라인 스타일과 `todo.css`의 한 줄 고정을 함께 고칩니다. 숫자 키 1–9는 그대로. `agyDesign` 경고는 무대 위 고정 안내 줄에 글자로. 둘 다 후보가 없을 때 보여 주는 시트는 출처마다 하나씩.

계획 앞부분의 「바꿀 것」 1–5 중 이 절과 다른 곳(실행 에이전트가 백그라운드로 부르기, 거리 30 고정, `status.json` 안내 줄, `.main.json`에 `source` 쓰기)은 이 절로 바뀌었습니다.
