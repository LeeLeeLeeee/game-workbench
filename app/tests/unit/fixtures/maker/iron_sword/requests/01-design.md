# 01 디자인 · iron_sword

에셋 폴더: `art/make/iron_sword/`. 결과 폴더: `01-design/`.
확인: 디자인 후보 선택
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

같은 아이템의 서로 다른 안 3개를 한 장에 나란히 받습니다(초안). 뼈대 참조는 없습니다.
내장 image_gen에 프롬프트 파일 전체를 보내 투명 PNG 한 장(`01-design/sheet-v1.png`)을 만듭니다. PNG와 같은 이름의 .prompt.txt, .json 기록을 RUNBOOK대로 남깁니다. 안마다 `python3 tools/make/design_sheet.py <에셋 폴더> design-v1 --sheet sheet-v1 --box X Y W H`로 잘라 낸 `design-v1.main.png`–`design-v3.main.png`를 candidates에 적고 needs_review로 멈춥니다.
제작 규칙과 기록 형식: `docs/asset-rules.md`, `tools/make/RUNBOOK.md`, `tools/make/gen.sh` (기록 필드 참고, 다른 Codex 실행 금지).

## 프롬프트

```text
Create ONE pixel-art concept sheet: 3 different design variants of the same item icon, side by side in 3 equal columns of a 1536x1024 px canvas (about 512 px per column), separated by wide transparent gaps; no variant touches another or the canvas edge. Each variant is a pixel-art frame of about 16x16 logical pixels drawn at about 32x nearest-neighbor magnification: every logical pixel one solid square block of one flat colour, no anti-aliasing, gradients, blur or grid lines. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
DRAFTS: these are concept drafts to choose from; the chosen one is redrawn at its final size by a pixel artist, so keep the shapes bold, simple and readable rather than detailed. All 3 share the subject, pose, scale, view and palette; vary the design itself (proportions, shapes, materials, details) so they are clearly different choices.
SUBJECT: A short iron sword
VIEW: a clear side or 45-degree profile, the way side-scroller pickups are drawn. Each column holds exactly one complete item, centered in its frame with at least a 1-pixel transparent margin. No character, hand or skeleton reference.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: red gem (#a03030). Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): #101010, #a03030. Thin 1-pixel dark outer contour (#101010), softer internal edges in darker material tones, upper-left light.
```
