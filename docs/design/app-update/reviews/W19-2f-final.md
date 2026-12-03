# Wave 19-2f 최종 리뷰

- 대상: `app/w19-2f` 6051aa6b (`git diff fb97eeaa...app/w19-2f`, 커밋 하나)
- 기준: `notes/W19-2-agy-check.md`의 「19-2f(provider)에 넣을 것」 1–6, `notes/W19-2-design.md` 5-3절
- 리뷰어: claude-a, 2026-12-03
- 결과: 꼭 고칠 것 1건, 고치면 좋은 것 1건. 시험은 직접 돌리지 않았고, 아래에서 시험을 말할 때는 시험 코드를 읽은 것입니다. 아래 줄 번호는 모두 브랜치 기준입니다. 이 컴퓨터의 agy 1.5.23으로 도움말과 `/permissions` 출력은 직접 확인했습니다(턴 없음).

## 꼭 고칠 것

### 1. `--print-timeout 150s`가 앱의 agy 실행을 2분 30초에서 끊음

`app/src/main/agents/providers/agy.ts:112`

agy 도움말은 이 옵션을 "print 모드의 시간 제한. 0이면 턴이 끝날 때까지 기다림(기본 0s)"이라고 설명합니다. 150s는 19-2e 확인에서 행동 하나씩 시키는 짧은 실행(가장 긴 것이 17초)에 붙인 값입니다. 실제 제작 단계는 그림 생성(`gen.sh`), Aseprite 왕복, 다른 모델의 보기(`--look`)를 거치므로 보통 150초를 넘깁니다.

- 실패하는 경우: agy로 04 픽셀 그림 단계를 실행함 → 150초에 agy가 턴을 멈춤 → 단계가 중간에 끝나고, 결과 줄이 없으면 「agy의 실행 결과 줄을 받지 못했습니다.」로 실패함. 결과 줄이 와서 성공으로 잡히더라도 일을 마치기 전에 끝난 실행입니다.
- Claude Code와 Codex 실행에는 앱 쪽 시간 제한이 없습니다(`runner.ts`에 실행 시간 제한 없음). agy만 짧게 끊을 이유가 없으므로 이 옵션을 빼면 됩니다. 시간 제한이 필요하면 앱의 실행기에서 세 에이전트에 같은 값으로 정해야 합니다.
- 단위 시험(`codex-agent-policy.test.ts`)은 인수에 `--print-timeout`이 있는지 보지 않으므로, 빼도 시험은 그대로입니다.

## 고치면 좋은 것

### 2. 애니메이션 실행에는 검토를 Claude에게 맡기라는 안내가 없음

`app/src/main/agents/providers/agy.ts:14-19`

`instruction`은 실행 명령에 `split.py`가 있을 때만 「06-parts 그림 검토는 split.py의 --look claude로 요청합니다」를 붙입니다. 애니메이션 RUNBOOK도 `clip.py look … --by <다른 쪽>`이라고만 적고, `cli.py:35`의 도움말은 "Claude가 실행 중이면 codex"라고 합니다. agy에게는 "다른 쪽"이 정해져 있지 않습니다. 그래서 agy가 `codex`를 고를 수 있습니다. `--by`가 `claude`와 `codex`만 받으므로 작성자가 아닌 모델이 보는 것은 지켜지지만, 설계 5-3("작성자가 agy면 목록의 첫 에이전트인 Claude가 검토")과 맞추려면, 명령에 `tools/animate/clip.py`가 있을 때도 「clip.py look은 --by claude로 요청합니다」를 붙이면 됩니다.

## 확인했지만 문제없던 것

- 권한 설정 파일(넣을 것 1, `agy.ts:27-43`)
  - 쓰기: 작업 대상 폴더(`launch.edit`)마다 `write_file(<폴더>)`.
  - 읽기: 게임 폴더 `read_file(<게임 폴더>)`. 제작(`maker/commands.ts:10`), 애니메이션(`assets/animation.ts:614`), 실험(`gym/experiments.ts:236`) 세 곳 모두 `gameDir`를 넘깁니다. 없으면 `runProblem`이 실행을 막습니다.
  - 명령: `MAKE_COMMANDS`, `ANIMATE_COMMANDS`, `GYM_COMMANDS`의 각 줄에서 끝의 ` *`만 떼어 `command(tools/agent/run python3 tools/make/status.py)` 꼴로 씁니다. 세 묶음 모두 `*`가 끝에만 있습니다.
  - MCP: 허용 도구마다 `mcp(partrig/<도구>)`.
  - `toolPermission`은 `request-review`, `allowNonWorkspaceAccess`는 `false`입니다. 규칙에 쓸 수 없는 글자(`*?[]\()`, 제어 문자)가 든 경로는 실행하지 않고 이유를 보입니다.
  - 단위 시험이 세 묶음 각각에서 설정 파일 내용 전체를 비교합니다. 공백과 한글이 든 게임 폴더 경로도 넣습니다.
