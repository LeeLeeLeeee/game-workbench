# Wave 23 계획: 바뀐 컷 표시, 동작 목록 상태 글과 대기 요청 모두 실행, 검사에 걸린 방향 그림 반영, 무기 자세 손수정 반영

2026-12-04 · 리드·계획 claude-b. Wave 22 보고의 다음 후보 넷을 사용자가 모두 골랐습니다("1, 2, 3, 4 다 해야제. 우선 거기까지 하고 코드 정리 함 가자"). 사용자 지시는 그대로입니다: "완벽 말고 어느 정도까지만, UI/UX와 제작 흐름 개선에 집중". 그림 품질과 검사 기준은 올리지 않습니다. 네 묶음을 합친 뒤 코드 정리 묶음(23-5)을 따로 계획합니다.

재료는 리드가 시킨 코드 조사 셋입니다. 파일:줄은 조사에 있고, 이 계획은 무엇을 어디까지 할지만 정합니다. agy 검증(`reviews/W23-plan-agy.md`: 틀린 곳 4, 빠진 것 6, 겹침 3, 줄일 것 3)을 모두 반영한 판입니다. 줄인 것: 실행 중 무대의 범위 밖 바뀜 글, 「모두 실행」 확인 창, 일반 요청의 빈 둘째 줄.
- `research/w23-changed.md`: 「n번을 새로 그림」의 출처(`result.json`의 `revision`), 실행 중 프레임 비교, 칸 글
- `research/w23-queue.md`: 동작 목록 줄 글이 만들어지는 곳, 오케스트레이터 대기열, 「모두 실행」 단추 자리
- `research/w23-reflect.md`: 07 실패 방향의 편집본과 해시, 06 반영 설계와 함정

## 팀과 흐름

| 역할 | 담당 |
| --- | --- |
| 계획 | claude-b(리드) |
| 계획 검증 | agy |
| 구현 | codex-a, codex-b |
| 최종 리뷰 | claude-a: 묶음을 main에 합치기 전 |

묶음마다 구현 → claude-a 최종 리뷰 → 리드 실제 앱 확인 → main 순서입니다. 리드 확인은 흐름이 끝까지 이어지는지까지만 봅니다. 남은 작은 흠은 `followups.md`로 넘깁니다. 시험은 묶음에 걸린 것만 돌리고, 모든 묶음이 끝난 뒤 리드가 `npm run test:all`을 한 번 돌립니다. 보고 전에 `npm run typecheck`를 꼭 돌립니다(Wave 22에서 보고와 달리 타입 검사가 실패해 병합을 되돌렸습니다).

| 묶음 | 담당 · 작업 폴더 · 브랜치(main에서 새로) | 내용 |
| --- | --- | --- |
| 23-1 바뀐 컷 표시 | codex-a · `~/agent-lab/game-workbench-w14-a` · `app/w23-1` | C1–C3 |
| 23-2 동작 목록 상태 글, 대기 요청 모두 실행 | codex-a, 23-1 다음 · `app/w23-2` | Q1–Q4 |
| 23-3 검사에 걸린 방향 그림도 손수정 반영 | codex-b · `~/agent-lab/game-workbench-w13-a` · `app/w23-3` | D1–D3 |
| 23-4 무기 자세 손수정 반영 | codex-b, 23-3 다음 · `app/w23-4` | P1–P5 |

## 23-1 바뀐 컷 표시 (codex-a)

부분 수정 요청(`request.json`에 `targetFrames`)만 표시합니다. 처음 요청과 전체 다시 요청은 비교 기준(보존 사본 `.baseline/draft.aseprite`)이 없어 지금처럼 둡니다.

### C1 검토 화면 프레임 띠
- 새 IPC나 새 계산 없이 이미 받는 `job.facts.revision`(`redrawn`, `retimed`)을 씁니다. 이 값은 `clip.py review`가 보존 사본과 실제 픽셀과 시간을 비교해 쓴 것입니다.
- 부분 수정 요청(`job.facts.revision`이 있음)일 때만 `ClipFrames` 칸 버튼 안에 높이를 고정한 둘째 줄(한 줄, 말줄임)을 모든 칸에 그립니다. `redrawn`이면 「바뀜」, `retimed`에만 있으면 「시간 바뀜」, 나머지는 빈칸입니다. 같은 요청 안에서 고르든 재생하든 칸 높이가 같아야 합니다. 일반 요청은 둘째 줄을 그리지 않아 무대 높이를 지킵니다. `aria-describedby`에는 글이 있는 칸만 둘째 줄 id를 잇습니다.

