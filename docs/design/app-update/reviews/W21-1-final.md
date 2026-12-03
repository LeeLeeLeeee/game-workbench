막을 것 0, 고칠 것 0, 넘길 것 2

# Wave 21-1 최종 리뷰 (진행 보이기)

- 대상: `app/w21-1` 8b7c22cf (바탕 main 7a4e5e88), `git diff 7a4e5e88...app/w21-1`
- 기준: `plan-wave21.md` 「21-1」 P1–P5와 「묶음 사이에 겹치는 파일」 표, `notes/W21-1.md`
- 방법: diff와 `git archive`로 꺼낸 브랜치 파일만 읽었습니다. 작업 폴더는 건드리지 않았고, 시험과 앱은 돌리지 않았습니다. P5의 실제 명령 모양은 지금 하고 있는 W21 걸어 보기의 작업 기록(에이전트 실행 4건)과 맞춰 보았습니다.
- 줄 번호는 `app/w21-1` 기준입니다.

## 넘길 것

### 1. 같은 도구 대기가 연달아 오면 「n분째」가 처음부터 다시 세지 않습니다

「그림 AI에 요청하는 중 · n분째」는 실행 기록의 `activityAt`(작업 줄 글이 마지막으로 바뀐 시각)부터 셉니다(`AgentHandoff.tsx:110-111`). 이 시각은 글이 바뀔 때만 새로 정해집니다(`runner.ts:554-555`). 그런데 에이전트가 `gen.sh`를 끝내고 곧바로 다음 `gen.sh`를 부를 수 있습니다. 06 무기 자세에서 자세 넷을 차례로 받는 경우가 그렇습니다. 두 호출 사이에 「생각하는 중」 같은 다른 글이 끼지 않으면 글이 그대로라서, 경과가 첫 호출부터 이어서 늘어납니다. 계획은 "그 일의 경과"를 세라고 했습니다.

Claude Code는 보통 두 호출 사이에 `thinking_tokens`를 보내고, 작업 줄이 「생각하는 중」으로 바뀌므로 그때는 다시 셉니다. 사이에 생각이 끼지 않는 것은 주로 한 메시지에서 `gen.sh`를 여러 번 함께 부를 때라서 넘깁니다.

### 2. 걸어 보기에서 본 명령 하나가 표에 없습니다

W21 걸어 보기의 작업 기록에 나온 `clip.py` 하위 명령 12가지는 모두 P5 표(애니메이션 명령과 partrig 도구를 사람 말로 바꾸는 표)에 있습니다: `heartbeat`, `look`, `review`, `import`, `start`, `rigplan`, `rigbuild`, `rigwhere`, `rigoutline`, `guide`, `pose`, `patch-frames`. partrig 도구 6가지(`anim_pixels`, `anim_copy`, `anim_render`, `anim_patch`, `anim_read`, `anim_shift`)도 모두 있습니다.

표에 없는 것은 `tools/agent/run python3 tools/make/human_check.py …`(2번) 하나입니다. 지금은 「명령 실행 중」으로 보입니다. 계획대로 걸어 보기 표(`reviews/W21-walk.md`)가 오면 함께 맞추면 됩니다.

## 리드가 특히 보라고 한 것

