# 조각 1 코드 리뷰

`fix/views-tileset-check`의 `3597d816..ed531827`을 검토했습니다. 타일셋의 「현재 후보 다시 검사」에서 그림 판단으로 뺀 후보가 확인 대기로 올라갑니다. 쿼터뷰 마름모 실패 안내에는 구멍 개수와 견본 너비가 잘못 표시됩니다.

## 고쳐야 함

### A2. 다시 검사하면 그림 판단 제외 기록이 사라집니다

「현재 후보 다시 검사」는 자동 미리보기 결과만으로 `checks.json`을 다시 씁니다. 자동 검사에서 `ok`와 `fits`가 모두 참인 후보는 확인 대기로 올립니다. 이때 재질 경계나 시점 때문에 제외한 후보도 올라가고, 사용자가 「이대로 쓰기」를 눌러 직접 고를 때 볼 제외 이유가 사라집니다. 저장 단계와 확인 대기로 올리는 단계 양쪽에 그림 판단 결과를 반영해야 합니다. [pixel.py:1338](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:1338), [pixel.py:1363](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:1363), [usecases.ts:987](/Users/yhlee/agent-lab/gw-tileset-check/app/src/main/maker/usecases.ts:987)

임시 옆뷰 타일셋의 `design-v1.png`에 자동 검사 통과를 기록한 뒤 「참조와 재질 경계가 다릅니다」라는 이유로 그림 판단에서 제외합니다(`visualExclusion`). 디자인 단계가 실패한 상태에서 `pixel.py D --recheck-design 1`을 실행합니다. `D`는 임시 에셋 폴더입니다. 「후보 1장 통과」가 나오고 단계가 `needs_review`로 바뀌면서 `checks.json`과 `status.json`에서 제외 기록이 사라집니다. 밀물 절벽 1차 타일셋에도 경계 위치를 근거로 남긴 `visualExclusion` 기록이 있습니다. [밀물 절벽 checks.json:116](/Users/yhlee/agent-lab/games/tide-cliffs/art/make/cliff_tiles/01-design/checks.json:116)

### A1. 원본에서 검출한 구멍을 0칸으로 표시합니다

원본 검사는 작은 구멍이 들어 있는 칸을 찾아 타일 번호를 기록합니다. 메시지는 원본을 줄인 격자에서 빈 칸을 다시 셉니다. 칸 안에서 불투명 픽셀이 더 많으면 격자에서 구멍이 사라져 「면 안에 빈 곳이 있습니다」와 「면 안 빈 칸 0개」가 함께 나옵니다. 원본 검사에서 이미 찾은 칸을 메시지 수치에 써야 합니다. [pixel.py:760](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:760), [pixel.py:862](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:862), [pixel.py:988](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:988)

`test_tileset.py`의 32px 쿼터뷰 견본을 4배로 키우고, 확대 전 격자의 `(200, 100)` 위치에 해당하는 4×4픽셀 중 2×2픽셀만 투명하게 만듭니다. 미리보기 결과의 `alpha`는 실패하고 타일 15를 가리킵니다. 메시지는 「면 안 빈 칸 0개, 마름모 밖 색 0개」입니다.

### A1. 오른쪽 견본을 아래로 옮기면 가로도 줄었다고 안내합니다

`quarter_misfit`은 같은 높이의 줄끼리 너비를 비교합니다. 마름모를 위아래로 옮기면 폭이 넓은 줄의 높이도 바뀌므로, 이 계산은 이동을 가로 크기 차이로도 읽습니다. 사용자가 안내대로 위치와 너비를 둘 다 고치면 원래 맞던 너비까지 바꾸게 됩니다. [pixel.py:884](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:884), [pixel.py:903](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:903)

32px 쿼터뷰에 오른쪽 견본(`variantPatch`)을 켭니다. 확대 전 격자에서 참조와 같은 126×64칸짜리 오른쪽 견본을 아래로 4칸 옮깁니다. 그 뒤 전체를 4배로 키워 검사합니다. 미리보기가 「오른쪽 견본이 참조보다 아래로 4칸 밀림, 가로 14칸 좁음」을 표시합니다. 오른쪽 견본의 가로 폭은 이동 전후 모두 126칸입니다.

## 사소

- **A1. 한쪽 가장자리가 잘리면 빈 칸 수와 방향이 빠집니다.** `test_design_preview_limits_edge_fill_to_one_cell`에 있는 `trim=6, one_side=True` 경우를 재현하면 왼쪽 위 가장자리만 깎여 타일 0, 2, 4, 6이 걸립니다. 메시지는 「원본 견본의 가장자리가 한 칸 넘게 비었습니다」라고만 합니다. [pixel.py:853](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:853), [test_tileset.py:765](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/tests/test_tileset.py:765)
- **A2. 손상된 PNG 한 장이 다른 후보도 막습니다.** 자동 검사에 맞는 `design-v1.png`와 PNG로 읽을 수 없는 `design-v2.png`를 실패한 디자인 폴더에 둡니다. 다시 검사하면 이미지 파일을 읽지 못했다는 오류로 끝나고 단계가 실패에 머뭅니다. `design-v2.png`를 임시 폴더에서 빼고 다시 검사하면 기존 제작 시도의 `design-v1.png`가 확인 대기로 올라갑니다. [pixel.py:1273](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:1273), [pixel.py:1363](/Users/yhlee/agent-lab/gw-tileset-check/tools/make/pixel.py:1363)
- **A2. 「이대로 쓰기」 안내가 빠집니다.** 자동 검사를 통과하고 그림 판단으로만 제외된 옆뷰 타일셋에서는 다시 검사 안내가 먼저 선택됩니다. 후보 카드에 「이대로 쓰기」 버튼은 표시되지만, 실패 안내 줄에서는 이 방법을 찾을 수 없습니다. 작업 메모에도 나온 문제입니다. [stages.ts:239](/Users/yhlee/agent-lab/gw-tileset-check/app/src/shared/maker/stages.ts:239), [Progress.tsx:541](/Users/yhlee/agent-lab/gw-tileset-check/app/src/renderer/assets/maker/Progress.tsx:541)

## 확인 결과

- 타일셋 자동 검사에 계속 실패하면 단계가 실패에 머뭅니다. 구멍을 메운 후보는 기존 제작 시도에서 확인 대기로 올라갑니다. 확인 대기 상태에서 다시 검사를 요청하면 거절됩니다.
- 재질 다시 검사에서 격자가 맞지 않는 후보는 비교한 격자 중 색이 가장 많이 일치한 32×32 격자와 일치율 6.43%를 출력하고 실패에 머뭅니다. 그림을 정상 파일로 바꾸고 다시 검사하면 기존 제작 시도에서 확인 대기로 올라갑니다. 재질의 「현재 후보 다시 검사」 버튼이 쓰는 IPC 이름은 preload와 메인 프로세스에서 일치합니다. 재질 화면은 코드와 단위 시험으로 확인했습니다.
- 타일셋·재질 Python 시험 226개, 제작 단계·화면 관련 앱 단위 시험 140개, `npm run typecheck`가 통과했습니다. 재현에는 임시 에셋을 사용했습니다.
