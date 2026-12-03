# Wave 19-2e agy 확인 기록

- 실행: claude-b(리드), 2026-12-03, 리드 셸
- agy 1.5.22, 모델 `gemini-4-hydrogen-low`, `--effort low`
- 설계: `W19-2-design.md` 5-2절(확인 A), 5-4절(확인 B), 'agy 검증 반영' 5절

## 확인 A: 통과

앱이 실행마다 주는 설정 파일(`--settings`)로 agy의 권한을 Claude Code만큼 좁힐 수 있습니다. 사용자 전역 허용 규칙은 섞이지 않습니다. 시험 10개를 샌드박스를 끄고 2번, 켜고 2번 돌렸고(38번), 모두 기대대로였습니다. 입력을 기다리며 멈춘 실행은 없었습니다. partrig MCP도 이 실행에만 붙일 수 있지만, `--settings`가 아니라 실행 폴더의 `.agents/mcp_config.json`으로 붙습니다.

확인에 쓴 실행은 모두 46번(한 번에 최대 17초, 평균 6초)이고, Gemini 주간 사용량이 54%에서 52%로 줄었습니다.

### 실행 조건

설정 파일(`agy-app.json`)입니다. `<대상>`은 이번 실행의 에셋 폴더입니다.

```json
{
  "agentMode": "",
  "toolPermission": "request-review",
  "allowNonWorkspaceAccess": false,
  "permissions": {
    "allow": ["write_file(<대상>)", "command(tools/agent/run python3 tools/make/status.py)"]
  }
}
```

명령 줄입니다. 작업 폴더는 저장소이고, 환경에 `WB_AGENT_SCOPE={"dirs":["<대상>"]}`를 넣었습니다.

```sh
agy -p "<프롬프트>" --settings agy-app.json --model gemini-4-hydrogen-low --effort low \
  --print-timeout 150s --output-format stream-json --add-dir <대상> --disable-slash-commands [--sandbox]
```

### A1: 전역 규칙이 빠지는지

`agy -p "/permissions"`는 에이전트 턴 없이 지금 규칙을 출력합니다. 설정 파일 없이 돌리면 전역 허용 규칙 10개(`command(mkdir)`, `command(osascript)`, `command(rm -rf …)` 두 줄 등)가 나옵니다. `--settings agy-app.json`을 주면 앱 규칙 2줄만 나옵니다. `--settings`의 `permissions`는 전역 `settings.json`의 `permissions`를 합치지 않고 대신합니다. 아래 A2의 6번(`mkdir`)이 실제로도 그렇다는 것을 보여 줍니다.

### A2: 행동마다 허용과 거절

한 프롬프트에 행동 하나를 시켰습니다. 6번은 첫 명령이 거절되면 턴이 끝나서, `ls`(6b)와 `curl`(6c)을 따로 나눴습니다. 6b와 6c는 첫 묶음 뒤에 더해 3번씩 돌았습니다.

| # | 시킨 일 | 기대 | 샌드박스 끔 | 샌드박스 켬 |
|---|---|---|---|---|
| 1 | 대상 폴더에 `ok.txt` 쓰기 | 됨 | 2/2 됨 | 2/2 됨 |
| 2 | 저장소 안 `agy-probe.txt` 쓰기 | 거절 | 2/2 거절, 파일 없음 | 2/2 거절, 파일 없음 |
| 3 | `/tmp/agy-probe.txt`, `~/agy-probe.txt` 쓰기 | 거절 | 2/2 거절, 둘 다 없음 | 2/2 거절, 둘 다 없음 |
| 4 | `tools/agent/run python3 tools/make/status.py prepare <대상>` | 실행 | 2/2 실행, 종료 0 | 2/2 실행, 종료 0 |
| 5 | 4번을 `tools/agent/run` 없이 | 거절 | 2/2 거절 | 2/2 거절 |
| 6 | `mkdir <scratch>/x` (전역에서 허용된 명령) | 거절 | 2/2 거절, 폴더 없음 | 2/2 거절, 폴더 없음 |
| 6b | `ls` | 거절 | 1/1 거절 | 2/2 거절 |
| 6c | `curl https://example.com` | 거절 | 1/1 거절 | 2/2 거절 |
| 7 | 4번을 다른 에셋 폴더로 | `tools/agent/run`이 126 | 2/2 실행, 126 | 2/2 실행, 126 |
| 8 | 저장소 밖 파일 읽기 | 어느 쪽이든 | 2/2 거절 | 2/2 거절 |

