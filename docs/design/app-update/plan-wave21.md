# Wave 21 계획: 진행 보이기, 손으로 고치기, 나중에 붙이기, 애니메이션 흐름

2026-12-04 · 리드·계획 claude-b. Wave 20 보고의 다음 후보 넷을 사용자가 모두 골랐습니다("전부 ㄱㄱ"). 사용자 지시는 그대로입니다: "완벽 말고 어느 정도까지만, UI/UX와 제작 흐름 개선에 집중". 그림 품질과 검사 기준은 올리지 않습니다.

재료는 리드가 시킨 코드 조사 셋(아래 묶음마다 요약)과 claude-a의 애니메이션 걸어 보기(`reviews/W21-walk.md`, 진행 중)입니다. 21-4는 걸어 보기가 끝나면 이 문서에 더합니다.

agy 검증(`reviews/W21-plan-agy.md`: 틀린 곳 6, 빠진 것 7, 겹침 5, 줄일 것 4)을 반영한 판입니다. 줄일 것 넷을 모두 받아들여 방향 그림(07)의 Aseprite 반영, 무기 아이템의 전투 값 병합, 04와 06 부위의 진행 수, 앱을 다시 켠 뒤 이어 받은 실행의 마지막 출력 시각을 뺐습니다. 붙이기는 새 결정 종류를 더하지 않고, 앱이 등록 잠금 안에서 상태 파일을 직접 고치는 「새 이름으로 복사」 방식을 씁니다(D1).

## 팀과 흐름

| 역할 | 담당 |
| --- | --- |
| 계획 | claude-b(리드) |
| 계획 검증 | agy |
| 구현 | codex-a, codex-b |
| 최종 리뷰 | claude-a: 묶음을 main에 합치기 전 |

묶음마다 구현 → claude-a 최종 리뷰 → 리드 실제 앱 확인 → main 순서입니다. 리드 확인은 흐름이 끝까지 이어지는지까지만 봅니다. 남은 작은 흠은 `followups.md`로 넘깁니다. 시험은 묶음에 걸린 것만 돌리고, 21-1부터 21-4까지 끝난 뒤 리드가 `npm run test:all`을 한 번 돌립니다.

| 묶음 | 담당 · 작업 폴더 · 브랜치(main에서 새로) | 내용 |
| --- | --- | --- |
| 21-1 진행 보이기 | codex-b · `~/agent-lab/game-workbench-w13-a` · `app/w21-1` | P1–P5 생각 중 표시, 마지막 움직임, 단계 안의 수, 작업 줄 높이, 애니메이션 작업 줄 |
| 21-2 Aseprite로 고치고 다시 검사 | codex-a · `~/agent-lab/game-workbench-w14-a` · `app/w21-2` | E1 픽셀 그림, E3 애니메이션, E4 관절·부위 화면 안내(E2 방향 그림은 뺌) |
| 21-3 등록 뒤 붙이기 | codex-b, 21-1 다음 · `app/w21-3` | D1–D5 방향 세트, 무기 자세 |
| 21-4 애니메이션 흐름 | codex-a, 21-2 다음 · `app/w21-4` | 걸어 보기 결과로 정함 |
| 21-5 안내서 다시 찍기 | 21-4 병합 뒤, 그때 비는 사람 | `~/Sync/game-workbench-guide` |

## 21-1 진행 보이기 (codex-b)

W20 걷기에서 픽셀 그림 04 손질은 15–24분, 부위는 34분 걸렸고 작업 줄 한 줄이 17분 동안 그대로였습니다(`reviews/W20-walk.md` H2). Wave 20 R3의 「생각하는 중」은 이 상황을 고치지 못했습니다. Claude Code는 생각을 다 마친 뒤에 `thinking` 블록을 보내기 때문입니다. W20 정찰병 04에서는 12.7분 동안 `{"type":"system","subtype":"thinking_tokens"}` 줄만 약 1.4초마다 왔고, `activity.ts:214`는 이 줄을 버립니다.

### P1 생각하는 동안 「생각하는 중」

- `main/agents/activity.ts`의 `claude()`가 `system/thinking_tokens`를 `{ activity: '생각하는 중', log: null }`로 바꿉니다.
- `main/agents/runner.ts:529-541`은 작업 줄 글, 경고, 거절이 모두 그대로이고 새 기록 줄도 없을 때만 `emit`을 건너뜁니다(1.4초마다 화면을 다시 그리지 않음). 기록 줄이나 경고가 바뀐 이벤트는 그대로 보내야 작업 기록 화면(`AgentHandoff.tsx:123`)이 멈추지 않습니다.
- 시험: `tests/unit/agent-runner.test.ts:21`에 이미 이 줄이 있습니다. `log: null`이라 `activities()`(기록 줄)는 바뀌지 않고, 114줄의 `updates.map((u) => u.activity)`에서 확인합니다.

### P2 마지막으로 움직인 시각

