# 조각 1 리뷰 반영

2026-12-07 · claude-a · 갈래 `fix/views-tileset-check`(작업 폴더 `~/agent-lab/gw-tileset-check`)

`review-piece1.md`의 6건(고쳐야 함 3건, 사소 3건)을 모두 고쳤습니다. 틀렸다고 보고 건너뛴 지적은 없습니다.

## 커밋 8b160b9f: 쿼터뷰 마름모 실패 안내

| 지적 | 고친 것 | 시험 |
|---|---|---|
| 원본에서 찾은 구멍을 0칸으로 표시 | 원본 해상도에서 찾은 구멍 칸 수를 적습니다: 「원본 견본의 면 안에 빈 곳이 있습니다(빈 곳이 있는 칸 1개).」 어긋남 판단에 쓸 논리 격자는 `inspect_tileset_diamond`에 인자로 넘깁니다. | `test_design_preview_counts_a_hole_smaller_than_a_cell`(리뷰의 2×2픽셀 구멍) |
| 아래로 옮긴 오른쪽 견본을 가로도 좁다고 안내 | 같은 높이의 줄끼리 폭을 비교하기 전에, 다른 축으로 밀린 만큼을 먼저 되돌립니다. 리뷰 재현은 이제 「오른쪽 견본이 참조보다 아래로 4칸 밀림」만 나옵니다. | `test_design_preview_does_not_read_a_lowered_patch_as_narrower` |
| (사소) 한쪽 가장자리가 잘리면 빈 칸 수와 방향이 빠짐 | 「원본 견본의 왼쪽 위 가장자리가 한 칸 넘게 비었습니다(빈 칸 N개).」처럼 어느 가장자리인지와 칸 수를 적습니다. | 기존 `test_design_preview_limits_edge_fill_to_one_cell`에 확인 추가 |

쿼터뷰 원본 후보 세 장은 여전히 「섬이 왼쪽으로 2·3·6칸 밀림」으로 나옵니다. v2는 위아래 이동이 없는데도 나오던 「세로 3칸 좁음」이 이동을 되돌린 뒤 빠졌습니다. 손으로 고친 후보는 통과합니다.

## 커밋 c92f2ddc: 다시 검사

| 지적 | 고친 것 | 시험 |
|---|---|---|
| 그림 판단 제외 기록이 사라지고 제외 후보가 확인 대기로 올라감 | `recheck_design`이 `checks.json`을 다시 쓰기 전에 `visualExclusion` 기록을 읽어 두었다가 다시 넣습니다. 제외한 후보는 확인 대기로 올리지 않습니다. 자동 검사만 통과하고 제외된 후보뿐이면 실패로 두고 「자동 검사를 통과한 후보 N장은 그림 판단으로 제외돼 있습니다. 후보의 「이대로 쓰기」로 직접 고를 수 있습니다.」라고 알립니다. | `test_recheck_design_keeps_visual_exclusions_and_reads_past_a_broken_file` |
| (사소) 손상된 PNG 한 장이 다른 후보를 막음 | 읽을 수 없는 그림은 그 후보에만 `preview` 실패(「그림 파일을 읽을 수 없습니다: …」)로 적고, 나머지 후보는 계속 검사합니다. | 같은 시험 |
| (사소) 「이대로 쓰기」 안내가 빠짐 | 다시 검사할 수 있는 실패에서도 제외된 후보를 고를 수 있으면, 단계 안내에 「…다시 검사하거나, 제외된 후보를 이대로 쓰거나, …」를 적습니다. 실패 줄에도 「후보의 「이대로 쓰기」를 눌러 직접 고를 수도 있습니다.」를 함께 적습니다. | `maker-stages.test.ts`의 새 단위 시험, 화면 시험 확장 |

`tools/make/steps/01-design.md`에 「다시 검사는 그림 판단 제외 기록을 그대로 두고 제외한 후보는 올리지 않는다」를 한 문장 더했습니다.

## 돌린 시험

- `python3 -m pytest tools/make/tests/test_tileset.py -k "design_preview or narrow_island or lowered_patch or hole_smaller"`: 16개 통과
- `python3 -m pytest tools/make/tests/test_tileset.py -k recheck_design`: 2개 통과
- `npx vitest run tests/unit/maker-stages.test.ts -t "excluded candidate"`: 통과
- `npm run typecheck`: 통과
- `npx electron-vite build` 뒤 `npx playwright test tests/e2e/maker-tileset.spec.ts -g "현재 후보 다시 검사"`: 통과
  - 제외 기록이 있는 후보를 다시 검사하면 실패로 남습니다.
  - 그때 제외 안내, 「이대로 쓰기」 안내 줄, 「이대로 쓰기」 버튼이 보입니다.
  - 제외 기록을 지우고 다시 검사하면 확인 대기로 올라갑니다.

## 남은 것

- 확인 대기로 올릴 때 타일셋은 `status.json`의 단계 checks에 다른 후보의 `visualExclusion`도 함께 남깁니다. 에이전트가 `--checks checks.json`으로 끝낼 때와 같은 동작입니다.
