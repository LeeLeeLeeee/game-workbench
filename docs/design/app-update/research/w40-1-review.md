## 합치기 전 고칠 것

1. `app/src/main/agents/activity.ts:120,307,367`, `app/src/main/agents/runner.ts:543` — agy 실행 파일이 없거나 그림 수집 시간이 지나 `collect`가 실패해도, 에이전트가 계속 실행 중이면 다음 활동이 기록될 때까지 할 일과 실행 상태에 「다른 모델의 그림을 기다리는 중」이 남습니다. 명령을 시작할 때 대기 문구를 기록하고, 실패 응답은 경고만 갱신합니다. 실제로 그림이 아직 안 왔을 때 `collect`는 `pending: true`와 종료 코드 0을 돌려줍니다(`tools/make/agy_design.py:493,517`).
2. `app/src/renderer/assets/AnimationPanel.tsx:971,985,1007` — 에이전트가 남은 문제에 「3번: 칠한 칸 671 (기준 1046)이라 팔이 잘렸습니다. 팔꿈치를 복원하세요.」라고 적으면 수정 지시까지 「검사 자세히」로 들어갑니다. 이 문장만 남은 초안에서는 「남은 문제」 목록과 문제 수가 사라집니다.
3. `app/src/main/agents/activity.ts:62,265`, `app/src/renderer/todo/TodoTab.tsx:93,108,167` — Claude가 Bash 명령을 실행할 권한을 받지 못해 「막힘」으로 끝나면 할 일 줄과 툴팁에 「허용되지 않은 도구입니다. Bash: …」 뒤로 명령이 계속 보입니다. 실행 기록에서 명령을 확인할 수 있으므로, 할 일에는 권한이 없어 멈췄다는 이유만 남기면 됩니다.
