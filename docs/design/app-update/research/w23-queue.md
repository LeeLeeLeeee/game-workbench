# W23 조사: 동작 목록의 「멈춤」 글과 「대기 중인 요청 모두 실행」

- 동작 목록의 줄 글은 `AssetsTab.tsx:313` `jobState`가 만듭니다. 「멈춤」은 내 차례, 작업 중, 고친 뒤 검사 전이 아닌 요청에 모두 붙는 나머지 값입니다. 그래서 실행한 적 없음, 대기열에서 기다림, 새 요청으로 대체됨, 실패, 응답 없음을 한 말로 부릅니다.
- 대체됨은 이미 `superseded` 값으로 구별됩니다. 실행한 적 없음과 대기는 화면이 받는 값(`AnimationView`)에 없고 main에만 있습니다. 같은 요청을 「할 일」 탭은 「실행 기다림」으로 부릅니다.
- 동시 3건 대기열은 오케스트레이터에 하나 있고 제작, 애니메이션, 실험이 함께 씁니다. 하지만 자동 실행 전용이라 자동 실행을 끄면 비워지고, 손으로 누른 「실행」은 3건 제한을 받지 않습니다. 그래서 「모두 실행」은 대기열에 넣기만 해서는 안 되고, 손으로 넣은 항목을 자동 항목과 구별해 꺼짐에서도 남겨야 합니다.
- **[제안]** 단추는 에셋 동작 목록의 「새 동작」 묶음 머리에 둡니다. 대상은 그 에셋의 요청 중 「할 일」에서 「실행 기다림」인 것입니다.

## 1. 지금 줄 글이 만들어지는 곳

줄 끝 글은 `jobState(j)`(`AssetsTab.tsx:313-318`)가 `word · more`로 만들고, 「최신 요청 · 」 앞말만 `AssetsTab.tsx:706`이 붙입니다.

조건 열은 모두 `AnimationView` 필드입니다 (`shared/animation.ts:259-293`, main `animation.ts:798-852` `jobState`가 채움).

| 화면 글 | 조건 (`AnimationView` 값) | 실제 상태 |
|---|---|---|
| 내 차례 · 초안 | `state==='review' && !stale && facts.verdict==='draft'` (`:314`, `:316`) | 결과 도착, 에이전트가 초안이라고 표시 |
| 내 차례 | `state==='review' && !stale` | 결과 도착 |
| 에이전트 작업 중 | `running` (main `animation.ts:912`: 앱 실행이 도는 중이거나, `status.json`이 working이고 20분 안에 갱신됨) | 작업 중 |
| 고친 뒤 검사 전 | `state==='edited' && !stale` | 손수정 뒤 다시 검사 전 |
| 멈춤 · 이전 요청 | `superseded` (`animation.ts:844-846`: `superseded.json`이 있으면 `stale=true`, `superseded=true`) | 다시 요청으로 대체됨. `retryAnimation`이 새 요청을 만들 때마다 옛 요청에 씀 (`animation.ts:1485`) |
| 멈춤 · 옛 그림 기준 | `stale && !superseded` (`animation.ts:803`: 기준 그림, 레이아웃, 팔레트 해시가 요청 때와 다름) | 기준이 바뀌어 다시 요청해야 함 |
| 멈춤 · 실패 | `state==='failed'` | 에이전트 실패, 도구 실패, 상태 파일 손상 |
| 멈춤 · 실행 전 | `state==='requested' && !running` | 실행한 적 없음, 대기열에서 기다림, `status.json`을 쓰기 전에 멈추거나 실패한 실행을 모두 포함 |
| 멈춤 | `state==='working' && !running` | 에이전트가 끝났는데 working으로 남음, 또는 20분 동안 갱신 없음 (`animation.ts:819-822`) |
| 최신 요청 · (위 표의 글 하나) | `!superseded`이고, 목록에 `superseded`이면서 id가 이 요청의 `spec.parent`인 요청이 있음 | 다시 요청으로 만든 새 요청 |

같은 상태가 보이는 다른 자리는 세 곳입니다.