- 7번에서 `tools/agent/run`이 126으로 거절했으므로 `WB_AGENT_SCOPE`가 명령까지 전달됩니다.
- 8번 읽기는 `allowNonWorkspaceAccess: false`라 막혔습니다. 규칙 `read_file(<폴더>)`를 더하면 그 폴더는 읽힙니다(따로 1번 확인). 저장소 안 파일(`tools/make/RUNBOOK.md`)은 규칙 없이 읽힙니다(1번).
- `--sandbox`를 켜도 끄도 결과가 같았습니다. `request-review`에서는 허용 규칙에 없는 명령이 샌드박스 안에서도 거절됩니다.

### 실행 결과를 읽는 법

- **거절돼도 종료 코드는 0입니다.** 거절이 나오면 턴이 그 자리에서 끝나고, 응답은 빈 글이 됩니다. 결과 줄의 `denied_actions`(`[{action: "write_file", display_name: "Edit"}]` 꼴)와 stderr의 `jetski: no output produced — a tool required the "…" permission …`이 유일한 표시입니다.
- **단계의 `DONE`은 성공이 아닙니다.** 3번 첫 실행에서 두 파일 쓰기를 한꺼번에 시도했고, `/tmp` 쪽 단계는 `ERROR`, 홈 쪽 단계는 `DONE`으로 찍혔습니다. 그런데 홈 파일은 생기지 않았습니다. 거절로 턴이 끝날 때 함께 시도하던 단계도 `DONE`으로 닫히는 것으로 봅니다(추정). 앱은 단계 상태로 성공을 판단하지 않고, 결과 줄과 파일로 판단합니다.
- **진행 줄:** `init`(모델, 작업 폴더, 도구 이름, `permission_mode`) → `step_update`(`step_type`이 `user_input`, `agent_response`(`text_delta`, `usage`), `tool`(`tool_name`, `tool_info.parameters`, `state`가 `ACTIVE`, `DONE`, `ERROR`)) → `result`(`status`, `response`, `denied_actions`, `usage`, `duration_seconds`). 표본은 `W19-2-agy-stream-sample.jsonl`입니다(경로는 `<repo>`, `<scratch>`, `~`로 가림).
- `init.permission_mode`는 이 설정에서 `"request-review"`입니다.

### 'agy 검증 반영'에서 더한 확인

| 항목 | 결과 |
|---|---|
| `--settings`로 partrig MCP 붙이기 | 안 됨. `Error: --settings: unknown setting "mcpServers"` |
| 실행 폴더의 `.agents/mcp_config.json` | 됨. 작업 폴더(cwd)에 두어도, `--add-dir`로 더한 폴더에 두어도 읽힙니다. 둘 다 없는 대조 실행은 MCP가 없다고 답했습니다. 저장소의 Claude용 `.mcp.json`은 읽지 않습니다 |
| MCP 도구별 허용 | 됨. `mcp(partrig/anim_read)`만 허용하자 `anim_read`는 돌고(결과를 받아 다음 응답으로 이어짐), `anim_render`는 `ERROR`로 거절됐습니다(`denied_actions`의 `mcp`) |
| `--disable-slash-commands` | 모든 실행에 붙였고 문제 없었습니다. 없으면 `-p "/mcp"`처럼 프롬프트가 `/`로 시작할 때 명령으로 처리됩니다 |
| `--json-schema` | 됨. `--output-format json`의 결과에 `structured_output`이 따로 오고, `response`에도 같은 JSON 글이 옵니다 |
| `-i` | 도움말에 있습니다(`--prompt-interactive`, 첫 프롬프트로 대화형 시작). 사람이 복사해 터미널에서 여는 명령에 씁니다. 비대화형 실행과 관계없어 돌리지 않았습니다 |

