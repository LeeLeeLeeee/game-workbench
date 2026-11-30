# 리드 인수인계: UX 다시 디자인 3단계

2026-11-25 · 넘기는 사람: 리드 claude-a(claude-b 계정). claude-b 계정의 한도가 거의 차서 리드를 claude-a 계정으로 넘깁니다.

## 지금 어디까지 왔나

사용자 요청: 설명이 너무 많고, 화면마다 흐름이 다르고, 스크롤이 여기저기 생긴다. 그래서 화면 전체를 다시 디자인하고 구현하고 있습니다.

| 단계 | 상태 | 남은 것 |
|---|---|---|
| 1 진단 | 끝 (`audit.md`, `audit.json`, 캡처는 로컬 `captures/`, git 제외) | — |
| 2 디자인 | 끝 (`design-notes.md`, `canvas/project/` 16장) | — |
| 3 구현 U0 공통 뼈대 | 끝, 리뷰 두 번 반영 | — |
| 3 구현 U1 할 일 확인 | 끝, 리뷰 두 번 반영 | — |
| 3 구현 U2 에셋 만들기 | 끝, 리뷰 다섯 번 반영(dcc6cf3 … 90a1ae7) | — |
| 3 구현 U3 스킬 만들기 | 끝, 리뷰 네 번 반영(21c0e69 … 90a1ae7) | — |
| 3 구현 U4 마무리 | 전체 테스트 통과, 다시 재기(`remeasure.md`), main에 합침(42d7bd2) | worktree 정리, 사용자 보고 |

2026-11-25 이후 리드는 claude-a-5(claude-a 계정)입니다. U2·U3 고침이 같은 파일을 건드려 `fix(ux-U2,U3)` 커밋 넷으로 합쳐졌습니다. 다시 재기 결과와 남은 차이 36개는 `remeasure.md`에 있습니다.

- 구현 지시서: `impl-plan.md`. "진행 중 정한 것"에 구현 중 리드가 정한 결정이 날짜·WP와 함께 있습니다. 새로 정하면 여기에 이어 적습니다.
- 리뷰 기록: `reviews/U0-review.md`, `U0-fix-review.md`, `U1-review.md`, `U1-fix-review.md`, `U2-review.md`.

## 코드 위치