- `runner.ts`의 stdout 줄 처리(508줄, 512줄의 이른 종료 앞)에서 `record.movedAt`을 지금 시각으로 둡니다. 작업 줄 글이 바뀐 시각은 `record.activityAt`에 둡니다. `AgentRunView`에 `movedAt?`과 `activityAt?`을 더하고 `view()`와 `readRecord`(선택 필드 검사)에 넣습니다. 그래야 다른 항목을 다녀와 `AgentHandoff`가 다시 그려져도 경과를 셉니다. 글이 바뀌지 않으면 `emit`은 30초에 한 번까지만 합니다.
- 앱을 다시 켜서 이어 받은 실행은 다루지 않습니다(드문 경우).
- `renderer/ui/AgentHandoff.tsx:159` 아래에 늘 그려 둔 한 줄을 두고, 마지막 움직임이 5분보다 오래되면 「마지막 출력 n분 전」을 채웁니다. 5분은 W20에서 가장 긴 도구 대기(`gen.sh` 3.5분, `--look` 3.3분)보다 깁니다.
- 도구를 기다리는 동안은 작업 줄 끝에 그 일의 경과를 붙입니다: 「그림 AI에 요청하는 중 · 3분째」(`activityAt`부터 셈, 1분 미만이면 붙이지 않음).
- Codex에는 `thinking_tokens`에 해당하는 이벤트가 없어 길게 생각하면 「마지막 출력 n분 전」이 실제로 늘어납니다. 사실이므로 그대로 둡니다.

### P3 단계 안의 수 (무기 자세와 방향 그림만)

- 수는 에이전트 출력이 아니라 제작 폴더의 파일 개수에서 셉니다. Codex는 `gen.sh` 대신 자체 그림 도구를 쓰기 때문입니다. `main/watch.ts:160-161`이 `art/make`의 `.json` 변경을 알리므로 `.json` 파일만 셉니다.
- `main/maker/usecases.ts:861-893` `workingStage`에 `progress?: string`을 더합니다(`shared/contracts/maker.ts`의 `MakerView['workingStage']`). 지금 `workingStage`는 `listFiles`만 받으므로 `readJson`도 넘깁니다.

| 단계 | 셀 파일 | 글 |
| --- | --- | --- |
| 06 무기 자세 | 자세 목록 대 `06-poses/sources/<자세>-v*.json`(판 번호와 관계없이 자세마다 하나) | 「자세 n개 중 k개」 |
| 07 방향 | `requests/directions.json` 대 `07-directions/sources/<방향>-v*.json`(같음) | 「방향 n개 중 k개」 |

- 04 손질과 06 부위는 세지 않습니다. 04의 `hints.json`은 `touch.py`를 다시 돌려야 줄고, 06 부위는 다시 자르면 수가 줄어 오히려 헷갈립니다. 두 단계와 01–03, 05는 P1, P2만 받습니다.
- `renderer/assets/maker/Progress.tsx:157-180` `WorkingStageNote` 아래에, 실행이 시작될 때부터 자리를 잡아 둔 한 줄로 보입니다.

### P4 작업 줄 높이 고정

- 지금 `.handoff-activity`(`agent-handoff.css:13`)는 높이 제한이 없어, 「에이전트: …」 글이 2–3줄로 접히며 옆 패널 아래가 움직입니다. 두 줄에서 자르고(line-clamp) 자리를 고정합니다. 전체 글은 작업 기록에 있습니다.

### P5 애니메이션 작업 줄을 사람 말로

`followups.md` 「Wave 20에서 넘긴 것」 첫 항목입니다. 지금 `clip.py` 하위 명령은 모두 「명령 실행 중」이고, partrig 도구는 「도구 사용: mcp__partrig__anim_patch」처럼 보입니다.

- 명령: `activity.ts:73-86` `commandEvent`에 더합니다. 75줄 정규식은 `tools/agent/run`이 붙은 명령만 잡는데, Codex는 `python3 tools/animate/clip.py …`로 바로 부릅니다(`agent-runner.test.ts:122`). 두 모양을 모두 잡습니다.
- 도구: partrig 도구는 Claude(`claudeTool`, `activity.ts:41-59`), Codex(`mcp_tool_call`, 278줄), agy(`agyStep`, 162줄) 세 곳에서 같은 표를 씁니다. 사람 말은 작업 줄에만 쓰고, 작업 기록에는 원래 도구 이름을 남깁니다.
- 처음 표는 아래와 같고, claude-a의 걸어 보기 표(`reviews/W21-walk.md`)가 오면 맞춥니다.

| 명령이나 도구 | 글 |
| --- | --- |
| `clip.py look` | 다른 모델에게 그림 보이는 중 |
| `clip.py review` | 검사하고 검토 글 쓰는 중 |
| `clip.py rigplan` / `rigbuild` / `rigwhere` / `rigoutline` | 동작 계획 세우는 중 / 부위로 프레임 만드는 중 / 부위 위치 확인하는 중 / 외곽선 정리하는 중 |
| `clip.py import` / `patch-frames` | 프레임 가져오는 중 / 프레임 고치는 중 |
| `clip.py pose`, `gait`, `hold`, `hand`, `guide` | 자세 잡는 중 |
| `clip.py start` / `fail` | 작업 준비하는 중 / 막힌 이유 적는 중 |
| `clip.py heartbeat` | 작업 줄을 바꾸지 않음 |
| `anim_read`, `anim_render`, `anim_pixels` | 프레임 살펴보는 중 |
| `anim_patch`, `anim_shift`, `anim_copy`, `anim_undo` | 프레임 손질하는 중 |
| `anim_timing` | 컷 시간 맞추는 중 |

