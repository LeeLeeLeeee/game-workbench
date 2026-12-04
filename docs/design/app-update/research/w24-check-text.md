# 24-3 검사 글 맞추기 조사

기준은 main `9af6da1d`입니다. 제품 코드와 기존 검사 기록을 읽고 리드의 앱 확인 기록과 대조했습니다. 아래 문구는 구현 제안입니다.

## 지금 글 → 바꿀 글

| 위치 | 지금 글 | 바꿀 글 |
| --- | --- | --- |
| 06 무기 자세 · 무대 아래, 실패 1건·주의 1건 | 자동 검사 34개 중 2개 안 맞음: 기타 검사, 외곽선 | 자동 검사 34개 중 안 맞음 1 · 주의 1 · 들기에서 팔레트 밖 1칸 |
| 07 방향 그림 · 무대 아래, 팔레트 실패 1건 | 자동 검사 10개 중 1개 안 맞음: 기타 검사 | 자동 검사 10개 중 안 맞음 1 · 주의 0 · 위 · 뒷모습에서 팔레트 밖 1칸 |
| 07 방향 그림 · 외곽선 주의만 1건인 경우 | 무대 아래 「자동 검사 10개 중 주의: 외곽선」 / 머리 줄 「남은 흠 1칸」과 확정 단추 아래 안내 | 무대 아래 「자동 검사 10개 중 안 맞음 0 · 주의 1 · 오른쪽 위 · 뒷모습에서 외곽선 빠진 곳 1칸」. 머리에는 확인과 확정 안내만 표시 |
| 07 방향 줄 · 편집 파일 내보내기 실패 또는 결과 불일치 | 「안 맞음」 칩 뒤 검사 설명에 `Aseprite exit=…`와 도구 출력, 또는 「Aseprite와 PNG가 다릅니다.」 | 「안 맞음」 칩 · 「편집 파일에서 그림을 확인하지 못했습니다」. 자세한 이유와 원문은 「자세히」에서 확인 |
| 07 방향 줄 · 다른 모델 검사를 건너뛴 경우 | 「주의」 칩 · 「다른 모델 검사 안 함」 | 그림 검사 결과에 따라 「통과」「주의」「안 맞음」 칩. 「다른 모델 검사 안 함」은 별도 알림으로 읽을 수 있음 |
| 스킬·이펙트 · 가져온 파일에서 `skills`를 여전히 읽는 경우 | `data/assets.json`을 읽는 게임 코드 (scripts/attacks.gd, scripts/mine_hud.gd) · 에이전트에게 잇기 맡기기 | 스킬 경로를 이전 파일에서 읽는 게임 코드 (scripts/attacks.gd) · 에이전트에게 잇기 맡기기 |
| 스킬·이펙트 · 가져온 파일에서 `sounds`만 읽는 경우 | `data/assets.json`을 읽는 게임 코드 (scripts/mine_hud.gd) · 에이전트에게 잇기 맡기기 | 안내와 단추를 숨김 |

06 실패 이유와 07 방향 이름은 검사 형식을 보여 주는 예입니다. 리드가 06에서 본 정확한 실패 항목은 기록에 없고, 07의 「팔레트 밖 1칸」과 두 화면의 기존 집계는 확인 기록에 있습니다. 모두 통과한 경우는 「자동 검사 N개 모두 통과」를 씁니다. (`followups.md:256–258,263–265`)

## 1. 검사 수를 같은 기준으로 세기

