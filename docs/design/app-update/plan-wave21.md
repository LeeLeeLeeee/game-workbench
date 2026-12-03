# Wave 21 계획: 진행 보이기, 손으로 고치기, 나중에 붙이기, 애니메이션 흐름

2026-12-04 · 리드·계획 claude-b. Wave 20 보고의 다음 후보 넷을 사용자가 모두 골랐습니다("전부 ㄱㄱ"). 사용자 지시는 그대로입니다: "완벽 말고 어느 정도까지만, UI/UX와 제작 흐름 개선에 집중". 그림 품질과 검사 기준은 올리지 않습니다.

재료는 리드가 시킨 코드 조사 셋(아래 묶음마다 요약)과 claude-a의 애니메이션 걸어 보기(`reviews/W21-walk.md`, 진행 중)입니다. 21-4는 걸어 보기가 끝나면 이 문서에 더합니다.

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
| 21-2 Aseprite로 고치고 다시 검사 | codex-a · `~/agent-lab/game-workbench-w14-a` · `app/w21-2` | E1–E4 픽셀 그림, 방향 그림, 애니메이션 |
| 21-3 등록 뒤 붙이기 | codex-b, 21-1 다음 · `app/w21-3` | D1–D5 방향 세트, 무기 자세 |
| 21-4 애니메이션 흐름 | codex-a, 21-2 다음 · `app/w21-4` | 걸어 보기 결과로 정함 |
| 21-5 안내서 다시 찍기 | 21-4 병합 뒤, 그때 비는 사람 | `~/Sync/game-workbench-guide` |

## 21-1 진행 보이기 (codex-b)

W20 걷기에서 픽셀 그림 04 손질은 15–24분, 부위는 34분 걸렸고 작업 줄 한 줄이 17분 동안 그대로였습니다(`reviews/W20-walk.md` H2). Wave 20 R3의 「생각하는 중」은 이 상황을 고치지 못했습니다. Claude Code는 생각을 다 마친 뒤에 `thinking` 블록을 보내기 때문입니다. W20 정찰병 04에서는 12.7분 동안 `{"type":"system","subtype":"thinking_tokens"}` 줄만 약 1.4초마다 왔고, `activity.ts:214`는 이 줄을 버립니다.

### P1 생각하는 동안 「생각하는 중」

- `main/agents/activity.ts`의 `claude()`가 `system/thinking_tokens`를 `{ activity: '생각하는 중', log: null }`로 바꿉니다.
- `main/agents/runner.ts:529-541`은 작업 줄 글이 바뀌지 않았으면 `emit`을 건너뜁니다(1.4초마다 화면을 다시 그리지 않음).
- 시험: `tests/unit/agent-runner.test.ts:21`에 이미 이 줄이 있습니다. `activities()` 목록(100–114줄)을 고칩니다.

### P2 마지막으로 움직인 시각

- `runner.ts`의 stdout 줄 처리(508줄, 512줄의 이른 종료 앞)에서 `record.movedAt`을 지금 시각으로 둡니다. `AgentRunView`에 `movedAt?`을 더하고 `view()`와 `readRecord`(선택 필드 검사)에 넣습니다. 글이 바뀌지 않으면 `emit`은 30초에 한 번까지만 합니다.
- 앱을 다시 켜서 이어 받은 실행은 흐름이 없으므로 `output.log`의 수정 시각을 씁니다.
- `renderer/ui/AgentHandoff.tsx:159` 아래에 늘 그려 둔 한 줄을 두고, 마지막 움직임이 5분보다 오래되면 「마지막 출력 n분 전」을 채웁니다. 5분은 W20에서 가장 긴 도구 대기(`gen.sh` 3.5분, `--look` 3.3분)보다 깁니다.
- 도구를 기다리는 동안은 작업 줄 끝에 그 일의 경과를 붙입니다: 「그림 AI에 요청하는 중 · 3분째」(작업 줄 글이 바뀐 시각부터 셈).
- Codex에는 `thinking_tokens`에 해당하는 이벤트가 없어 길게 생각하면 「마지막 출력 n분 전」이 실제로 늘어납니다. 사실이므로 그대로 둡니다.

