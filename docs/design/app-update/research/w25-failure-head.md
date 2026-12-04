# 25-3 실패한 실행의 이유를 에셋 화면 머리에도

조사 기준은 main `7d22b92a`입니다. 제작은 이미 읽어 온 실행 이유를 상세 머리에도 쓰고, 동작은 이미 완성된 안내를 할 일에서 한 번만 쓰는 것이 가장 작습니다. 실험에서도 첫 실행이 상태 파일을 쓰기 전에 끝나면 같은 어긋남이 생깁니다. [넘겨 둔 두 건](../followups.md#L272)과 [24-1 리뷰](../reviews/W24-1-final.md#L12)를 따라 코드를 읽었습니다.

## 어디에서 글을 만드는가

| 화면 | 할 일 | 상세 머리 |
|---|---|---|
| 제작 | `makeEntry`가 현재 결정에 맞는 실행 기록을 `runSinceDecision`으로 고릅니다. 파일·등록 문제, 단계 실패·검토, 실행·대기를 먼저 처리합니다. 남은 경우 `runReason`과 `stageTask`로 이유와 다음 행동을 붙입니다. 단계 기록을 쓰기 전에 첫 실행이 끝나면 단계는 여전히 `before_run`이지만 할 일은 `stopped`입니다. [`agentTarget.ts:79–124`](../../../../app/src/main/maker/agentTarget.ts#L79), [`:156–193`](../../../../app/src/main/maker/agentTarget.ts#L156), [`stages.ts:170–187`](../../../../app/src/shared/maker/stages.ts#L170) | 에셋 한 장과 할 일에서 고른 제작 항목 모두 `Progress`를 엽니다. `Progress`도 실행 기록과 결정을 읽어 `stageTask`를 부르지만, 그 기록을 머리 글에는 시작 실패 여부로만 씁니다. 보통 실패는 `STAGE_STATES.before_run`의 「실행 기다림」과 기존 다음 행동이 그대로 나옵니다. [`AssetPage.tsx:118`](../../../../app/src/renderer/assets/home/AssetPage.tsx#L118), [`TodoTab.tsx:490–493`](../../../../app/src/renderer/todo/TodoTab.tsx#L490), [`Progress.tsx:259–265`](../../../../app/src/renderer/assets/maker/Progress.tsx#L259), [`:321–338`](../../../../app/src/renderer/assets/maker/Progress.tsx#L321), [`:826–863`](../../../../app/src/renderer/assets/maker/Progress.tsx#L826) |
| 동작 | `animationTodoRows`가 `jobState`의 `job.message`를 가져옵니다. 디스크에는 작업 중이고 앱 실행은 끝난 경우, `job.message`에 이미 이유와 다시 실행 안내가 들어 있습니다. 그런데 `animationTarget`의 작업 중 갈래가 `stopped()`를 호출해 다음 행동을 한 번 더 붙입니다. 사용자가 멈춘 경우에는 정해진 문장과 일치하는지 검사해서 한 번만 표시합니다. [`animation.ts:794–832`](../../../../app/src/main/assets/animation.ts#L794), [`:1101–1117`](../../../../app/src/main/assets/animation.ts#L1101), [`animationTarget.ts:54–69`](../../../../app/src/main/assets/animationTarget.ts#L54) | 등록 에셋의 동작 상세는 같은 `jobState`에서 받은 `job.message`를 `AssetsTab`에서 넘깁니다. `jobState(job)`이 고르는 상태 글에도 「실행 실패」가 있어서 머리에서 그 말 자체가 두 번 나올 수 있습니다. 할 일에서 고른 동작은 대신 `itemStatus(item)`을 넘깁니다. `AnimationPanel`은 검토, 이전 요청, 기준 변경 등에 해당하지 않으면 넘겨받은 글을 씁니다. [`animation.ts:905–914`](../../../../app/src/main/assets/animation.ts#L905), [`AssetsTab.tsx:327–339`](../../../../app/src/renderer/assets/AssetsTab.tsx#L327), [`:746–751`](../../../../app/src/renderer/assets/AssetsTab.tsx#L746), [`TodoTab.tsx:501–505`](../../../../app/src/renderer/todo/TodoTab.tsx#L501), [`AnimationPanel.tsx:633–640`](../../../../app/src/renderer/assets/AnimationPanel.tsx#L633) |
| 실험 | `experimentTarget`은 최신 결과 시도별로 실행 기록을 읽습니다. 파일이 `working`으로 남았거나, 아직 `waiting`이고 대기열에도 없는데 종료 기록이 있으면 `runReason`을 붙여 멈춤으로 올립니다. 판정된 실패 파일의 이유는 `attempt.agent.reason`을 씁니다. [`experimentTarget.ts:23–41`](../../../../app/src/main/gym/experimentTarget.ts#L23), [`experiments.ts:188–195`](../../../../app/src/shared/experiments.ts#L188) | 할 일에서도 실험을 연 뒤에는 화면이 머리를 직접 그립니다. 스킬·기타 실험의 `experimentStatus`는 `working`이면 종료 이유를 붙이지만, 같은 실행이 상태 파일을 쓰기 전에 끝나 `waiting`이면 「실행 전 · 다음: 실행」으로 남습니다. [`TodoTab.tsx:508–517`](../../../../app/src/renderer/todo/TodoTab.tsx#L508), [`ExperimentSheet.tsx:160–162`](../../../../app/src/renderer/skills/ExperimentSheet.tsx#L160), [`SkillSheet.tsx:665–671`](../../../../app/src/renderer/skills/SkillSheet.tsx#L665), [`experimentStatus.ts:10–11,27–46`](../../../../app/src/renderer/skills/experimentStatus.ts#L10) |

`stageTask`는 제작의 다음 행동을, `runReason`은 실행 기록의 이유를 만듭니다. `todoItems.stopped()`가 둘을 ` · `로 잇고 이유 끝의 마침표를 뗍니다. `item()`은 명령 거절이 막힘이면 그 내용을 붙입니다. 할 일 행은 칩과 짧은 글을 쓰기도 하고 전체 `item.task`를 `title`에 둡니다. `ScreenHeader`는 상태 글과 나머지 글을 받아 한 줄로 그립니다. [`stages.ts:220–246`](../../../../app/src/shared/maker/stages.ts#L220), [`agents.ts:249–254`](../../../../app/src/shared/agents.ts#L249), [`todoItems.ts:9–24`](../../../../app/src/main/todoItems.ts#L9), [`TodoTab.tsx:87–101`](../../../../app/src/renderer/todo/TodoTab.tsx#L87), [`:131–138`](../../../../app/src/renderer/todo/TodoTab.tsx#L131), [`:155–159`](../../../../app/src/renderer/todo/TodoTab.tsx#L155), [`ScreenHeader.tsx:37–39`](../../../../app/src/renderer/ui/ScreenHeader.tsx#L37)

## 어디까지 맞출 것인가

1. **제작은 현재 `before_run`·`agent_turn`에서의 실패 또는 중단만 맞춥니다.** `Progress`에서 `runReason(blocking)`을 한 번 더 부르면 첫 실행은 고칠 수 있지만, 다음 결정 이후의 실행만 남기는 조건과 진척이 있으면 `blockedReason`과 같은 이유를 제외하는 조건이 두 곳에서 달라질 수 있습니다. `runSinceDecision`은 양쪽에서 이미 쓰므로, 그 뒤에 쓰는 종료 이유 판단을 작은 제작 공용 함수로 옮기는 쪽을 권합니다. `makeEntry`의 완료 시각은 `done`·`needs_review`의 `endedAt`으로 계산합니다. `Progress`의 `progressed`는 옆 패널용으로 `job.updatedAt`을 보고 있어, 머리 글 판정에 그대로 쓰면 사용자가 파일을 저장했을 때 결과가 다를 수 있습니다. 완료 시각 계산까지 필요한 경우 그 부분을 함께 공유합니다. 이유가 있으면 머리에는 `멈춤`과 `이유 · 기존 stageTask`를 기존 한 줄 자리에 표시합니다. 끝 마침표를 떼고 잇는 규칙도 같게 씁니다. [`agentTarget.ts:36–40`](../../../../app/src/main/maker/agentTarget.ts#L36), [`:104–116`](../../../../app/src/main/maker/agentTarget.ts#L104), [`:180–193`](../../../../app/src/main/maker/agentTarget.ts#L180), [`Progress.tsx:321–338`](../../../../app/src/renderer/assets/maker/Progress.tsx#L321), [`agents.ts:207–221`](../../../../app/src/shared/agents.ts#L207)
2. **동작은 작업 중 기록을 앱 실행이 남기고 끝난 경우에 `job.message`를 그대로 씁니다.** `jobState`의 `agent === 'gone'` 갈래에서 내부 `AnimationTodoRow`에도 다음 행동을 포함한 문장임을 넘기면, 할 일은 `stopped()` 대신 `item(..., 'stopped', ..., row.message, ...)`를 씁니다. 현재 중단 문장과 일치하는지 비교하는 분기도 대체할 수 있습니다. `run !== null`만 보면 옛 실행 뒤에 손으로 시작한 작업도 걸리고, 문장 문자열을 비교하면 문구가 바뀔 때 다시 어긋납니다. 내부 표시는 `animationView`가 `job`을 펼칠 때 빼면 IPC에 추가할 필요가 없습니다. 등록 에셋 머리의 「실행 실패」 반복은 별도 문구 문제로 남겨 둡니다. [`animation.ts:828–832`](../../../../app/src/main/assets/animation.ts#L828), [`:922–944`](../../../../app/src/main/assets/animation.ts#L922), [`:1112–1117`](../../../../app/src/main/assets/animation.ts#L1112), [`animationTarget.ts:62–69`](../../../../app/src/main/assets/animationTarget.ts#L62), [`agents.ts:234–240`](../../../../app/src/shared/agents.ts#L234)
3. **실험은 첫 실행 때의 어긋남만 함께 고칠 수 있습니다.** `experimentStatus`에서 대기열을 확인한 뒤 `waiting`에 현재 시도의 `failed`·`stopped` 실행이 있으면 이미 `working`에서 쓰는 종료 이유 표시를 씁니다. 두 경우 모두 같은 `runReason`을 쓰고, 화면별 짧은 행동 안내와 할 일의 「결과 N」은 유지합니다. `runEnded` 자체를 넓히면 버튼과 옆 패널의 판단도 따라 바뀌므로 상태 글에서만 처리합니다. [`experimentStatus.ts:10–11,27–46`](../../../../app/src/renderer/skills/experimentStatus.ts#L10), [`RefinePanel.tsx:101–110`](../../../../app/src/renderer/skills/RefinePanel.tsx#L101), [`ExperimentSheet.tsx:136–142`](../../../../app/src/renderer/skills/ExperimentSheet.tsx#L136), [`SkillSheet.tsx:665–668`](../../../../app/src/renderer/skills/SkillSheet.tsx#L665)

할 일 항목을 상세 IPC에서 통째로 받거나 네 화면에 공통 상태 판정을 만드는 방법도 있지만, 등록 복구·자동 대기·거절·실험 확정까지 우선순위를 함께 옮겨야 합니다. 25-3은 표시만 바꾸는 편이 작습니다. 새 결정 뒤의 옛 실패, 대기·재실행 중, 제작의 실제 단계 검사 실패·기록 오류·등록 복구, 동작의 Aseprite·수정 범위 오류는 현재 글을 우선합니다. 제작 단계 파일에 `running`이 남아 나오는 「응답 없음」과 동작의 20분 무응답·빈 실패 상태 파일은 별도 경우입니다. 머리의 줄 수·버튼 위치와 실행 기록의 내용도 그대로 둡니다. [`Progress.tsx:826–863`](../../../../app/src/renderer/assets/maker/Progress.tsx#L826), [`animationTarget.ts:54–69`](../../../../app/src/main/assets/animationTarget.ts#L54), [`layout.css:13–16`](../../../../app/src/renderer/ui/layout.css#L13)

### 실패 이유가 없거나 사용자가 멈췄을 때

| 실행 기록 | 권하는 글 |
|---|---|
| `failed`, 이유 있음 | 제작의 첫 수동 실행이라면 「멈춤 · 실행 실패: 신호 SIGTERM로 끝났습니다 · 실행을 눌러 다음 단계를 시작하세요」. 동작은 해당 요청의 다시 실행 안내를 한 번 표시합니다. |
| `failed`, 이유 없음 | 「실행 실패: 이유가 기록되지 않았습니다」 뒤에 그 화면의 다음 행동. 기존 `runReason`이 `null`을 처리합니다. 빈 글자도 다룬다면 이미 기록된 이유를 보이는 이 갈래에서만 빈칸을 같은 기본값으로 취급합니다. |
| `stopped`, 사용자 중단 | 기록에 있는 「사용자가 멈췄습니다」를 쓰고, 이유가 `null`이면 「실행을 멈췄습니다」. 동작의 기존 「멈췄습니다. 「실행」을 누르면 이어서 만듭니다.」는 유지합니다. 신호 이름으로 구분하지 않고 기록된 `state`를 봅니다. |
| 실행 기록 없음 / 성공 뒤 다음 단계 대기 | 기존 대기 안내. 공용 `runReason`은 `succeeded`에도 문장을 돌려주므로 그것만 보고 실패로 표시하면 안 됩니다. |
| 시작 실패 또는 명령 거절 | 시작 실패는 `stageTask`의 설정 안내, `blockedReason`이 있는 막힘은 기존 이유를 우선합니다. 같은 거절을 머리에 한 번 더 붙이지 않습니다. |

실행기가 신호의 기본 문자열과 명시적 중단 이유를 따로 기록합니다. [`runner.ts:355–381`](../../../../app/src/main/agents/runner.ts#L355), [`:454`](../../../../app/src/main/agents/runner.ts#L454), [`agents.ts:223–227`](../../../../app/src/shared/agents.ts#L223), [`:248–254`](../../../../app/src/shared/agents.ts#L248), [`stages.ts:224–230`](../../../../app/src/shared/maker/stages.ts#L224)

## 구현할 때 돌릴 시험

| 범위 | 확인 |
|---|---|
| 제작 단위 | `maker-review-screens.test.ts`의 머리 검사(`:441–465`)에 종료 실행을 넣어 실패 이유 있음·없음, 중단, 새 결정 뒤 옛 실패가 보이지 않는 경우를 확인합니다. `codex-last-todo-boundaries.test.ts:86–115`의 결정 시각·시작 실패와 `maker-stages.test.ts:80–97,302–304`의 대기·응답 없음 글도 확인합니다. |
| 제작 E2E | `agent-runner.spec.ts:258–285`의 가짜 에이전트를 써서, 새로 저장한 요청의 첫 실행이 상태 파일을 쓰기 전에 실패하게 합니다. 상세의 `.screen-head-status`와 같은 요청의 할 일 행 `.todo-row-task` 및 `title`을 확인합니다. 신호 자체의 기록은 `codex-agent-process.test.ts:158`에 이미 있습니다. `agent-runner.spec.ts:242–255`의 사용자 중단 후 「응답 없음」과 `:288`의 도구 막힘도 선별해 돌립니다. 별도 실물 도구나 새 게임은 필요 없습니다. |
| 동작 단위·E2E | `animation.test.ts:519–532`에서 실패한 앱 실행과 남은 `working` 파일의 `job.message`와 `TodoItem.task`를 비교하고, 중단·20분 무응답 검사를 유지합니다. `animation.spec.ts:1971–2050`의 기존 중단 흐름이나 `todo.spec.ts:504–518`의 머리 흐름을 이용하면 됩니다. 후자의 미실행 문구는 그대로입니다. |
| 실험까지 반영할 때 | `experiment-status.test.ts:18–38`과 `codex-todo-list.test.ts:153–170`에서 같은 시도의 `waiting`+실패와 진짜 미실행·대기를 확인합니다. `skills.spec.ts:339–345,605–613,803–811`은 할 일에서 연 머리, 대기, 실행 뒤 확인 상태를 쓰는 관련 E2E입니다. |

아래 검색은 구현 앞뒤에 돌려 바뀐 문자열을 기다리는 시험을 다시 찾습니다. `8455d7ac`에서 뒤늦게 고친 `assets.spec.ts:234`와 `skills.spec.ts:608`은 대기 글도 검색해야 잡힙니다.

```sh
rg -n '실행 기다림|실행 전(입니다)?|실행을 눌러 (다음 단계를 시작|제작을 시작|이어서 하)세요|실행 실패|이유가 기록되지 않았습니다|사용자가 멈췄습니다|작업 기록을 확인하고 (다시 실행|「실행」)|멈췄습니다.*이어서|대기 · (앞에|다음 차례입니다)|대기 [12]번째' app/tests/{unit,e2e}
rg -n 'screen-head-status|nextTask\(\)|stateLine\(\)' app/tests/e2e/{agent-runner,animation,assets,maker,maker-wall,skills,todo}.spec.ts
```

검색으로 확인한 기존 기대값에는 `assets.spec.ts:165`의 후보를 고른 직후 머리 전체, `agent-runner.spec.ts:141,245`의 미실행 머리, `maker-wall.spec.ts:87–88`와 `maker.spec.ts:901,956,1073,1346,1410,2511,2768,3094,3395,3860`의 실행 안내, `animation.spec.ts:158,2049`의 실행 대기와 사용자 중단이 있습니다. 이들은 실패와 다른 상태를 확인하므로 바뀐 문구를 무작정 덮어쓰지 않습니다. 조사에서는 시험을 실행하지 않았습니다.