- 무대 아래의 `checkSummary`는 `!ok`와 `severity === 'warning'`을 같은 배열에 넣습니다. 하나라도 실패하면 배열 길이 전부를 「안 맞음」으로 씁니다. 옆 패널의 반영 결과는 별도 식으로 실패와 주의를 세며, 07에서 실행하지 않은 모델 검사도 주의에 넣습니다. 두 줄은 같은 집계 함수를 쓰고, `ok: false`는 안 맞음, `ok: true`인 주의는 주의로 셉니다. 무대 아래에서 이미 빼고 있는 `review`와 「다른 모델 검사 안 함」은 옆 패널의 집계에서도 뺍니다. 실행한 모델 검사에서 나온 주의는 세고, 건너뛴 검사 안내는 방향 줄과 「자세히」에 남깁니다. (`app/src/renderer/assets/maker/helpers.ts:312–326`, `app/src/renderer/assets/maker/Progress.tsx:435–436,1132–1137`, `tools/make/directions.py:122–153`)
- 무대 아래에는 검사 수와 실패 이유 한 건을 먼저 표시합니다. 실패가 없으면 주의 이유 한 건을 표시합니다. 나머지 이유는 「자세히」에서 확인할 수 있습니다. 「자세히」의 칩도 같은 판정 기준을 적용합니다. 06 무기 자세와 07 방향 그림의 확정은 기존대로 검사의 `ok`와 파일 기록을 확인합니다. 실제 실패는 막고 주의만 있으면 확정할 수 있습니다. (`app/src/renderer/assets/maker/Progress.tsx:1159–1163`, `app/src/renderer/assets/maker/progress/StepDetails.tsx:13–23,73–81`, `app/src/shared/maker/job.ts:116–121`, `app/src/shared/rules/workflowRules.json:66–79`, `tools/make/status.py:735–744`)

## 2. 「기타 검사」 대신 실제 이유 쓰기

- `checkSummary`는 전체 검사 ID가 이름 표에 있을 때만 이름을 붙입니다. 외곽선에만 예외가 있어 `held.outlineGaps`와 `ne.outlineGaps`는 「외곽선」, `held.palette`와 `n.palette`는 「기타 검사」가 됩니다. 등록된 자세·방향 접두어를 분리하면 이름 표의 `palette`를 찾고 범위를 「들기」「위 · 뒷모습」처럼 표시할 수 있습니다. 06은 저장된 설명에서 `held · `를, 07은 번역된 방향 이름을 한 번만 떼고 표시합니다. (`app/src/renderer/assets/maker/helpers.ts:125–145,262–274,319–325`, `app/src/renderer/assets/maker/PosesOutput.tsx:10`, `app/src/shared/maker/directions.ts:6–11`, `tools/make/poses.py:27–46`, `tools/make/directions.py:292–312`)
- 팔레트 검사에는 이미 개수가 들어 있습니다. 06 기록은 「팔레트 밖 색 N개」로 쓰지만 실제 함수는 팔레트에 없는 불투명·반투명 픽셀을 한 칸씩 셉니다. 07처럼 화면에서는 「팔레트 밖 N칸」으로 맞출 수 있습니다. 외곽선·키 등 사람이 읽을 수 있는 짧은 이유도 표시합니다. 기준만 기록된 검사에는 등록된 이름을 쓰고, 이름과 쓸 만한 이유가 모두 없으면 「자세히에서 검사 이유를 확인하세요」로 안내합니다. 알 수 없는 ID를 화면에 그대로 쓰지 않고, 기존 `Object.hasOwn` 검사를 유지합니다. (`tools/make/kinds/finalize.py:42–55`, `tools/make/pixel.py:362–364`, `tools/make/directions.py:72–94`, `app/src/renderer/assets/maker/helpers.ts:268–274`, `app/tests/unit/maker-review-screens.test.ts:146–152`)
- 같은 요약은 에셋 종류에 관계없이 현재 선택한 단계의 검사 목록을 받습니다. 캐릭터·아이템·프롭·타일셋의 02·03·04는 「픽셀 그림」 한 단계로 묶입니다. 02 변환 결과를 골라 볼 때는 02 기록을 사용합니다. 03은 목록에 따로 나오지 않으며, 선택된 기록에 검사 결과가 있을 때 같은 요약을 씁니다. 04 손질 비교에서는 맨 아래 줄 대신 옆 패널의 손질 설명에 나옵니다. 05 관절과 아이템·프롭·타일셋 마무리, 06 캐릭터 부위, 재질·벽 마무리, 맵의 칸 색상표와 배치 초안에도 같은 요약을 씁니다. 「자세히」의 타일별 문제와 손질 경고 표시도 함께 쓰므로, 요약을 고칠 때 이 위치의 검사 목록은 보존합니다. (`app/src/shared/rules/workflowRules.json:3–19`, `app/src/shared/maker/stages.ts:10–29,164–173`, `app/src/renderer/assets/maker/Progress.tsx:270–275,405–412,834–841,1011–1016,1140–1144`, `app/src/renderer/assets/maker/progress/StageNotes.tsx:75–80`, `app/src/renderer/assets/maker/TouchReview.tsx:49,95`)

