# W27-3 조사 · 할 일 상세 고정, 확정 단추 이름, Codex 승인

2026-12-04 · claude-a. 작업 폴더 `~/agent-lab/game-workbench-w13-c`, 브랜치 `app/w27-3`(main `64c626a3`). 코드는 고치지 않았습니다. 줄 번호는 이 브랜치 기준입니다.

## 요약

- **할 일 상세가 바뀐 이유:** 사용자가 줄을 누르지 않았으면 상세는 「내가 확인할 것」(`group === 'review'`) 가운데 `updatedAt`이 가장 늦은 항목을 보여 줍니다. 그래서 다른 에셋의 결과가 오면 그쪽으로 넘어갑니다. 화면에 보이던 항목을 기억해 두고 그 항목이 목록에 있는 동안 유지하면 됩니다.
- **확정 단추 이름:** 화면 머리의 확정 단추에 에셋 이름을 넣되, 할 일 상세(`Progress`를 `layout="decision"`으로 그린 것)에서만 넣습니다. 에셋 화면까지 바꾸면 단추 이름으로 찾는 시험 55곳을 고쳐야 하지만, 할 일에서만 바꾸면 `todo.spec.ts` 3곳이면 됩니다.
- **Codex:** 앱이 띄운 Codex가 사용자 Codex 설정을 그대로 읽어서 두 군데서 막혔습니다. ① `approval_policy = "never"` 때문에 partrig MCP 호출이 거절됐습니다. ② `shell_environment_policy.inherit = "core"` 때문에 앱이 넘긴 `WB_AGENT_SCOPE`가 셸 명령에 닿지 않아, `tools/agent/run`이 첫 호출부터 거절했습니다. 둘 다 `codex exec`에 `-c` 설정 두 개를 더해 고칩니다. ②는 스크래치에서 실제 Codex로 확인했습니다.

## 1. 할 일 상세가 저절로 바뀌는 것

### 지금 동작

- `TodoTab`의 `current`는 `selected`가 가리키는 항목이고, 없으면 `group === 'review'` 가운데 `updatedAt`이 가장 늦은 항목입니다(`app/src/renderer/todo/TodoTab.tsx:215–218`).
- `selected`는 사용자가 줄을 누를 때(`select`, `:225`), 결정한 뒤 다음 항목으로 갈 때(`decided`, `:257`), 다시 요청을 보낼 때(`onRequested`) 정해집니다. 할 일 탭을 처음 열면 `null`입니다(탭을 바꾸면 `TodoTab`이 다시 마운트됩니다. `App.tsx:260`).
- 상세는 `current.key`를 key로 그립니다(`MakeDecision key={current.key}`, `:357`). 그래서 `current`가 바뀌면 상세 화면과 확정 단추, 숫자 키(`data-decision-keys`, `:156`)가 함께 새 항목을 가리킵니다.
- 제작 항목의 key는 에셋 이름만으로 만들어 바뀌지 않습니다(`agentTargetKey`, `app/src/shared/agents.ts:32`). 따라서 누른 항목이 다른 항목으로 바뀌지는 않습니다.

### 왜 났는지

dogfood(`research/w27-dogfood.md` 「할 일에서 고르기」)에서 이끼 괴물 후보를 고르던 중 등불지기 결과가 도착했습니다. 줄을 눌렀다면 `selected`가 이끼 괴물의 key로 정해지고, 위처럼 그 key는 바뀌지 않으므로 상세도 바뀌지 않습니다. 그러니 상세가 바뀌는 길은 `selected`가 `null`인 경우뿐입니다. 이끼 괴물이 그때 가장 최근 결과라 기본으로 보였고, 리드는 줄을 따로 누르지 않았다고 봅니다. 등불지기 결과가 도착하자 `updatedAt`이 더 늦은 등불지기가 `current`가 되어, 상세와 확정 단추가 그쪽으로 넘어갔습니다. 앱에서 재현하지는 않았고 코드 경로로 확인했습니다.

