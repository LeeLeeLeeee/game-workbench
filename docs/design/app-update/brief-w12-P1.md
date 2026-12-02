# Wave 12 Phase 1: 픽셀 변환·손질 분할 비교 (codex-b-2)

2026-12-02 · 리드 claude-b. 계획 `plan-wave12.md`, 사용자 계획 `docs/design/ui-ux/ui-ux-improvement-plan.md` 2절. 공통 규칙은 `brief-common.md`의 "지킬 것"과 "테스트"를 따르되, 브랜치와 노트 이름은 아래대로입니다. 화면 기준은 `docs/asset-production-guide.md` 7절(정수 배율, 1배 원본 경로, 1440×960에서 넘침 없음, 상태 라벨과 동작 버튼 구분).

## 시작

worktree `~/agent-lab/game-workbench-w6-c`에서 main으로부터 브랜치 `app/w12-p1`. 노트는 `docs/design/app-update/notes/W12-P1-0.md`(확인), `W12-P1.md`(구현).

## P1-0 확인 (먼저, 그리고 리드에게 보고)

- 지금 `02-pixel`·`04-touch` 검수 화면(`TouchReview.tsx`, `ReviewCanvas.tsx`, `stageCamera.ts` 등)에 이미 있는 비교(나란히 보기, 비교 그림)와, 계획의 "같은 기준점·배율로 겹쳐 분할선을 끔"의 차이.
- 01 원본(`.main.png`)과 02·04 결과의 크기·기준점이 어떻게 다른지(원본은 큰 디자인 그림, 02·04는 픽셀 크기). 겹칠 때 무엇을 기준으로 맞출지(발 위치, 바운딩 박스, 저장된 변환 기록).
- 02·04 검사 JSON의 주의 항목(밀도, 색 덩어리, 외곽선 섞임, 밝기 폭 등) 가운데 좌표·영역이 있는 것과 없는 것의 목록. 없는 것은 도구(`tools/make/*.py`)가 영역을 내도록 고칠지, 이번에는 좌표 있는 것만 할지 권함.
- 고를 것이 있으면 후보와 권함. 노트를 쓰면 `agent-team send claude-b`로 경로와 한 줄 답, 고를 것을 보내고 리드가 고를 때까지 기다립니다.

## P1 구현 (리드가 고른 뒤)

계획 2절의 두 가지. 검증은 계획대로 `maker-preview.spec.ts`, `stage.spec.ts`에 분할선 끌기, 정수 배율 동기화, 1배 토글 회귀 시험. 끝나면 커밋 해시와 시험 결과(통과·실패·건너뜀)를 보고합니다.