## 3. 07 확정 단추 주변의 「남은 흠」 없애기

서고 필경사 사본 `w22-check/ink-archive/art/make/s3_scribe`의 `status.json`과 `07-directions/checks.json`에 확인 대기 상태가 남아 있습니다. 검사 11건 중 실패는 0건이고, `ne.outlineGaps`에 「오른쪽 위 · 뒷모습 · 남은 흠 1칸」(`ok: true`, `severity: warning`, `count: 1`), 다른 모델 검사 미실행에 `count` 없는 알림이 있습니다. `w23-check`의 같은 에셋에는 이미 확정을 마친 기록만 남아 있어 23-5 뒤 확인 대기 화면은 리드 기록을 근거로 삼았습니다. (`followups.md:250,263`)

07 검사는 외곽선 문제를 확정 가능한 주의로 기록합니다. `remainingFlawCount`는 `count`가 있는 주의를 합하고, `stageTask`는 그 합을 머리 상태와 할 일에 보냅니다. 확정 단추 아래에도 같은 수를 담은 문단을 넣어 영역 높이가 바뀝니다. 07의 머리·할 일과 확정 단추 아래에서 이 합계를 빼고, 무대 아래와 「자세히」에서 방향별 외곽선 이유를 보여 주는 편이 좋습니다. 검사 건수와 칸 수를 구분하고 칸 수는 각 검사에 붙여 표시합니다. (`plan-wave20.md:36–41`, `tools/make/directions.py:85–93`, `app/src/shared/maker/stages.ts:210–213,243–247`, `app/src/renderer/assets/maker/Progress.tsx:336–345,844–861,907–921`, `app/src/main/maker/agentTarget.ts:174`)

## 4. 07 방향 줄에서 도구 오류 줄이기

편집본을 만들고 내보낼 때 각 호출은 한 번 재시도합니다. 최종 실패하면 `directions.py`가 예외 문자열을 `<방향>.aseprite` 검사 설명에 남깁니다. 종료 코드 오류에는 stdout·stderr가 각각 마지막 8,000자까지 들어가고, 방향 줄은 실패 설명을 그대로 이어 붙입니다. 같은 검사 ID가 그림 불일치에도 쓰이므로, 방향 줄과 무대 아래에서는 ID를 기준으로 짧은 한국어 안내를 표시할 수 있습니다. 원문과 불일치 이유는 기존 기록과 「자세히」에서 읽게 합니다. 기존 기록에도 적용되고 영어 오류 형식을 해석할 필요가 없습니다. (`reviews/W23-3-final.md:14–16`, `tools/make/kinds/finalize.py:59–61`, `tools/make/aseprite_io.py:36–43,76–81`, `tools/make/directions.py:303–324`, `app/src/renderer/assets/maker/DirectionsOutput.tsx:34–51`, `app/src/renderer/assets/maker/progress/StepDetails.tsx:13–23`)

## 5. 스킬 경로를 읽는 코드에만 잇기 안내하기

`sourceReferences`는 `.gd` 파일에서 따옴표로 둘러싼 `res://data/assets.json`을 찾으면 목록에 넣습니다. 불씨 광부의 `scripts/mine_hud.gd:15–19`는 읽어 온 사전에서 `sounds`만 조회합니다. 이전 백업의 `scripts/attacks.gd:24`와 `scripts/enemy.gd:49`는 같은 파일을 읽고 곧바로 `.skills`에 접근합니다. 가져온 파일을 파싱한 결과에서 `skills`를 읽는 코드를 찾으면 두 형태를 구분할 수 있습니다. 파싱 직후 읽는 경우와 같은 스크립트에서 파싱 결과를 변수에 담아 읽는 경우부터 다룹니다. `.skills`, `['skills']`, `.get('skills', …)`을 확인하되 주석·문자열과 별개 사전의 `skills`는 세지 않습니다. 동적으로 정해지는 키와 다른 파일까지 거치는 호출은 이 범위로 판정하기 어렵습니다. (`app/src/main/assets/skillNames.ts:140–151`, `~/agent-lab/games/.wb-overnight/backup-originals-20261204-w23/ember-miner/scripts/{attacks.gd:24,enemy.gd:49,mine_hud.gd:15–19}`)