### P3 단계 안의 수

- 수는 에이전트 출력이 아니라 제작 폴더의 파일에서 셉니다. Codex는 `gen.sh` 대신 자체 그림 도구를 쓰기 때문입니다. `main/watch.ts:159-160`이 `art/make`의 `.json` 변경을 알리므로 `.json`만 셉니다.
- `main/maker/usecases.ts:861-893` `workingStage`에 `progress?: string`을 더합니다.

| 단계 | 셀 파일 | 글 |
| --- | --- | --- |
| 04 손질 | `04-touch/patches.json`(이유가 다른 묶음 수), `hints.json`, `checks.json` | 「고친 곳 n곳 · 살펴볼 곳 n곳 남음」 |
| 06 부위 | `draw/<부위>-v<n>.in.json`, `.take.json`, `look.json`의 `problems` | 「가려진 곳 그리기 n부위 중 k부위」, 「다른 모델 지적 n건」 |
| 06 무기 자세 | 자세 목록 대 `06-poses/sources/<자세>-v*.json` | 「자세 n개 중 k개」 |
| 07 방향 | `requests/directions.json` 대 `07-directions/sources/<방향>-v1.json` | 「방향 n개 중 k개」 |

- 01–03과 05는 수가 없고 P2의 마지막 움직임만 받습니다. 부위를 다시 자르면(`--recut`) 수가 줄 수 있습니다. 그대로 보입니다.
- `renderer/assets/maker/Progress.tsx:157-180` `WorkingStageNote` 아래에, 실행이 시작될 때부터 자리를 잡아 둔 한 줄로 보입니다.

### P4 작업 줄 높이 고정

- 지금 `.handoff-activity`(`agent-handoff.css:13`)는 높이 제한이 없어, 「에이전트: …」 글이 2–3줄로 접히며 옆 패널 아래가 움직입니다. 두 줄에서 자르고(line-clamp) 자리를 고정합니다. 전체 글은 작업 기록에 있습니다.

### P5 애니메이션 작업 줄을 사람 말로

`followups.md` 「Wave 20에서 넘긴 것」 첫 항목입니다. 지금 `clip.py` 하위 명령은 모두 「명령 실행 중」이고, partrig 도구는 「도구 사용: mcp__partrig__anim_patch」처럼 보입니다. `activity.ts:73-86` `commandEvent` 표와 `claudeTool` 기본 줄에 더합니다. 처음 표는 아래와 같고, claude-a의 걸어 보기 표(`reviews/W21-walk.md`)가 오면 맞춥니다.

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

사람이 확인 화면에서 그림을 Aseprite로 직접 고치고, 에이전트 없이 앱이 검사만 다시 돌려 결과를 보이게 합니다. 04에는 이미 백엔드가 있습니다: `makerReflectTouchAseprite` → `touch.py --reflect-aseprite`(`main/maker/ipc.ts:501-531`, `touch.py:522-675`)가 저장한 픽셀을 이유 「Aseprite에서 손질」인 손질(patch)로 바꾸고 검사를 다시 계산합니다. 단추가 「고칠 곳 표시」 대화상자(`renderer/assets/maker/progress/DesignMarkup.tsx:98-112`) 안에 숨어 있을 뿐입니다. 07 방향 그림과 애니메이션에는 이 길이 없고, 지금은 다시 검사하면 오히려 손수정이 지워지거나(07 `--check`가 `.aseprite`를 새로 만듦, `directions.py:292-294`) 요청이 「실패」로 보입니다(애니메이션, `animation.ts:593-596`, `743`).