### 고치는 방법

**제안(가장 작음):** 화면에 보이던 항목을 따로 기억합니다.

```ts
const shown = useRef<string | null>(null)
const current = items.find((i) => i.key === selected) ?? items.find((i) => i.key === shown.current) ?? newestReview(items)
useEffect(() => { shown.current = current?.key ?? null }) // 렌더마다: 이번에 보인 항목을 다음 렌더가 씁니다
```

처음 열 때는 `shown`이 비어 있어 지금처럼 가장 최근 항목이 보이고, 그다음부터 그 항목이 기억됩니다. 렌더 중에는 지난 렌더가 남긴 값을 읽기만 하고, 쓰는 것은 effect에서 합니다.

- 사용자가 고른 `selected`가 목록에 있으면 그것이 먼저입니다. 지금처럼 「다시 요청」한 항목은 에이전트가 일하는 동안 「내가 확인할 것」에서 빠졌다가 결과가 오면 돌아오는데, 그때 다시 그 항목이 열립니다(`todo.spec.ts:549`, `codex-final-progress.test.ts:198`이 지키는 동작).
- 고른 항목이 없거나 목록에 없으면, 바로 전에 보이던 항목이 목록에 있는 한 그대로 둡니다.
- 둘 다 없을 때만(보이던 항목이 결정돼 빠짐 등) 지금처럼 가장 최근 항목으로 갑니다.

**대안:** `selected`가 `null`일 때 effect로 보이는 항목을 `selected`에 넣습니다. 하지만 `selected`가 「사용자가 고른 것」과 「저절로 보인 것」을 함께 뜻하게 됩니다. 고른 항목이 잠시 빠지면 그동안 대신 보인 항목이 effect로 `selected`에 들어가므로, 고른 항목이 돌아와도 열리지 않습니다. 「다시 요청한 항목으로 돌아오기」가 깨집니다. 그래서 제안 쪽을 권합니다.

### 화면과 손수정

- 상세가 바뀌지 않으니 화면이 움직이는 일이 줄어듭니다.
- 할 일 목록 줄의 `aria-current`도 같은 `current`를 쓰므로 목록과 상세가 어긋나지 않습니다.

## 2. 확정, 고르기 단추에 이름

### 지금 동작

- 확정 단추는 화면 머리의 `primary` 자리에 있고, 글은 `confirmLabel`입니다: 「확정」, 「확정하고 이어서 실행」, 「확정하고 게임에 넣기」, 「확정하고 등록」(`app/src/renderer/assets/maker/Progress.tsx:892–894`, 단추 `:979`).
- 디자인 후보는 카드마다 「후보 1로 진행」(숫자 키 1)이고, 누르면 바로 고른 것이 저장됩니다(`progress/CandidateReview.tsx:34–48`).
- 화면 머리는 높이 72px 한 줄이고, 단추 묶음은 `flex: none`이라 줄어들지 않습니다. 대신 제목과 상태 한 줄이 줄어듭니다(`ui/layout.css:5,18`). 그래서 단추에 긴 이름을 넣으면 제목과 상태가 잘립니다.
- 할 일 상세는 `Progress`를 `layout="decision"`으로 그립니다(`todo/TodoTab.tsx:490`).

### 고치는 방법

**제안:** `layout === 'decision'`일 때만 이름을 넣습니다.

- 확정: 「이끼 괴물 확정」, 「이끼 괴물 확정하고 이어서 실행」. 이름은 단추 안 `<span>`에 `max-width`(예: 10em), `overflow: hidden`, `text-overflow: ellipsis`, `white-space: nowrap`을 주고, 단추 `title`에 전체 이름을 적습니다. 한 항목을 보는 동안 단추 글은 바뀌지 않으므로 그 화면 안에서는 자리가 움직이지 않습니다. 항목을 바꾸면 화면 머리 전체가 바뀌므로 단추 폭이 달라져도 됩니다.
- 고르기: 「후보 1로 진행」 카드 단추는 그대로 두고, 할 일에서는 후보 줄 위에 「이끼 괴물 디자인 후보」를 한 줄로 적습니다. 카드 단추에 이름까지 넣으면 1100px 창에서 세 칸 카드의 단추가 두 줄로 접힙니다.

