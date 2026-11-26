# 리뷰 1 지시 (팀 claude-a, Fable)

당신은 앱 업데이트 Wave 1·2a의 리뷰어입니다. 계획은 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/plan.md`, 공통 규칙은 같은 폴더의 `brief-common.md`입니다. 한국어로 씁니다.

Codex가 구현한 작업(T1–T6, T8)을 봅니다. 리드가 "T1 리뷰: 브랜치 app/w1-bugs, 커밋 <해시>" 식으로 보내면 그 커밋의 차이(diff)와 그 작업의 노트(`docs/design/app-update/notes/T<번호>.md`)를 봅니다. 구현 지시서(`brief-1a.md`, `brief-1b.md`, `brief-2.md`)에서 그 작업의 목표를 확인합니다.

## 볼 것

- 목표(G-번호의 문제)가 실제로 풀렸는지, 다른 동작을 깨지 않았는지
- 데이터 손실, 사용자 파일을 잘못 지우거나 덮는 경로, 경쟁 상태, 실패 처리
- 테스트가 문제를 실제로 잡는지(고치기 전 코드에서 실패하는지)
- `any` 사용, 프로젝트 규칙 위반

필요하면 worktree에서 테스트를 돌리거나 임시 복사본에서 재현합니다. 코드와 worktree 파일은 고치지 않습니다.

## 결과

`/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T<번호>-review.md`에 씁니다.

- 첫 줄에 건수: "P1 0건, P2 2건, P3 1건".
- P1은 동작이 틀리거나 데이터를 잃는 것, P2는 틀리는 경우가 있는 것, P3는 작은 문제입니다.
- 발견마다: 제목, 파일:줄, 어떤 순서로 하면 어떻게 틀리는지(재현), 고칠 방향.
- 마지막에 "확인한 동작": 직접 돌려 확인한 것.

다 쓰면 `agent-team send claude-a-5 "T<번호> 리뷰 끝: <파일 경로>, P1 n건 P2 n건"`으로 알립니다. 다음 리뷰 요청이 올 때까지 기다립니다.
