# Wave 14 조사 검수 (agy, Gemini neon)

2026-12-02 · 리드 claude-a. 사용자 지시: "조사가 끝나고 나면 antigravity neon에게 해당 조사가 적절한지 검수"(`plan-wave14.md`). 형식은 `brief-agy-review.md`를 따르되, 보고는 claude-a에게 보냅니다. 코드와 다른 파일은 고치지 않고 결과 파일 하나만 씁니다. 한국어.

## 대상 (main `7472fb10`, `~/agent-lab/game-workbench`)

1. `docs/design/app-update/notes/W14-1-tests.md` — 시험 조사 12건
2. `docs/design/app-update/notes/W14-2-quality.md` — 코드 품질과 구조 11건
3. `docs/design/app-update/notes/W14-3-design.md` — 설계와 구현 대조 12건

배경: `brief-w14-survey.md`(조사 지시), `notes/W13-C.md`와 `brief-w13-C.md` 끝(사용자가 고른 등록 소유권 설계, 이번에 함께 구현), 노트가 가리키는 코드 줄.

## 볼 것

1. **검증:** 발견마다 근거(파일:줄, 명령 결과)가 실제와 맞는지. 표본으로 큰 것 4건과 우선순위 셋(노트마다)은 반드시 코드에서 확인합니다. 틀리거나 과장된 것, 크기를 잘못 잡은 것.
2. **빠진 것:** 지시서의 항목 중 조사가 다루지 않은 것(예: 시험 노트의 기능별 표, 품질 노트의 IPC 타입, 설계 노트의 문서끼리 어긋남), 세 노트 모두 놓친 큰 위험.
3. **겹침과 순서:** 세 노트에서 같은 문제를 다르게 부른 것(예: 등록 중단 복구는 시험·설계 노트 둘 다), C 구현 단계와 묶을 것. 고칠 묶음을 나눌 때 같은 파일을 두 사람이 고치지 않도록 파일 기준으로 묶음 제안.
4. **하지 말 것:** 고칠 가치가 낮거나 위험이 큰 것(이번 범위에서 빼고 followups로).

결과: `docs/design/app-update/reviews/W14-survey-agy.md`. 첫 줄 `검수 · 틀린 곳 n, 빠진 것 n, 제안 n`. 끝나면 `agent-team send claude-a`로 경로와 첫 줄만 보냅니다.