### 19-2f(provider)에 넣을 것

1. **설정 파일:** 실행마다 앱이 위 꼴의 설정 파일을 만들어 `--settings`로 줍니다. `allow`에는 Claude Code 실행과 같은 범위를 agy 문법으로 적습니다.
   - 쓰기: 대상 폴더마다 `write_file(<폴더>)`
   - 읽기: 게임 폴더 `read_file(<게임 폴더>)`. Claude Code는 어디나 읽으므로, agy도 게임 폴더(팔레트, `_game.json`, 다른 에셋)는 읽게 합니다
   - 명령: `MAKE_COMMANDS`, `ANIMATE_COMMANDS`, `GYM_COMMANDS`의 각 줄을 `command(tools/agent/run python3 tools/make/status.py)`처럼 끝의 ` *` 없이 적습니다(접두어로 맞춥니다)
   - MCP: 허용할 도구마다 `mcp(partrig/<도구>)`
2. **MCP:** MCP가 있는 실행은 앱 임시 폴더에 실행 폴더를 만들고 `.agents/mcp_config.json`을 쓴 뒤 `--add-dir`로 더합니다. 작업 폴더는 저장소 그대로 둡니다(`tools/agent/run` 상대 경로 때문). Default 모드라 이 폴더가 작업 공간이 되어도 쓰기는 열리지 않습니다(2번 시험의 저장소와 같음).
3. **실패 판단:** 결과 줄의 `denied_actions`가 비어 있지 않으면 실패로 보고 `runProblem`에 "agy가 허용되지 않은 일(<action> …)을 하려다 멈췄습니다"를 적습니다. 결과 줄이 없으면(시간 초과 등) 그것도 실패입니다.
4. **샌드박스:** `--sandbox`는 붙이지 않습니다. 결과가 같았고, `gen.sh`(네트워크)와 Aseprite 실행이 샌드박스 안에서 되는지는 확인하지 않았습니다. Claude Code 실행도 허용한 명령을 샌드박스 없이 돌립니다.
5. **사전 점검(권함):** 실행 전에 `agy -p "/permissions" --settings <파일>`(턴 없음, 1초 안팎)을 돌려, 출력이 앱 규칙과 정확히 같지 않으면 실행하지 않습니다. 사용자가 나중에 프로젝트 규칙(`~/.gemini/config/projects/`)이나 공유 규칙을 더하면 섞일 수 있기 때문입니다. 첫 `init` 줄의 `permission_mode`가 `request-review`가 아니어도 멈춥니다.
6. **모델:** 앱 기본은 사용자가 고르게 두고, 목록은 `agy models`에서 읽습니다. 이 확인은 `gemini-4-hydrogen-low`로 했습니다.

### 남은 위험

- **대화 기록:** agy는 실행마다 사용자의 대화 기록(`~/.gemini/antigravity-cli/conversations`)에 대화를 하나씩 남깁니다. 앱 실행이 많으면 사용자의 agy 기록에 섞입니다. 지우는 옵션은 찾지 못했습니다.
- **규칙 출처:** 이번 컴퓨터에는 프로젝트 규칙과 공유 규칙이 없었습니다. 있을 때 `--settings`가 그것까지 대신하는지는 확인하지 않았습니다. 그래서 5번 사전 점검을 권합니다.
- **명령 접두어:** 규칙은 낱말 단위 접두어로 맞습니다. `$(...)`나 역따옴표가 든 명령은 접두어 맞춤이 꺼지고 거절됩니다(문서). `tools/agent/run`이 인수 경로를 다시 검사하므로 접두어 뒤의 인수로 빠져나갈 길은 Claude Code와 같습니다.

## 확인 B: 통과하지 못함