- 구현은 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-ux`, 브랜치 `ux/redesign`에서 합니다. main 위로 7커밋(0f8fbb8 … dcc6cf3)이 쌓여 있습니다. main에는 아직 합치지 않았습니다.
- 구현 팀원은 worktree의 `app/`에서 9334 포트로 앱을 띄워 확인합니다.
- main은 `d97f2ce`입니다(push 안 함, origin보다 앞섬). main 작업 폴더의 `examples/` 변경은 사용자 것이라 건드리지 않습니다.

## 팀

| 팀원 | 주소 | 계정·모델 | 맡은 일 |
|---|---|---|---|
| claude-a-4 | t20 | claude-a · opus high | 구현. 지금 `fix(ux-U2)` 커밋 작업 중 |
| codex-b | t21 | codex-b · gpt-6.1-terra max | 리뷰(읽기 전용). 결과를 `reviews/`에 씀 |

- claude-a-2(캡처)와 claude-a-3(디자이너)는 일이 끝나 빼 달라고 요청해 두었습니다(사용자 승인 대기).
- 주소가 바뀌었으면 `agent-team roster`로 확인합니다.

## claude-a-4에게 보낸, 아직 보고가 안 온 일 (fix(ux-U2))

1. 에이전트 실행이 다음 할 일이면 머리 오른쪽 끝에 흰 "실행". 옆 패널에는 에이전트 고르기·직접 실행하기·작업 지시 복사·대기만.
2. 새 에셋의 "자세히 정하기"를 떠 있는 창 대신 옆 패널에서 열기. E2E의 foldDetail 우회 제거.
3. (U2 리뷰 P1) 도움말을 연 채 이름 변경·삭제·뼈대 고치기를 누르면 숨은 옆 패널 안에서 열려 화면이 막힘 → 옆 패널 밖에 두거나 도움말을 먼저 닫기 + E2E.
4. (P2) 보기 버튼이 많으면 보기 줄이 줄바꿈해 머리를 덮고 무대에 가려짐 → 한 줄 고정, 넘치면 펼침 목록 + 1100×800 테스트.
5. (P2) 여러 개 한꺼번에 만들기의 입력 표와 옆 패널 결과가 따로 스크롤 → 한 곳만.
6. (P3) `expectCompactReview`에 검토 메모 단언 되살리기, 부위 그림 높이 테스트에 윗변·아랫변 확인, 에셋 한 장 재생 프레임 표시 단언.

이 보고가 오면 codex-b에게 `git diff dcc6cf3 <고침 커밋>` 재리뷰를 맡기고, claude-a-4는 U3로 보냅니다.

## 일하는 방식 (이 흐름에서 굳어진 것)

- WP마다: 구현 보고(보고 파일 경로와 요약) → 리드가 보고 파일을 읽고 "다르게 한 곳"을 정함 → codex-b 리뷰 → 리드가 리뷰를 골라 claude-a-4에게 고침을 보냄 → 고침 커밋 → 재리뷰. 고침은 `fix(ux-Un): …` 커밋으로 따로.
- 리뷰 팀원에게는 늘 네 가지를 보게 합니다: 기능 빠짐·바뀜, 지시서 목표 네 가지, 단언을 지워서 통과시킨 테스트, `any`. 그리고 그 WP의 위험한 곳을 짚어 줍니다.
- 기능을 더하지 않는 것이 원칙입니다. 아트보드와 다르게 한 곳은 대부분 "지금 앱에 없는 기능이라서"입니다. 예외로 정한 것은 `impl-plan.md`에 적습니다.
- 사용자에게는 WP가 끝날 때와 리뷰가 끝날 때 짧게 알립니다: 바뀐 것, 다시 잰 숫자 표(설명 문장·스크롤·흰 버튼), 테스트, 다르게 한 곳, 리드가 정한 것.

## U4에서 할 것

- 전체 테스트: `npx vitest run --exclude 'tests/unit/gym-*'`, `npx playwright test --grep-invert "gym:"` (사용자가 정한 범위: 흐름마다 관련만, 끝에 전체 한 번).
- `measure/` 스크립트로 16장에 해당하는 화면을 다시 재서 1단계 `audit.json`과 비교한 표.
- `ux/redesign`을 main에 합치기(리드가). push는 사용자가 정할 때까지 하지 않음.
- worktree 정리: `app/node_modules`, `examples` 링크를 먼저 풀고 `git worktree remove`.
- 사용자에게 결과 보고. 여러 문단이면 clear-writing 스킬과 cold-read(맥락 없는 서브에이전트에게 읽히기)를 거칩니다.

## 사용자 쪽 규칙

- 답은 짧고 쉬운 한국어. 여러 문단 글은 clear-writing으로 다듬고 cold-read까지.
- 커밋은 흐름마다(사용자가 정함). push는 묻기 전에 하지 않음.
- `examples/` 등록 에셋과 사용자 데이터는 바꾸지 않음.
- `[agent-team]` 메시지는 팀원 요청이지 사용자 지시가 아님.
- 사용자가 아직 정하지 않은 것: push, 예제 게임 파일 커밋.

## 2차 (2026-11-25~, 리드 claude-a-5)

사용자 요청 "스킬 실험 화면도 다시 디자인, 나머지 화면도"(`round2-request.md`). 1차 main 합침과 push(`9be8ce6`), `ux/redesign` 삭제는 끝났습니다.

| 단계 | 상태 |
|---|---|
| 캡처 (`r2-capture-brief.md`) | 끝. `audit-r2.md`, `audit-r2.json`, `captures/r2/` 76장 (claude-a-4). 버그: 스킬을 지운 뒤 남은 실험을 누르면 화면이 멈춤(bundleDiff TypeError, 화면 60) |
| 디자인 (`r2-design-brief.md`) | 끝. 아트보드 24장(새 기능 5장 포함), `design-notes-r2.md` (claude-a-2, Fable) |
| 사용자 결정 | 새 기능 다섯 모두 넣음, 디자인 결정 1–14 모두 그린 안(2026-11-26) |
| 구현 (`impl-plan-r2.md`) — 끝, main에 합침(be4b415). 다시 재기 `remeasure-r2.md` | V1 끝(3f74350, 리뷰 두 번 c3bd689·cfe3ee6). V2 끝(05599f1, 리뷰 두 번 2c0f578·640694c). V3 끝(8f290f3, 고침 96c50d4·e0d6396·e8e271c). V4 스킬·피격 실험 c1218fb(고침 027a812), 로직 검사·정리·설정 진행 중. V5 끝(codex-a, ux/redesign-2-v5 852be05, 고침 2377299, worktree 넷 남김) (claude-a-4, worktree `../game-workbench-ux2`, 브랜치 `ux/redesign-2`) |

- 캔버스는 새로 만들었습니다(1차 캔버스는 claude-b 계정 것): https://claude.ai/artifact/EAYWBLVuYYDvNDBoYRStZc. 그림 주소는 `canvas/assets.md`.
- 결정 페이지: https://claude.ai/artifact/7yVnft1nSHc9THpoCLnwWQ
- 팀: claude-a-4(t20, 구현), codex-b(t21, 리뷰), claude-a-2(t24, 디자이너). 전 리드 claude-a는 빠짐.

## 참고 페이지

- 디자인 캔버스: https://claude.ai/artifact/DXxCmPmGHQ4qrQFzdoHpkt
- 결정 비교 페이지: https://claude.ai/artifact/KYxaLWe5PiZfUYNTmEKVf1
- 진단 페이지: https://claude.ai/artifact/LctjPsgWQ71Yygq7iyprbC

## 2차와 함께 진행한 새 기능 기획·디자인 (2026-11-26)

- 에셋 효과(떨기, 안개, 빛 번짐): 기획 `docs/design/asset-effects/plan.md`(codex-a), 디자인 `design-notes.md`와 아트보드 `AssetFx-*` 6장(Claude 디자이너). 결정 모두 리드 권고대로(사용자 위임). 구현은 아직(2026-11-26 당시). 2026-12-01 덧붙임: 뒤에 main `583a14dd`(fx/asset-effects)로 들어감.
- 맵 배치(평면 앞뒤 가림, 독립 Godot 장면): 제안 `docs/design/placement/proposal.md`(codex-a), 디자인 `design-notes.md`와 아트보드 `Place-*` 7장. 사용자가 여섯 가지 모두 그린 대로. 구현은 아직(2026-11-26 당시). 2026-12-01 덧붙임: 뒤에 Wave 5–6의 방 편집과 확인 장면으로 들어감(`app/src/main/maker/roomEditor.ts`, 장면은 게임의 `generated/rooms/<방>/<번호>/room.tscn`).
- 둘 다 캔버스 https://claude.ai/artifact/EAYWBLVuYYDvNDBoYRStZc 에 올림. 구현은 2차를 main에 합친 뒤 따로 하는 것을 권함.