에셋 화면에서는 머리 제목이 그 에셋 하나뿐이고 상세가 저절로 바뀌지 않아 이름을 넣지 않습니다. `app/tests`에서 `rg`로 확정 단추 이름(`name: '확정'`, `'확정하고 이어서 실행'`, `'확정하고 게임에 넣기'`, `'확정하고 등록'`)과 「로 진행」을 찾으면 55곳입니다. `todo.spec.ts` 3곳을 빼면 모두 에셋 화면을 쓰는 시험(`maker.spec.ts` 37곳, `maker-preview.spec.ts` 9곳, `maker-wall.spec.ts` 4곳 등)이라 그대로 둡니다. 할 일 상세를 그리는 단위 시험이 확정 단추 글을 보면 그 시험도 고칩니다.

**대안:** 모든 화면에서 이름을 넣습니다. 시험 55곳을 정규식으로 바꿔야 하고, 얻는 것은 적습니다.

## 3. Codex의 MCP 승인과 셸 환경

### 지금 동작

- 애니메이션 실행은 partrig MCP를 `mcp_servers.partrig={command,args,env}`로 넘깁니다(`codexMcp`, `app/src/main/agents/launch.ts:35–39`, MCP 정의 `app/src/main/assets/animation.ts:784–789`). 승인 설정과 도구 목록은 넘기지 않습니다. Claude Code에는 `ANIM_MCP_TOOLS` 여덟 개만 허용합니다(`claudeRules`, `launch.ts:127–132`).
- `codexArgs`는 `exec`, 모델, MCP, `-s workspace-write`, `-C`, `--add-dir`, 지시문 순서이고, `codexRunArgs`는 여기에 `--json --skip-git-repo-check`를 더합니다(`launch.ts:102,105`). 앱 실행은 `codexRunArgs`(`providers/codex.ts:17`)를 쓰고, 사람이 복사하는 명령은 `codexArgs`(`codexCommand`, `launch.ts:134`)를 씁니다.
- 앱은 `WB_AGENT_SCOPE`를 Codex 프로세스의 env로 넣습니다(`orchestrator.ts:161`, `agentScopeEnv` `launch.ts:59`). `tools/agent/run`은 이 값이 없으면 거절합니다(`tools/agent/run:39–41`).
- Codex 리뷰 실행(`buildReviewArgs`, `providers/codex.ts:20`)은 MCP를 쓰지 않고 셸도 거의 쓰지 않습니다.

### 왜 났는지

조사 지시(`brief-w27-research.md` 27-3)는 MCP 승인 거절이 먼저이고 「WB_AGENT_SCOPE 없음」이 뒤라고 적었습니다. 실행 기록 `agent-runs/a56d8f31c0151cc4/20261204115737828-dd6a8f1d/`의 `activity.log`를 보면 순서가 반대입니다.

1. 11:57:48 `tools/agent/run python3 tools/animate/clip.py start …` → 「WB_AGENT_SCOPE 없음」으로 거절.
2. 11:57:52 Codex가 `tools/agent/run` 없이 `clip.py start`를 다시 부름. 범위 검사는 `tools/agent/run`만 하므로, Codex 샌드박스(`workspace-write`)가 허용하는 한 그대로 실행됩니다.
3. 11:58:04 `partrig.anim_read` → `MCP tool call requires approval, but approval policy is never`.
4. 11:58:14 `clip.py fail …`을 부르고 종료 코드 0으로 끝남. 앱이 `run.json`의 `blockedReason`과 화면에 적은 막힌 이유는 1의 문장.