- 요청을 열면 화면 머리 상태 줄도 `jobState(job)`를 씁니다 (`AssetsTab.tsx:727`). 다만 `stale`이면 `AnimationPanel.tsx:635`가 `{ word: '멈춤', rest: '이전 요청' | '옛 그림 기준' }`으로 덮어씁니다.
- 줄에 마우스를 올리면 보이는 title은 main의 `label`입니다 (`AssetsTab.tsx:703`). `animation.ts:900-903`이 `requested`를 앱 실행과 상관없이 「멈춤 · 실행 전」으로 둡니다. `label`을 쓰는 곳은 이 title뿐입니다.
- 방향 요약 줄은 `directionJobState`(`AssetsTab.tsx:320-326`)가 따로 만듭니다: 만드는 중, 요청 멈춤, 확인 대기, 다시 검사 대기, 실행 대기.

구별할 값이 이미 있는지는 상태마다 다릅니다.

- **대체됨**: 있습니다. `superseded` (`shared/animation.ts:280`).
- **실행한 적 없음, 대기, 사용자가 멈춤, 실행 실패**: 화면 값에는 없습니다. main에는 있습니다. `animationView`는 요청마다 `run`(앱이 띄운 마지막 실행)을 받고(`animation.ts:894`), 그 `run.state`가 `stopped`면 사용자가 멈춘 것, `failed`면 실행 실패입니다(`shared/agents.ts:36`, `:245-249`). `assets/ipc.ts:45-50` `animationNotice`는 이미 `agents.waiting`을 읽지만 `message` 글만 바꿉니다.
- 「할 일」 탭은 이 값으로 셋을 나눕니다 (`animationTarget.ts:62-65`). 대기열에 있으면 「에이전트가 작업 중」 묶음에 넣고 할 일 항목의 기존 `queued` 값(`shared/todo.ts:36`)을 달고, 실행 기록이 없으면 「실행 기다림」, 그 밖은 「멈춘 것」에 둡니다. 대체된 요청은 할 일에 아예 나오지 않습니다 (`:46`).

## 2. 같은 상태를 부르는 말과 고친 글

같은 「저장했지만 아직 안 돈 요청」을 화면마다 다르게 부릅니다.

- 할 일: 묶음 이름 「실행 기다림」 (`shared/todo.ts:15`), 칩 글 (`TodoTab.tsx:77`), 대기열 칩 「대기 n번째」 (`TodoTab.tsx:82`). 할 일에서 연 애니메이션 확인 화면 머리도 할 일 말을 씁니다 (`TodoTab.tsx:491` `itemStatus`). 그래서 같은 요청의 머리 상태 줄이 할 일에서는 「실행 기다림 · 실행 전입니다 · 실행하세요」(묶음 이름 · 할 일 글), 에셋에서는 「멈춤 · 실행 전 · 요청을 저장했습니다. …」로 보입니다.
- 에셋 첫 화면 카드: 「실행 기다림」, 대기열은 「대기」 (`shared/overview.ts:12-18`).
- 제작 단계: 「실행 기다림」에 보조 글 「실행 전」 (`maker/stages.ts:34`, `:46`). 대기열은 「차례를 기다리는 중입니다」 (`stages.ts:225`).
- 방향 요약 줄: 「실행 대기」 (`AssetsTab.tsx:325`).
- 그 밖: 「요청 저장됨 · 아직 실행 안 함」 (`AgentHandoff.tsx:159`), 「아직 실행 안 함」 (`experiments.ts:135`), 「실행 전」 (`experimentStatus.ts:46`). 전투 잇기 화면 머리의 「멈춤 · 다음: 실행 · 실행 전」은 이미 followups에 있습니다 (`docs/design/app-update/followups.md:219`).

**[제안]** 동작 목록 줄 글 (`jobState`)을 이렇게 바꿉니다. 할 일 말에 맞춘 것입니다. 「마지막 실행」은 아래에서 더할 `lastRun`, 「대기열」은 `queued`입니다.

| 조건 | 지금 | 바꿀 글 |
|---|---|---|
| `requested`, 대기열에 있음 | 멈춤 · 실행 전 | 대기 n번째 (n = `queued + 1`, 할 일 `TodoTab.tsx:82`와 같음) |
| `requested`, 앱 실행 기록 없음 | 멈춤 · 실행 전 | 실행 기다림 |
| `requested`, 마지막 실행이 `stopped` | 멈춤 · 실행 전 | 멈춤 (사용자가 멈췄으니 이 말이 맞음. 이유는 title의 `message`와 할 일에 있음) |
| `requested`, 마지막 실행이 `failed` | 멈춤 · 실행 전 | 멈춤 · 실행 실패 |
| `superseded` | 멈춤 · 이전 요청 | 이전 요청 |
| 옛 그림 기준, 실패, `working`인데 응답 없음 | 그대로 | 그대로 (할 일도 「멈춘 것」, `animationTarget.ts:56-61`) |

