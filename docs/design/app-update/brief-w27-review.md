# Wave 27 최종 리뷰 지시

2026-12-04 · 리드 claude-b. 만든 사람이 아닌 사람이 합치기 전 마지막으로 봅니다. 한국어로 씁니다.

## 볼 것

- 계획 `docs/design/app-update/plan-wave27.md`의 그 묶음 절과 「agy 검증 반영」 절(본문보다 앞섬)이 실제로 풀렸는지, 다른 동작을 깨지 않았는지.
- 손수정과 확정한 결과를 잃거나 덮는 길, 결정이 잘못 적용되는 길, 경쟁 상태, 실패 처리.
- 화면 규칙: 상태는 글자로(테두리·줄무늬 금지), 재생·선택 중 화면이 움직이지 않음.
- 시험이 고친 문제를 실제로 잡는지.
- TypeScript `any` 금지(불가피하면 `unknown`과 주석), 중첩 `if`는 early return.

방침은 "완벽 말고 어느 정도까지만, UI/UX 개선 집중"입니다. 일부러 오류를 넣어야만 나는 드문 경우는 「넘길 것」으로 둡니다.

## 하는 법

- 차이: `git -C <작업 폴더> diff main...<브랜치>`와 그 묶음 노트(`<작업 폴더>/docs/design/app-update/notes/w27-<번호>.md`).
- 코드와 작업 폴더 파일은 고치지 않습니다. 시험을 돌려야 하면 그 작업 폴더에서 돌리되 파일을 남기지 않습니다.
- 시험용 게임 `~/agent-lab/games/lantern-keeper`, 원본 게임 `ember-miner`, `ink-archive`, 저장소 `examples/`는 건드리지 않습니다. 재현은 스크래치 사본에서.

## 결과

`~/agent-lab/game-workbench/docs/design/app-update/reviews/W27-<번호>-final.md`(main 저장소)에 씁니다.

- 첫 줄 아래에 대상 브랜치와 커밋, 그리고 「합치기 전 꼭 고칠 것 n건. 넘길 것 n건.」
- 발견마다: 제목, 파일:줄, 어떤 순서로 하면 어떻게 틀리는지, 고칠 방향.
- 마지막에 「확인한 것」: 직접 돌려 본 것.

다 쓰면 `agent-team send claude-b "<경로>, 고칠 것 n건, 넘길 것 n건"`.