원인은 앱이 띄우는 Codex가 사용자 설정을 읽는 데 있습니다. `~/.codex/config.toml`과 `~/.codex-b/config.toml`에 다음이 있습니다.

- `approval_policy = "never"`(15줄): MCP 도구는 승인이 필요하다고 보는데 승인할 수 없어 거절합니다.
- `[shell_environment_policy] inherit = "core"`(163–164줄): 셸 명령에는 HOME, PATH 같은 기본 변수만 넘어가고 `WB_AGENT_SCOPE`는 빠집니다.

②는 스크래치에서 확인했습니다. 프로세스 env의 `WB_FROM_PROCESS`와 `-c 'shell_environment_policy.set.WB_FROM_SET="from-set"'`을 함께 주고 `printenv`를 시키자, `from-set`만 나왔습니다(codex-cli 0.172.0, `CODEX_HOME=~/.codex-b`).

### 고치는 방법

**제안:** `codexRunArgs`에 `-c` 두 개를 더합니다.

```ts
// launch.ts codexMcp: 승인 모드와 허용 도구
`mcp_servers.${name}={command=…,args=[…],env={…},default_tools_approval_mode="approve",enabled_tools=[${tools.map((t) => JSON.stringify(t)).join(',')}]}`
// codexRunArgs: 셸 명령에 범위 넣기
'-c', `shell_environment_policy.set.WB_AGENT_SCOPE=${JSON.stringify(agentScopeEnv(l).WB_AGENT_SCOPE)}`
```

- 승인 모드는 리드가 dogfood 때 `codex exec`로 `anim_read` 통과를 확인한 설정입니다(조사 지시 27-3). 모든 partrig 도구를 승인 없이 열면 Claude Code보다 넓어지므로, `enabled_tools`로 Claude Code와 같은 여덟 도구(`ANIM_MCP_TOOLS`: `anim_read`, `anim_patch` 등 `animation.ts:781`)만 엽니다. 두 키가 Codex 0.172 바이너리 안에 있는 것만 확인했고, `enabled_tools`의 실제 동작은 확인하지 않았습니다. 구현 때 실제 실행으로 확인합니다. 안 되면 partrig 도구 전체가 열리지만, partrig는 `PARTRIG_ROOT`로 이 요청 폴더 안만 다루므로 그대로 둘지 계획에서 정해 주세요.
- 승인 모드는 `codexMcp`에 두므로 복사 명령(`codexArgs`)에도 들어갑니다. 복사 명령은 사람이 직접 돌리는 것이라 같아도 됩니다.
- 범위 변수는 `codexRunArgs`에만 넣습니다. 복사 명령은 사람 터미널에서 돌고, `tools/agent/run`은 그때 「터미널에서는 도구를 직접 실행하세요」로 안내하는 것이 지금 설계입니다.
- `inherit = "core"`는 사용자 설정이라 앱이 덮지 않고, 필요한 변수만 `set`으로 더합니다.
- 리뷰 실행은 바꾸지 않습니다.

### 막힌 이유로 진짜 이유 보이기

- 막힘 후보는 에이전트 출력 한 줄을 「이것 때문에 더 못 간다」로 본 것입니다. `activity.ts`의 줄 해석이 정하고, 실행이 끝났을 때 단계가 나아가지 않았으면 실행기가 마지막 후보를 막힌 이유로 씁니다(`runner.ts:544`, 결정 `:380–382`).
- MCP 도구 실패는 `mcpWarning`(`activity.ts`의 MCP 오류 해석)이 「unknown tool」, 「permission denied」, 「unavailable/not found」일 때만 막힘 후보로 봅니다(`activity.ts:154–162`). 「requires approval」은 주의로만 남아서, 막힘은 1의 「WB_AGENT_SCOPE 없음」이 됐습니다.
- **작게 됩니다:** `mcpWarning`의 정규식에 `requires approval`을 더하면 3이 마지막 후보가 되어 막힌 이유로 나옵니다. 위 환경 수정으로 1이 사라지면 3이 유일한 후보가 됩니다. 글은 지금처럼 `partrig.anim_read: MCP tool call requires approval…`(영어)로 나옵니다. 「partrig 도구 사용이 승인되지 않아 멈췄습니다」 같은 한국어로 바꿀지는 계획에서 정합니다.

