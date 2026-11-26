# 재리뷰 요청: F2a 고침 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-fx`. 결과는 본 저장소 `docs/design/asset-effects/reviews/F2a-fix-review.md`에 씁니다.

- 범위: codex-a 커밋 `3e0bd24 6e64b4f 9f746b0 6fda908 a1d84e3` (`git show <커밋>`). 리뷰 `F2a-review.md`의 다섯 건이 고쳐졌는지와, 이 고침이 새로 만든 문제만 봅니다. 고칠 방향은 `F2a-picks.md`.
- codex-a가 남긴 경우: 원본보다 큰 사각형에 직접 그리는 노드는 `fx_rect_scale`에 비율을 넣어야 함(셰이더 맨 위 주석). 같은 CanvasItem에 여러 배우를 그리는 아레나의 개별 적용은 게임 변경이라 범위 밖. 이 둘이 주석대로 하면 실제로 맞는지는 봐 주세요.
- 특히 볼 것: 반전과 배율을 셰이더가 스스로 알아내는 방법이 `Sprite2D`, `AnimatedSprite2D`의 `centered`, `offset`, 영역(region), 시트 프레임에서도 맞는지. 겹침 거절이 정상 경로(기본 등록 위치)를 막지 않는지. 두 번 실패 때 백업이 남는 위치와 다음 내보내기가 그 백업을 어떻게 다루는지. 3600초 시계 경계.
- 단위 테스트와 Godot 비교 테스트는 돌려도 됩니다. 앱은 띄우지 않고 `examples/`에 쓰지 않습니다.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 수를 보냅니다. 지금 하는 F1 리뷰를 먼저 끝내도 됩니다.