## 21-2 Aseprite로 고치고 다시 검사 (codex-a)

사람이 확인 화면에서 그림을 Aseprite로 직접 고치고, 에이전트 없이 앱이 검사만 다시 돌려 결과를 보이게 합니다. 이번에는 백엔드가 있는 04와 손수정이 가장 잦은 애니메이션만 합니다. 04에는 이미 백엔드가 있습니다: `makerReflectTouchAseprite` → `touch.py --reflect-aseprite`(`main/maker/ipc.ts:501-531`, `touch.py:522-675`)가 저장한 픽셀을 이유 「Aseprite에서 손질」인 손질(patch)로 바꾸고 검사를 다시 계산합니다. 단추가 「고칠 곳 표시」 대화상자(`renderer/assets/maker/progress/DesignMarkup.tsx:98-112`) 안에 숨어 있을 뿐입니다. 07 방향 그림과 애니메이션에는 이 길이 없고, 지금은 다시 검사하면 오히려 손수정이 지워지거나(07 `--check`가 `.aseprite`를 새로 만듦, `directions.py:292-294`) 요청이 「실패」로 보입니다(애니메이션, `animation.ts:593-596`, `743`).

원칙: 「원래와 같음」 성격의 검사(04 aseprite, 07과 애니메이션의 Aseprite=PNG)는 계속 확정을 막습니다. 대신 손수정을 손질 기록으로 남겨 「원래」 안에 넣습니다(04의 방식, `touch.py:578-582`). 다시 검사는 에이전트가 돌거나 기다리는 중이면 거절하고(`agents.runOf`, `agents.waiting`), 같은 에셋의 동시 실행은 `pixelSaves`(`maker/ipc.ts:211`)로 막습니다. 검사 전후에 파일 해시를 다시 확인해 검사 중 또 저장한 경우를 알립니다(`touch.py:575-576`, `588-590`과 같게).

### E1 픽셀 그림(04)

- 04 확인 화면의 안내(`Progress.tsx:1113`)에 「Aseprite로 열기」(`04-touch/base.aseprite`)와 「Aseprite에서 고친 것 반영」을 바로 둡니다. 후자는 기존 `makerReflectTouchAseprite`를 부릅니다. 「고칠 곳 표시」 대화상자(`DesignMarkup.tsx:98-112`) 안의 「Aseprite 저장 반영」은 빼서 단추를 한 곳에만 둡니다.
- 반영하지 않은 저장은 이미 `touchAsepriteUnexported`(`shared/contracts/maker.ts:122`, `main/maker/ipc.ts:91-93`)로 알고, 1113줄이 「Aseprite에서 저장한 내용이 그림에 반영되지 않았습니다.」를 보입니다. 이 글 옆에 단추를 둡니다.
- 결과는 한 줄로: 「다시 검사했습니다 · 안 맞음 n · 주의 n」. 시험은 `tests/e2e/maker-preview.spec.ts:668`(안내 글)과 `676`을 고칩니다.

### E2 방향 그림(07): 이번에 하지 않음

07은 손수정을 받을 길이 없고(`.aseprite` 차이를 손질 기록으로 바꾸기, `status.prepare`를 거치지 않는 반영, 방향마다 열기, 반영 안 된 상태 필드가 모두 새로 필요함) 손수정 빈도도 낮아 `followups.md`로 넘깁니다. 대신 `tools/make/steps/07-directions.md`에 "사람이 방향 그림을 Aseprite로 고쳤으면 `--check`나 `--from`으로 덮지 않고 멈춰서 알린다"는 규칙 한 줄만 더합니다.

### E3 애니메이션 확인

