# 01 디자인 · oak_tree

에셋 폴더: `art/make/oak_tree/`. 결과 폴더: `01-design/`.
확인: 디자인 후보 선택
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

참조 틀 `prop-ref.png`를 붙이고 한 프롭을 그립니다. 뼈대는 쓰지 않습니다.
내장 image_gen에 프롬프트 파일 전체와 참조 틀을 보내 투명 PNG 후보 2장을 만듭니다. 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. candidates에 적고 needs_review로 멈춥니다.
규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`. 다른 Codex를 실행하지 않습니다.

## 프롬프트

```text
Create one pixel-art prop sprite authored on an exact logical pixel grid: a single frame of 16x48 logical pixels, rendered at exactly 32x nearest-neighbor magnification (512x1536 px), centred on a 1024x1536 px canvas; every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the top and side 1-pixel borders transparent; the base touches the bottom ground line. Truly transparent background, no scene, no text, labels, numbers or watermark. SHADOW: no shadow.
SUBJECT: A small oak tree
VIEW: side view, standing on the bottom ground line. Exactly one complete prop. Image 1 is prop-ref.png: a placement guide only, never copy its lines or colours. Its footprint is 1x1 tiles, each 16px. The upper 2 tiles are extra height allowance. Fit the base within the marked footprint and place its lowest contact on the bottom ground line. No character or skeleton.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: red leaves (#a03030). Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): #101010, #a03030. Thin 1-pixel dark outer contour (#101010), softer internal edges in darker material tones, upper-left light.
```
