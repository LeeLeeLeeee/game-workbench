# 06 부위 나누기·저장 · test

- 캐릭터 폴더: `art/make/test/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `06-parts/`
- 확인: 확정 · 부위 (사용자가 앱에서 확정할 때까지 멈춤)
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

확정한 `05-joints/fit.json`으로 부위를 자릅니다. `04-touch/base.*`와 관절은 고치지 않습니다.

1. `python3 tools/make/split.py <캐릭터 폴더>`로 자릅니다. 결과는 모두 `06-parts/`에 둡니다.
2. 잘못 들어간 칸은 `06-parts/edits.json`의 목록 뒤에 `{"part": "부위 이름", "cells": [[x, y], …]}`로 덧붙입니다. 기존 목록을 지우지 않습니다.
3. 앱의 수정 요청은 `prepare`가 목록에 덧붙입니다. `--recut`으로 다시 자릅니다. 다시 자르거나 다시 요청해도 목록은 남습니다.

부위 19개 (뒤 → 앞):

`leg2_far_lo`, `leg3_far_lo`, `leg1_far_lo`, `leg4_far_lo`, `leg1_far_up`, `leg3_far_up`, `leg4_far_up`, `leg2_far_up`, `abdomen`, `torso`, `head`, `leg1_near_up`, `leg4_near_up`, `leg3_near_up`, `leg2_near_up`, `leg1_near_lo`, `leg3_near_lo`, `leg2_near_lo`, `leg4_near_lo`

가려진 곳은 그 부위 자기 칠로 채웁니다. 앞 부위 밑에만 두고 무기 쪽으로는 채우지 않습니다.

## 검사

- 합친 그림 = 기준 그림 (0px 차이)
- 부스러기와 작은 조각 없음
- 뼈 선이 자기 부위 위에 있음
- 기본 자세 변환 점검: 부위를 rest 방향으로 돌려 틈과 겹침을 확인
- Aseprite 합친 그림 = 기준 그림

결과: `06-parts/rig.json`, `parts/`, `layers/`, `review/`, `recompose.png`, `06-parts/test.aseprite`, `checks.json` (모두 `06-parts/` 안).
확인 그림: `06-parts/review/parts-sheet.png`, `06-parts/review/stand-4x.png`, `06-parts/review/flex-4x.png`. stand 그림은 기본 자세 변환 점검이며 완성된 서 있기 애니메이션이 아닙니다. flex 그림은 팔다리마다 크게 꺾은 전신입니다.
부위 판단은 `--look`으로 다른 모델에게 두 번 따로 묻고, 두 번 다 짚은 지적과 움직이면 바로 보이는(visible) 지적을 고칩니다. 넘어가기로 한 지적은 `06-parts/look-accepted.json`에 이유와 함께 적습니다.

확인 그림을 보고 검토 체크를 적은 뒤 `needs_review`로 멈춥니다.
