# 01 디자인 · iron_sword

에셋 폴더: `art/make/iron_sword/`. 결과 폴더: `01-design/`.
확인: 디자인 후보 선택
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

한 아이템을 가운데 놓고 그립니다. 뼈대 참조는 없습니다.
내장 image_gen에 프롬프트 파일 전체를 보내 투명 PNG 후보를 2장 만듭니다. PNG와 같은 이름의 .prompt.txt, .json 기록을 RUNBOOK대로 남깁니다. 후보를 candidates에 적고 needs_review로 멈춥니다.
제작 규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`, `tools/make/gen.sh` (기록 필드 참고, 다른 Codex 실행 금지).

## 프롬프트

```text
Create one pixel-art item icon authored on an exact logical pixel grid: a single frame of 16x16 logical pixels, rendered at exactly 16x nearest-neighbor magnification (256x256 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: A short iron sword
VIEW: a clear side or 45-degree profile, the way side-scroller pickups are drawn. Draw exactly one complete item, centered inside the frame with at least a 1-pixel transparent margin. No character, hand or skeleton reference.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: red gem. Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): #101010, #a03030. Thin 1-pixel dark outer contour (#101010), softer internal edges in darker material tones, upper-left light.
```