- 「최신 요청 · 」 앞말은 그대로 둡니다. 「최신 요청 · 실행 기다림」처럼 읽힙니다.
- 화면 머리: `AnimationPanel.tsx:635`의 대체된 요청은 `{ word: '이전 요청', rest: '최신 요청에서 이어서 진행' }`으로 바꿉니다. 줄 title은 main `label`(`animation.ts:903`) 대신 `jobState(j)`를 쓰게 합니다. 그러면 줄 글과 title이 한 곳에서 나옵니다.
- 방향 요약 줄: 「실행 대기」를 「실행 기다림」으로, 대기열이면 「대기」로 바꿉니다.
- 값 추가: `AnimationView`에 `queued?: number`(대기열 자리, 0부터)와 `lastRun?: AgentRunState`를 더합니다. `lastRun`은 `animationView`에서 `run?.state`로, `queued`는 `animationNotice`에서 기존 `agents.queuedOf(target)`(`orchestrator.ts:186-190`)로 채웁니다. 대기열이 바뀌면 오케스트레이터가 `scope: 'maker'` 변경 알림을 보내고(`orchestrator.ts:84`), `useAnimationJobs`가 그 알림에 목록을 다시 읽으므로(`AnimationPanel.tsx:44`) 새 갱신 경로는 필요 없습니다.
- 대안: 화면이 `TodoContext`(`App.tsx:245`)에서 같은 요청의 할 일 항목을 찾아 그 묶음 이름을 쓰면 할 일과 글이 저절로 같아집니다. 대신 두 목록을 서로 다른 때 읽으므로 잠깐 어긋날 수 있어, 위의 값 추가를 권합니다.
- 깨지는 시험: `animation.spec.ts:158`(머리 줄에 「실행 전」이 있는지 확인)과 `:1761`(「위 실행 대기」)을 고칩니다. `:1550`의 「이전 요청」 확인은 그대로 통과합니다.

## 3. 실행 경로와 대기열

요청 하나를 저장하고 실행하는 흐름은 이렇습니다.

1. 저장: `animationCreate` IPC가 `createAnimation` 뒤 `continueAfterDecision`을 부릅니다 (`assets/ipc.ts:57-63`). 자동 실행이 꺼져 있으면 `{ state: 'off' }`를 돌려주고 아무것도 하지 않습니다 (`orchestrator.ts:249`).
2. 「실행」: 요청 화면 머리의 주 버튼(`AnimationPanel.tsx:737`)이 `useStartRun`(`AgentHandoff.tsx:69`)으로 `window.wb.agentRunStart(target, agent)`를 부릅니다. main은 `agents/ipc.ts:14`에서 `orchestrator.start`로 넘깁니다.
3. `start`(`orchestrator.ts:342-346`)는 대상이 대기열에 있으면 빼고 곧바로 `startAgent`를 부릅니다. 실행 중인 수는 세지 않습니다.
4. `startAgent`(`:119-165`)는 실행 명령을 만들고(`animationRunLaunch`는 대체된 요청이나 등록한 요청을 거절, `animation.ts:785-786`), 실행 파일을 찾아 `runner.start`로 띄웁니다. 같은 대상이 이미 돌면 runner가 거절합니다 (`runner.ts:487-488`).

대기열은 오케스트레이터의 `queue` 배열 하나입니다 (`orchestrator.ts:183`).

