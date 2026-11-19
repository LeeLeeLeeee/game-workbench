# Sprite Lab 기사 실험 기록 (그림 규칙에서 옮김)

`docs/asset-rules.md`에 있던 기사 동작 실험(1–6차)의 수치·프롬프트 틀·기사 전용 보정을 2026-11-17에 이 보고서로 옮겼습니다. 그 실험의 결과이며 새 캐릭터나 다른 종류의 에셋에 자동 적용하지 않습니다. 현재 제작 절차는 [제작 RUNBOOK](../../tools/make/RUNBOOK.md)과 단계 지침, 그림 판단은 [에셋 규칙](../asset-rules.md)을 따릅니다. 근거: `examples/sprite-lab/art/prompt-lab/report.md`(1–6차), `examples/sprite-lab/art/README.md`.

## 0. 프롬프트로 된 것과 안 된 것

| 프롬프트로 된 것 | 프롬프트로 안 된 것 (후처리 + 자동 검사로 지킴) |
|---|---|
| 정확한 픽셀 격자 문구 → 격자가 선명해짐 (1차) | 정확한 크기·키 → 클립마다 키가 달랐음 (2–3차, 사용자 지적) |
| 낮은 해상도 참조(목표 해상도로 그린 기준 프레임) → 크기와 생김새 유지 (2차) | 팔레트 → 24색을 적어도 다른 색이 섞임 (1–3차) |
| 동작 문구 → 오르내림 방향, 칼날이 끊기지 않음, 궤적 모양 (3차) | 다리 교대 → 0/2 (3차) |
| | 얼굴·눈 색 일관성 → 프롬프트(p7) 18%, 후처리(덮어쓰기) 55% (4차, 사용자 지적) |
| | 옷차림 일관성 → "참조에 없는 옷은 그리지 마라"는 문장이 효과 없음 (5차, 사용자 지적) |
| | 무릎 보호대 크기·가죽 색처럼 정해진 세부 → 방향만 바뀌고 맞지 않음, 부츠의 약 40%는 여전히 다른 색 (6차) |
| | 칼 든 손 → 문장을 더한 시트 4장 중 2장이 5–8프레임을 좌우로 뒤집음 (5·6차) |

## 1. 확정된 기준 그림으로 동작 시트를 생성할 때의 문단

기사 동작 실험에 사용한 틀입니다. 현재 새 캐릭터의 디자인은 설정 시트 방식을 쓰며 실제 프롬프트는 앱이 쓴 `requests/01-design.md`를 따릅니다. 이 문단을 모든 종류의 에셋이나 기본 제작 단계에 붙이지 않습니다.

```text
Create a pixel-art sprite sheet authored on an exact logical pixel grid: <cols>x<rows> frames of <W>x<H> logical pixels, rendered at exactly <N>x nearest-neighbor magnification; every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring of every frame transparent. Truly transparent background, no scene, no shadow, no text.
SUBJECT: the exact character in Image 1. Image 1 is ALREADY drawn at the target resolution: keep exactly the same logical pixel size, proportions, head size, outline, shading style and colours, and redraw only the pose. <one line per body region: what is worn and carried, which hand holds what>.
OUTFIT LOCK: every frame wears exactly the outfit of the reference and nothing else. Do not add, remove or restyle any garment, strap, scarf, collar, belt, pouch, cape or ornament; a detail that is not visible in the reference does not exist. The weapon stays in the same hand and the shield on the same arm in every frame; never mirror a frame.
EFFECTS: draw swing trails and smears only in their own 1-2 colours, without an outline, separated from the weapon and the body by at least one outline or transparent pixel.
PALETTE: use ONLY these colours: <the .gpl list>.
```

- 참조 그림은 **목표 해상도로 그린 기준 프레임**(예: idle 1번을 8배로 키운 것)을 썼습니다. 크게 그린 일러스트를 참조로 주면 세부가 늘고 크기가 커졌습니다(2차).
- 동작 문단은 프레임마다 자세를 적고, 어느 프레임이 가장 낮고 높은지 적었습니다(3차).
- `OUTFIT LOCK`과 `EFFECTS`는 효과가 증명되지 않았습니다(5차). 해가 없어 넣었지만, 이것으로 옷차림이 맞는다고 보지 않습니다.

## 2. 부위를 바꿔 낄 기사

- 장비를 바꿔 낄 기사는 **장비를 뺀 같은 그림**도 받아 두었습니다(투구를 벗긴 같은 기사). 완성 그림을 잘라 부위로 나누면 가려진 곳(투구 밑 머리, 몸 뒤 방패)은 그려진 적이 없기 때문입니다(사용자 지적: "캐릭터 머리가 걍 날라가버렸는디").
- 받아 온 그림은 격자 복원 → 팔레트 → 기준 프레임과 몸이 가장 많이 겹치는 자리에 놓기 순서로 맞췄습니다(`art/parts/fill_hidden.py`).

## 3. 기사 동작 실험의 보정 사례

일반 원칙은 [에셋 규칙 2절](../asset-rules.md#2-후처리-원칙)에 남겼습니다. 아래는 그 원칙이 나온 기사 실험의 구체 보정입니다.

- **키:** 서 있는 프레임 사이의 키 차이 1px 기준을 썼습니다.
- **얼굴 덮어쓰기:** 기준 프레임(idle 1번)의 얼굴과 눈을 덮어썼습니다. 기사 walk는 얼굴이 1–2px 길게 그려져서, 턱까지만 덮으면 원래 턱 한 줄이 남아 목도리처럼 보였습니다(사용자 지적, 5차). 그래서 walk만 아래로 2줄 더 덮었습니다(`NECK_ROWS`). 팔이나 무기가 머리 옆을 지나는 프레임(attack 3번)은 범위를 넓히지 않았습니다(넓히면 그 위에 머리카락이 붙음). 갑옷 색 덩어리가 상자 밖까지 이어지면 덮어쓰지 않았습니다(칼, 팔, 방패, 어깨 갑옷 보호).
- **픽셀 패치:** `art/patches.json`.
- **색 다시 칠하기:** 밝기 순위로만 바꾸면 비슷한 밝기의 두 색이 다른 단계로 갈라져, 색상 차이를 고치는 대신 밝기 차이가 생겼습니다(가죽 색 시험, `examples/sprite-lab/art/review-2026-11-01.md`).
- **덮어쓰기 추가:** 투구를 덮어쓰면 오르내림 높이와 머리 가로 위치가 바뀌었습니다(투구 시험).
- **이펙트 대비:** 밝은 배경만 맞추면 회색·풀색 배경에서 더 안 보였습니다(궤적 시험).
- **입력이 바뀌면 멈춤:** 부위 라벨의 프레임 해시를 `art/parts/labels/sources.json`에 기록했습니다.

## 4. 기사 전용 검사와 파일

- 기사 전용 검사는 `examples/sprite-lab`에서 `python3 art/test_pipeline.py`로 실행합니다.
- 생성 요청은 이전 경로 `art/raw/gen.sh`를 썼습니다.
- 손으로 고친 뒤 원본부터 다시 만드는 `pipeline.py --force`는 손수정을 지웁니다. 내보내기 스크립트만 돌립니다.
- 교체 장비 레이어 이름은 `<자리>.<변형>`(예: `helmet.iron`, `shield.round`)이고 순서는 `parts.json`의 `order`입니다. 기본이 아닌 변형(예: `helmet.gold`)은 숨겨 둡니다.
