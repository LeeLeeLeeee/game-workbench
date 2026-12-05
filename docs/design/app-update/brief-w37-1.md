# W37-1 지시 · 다시 검사할 수 있는 실패 화면의 글 맞추기

맡는 사람: codex-a. 리뷰: codex-a-2. 계획: `plan-w37.md`.

## 규칙

- 시험은 돌리지 않고 새 시험도 만들지 않습니다(사용자 지시 「시험 하지마」). `npm run typecheck`와 `npm run build`는 됩니다.
- main에서 새 worktree `../game-workbench-w37-1`, 브랜치 `app/w37-1`로 일합니다. 합치기는 리드가 합니다. push하지 않습니다.
- `examples/`와 원본 게임은 고치지 않습니다. `tools/make/`도 고치지 않습니다.
- 화면 상태는 글자로 보여 줍니다. 테두리나 줄무늬를 더하지 않고, 글이 바뀌어도 화면이 밀리면 안 됩니다.
- 드문 경우를 끝까지 쫓지 않습니다.

## 손대는 곳

- `app/src/renderer/assets/maker/progress/StageNotes.tsx`(76줄 「실패: …」)
- `app/src/renderer/assets/maker/progress/CandidateReview.tsx`(`MaterialCandidateReview`의 `result`, `reasons`, `note`)
- `app/src/shared/maker/files.ts`(`CandidatePreview`와 `isCandidatePreview`에 선택 칸 `logicalSize?: [number, number]`, `drawnSize?: [number, number]`, `notice?: string`. 재질의 `preview_report`가 이미 씁니다)
- 필요하면 `app/src/renderer/assets/maker/helpers.ts`(`previewSummary`)와 `Progress.tsx`에서 두 컴포넌트로 판정값을 넘기는 줄

## 할 일

1. **오른쪽 실패 글.** `canRecheckMaterialDesign(...)`이 참이고 에이전트가 돌지 않으면(`Progress.tsx`의 `canRecheckMaterial`, `agentBusy`), 「실패: <에이전트가 쓴 이유>」 바로 뒤에 머리글과 같은 뜻의 한 문장을 붙입니다. 예: 「검사 기준이 바뀌었으면 「현재 후보 다시 검사」로 지금 후보를 다시 검사할 수 있습니다.」 이유 글 자체는 고치지 않습니다. 에이전트가 도는 중이거나 다시 검사할 수 없으면 지금 글 그대로입니다.
2. **후보 카드 글(떨어진 후보).** 같은 조건에서 `problems`의 끝 안내 「칸이 또렷한 견본으로 다시 요청하세요.」와 「픽셀 칸이 또렷한 견본으로 다시 요청하세요.」를 「다시 검사하거나 다시 요청할 수 있습니다.」 같은 뜻으로 바꿉니다. `previewSummary`가 CLI 문장을 화면 경계에서 바꾸는 방식과 같게 하고, 수치와 격자 크기는 그대로 둡니다.
3. **후보 카드 글(통과한 후보).** `preview.json`에 `drawnSize`가 있고 `logicalSize`와 다르면(현재는 `notice`가 「견본이 48×48칸으로 그려져 32×32칸으로 줄였습니다」), 카드 글에 「48×48칸으로 읽어 32×32칸으로 줄임」을 넣습니다. 옛 `preview.json`(두 칸 없음)은 지금 글 그대로입니다.
4. **그림 판단으로 모두 뺀 캐릭터도 같게.** 머리글이 「후보를 모두 뺐습니다. 이유를 보고 직접 고르거나 다시 요청하세요」인 경우(`stages.ts:246`의 `canPickRejected` 분기)에도 오른쪽 「실패: …」 글이 「앱에서 디자인을 다시 요청해 주세요」로만 끝납니다(등불지기 사본의 기름 도둑, 등불 도둑). 같은 조건이면 「실패: …」 뒤에 「후보의 「이 후보로 진행」으로 직접 고를 수도 있습니다.」 같은 뜻의 한 문장을 붙입니다. 판정은 머리글과 같은 값(`failureOptions`)을 씁니다.
5. 카드 글은 지금처럼 `mk-lines-2` 2줄 자리 안에서 바뀌고, 오른쪽 글이 한 문장 늘어도 아래 「고칠 점」 칸이 밀리지 않는지 봅니다(패널 안 스크롤은 괜찮음).

## 확인

- `cd app && npm run typecheck && npm run build`
- 화면은 리드가 끝 확인에서 봅니다. 젖은 돌바닥(다시 검사 전, 다시 검사 뒤)에서 오른쪽 글과 카드 글이 어떻게 나오는지 보고에 적어 주세요.
- 끝나면 커밋하고 `agent-team send claude-b`로 한 일, 바꾼 파일, 화면 글, 남은 문제를 보고합니다.