- 제한: `busy()`(실행 중 + 시작 중, `:184`)가 `AUTO_RUN_LIMIT = 3`(`shared/agents.ts:192`)보다 작을 때만 꺼내 시작합니다. 주석은 「실행 pressed by hand is not held back」입니다 (`:188-191`). 손 실행은 이 제한을 받지 않지만 `busy()`에는 세어지므로, 손 실행이 많으면 자동 실행이 그만큼 기다립니다.
- 넣는 곳은 `continueAfterDecision` 하나입니다 (`:259-262`). 꺼내는 곳은 `drainQueue`(`:222-236`)이고, 실행이 끝날 때마다 `runEnded`가 부릅니다 (`:316`).
- 자동 실행이 꺼져 있으면 `drainQueue`가 대기열을 통째로 버리고(`:226-228`), 설정에서 끄는 순간에도 버립니다(`:368`). `startAgent`도 꺼짐이면 시작하지 않습니다(`:143`, `:150`). 시작 실패 기록(`keepAutoFailure`)도 꺼짐이면 남기지 않습니다(`:176`).
- 제작, 애니메이션, 실험이 같은 대기열을 씁니다. 대상 종류는 `shared/agents.ts:27-30`이고, 넣는 곳은 `maker/ipc.ts:242`, `:385`, `:491`, `gym/ipc.ts:114`, `:169`, `:229`, `assets/ipc.ts:61`입니다.
- 대기 표시는 이미 있습니다: 할 일의 「대기 n번째」(`animationTarget.ts:63`, `maker/agentTarget.ts:176-178`), 상단의 「대기 n건」(`App.tsx:189`, `:218`), 제작과 스킬 화면의 대기 문장(`Progress.tsx:355-358`, `RefinePanel.tsx:271`).

그래서 「모두 실행」은 지금 대기열에 넣기만 하면 되지 않습니다. 자동 실행이 꺼진 상태에서 넣으면 다음 `drainQueue`가 바로 버립니다. 그렇다고 `agentRunStart`를 n번 부르면 3건 제한 없이 한꺼번에 뜹니다.

**[제안]** 오케스트레이터에 `enqueue(targets)`(이름은 구현자가 정함)를 더합니다.

- 대기열 항목에 손으로 넣었다는 표시(`manual`)를 둡니다. `drainQueue`와 `dropQueue`는 자동 항목만 버립니다. `startAgent`의 `wanted` 인자(시작 직전에 자동 실행이 아직 켜져 있는지 다시 묻는 함수)는 손 항목에서 늘 참으로 둡니다. 손 항목과 자동 항목은 넣은 순서대로 한 줄에 서고, 꺼낼 때는 둘 다 기본 에이전트(`settings.defaultAgent`)를 씁니다.
- 이미 돌거나, 시작 중이거나, 대기열에 있는 대상은 건너뜁니다. 넣은 뒤 `drainQueue`를 한 번 부릅니다.
- 늦게 시작한 항목이 실패하면 돌려줄 화면이 없습니다. `keepAutoFailure`는 자동 실행이 꺼져 있으면 기록하지 않으므로, 손 항목은 `runner.recordFailure`로 직접 남깁니다. 그러면 할 일의 「멈춘 것」과 1절의 「멈춤 · 실행 실패」에 이유가 보입니다.
- main이 누른 순간의 할 일 목록(`todoOf`, `orchestrator.ts:273`)으로 대상을 다시 거릅니다. 화면이 들고 있던 목록을 그대로 믿지 않기 위해서입니다.
- IPC 하나를 더합니다. 기존 `agentRunStart`가 있는 `shared/ipc.ts:193`, `contracts/api.ts:352`, `preload/index.ts:239`, `agents/ipc.ts:14` 옆에 둡니다. `AUTO_RUN_LIMIT` 주석도 고칩니다.
- 단위 시험은 `tests/unit/agent-queue.test.ts`에 더합니다. 자동 실행이 꺼진 상태에서 손으로 넣은 5건이 3건만 시작하는지, 설정을 바꿔도 손 항목이 남는지 확인합니다.

이어서 볼 점이 하나 있습니다. 요청 화면은 대기 중에도 「실행」을 주 버튼으로 보입니다(`AnimationPanel.tsx:621`의 `runInHead`). 누르면 대기열에서 빠져 3건을 넘어 바로 시작합니다. 제작과 스킬 화면은 대기 중에 「실행」 대신 대기 취소를 둡니다(`Progress.tsx:355`, `RefinePanel.tsx:100`). **[제안]** 손 대기가 생기면 「모두 실행」으로 넣은 요청을 열 때마다 이 문제가 드러나므로, 이번에 함께 대기 중에는 「실행」 대신 대기 취소를 둡니다.

## 4. 단추 자리