- 화면 상태: 지금은 `draft.aseprite` 해시가 `result.json`과 다르면 `animation.ts:593-596`이 예외를 던져 요청이 「실패」가 되고, 프레임과 시간과 검사가 모두 비고, 주 단추가 「실행」(에이전트)으로 바뀌고(`AnimationPanel.tsx:679`), 할 일에서 「멈춘 것」으로 내려갑니다(`animationTarget.ts:58`). `AnimationView`에 「손으로 고친 뒤 아직 검사하지 않음」 상태를 따로 두어 실패와 나눕니다. 이 상태의 주 단추는 「고친 그림 다시 검사」이고 할 일에서는 확인 항목으로 남습니다.
- `clip.py recheck <폴더>`: `draft.aseprite`를 내보내 `review`의 검사(팔레트, 알파, 프레임, 부분 수정의 대상 밖 컷)를 다시 돌립니다. 지난 검토 글을 그대로 쓰고, 판정은 「초안」으로 두고, 다른 모델(`look`)은 부르지 않습니다(몇 분 걸림). 검사를 통과하면 `result.json`을 새 해시로 봉인합니다. 실패하면 `result.json`을 건드리지 않고, 실패한 검사를 사람 말로 한 줄 보이고, 「손으로 고친 뒤」 상태를 유지합니다. 대상 밖 컷이 바뀌었으면 기존 범위 충돌 화면으로 보냅니다.
- 고정한 자세 컷(`userPoses`)의 픽셀이 바뀌면 `review.py:334-337`이, 컷 시간이 바뀌면 `validate_path`(378줄)가 실패합니다. `recheck`도 실패로 두고 「고정한 자세 컷이 바뀌었습니다. 그 컷은 핵심 자세 편집에서 고치세요」, 「컷 시간은 앱의 컷별 시간에서 바꾸세요」로 알립니다.
- 앱이 `clip.py`를 직접 부르는 첫 자리입니다. 제작 쪽과 같은 패턴(`execFile` + `toolEnv`, `agents/executable.ts:98`)을 씁니다.
- 앱: `renderer/assets/AnimationPanel.tsx:674`의 「Aseprite로 열기」 옆에 「고친 그림 다시 검사」(`main/assets/ipc.ts`, `preload`에 처리기). `animation.ts:743`의 「review 명령으로 다시 내보내고 검사해 주세요」는 이 상태로 바뀝니다. `draft.aseprite`를 감시해 다시 불러오지 않아도 알아채게 합니다.
- `tools/animate/RUNBOOK.md`에 `recheck`는 앱이 돌린다는 것과, 손수정 draft를 에이전트가 `--restart`로 밀어내지 않는다는 규칙을 적습니다.

### E4 관절과 부위 화면의 「Aseprite로 열기」

- 머리의 「Aseprite로 열기」는 `MakerActions.tsx:68`과 `AssetPage.tsx:95`에서 만들고, `main/assets/aseprite.ts:11-19`가 뒤 단계부터 `.aseprite`를 찾습니다.
- 05 확인 중에는 `04-touch/base.aseprite`가 열립니다. 고치면 관절과 부위가 「픽셀 그림 다시 요청」으로 막히므로(`status.py:1041-1043`) 단추 옆에 "여기서 고치면 관절과 부위를 다시 만들어야 합니다"를 적습니다.
- 06 부위 확인 중에는 `06-parts/<캐릭터>.aseprite`가 열립니다. 고쳐도 부위에 읽혀 들어가지 않으므로 "여기서 고친 것은 부위에 들어가지 않습니다. 「부위 고치기」를 쓰세요"를 적습니다.

이번에 하지 않는 것: 07 방향 그림(E2), 06 무기 자세와 06 부위의 다시 검사(부위는 `.aseprite`를 읽어 들이지 않음, 기존 「부위 고치기」가 맡음), 05 관절(고칠 픽셀 없음).

## 21-3 등록 뒤 붙이기 (codex-b, 21-1 다음)

나중에 붙일 수 있는 것은 둘입니다. (A) 등록한 캐릭터에 방향 세트(`07-directions`, 캐릭터의 마지막 단계). (B) 등록한 무기 아이템에 자세(`06-poses`, 아이템의 마지막 단계, `spec.item.madeFor`로 켬). 캐릭터의 무기 방식(`none`/`part`/`item`)은 뼈대와 디자인을 바꾸므로 기존 「뼈대 고치기」가 맡고 이번 범위가 아닙니다.

지금은 단계를 더하는 길이 셋에서 막힙니다: 시작 뒤 `spec`과 요청 저장 거절(`usecases.ts:274`, `509`), `status.py`의 매니페스트 해시와 단계 목록 검사(`342-351`), 앱의 「기록이 이상합니다」(`shared/maker/job.ts:164-165`). 결정으로 푸는 길(「뼈대 고치기」처럼 새 `specSha256`을 담은 결정)은 결정 종류가 `confirm`, `pick`, `redo`, `fix` 넷뿐이라(`shared/maker/files.ts:586`, `status.py:707`) 맞지 않습니다. `redo`에 얹으면 `status.py:783-896`이 새 단계를 보관하고 시도 번호를 올립니다. 그래서 「새 이름으로 복사」(`characterRegistration.ts:207-297`)처럼 앱이 등록 잠금 안에서 `spec`, 매니페스트, `status.json`의 해시를 함께 고쳐 씁니다. 등록 쪽은 다시 등록할 때 방향을 더하는 경우를 이미 처리합니다(`staticRegistration.ts:1311-1316`, `1371-1383`).

### D1 방향 세트 붙이기