### C2 실행 중 비교
- `AnimationLiveFrames`에 `changed?: number[]`(1부터)를 더합니다. 부분 수정이 아니거나, 보존 사본이 없거나, 내보내기나 해독이 실패하면 필드를 뺍니다(기존 단위 시험의 `toEqual({ sheet: null, inherited: false })`가 그대로 통과해야 함).
- `getAnimationScopeBaseline`의 내보내기 부분을 함수로 빼서 함께 씁니다. `exportLiveDraft`는 지금 `game`을 받지 않으므로 `getAnimationLiveFrames`에서 내려 주어 `preservedDraft(game, dir)`를 부릅니다.
- 보존 사본의 프레임별 해시는 보존 사본 sha와 프레임 크기·수를 키로, `liveSheets`처럼 상한을 둔 캐시에 둡니다. 실패는 영구 캐시하지 말고 재시도 간격(예: 1분)을 둡니다(Aseprite가 멈췄을 때 갱신마다 120초를 다시 기다리지 않되, 일시 오류로 앱을 다시 켤 때까지 표시가 사라지지 않게).
- 작업본 sha가 보존 사본 sha와 같으면(`inherited`) 작업본은 무대에 그리려고 지금처럼 내보내고, 보존 사본은 따로 내보내지 않습니다. 이때 내보낸 작업본의 프레임 해시를 보존 사본 캐시에 미리 넣고 `changed: []`를 돌려줍니다. 그러면 작업본이 처음 바뀔 때 Aseprite를 두 번 연속 돌리지 않습니다.
- 작업본 쪽은 이미 메모리에 있는 내보낸 바이트로 프레임 해시를 구하고, `changed`를 `liveSheets` 캐시 항목에 함께 둡니다. 비교 규칙은 `tools/animate/clip_pkg/scope.py`의 RGBA 바이트 비교와 같게 합니다. 무대 표시가 나중 검사 판정과 맞아야 합니다.
- 보존 사본 내보내기는 같은 요청의 직렬 줄 안에서 작업본 내보내기 다음에 돌립니다. 별도 IPC로 받지 않습니다(늦은 응답 문제).

### C3 실행 중 무대 글
- 렌더러는 `changed`를 그림과 함께 한 번에 바꿉니다(22-1의 깜박임 방지와 같은 `loaded`). 해독 실패 때 이전 그림을 두는 규칙을 글에도 적용합니다.
- 칸 글: 바뀐 컷은 「3 · 바뀜」, 나머지는 지금 글(「3 · 수정 대상」, 「3」, 「3 · 아직」). 대상 밖 컷이 바뀌는 일은 도구(`anim_*`, `apply_frames`)가 이미 막아 드물므로 따로 나누지 않습니다. 긴 글은 `title`에 둡니다. 칸 글은 한 줄 말줄임을 유지해 줄이 바뀌지 않게 합니다.
- 상태 줄: 분기 순서는 `inherited` 먼저입니다(지금 「이어받은 작업본 · 아직 바뀐 컷 없음」 그대로). 그다음 `changed`가 있으면 검토 화면과 같은 문장을 씁니다. 문장은 `revisionSummary`와 함께 쓰는 순수 함수 하나로 만듭니다.
  - 「3, 6번을 새로 그림 · 나머지 14컷은 그대로」
  - 이어받은 작업본이 아닌데 바뀐 컷이 없음(시간만 바뀜 등): 「아직 그림이 바뀐 컷 없음」
  - `changed`가 없는 요청: 지금 글 그대로
- E2E `animation.spec.ts`의 「지금까지 만든 프레임 16컷」 확인을 새 글로 바꾸고, 검토 띠의 「바뀜」 칸을 확인합니다.

## 23-2 동작 목록 상태 글, 대기 요청 모두 실행 (codex-a, 23-1 다음)

### Q1 상태 값
- `AnimationView`에 `queued?: number`(대기열 자리, 0부터)와 `lastRun?: AgentRunState`를 더합니다. `lastRun`은 `animationView`의 `run?.state`로, `queued`는 `animationNotice`에서 `agents.queuedOf(target)`로 채웁니다. 대기열이 바뀌면 이미 maker 변경 알림이 나가므로 새 갱신 경로는 만들지 않습니다.

