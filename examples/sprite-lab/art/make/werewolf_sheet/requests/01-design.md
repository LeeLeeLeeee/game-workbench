# 01 디자인 · werewolf_sheet

- 캐릭터 폴더: `art/make/werewolf_sheet/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `01-design/`
- 확인: 2장 이상이면 사용자가 고름
- 규칙: `docs/asset-rules.md`

## 할 일

뼈대의 조립 자세(팔다리를 몸에서 떼어 벌린 옆모습, `skeleton-ref.png`) 그대로 본체와 확대도를 담은 설정 시트를 그립니다. 본체만 02로 보내고 전체 시트는 04 손질의 참고로 보존합니다. 크기와 디테일은 02와 04(Aseprite)에서 맞추므로 image_gen에 다시 맡기지 않습니다.

1. 아래 프롬프트가 `01-design/design-v1.prompt.txt`입니다. 그 파일이 없으면 `gen.sh`가 이 블록을 그대로 저장합니다.
2. 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> design-v1`을 부릅니다. 참조 그림 `skeleton-ref.png`는 스크립트가 붙입니다. 하위 에이전트에서 부르지 않습니다.
3. 같은 프롬프트로 `tools/make/gen.sh <캐릭터 폴더> design-v2`도 부릅니다. 2장 이상이면 `candidates`에 적고 `needs_review`로 멈춥니다.
4. 전체 시트를 보며 본체만 들어가는 원본 픽셀 좌표 X Y W H를 정합니다. `python3 tools/make/design_sheet.py <캐릭터 폴더> design-v1 --box X Y W H`로 추출합니다(v2도 동일). 후보는 `01-design/design-v1.main.png`·`design-v2.main.png`입니다. 원본 시트를 덮거나 확대도를 02에 함께 넣지 않습니다.

## 프롬프트

```text
Create one pixel-art character model sheet for Aseprite production: one main sprite and supporting detail studies of that same design.
SHEET LAYOUT: transparent landscape sheet, left 55% reserved for ONE complete main sprite with generous transparent gutters; right 45% contains separate studies: face, hand and foot, material shading clusters, and shadow/base/highlight colour swatches. No scene, shadow, grid lines or text labels. No study may touch the main sprite.
MAIN SPRITE ONLY: Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 96x84 logical pixels, rendered at exactly 14x nearest-neighbor magnification (1344x1176 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark. These frame dimensions and the skeleton apply only to the left main panel, not to the entire reference sheet.
SUBJECT: A feral brown werewolf for a 16-bit side-view action game. Broad muzzle, upright triangular ears, gold eye, dark nose, two ivory fangs, powerful chest, bare clawed hands, raised hocks and clawed toes, continuous bushy tail. Plain dark plum ragged waistcloth only. Broad chest light mass and cool shadow mass; fur described by three or four large stepped locks, never repeated fine fur scratches. Face silhouette and eye are the focal point. Supporting studies explain the same muzzle, claw grouping, fur clusters and waistcloth folds.
STYLE CONCEPT: Classic 16-bit RPG pixel art. Balanced curved and angular contour clusters. Several discrete shade bands forming volume through deliberate connected pixel clusters. Distinguish only the materials already specified, using their highlight shapes. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood.
POSE: Image 1 is this character's skeleton in its model-sheet pose on a grid of 96x84 logical pixels (the same grid as the frame): light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness: true side view facing right, full body, the near arm reaching forward and the far arm back, the near leg forward and the far leg back, every limb fully visible and separated from the torso by background. Feet on the ground line at row 82; the character is about 64 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
SIZE: the main character must be exactly 64 logical pixels tall, including its contour. Details are enlarged explanations of the SAME features, not extra accessories or finer textures to copy into a small sprite.
PIXEL CRAFT: broad connected light and shadow clusters first; a few intentional contour steps; no scattered fur streaks, noisy tiny highlights or pillow shading. Keep face and required accents readable at native size. Detail studies show how those clusters connect at the main sprite scale; enlarged face and extremities use nearest-neighbor enlargement.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: gold eye in a dark socket readable at 64px; dark muzzle and two ivory fangs; three grouped claws per hand; raised hocks and broad clawed toes; continuous two-segment bushy tail; one plum waistcloth; no extra accessories. Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #1e171e, #35323e, #51515e, #777784, #a6a9b2, #d8dce0, #3e2c29, #61453b, #876552, #b39778, #6a372c, #a15a34, #cc8848, #e5b76d, #f2dba1, #d8b554, #f0e3bd, #4e3545, #81515d, #b07e83. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#1e171e), softer internal edges in darker material tones, upper-left light.
```
