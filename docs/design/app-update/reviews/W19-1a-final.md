# Wave 19-1a 최종 리뷰

- 대상: `app/w19-1a` (`git diff ae4208b1...app/w19-1a`, 커밋 1bd0a27b..86a85d4a)
- 기준: `plan-wave19.md`의 E1~E6과 공통 규칙, `guide-feedback/decisions.md` 7·8·10절
- 리뷰어: claude-a, 2026-12-03
- 결과: 꼭 고칠 것 0건, 고치면 좋은 것 4건. 시험은 직접 돌리지 않았고, 아래 줄 번호는 모두 브랜치 기준입니다.

## 꼭 고칠 것

없습니다.

## 고치면 좋은 것

### 1. 「이전 시도가 목록에 다시 나타납니다」가 맞지 않는 경우가 있음 (E4)

`app/src/renderer/assets/maker/MakerActions.tsx:166`, `app/src/main/gym/experimentTarget.ts:23`

이 문구는 `previousAttempt`(`row.attempts > 1`)일 때 항상 나옵니다. 그런데 할 일은 실험의 최신 시도가 `review`, `working`, `waiting`, `failed`, `invalid`일 때만 그 실험을 보입니다(`experimentTarget.ts:10`).

- 실패하는 경우: 결과 1을 「쓰지 않음」으로 정함 → 다시 요청해 결과 2가 실패함 → 할 일에서 결과 2를 지움 → 최신 시도가 된 결과 1은 `rejected` 상태라 실험이 할 일에서 사라짐. 확인 창의 약속과 달리 목록에 아무것도 나타나지 않습니다. 결과 1을 확정한 뒤 다시 요청한 경우도, 결과 1이 `adopted` 상태라 위 목록에 없으므로 같은 일이 생깁니다.
- 고칠 방향: 이전 시도의 상태를 같이 넘겨 할 일에 다시 나올 때만 이 문구를 보이고, 아니면 "이전 시도(결과 1)로 돌아갑니다"처럼 씁니다. 계획에 적힌 문구라서 계획과 함께 고쳐야 합니다.

### 2. 손질 이유를 골랐는지 밑줄 굵기로만 구분됨 (화면 규칙)

`app/src/renderer/assets/maker/maker.css:2161`, `app/src/renderer/assets/maker/TouchReview.tsx:63-68`

한 줄 요약의 이유(예: 「고리 10칸」)를 누르면 그 이유의 칸만 칠해집니다. 그런데 어느 이유를 골랐는지는 `aria-pressed`일 때 밑줄이 1px에서 2px로 굵어지는 것뿐입니다. 상태는 글자로 보인다는 규칙에 맞지 않고, 화면에서 구분하기도 어렵습니다. 「고친 칸 보기」 단추 옆에 "보는 중: 고리"처럼 고른 이유를 글로 적는 것을 권합니다. 이 줄은 고르기 전에도 자리를 두어야 높이가 바뀌지 않습니다.

### 3. 묶음 머리 줄의 칩이 첫 요청의 상태만 보임 (E3)

`app/src/renderer/todo/TodoTab.tsx:299`

한 캐릭터의 동작 요청을 묶은 머리 줄은 `StatusChip item={first}`를 씁니다. 같은 묶음 안에서도 줄마다 칩이 다를 수 있습니다. 예를 들어 「에이전트 작업 중」 묶음에는 대기 중인 요청(칩 「대기」)과 실행 중인 요청(칩 「작업 중」)이 함께 들어갑니다. 첫 요청이 대기 중이면 머리 줄은 「대기」만 보입니다. 줄 글은 이미 `same`으로 확인해 다르면 「펼쳐서 하나씩 보세요」를 쓰므로, 칩도 묶음 안의 칩이 모두 같을 때만 보이거나, 묶음이 속한 할 일 묶음 제목(`GROUP_WORDS`, 예: 「에이전트 작업 중」)을 쓰는 편이 맞습니다.

### 4. 360px에서 한 칸으로 접히는지 시험이 없음 (E1)

`app/src/renderer/ui/agent-handoff.css:3`

