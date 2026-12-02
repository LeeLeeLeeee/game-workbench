# Wave 12 Phase 2: 애니메이션 컷별 검수와 부분 수정 요청 (구현 팀원)

2026-12-02 · 리드 claude-b. 계획 `plan-wave12.md`, 사용자 계획 `docs/design/ui-ux/ui-ux-improvement-plan.md` 3절. 리드 검토로 더한 것: 컷 지정 부분 수정은 앱만이 아니라 에이전트 절차(`tools/animate/RUNBOOK.md`, `tools/animate/clip.py`)까지 범위입니다. 저장소 규칙(CLAUDE.md의 애니메이션 원칙: 부위 리그 동작은 리그로, 같은 부위는 모든 프레임에서 같은 그림, 손수정 보존, 판단은 다른 모델이 그림으로)을 지킵니다.

## 시작

worktree `~/agent-lab/game-workbench-w6-c`에서 main으로부터 브랜치 `app/w12-p2`(Phase 1이 main에 들어가기 전이면 `app/w12-p1` 위에서). 노트 `docs/design/app-update/notes/W12-P2-0.md`(확인), `W12-P2.md`(구현).

## P2-0 확인 (먼저, 그리고 리드에게 보고)

- 지금 애니메이션 검토 화면(`AnimationPanel.tsx` 등)에 이미 있는 것: 어니언 스킨, 프레임 고르기, 프레임별 메모, 재생 속도, 기준 그림 보기. 계획의 참고 그림 고정 탭, 하단 프레임 스트립과 무엇이 겹치고 무엇이 없는지.
- "생성 참고 컷"이 무엇인지: 애니메이션 작업 폴더(`art/make/.animations/<id>/<run>/`)에 프레임별 참고 그림이 남는지(`raw-v*.png`, `plan.md` 등), 리그 갈래와 PNG 시트 갈래에서 각각 무엇을 보여 줄 수 있는지.
- 다시 요청의 지금 흐름: `request.json`의 형식, 앱이 무엇을 쓰고 에이전트(`clip.py start` 이후)가 무엇을 읽는지, 지금도 "모양이 안 바뀌는 곳은 다시 그리지 않음"(RUNBOOK 판단 원칙 5) 같은 부분 보존이 있는지.
- `targetFrames`를 넣는 길: 리그 갈래(`rigplan`·`rigbuild`)와 PNG 갈래에서 지정 안 한 프레임을 바이트까지 지키는 방법, 손수정(Aseprite 저장본) 보존, 프레임 수가 바뀌는 요청과의 관계, 시험 방법(`tools/animate/test_clip.py`).
- 고를 것이 있으면 후보와 권함. 노트를 쓰면 `agent-team send claude-b`로 경로와 한 줄 답, 고를 것을 보내고 기다립니다(리드가 검토 팀원에게 노트 검토를 맡긴 뒤 고릅니다).

## P2 구현 (리드가 고른 뒤)

계획 3절의 세 가지와 에이전트 절차. 검증은 계획대로 `animation.spec.ts`, `test_clip.py`에 컷 선택 → 부분 수정 요청 저장 → 미지정 컷 보존 확인.
