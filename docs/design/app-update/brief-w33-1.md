# W33-1 지시 · 잘게 그려진 재질 견본을 요청 격자로 줄이기

맡는 사람: codex-b. 리뷰: codex-a. 계획: `plan-w33.md`의 「W33-1」과 「agy 검증 반영」 절(다르면 agy 절을 따름). agy 검증 원문: `research/w33-plan-review.md`.

## 규칙

- 시험은 돌리지 않고 새 시험도 만들지 않습니다(사용자 지시 「시험 하지마」). `py_compile`과 일회성 진단 스크립트는 됩니다.
- main에서 새 worktree `../game-workbench-w33-1`, 브랜치 `app/w33-1`로 일합니다. 합치기는 리드가 합니다. push하지 않습니다.
- `examples/`와 `~/agent-lab/games/` 아래 원본 게임은 고치지 않습니다. 확인은 아래 사본으로만 합니다.
- 드문 경우를 끝까지 쫓지 않습니다.

## 손대는 곳

- `tools/make/pixel.py`: `convert()`(`to_palette` 바로 뒤), 줄이는 함수, `grid`와 `.preview.json`의 안내
- 앱과 `tileset_grid`는 손대지 않습니다(W33-2가 앱을 고칩니다).

## 지금 문제

등불지기의 재질 `wet_stone`은 16px 타일이고 요청 견본은 32×32칸입니다. 그림 AI는 48×48칸으로 그렸고, W32-2부터 `material_grid`가 그 48×48 격자로 읽어 통과시킵니다. 02의 `material_pixels`는 48×48칸 견본에서 16×16 타일을 잘라 내서, 타일이 견본의 9분의 1뿐이고 돌 하나가 타일보다 커서 돌바닥으로 읽히지 않습니다(W32 타일: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w32-games/end/art/make/wet_stone/02-pixel/pixel-4x.png`).

## 할 일

1. **줄이는 때.** 읽은 격자 N이 요청 격자(타일 × 2)보다 크면, `convert()`에서 `to_palette` 바로 뒤에 N×N 논리 견본을 요청 격자로 줄입니다. N이 요청 격자 이하이면 지금 그대로 둡니다.
2. **두 방법 비교.** 젖은 돌바닥 두 후보로 A와 B를 모두 만들어, 16×16 타일에서 돌 틈새와 물기 점이 더 잘 읽히는 쪽을 고릅니다.
   - A: 요청 격자보다 2배 미만으로 잘게 그려졌을 때(48→32) 기존 줄 빼기 `choose_lines(line_costs(...), N − 요청)`를 불투명 견본의 행과 열에 직접 적용합니다. `shrink()`는 쓰지 않습니다.
   - B: 팔레트 뒤 겹침 면적 가중 대표색(겹친 면적이 같으면 가장 많이 겹친 칸의 색).
   - 2배 이상 잘게 그려졌으면 B를 씁니다. 하나로 정했으면 다른 쪽 코드는 남기지 않습니다.
3. **기록.** `grid`의 `blockSize`와 `fitScore`는 읽은 N×N 격자 값을 그대로 두고, `logicalSize`는 줄인 크기, `drawnSize`는 [N, N]으로 적습니다. 안내 글은 「견본이 48×48칸으로 그려져 32×32칸으로 줄였습니다」처럼 읽은 칸 수와 줄인 칸 수를 함께 적습니다. `02-pixel/recovered.png`도 줄인 크기가 됩니다.

## 확인

- `python3 -m py_compile tools/make/pixel.py`
- 사본 `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w33-games/w33-1`(원본 등불지기 복사본, 이 일 전용, 01 `failed` 시도 4):
  - `python3 tools/make/pixel.py <사본>/art/make/wet_stone --preview 01-design/design-v1.png`와 `design-v2.png`가 둘 다 통과하고 `logicalSize` 32×32, `drawnSize` 48×48인지 봅니다.
  - `--recheck-design 4`로 올린 뒤 후보 1로 02를 돌려 16×16 타일을 만듭니다. 04 이후 확정은 하지 않습니다.
  - 새 타일, A와 B 타일, W32 타일을 나란히 놓은 비교 그림을 `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w33-games/w33-1-compare.png`로 만듭니다(4배 확대, 타일 2×2 반복도 함께 보이면 좋음).
- 끝나면 커밋하고 `agent-team send claude-b`로 한 일, 바꾼 파일, 고른 방법과 이유, 비교 그림 경로, 남은 문제를 보고합니다.
