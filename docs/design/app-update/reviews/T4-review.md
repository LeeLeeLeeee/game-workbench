P1 0건, P2 1건, P3 3건

# T4 리뷰: 로직 검사의 헤드리스 로그 오류 드러내기 (G-038)

대상은 브랜치 `app/w1-bugs`의 커밋 `a2b7518`입니다. 리뷰 1(Fable)이 2026-11-27에 봤습니다.

목표는 풀렸습니다. 헤드리스 실행의 표준 오류에서 `ERROR`와 `WARNING`으로 시작하는 줄을 세어 실행 기록(`logCounts`)에 싣고, 판정이 통과인데 그 수가 0이 아니면 결과를 `pass_with_warnings`("경고와 함께 통과")로 기록합니다. 고칠 것은 P2 하나로, 버그 메모가 새 결과값을 모릅니다.

## P2. 버그 메모가 "경고와 함께 통과"를 실패로 다룬다

`app/src/main/gym/bugMemos.ts:68`, `app/src/renderer/gym/BugMemoPanel.tsx:78`

두 곳이 실행 결과를 `'pass'`와만 비교합니다. 이번 변경으로 판정이 통과여도 로그에 경고가 한 줄 있으면 결과가 `pass_with_warnings`가 되므로, 두 곳 모두 통과가 아닌 것으로 봅니다.

순서:

1. 저장한 입력에 버그 메모를 연결하고, 고친 뒤 다시 검사합니다. 판정은 통과이고 로그에 `WARNING: 2 ObjectDB instances were leaked at exit`가 한 줄 남습니다(밤샘 기록 `docs/game-cycles/caps/b6-checks/rooms.log`에 있던 줄입니다).
2. `bugMemos.ts:68`의 `run.outcome !== 'pass'`가 참이 되어 고침 확인이 "다시 검사한 뒤 확인하세요"로 막힙니다. 다시 검사해도 같은 경고가 남으면 계속 막히고, 문구는 이유를 알려 주지 않습니다.
3. 이미 고침 확인을 한 메모는 `BugMemoPanel.tsx:78`의 `row.latestOutcome !== 'pass'`가 참이 되어 배지가 "다시 실패"로 바뀝니다. 판정은 통과입니다.

코드를 읽고 판단했고 앱에서 재현하지는 않았습니다.

고칠 방향: 버그가 고쳐졌는지는 판정으로 보므로, `bugMemos.ts:68`에서 `pass_with_warnings`도 통과로 받습니다. 같은 커밋의 `pairRepro`(`app/src/main/gym/view.ts:127-132`)가 이미 그렇게 합니다. 로그 경고가 있으면 확인을 막아야 한다고 정한다면, 막는 문구를 "판정은 통과했지만 실행 로그에 오류나 경고가 있습니다"처럼 따로 둡니다. 어느 쪽이든 `BugMemoPanel.tsx:78`은 화면 파일이라 구현 1a 범위 밖이고, 구현 노트의 화면 파일 목록에도 빠져 있습니다. 리드가 맡길 자리를 정해야 합니다.

## P3-1. 화면 쪽에서 새 결과값을 모르는 곳이 남아 있다

구현 노트(`notes/T4.md`)가 적은 화면 파일 외에 아래도 봐야 합니다. 모두 구현 1a 범위 밖입니다.

- `app/src/renderer/skills/ExperimentSheet.tsx:23`: 아는 결과 이름 목록에 `pass_with_warnings`가 없어서 실험 기록에 영어 글자 `pass_with_warnings`가 그대로 나옵니다.
- `app/src/renderer/gym/item/LogicAgentCard.tsx:43`: `verdict !== 'pass'`인 실행을 "확인 필요"로 셉니다. 경고가 있는 통과가 여기에 들어가는 것은 의도에 맞아 보이지만, 그 줄에 오류와 경고 수를 보여 줄지는 정해야 합니다.
- `app/src/renderer/gym/BugMemoPanel.tsx:78`: 위 P2.

## P3-2. 직접 판단 옆의 "(자동: …)" 표시가 한쪽에서만 달라진다

`app/src/shared/gymStatus.ts:311`

사용자가 "좋음"으로 판단했고 자동 확인이 `pass_with_warnings`면 배지가 "좋음 (자동: 경고와 함께 통과)"가 됩니다. 반대로 "수정 필요"로 판단했고 자동 확인이 `pass_with_warnings`면 `(verdict === 'good') !== (auto.outcome === 'pass')`가 거짓이라 표시가 없습니다. 자동 확인이 `pass`일 때는 "수정 필요 (자동: 통과)"가 나왔습니다. 표시가 사라지는 뒤쪽이 틀린 쪽입니다. 고칠 방향: 판정이 통과인지를 `pass`와 `pass_with_warnings` 둘 다로 보고, 경고가 있으면 표시를 따로 붙입니다.