원칙: 「원래와 같음」 성격의 검사(04 aseprite, 07과 애니메이션의 Aseprite=PNG)는 계속 확정을 막습니다. 대신 손수정을 손질 기록으로 남겨 「원래」 안에 넣습니다(04의 방식, `touch.py:578-582`). 다시 검사는 에이전트가 돌거나 기다리는 중이면 거절하고(`agents.runOf`, `agents.waiting`), 같은 에셋의 동시 실행은 `pixelSaves`(`maker/ipc.ts:211`)로 막습니다. 검사 전후에 파일 해시를 다시 확인해 검사 중 또 저장한 경우를 알립니다(`touch.py:575-576`, `588-590`과 같게).

### E1 픽셀 그림(04)

- 04 확인 화면의 안내(`Progress.tsx:1113` 근처)에 「Aseprite로 열기」(`04-touch/base.aseprite`)와 「Aseprite에서 고친 것 반영」을 바로 둡니다. 후자는 기존 `makerReflectTouchAseprite`를 부릅니다.
- `watch.ts`는 이미 `04-touch/base.aseprite`를 봅니다. 저장한 파일이 마지막 반영과 다르면 단추 옆에 「Aseprite에서 저장한 것이 아직 반영되지 않았습니다」를 보입니다.
- 결과는 한 줄로: 「다시 검사했습니다 · 안 맞음 n · 주의 n」. 시험은 `tests/e2e/maker-preview.spec.ts:676`을 고칩니다.

### E2 방향 그림(07)

- `tools/make/directions.py <dir> --reflect-aseprite <attempt>`: 방향마다 `.aseprite`를 내보내 작업 그림과 비교하고, 차이를 `patches/<방향>/patches.json`에 이유 「Aseprite에서 손질」로 덧붙인 뒤 검사만 다시 돕니다. `.aseprite`를 새로 만들지 않습니다.
- 07은 출력 파일을 입력 해시로 기록합니다(`directions.py:309-311`). 그래서 손으로 고치면 `status.py prepare`가 입력 실패를 내고 `--check`도 거절합니다(`319-329`). 반영 모드는 반영한 해시를 새 입력으로 기록해 이 정지를 지나가야 합니다. `status.py`를 고쳐야 하면 고치기 전에 리드에게 알립니다(21-3도 `status.py`를 고칩니다).
- 앱: `maker/ipc.ts`에 04 처리기와 같은 모양의 처리기, `watch.ts`에 `07-directions/*.aseprite`, 방향 그림 확인 화면에 방향마다 「Aseprite로 열기」와 「Aseprite에서 고친 것 반영」. 지금 머리의 「Aseprite로 열기」는 첫 방향만 엽니다(`main/assets/aseprite.ts:11-28`).
- `tools/make/steps/07-directions.md`에 손수정이 있으면 에이전트가 `--check`나 `--from`으로 덮지 않는다는 규칙을 더합니다.

### E3 애니메이션 확인

- `clip.py recheck <폴더>`: `draft.aseprite`를 내보내 `review`의 검사(팔레트, 알파, 프레임, 부분 수정의 대상 밖 컷)를 다시 돌리고 `result.json`의 해시를 새로 봉인합니다. 지난 검토 글을 그대로 쓰고, 판정은 「초안」으로 두고, 다른 모델(`look`)은 부르지 않습니다(몇 분 걸림). 검사가 실패해도 요청을 「실패」로 바꾸지 않고 결과로 보입니다. 대상 밖 컷이 바뀌었으면 기존 범위 충돌 화면으로 보냅니다.
- 앱이 `clip.py`를 직접 부르는 첫 자리입니다. 제작 쪽과 같은 패턴(`execFile` + `toolEnv`, `agents/executable.ts:98`)을 씁니다.
- 앱: `renderer/assets/AnimationPanel.tsx:674`의 「Aseprite로 열기」 옆에 「고친 그림 다시 검사」. `draft.aseprite`가 `result.json`의 해시와 다를 때 보입니다. `animation.ts:743`의 「review 명령으로 다시 내보내고 검사해 주세요」 상태도 이 단추로 안내합니다. `draft.aseprite`를 감시해 다시 불러오지 않아도 알아채게 합니다.
- `tools/animate/RUNBOOK.md`에 `recheck`는 앱이 돌린다는 것과, 손수정 draft를 에이전트가 `--restart`로 밀어내지 않는다는 규칙을 적습니다.