- 새 use case `attachDirections`. 조건: 캐릭터, 모든 단계 끝남, 대기 중인 결정과 실행 없음, `spec.directions` 없음, 게임 시점이 옆모습이 아님, 세트가 게임 시점과 같음, 쿼터뷰면 부위 캐릭터가 아님(`status.py:323`), 매니페스트의 `view`가 게임 시점과 같음(`status.py:322`, 옛 옆모습 게임에서 만든 캐릭터는 `view`가 없음).
- 새로 생기는 파일만 씁니다: `spec.json`의 `directions`, `requests/manifest.json`(07 추가, 새 `specSha256`), `requests/07-directions.md`, `requests/directions.json`, `07-directions/ref-*.png`. `writeRequestFiles`를 통째로 부르지 않습니다. `skeleton.json`, `style-ref.png`가 1바이트라도 달라지면 끝난 단계의 입력 검사(`status.py:983`, `1046`)에 걸립니다.
- 같은 잠금 안에서 `status.json`에 07의 빈 기록을 더하고 매니페스트 해시를 새것으로 맞춥니다. 결정 종류는 더하지 않습니다. `status.py`는 고치지 않는 것이 목표이고, 필요하면 "옛 단계 목록 + [07]"만 받아들이게 좁게 고칩니다.
- 붙인 직후 `wantsAgent`(`agentTarget.ts:236-239`)가 참이 되어야 자동 실행이 이어집니다. 자동 실행이 켜져 있으면 확정 뒤와 같은 이어 가기를 부릅니다.

### D2 화면

- 등록 에셋 화면의 「고쳐서 다시 만들기」(`AssetsTab.tsx:473`) 옆에 캐릭터는 「방향 세트 붙이기」, 무기 아이템은 「무기 자세 붙이기」를 둡니다. 붙일 수 없으면 단추 대신 이유 한 줄(「옆모습 게임은 방향 세트를 쓰지 않습니다」, 「쿼터뷰의 부위 캐릭터는 방향 세트를 붙일 수 없습니다」, 「에이전트가 작업 중입니다」)을 보입니다.
- 지금 등록 에셋 화면은 제작 `spec`과 에이전트 상태를 다 갖고 있지 않으므로, 붙일 수 있는지와 이유를 돌려주는 조회 처리기를 하나 둡니다(`main/maker/ipc.ts` 끝에 더함).
- 누르면 제작 화면으로 가서 07(또는 06)이 대기에 섭니다. 그 뒤는 평소대로입니다: 자동 실행 설정에 따라 이어지거나 「실행」, 확인, 「확정하고 게임에 넣기」(다시 등록).

### D3 기존 동작 안내

- 방향 세트를 붙인 뒤 기존 동작에는 새 방향 그림이 없습니다. Godot `directions.gd:28-36`은 기준 동작을 뒤집어 대신 쓰고 경고합니다. 등록 영수증과 에셋 화면에 「기존 동작 n개는 새 방향 그림이 없습니다. 게임은 기준 방향을 뒤집어 씁니다.」를 보이고, 동작마다 방향 동작을 요청하는 기존 길(새 동작 요청의 방향 선택)을 가리킵니다. 방향 동작은 기준 동작이 2–16프레임이어야 합니다(`animation.ts:441`).

### D4 무기 자세 붙이기(아이템)

- 대상은 잡는 점(`item.json`의 `grip`)이 있는 `held: true` 아이템 중 자세가 없는 것만입니다. `weaponPoses.ts:10-15`, `poses.py:45-48`, `staticRegistration.ts:144`가 모두 잡는 점을 씁니다. 잡는 점이 없으면 이유 한 줄 「잡는 점이 없는 아이템입니다. 고쳐서 다시 만들기에서 손에 드는 아이템으로 만드세요」를 보입니다.
- D1과 같은 장치로 `madeFor`(들 캐릭터 고르기), 매니페스트에 06-poses와 `weaponTargetLength`, `requests/06-poses.md`를 더합니다. 자세 참고 그림은 지금 05 확정 때 만들어지므로(`writeWeaponPoseReferences`, `ipc.ts:322-323`) 붙일 때 직접 씁니다.
- 전투 값(`combat`)은 자세가 있는 무기에만 저장되므로(`itemCombat.ts:23`) 처음 자세를 붙이는 아이템에는 없습니다. 병합은 하지 않습니다.
- 캐릭터에 맞추지 않고 만든 아이템은 06의 길이 검사에서 실패할 수 있습니다(W19 S1-11). 기준은 바꾸지 않고 실패 화면의 기존 다시 요청 길을 씁니다.

### D5 문서

- `docs/design/registration/ownership.md` 2.1절 표에 07과 06-poses 줄, `docs/asset-layout.md`에 `directions`, `of`, `dir`, `docs/character-maker-architecture.md` 4-2절 `StepId`에 두 단계를 더합니다.

넘기는 것: 07이 마지막인 캐릭터는 기준 그림 되살리기와 새 이름 복사 화면이 뜨지 않습니다(`characterRegistration.ts:27-28`). 붙인 뒤 관절이나 부위를 다시 할 때만 걸리므로 `followups.md`로 넘깁니다.

## 21-4 애니메이션 흐름 (codex-a, 21-2 다음)

재료는 claude-a의 애니메이션 걸어 보기(`reviews/W21-walk.md`, 77c797fe: 막힘 0, 헷갈림 7, 기다림 합계 46분, 다듬기 11, 캡처 `docs/game-cycles/caps/w21walk-*.png`)입니다. 「가장 먼저 고칠 다섯 곳」 중 1번(손수정이 「멈춤」으로 읽힘, H1)은 21-2 E3이, 2번의 작업 줄 내부 이름(D1) 대부분은 21-1 P5가 맡았으므로 뺍니다. 21-1과 21-2가 main에 들어간 뒤 main에서 시작합니다.