## 4. 화면이 움직이면 안 되는 곳, 지킬 것

- 할 일: 결과가 도착해도 상세, 확정 단추, 숫자 키가 보던 항목에 남아야 합니다. 목록 줄 순서는 지금처럼 바뀌어도 됩니다.
- 확정 단추: 한 항목을 보는 동안 글과 폭이 바뀌지 않아야 합니다. 이름이 길면 말줄임으로 자릅니다.
- 손수정과 확정한 결과: 이번 변경은 무엇을 확정하는지는 바꾸지 않고 어느 항목을 보여 주는지만 바꿉니다. Codex 변경은 partrig의 `anim_*`로 손질하는 길을 여는 것이라, 기존 RUNBOOK 규칙(손수정 보존, `clip.py` 경로)이 그대로 적용됩니다.

## 5. 시험 계획

- **단위**
  - `TodoTab`: 항목 A만 있을 때 A를 보여 주고, `updatedAt`이 더 늦은 B가 오면 여전히 A인지 봅니다. A가 빠지면 B로 갑니다. 고른 항목이 빠졌다 돌아오면 그 항목으로 돌아가는지도 봅니다(`codex-final-progress.test.ts:198` 옆).
  - 확정 단추: `layout="decision"`일 때 이름이 들어가고 에셋 화면에서는 들어가지 않는지 봅니다(`maker-review-screens.test.ts`).
  - `agent-launch.test.ts:88` 옆: `codexRunArgs`에 `default_tools_approval_mode="approve"`, `enabled_tools=[…]`, `shell_environment_policy.set.WB_AGENT_SCOPE=…`가 들어가고, `codexCommand`에는 범위 변수가 없는지 봅니다.
  - `agent-activity.test.ts`: Codex `mcp_tool_call` 실패의 `requires approval`이 막힘 후보가 되는지 봅니다.
- **E2E**
  - `todo.spec.ts`: 제작 항목 둘을 만들고 하나를 보는 동안 다른 쪽 `status.json`을 갱신한 뒤, 제목과 확정 단추 이름이 그대로인지 봅니다. 확정 단추 이름을 쓰는 세 곳을 고칩니다.
- **실제 에이전트(선택, `WB_REAL_AGENTS`)**
  - `agent-runner-real.test.ts:104` 옆에서, Codex가 `tools/agent/run`으로 이 실행의 폴더에 도구를 돌릴 수 있는지 봅니다. 사용자 설정이 `inherit = "core"`인 계정으로 돌려야 의미가 있습니다.
- **Python:** 바꿀 것 없음.

## 6. 이번에 하지 않을 것

- Codex가 막혔을 때 「실행할 에이전트를 Claude Code로 바꾸세요」라고 화면이 안내하는 것(`w27-dogfood.md` 「동작 손질」 줄). 승인과 환경을 고치면 그 상황 자체가 줄어듭니다.
- Codex가 `tools/agent/run` 없이 도구를 다시 부르는 것(3절 실행 순서 2). 범위가 넘어가면 첫 호출이 성공하므로 그 시도가 줄어듭니다. 지시문을 바꾸지는 않습니다.
- 모든 화면의 확정 단추에 이름 넣기.
- 막힘 후보를 「첫 막힘」으로 바꾸는 것. 이번 기록에서는 마지막 후보 규칙으로도 진짜 이유가 나오도록 정규식만 고칩니다.
- `followups.md`로: 할 일 탭을 나갔다 오면 상세가 가장 최근 항목으로 다시 열리는 것(`TodoTab`이 다시 마운트됨). 이번 증상은 할 일 안에서 고르던 중에 났으므로 여기에 해당하지 않습니다.
