# 01 디자인 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `01-design/`
- 확인: 2장 이상이면 사용자가 고름
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

뼈대의 자세(‘조립 자세에 가까운 자세’, `skeleton-ref.png`. 조립 자세가 아니라 팔다리가 몸통과 겹칠 수 있어 05에서 가려진 곳을 더 채웁니다) 그대로 본체와 확대도를 담은 설정 시트를 그립니다. 본체만 02로 보내고 전체 시트는 04 손질의 참고로 보존합니다. 크기와 디테일은 02와 04(Aseprite)에서 맞추므로 image_gen에 다시 맡기지 않습니다.

1. 아래 프롬프트 전체를 `01-design/design-v1.prompt.txt`에 저장합니다. 다시 요청한 이유는 RUNBOOK에 따라 덧붙입니다.
2. Codex는 프롬프트 파일 전체와 `skeleton-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다. Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> design-v1`을 부릅니다(참조는 스크립트가 붙임). Codex에서 `gen.sh`로 다른 Codex를 실행하지 않습니다.
3. 같은 경로로 `design-v2`도 만듭니다. 두 경로 모두 RUNBOOK 형식의 프롬프트·참조·시간·원본 기록을 남깁니다. 2장 이상이면 `candidates`에 적고 `needs_review`로 멈춥니다.
4. 전체 시트를 보며 본체만 들어가는 원본 픽셀 좌표 X Y W H를 정합니다. `python3 tools/make/design_sheet.py <캐릭터 폴더> design-v1 --box X Y W H`로 추출합니다(v2도 동일). 후보는 `01-design/design-v1.main.png`·`design-v2.main.png`입니다. 원본 시트를 덮거나 확대도를 02에 함께 넣지 않습니다.

## 프롬프트

```text
Create one pixel-art character model sheet for Aseprite production: one main sprite and supporting detail studies of that same design.
SHEET LAYOUT: transparent landscape sheet, left 55% reserved for ONE complete main sprite with generous transparent gutters; right 45% contains separate studies: face, hand and foot, material shading clusters, and shadow/base/highlight colour swatches. No scene, shadow, grid lines or text labels. No study may touch the main sprite.
MAIN SPRITE ONLY: Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 84x72 logical pixels, rendered at exactly 16x nearest-neighbor magnification (1344x1152 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark. These frame dimensions and the skeleton apply only to the left main panel, not to the entire reference sheet.
SUBJECT: Goblin swordsman: a small green-skinned goblin soldier with a big hooked nose, long pointed ears and spiky dark hair. Equipment: riveted iron shoulder plate on the near shoulder; leather chest strap with a brass buckle; short rusty sword with a crossguard in the near (right) hand.
POSE: Image 1 is this character's skeleton in a pose close to its model-sheet pose on a grid of 84x72 logical pixels (the same grid as the frame): light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness: true side view facing right, full body, a pose close to its model-sheet pose, every limb where Image 1 puts it. The blue line is the weapon in the near hand: draw it held out clear of the body along that line. Feet on the ground line at row 70; the character is about 56 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
SIZE: the main character must be exactly 56 logical pixels tall, including its contour. Details are enlarged explanations of the SAME features, not extra accessories or finer textures to copy into a small sprite.
PIXEL CRAFT: broad connected light and shadow clusters first; a few intentional contour steps; no scattered fur streaks, noisy tiny highlights or pillow shading. Keep face and required accents readable at native size. Detail studies show how those clusters connect at the main sprite scale; enlarged face and extremities use nearest-neighbor enlargement.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: small fierce orange eyes with a dark pupil; one lower tusk; brass belt buckle. Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): #38323e, #505a35, #788348, #a4aa62, #c9c78a, #684838, #916345, #b88a5c, #d4ad78, #85775e, #b5a58a, #d8c9aa, #eee5ce, #454f5d, #65707b, #8d9080, #545d68, #8898a5, #bdcbd0, #e5eff0, #4b4146, #6c575c, #957b80, #a47b32, #d5b65a, #f1dfa0. Thin 1-pixel dark outer contour (#38323e), softer internal edges in darker material tones, upper-left light.
```