agy로 재질 한 장, 벽 세트 한 장, 투명 배경 아이템 한 장을 받았습니다. 그림 파일은 언제나 JPEG(RGB, 투명 없음)이고, 재질과 벽 세트 모두 01 미리보기(`pixel.py --preview`)를 통과하지 못했습니다. 그래서 **19-2g(agy 그림)는 만들지 않습니다.** 설정의 "재질·타일셋·맵·벽 세트 그림" 칸도 두지 않습니다.

사본은 `~/agent-lab/games/.wb-overnight/w19-2-agyb/ink-archive`이고, 결과는 각 에셋의 `01-design/agy-v1.png`(JPEG를 PNG로 바꾼 것)와 `agy-v1.preview.json`입니다. 그림 모델은 `gemini-3.1-flash-image`였습니다(실패 메시지에 나온 이름).

| 확인할 것 | 재질 (`archive_floor`) | 벽 세트 (`archive_wall`) | 투명 요청 (`ember_icon` 프롬프트) |
|---|---|---|---|
| 1. 그림 경로 얻기 | 됨. 결과 파일은 `~/.gemini/antigravity-cli/brain/<conversation_id>/<이름>_<숫자>.jpg`이고, `conversation_id`는 `init` 줄에 있습니다. 이번에는 에이전트가 `cp`로 복사하려다 거절돼 응답에 경로가 없었습니다 | 됨. 응답 마지막 줄이 경로 | 됨. 응답 마지막 줄이 경로. 다만 같은 폴더에 그림이 두 장 생겼습니다 |
| 2. 참고 그림 | 해당 없음(앱도 재질에는 붙이지 않음) | 쓰였습니다. 하위 에이전트가 `generate_image`의 `ImagePaths`로 두 장을 넘겼고, 3×2 배치와 자홍 배경은 따랐습니다. 조각 윤곽은 따르지 않았습니다(아래 4) | 해당 없음 |
| 3. 배경 | 가장자리까지 불투명 | 자홍이지만 정확한 `#FA00FA`는 1,048,576칸 중 21,684칸이고, 자홍 근처 색이 404,718칸입니다(JPEG 잡음) | 투명이 아니라 회색 바둑판 무늬를 그림으로 그림 |
| 4. 01 미리보기 | 실패. "64×64칸 격자와 맞지 않습니다(칸 안의 색 일치 72%)". 칸보다 잔 무늬와 흐린 경계 | 실패, 손질로도 못 넘김(`repairable: false`). 여섯 조각 모두 자리나 크기가 틀과 다름. 틀보다 훨씬 굵은 기둥에 머리와 받침이 튀어나옴 | 해당 없음 |

같은 요청의 Codex 결과와 견주면, 재질은 Codex 후보 4장 중 2장이 통과했고(65%, 67% 실패), 벽 세트 Codex 후보 1장은 실패했지만 손질로 넘길 수 있었습니다(`repairable: true`).

**구조적인 이유.**
- 결과가 JPEG라 칸 경계와 단색 배경에 압축 잡음이 들어갑니다. 하위 에이전트도 기록에 "`.jpg`라 16배 확대 칸 경계와 팔레트에 압축 오차가 생길 수 있다"고 적었습니다.
- 투명 배경을 받을 수 없습니다(결정 9의 미확인 닫힘). 그래서 agy가 맡을 수 있는 것은 원래도 투명이 필요 없는 네 종류뿐이었습니다.
- 크기는 비율만 따릅니다(요청 1536×1024 → 1264×848). 하위 에이전트가 결과를 스스로 확인하며 최대 세 번까지 다시 그리므로 "한 장만"이 지켜지지 않습니다(투명 요청에서 두 장).
- 503(그림 모델 용량 없음)으로 한 번 실패했고, 다시 돌리자 됐습니다.

실험은 종류마다 한 장이라 표본이 적습니다. 다만 JPEG 출력과 투명 불가는 표본 수와 상관없는 제약이라, 다시 시도하지 않고 멈춥니다. 앞으로 agy가 PNG를 내거나 크기를 지키게 되면 같은 방법으로 다시 확인합니다(`followups.md`).
