# Workbench MCP (앱 제어)

> 게임·스킬 작업에는 이 도구를 계속 사용합니다. 새 에셋과 동작은 aixel에서 제작하고, 방은 [맵 실행 지침](../map/RUNBOOK.md)을 따릅니다.

연결한 Codex·Claude Code가 **실행 중인 Workbench 앱**을 조회·편집하고, Gym 실험 화면을 열어 실제 재생 화면을 캡처하게 하는 MCP 서버입니다. 앱 안의 `사용자 가이드`(상단 오른쪽)에 같은 내용이 이 컴퓨터의 실제 경로로 채워진 복사 버튼과 함께 있습니다. 도구 목록과 지원 범위는 `app/src/shared/mcpCatalog.ts` 하나에서 가져오며, 이 문서는 단위 테스트로 그 목록과 맞춰 확인합니다.

부위 제작 MCP인 `partrig`(저장소 `.mcp.json`)와는 별개입니다. partrig 설정은 그대로 둡니다.

## 구조

```text
Codex/Claude ──stdio──> node app/out/main/mcp.js ──HTTP 127.0.0.1 + 토큰──> 실행 중인 앱(main) ──> 앱의 파일 함수·Gym 무대(renderer)
```

- 앱이 켜질 때 `127.0.0.1`의 임의 포트와 임의 토큰으로 로컬 연결을 열고, 앱 데이터 폴더(userData)에 `workbench-mcp.json`(권한 0600)을 씁니다. 꺼질 때 지웁니다. 토큰은 화면·로그·도구 응답에 나오지 않습니다.
- MCP 서버는 호출마다 이 파일을 다시 읽습니다. 앱을 재시작하면 다음 호출부터 새 연결을 씁니다.
- 앱은 허용 목록의 도구만 받고, 모든 입력을 같은 스키마로 다시 검사한 뒤 앱의 기존 함수(경로·심볼릭 링크 검사, 원자 저장, 참조 규칙)로 처리합니다. 임의 IPC·JavaScript·셸 실행 도구는 없습니다.
- 시도의 작업 중·실패·결과 기록은 `tools/gym/gym.py`를 고정 인수로 실행합니다(에이전트 결과 계약이 하나).

## 준비와 연결

```sh
cd '<저장소>/app' && npm run build     # out/main/mcp.js 생성
cd '<저장소>/app' && npm run start     # 앱 실행 (제어 중에는 켜 둡니다)

# Claude Code (사용자 설정에 추가)
claude mcp add --scope user workbench -- node '<저장소>/app/out/main/mcp.js' --user-data '<앱 userData>'
claude mcp get workbench

# Codex (~/.codex/config.toml에 추가)
codex mcp add workbench -- node '<저장소>/app/out/main/mcp.js' --user-data '<앱 userData>'
codex mcp get workbench
```

`<앱 userData>`는 macOS에서 보통 `~/Library/Application Support/game-workbench`입니다. 정확한 경로가 들어간 명령은 앱 가이드의 `처음 연결`에서 복사하세요. 앱은 Codex·Claude 설정 파일을 직접 고치지 않습니다. 연결 확인은 대화에서 “Workbench 연결 상태를 확인해줘”(`workbench_status`)로 합니다.

## 도구

| 도구 | 하는 일 |
| --- | --- |
| `workbench_status` | 앱 실행 여부, 등록 게임 ID, 지금 화면, 저장 안 한 사용자 편집 |
| `list_characters` | 캐릭터·동작의 프레임 크기·수·시간·프레임 의도 |
| `list_effects_skills` | 이펙트·스킬 정의, 문제, 사용처 |
| `save_effect` | 고리·먼지·반짝임·잔상 이펙트 만들기·고치기 (PNG 시트는 앱에서) |
| `save_skill` | 스킬 만들기·고치기 |
| `bake_effect` | 저장한 이펙트를 고정 시드로 구워 층별 PNG 시트·Godot SpriteFrames·건너뛴 이유 반환 |
| `propose_skill_boxes` | 등록 동작의 프레임별 공격 범위·맞는 범위·바닥점 제안 |
| `propose_skill_cases` | 스킬 판정을 확인할 상황과 기대값 제안 |
| `save_skill_checks` | 검사 배치와 기대값 저장 |
| `run_skill_cases` | Godot 판정 검사, 앱 비교, 스킬 변형 검출 확인 |
| `save_input` | 로직 검사 입력을 새 기록으로 저장 |
| `run_gym` | 저장한 입력 또는 검사 장면을 Godot에서 실행 |
| `capture_gym_frames` | Godot 게임 프레임을 재현해 PNG와 값 저장 |
| `list_experiments` | Gym 실험 목록 |
| `get_experiment` | 시도별 상태·요청·피드백·결과 요약·채택이 막힌 이유 |
| `create_experiment` | 저장된 스킬과 피격자로 연출 실험 만들기(+첫 요청) |
| `request_attempt` | 새 시도 요청 (이전 시도는 그대로) |
| `get_attempt` | 시작 묶음·조건·요청·피드백·결과 |
| `mark_attempt` | 작업 중·실패 기록 (`gym.py start/fail`) |
| `save_attempt_result` | 검사 통과한 묶음을 결과로 한 번만 저장 (`gym.py result`) |
| `add_feedback` | 애니 프레임·시간에 연결한 AI 피드백 |
| `open_attempt` | 앱에 시도의 결과·시작 입력·다른 시도 결과 띄우기 |
| `control_playback` | 재생·정지·반복·속도·시간·프레임 이동 |
| `capture_attempt` | 지정 시점에 실제로 다시 그린 무대(또는 창) PNG와 맥락 |