- MCP(넣을 것 2): 애니메이션 실행만 임시 폴더에 `workspace/.agents/mcp_config.json`을 쓰고 `--add-dir`로 더합니다. MCP 때문에 작업 폴더(cwd)를 바꾸지 않고 저장소 그대로 둡니다. 설정 폴더는 실행이 끝나거나 시작에 실패하면 지웁니다(`runner.ts`의 `release`, `orchestrator.ts`의 `finally`).
- 실패 판단(넣을 것 3, `activity.ts`의 `agyResult`)
  - `denied_actions`가 비어 있지 않으면 종료 코드가 0이어도 실패이고, 이유는 「agy가 허용되지 않은 일(<action> …)을 하려다 멈췄습니다.」입니다. 거절된 동작은 `denied`로도 남깁니다.
  - `denied_actions`가 `null`이면 정상으로 보고, 배열이 아닌 다른 값이면 실패로 봅니다. 표본(`W19-2-agy-stream-sample.jsonl`)의 세 실행과 모양이 같습니다.
  - 결과 줄이 없으면 `requiresResult`로 실패합니다(`runner.ts`). 도구 단계의 `DONE`은 성공으로 세지 않습니다.
  - 단위 시험과 E2E가 종료 코드 0인 거절을 실패로 보이는지 확인합니다.
- init 확인(넣을 것 5의 뒷부분): 첫 이벤트가 `init`이 아니거나 `permission_mode`가 `request-review`가 아니면 `fatal`을 내고, 실행기가 프로세스를 멈춘 뒤 그 이유로 실패 처리합니다. 실패 이유를 고를 때 사용자의 「멈춤」보다 이 이유가 먼저입니다.
- 사전 점검(넣을 것 5의 앞부분): 실행 전에 같은 `--settings`와 `--add-dir`로 `agy -p /permissions`를 돌리고(8초 제한), 출력 줄이 앱 규칙과 정확히 같지 않으면 실행하지 않습니다. 이 컴퓨터의 agy 1.5.23에서 출력이 `global\tallow\t<규칙>` 꼴의 TSV인 것을 직접 확인했습니다. 따라서 `agyPermissionsMatch`의 비교 방식이 실제 출력과 맞습니다. 규칙이 하나라도 더 붙으면(시험의 `FAKE_AGY_EXTRA_RULE`) 거절하고 임시 파일을 지웁니다.
- 샌드박스(넣을 것 4): 실행 인수와 복사용 명령 어디에도 `--sandbox`가 없습니다. 단위 시험도 이것을 확인합니다.
- 모델(넣을 것 6): `agy models`의 TSV를 순서대로 읽고, 빈 값이면 「기본값」으로 둡니다. 깊이 목록(`low`~`max`)은 agy 도움말의 `--effort` 값과 같습니다.
- 복사용 명령: `agy -i`로 대화형 시작, `--settings`에 JSON을 바로 넣습니다. 도움말상 `--settings`는 JSON 글과 파일 경로를 모두 받습니다. MCP가 있으면 하위 셸에서 임시 폴더를 만들고 끝날 때 지웁니다. 경로 문제가 있으면 명령을 비워 「agy 명령 복사」 단추를 숨깁니다.
- 검토자 분리(설계 5-3): 검토자 목록 `REVIEW_AGENTS`는 `['claude', 'codex']`이고, `reviewBridge.ts`는 `by`가 둘 중 하나가 아니면 거절합니다. `skillLook.ts`는 작성자 값으로 agy를 받고, 검토자는 작성자가 아닌 첫 항목, 곧 Claude입니다. 검토 항목(`reviewModel` 등)은 선택 항목이 되었고, agy 공급자는 이를 채우지 않습니다. 검토자 쪽은 `ReviewProvider` 타입이 이 항목을 요구합니다.
- 계정: `team.json`의 `kind: "antigravity"`를 `agy`로 읽고, 표준 폴더(`~/.gemini/antigravity-cli`)인 계정만 받습니다. 계정 환경 변수는 바꾸지 않습니다.
- 설정: `defaultAgent`에 `agy`를 받고, `agyPath`, `agyModel`, `agyEffort`를 읽고 씁니다. agy 이전에 만든 모델 목록 캐시도 읽힙니다.
- 공통: 추가된 TS 줄에 `any`와 중첩 if는 없습니다.

## 리드 판단과 앱 확인 (2026-12-03, claude-b)

1, 2번 모두 고칩니다. 1번은 리드 확인에서도 같은 것을 찾았습니다. 150s는 리드의 19-2e 확인 노트(`W19-2-agy-check.md` 32줄)의 시험 조건이 실제 실행에 옮겨진 값입니다. 빼고, 인수에 `--print-timeout`이 없음을 단위 시험에 더합니다.

리드 실제 앱 확인(6051aa6b, 사본 `w19-2d-check`): 설정의 기본 에이전트에 agy, agy 계정과 남은 한도, 모델 20개, 깊이 칸이 보입니다. agy(`gemini-4-hydrogen-low`)를 고르고 스킬 「곡괭이 내려찍기」의 에이전트 탭에서 "타격 정지만 70→80ms"를 실행했습니다. 권한 사전 점검을 지나 약 55초 만에 결과 1이 도착했고(`result.json`의 `staging.hitstop` 80, 나머지 그대로, `agent.json` 상태 done), 임시 설정 폴더(`workbench-agy-*`)는 남지 않았습니다. 짧은 실행이라 150초 제한에는 걸리지 않았습니다.