### Q2 줄 글 (할 일 탭의 말에 맞춤)
| 조건 | 지금 | 바꿀 글 |
| --- | --- | --- |
| `requested`, 대기열에 있음 | 멈춤 · 실행 전 | 대기 n번째 |
| `requested`, 실행 기록 없음 | 멈춤 · 실행 전 | 실행 기다림 |
| `requested`, 마지막 실행 `stopped` | 멈춤 · 실행 전 | 멈춤 |
| `requested`, 마지막 실행 `failed` | 멈춤 · 실행 전 | 멈춤 · 실행 실패 |
| `superseded` | 멈춤 · 이전 요청 | 이전 요청 |
| 옛 그림 기준, 실패, 응답 없음 | 그대로 | 그대로 |

- 「최신 요청 · 」 앞말은 둡니다. 화면 머리 상태 줄(`AnimationPanel.tsx`의 stale 덮어쓰기)도 대체된 요청은 「이전 요청」으로 바꿉니다. 줄 `title`은 main의 `label` 대신 같은 `jobState`를 써서 한 곳에서 나오게 합니다.
- 방향 요약 줄의 「실행 대기」를 「실행 기다림」으로, 대기열에 있으면 「대기」로 바꿉니다.
- 깨지는 E2E(`animation.spec.ts`의 「실행 전」, 「위 실행 대기」 확인)를 고칩니다.

### Q3 손으로 넣는 대기열
- 지금 대기열은 자동 실행 전용이라 자동 실행을 끄면 비워지고, 손으로 누른 「실행」은 3건 제한을 받지 않습니다. 오케스트레이터에 대상 여럿을 대기열에 넣는 메서드와 IPC 하나를 더합니다.
- 대기열 항목에 손으로 넣었다는 표시를 둡니다. 자동 실행을 끄거나 꺼져 있어도 손 항목은 버리지 않고, 3건 제한 안에서 넣은 순서대로 시작합니다. 이미 돌거나 시작 중이거나 대기열에 있는 대상은 건너뜁니다.
- main은 누른 순간의 할 일 목록으로 대상을 다시 거릅니다. 늦게 시작한 항목이 실패하면 `runner.recordFailure`로 남겨 「멈춤 · 실행 실패」와 할 일에 이유가 보이게 합니다. 시작 직전에 사용자가 취소하거나 멈춘 경우(`STOPPED_BEFORE_START`)는 실패로 남기지 않습니다.
- 자동 실행이 꺼졌을 때 `drainQueue`는 지금 대기열을 통째로 버립니다. 자동 항목만 버리고 손 항목은 계속 꺼내도록 고치고, 순번이 당겨진 남은 항목에 `notifyQueue`를 보냅니다(다른 화면의 「대기 n번째」 갱신).
- 대기열에서 빼서 시작하는 동안(`starting`, 몇 초)은 `queuedOf`와 `runOf`가 둘 다 비어 있습니다. `animationNotice`가 시작 중인 대상을 작업 중으로 다루어, 「모두 실행」 직후 그 요청이 잠깐 「실행 기다림」으로 돌아가거나 단추 수에 다시 잡히지 않게 합니다.
- 단위 시험(`tests/unit/agent-queue.test.ts`): 자동 실행이 꺼진 상태에서 손으로 넣은 5건 중 3건만 시작, 설정을 바꿔도 손 항목이 남음, 끝날 때마다 다음 것이 시작됨.

### Q4 화면
- 동작 목록 「새 동작」 묶음 머리에 「실행 기다림 n건 모두 실행」 단추를 둡니다. 대상은 이 에셋의 애니메이션 요청 중 `requested`, 기준 그림 그대로, 대체되지 않음, 실행 기록 없음, 대기열 밖입니다. 멈춘 실행과 실패는 넣지 않습니다. 2건 이상일 때 보이고, 자동 실행 설정과 상관없이 수로만 정합니다.
- 묶음 머리 높이를 「빠진 방향 모두 요청」 칸과 같은 높이로 고정하고, 2건 미만일 때도 단추 자리를 `visibility: hidden`으로 남깁니다. 확인 창 없이 누르면 바로 대기열에 넣습니다(이미 만든 요청을 3건 제한 대기열에 올릴 뿐이고, 요청마다 「대기 취소」로 되돌릴 수 있음). 단추 `title`에 「에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.」를 둡니다. IPC가 바로 거절한 경우만 같은 자리에 한 줄로 보입니다.
- 대기열에 있는 요청 화면은 제작 화면처럼 합니다: 머리의 「실행」을 숨기고, 옆 패널(`AgentHandoff` 자리)에 대기 안내와 「대기 취소」를 둡니다. `AgentHandoff`는 `startInHead`가 꺼지면 옆 패널에 자기 「실행」 단추를 그리므로, 대기 중에는 이 단추가 되살아나지 않게 막습니다. 지금은 대기 중에 「실행」을 누르면 대기열을 건너뛰어 3건을 넘겨 시작합니다.

