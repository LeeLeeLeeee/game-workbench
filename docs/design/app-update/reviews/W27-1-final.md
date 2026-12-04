# W27-1 최종 리뷰 · 떨어진 디자인 후보 고르기

대상: `~/agent-lab/game-workbench-w13-a` 브랜치 `app/w27-1`, 커밋 `9ae4f5e3`(main `64c626a3`에서 커밋 1개). 리뷰 claude-a, 2026-12-04.

합치기 전 꼭 고칠 것 0건. 넘길 것 4건.

넘길 것 넷은 모두 결정이나 손수정을 잃지 않는 표시 문제이거나, 고른 뒤 파일이 바뀌어야 나는 드문 경우라 `followups.md`로 넘겨도 됩니다.

계획 「27-1」과 「agy 검증 반영」 절의 27-1 항목(R1–R5)이 모두 들어갔습니다.

- **고르기 기록:** `pick`에 `fromRejected`, `choice`, `reason`만 더했습니다. 시도 번호와 해시 대조는 agy 반영대로 넣지 않았습니다.
- **고를 수 있는 조건:** 앱 main(`usecases.ts` `pickCandidate`, `job.ts` `designReadyForRejectedPick`)과 Python(`decisions.py` `rejected_pick_allowed`)이 같은 조건을 봅니다.
  - 01이 `failed`나 `needs_review`이고, 고른 그림 파일이 있어야 합니다.
  - 그 그림의 최신 미리보기가 `ok`·`fits`여야 합니다.
  - `checks.json`에서 그 그림의 실패가 그림 판단 제외(`visualExclusion`) 하나뿐이고, 그 기록의 `detail`이 결정의 `reason`과 같아야 합니다.
  - 뒤 단계는 모두 `pending`이고 시작한 적이 없어야 합니다.
- **적용한 뒤:** Python이 01의 `message`, `cause`, `diagnosis`를 지우고 01의 `outputs`를 고른 그림으로 바꿉니다. 02는 01의 `outputs`에서 그림을 읽습니다(`pixel.py:1024`).
- **이어서 실행:** `agentTarget.ts`의 `pendingContinuation`이 떨어진 후보 `pick`도 받아, 자동 이어서 실행과 「모두 실행」에서 빠지지 않습니다.
- **떨어진 그림만 보일 때:** `RejectedDesigns`에도 「고름」 표시와 단추 끄기가 있습니다.
- **원본 시트:** 디자인 화면은 자른 후보가 0장일 때만 원본 시트를 보여 줍니다.
- **격자 실패 글:** 칸 크기, 가로세로 비율, 색 일치율로 나뉩니다. 「85% 이상이어야 합니다」는 일치율이 원인일 때만 나오고, 84.996%처럼 반올림하면 85.00%가 되는 값은 「85% 미만입니다」로 씁니다. 미리보기와 실제 02가 같은 `grid["problem"]`을 씁니다.

손수정과 확정 결과를 덮는 길은 찾지 못했습니다.

- 떨어진 후보 `pick`은 뒤 단계가 하나라도 시작했으면 앱과 Python 양쪽에서 거절됩니다. 그래서 보관(`_attempt-<n>`)이나 단계 초기화를 거치지 않습니다.
- 에이전트가 일하거나 대기 중이면 IPC가 거절합니다(`ipc.ts` `makerAgentBusy`). 화면 단추도 꺼집니다.
- 결정을 하나 저장하면 `waiting`이 생겨 다른 후보의 단추가 사라집니다. 단추 자리(`.mk-rejected-action`, 최소 높이 32px)는 남아 카드가 움직이지 않습니다. E2E가 고르기 전후 카드와 그림 무대의 위치가 같은지 확인합니다.

화면 규칙(상태는 글자, 테두리·줄무늬 없음)도 지켰습니다. 「그림 판단 제외」, 「확인할 제외 기록 없음」, 「고름」 모두 글자입니다. 숫자 단축키는 주지 않았고, 단위 시험이 `1`을 눌러도 고르지 않는지 봅니다. `any`와 중첩 `if`는 없습니다.

## 넘길 것

### 1. 적용 직전 조건이 바뀌어 고르기가 버려지면, 앱 화면에는 이유가 남지 않음

- `tools/make/decisions.py:526`, `:602–611`(`stale_rejected_pick`)
- 순서
  1. 01이 실패한 캐릭터에서 그림 판단 제외 후보를 「이 후보로 진행」으로 고릅니다.
  2. 에이전트가 이어서 하기 전에, 다른 실행이나 사람이 그 그림의 미리보기를 `ok:false`로 다시 쓰거나 `checks.json`의 이유 글을 바꿉니다.
  3. 에이전트가 부른 `status.py prepare`는 조건이 안 맞아 그 결정을 적용하지 않고 처리한 것으로만 기록하고, 이유는 `notes`(에이전트가 읽는 출력)에만 넣습니다. 01은 지난 실패 메시지 그대로입니다.
  4. 앱에서는 「고름」이 사라지고 같은 실패 화면으로 돌아갈 뿐, 왜 버려졌는지는 보이지 않습니다.
