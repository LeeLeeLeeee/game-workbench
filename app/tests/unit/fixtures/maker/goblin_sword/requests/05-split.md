# 05 부위 나누기·저장 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `05-split/`
- 확인: 확정 · 부위 확인 (사용자가 앱에서 확정할 때까지 멈춤)
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

1. 관절 맞추기: `python3 tools/make/split.py <캐릭터 폴더> --propose`가 `skeleton.json`의 관절을 04 기준 그림의 팔다리에 붙여 `05-split/fit.json` 초안을 씁니다(파일이 있으면 그대로 둠). `--joints`로 `05-split/review/joints-8x.png`를 보며 고칩니다. 끝이 열린 뼈(무기 끝, 발끝)는 `tips`에 `{뼈: [x, y]}`로 적습니다.
2. 자르기: `python3 tools/make/split.py <캐릭터 폴더>`. 뼈마다 맞춘 관절에서 자른 뒤 `skeleton.json` 슬롯의 `bones`대로 부위로 합칩니다. 부위가 겹치면 앞 부위가 가져가고, 외곽선 칸은 감싼 칠을 따릅니다.
3. 잘못 들어간 칸은 `05-split/edits.json`에 `{"part", "cells": [[x, y], …]}` 또는 `{"part", "box": [x0, y0, x1, y1], "from"}`로 적습니다. 자를 때마다 뒤에 적용되므로 `--recut`으로 다시 잘라도 남습니다.

부위 13개 (뒤 → 앞):

`arm_far_lo`, `arm_far_up`, `foot_far`, `leg_far_lo`, `leg_far_up`, `torso`, `head`, `foot_near`, `leg_near_lo`, `leg_near_up`, `arm_near_up`, `arm_near_lo`, `weapon`

- 가려진 곳(몸 뒤 팔·다리)은 그 부위 자기 칠 색으로 채웁니다. 무기 쪽으로는 채우지 않습니다. 채운 픽셀은 앞 부위 밑에만 둡니다.
- 부위를 뒤에서 앞 순서로 다시 합치면 기준 그림과 0px 차이여야 합니다.
- `goblin_sword.aseprite`에 RGB로, 부위마다 레이어 하나(`<부위>.base`)로 저장합니다.
- `skeleton.json`은 고치지 않습니다. 그림이 요청과 다르면(예: 칼을 다른 손에 듦) 어떻게 맞췄는지 검토 체크에 적습니다.

## 검사

- 합친 그림 = 기준 그림
- 부스러기 0개: 부위를 하나씩 숨겼을 때 다른 부위에 떨어져 남는 조각
- 작은 조각 없음: 보이는 칸 20개 미만이거나 5줄 미만인 부위
- 뼈 위치: 부위의 뼈 선이 대부분 자기 부위 위에 있음
- 기본 자세 변환 점검: 부위를 rest 방향으로 돌려 틈과 겹침을 확인

검토 그림: `05-split/review/parts-sheet.png`(부위 하나씩, 하나씩 숨긴 모습), `05-split/review/stand-4x.png`(왼쪽은 조립 자세, 오른쪽은 `skeleton.json`의 `rest` 방향으로 부위를 회전한 점검용 그림. 가려진 곳을 새로 그리거나 서 있는 동작을 완성한 것이 아님).

결과: `05-split/` 부위 그림, `goblin_sword.aseprite`. 다 되면 `needs_review`로 쓰고 멈춥니다.