## 23-3 검사에 걸린 방향 그림도 손수정 반영 (codex-b)

### D1 편집본과 해시
- `directions.py`에서 막는 검사에 실패한 방향에도 `<방향>.aseprite`를 만들고, 검사 결과와 상관없이 출력 해시를 status.json inputs에 남깁니다(조사의 두 줄 변경). 그러면 22-3의 `--reflect-aseprite`, 앱의 저장 감지, 확정 끄기, 방향 줄 「Aseprite로 열기」가 그대로 켜집니다. 해시가 남으므로 에이전트의 `--check`가 사람이 고친 편집본을 덮지 못하게 됩니다.
- 확정은 여전히 모든 막는 검사 통과가 필요합니다(`gateChecks: "all"`). 실패한 그림이 등록되는 길은 생기지 않습니다.

### D2 시험과 지침
- `test_directions.py`: 실패한 방향에도 편집본과 해시가 생김. 그 편집본을 고쳐 반영하면 통과하고, 확정 결정 뒤 prepare가 done으로 만듦.
- `steps/07-directions.md`: 편집본이 검사 결과와 상관없이 나온다고 고칩니다.

### D3 방향 줄 실패 글
- 막는 검사에 실패한 방향은 그 방향 줄의 배지 글자(「안 맞음」, `BadgeTier` `'stopped'`)와 기존 설명 칸에 무엇이 틀렸는지 적습니다(예: 「팔레트 밖 3칸」). `directions.py`의 `detail`은 앞에 방향 이름(「위 · 」)이 붙어 있으므로 줄 이름과 겹치지 않게 떼고 씁니다. 실패할 때만 새 줄을 끼우지 않습니다. 「자세히」를 펼치지 않아도 어느 방향을 고칠지 보이게 하는 것이 목적입니다.
- E2E는 `maker-preview.spec.ts` 끝에 새 시험을 더합니다: 실패 방향의 열기 단추, 저장 뒤 반영 안내와 확정 꺼짐, 반영 뒤 결과 줄.

## 23-4 무기 자세 손수정 반영 (codex-b, 23-3 다음)

### P1 기록
- `poses.py`가 `export.json`을 쓸 때 원본 판 번호(`version`)를 함께 씁니다. `version`이 없는 옛 기록은 반영을 거절하고 「다시 요청」을 안내합니다. `test_poses.py`의 `export.json` 비교를 함께 고칩니다.

### P2 `poses.py --reflect-aseprite ATTEMPT`
- 진입 조건은 07의 `reflection_basis`를 본뜹니다: 06이 확인 대기, 시도 번호 일치, 앞 단계 done, 처리 안 된 결정 없음, 바뀐 입력 없음, `export.json`을 읽을 수 있고 기록 해시가 지금 편집본과 다름. `require_pose_step`은 쓰지 않습니다(모두 통과한 확인 대기에서 막히므로).
- 자세마다 지금 그림(`patched_pose`)이 `<char>.poses.png`의 해당 칸과 같은지 확인합니다. 해시를 확인하고 편집본을 내보낸 뒤 해시를 다시 확인합니다. 프레임 수 4, 시트 크기 `(size×4, size)`, 자리 `i×size`를 봅니다. 이 확인은 `tools/animate`에서 가져오지 말고 `reflect.py`에 작은 함수로 둡니다.
- **함정:** `export_animation`은 알파 0인 칸의 RGB를 0으로 맞추지 않습니다. `reflected_patches`에 넘기기 전에 쓰기 가능한 복사본(`np.array(..., copy=True)`)에서 맞춥니다. 맞추지 않으면 반영이 늘 반투명 거절로 끝납니다.
- 반영 명령은 07처럼 검사가 실패해도 종료 코드 0으로 끝내고 결과 JSON을 출력합니다. 앱(`ipc.ts`)은 0이 아닌 종료를 오류로 보고 출력 전체를 화면에 띄웁니다.
- 자세마다 `reflected_patches`로 패치를 만들고, 쓰기 직전에 진입 조건을 다시 비교한 뒤 `patches/<자세>/patches.json`에 덧붙입니다.