가져오기 직후와 스킬 탭을 다시 열 때 같은 함수를 호출하므로 두 곳에 적용됩니다. 참조가 0건이면 탭은 이미 잇기 안내를 그리지 않으며, 가져오기 직후에는 기존 성공 문구를 표시합니다. `skills`와 `sounds`를 함께 읽는 파일은 계속 안내에 넣고, 요청이 소리를 기존 파일에서 읽으라고 안내하는 문장은 유지합니다. 배포된 게임 파일이나 대응표의 형식을 고칠 필요는 없습니다. (`app/src/main/assets/skillNames.ts:54–66,154–180`, `app/src/renderer/assets/play/PlayLibrary.tsx:20–35,112–140,150–159`)

## 화면과 시험

- 무대 아래 기존 36px 줄은 그대로 쓰고 문구 한 줄에 말줄임을 적용합니다. 04 옆 패널과 06·07 반영 안내에는 문구가 없을 때도 한 줄 자리를 둡니다. 07 방향 줄에는 칩, 설명, 편집 단추 자리를 두고 너비가 줄면 설명에 말줄임을 적용합니다. 짧은 문구 전체는 `title`에, 긴 원문은 펼친 「자세히」에 둡니다. 방향 줄에만 높이 제한을 적용해 상세 목록은 줄바꿈할 수 있게 합니다. (`app/src/renderer/ui/layout.css:35–38,55`, `app/src/renderer/assets/maker/maker.css:1742–1779`, `app/src/renderer/assets/assets.css:362–366`)
- 상태는 기존 칩에 「통과」「주의」「안 맞음」으로 씁니다. 상태 전용 테두리나 줄무늬는 추가하지 않습니다. 모델 검사를 건너뛴 경우 실제 그림 검사로 칩을 정하고, 실행하지 않았다는 글은 검사 설명에서 읽을 수 있게 합니다. 스킬 탭에서는 같은 게임의 목록을 다시 읽는 중에 안내를 지웠다 다시 그리는 일을 피하고, 읽기가 끝나면 확인된 참조만 표시합니다. (`app/src/renderer/ui/Badge.tsx:3–10`, `app/src/renderer/assets/maker/DirectionsOutput.tsx:34–51`, `app/src/renderer/assets/play/PlayLibrary.tsx:74–83,150–159`, `plan-wave21.md:240`)
- 단위 시험은 혼합·주의만·모두 통과·모델 검사 미실행, 자세·방향 접두어, 알 수 없는 ID, 긴 도구 오류를 확인합니다. 06·07 E2E는 반영 전후 실패·주의 수, 주의만 있을 때 확정 가능, 무대·확정 단추·방향 줄의 위치가 문구에 따라 움직이지 않는지를 확인합니다. 04 손질 설명과 05 타일셋 상세도 함께 봅니다. (`app/tests/unit/maker-review-screens.test.ts:146–152`, `app/tests/unit/maker-stages.test.ts:27–36,58–74`, `app/tests/e2e/maker-preview.spec.ts:812,922–926,1006–1008`)
- 스킬 단위 시험은 직접 읽기, 변수로 읽기, 소리 전용, 주석·다른 사전, 연결을 마친 뒤를 확인합니다. 현재 E2E의 `attacks.gd`에는 경로 상수만 있으므로 실제 `skills` 조회를 넣습니다. 스킬을 읽는 파일이 남으면 기존 애드온 확인과 잇기 단추가 이어지고, 소리 전용 파일만 남으면 다시 열어도 안내가 없는지 확인합니다. (`app/tests/unit/skill-names.test.ts:85–125`, `app/tests/e2e/skill-names.spec.ts:12–27,71–99`)
