# 06-parts · 부위 나누기·저장 (✅ 부위 확정)

공통 절차는 `tools/make/RUNBOOK.md`를 따릅니다. **부위로 움직일 캐릭터**만 이 단계가 있으며, 관절을 앱에서 확정한 뒤에만 자릅니다. 확정한 `05-joints/fit.json`을 그대로 쓰며 04 그림·05 관절은 고치지 않습니다. 관절 자체가 틀리면 앱에서 관절을 다시 요청하도록 안내하고 멈춥니다.

부위는 `skeleton.json` 슬롯마다 하나입니다(두 발 템플릿은 12개, 무기를 붙이면 13개: 목은 머리에, 골반·어깨·엉덩이는 몸통에 붙음). 슬롯의 `bones`가 그 부위를 이루는 뼈입니다. 관절 단계에서 사용자가 관절을 추가·삭제하거나 조각을 합쳤으면(`join`: 슬롯 `bones`에 합친 뼈가 들어감) `skeleton.json`이 기준이며 요청 파일의 부위 목록과 다를 수 있습니다. 지운 부위로 배정했던 `edits.json` 항목은 `prepare`가 뺍니다.

## 이어받는 것

`06-parts/edits.json`은 다시 잘라도, 앱에서 부위를 다시 요청해도 이어받습니다. `fixes`의 `{cells, part}`와 `{moves: [{part, cells}, …]}`는 `prepare`가 이미 덧붙였으므로 다시 추가하지 않습니다.

**앱의 부위 고치기(2026-11-18):** 사용자가 부위 화면에서 한 부위를 골라 이웃 부위 쪽으로 끌어 영역을 넓히고(끌어서 밀기: 그 부위에 이어진 칸만 옮겨지며 떨어진 조각은 생기지 않음) "적용하기"를 누르면 앱이 `{moves}` 결정을 저장한 뒤 이 절차를 직접 돌립니다: `prepare`, `start D 06-parts`, `split.py D --recut`, `finish D 06-parts needs_review`(검토 체크 "앱의 부위 고치기로 바로 적용: …"). 칸 옮기기는 판단이 필요 없기 때문입니다. 앱이 끝내지 못하면 결정이 남아 있으므로 에이전트가 평소처럼 이어서 합니다.

## 순서

1. `start D 06-parts`.
2. `python3 tools/make/split.py D --recut`. 뼈마다 관절에서 자르고 슬롯 `bones`대로 합칩니다. 겹치면 앞 부위가 이기고, 외곽선 칸은 감싼 칠을 따르고, 가려진 곳은 그 부위 칠 색으로 채웁니다(무기 밑은 채우지 않음). 기준 그림과 다시 합친 그림을 비교합니다. 결과는 모두 `06-parts/` 아래의 `rig.json`, `parts/<부위>.json`, `layers/`, `review/`, `recompose.png`, `<char>.aseprite`(RGB, 부위마다 `<부위>.base` 레이어), `checks.json`입니다.
3. `review/parts-sheet.png`를 봅니다(부위 하나씩, 부위 하나씩 숨긴 모습, 부스러기는 자홍색). 다른 부위 칸이 들어갔으면(뒤 팔이 가슴판을, 아래팔이 칼 손잡이를 가져감) `06-parts/edits.json`에 옮깁니다. 자를 때마다 뒤에 적용되므로 `--recut`해도 남습니다.

   ```json
   [{"part": "torso", "cells": [[40, 50], [41, 50]]},
    {"part": "weapon", "box": [52, 44, 56, 48], "from": "arm_near_lo"}]
   ```