### P3 다시 검사
- `run`의 검사·출력 부분(review 그림을 만드는 146행 부근부터 끝까지)을 `require_pose_step`과 `begin` 없이 부르는 갈래를 만듭니다. `run` 끝의 `except`는 status를 `failed`로 덮으므로, 반영 갈래는 이 경로를 타지 않게 분리해 오류가 나도 확인 대기 상태를 남깁니다.
- 이 갈래는 편집본을 다시 만들지 않고, 편집본을 outputs에 넣고, 내보내기 전 해시와 `version`으로 `export.json`을 씁니다. 셋 다 검사 결과와 상관없이 합니다. 사용자 `.aseprite`는 다시 쓰지 않습니다.
- 자세별 검사, 시트, `item.json`, review 그림, 손에 쥔 그림은 다시 만들고, Aseprite 왕복과 다른 모델 보기는 건너뜁니다.

### P4 앱
- `makerReflectAseprite`가 `06-poses`도 받게 하고 스크립트를 `poses.py`로 고릅니다. 지금 확인 분기의 거절 문구가 07(「현재 방향 그림 확인에서만…」)로 고정돼 있으니 단계마다 맞는 문구로 나눕니다. 반영 안내 문구 `poseAsepriteUnexportedMessage`를 반영 안내(「Aseprite에서 저장한 무기 자세가 반영되지 않았습니다.」)로 바꿉니다.
- `Progress.tsx`의 반영 줄과 단추를 07·06 확인 대기로 넓힙니다. 06 글 줄 자리에 07과 같은 모양으로 두고, 글 줄과 단추를 확인 대기 내내 그려(할 말이 없으면 빈칸, 반영할 것이 없으면 단추 끔) 줄이 나타났다 사라지지 않게 합니다. 반영 중에는 단추 글자를 바꾸지 않고 끄기만 합니다.
- E2E `maker-preview.spec.ts`의 06 시험(옛 문구, 「반영 단추 0개」)을 반영 흐름 시험으로 다시 씁니다.

### P5 손수정 보호
- 06은 검사가 실패한 확인 대기가 에이전트 차례라, 「실행」을 누르면 `poses.run`이 편집본을 새로 만들어 반영하지 않은 저장을 덮을 수 있습니다. `--outline-accept`도 패치를 덮어써 뒤의 반영 확인을 깹니다.
- `require_pose_step` 안(곧 `begin` 전)에서 `export.json` 해시와 지금 편집본이 다르면 「Aseprite에서 저장한 무기 자세를 먼저 반영하세요」로 멈춥니다. `begin` 뒤나 `try` 안에서 멈추면 `except`가 status를 `failed`로 덮으므로 위치가 중요합니다. 두 경로(보통 `run`, `--outline-accept`)가 한 번에 막힙니다. `steps/06-poses.md`에 반영 명령을 적습니다.

## 묶음 사이에 겹치는 파일

23-1과 23-3이 동시에 돕니다. 23-2는 23-1 다음, 23-4는 23-3 다음입니다. codex-a 쪽(애니메이션, 오케스트레이터)과 codex-b 쪽(제작 06·07)은 거의 겹치지 않습니다.

