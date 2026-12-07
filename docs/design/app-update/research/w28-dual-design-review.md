# Wave 28-B 계획 검증 · `plan-w28-dual-design.md`

대상: `docs/design/app-update/plan-w28-dual-design.md` · 근거 조사: `research/w28-dual-design.md` · 검토: agy (코드 수정 없음)

## 요약

지금 계획대로 착수하면 **앱 실행 단계에서 바로 막히는 곳(Codex 샌드박스의 네트워크·`~/.gemini` 차단, `agentTools.json` 미등록, `tools/agent/run`의 백그라운드 불가)**과 **조사 수치와 모순되는 배경 제거 실패 조건(거리 30 고정 → 실제 등불지기 시트 100% 실패)**이 핵심 걸림돌입니다. 이 둘과 늦은 백그라운드 결과의 덮어쓰기 가드를 먼저 풀고, `design_sheet.py`·`status.py`·로그인 검사를 줄이는 쪽이 훨씬 작고 안전합니다.

---

## 1. 앱 실행(`tools/agent/run` · 샌드박스 · 권한)에서 막힐 곳

1. **Codex `workspace-write` 샌드박스 안에서 `agy` CLI 호출이 막힘 (가장 큰 블로커)**
   - 앱은 Codex를 `codex exec --json -s workspace-write -C <repo> --add-dir <charDir> --add-dir <.aseprite-bridge>`로 띄웁니다(`app/src/main/agents/launch.ts:108,116`, `app/src/main/maker/commands.ts:10`).
   - `agy_design.py`가 이 샌드박스 안에서 `agy`를 부르면 (a) 외부 API 네트워크, (b) `agy`의 세션 저장소 `~/.gemini/antigravity-cli/brain/` 쓰기, (c) `agy_design.py`의 `brain/`에서 `candidate*.jpg` 읽기(`research/w28-dual-design.md:9,25`)가 모두 샌드박스 경계 밖이라 거절될 가능성이 높습니다. 조사는 일반 터미널에서 `agy`를 직접 돌려 이 제약을 거치지 않았습니다.
   - 착수 전에 `codex exec -s workspace-write` 안에서 실제 `agy` 1회 호출 가능 여부부터 확인하거나, 아래 5절처럼 **앱(main)이 `agy_design.py`를 병렬 실행**하는 구조로 바꿔야 합니다.
2. **`app/src/shared/rules/agentTools.json`에 `tools/make/agy_design.py` 등록이 누락됨**
   - `tools/agent/run:24-25,46-52`는 `agentTools.json`에 있는 경로만 실행하며, `MAKE_COMMANDS`(`launch.ts:54`)도 이 파일로 Claude Code `--allowedTools`를 만듭니다. 계획 1–5에 이 등록이 빠져 있어 앱 실행 시 즉시 종료 코드 126(`허용된 도구가 아닙니다`)으로 거절됩니다.
3. **`tools/agent/run`과 백그라운드 동시 실행 충돌 + 터미널 실행 분기 누락**
   - 계획 2번은 `01-design.md`에 `tools/agent/run python3 tools/make/agy_design.py …`를 백그라운드로 돌리라고 적었습니다.
   - `SCOPED_HEADLESS_PROMPT`(`launch.ts:59-62`)는 셸 연산자·파이프·환경변수 접두어 등을 금지하므로 셸 `&` 백그라운드는 Claude `dontAsk` 규칙에서 거절될 수 있습니다. 또 `tools/agent/run:39-41`은 `WB_AGENT_SCOPE`가 없으면 실패하므로, 터미널 복사 실행에서는 `tools/agent/run`을 빼야 한다는 구분(`RUNBOOK.md:7`)이 필요합니다.
4. **앱 환경의 `PATH`와 사용자 설정 `agyPath` 전달 누락**
   - macOS Dock에서 연 앱은 `PATH`가 짧아 `executable.ts:49-95`가 로그인 셸 `PATH`와 설정의 `agyPath`를 별도로 찾습니다. `agy_design.py`가 단순히 `agy`를 호출하면 앱 실행 환경에서 실행 파일을 못 찾을 수 있습니다.
5. **요청 화면의 "agy 로그인 확인"은 현재 앱에 없는 기능**
   - 계획 4번은 "설치·로그인되지 않은 환경이면 켜기를 막고 이유를 글로 보입니다"라고 적었으나, `executable.ts:73-89`는 실행 파일 존재 여부만 확인합니다(`accounts.ts:21`는 `~/.agent-team/team.json` 유무, `models.ts:118`은 `agy models` 호출). 새 에셋 화면을 열 때마다 CLI를 실행하면 화면이 느려집니다.