`.handoff-grid`는 이제 폭과 상관없이 한 칸(`grid-template-columns: minmax(0, 1fr)`)이므로, CSS로 보면 360px에서도 한 칸입니다. 그 밖의 줄도 `flex-wrap`과 `pre-wrap`이라 넘칠 곳은 보이지 않습니다. 다만 계획은 "360px 패널에서 깨지지 않아야" 한다고 했는데, 브랜치의 E2E에는 360px 폭에서 「직접 실행하기」와 「상세 보기」를 펼쳐 `scrollWidth <= clientWidth`를 보는 확인이 없습니다. 저도 화면으로 확인하지는 않았습니다. `agent-runner.spec.ts`에 한 번 넣어 두기를 권합니다.

## 확인했지만 문제없던 것

- E4 실험 시도 삭제(`main/gym/experiments.ts:277-311`)
  - 최신 시도인지 확인합니다(`attempts.at(-1)?.id !== attempt`이면 거절).
  - 시도가 둘 이상이면 `attempts`에서 빼고, `adopted`가 그 시도면 `null`로 비운 뒤 시도 폴더를 휴지통으로 옮깁니다. 휴지통 이동이 실패하면 `experiment.json`을 원래대로 되돌립니다.
  - 시도가 하나뿐이면 실험 폴더째 옮깁니다.
  - `attempt: ''`는 지금도 `experiment.json`을 읽을 수 없을 때만 폴더째 옮기고, 다시 읽히면 거절합니다.
  - 실행 중, 시작 중, 대기 중이면 IPC가 `deleteRefusal`로 거절합니다(`main/gym/ipc.ts:157-167`). `attempt: ''`이면 그 실험의 활성 대상(`activeTargets`, 실행 중·시작 중·대기열 포함)을 모두 봅니다.
  - `experimentDir`와 `attemptDir`가 ID 형식을 검사하므로 다른 폴더를 지울 수 없습니다. 단위 시험 두 개가 이 흐름을 다룹니다.
- E5 마스크 풀기(`main/maker/usecases.ts:980-1009`): 바이트의 앞 비트부터 읽고(`0x80 >> (bit % 8)`), `w × h`개만 씁니다. 순서는 `touch.py:73-76`의 `np.unpackbits(...)[:w*h].reshape(h, w)`와 같습니다. 같은 이유 안의 칸은 `Set`으로, 전체 칸 수는 `allCells`로 한 번씩만 셉니다. 시험(`'7w=='`, 겹치는 칸)도 이 경우를 확인합니다. 칠하기를 켜면 경고 사각형을 숨기고, E2E가 판 높이가 그대로인지 확인합니다.
- E3 칩: `rowStatus`(`TodoTab.tsx:76-80`)는 `blockedReason` → `queued` → 그룹 순서로 정하고 `item.short`를 쓰지 않습니다. 막힘과 멈춤은 같은 색이고 나머지는 서로 다른 색입니다. 칩 글자(검정)와 칩 색의 대비는 10.7:1(`--todo-stopped`)~13.0:1(`--todo-review`)이고, 칩 색과 검은 바탕의 대비도 같습니다. 테두리나 줄무늬는 쓰지 않습니다.
- E1: 「직접 실행하기」에는 A 한 줄만 있고, 터미널 명령과 돌아올 곳, 지시문은 「상세 보기」 안에 있습니다. 카드 본문에 「작업 지시 복사」가 있으면 A를 숨기고(`hidePromptCopy`), 팀이 없으면 팀원 선택을 숨깁니다. 지시문의 180px 스크롤 상자는 없어졌습니다.
- E2: 라벨 줄(자동 실행 켜짐/꺼짐, 에이전트, 계정, 모델, 깊이, 「바꾸기」)이 있고, 에이전트를 고를 수 있으면 이름 자리에 고르기 칸이 들어가 이름이 두 번 나오지 않습니다. 설정 화면은 문장(`AgentSettingsDescription`)으로 남았습니다.
- E6: `::-webkit-scrollbar` 규칙(8px, 투명 바탕, 회색 손잡이, 올리면 밝게)이 들어갔습니다. `dropdown.css`의 `scrollbar-width: thin`은 지워졌고, 남은 `scrollbar-width`는 계획대로 `combat.css:61`뿐입니다.
- 공통: 추가된 줄에 `any`와 중첩 if는 없습니다.