4. `fit.json`이나 `edits.json`을 바꾼 뒤에는 `--recut`이 필요합니다(안 하면 멈춤). `parts/<부위>.json`의 `rows`를 손으로 고치는 것은 가려진 곳을 더 칠할 때만 마지막에 합니다. `--recut`하면 사라지므로 이후에는 `python3 tools/make/split.py D`로 검사·저장만 다시 합니다.
5. `review/stand-4x.png`는 맞춘 자세에서 뼈를 `skeleton.json`의 `rest` 각도로 돌린 기본 자세 변환 점검이며 완성된 서 있기 애니메이션이 아닙니다. 팔다리가 통째로 떨어지면 자르기 실수인지 봅니다.
6. 검사(2026-11-18부터): 부위는 같은 에셋으로 자세를 잡아 이미지를 다시 요청하는 데 주로 쓰므로, 그림이 그대로이고 칸이 맞는 부위에 들어갔는지가 기준입니다. `recompose`(0px), `aseprite`, `crumbs`(0)만 통과해야 끝내며 앱도 `recompose`·`aseprite`가 실패하면 확정을 막습니다. `joints`(회전 연결), `misassigned`, `emptyParts`, `tinyParts`, `boneOnPart`, `stand`는 `ok: true`인 알림이고 살펴볼 것이 있으면 `severity: "warning"`입니다. **`emptyParts`(칸이 하나도 없는 부위)는 끝내기 전에 고칩니다.** 관절 단계에서 위 뼈를 합친 뒤 발처럼 끝 조각의 칸이 모두 이웃 조각으로 들어갈 수 있습니다. 그 관절 둘레에서 빈 부위에 속해야 할 칸을 `edits.json`으로 옮기고 `--recut`합니다. 그림에 그 부위가 정말 없으면 검토 체크에 적고, 앱의 관절 단계에서 그 조각도 합치라고 안내합니다. 다른 부위 칸이 눈에 띄게 섞였으면(뒤 팔이 가슴판을 가져감) 옮기고, 그림 때문인 작은 조각·뼈 선·작은 틈은 이 검사들을 맞추려고 시간을 쓰지 말고 검토 체크에 한 줄로 적습니다. 에이전트가 대신 확정하거나 결정을 쓰지 않습니다. 기준 그림 자체를 고쳐 검사를 맞추지 않습니다.
7. 끝: `finish D 06-parts needs_review --output 06-parts/recompose.png "다시 합친 그림" --output 06-parts/review/joints-4x.png "그림에 맞춘 관절" --output 06-parts/review/parts-sheet.png "부위 하나씩" --output 06-parts/review/order.png "겹침 순서" --output 06-parts/review/misassigned-4x.png "잘못 배정 의심" --output 06-parts/review/stand-4x.png "기본 자세 변환 점검" --output 06-parts/<char>.aseprite "Aseprite 파일" --checks D/06-parts/checks.json --check review ok "<옮긴 칸, 남은 검사와 이유>"`. 앱에서 부위를 확정하거나 다시 요청하도록 안내하고 멈춥니다. 마지막 확인 지점이므로 확정하면 앱이 게임에 넣습니다.

## 부위 품질 검사

`part_checks.py`의 `QUALITY_LIMITS`에서 교정 상수를 관리합니다. 관절마다의 결과는 `pass`·`warning`(주의)·`fail`(큰 틈) 세 가지로 남지만, `checks.json`의 `joints` 항목 자체는 알림(`ok: true`, 하나라도 주의·실패면 `severity: "warning"`)이며 확정을 막지 않고 이유도 묻지 않습니다. 앱은 자세히의 "회전 점검 (참고)"에서 관절별 그림을 보여 줍니다.