### E4 관절과 부위 화면의 「Aseprite로 열기」

- 05·06 확인 중 머리의 「Aseprite로 열기」로 기준 그림을 고치면 관절과 부위가 「픽셀 그림 다시 요청」으로 막힙니다(`status.py:1041-1043`). 이 두 단계에서는 단추 옆에 "여기서 고치면 관절과 부위를 다시 만들어야 합니다"를 적습니다.

이번에 하지 않는 것: 06 무기 자세와 06 부위의 다시 검사(부위는 `.aseprite`를 읽어 들이지 않음, 기존 「부위 고치기」가 맡음), 05 관절(고칠 픽셀 없음).

## 21-3 등록 뒤 붙이기 (codex-b, 21-1 다음)

나중에 붙일 수 있는 것은 둘입니다. (A) 등록한 캐릭터에 방향 세트(`07-directions`, 캐릭터의 마지막 단계). (B) 등록한 무기 아이템에 자세(`06-poses`, 아이템의 마지막 단계, `spec.item.madeFor`로 켬). 캐릭터의 무기 방식(`none`/`part`/`item`)은 뼈대와 디자인을 바꾸므로 기존 「뼈대 고치기」가 맡고 이번 범위가 아닙니다.

지금은 단계를 더하는 길이 셋에서 막힙니다: 시작 뒤 `spec`과 요청 저장 거절(`usecases.ts:274`, `509`), `status.py`의 매니페스트 해시와 단계 목록 검사(`342-351`), 앱의 「기록이 이상합니다」(`shared/maker/job.ts:164-165`). 본으로 삼을 장치는 「뼈대 고치기」(`usecases.ts:584-612`, `job.ts:254-271`, `status.py:358-366`)입니다. 새 `specSha256`을 담은 결정을 남기면 `status.py`가 새 매니페스트를 받아들입니다. 등록 쪽은 다시 등록할 때 방향을 더하는 경우를 이미 처리합니다(`staticRegistration.ts:1311-1316`, `1371-1383`).

### D1 방향 세트 붙이기

- 새 use case `attachDirections`. 조건: 캐릭터, 모든 단계 끝남, 대기 중인 결정과 실행 없음, `spec.directions` 없음, 게임 시점이 옆모습이 아님, 세트가 게임 시점과 같음, 쿼터뷰면 부위 캐릭터가 아님(`status.py:323`).
- 새로 생기는 파일만 씁니다: `spec.json`의 `directions`, `requests/manifest.json`(07 추가, 새 `specSha256`), `requests/07-directions.md`, `requests/directions.json`, `07-directions/ref-*.png`. `writeRequestFiles`를 통째로 부르지 않습니다. `skeleton.json`, `style-ref.png`가 1바이트라도 달라지면 끝난 단계의 입력 검사(`status.py:983`, `1046`)에 걸립니다.
- 결정 형식 하나를 더합니다(예: `07-directions` 결정에 `extend: { specSha256 }`). `files.ts:589-595`가 읽고, `status.py`는 새 단계 목록이 옛 목록 + [07]일 때만 받아들여 07의 빈 기록을 더하고, `job.ts` `mergeJob`은 이 결정이 있으면 빠진 07을 고장이 아니라 대기로 봅니다.

### D2 화면

