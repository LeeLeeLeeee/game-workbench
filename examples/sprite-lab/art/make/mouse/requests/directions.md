# 8방향 · mouse

- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.
- 따로 쓰는 요청입니다. 기본 제작에는 들어가지 않습니다.
- 디자인을 고른 뒤 씁니다. 방향마다 참조 그림(Image 1: 3D 뼈대를 그 방향에서 본 그림)과 고른 디자인(Image 2)을 함께 붙여 image_gen에 보냅니다.
- 방향끼리 얼굴·눈 색·키·옷이 같은지 나란히 놓고 봅니다(`docs/asset-rules.md`).

## E · 오른쪽

참조 그림: `requests/directions/e.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing right (true side view).
POSE: Image 1 is this character's skeleton turned facing right (true side view), on a grid of 112x60 logical pixels (the same grid as the frame): light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```

## SE · 오른쪽 아래

참조 그림: `requests/directions/se.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing down-right, turned three-quarters toward the viewer.
POSE: Image 1 is this character's skeleton turned facing down-right, turned three-quarters toward the viewer, on a grid of 88x60 logical pixels: light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```

## S · 아래 (앞모습)

참조 그림: `requests/directions/s.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing the viewer (front view).
POSE: Image 1 is this character's skeleton turned facing the viewer (front view), on a grid of 68x60 logical pixels: light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```

## SW · 왼쪽 아래

참조 그림: `requests/directions/sw.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing down-left, turned three-quarters toward the viewer.
POSE: Image 1 is this character's skeleton turned facing down-left, turned three-quarters toward the viewer, on a grid of 88x60 logical pixels: light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```

## W · 왼쪽

참조 그림: `requests/directions/w.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing left (true side view).
POSE: Image 1 is this character's skeleton turned facing left (true side view), on a grid of 112x60 logical pixels (the same grid as the frame): light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```

## NW · 왼쪽 위

참조 그림: `requests/directions/nw.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing up-left, turned three-quarters away from the viewer.
POSE: Image 1 is this character's skeleton turned facing up-left, turned three-quarters away from the viewer, on a grid of 88x60 logical pixels: light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```

## N · 위 (뒷모습)

참조 그림: `requests/directions/n.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing away from the viewer (back view).
POSE: Image 1 is this character's skeleton turned facing away from the viewer (back view), on a grid of 68x60 logical pixels: light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```

## NE · 오른쪽 위

참조 그림: `requests/directions/ne.png`

```text
Create one pixel-art character sprite authored on an exact logical pixel grid: a single frame of 112x60 logical pixels, rendered at exactly 15x nearest-neighbor magnification (1680x900 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: 하수구에 사는 생쥐 몬스터
STYLE CONCEPT: Clean contemporary pixel art. Balanced curved and angular contour clusters. Hard-edged cel shading with clearly separated light and shadow shapes. Smooth clean surfaces without texture marks. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood. Match the rendering of approved Image 2; these choices describe that approved style, not a redesign. Do not restyle the character.
VIEW: Image 2 is the approved design of this character, a side view facing right. Draw the very same character (face, eye colour, outfit, equipment, proportions and height) facing up-right, turned three-quarters away from the viewer.
POSE: Image 1 is this character's skeleton turned facing up-right, turned three-quarters away from the viewer, on a grid of 88x60 logical pixels: light grey shapes are the body thickness (darker grey = the side facing away), dark lines are the bones, red dots are the joints. Follow its pose, limb positions and body thickness, full body. Feet on the ground line at row 58; the character is about 44 logical pixels tall. Never draw the grey shapes, lines or red dots of Image 1.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours: #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Select the shades needed for the chosen shading mode; do not add colours or require every shade on every material. Thin 1-pixel dark outer contour (#14121a), softer internal edges in darker material tones, upper-left light.
```