| 값 | 기준 |
|---|---|
| `angle: 15` | 움직이는 자식 부위 레이어만 관절 중심으로 −15°·+15° 최근접 회전. 루트와 같은 부위에 합친 내부 뼈는 제외 |
| 단면 너비 `w` | 뼈 방향으로 관절 앞뒤 1.5칸 안의 자식 칸을 수직으로 잰 너비. 칸이 없으면 `max(1, 2×뼈 radius+1)` |
| `min_radius: 3`, `max_radius: 12` | 반경 `ceil(w/2)+1`을 3–12칸으로 제한. 원형 안이면서 부모의 2칸 이웃인 곳에서 정지 때 채워졌다가 비는 칸이 `gap` |
| `min_gap: 4`, `gap_width: 0.65` | 같은 회전에서 `gap ≥ max(4, ceil(0.65w))`이고 아래 내부 틈 조건도 맞으면 큰 틈 실패 |
| `min_interior_gap: 2`, `interior_width: 0.2` | 정지 때 상하좌우도 채워졌던 틈이 `interiorGap`. `interiorGap ≥ max(2, ceil(0.2w))`를 함께 요구해 작은 외곽선 흔들림은 주의로 둠 |
| `loose_width: 0.5` | 정지·각 회전에서 분리 칸이 `max(2, ceil(0.5w))`보다 많거나 부위 전체가 떨어지면 실패. 1칸 확장한 자식의 연결 조각으로 최근접 회전의 1px 균열을 합치고 원래 칸만 셈. 부모와 겹치거나 8방향으로 닿는 원래 칸이 하나라도 있으면 붙은 조각 |
| 반대편·그림 밖 | 뼈 끝이 있고 칸의 90% 이상이 중심 뒤 `max(2, w/2)`보다 멀며 앞 1칸 너머에는 없으면 실패. 원래 있던 부위가 회전 후 전부 사라지거나 관절이 그림 밖이어도 실패. 빈 선택 부위는 주의 |
| `cluster_cells: 8`, `foreign_share: 0.2` | 그 부위의 알려진 비외곽선 재질 중 20% 이하인 재질의 8칸 이하 연결 조각만 배정 의심 후보 |
| `neighbour_radius: 2`, `dominant_share: 0.5` | 후보에서 가로·세로·대각선 2칸 이내의 다른 부위에 그 재질이 50% 이상이면 제안. 후보가 여럿이면 닿는 칸 수, 앞 부위 순으로 선택 |

- `review/motion-<관절>.png`: 중심 주변 최대 25×25칸을 8배로 확대해 정지·음수·양수 각도를 숫자로 붙입니다. 틈은 자홍색, 분리는 붉은색입니다. `checks.json`의 `joints` 항목은 전체 `severity`·`angle`을, 관절 배열은 관절·부위·부모·중심·`ok`·`severity`·`width`·`radius`·`limits`·`wrongSide`·`present`·`restDetached`·`gap`·`detached`·그림 경로를 남깁니다. 각 `poses`에는 `angle`·`gap`·`interiorGap`·`detached`·`present`·`gapCells`·`detachedCells`가 있습니다. 큰 틈은 가려진 채움을 손질하고 실제 중심이 틀렸으면 관절 다시 요청을 안내한 뒤 멈춥니다.
- `review/misassigned-4x.png`: 의심 칸을 자홍색으로 표시합니다. 재질은 `material.py`의 팔레트 이름(없으면 기존 색 분류)입니다. 외곽선·알 수 없는 재질·가려진 채움은 제외합니다. `misassigned` 항목의 `parts`는 부위별 의심 칸 수, `suspects`는 현재 부위·제안 부위·재질·칸 목록이며 의심 칸이 있으면 주의(`severity: "warning"`)입니다. 이는 제안이므로 자동으로 옮기지 않고 그림을 보고 위 절차대로 수정하거나 이유를 남깁니다.
- `review/order.png`: `rig.json` 슬롯과 같은 뒤→앞 순서로 부위 영역을 잘라 번호가 붙은 3열 격자로 보여 줍니다. 앱은 같은 레이어를 한국어 이름과 번호로 표시합니다. 순서는 그대로 두며 잘못된 배정을 겹침으로 감추지 않습니다.
- 앱은 큰 그림 하나(부위 색·원래 색)에서 마우스를 올리거나 고정한 부위를 밝게 보여 주고 가려진 채움을 빗금으로 표시합니다. 의심 칸은 그 항목이나 칸이 든 부위에 마우스를 올렸을 때만 자홍색으로 보이며, 칸이 든 부위는 노란 테두리, 제안 부위는 하늘색 테두리입니다. 의심 제안과 "이 부위로 칸 옮기기"는 칠하기만 열고 보내기 전에는 결정을 쓰지 않습니다. 옛 파일에 새 검사가 없으면 연결·배정 각각 기록 없음을 알립니다.
- 교정 상수를 바꿀 때는 예제를 고치지 않고 복사본으로 검사합니다. 교정 기록은 `docs/character-maker-architecture.md` 5-2절 10에 있습니다.
