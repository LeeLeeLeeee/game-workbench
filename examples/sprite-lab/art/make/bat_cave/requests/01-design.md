# 01 디자인 · bat_cave

- 캐릭터 폴더: `art/make/bat_cave/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `01-design/`
- 확인: 2장 이상이면 사용자가 고름
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

뼈대의 조립 자세(팔다리를 몸에서 떼어 벌린 옆모습, `skeleton-ref.png`) 그대로 본체와 확대도를 담은 설정 시트를 그립니다. 본체만 02로 보내고 전체 시트는 04 손질의 참고로 보존합니다. 크기와 디테일은 02와 04(Aseprite)에서 맞추므로 image_gen에 다시 맡기지 않습니다.

1. 아래 프롬프트 전체를 `01-design/design-v1.prompt.txt`에 저장합니다. 다시 요청한 이유는 RUNBOOK에 따라 덧붙입니다.
2. Codex는 프롬프트 파일 전체와 `skeleton-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다. Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> design-v1`을 부릅니다(참조는 스크립트가 붙임). Codex에서 `gen.sh`로 다른 Codex를 실행하지 않습니다.
3. 같은 경로로 `design-v2`도 만듭니다. 두 경로 모두 RUNBOOK 형식의 프롬프트·참조·시간·원본 기록을 남깁니다. 2장 이상이면 `candidates`에 적고 `needs_review`로 멈춥니다.
4. 전체 시트를 보며 본체만 들어가는 원본 픽셀 좌표 X Y W H를 정합니다. `python3 tools/make/design_sheet.py <캐릭터 폴더> design-v1 --box X Y W H`로 추출합니다(v2도 동일). 후보는 `01-design/design-v1.main.png`·`design-v2.main.png`입니다. 원본 시트를 덮거나 확대도를 02에 함께 넣지 않습니다.

## 프롬프트

```text
Create one pixel-art character model sheet for Aseprite production: one main sprite and supporting detail studies of that same design.
SHEET LAYOUT: transparent landscape sheet, left 55% reserved for ONE complete main sprite with generous transparent gutters; right 45% contains separate studies: face, hand and foot, material shading clusters, and shadow/base/highlight colour swatches. No scene, shadow, grid lines or text labels. No study may touch the main sprite.
MAIN SPRITE ONLY: Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 92x72 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1380x1080 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark. These frame dimensions and the skeleton apply only to the left main panel, not to the entire reference sheet.
SUBJECT: Cave bat monster, a compact chunky furry bat seen from the right in a three-quarter hovering pose: a small round charcoal and deep-violet furry body and head, TWO tall pointed ears with plum inner ears, two large pale warm yellow eyes with dark pupils, a small muzzle with a pair of tiny white fangs, and two small clawed feet tucked under the body. TWO fully attached bat wings spread in a shallow V: the larger near wing sweeps up and back to the left of the body, the slightly smaller far wing sits behind and to the right; each has a wine and plum membrane, three or four dark finger struts radiating from the wrist and a scalloped rear edge, and thick wing roots joined to the shoulders. Both wings stay visible; no thin neck and no detached hands. It is a bat, not humanoid, not a dragon, not a butterfly. Strong simple flat opaque colour clusters, no floating particles or stray specks, no shadow or floor.
STYLE CONCEPT: Classic 16-bit RPG pixel art. Balanced curved and angular contour clusters. Several discrete shade bands forming volume through deliberate connected pixel clusters. Distinguish only the materials already specified, using their highlight shapes. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood.
POSE: Image 1 is this character's skeleton in its model-sheet pose on a grid of 92x72 logical pixels (the same grid as the frame): light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness: true side view facing right, full body, every bone placed as in Image 1, every limb fully visible and separated from the torso by background. Feet on the ground line at row 70; the character is about 56 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
SIZE: the main character must be exactly 56 logical pixels tall, including its contour. Details are enlarged explanations of the SAME features, not extra accessories or finer textures to copy into a small sprite.
PIXEL CRAFT: broad connected light and shadow clusters first; a few intentional contour steps; no scattered fur streaks, noisy tiny highlights or pillow shading. Keep face and required accents readable at native size. Detail studies show how those clusters connect at the main sprite scale; enlarged face and extremities use nearest-neighbor enlargement.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: two tall pointed ears with plum inner ears; two pale warm eyes with dark pupils and a small muzzle with two tiny white fangs; two fully attached bat wings, near and far both visible, wine and plum membranes with dark finger struts and scalloped rear edges; two small clawed feet under the compact charcoal and violet furry body; bat silhouette: not humanoid, not a dragon, not a butterfly. Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #1e171e, #2a2233, #3f3550, #5c4e72, #7f6f96, #3a1230, #65204a, #8d3a66, #b25f86, #f4e1a3, #eee6d2, #c98aa0. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#1e171e), softer internal edges in darker material tones, upper-left light.
```
