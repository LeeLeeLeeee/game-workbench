# 01 디자인 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `01-design/`
- 확인: 2장 이상이면 사용자가 고름
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

뼈대의 자세(‘조립 자세에 가까운 자세’, `skeleton-ref.png`. 조립 자세가 아니라 팔다리가 몸통과 겹칠 수 있어 06에서 가려진 곳을 더 채웁니다) 그대로 옆모습인 같은 캐릭터의 서로 다른 안 3개를 한 장에 나란히 받습니다. 디자인은 형태·비율·실루엣·색 배치·꼭 남길 디테일을 고르는 초안이며, 크기와 픽셀 디테일은 02–04에서 만듭니다.

1. 아래 프롬프트 전체를 `01-design/sheet-v1.prompt.txt`에 저장합니다. 다시 요청한 이유는 `tools/make/steps/01-design.md`에 따라 덧붙입니다.
2. Codex는 프롬프트 파일 전체와 `skeleton-ref.png`를 자신의 내장 `image_gen`에 직접 전달합니다. Claude Code는 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> sheet-v1`을 한 번 부릅니다(참조는 스크립트가 붙임). Codex에서 `gen.sh`로 다른 Codex를 실행하지 않습니다. RUNBOOK 형식의 프롬프트·참조·시간·원본 기록을 남깁니다.
3. 시트에서 안마다 들어가는 원본 좌표 X Y W H를 정해 `python3 tools/make/design_sheet.py <캐릭터 폴더> design-v1 --sheet sheet-v1 --box X Y W H`로 하나씩 잘라 냅니다(design-v2, design-v3도 같은 시트에서). 후보는 `01-design/design-v1.main.png`–`design-v3.main.png`입니다.
4. 후보마다 미리보기를 만들고 `candidates`에 적은 뒤 `needs_review`로 멈춥니다.

## 프롬프트

```text
Create ONE pixel-art concept sheet: 3 different design variants of the same character sprite, side by side in 3 equal columns of a 1536x1024 px canvas (about 512 px per column), separated by wide transparent gaps; no variant touches another or the canvas edge. Each variant is a pixel-art frame of about 84x72 logical pixels drawn at about 6x nearest-neighbor magnification: every logical pixel one solid square block of one flat colour, no anti-aliasing, gradients, blur or grid lines. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
DRAFTS: these are concept drafts to choose from; the chosen one is redrawn at its final size by a pixel artist, so keep the shapes bold, simple and readable rather than detailed. All 3 share the subject, pose, scale, view and palette; vary the design itself (proportions, shapes, materials, details) so they are clearly different choices.
BODY ONLY: each column holds one complete character and nothing else. No detail studies, close-ups, colour swatches, turnarounds, extra poses or text anywhere on the canvas.
SUBJECT: Goblin swordsman: a small green-skinned goblin soldier with a big hooked nose, long pointed ears and spiky dark hair. Equipment: riveted iron shoulder plate on the near shoulder; leather chest strap with a brass buckle; short rusty sword with a crossguard in the near (right) hand.
POSE: Image 1 is this character's skeleton in a pose close to its assembly pose on a grid of 84x72 logical pixels (the same grid as the frame): light grey shapes are the body thickness (darker grey = the far side), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness: true side view facing right, full body, a pose close to its assembly pose, every limb where Image 1 puts it. The blue line is the weapon in the near hand: draw it held out clear of the body along that line. Feet on the ground line at row 70; the character is about 56 logical pixels tall. Every variant follows it. Never draw the grey shapes, lines or red dots of Image 1.
SIZE: each variant is about 56 logical pixels tall, including its contour, all at the same scale.
PIXEL CRAFT: broad connected light and shadow clusters first; a few intentional contour steps; no scattered fur streaks, noisy tiny highlights or pillow shading. Keep the face and required accents readable at native size.
SILHOUETTE: filled solid, the figure still reads: the head, every limb and any ears, horns or tail stay distinct shapes separated by background, not one blob. Attachments such as moss, slime, drips and dirt stay inside the body contour, or take a darker tone of their own colour as their edge; never outline 1-2 pixel drips or specks hanging off the contour in the dark outline colour.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: small fierce orange eyes with a dark pupil (#a47b32); one lower tusk; brass belt buckle (#d5b65a). Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): #38323e, #505a35, #788348, #a4aa62, #c9c78a, #684838, #916345, #b88a5c, #d4ad78, #85775e, #b5a58a, #d8c9aa, #eee5ce, #454f5d, #65707b, #8d9080, #545d68, #8898a5, #bdcbd0, #e5eff0, #4b4146, #6c575c, #957b80, #a47b32, #d5b65a, #f1dfa0. Thin 1-pixel dark outer contour (#38323e), softer internal edges in darker material tones, upper-left light.
```