---

## 2. 빠진 실패 경우

1. **배경 제거 문턱 30 고정이 조사 결과와 직접 충돌함**
   - 계획 1번: "`#ff00ff`와 RGB 거리 30 이내… 지운 뒤에도 테두리에 불투명 칸이 남거나 인물이 시트 끝에 닿으면 실패(문턱을 자동으로 올리지 않음)".
   - 조사(`research/w28-dual-design.md:38`): 실제 등불지기 `lamplighter-agy-1.jpg`에서 거리 30 이내 테두리 칸은 **3,828/4,224개(90.6%)**뿐이고 아래 변은 872/1,264개, 최대 거리 **49.3**, 가운데 열 중앙값 `(239, 1, 246)`입니다.
   - 계획 그대로 구현하면 조사에서 가장 잘 나온 실제 01 시트도 무조건 실패합니다. (조사 3-4절은 "30은 초깃값"이라고 썼는데 계획이 고정 문턱으로 좁히면서 어긋남.)
2. **요청문 배경 치환 위치가 한 곳이 아니라 두 곳 + 문구 불일치 실패 처리 누락**
   - `app/src/shared/maker/requests.ts:203`의 실제 문장은 `"separated by wide transparent gaps"`와 `"Truly transparent background"` **두 군데**입니다. 계획 1번은 "배경 문장 하나"로 적었습니다. 둘 다 치환하고, 치환이 0건이면(옛 요청·문구 변경) 조용히 넘어가지 않고 실패해야 합니다.
3. **팔레트에 자홍(`#ff00ff`)과 가까운 색이 있는 캐릭터**
   - 조사 3-4절에서 짚은 "팔레트에 자홍 근접 색이 있으면 배경색 변경"이 계획에서 빠졌습니다.
4. **JPEG 자홍 1px 번짐(fringe)의 `pixel.py` 오염**
   - `pixel.py:886`은 알파만 검사하고 자홍 잔상을 색으로 거르지 않아, 외곽선 1px에 남은 자홍 반혼색이 `to_palette`에서 엉뚱한 팔레트 색으로 붙습니다(조사 3-4·3-5절). 제거 직후 테두리 자홍 잔상 비율 검사나 1px 정리 기준이 계획 1번에 빠져 있습니다.
5. **실행 에이전트가 이미 `agy`일 때**
   - 앱은 실행 에이전트로 `codex`, `claude`, `agy` 세 가지를 지원합니다(`providers/agy.ts`). 실행 에이전트가 `agy`인 상태에서 「agy 후보도 만들기」를 켠 경우의 동작(비활성화 또는 안내 후 생략)이 빠져 있습니다.
6. **후보 수가 많을 때 레이아웃과 숫자 키(1–9) 한계**
   - `CandidateReview.tsx:36`은 `style={{ gridTemplateColumns: repeat(${count}, minmax(0, 1fr)) }}` 인라인 스타일로, `todo.css:59`는 `grid-template-rows: minmax(0, 1fr)`로 1행 고정을 강제합니다. 계획 5번의 "한 줄 최대 3장, 줄 감기"를 하려면 `CandidateReview.tsx` 인라인 스타일과 `todo.css:59`를 같이 고쳐야 합니다.
   - `Progress.tsx:824-828` 숫자 키는 `1`–`9`만 지원합니다. 탈락 후보 포함 또는 agy가 인물 6명을 그린 시트 예외 시 9장을 넘기지 않도록 시트당 최대 3안 제한을 01 지침에 못 박아야 합니다.
7. **`human-check.json` 필수 검증과 agy 후보 연동 누락**
   - `status.py:356-369`, `human_check.py:60`은 캐릭터 `01-design needs_review` 때 `01-design/human-check.json`의 `subject`에 **남은 후보 전부**(Codex + agy)와 실제 SHA-256이 있어야 통과합니다. 01 지침에 agy 후보를 `pixel.py --preview`와 `human-check.json`에 함께 넣는다는 문장이 빠지면 `finish`가 거절됩니다.
8. **`status.json` 안내 줄의 자리와 파서 충돌**
   - `status.py`에는 별도 안내 줄 필드가 없고, 기존 `step.message`는 `StepDetails.tsx:78`(옆 패널 「자세히」)에서만 표시됩니다. 새 필드를 추가하려면 `status.py` CLI 인자와 `app/src/shared/maker/files.ts:538-558`의 `isStepRecord`를 함께 바꿔야 합니다.