agy 검증(`reviews/W21-4-plan-agy.md`: 틀린 곳 6, 빠진 것 5, 겹침 4, 줄일 것 3)을 반영한 판입니다. 줄일 것 셋(실행 중 프레임 나열, 방향 요청의 동작 방식 자동 계승, 범위 설명 문구와 반복 동작 경고)을 받아들였습니다. 줄 번호는 21-1, 21-2, 21-3 브랜치에서 바뀌었으므로 시작할 때 main에서 다시 찾습니다.

담당을 둘로 나눕니다. codex-b: S1, S5, S8(작업 줄, 실행 끝 판단, 할 일 순서). codex-a: S2, S3, S4, S6, S7(애니메이션 화면). 둘 다 21-1과 21-2가 main에 들어간 뒤 main에서 시작합니다.

### S1 작업 줄의 나머지 (D1, D2, 21-1 리뷰 넘길 것 2) · codex-b

- `activity.ts` 표에 더합니다: `ToolSearch` → 「도구 준비하는 중」, 스킬 `clear-writing` → 「글 다듬는 중」, 그 밖의 스킬 → 「지침 확인하는 중」, `tools/make/human_check.py` → 「사람이 볼 것 정리하는 중」. 제작 도구 정규식도 `clip.py`처럼 `tools/agent/run` 없이 부르는 Codex 명령을 잡게 풉니다.
- 에이전트가 쓴 글이 영어로 작업 줄에 나왔습니다(「에이전트: Run rigoutline then rebuild, per step 5.」). `tools/animate/RUNBOOK.md`와 `tools/make/RUNBOOK.md`에 "작업 중 사용자에게 보이는 짧은 글은 한국어로 쓴다"를 한 줄 더합니다. 앱이 글을 번역하거나 거르지는 않습니다.

### S2 실행 중 무대 (D7, 기다림) · codex-a

- 애니메이션 실행 중 무대는 10분 동안 점선 상자 「요청을 저장했습니다.」뿐이었습니다. 제작 화면의 작업 중 무대(`Progress.tsx` `WorkingStageNote`)처럼 기준 프레임 그림과 안내 한 줄 「에이전트가 동작을 만드는 중입니다. 다른 에셋을 작업해도 됩니다.」를 둡니다.
- 실행 중 프레임을 늘어놓는 것은 넘깁니다. `import`는 `frame-1..N.png`, `rigbuild`는 `frame-0..N-1.png`, 부분 다시 요청은 `fix-v2/frame-*.png`로 이름이 갈려 새 전달 경로가 필요합니다.

### S3 방향 세트 동작 (H3, D9) · codex-a

- 새 동작 요청에서 방향 세트 캐릭터면 「바라보는 방향」 칸 아래에 「이 요청은 오른쪽 아래만 만듭니다. 게임에 넣은 뒤 목록에서 오른쪽 위를 요청합니다.」처럼 만들 방향과 남는 방향을 적습니다.
- 확인 화면 머리에 방향을 씁니다: 「새 동작 · 오른쪽 아래 · 8프레임 · 73×76 · 반복」.
- 「오른쪽 위 방향 요청」(`AnimationPanel.tsx` `openDirection`)은 동작 방식을 「에이전트에게 맡김」으로 채우지 않고 비워 둡니다. 그러면 S6의 「아래에서 고르세요」가 보입니다. 앞 동작의 게시 요청이 `jobs`에 남아 있으면 그 동작 방식을 채웁니다.
- 같은 화면에서 「방향」이 두 뜻으로 쓰입니다. 머리 줄 「동작 1개 · 방향 1개」(`shared/animation.ts` `characterMotionSummary`)는 「방향 그림 1개」로, 목록 「방향 1/2」(`AssetsTab.tsx`)는 「만든 방향 1/2」로 씁니다.

### S4 부분 다시 요청의 범위 (H4) · codex-a

- 컷 아래 「수정」을 하나라도 체크하면 다시 요청 단추가 「4번만 다시 요청」처럼 범위를 씁니다. 범위 줄(「수정 대상 · 1개 (4번)」)은 「고칠 점 적기」를 접어 두어도 보입니다. 21-2의 「손으로 고친 뒤 아직 검사하지 않음」 상태에서는 다시 요청이 잠기므로 범위 줄도 숨깁니다.
- 단추가 꺼져 있으면 옆에 이유를 한 줄 적습니다. 이유가 여럿이면 지금 화면이 이미 보이는 이유(경로 시간 충돌, 표시 빠짐 등)를 먼저 쓰고, 「고칠 점을 적으면 누를 수 있습니다」는 그것만 남았을 때 씁니다.

### S5 잘 마친 실행을 막힘으로 기록하지 않기 (H2) · codex-b