프레임 번호: 스킬·묶음 파일 필드(`hitFrame`, `activeStart`, `frame`)는 0부터, 화면·캡처·피드백의 `animFrame`은 앱의 “애니 n”처럼 1부터입니다.

`list_effects_skills`는 가져온 소리 메타데이터와 스킬의 없는 소리 참조도 반환합니다. `save_skill`과 결과 묶음의 선택 필드 `sounds`는 `{ sound, at, frame, when, volume }` 배열입니다. 생략하면 기존 연결을 보존하고 명시적 `sounds: []`만 제거합니다. 오디오 가져오기는 앱의 “에셋 → 소리 가져오기”에서 합니다. 재생 제어·캡처는 소리를 내지 않습니다. 버그 메모의 수정 요청·고침 확인도 기존 로직 검사 화면을 사용하며 새 MCP 도구는 추가하지 않습니다.

## 하지 않는 것

- 채택·스킬 반영·에셋 등록: 앱에서 사용자가 합니다.
- 새 캐릭터·애니메이션 그림 제작, PNG 프레임 시트 가져오기: 기존 제작 화면과 요청 전달을 씁니다.
- 로직 검사 실험 요청은 로직 검사 화면에서 저장합니다.
- 앱 안의 채팅·자체 AI 실행: 요청은 연결한 Codex·Claude 대화에 씁니다.

캡처는 앱 미리보기를 지정 시점에 다시 그린 화면입니다. Godot 게임의 판정·물리 결과가 아닙니다. 사용자가 앱에서 저장하지 않은 편집이 있으면 화면 이동과 같은 이펙트·스킬 덮어쓰기를 거절하고, 앱 화면 상태를 확인할 수 없을 때도 기존 이펙트·스킬은 덮어쓰지 않습니다(조회·새로 만들기는 됨).

앱은 도구 호출을 받은 순서대로 하나씩 끝까지 처리합니다. 창 캡처가 다음 호출의 화면을 찍거나 같은 시도의 결과 저장이 겹치지 않습니다. 시도를 열거나 창을 캡처할 때 사용자 가이드는 닫고, 게임 설정·에셋 이름 변경 같은 다른 창은 닫지 않고 거절합니다(그 창 아래에서 화면도 바꾸지 않음). 이미 열린 같은 시도는 다시 열어도 화면을 새로 만들지 않습니다.

## 문제 해결

| 증상 | 할 일 |
| --- | --- |
| `app-not-running` | 앱을 실행합니다. 다른 userData로 실행했다면 연결 명령의 `--user-data`를 맞춥니다. |
| 서버가 안 뜸 | `npm run build`로 `out/main/mcp.js`를 만들고 `node --version`을 확인합니다. |
| `unknown-game` | 앱에서 게임을 추가하고 `workbench_status`의 ID를 씁니다. |
| `already-saved` | 결과가 있는 시도는 덮어쓰지 않습니다. `request_attempt(fromAttempt)`로 새 시도를 만듭니다. |
| `user-editing` | 사용자가 앱에서 저장하거나 취소한 뒤 다시 요청합니다. |
| `modal-open` | 사용자에게 열린 창(게임 설정 등)을 닫아 달라고 한 뒤 다시 요청합니다. 이미 열린 시도의 무대만 캡처(`area: 'stage'`)는 그대로 됩니다. |
| `screen-unknown` | 앱 창이 열려 있는지 확인하고 다시 요청합니다. 조회와 새 이펙트·스킬 만들기는 됩니다. |
| `gym-tool`, `saved-invalid`, `timeout` | 오류여도 시도 파일이 바뀌었을 수 있습니다. `get_attempt`로 결과 저장 여부를 확인하고, 저장됐으면 `request_attempt(fromAttempt)`로 새 시도를 만듭니다. |