9. **양쪽 모두 후보 0장 실패 시 `designSheet` 폴백 가림**
   - `usecases.ts:1008-1010`은 후보가 0장일 때 번호가 가장 큰 `sheet-v<n>.png` 1장만 보여 줍니다. Codex `sheet-v1.png`와 agy `sheet-v2.png`가 둘 다 탈락하면 `sheet-v2.png`만 보이고 Codex 시트가 가려집니다.
10. **`NewAsset.tsx`의 위치·일괄 생성·파생 생성 경로**
    - 계획 4번은 "`NewAsset.tsx` 세부 설정"이라고 적었으나, `NewAsset.tsx:1009`의 `<DetailSettings ... skeletonOnly />`는 뼈대·기준 편집기 패널이고, `parts`·`weapon`·`view` 같은 캐릭터 요청 옵션은 `NewAsset.tsx:1038-1068`의 오른쪽 열에 있습니다. 또 `batch`("여러 개 한꺼번에 만들기")와 `alternative`(`NewAsset.tsx:528-529`)에서도 동일 옵션을 저장할지 정해야 합니다.

---

## 3. 순서가 틀린 곳

1. **스키마·권한 계약이 구현 항목보다 뒤에 있거나 빠짐**
   - 현재 순서(1 `agy_design.py` → 2 `01-design.md` → 3 `design_sheet.py` → 4 `NewAsset.tsx` → 5 `CandidateReview.tsx`)에서는 1·2번이 아직 정의되지 않은 `spec.json` 옵션명, `status.json` 안내 줄 형식, `agentTools.json` 허용 규칙에 의존합니다.
   - **권장 순서**: (0) 샌드박스에서 `agy` 호출 가능 여부 확인 → (1) 계약 확정(`spec.json` 옵션 + `files.ts`/`usecases.ts` + `agentTools.json` 또는 앱 병렬 오케스트레이션) → (2) `agy_design.py` → (3) `01-design.md`·`RUNBOOK.md` → (4) `NewAsset.tsx`·`CandidateReview.tsx`.
2. **동시 실행 중 `sheet-v<m>` 번호 계산 경쟁**
   - 계획 1번은 "Codex 시트 다음 번호(`sheet-v<m>.png`)"라고 하고, 계획 2번은 Codex 생성과 동시에 실행합니다. Codex가 `sheet-v1.png`를 쓰기 전에 `agy_design.py`가 다음 번호를 계산하면 `sheet-v1.png`로 충돌합니다. 첫 01 요청에서는 Codex=`sheet-v1`, agy=`sheet-v2`로 호출 인수를 고정해야 합니다.
3. **`status.py start`와 `agy_design.py` 실행 순서 명시 누락**
   - `status.py start D 01-design`이 `agy_design.py`보다 먼저 실행되어야 `attempt` 번호와 `startedAt`을 기록·대조할 수 있습니다.

---

## 4. 확정 후보·손수정·`decisions.json`을 덮어쓸 위험

1. **중지/다시 요청 뒤 늦게 끝난 `agy_design.py`의 TOCTOU 오염**
   - 계획은 "실행 시작 때 시도 번호를 적어 두고 공개 직전에 확인"이라고만 적었습니다.
   - 위험 시나리오 A: 사용자가 01을 중지하고 `redo`를 보낸 뒤 새 실행의 `prepare`가 `01-design/`을 `_attempt-1/`로 옮긴(`decisions.py:91-124`) 직후, 살아남은 1차 시도의 `agy_design.py`가 `01-design/sheet-v2.png`를 쓰면 2차 시도에 1차 파일이 섞입니다.
   - 위험 시나리오 B: 사용자가 이미 Codex 후보를 골라 `decisions.json`에 `pick`이 기록된 뒤(아직 `prepare` 전이라 `status.json`의 `attempt`는 여전히 1) 늦은 `agy_design.py`가 `01-design/`에 쓰면, `attempt` 비교만으로는 막히지 않고 폴더에 유령 파일이 남습니다.
   - **방지책**: `agy_design.py`는 `01-design`에 바로 쓰지 말고 임시 폴더(예: `01-design/_attempt-tmp-<runId>/` 또는 시스템 `mkdtemp`)에 완성한 뒤, 쓰기 직전 `status.json`의 `01-design`이 **`state == "running"` + 시작 때의 `attempt`·`startedAt` 일치 + `decisions.json`에 미처리 `pick`/`redo` 없음**을 확인하고 원자적으로 옮겨야 합니다. 이미 존재하는 `sheet-v<m>.png`/`.json`/`sheet-agy-v<n>.*`는 무조건 거절합니다.