| 파일 | 나눈 구역 |
| --- | --- |
| `main/assets/animation.ts` | 23-1: 실행 중 내보내기와 보존 사본 비교. 23-2: `animationView`의 `lastRun` |
| `renderer/assets/AnimationPanel.tsx` | 23-1: 실행 중 무대, `ClipFrames`, `revisionSummary`. 23-2: 머리 상태 줄, 대기 중 「대기 취소」 |
| `shared/animation.ts` | 23-1: `AnimationLiveFrames.changed`. 23-2: `AnimationView.queued`, `lastRun`. 새 필드만 더함 |
| `renderer/assets/AssetsTab.tsx`, `renderer/assets/asset-sheet.css`, `main/agents/*`, `shared/agents.ts`, `renderer/ui/AgentHandoff.tsx`, `main/assets/ipc.ts`의 `animationNotice` | 23-2만 |
| `renderer/assets/animation.css` | 23-1만 |
| `tests/e2e/animation.spec.ts` | 23-1: 부분 수정 실행 중 무대와 검토 띠. 23-2: 「실행 전」, 「위 실행 대기」 확인과 모두 실행 시험. 같은 사람이 차례로 하므로 23-2는 23-1 병합 뒤 main 위에서 |
| `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts` | 23-2가 채널 하나를 끝에 더함. 23-4는 기존 `makerReflectAseprite`를 넓히고 새 채널을 만들지 않음 |
| `tools/make/directions.py`, `tests/test_directions.py`, `steps/07-directions.md`, `renderer/assets/maker/DirectionsOutput.tsx` | 23-3만 |
| `tools/make/poses.py`, `tools/make/reflect.py`, `tests/test_poses.py`, `steps/06-poses.md`, `main/maker/ipc.ts`, `shared/contracts/maker.ts`, `renderer/assets/maker/Progress.tsx` | 23-4만 |
| `tests/e2e/maker-preview.spec.ts` | 23-3은 파일 끝에 새 시험을 더함. 23-4는 06 시험(파일 끝 부근)을 다시 씀. 23-4는 23-3이 main에 합쳐진 뒤 main 위에서 시작하거나 다시 맞춤 |
| `tests/unit/animation.test.ts` | 23-1, 23-2가 각자 파일 끝에 새 describe를 더함 |

합치는 순서는 먼저 끝난 묶음부터입니다. 뒤 묶음은 최종 리뷰 전에 main 위로 다시 맞춥니다. 목록에 없는 파일이 다른 묶음과 겹치면 고치지 말고 리드에게 알립니다.

## 공통 규칙

- 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 고치지 않습니다. 실제 앱으로 확인할 때는 `~/agent-lab/games/.wb-overnight/` 아래 복사본을 쓰고, 확인용 앱 설정에는 복사본만 넣습니다. 앱은 한 번에 하나만 띄웁니다(`app.lock`).
- 화면 규칙: 상태는 글자로 보이고 테두리나 줄무늬로 표시하지 않습니다. 재생하거나 고르거나 펼칠 때, 그리고 실행 중 작업 줄이나 무대가 바뀔 때 화면의 다른 부분이 움직이지 않습니다. 사용자에게 보이는 글은 한국어로 짧게 쓰고 내부 파일 이름, 영어 ID, 도구 이름을 쓰지 않습니다.
- 확정한 기준 그림과 사람의 Aseprite 손수정을 보존합니다(CLAUDE.md). 손수정을 지우는 길을 새로 만들지 않습니다.
- 시험은 묶음에 걸린 단위 시험, Python 시험, E2E 파일만 돌리고 결과 숫자를 노트에 적습니다. 보고 전에 `npm run typecheck`를 돌립니다. 버그를 고칠 때는 실패하는 시험을 먼저 만듭니다. TypeScript에 `any`를 쓰지 않습니다. 중첩 if 대신 early return.
- 작업(번호)마다 커밋합니다. push하지 않습니다. 작업 노트 `docs/design/app-update/notes/W23-<묶음>.md`(한 일, 바꾼 파일, 시험 숫자, 남은 것)를 쓰고 커밋합니다. 끝나거나 막히면 `agent-team send claude-b`로 브랜치, 커밋, 시험 숫자를 보고합니다.
- 드문 경우는 쫓지 않고 노트의 남은 것에 적습니다.

## 넘기는 것

- 처음 요청과 전체 다시 요청의 바뀐 컷 비교, 바뀐 컷을 보존 사본 컷과 나란히 보기(23-1).
- 할 일 탭 「실행 기다림」 묶음 머리의 「모두 실행」(23-2와 같은 IPC로 나중에), 제작·실험 작업의 「모두 실행」.
- 06에서 에이전트 검사가 실패해 편집본이 outputs에 없을 때 머리의 「Aseprite로 열기」가 PNG를 여는 문제(23-4).
- 06 끝점(tip)을 앱에서 고치는 길. 날 위치를 바꾼 손수정이 끝점 검사에 걸리면 다시 요청해야 합니다(23-4).
- 확정 단추가 검사 통과 때만 머리에 나타나 머리 줄이 바뀌는 문제(모든 단계 공통).