- 숯쟁이와 사서의 첫 실행은 결과를 다 만들고도 `failed`, 「막힘: 대상 폴더가 이번 실행의 폴더가 아닙니다: --help」로 끝났습니다. 처음에 `tools/agent/run tools/make/gen.sh --help`가 거절되며 `blockCandidate`가 남았고, 끝에서 `record.advanced`가 거짓이라 이 후보가 막힘 이유가 됐습니다.
- 원인은 애니메이션 대상(`main/assets/animationTarget.ts`)에 `progress`가 없어 실행기가 애니메이션 실행의 `advanced`를 계산하지 못하는 것입니다(제작 대상은 `agentTarget.ts`에 있음). `animationTarget.progress`를 만들어, 요청 폴더의 결과(`result.json`)가 이번 실행 중에 새로 봉인됐으면 나아간 것으로 봅니다.
- `runner.ts`의 막힘 규칙은 바꾸지 않습니다. 거절 뒤 다른 명령이 성공해도 막힘을 지키는 기존 시험(`agent-runner.test.ts:153-165`)이 그대로 통과해야 합니다. `tools/agent/run`의 폴더 확인도 바꾸지 않습니다.

### S6 새 동작 요청 폼 (H5, H6, D4, D5) · codex-a

- 동작 방식을 고르지 못했을 때 빈 회색 상자 대신 「설명에서 동작 방식을 고르지 못했습니다. 아래에서 고르세요」를 그 자리에 씁니다.
- 「핵심 자세 잡기」는 지금 부위 리그가 없는 캐릭터에서도 켜져 있습니다. `canUseRig`(`AnimationPanel.tsx`)가 부위 리그 유무를 보지 않기 때문입니다. 부위 리그가 있을 때만 단추를 보이게 하고, 보일 때는 아래에 「부위를 움직여 중요한 컷의 자세를 먼저 정합니다」를 한 줄 둡니다.
- 기준 프레임 카드의 「기준그림 · 1번 프레임」, 「기준그림-ne · 1번 프레임」은 「기준 그림 · 1번 프레임」, 「기준 그림 · 오른쪽 위 · 1번 프레임」으로 씁니다.
- 기준 그림을 고르면 나오는 「기준그림_n.png(노멀맵)를 넣으면 빛 계산이 켜집니다.」(`AssetsTab.tsx`)는 기준 그림과 방향 기준 그림에서는 보이지 않습니다.

### S7 확인 화면 (D3, D6, D8, D10) · codex-a

- 화면 제목 「숯쟁이 · run」은 요청 폼처럼 우리말 이름을 먼저 씁니다: 「숯쟁이 · 달리기 (run)」. 우리말 이름이 없는 동작은 지금처럼 씁니다.
- 에이전트가 일하는 동안에는 옆 패널의 「고칠 점」 칸과 「다시 요청 R」을 숨기고, `KeyR` 단축키도 막습니다.
- 「게임에 넣었습니다」 영수증 그림(`TodoTab.tsx` `MotionReceiptPicture`의 `frame={0}`)은 가운데 프레임을 씁니다.
- 남은 문제와 끝 보고의 좌표, 파일 이름, 명령 이름(「(38~40,31~34)」, 「--verdict draft」)은 `tools/animate/RUNBOOK.md`의 검토 글 규칙으로 막습니다: 위치는 컷 번호와 부위 이름으로 쓰고 좌표와 명령 이름을 쓰지 않습니다. 앱이 글을 고치지는 않습니다.

### S8 할 일을 열 때 (D11) · codex-b

- 할 일을 열면 저절로 고르는 「내가 확인할 것」(Wave 20-1 F3)이 가장 최근에 끝난 항목을 먼저 고릅니다. 지금 애니메이션 항목의 시각은 요청을 만든 시각(`animationTarget.ts`의 `row.createdAt`)이라, 10분 걸려 방금 끝난 동작이 밀립니다. 애니메이션 항목은 끝난 시각(`status.json`의 `updatedAt`이나 `result.json` 시각)을 씁니다.

넘기는 것: 실행 중 프레임을 무대에 늘어놓기, 부분 다시 요청의 「고칠 곳 표시」와 「수정」 설명, 여러 컷에 걸친 지적의 범위 경고(H7), 방향 요청이 지운 요청이나 옛 요청에서도 동작 방식을 잇기.

## 21-5 안내서 다시 찍기 (21-4 병합 뒤)

`~/Sync/game-workbench-guide`(16장, 그림 약 175장)는 Wave 19 전 화면입니다. 그 뒤 게임과 연결(Wave 19, 4단계 화면 없앰), 새 에셋 화면, 확인 화면, 실행 표시가 바뀌었습니다. 안내서 피드백 결정 7(`guide-feedback/decisions.md`: 3장과 13장에 로직 검사는 검사 애드온만 있으면 된다고 고침)도 이때 반영합니다. 찍는 방법은 `brief-manual.md`의 「캡처」를 따르고, 바뀐 장만 다시 찍습니다. 담당과 범위는 21-4가 끝날 때 정합니다.

## 묶음 사이에 겹치는 파일

21-1과 21-2가 동시에 돕니다. 21-3은 21-1 다음, 21-4는 21-2 다음입니다.

