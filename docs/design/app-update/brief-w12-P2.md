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

## P2-0 결과, agy 검토, 리드가 고른 것 (2026-12-02)

확인 노트 `notes/W12-P2-0.md`(codex-b-2), 검토 `reviews/W12-P2-0-agy.md`(agy, Gemini neon: 틀린 곳 6, 빠진 것 6, 제안 4). 검토가 짚은 틀린 곳과 빠진 것은 모두 구현에서 다룹니다. Phase 2가 커서 둘로 나눠 차례로 합니다(각각 리뷰와 실제 확인).

**고른 것(노트의 권함 + 검토의 조건).**
1. 참고 그림: PNG 갈래는 "생성 원본 컷", 리그 갈래는 "계획 자세 참고"로 라벨을 나눠 보입니다. 리그 자세 참고는 `rigbuild`가 계획을 계산할 때 투명 1배 시트(`plan-poses.png`)로 함께 저장하고, P2 이전 리그 요청은 "참고 컷 없음". PNG 원본은 `import.json`에 작업 폴더 기준 상대 경로(옛 절대 경로는 게임 폴더 경계 검사 뒤 읽기), 화면에는 고른 컷만 잘라 보냅니다. `reference.png`와 등록 기준 그림이 같으면 옆에 두 번 보이지 않게(검토 제안 2).
2. 프레임 ms 입력: 미리 보기 전용. 바꾼 컷이 있으면 "미리 보기 시간(등록에 반영 안 됨)"과 [원래대로]를 보이고, [바꾼 시간을 고칠 점에 넣기]로 다시 요청 사유에 적을 수 있게(검토 제안 4).
3. 지정 밖 컷에 영향: 사용자 확인 원칙. 컷을 고를 때 모양을 공유하는 컷을 미리 알리고, 실행 중 범위 충돌로 멈추면 `status.json`에 `cause: "scope"`, `affectedFrames`, `suggestedTargetFrames`를 남겨 실패 화면에서 [범위를 넓혀 다시 요청]으로 이어 갑니다. 미지정 컷의 변형 배정은 고정해 가짜 충돌을 막습니다(검토 검증 2).
4. 적용 경로: PNG·리그·hold 모두 기존 `draft.aseprite`의 지정 프레임만 셀과 시간을 바꾸는 하나의 작업(`patch-frames`, 앱 Aseprite 브리지와 `aseprite_io.py`)으로(검토 제안 1). `targetFrames`는 `anim_*`, `rigoutline`·`rigplan`·`rigbuild`, `import --only`가 미리 읽어 지정 밖 수정을 바로 거절하고(검토 제안 3), `request.md`도 부분 수정 지시로 나눕니다. `import`·`hold`·`rigbuild`의 `--restart`는 부분 수정에서 막습니다.

**나누기.**
- **P2a 화면:** 옆 패널 위쪽의 접을 수 있는 참고 카드(고른 컷의 참고 그림, 컷별 경고와 함께 보임), 아래쪽 가로 스크롤 프레임 스트립(썸네일 버튼과 수정 체크박스를 나눔, 번호, 경고 점, ms), 미리 보기 ms, 고른 컷 요약과 해제, `request.json`의 `targetFrames` 저장(빈 배열 거부, 전체를 고르면 전체 요청으로, 다시 시도에서 이전 `targetFrames`가 새지 않게). 1440×960과 1100px 창에서 넘침 없음.
- **P2b 에이전트 절차:** `patch-frames`, `targetFrames` 조기 거절, 보존 사본(`previous.json`에 sha256, `anim_*`가 열지 못하게)과 `review`의 비교 범위(합친 RGBA 바이트와 시간), 실패 뒤 다시 시도가 원래 보존 사본을 이어받기, 범위 충돌 복구, `request.md` 분기, 다중 레이어에서 `body` 레이어 규칙. 검증은 `test_clip.py`에서 3, 6번만 고친 요청 뒤 나머지 컷 바이트 일치.