## P3-3. 새 테스트가 문서 폴더의 캡처 파일을 읽는다

`app/tests/unit/headless-run-log.test.ts:14-16`

테스트가 `docs/game-cycles/caps/b6-checks/move.log`와 `rooms.log`를 읽습니다. 이 폴더는 밤샘 보고의 근거 캡처라, 문서를 정리하며 옮기거나 지우면 단위 테스트가 깨집니다. 고칠 방향: 필요한 줄만 `app/tests/unit/fixtures/`에 둡니다.

## 문제 아님으로 본 것

- 세는 규칙은 줄 머리의 `ERROR:`, `WARNING:`(앞에 `SCRIPT`, `SHADER`, `USER`가 붙은 것 포함)만 셉니다. 밤샘 기록의 로그 12개에 대어 보면 `move.log`는 오류 880줄, `rooms.log`와 `loop.log`는 각각 오류 1줄과 경고 1줄입니다. 같은 폴더의 다른 로그 4개와, 게임을 고친 뒤 다시 돌린 기록(`5efb44c/`) 5개는 모두 0줄입니다. 깨끗한 실행이 경고로 바뀌지 않습니다.
- 판정 전 `res://` 오류는 전처럼 `error`입니다. 실패, 조건 미발생, 판정 없음은 로그 수와 상관없이 그대로이고 수만 함께 실립니다.
- 같은 입력을 두 번 돌려 재현을 보는 비교(`pairRepro`)는 `pass`와 `pass_with_warnings`를 같은 판정으로 봅니다.
- 전에 기록한 실행에는 `logCounts`가 없고, 타입과 읽는 쪽이 없는 경우를 받습니다.
- `any`는 없습니다.

## 확인한 동작

worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs`(브랜치 끝 `7c9ea18`)에서 돌린 것:

- `cd app && npx vitest run tests/unit/headless-run-log.test.ts tests/unit/gym-view.test.ts`: 17개 통과.
- `tests/unit/bug-memos.test.ts`, `gym-bugs.test.ts`, `gym-runner.test.ts`, `gym-service.test.ts`, `gym-stderr.test.ts`: 31개 통과.
- `cd app && npm run typecheck`: 통과.
- 세는 정규식을 `docs/game-cycles/caps/b6-checks/`의 로그 12개에 직접 대어 위 수를 확인했습니다.

새 테스트가 고치기 전 코드에서 실패하는지는 돌려 보지 않았습니다. 고치기 전 `runHeadless`는 `outcome`과 `logCounts`를 돌려주지 않으므로 실패할 것으로 판단합니다. 실제 Godot으로 로직 검사를 돌려 보지도 않았습니다.

## 재리뷰 (커밋 `a1f5fe6`)

P1 0건, P2 0건, P3 0건. 앞의 P2와 P3 셋이 모두 풀렸습니다.

- **P2**: 통과 여부를 한 함수(`didRunPass`, `app/src/shared/gymStatus.ts`)로 보게 바꿨고, 버그 메모의 고침 확인(`bugMemos.ts:69`)과 "다시 실패" 표시(`BugMemoPanel.tsx`)가 그 함수를 씁니다. 경고가 있는 통과는 고침 확인이 되고, 메모 줄에 "경고와 함께 통과" 배지가 따로 붙습니다.
- **P3-1**: 실험 기록이 "경고와 함께 통과"로 표시됩니다. 에이전트 보고, 결과 카드, 입력 표에 "로그 오류 n · 경고 n"이 나옵니다.
- **P3-2**: 자동 확인이 경고와 함께 통과면 직접 판단이 "좋음"이든 "수정 필요"든 "(자동: 경고와 함께 통과)"가 붙습니다.
- **P3-3**: 테스트가 읽는 로그를 `app/tests/unit/fixtures/gym/`으로 옮겼습니다.

결과 자동 선택(`pickShownRun`)은 이제 경고가 있는 통과를 실패로 치지 않고, 실제로 통과하지 못한 입력을 먼저 보여 줍니다. 의도에 맞습니다.

확인한 동작:

- worktree에서 구현 노트의 단위 테스트 10개 파일: 96개 통과. `npm run typecheck`: 통과.
- 구현 자리가 Electron을 띄우지 못해 돌리지 못한 화면 테스트를 임시 폴더에서 빌드해 돌렸습니다. `npx playwright test bug-memos.spec.ts --grep-invert "gym:"`: 1개 통과(저장한 입력에서 고침 확인까지의 흐름).