- 등록 에셋 화면의 「고쳐서 다시 만들기」(`AssetsTab.tsx:473`) 옆에 캐릭터는 「방향 세트 붙이기」, 무기 아이템은 「무기 자세 붙이기」를 둡니다. 붙일 수 없으면 단추 대신 이유 한 줄(「옆모습 게임은 방향 세트를 쓰지 않습니다」, 「쿼터뷰의 부위 캐릭터는 방향 세트를 붙일 수 없습니다」, 「에이전트가 작업 중입니다」)을 보입니다.
- 누르면 제작 화면으로 가서 07(또는 06)이 대기에 섭니다. 그 뒤는 평소대로입니다: 자동 실행 설정에 따라 이어지거나 「실행」, 확인, 「확정하고 게임에 넣기」(다시 등록).

### D3 기존 동작 안내

- 방향 세트를 붙인 뒤 기존 동작에는 새 방향 그림이 없습니다. Godot `directions.gd:28-36`은 기준 동작을 뒤집어 대신 쓰고 경고합니다. 등록 영수증과 에셋 화면에 「기존 동작 n개는 새 방향 그림이 없습니다. 게임은 기준 방향을 뒤집어 씁니다.」를 보이고, 동작마다 방향 동작을 요청하는 기존 길(새 동작 요청의 방향 선택)을 가리킵니다. 방향 동작은 기준 동작이 2–16프레임이어야 합니다(`animation.ts:441`).

### D4 무기 자세 붙이기(아이템)

- D1과 같은 장치로 `held`, `madeFor`(들 캐릭터 고르기), 매니페스트에 06-poses와 `weaponTargetLength`, `requests/06-poses.md`를 더합니다. 자세 참고 그림은 지금 05 확정 때 만들어지므로(`writeWeaponPoseReferences`, `ipc.ts:322-323`) 붙일 때 직접 씁니다.
- 다시 등록할 때 게임 쪽 `item.json`에 전투 값(`combat`, `itemCombat.ts:28`)이 있으면 지금은 유지/교체를 묻고, 유지하면 `poseSet`이 빠져 검사에 실패합니다(`staticRegistration.ts:141-146`, `528`). 전투 값은 게임 것을, `poseSet`은 새 것을 쓰도록 병합합니다.
- 캐릭터에 맞추지 않고 만든 아이템은 06의 길이 검사에서 실패할 수 있습니다(W19 S1-11). 기준은 바꾸지 않고 실패 화면의 기존 다시 요청 길을 씁니다.

### D5 문서

- `docs/design/registration/ownership.md` 2.1절 표에 07과 06-poses 줄, `docs/asset-layout.md`에 `directions`, `of`, `dir`, `docs/character-maker-architecture.md` 4-2절 `StepId`에 두 단계를 더합니다.

넘기는 것: 07이 마지막인 캐릭터는 기준 그림 되살리기와 새 이름 복사 화면이 뜨지 않습니다(`characterRegistration.ts:27-28`). 붙인 뒤 관절이나 부위를 다시 할 때만 걸리므로 `followups.md`로 넘깁니다.

## 21-4 애니메이션 흐름 (codex-a, 21-2 다음)

claude-a의 `reviews/W21-walk.md`가 오면 「가장 먼저 고칠 다섯 곳」을 중심으로 이 절을 채우고 agy에게 이 절만 다시 검증받습니다. 21-1 P5와 21-2 E3에 들어간 것은 빼고 적습니다.

## 21-5 안내서 다시 찍기 (21-4 병합 뒤)

`~/Sync/game-workbench-guide`(16장, 그림 약 175장)는 Wave 19 전 화면입니다. 그 뒤 게임과 연결(Wave 19, 4단계 화면 없앰), 새 에셋 화면, 확인 화면, 실행 표시가 바뀌었습니다. 안내서 피드백 결정 7(`guide-feedback/decisions.md`: 3장과 13장에 로직 검사는 검사 애드온만 있으면 된다고 고침)도 이때 반영합니다. 찍는 방법은 `brief-manual.md`의 「캡처」를 따르고, 바뀐 장만 다시 찍습니다. 담당과 범위는 21-4가 끝날 때 정합니다.

## 묶음 사이에 겹치는 파일