| 물은 것 | 결과 | 근거 |
| --- | --- | --- |
| `emit`을 건너뛰는 조건이 기록 줄, 경고, 거절의 변화를 막지 않는지 | 막지 않습니다. 화면에 보낼지는 `visibleChange`가 정합니다. 이 값은 경고나 거절 수가 바뀌었을 때, 작업 줄 글이 바뀌었을 때, 마지막 기록 줄이 새 줄로 바뀌었을 때 참입니다. 기록 줄은 `note()`가 넣을 때마다 새 객체라서, 같은 글이 다시 와도 새 줄로 셉니다. 확인 지점 뒤의 거절만 기록하는 길(`logOnly`)도 기록 줄을 넣으므로 화면에 보냅니다. 경고·거절, 작업 줄 글, 기록 줄이 모두 그대로이면 30초에 한 번만 보냅니다 | `runner.ts:552-557` |
| `movedAt`, `activityAt`이 다시 그려져도 맞게 세는지 | 맞게 셉니다. `movedAt`(에이전트가 마지막으로 무엇이든 출력한 시각)과 `activityAt`은 실행 기록에 들어 있습니다. `view()`와 `runner.get()`이 그 값을 그대로 내주므로, `AgentHandoff`가 다시 그려지면 받은 시각부터 다시 셉니다. 화면에 보내는 것을 30초로 줄여도 `movedAt`은 출력 줄마다 메모리의 실행 기록에 적힙니다. 다시 그려진 화면은 이 기록을 `runner.get()`으로 새로 읽으므로 최신 값을 받습니다. 단위 시험이 15초 간격의 같은 글은 보내지 않고, 30초째에는 보내며, `movedAt`은 줄마다 바뀌는 것을 확인합니다 | `runner.ts:130-131`, `520`, `agent-runner.test.ts` 추가분 |
| 작업 줄 두 줄 고정과 진행 수 줄이 실행 중 화면을 밀지 않는지 | 밀지 않습니다. 작업 줄은 `block-size: 3em`(12px × 1.5 × 2줄)으로 높이를 고정하고 두 줄에서 자릅니다. 「마지막 출력」 줄은 비어 있을 때도 한 줄 높이를 차지합니다. E2E가 긴 글이 들어오기 전후로 작업 줄 높이와 「멈추기」의 y를 비교합니다. 진행 수 줄(P3)은 06 무기 자세 단계에서는 처음부터 「자세 4개 중 0개」가 나오고, 07 방향 단계에서는 요청을 저장할 때 `requests/directions.json`이 이미 있어(`usecases.ts:561`) 처음부터 나옵니다. E2E가 「방향 2개 중 0개」에서 「1개」로 바뀔 때 높이가 같은지 확인합니다 | `agent-handoff.css:14-15`, `AgentHandoff.tsx:162-163`, `Progress.tsx:179`, `agent-runner.spec.ts`·`maker-preview.spec.ts` 추가분 |
| P5 표가 Codex(`tools/agent/run` 없는 `clip.py`)와 Claude·Codex·agy의 partrig 도구에 모두 걸리고, 작업 기록에는 원래 이름이 남는지 | 걸리고 남습니다. `clip.py` 정규식은 `tools/agent/run`과 `python3`을 모두 생략해도 잡습니다. 단위 시험은 맨 명령과 셸로 감싼 `tools/agent/run` 명령 두 모양을 하위 명령 15개 모두에 대해 봅니다. partrig는 세 곳이 같은 `mcpActivity()`를 부르고, 사람 말은 작업 줄(`activity`)에, 원래 도구 이름은 작업 기록(`log`)에 둡니다. 시험이 세 제공자 모두 `log: '도구 사용: …anim_*'`인지 확인합니다. `heartbeat`는 기록에만 남고 작업 줄을 바꾸지 않습니다 | `activity.ts:73-104`, `192`, `260`, `311-314`, `agent-activity.test.ts` |

## 그 밖에 확인한 것

- **P1:** `thinking_tokens`는 `log: null`이라 기록 줄을 늘리지 않습니다(`activity.ts:245`). 작업 줄 글이 「생각하는 중」으로 이미 같으면 위 조건에 따라 화면에 보내지 않습니다.
- **P2:** 「마지막 출력 n분 전」은 5분부터 채우고, 도구를 기다린 경과는 1분부터 붙입니다. 앱이 다시 켜져 이어 받은 실행은 두 시각을 비웁니다(`runner.ts:444`). 계획대로 이 경우는 다루지 않았습니다.
- **P3:** 이미 받은 자세나 방향을 셉니다. `listFiles`가 `06-poses/sources/held-v1.json`처럼 단계 폴더 이름을 붙여 주므로 정규식이 맞습니다. 같은 자세의 v1과 v2는 하나로 셉니다. 다시 요청해서 `_attempt-n/`으로 옮겨진 기록은 세지 않습니다(`listFiles`가 하위 폴더를 읽지 않음). 단위 시험이 이 경우들을 모두 확인합니다. 06은 단계 지침(`steps/06-poses.md`)대로 자세 넷을 모두 받으므로 `WEAPON_POSES`로 세는 것이 맞습니다.
- **겹침:** 바꾼 파일은 모두 겹침 표의 21-1 구역 안에 있습니다(`Progress.tsx`의 `WorkingStageNote`와 958줄 근처 무대 줄, `usecases.ts` `workingStage`, `contracts/maker.ts`의 새 필드, `main/agents/*`, `AgentHandoff.tsx`, `agent-handoff.css`, `shared/agents.ts`). `git merge-tree`로 main, `app/w21-2`, `app/w21-3`과 각각 합쳐 보았고 충돌은 없습니다.
- **코드 규칙:** 더한 TS 줄에 `any`는 없습니다.