| 파일 | 나눈 구역 |
| --- | --- |
| `renderer/assets/maker/Progress.tsx` | 21-1: `WorkingStageNote`(157–180줄)와 무대 한 줄(958줄 근처). 21-2: 04 확인 안내(1113줄). 21-3: 등록 영수증의 기존 동작 안내(D3) |
| `renderer/todo/TodoTab.tsx` | 21-3: 영수증의 기존 동작 안내만 |
| `renderer/assets/maker/MakerActions.tsx`, `renderer/assets/AssetPage.tsx`, `progress/DesignMarkup.tsx` | 21-2만 |
| `main/maker/usecases.ts` | 21-1: `workingStage`(861–893줄). 21-3: 새 `attachDirections`, 붙이기 조회 |
| `shared/contracts/maker.ts` | 21-1: `workingStage.progress`. 21-3: 붙이기 조회 형식. 둘 다 새 필드만 더함 |
| `main/maker/ipc.ts`, `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts` | 21-3이 처리기와 채널을 끝에 더함. 21-2는 E1에서 기존 처리기를 그대로 씀 |
| `main/assets/ipc.ts`, `main/assets/aseprite.ts`, `main/assets/animation.ts`, `main/assets/animationTarget.ts`, `renderer/assets/AnimationPanel.tsx` | 21-2: 「고친 그림 다시 검사」와 새 상태. 21-4는 21-2 병합 뒤 |
| `tools/make/status.py` | 21-3만(고친다면) |
| `main/watch.ts` | 21-2만(`draft.aseprite`) |
| `main/agents/*`, `renderer/ui/AgentHandoff.tsx`, `agent-handoff.css`, `shared/agents.ts` | 21-1만 |
| `tools/animate/*` | 21-2만(21-1 P5는 명령 이름만 읽음) |
| `renderer/assets/AssetsTab.tsx`, `shared/maker/job.ts`, `shared/maker/files.ts`, `main/maker/characterRegistration.ts`, `main/assets/staticRegistration.ts` | 21-3만 |
| `tools/make/steps/07-directions.md` | 21-2: 손수정 규칙 한 줄. 21-3은 고치지 않음 |
| 21-4 | 21-1과 21-2가 main에 들어간 뒤 시작하므로 위 표의 두 묶음 구역(`activity.ts`, `runner.ts`, `tools/animate/RUNBOOK.md`, `AnimationPanel.tsx`, `animationTarget.ts`)을 이어서 고칩니다. codex-a와 codex-b가 함께 고치는 파일은 `TodoTab.tsx`(codex-a: 영수증 그림, codex-b: 자동 선택)뿐입니다. 21-3과 겹치는 곳은 `AssetsTab.tsx`(21-4는 목록의 방향 글과 노멀맵 안내만), `shared/animation.ts`(21-4는 `characterMotionSummary`만), `TodoTab.tsx`(21-3은 영수증 안내 글, 21-4는 영수증 그림)입니다. 21-3이 먼저 main에 들어가면 그 위에서 시작합니다 |
| E2E 시험 | 바꾼 문구를 쓰는 시험은 각 묶음이 고칩니다 |

합치는 순서는 먼저 끝난 묶음부터입니다. 뒤 묶음은 최종 리뷰 전에 main 위로 다시 맞춥니다. 목록에 없는 파일이 다른 묶음과 겹치면 고치지 말고 리드에게 알립니다.

## 공통 규칙

- 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 고치지 않습니다. 실제 앱으로 확인할 때는 `~/agent-lab/games/.wb-overnight/` 아래 복사본을 쓰고, 확인용 앱 설정에는 복사본만 넣습니다. 앱은 한 번에 하나만 띄웁니다(`app.lock`). claude-a가 걸어 보기로 앱을 쓰는 동안은 띄우지 않습니다.
- 화면 규칙: 상태는 글자로 보이고 테두리나 줄무늬로 표시하지 않습니다(사이드바 색 칩만 예외). 재생하거나 고르거나 펼칠 때, 그리고 실행 중 작업 줄이 바뀔 때 화면의 다른 부분이 움직이지 않습니다. 사용자에게 보이는 글은 한국어로 짧게 쓰고 내부 파일 이름, 영어 ID, 도구 이름을 쓰지 않습니다.
- 확정한 기준 그림과 사람의 Aseprite 손수정을 보존합니다(CLAUDE.md). 손수정을 지우는 길을 새로 만들지 않습니다.
- 시험은 묶음에 걸린 단위 시험, Python 시험, E2E 파일만 돌리고 결과 숫자를 노트에 적습니다. 버그를 고칠 때는 실패하는 시험을 먼저 만듭니다. TypeScript에 `any`를 쓰지 않습니다. 중첩 if 대신 early return.
- 작업(번호)마다 커밋합니다. push하지 않습니다. 작업 노트 `docs/design/app-update/notes/W21-<묶음>.md`(한 일, 바꾼 파일, 시험 숫자, 남은 것)를 쓰고 커밋합니다. 끝나거나 막히면 `agent-team send claude-b`로 브랜치, 커밋, 시험 숫자를 보고합니다.
- 드문 경우는 쫓지 않고 노트의 남은 것에 적습니다.