21-1과 21-2가 동시에 돕니다. 21-3은 21-1 다음, 21-4는 21-2 다음입니다.

| 파일 | 나눈 구역 |
| --- | --- |
| `renderer/assets/maker/Progress.tsx` | 21-1: `WorkingStageNote`(157–180줄)와 무대 한 줄(958줄 근처). 21-2: 04 확인 안내(1113줄 근처)와 방향 그림 확인 |
| `main/maker/usecases.ts` | 21-1: `workingStage`(861–893줄). 21-3: 새 `attachDirections`(뼈대 고치기 584–612줄 옆) |
| `main/maker/ipc.ts`, `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts` | 21-2와 21-3이 각자 처리기와 채널을 끝에 더함. 기존 줄은 고치지 않음 |
| `tools/make/status.py` | 21-3: 매니페스트 받아들이기(342–366줄). 21-2: 07 입력 해시가 필요하면 리드에게 먼저 알림 |
| `main/watch.ts` | 21-2만 |
| `main/agents/*`, `renderer/ui/AgentHandoff.tsx`, `agent-handoff.css`, `shared/agents.ts` | 21-1만 |
| `renderer/assets/AnimationPanel.tsx`, `main/assets/animation.ts` | 21-2: 「고친 그림 다시 검사」(674줄 근처), 743줄 안내. 21-4는 21-2 병합 뒤 |
| `tools/animate/*` | 21-2만(21-1 P5는 명령 이름만 읽음) |
| `renderer/assets/AssetsTab.tsx`, `shared/maker/job.ts`, `main/maker/files.ts`, `main/assets/staticRegistration.ts` | 21-3만 |
| `tools/make/directions.py`, `tools/make/steps/07-directions.md` | 21-2만 |
| E2E 시험 | 바꾼 문구를 쓰는 시험은 각 묶음이 고칩니다 |

합치는 순서는 먼저 끝난 묶음부터입니다. 뒤 묶음은 최종 리뷰 전에 main 위로 다시 맞춥니다. 목록에 없는 파일이 다른 묶음과 겹치면 고치지 말고 리드에게 알립니다.

## 공통 규칙

- 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 고치지 않습니다. 실제 앱으로 확인할 때는 `~/agent-lab/games/.wb-overnight/` 아래 복사본을 쓰고, 확인용 앱 설정에는 복사본만 넣습니다. 앱은 한 번에 하나만 띄웁니다(`app.lock`). claude-a가 걸어 보기로 앱을 쓰는 동안은 띄우지 않습니다.
- 화면 규칙: 상태는 글자로 보이고 테두리나 줄무늬로 표시하지 않습니다(사이드바 색 칩만 예외). 재생하거나 고르거나 펼칠 때, 그리고 실행 중 작업 줄이 바뀔 때 화면의 다른 부분이 움직이지 않습니다. 사용자에게 보이는 글은 한국어로 짧게 쓰고 내부 파일 이름, 영어 ID, 도구 이름을 쓰지 않습니다.
- 확정한 기준 그림과 사람의 Aseprite 손수정을 보존합니다(CLAUDE.md). 손수정을 지우는 길을 새로 만들지 않습니다.
- 시험은 묶음에 걸린 단위 시험, Python 시험, E2E 파일만 돌리고 결과 숫자를 노트에 적습니다. 버그를 고칠 때는 실패하는 시험을 먼저 만듭니다. TypeScript에 `any`를 쓰지 않습니다. 중첩 if 대신 early return.
- 작업(번호)마다 커밋합니다. push하지 않습니다. 작업 노트 `docs/design/app-update/notes/W21-<묶음>.md`(한 일, 바꾼 파일, 시험 숫자, 남은 것)를 쓰고 커밋합니다. 끝나거나 막히면 `agent-team send claude-b`로 브랜치, 커밋, 시험 숫자를 보고합니다.
- 드문 경우는 쫓지 않고 노트의 남은 것에 적습니다.