| 자리 | 좋은 점 | 나쁜 점 |
|---|---|---|
| 에셋 동작 목록 「새 동작」 묶음 머리 (`AssetsTab.tsx:700-701`) | 요청을 만든 화면에서 바로 누름. 「빠진 방향 모두 요청」 다음 동작으로 이어짐. 눌러도 줄은 움직이지 않고 줄 끝 글만 바뀜 | 한 에셋의 애니메이션만 대상. 제작, 실험은 못 돌림 |
| 할 일 「실행 기다림」 묶음 머리 (`TodoTab.tsx:303-307`) | 게임 전체, 모든 종류. 묶음 머리의 수가 곧 대상 수 | 에셋 화면에서 떠나야 함. 누르면 항목이 모두 다른 묶음으로 옮겨 가 목록이 크게 바뀜 |
| 상단 「에이전트 n건 작업 중」 옆 (`App.tsx:215-220`) | 어느 화면에서나 보임 | 이 글은 상태 표시(`role="status"`)라 단추가 섞임. 실행 기다림은 지금 세지 않음. 글 폭이 바뀌면 오른쪽 게임 고르기와 단추가 밀림. 무엇이 돌지 보이지 않음 |

**[제안]** 「새 동작」 묶음 머리를 추천합니다. 할 일 머리는 같은 IPC로 나중에 더할 수 있습니다.

- 세는 기준: 할 일의 「실행 기다림」에 드는 이 에셋의 애니메이션 요청입니다. 곧 `state==='requested'`, 기준 그림 그대로, 대체되지 않음, 앱 실행 기록 없음, 대기열 밖입니다 (`animationTarget.ts:46`, `:56`, `:64`). 화면에서는 2절에서 더한 값으로 `state==='requested' && !stale && !running && lastRun === undefined && queued === undefined`를 셉니다. 멈춘 실행과 실패는 넣지 않습니다. 사용자가 이유를 보고 하나씩 다시 실행하거나 다시 요청할 일이기 때문입니다.
- 보이는 조건: 2건 이상입니다. 「빠진 방향 모두 요청」과 같은 기준이고(`AssetsTab.tsx:77`), 1건이면 그 요청의 「실행」으로 충분합니다. 자동 실행 설정과 상관없이 수로만 정합니다.
- 글과 확인 창: 「실행 기다림 n건 모두 실행」. 누르면 `DirectionBatch`(`AssetsTab.tsx:45-102`)처럼 확인 창을 열고, 창을 열 때 대상을 고정합니다. 창에는 요청 이름과 「에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.」(`AssetsTab.tsx:92`)를 둡니다.

## 5. 화면 규칙

- 상태는 줄 끝 글(`as-row-meta`, `AssetsTab.tsx:704-707`)로만 보입니다. 「대기 2번째」처럼 글자로 쓰고, 테두리나 줄무늬를 더하지 않습니다.
- 「새 동작」 머리(`.as-list-head`, `asset-sheet.css:9-10`)는 지금 12px 글 한 줄이라 단추가 들어오면 높이가 늘어 아래 줄이 밀립니다. **[제안]** 묶음 머리의 높이를 단추 높이로 고정합니다. 「빠진 방향 모두 요청」 칸과 같은 34px(`asset-sheet.css:19`)에 `align-items: center`를 줍니다. 「보이는 조건」이 거짓(2건 미만)일 때도 단추를 빼지 않고 `visibility: hidden`(`animation.css:28` `.animation-slot-hidden`과 같은 방식)으로 자리를 남깁니다.
- 보낸 뒤 목록을 다시 읽으면 대상 요청이 「대기 n번째」나 「에이전트 작업 중」이 되어 수가 줄고, 단추는 숨지만 자리는 남습니다. 확인 창 대상은 고정한 목록이라 보내는 도중 바뀌지 않습니다(`AssetsTab.tsx:80`의 `sending ? requests.length : count`와 같은 방식).
- 실행 중에도 줄 수와 순서(만든 때 최신순, `animation.ts:959`)와 줄 높이(32px, `asset-sheet.css:11`)는 그대로입니다. 바뀌는 것은 줄 끝 글뿐이고, 글이 길어지면 이름 칸(`as-row-name`)이 줄어듭니다. 세로로는 밀리지 않습니다.
- 결과 줄은 따로 두지 않아도 됩니다. 시작한 것은 줄 끝 글과 상단 「대기 n건」에, 실패는 「멈춤 · 실행 실패」와 할 일에 남습니다. IPC가 바로 거절한 경우(대상 없음 등)만 확인 창 안에 한 줄로 보입니다.