2. **시작된 에셋의 `spec.json` 변경 위험**
   - `request_check.py:138-140`의 `spec_matches`는 `spec.json` 전체의 SHA-256을 검사합니다. `NewAsset.tsx`에서 `made?.job.started === true`일 때 새 옵션 체크박스를 반드시 잠그고(`parts` 등과 동일), `files.ts:640` `SPEC_PARSERS.character`에 `optional(isBool)`로 추가해야 기존 에셋의 `spec.json`이 깨지거나 재저장 때 값이 날아가지 않습니다.
3. **기존 확정 후보·`decisions.json`·02/04 입력 해시**
   - 후보 파일명을 기존 그대로 `01-design/design-v<k>.main.png`로 유지하고 `design_sheet.py`의 덮어쓰기 금지(`design_sheet.py:27-28`)를 지키는 방향은 안전합니다. 단, `sheet-v2.png`를 배경 제거 재시도로 덮어쓰면 `design_sheet.py:57`의 `sheetSha256` 검증이 02/04에서 깨지므로 재시도 때도 기존 시트를 절대 덮지 말아야 합니다.

---

## 5. 더 작은 방법

1. **`design_sheet.py`와 `.main.json`을 안 고치고 기존 `sheet-v<m>.json`에서 출처 읽기**
   - `.main.json`에는 이미 `"sheet": "01-design/sheet-v2.png"`가 있고(`design_sheet.py:38`), 옆의 `sheet-v2.json`에는 이미 `"tool": "agy ..."`가 기록됩니다(`RUNBOOK.md:105`).
   - `usecases.ts`의 `designTries`가 `.main.json` → 시트 `.json`의 `tool` 접두어를 읽으면 **`design_sheet.py` 변경 0줄**이고 출처 중복 기록도 없어집니다. (`source` 없는 옛 후보는 기존처럼 「후보 1」 또는 「Codex 후보 1」로 처리.)
2. **`status.json` 새 필드 대신 기존 `01-design/checks.json`의 warning 1건으로 agy 실패 표시**
   - `files.ts:461`의 `isStepCheck`와 `StepDetails.tsx:21`은 이미 `severity: "warning"`을 지원하고 `01-design`은 `finish --checks`를 이미 씁니다(`01-design.md:68`).
   - `{"id": "agyDesign", "ok": true, "severity": "warning", "detail": "…"}` 한 건으로 남기면 **`status.py`와 `files.ts` 스키마 변경 0줄**로, `CandidateReview.tsx`는 무대 위 안내 줄에, `StepDetails.tsx`는 옆 패널에 그대로 표시할 수 있습니다.
3. **요청 화면의 agy "로그인 검사"는 빼고 "설치 여부"만 확인**
   - 앱이 이미 가진 `findAgent('agy', …)` 결과로 미설치일 때만 체크박스를 막고, 미로그인·503·한도 초과는 실행 시점의 실패 안내 줄로 넘깁니다. 새 IPC와 화면 열기 지연을 없앨 수 있습니다.
4. **Codex 샌드박스에 막힌다면 앱(main)이 `agy_design.py`를 병렬 실행**
   - `codex exec -s workspace-write` 안에서 `agy` 실행이 막히면, `tools/agent/run`·샌드박스 예외를 억지로 늘리는 대신 `orchestrator.ts`가 첫 01 시작 시 `agy_design.py`를 Codex와 함께(또는 선행) 실행하고 `stop()` 때 같이 종료하는 편이 권한·`PATH`·프로세스 정리까지 한 곳에서 끝납니다.
5. **배경 제거 문턱 30 고정 대신 테두리 자홍 범위로 단순 보정**
   - `#ff00ff` 고정 거리 30 대신, 네 변이 자홍 계열(`R>200, G<60, B>200` 등)인지 확인한 뒤 거리 50 이내(또는 테두리 중앙값 기준 거리) flood-fill로 한 번에 지우고, 남은 테두리 불투명 비율·인물 접촉·1px 자홍 잔상만 검사하면 실제 등불지기 시트(`최대 거리 49.3`)에서도 동작하면서 규칙은 단순하게 유지됩니다.
