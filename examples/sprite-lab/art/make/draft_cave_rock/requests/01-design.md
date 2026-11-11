# 01 디자인 · draft_cave_rock

에셋 폴더: `art/make/draft_cave_rock/`. 결과 폴더: `01-design/`.
확인: 디자인 후보 선택
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

참조 틀 `prop-ref.png`를 붙이고 한 프롭을 그립니다. 뼈대는 쓰지 않습니다.
내장 image_gen에 프롬프트 파일 전체와 참조 틀을 보내 투명 PNG 후보 2장을 만듭니다. 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. candidates에 적고 needs_review로 멈춥니다.
규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`. 다른 Codex를 실행하지 않습니다.

## 프롬프트

```text
Create one pixel-art prop sprite authored on an exact logical pixel grid: a single frame of 16x24 logical pixels, rendered at exactly 16x nearest-neighbor magnification (256x384 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the top and side 1-pixel borders transparent; the base touches the bottom ground line. Truly transparent background, no scene, no text, labels, numbers or watermark. SHADOW: a small hard-edged ground shadow inside the footprint only.
SUBJECT: A chunky blue-gray cave boulder, 16-bit RPG pixel art, cool low-saturation rock, clear top highlight and grounded contact shadow. Keep the play area silhouette simple.
STYLE CONCEPT: Classic 16-bit RPG pixel art. Balanced curved and angular contour clusters. Several discrete shade bands forming volume through deliberate connected pixel clusters. Distinguish only the materials already specified, using their highlight shapes. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood.
VIEW: isometric 2:1 projection, two visible faces and a diamond footprint on the ground plane. Exactly one complete prop. Image 1 is prop-ref.png: a placement guide only, never copy its lines or colours. Its footprint is 1x1 tiles, each 16px. The upper 1 tiles are extra height allowance. Fit the base within the marked footprint and place its lowest contact on the bottom ground line. No character or skeleton.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```
