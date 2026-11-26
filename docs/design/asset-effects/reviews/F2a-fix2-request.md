# 재리뷰 요청: F2a 두 번째 고침 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-fx`. 결과는 본 저장소 `docs/design/asset-effects/reviews/F2a-fix2-review.md`에 씁니다.

- 범위: codex-a 커밋 `c9fce3a`(트림한 아틀라스), `e65a885`(게임 루트 등록). `F2a-fix-review.md`의 P2와 첫 P3이 고쳐졌는지와 이 고침이 새로 만든 문제만 봅니다. 고칠 방향은 `F2a-fix2-picks.md`. 소수 안개 속도(세 번째 P3)는 claude-a-4의 F1 고침에서 봅니다.
- 특히 볼 것: 트림 처리가 앞 재리뷰에서 맞았던 경우(반전, 배율, `centered`, `offset`, `region_rect`, `hframes`, 직접 그리기)를 깨지 않았는지. 여러 칸을 그릴 때 격자 나누기가 시트가 아닌 그림(맵, 프롭)에서 번짐을 자르지 않는지. 겹침 검사가 등록 에셋 목록을 읽는 시점과 실제 쓰는 시점 사이에 어긋날 수 있는지.
- 단위 테스트와 Godot 비교 테스트는 돌려도 됩니다. 앱은 띄우지 않고 `examples/`에 쓰지 않습니다.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 수를 보냅니다.
