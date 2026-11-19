# 01 디자인 · rock_golem

- 캐릭터 폴더: `art/make/rock_golem/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `01-design/`
- 확인: 2장 이상이면 사용자가 고름
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

뼈대의 조립 자세(팔다리를 몸에서 떼어 벌린 자세, `skeleton-ref.png`) 그대로 옆모습의 본체 한 장만 크게 그립니다. 확대도와 색상표는 그리지 않습니다. 크기와 디테일은 02와 04(Aseprite)에서 맞추므로 image_gen에 다시 맡기지 않습니다.

1. 아래 프롬프트 전체를 `01-design/design-v1.prompt.txt`에 저장합니다. 다시 요청한 이유는 `tools/make/steps/01-design.md`에 따라 덧붙입니다.
2. Codex는 프롬프트 파일 전체와 `skeleton-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다. Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> design-v1`을 부릅니다(참조는 스크립트가 붙임). Codex에서 `gen.sh`로 다른 Codex를 실행하지 않습니다.
3. 같은 경로로 `design-v2`도 만듭니다. 두 경로 모두 RUNBOOK 형식의 프롬프트·참조·시간·원본 기록을 남깁니다. 2장 이상이면 `candidates`에 적고 `needs_review`로 멈춥니다.
4. 후보는 생성한 본체 그림 그대로 `01-design/design-v1.png`·`design-v2.png`입니다. `design_sheet.py --box`로 잘라 내지 않습니다.

## 프롬프트

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 96x84 logical pixels, rendered at exactly 12x nearest-neighbor magnification (1152x1008 px), centred on a 1536x1024 px canvas; every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
BODY ONLY: draw this one character alone and large, filling the frame. No detail studies, close-ups, colour swatches, turnarounds, extra poses or text anywhere on the canvas.
SUBJECT: 바위 골렘
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood.
POSE: Image 1 is this character's skeleton in its assembly pose on a grid of 96x84 logical pixels (the same grid as the frame): light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness: true side view facing right, full body, the near arm reaching forward and the far arm back, the near leg forward and the far leg back, every limb fully visible and separated from the torso by background. Feet on the ground line at row 82; the character is about 64 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
SIZE: the character must be exactly 64 logical pixels tall, including its contour.
PIXEL CRAFT: broad connected light and shadow clusters first; a few intentional contour steps; no scattered fur streaks, noisy tiny highlights or pillow shading. Keep the face and required accents readable at native size.
SILHOUETTE: filled solid, the figure still reads: the head, every limb and any ears, horns or tail stay distinct shapes separated by background, not one blob. Attachments such as moss, slime, drips and dirt stay inside the body contour, or take a darker tone of their own colour as their edge; never outline 1-2 pixel drips or specks hanging off the contour in the dark outline colour.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: 빛나는 노란 눈 (#e8c45a); 가슴의 빛나는 용암 핵 (#c0602e). Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```