- 계획 R3은 「다르면 이유를 남기고」라고 했습니다. 고른 뒤 에이전트가 이어서 하기 전에 파일이 바뀌어야 나는 드문 경우라 넘깁니다.
- 고칠 방향: 01의 `message`를 이 문장으로 바꿉니다. 단, 「01 상태와 결과 파일은 그대로」라는 계획과 맞는지 먼저 정해야 합니다. 다른 방법은 앱이 마지막 실행의 `notes`를 실패 화면에 보이는 것입니다.

### 2. 그림 판단 제외 카드의 후보 번호가 건너뜀

- `app/src/renderer/assets/maker/progress/CandidateReview.tsx` `rejectedTry`의 `candidateNumber = accepted + number`
- 순서
  1. 01 `needs_review`에 정식 후보 2장이 있고, 떨어진 그림이 [기술 실패 1장, 그림 판단 제외 1장] 순서로 있습니다.
  2. 번호는 정식 후보 수(2)에 떨어진 그림 안에서의 순서(2)를 더해 매겨, 그림 판단 제외 카드의 그림 이름과 확인 창 제목이 「후보 4」가 됩니다. 기술 실패 그림은 「떨어진 후보 1」로 따로 세므로, 화면의 「후보」는 1, 2, 4가 되고 3이 없습니다.
- 고칠 방향: `visualOnly`인 카드만 세어 번호를 매깁니다. 「후보 n」 표기를 27-3의 「<에셋 이름> 디자인 후보」, 「후보 n」과 맞추는 김에 함께 고치면 됩니다.

### 3. 떨어진 후보를 고른 뒤에도 01의 머리 요약이 「안 맞음 1」

- `decisions.py` `apply_rejected_pick`(01의 `checks`는 그대로 둠), `app/src/renderer/assets/maker/helpers.ts:381` `checkSummary`
- 순서
  1. 떨어진 후보를 골라 02로 넘어갑니다.
  2. 「디자인」 단계 탭을 다시 엽니다.
  3. 화면 머리에 「자동 검사 1개 중 안 맞음 1 · 망토가 팔을 가립니다.」가 나옵니다.
- 사용자가 감수한 이유라 틀린 정보는 아니지만, 끝난 단계에 「안 맞음」이 남습니다. 정식 후보가 있는 `needs_review`에서도, 다른 그림의 제외 기록 때문에 같은 요약이 나옵니다.
- 고칠 방향: `visualExclusion`을 요약에서 「그림 판단 제외 n」처럼 따로 셉니다. 감수한 이유를 보여 주는 것으로 보고 그대로 두어도 됩니다.

### 4. 「이 후보로 진행」 단추 모양이 정식 후보 단추와 조금 다름

- `maker.css`의 `.mk-rejected-action > .btn`, `todo/todo.css:43`
- 정식 후보 단추는 `.mk-candidates[data-layout='decision'] > .mk-candidate > .btn`이라 좌우 여백 16px와 굵기 600을 받습니다. 새 단추는 `.mk-rejected-action` 안에 있어 높이 32px만 같습니다.
- 고칠 방향: 같은 여백과 굵기를 줍니다.

## 합칠 때 (27-3과 겹침)

- 27-3은 `Progress.tsx`에서 `rejected.length > 0 ? <RejectedDesigns …/>` 줄 앞에 「<에셋 이름> 디자인 후보」 줄(`candidatesTitle`)을 넣었습니다.
- 27-1은 같은 삼항식의 맨 앞(`displayImage`보다 먼저 보는 자리)에 캐릭터 전용 갈래(`job.kind === 'character' && (rejected.length > 0 || hasDesignSheet) ? <RejectedDesigns … rejectedPick />`)를 새로 만들었습니다.
- 합칠 때 `candidatesTitle`을 이 새 갈래에도 붙여야, 01이 실패한 캐릭터의 할 일 화면에 그 줄이 나옵니다. 원본 시트만 보일 때(`files.length === 0`)는 후보가 없으니 빼도 됩니다.

## 확인한 것

`~/agent-lab/game-workbench-w13-a`(HEAD `9ae4f5e3`, 작업 트리 깨끗함)에서 돌렸습니다. 돌린 뒤에도 남은 파일이 없습니다. 빌드 결과 `out/`은 원래 있던 무시 대상 폴더입니다.

- 단위 `maker-usecases`, `maker-job`, `maker-review-screens`: 146개 통과.
- `npm run typecheck` 통과.
- Python `test_status.py`, `test_material_tile.py`, `test_quality.py`: 163개 통과.
- `npx electron-vite build` 뒤 E2E `maker-preview.spec.ts`: 13개 통과. 새 시험 둘(자동 이어서 실행 끔·켬)은 고르기 전후 카드 위치, 결정 기록, 에이전트 시작까지 봅니다.
- 코드로 읽어 확인한 것
  - `designTries`는 캐릭터가 아닌 종류(타일셋 등)에서 전과 같은 그림을 떨어진 그림으로 고릅니다.
  - `material_grid`에서 이미 칸 크기인 견본(`exact`)은 `sx = sy = 1`, `fit = 1`이라 지금도 통과합니다.
  - 02가 고른 그림을 01 `outputs`에서 읽습니다(`pixel.py:1024`, `status.py:209`).
  - 지난 시도 폴더 `_attempt-<n>`의 그림은 `characterCrop`의 경로 조건에 걸리지 않아 떨어진 그림 목록에 끼지 않습니다.
- 앱에서 직접 써 보지는 않았습니다(리드 앱 확인 몫).
