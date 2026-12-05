# W33-2 지시 · 멈춘 재질 화면이 「현재 후보 다시 검사」를 가리키게

맡는 사람: codex-a. 리뷰: codex-b. 계획: `plan-w33.md`의 「W33-2」와 「agy 검증 반영」 절(다르면 agy 절을 따름). agy 검증 원문: `research/w33-plan-review.md` 3절.

## 규칙

- 시험은 돌리지 않고 새 시험도 만들지 않습니다(사용자 지시 「시험 하지마」). `npm run typecheck`는 됩니다.
- main에서 새 worktree `../game-workbench-w33-2`, 브랜치 `app/w33-2`로 일합니다. 합치기는 리드가 합니다. push하지 않습니다.
- `examples/`와 원본 게임은 고치지 않습니다.
- 화면 상태는 글자로 보여 줍니다. 테두리나 줄무늬를 더하지 않고, 고르거나 누르는 중에 화면이 밀리면 안 됩니다. 흰 주 단추는 화면에 하나입니다.
- 드문 경우를 끝까지 쫓지 않습니다.

## 손대는 곳

- `app/src/shared/maker/stages.ts`(판정 함수, `stageTask`의 머리글)
- `app/src/main/maker/agentTarget.ts`(할 일 줄)
- `app/src/renderer/assets/maker/Progress.tsx`(머리글 단추, 다시 검사 안내 글 자리)
- `app/src/main/ipc.ts`(다시 검사 실행 가드)
- 필요하면 `app/src/main/maker/usecases.ts`, `progress/CandidateReview.tsx`
- `shared/maker/job.ts:202`와 `tools/make/`는 손대지 않습니다(W33-1이 `pixel.py`를 고칩니다).

## 지금 문제

W32-2로 01이 실패한 재질에 「현재 후보 다시 검사」 단추가 생겼습니다. 그런데 머리글과 할 일 줄은 「멈춤 · 아래 이유를 보고 다시 요청하세요」만 말하고, 다시 검사하면 풀린다는 안내가 없습니다. 후보를 고르고 실행을 저장한 뒤에도 「후보 2장 통과. 계속할 후보를 고르세요.」가 남습니다.

## 할 일

1. **같은 조건.** `stages.ts`에 순수 판정 함수 하나(예: `canRecheckMaterialDesign(step, kind, materialDesignFiles)`: 재질, 01, `failed`, `waiting` 없음, 후보 파일 있음)를 두고, 머리글(`stageTask`), 할 일 줄(`agentTarget.ts`), 실패 화면 단추(`Progress.tsx`), 실행 가드(`ipc.ts`의 다시 검사)가 같이 씁니다.
2. **「내 차례」로.** 이 조건이면 「멈춤」이 아니라 「내 차례」입니다(Wave 30의 부스러기, 그림 판단 제외와 같은 이유: 앱에서 바로 풀 수 있음). 머리글은 「내 차례 · 지금 후보를 다시 검사하거나, 이유를 보고 다시 요청하세요」 같은 뜻, 할 일 줄은 내 차례 묶음에서 「디자인 실패 · 지금 후보를 다시 검사할 수 있습니다」처럼 짧게 씁니다. `failedStageUserTask`는 실패 검사가 없으면(`checks: []`) 바로 빠지므로, 재질 다시 검사 분기는 그 앞에 둡니다. 그 밖의 실패(캐릭터, 후보 없음, 다른 단계)는 지금 글 그대로입니다.
3. **주 단추.** 다시 검사할 수 있으면 머리글의 「디자인 다시 요청」을 보조 단추로 내리고, 「현재 후보 다시 검사」를 흰 주 단추 하나로 둡니다.
4. **안내 글 자리.** `materialReview` 자리는 01이 `failed`나 `needs_review`인 동안 유지하고, W32-2에서 미리 잡아 둔 2줄 글(`<p id={reasonId + '-recheck'}>`)만 바꿉니다. 다시 검사 전: 「검사 기준이 바뀌었으면 새로 그리지 않고 지금 후보로 다시 검사할 수 있습니다」. 검사 뒤: 결과 글. 후보를 고르거나 다시 요청을 저장한 뒤(`waiting` 있음): 빈 글. 글이 바뀌어도 높이가 그대로여야 합니다.

## 확인

- `cd app && npm run typecheck`, 가능하면 `npm run build`
- 화면은 리드가 끝 확인에서 봅니다. 확인할 화면 순서(멈춘 젖은 돌바닥 열기 → 다시 검사 → 후보 1 → 실행 저장)에서 어떤 글이 나오는지 보고에 적어 주세요.
- 끝나면 커밋하고 `agent-team send claude-b`로 한 일, 바꾼 파일, 화면 글 순서, 남은 문제를 보고합니다.
