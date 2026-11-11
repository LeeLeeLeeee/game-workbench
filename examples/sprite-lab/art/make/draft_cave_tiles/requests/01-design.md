# 01 디자인 · draft_cave_tiles

에셋 폴더: `art/make/draft_cave_tiles/`. 결과 폴더: `01-design/`.
확인: 디자인 후보 선택
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

tileset-ref.png는 모든 경계를 포함한 섬 마스크입니다. 이 참조와 upper-ref.png을 붙여 내장 image_gen으로 견본 한 장을 만듭니다. 격자 배치와 섬 모양을 그대로 지키고 안내 선은 그리지 않습니다. 뼈대는 없습니다.
PNG와 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. 다른 Codex를 실행하지 않습니다. 후보 한 장을 candidates에 적고 needs_review로 멈춥니다.

## 프롬프트

```text
Create ONE sample sheet of an upper-material island on a lower-material field. Follow tileset-ref.png: same island mask, cells, orientation and placement, including every edge type. BLUE in the guide is the UPPER material, GREY is the LOWER material, BLACK marks the guide grid. Replace guide colours with the requested materials; do not paint the grid. No extra cells, labels or border.
Use a square or standard portrait/landscape canvas. Center the complete reference frame as one clearly bounded sample area, preserving its 208:104 aspect ratio and all cells. Leave padding outside that area transparent or one flat background colour distinct from both materials. Do not stretch the sample to fill the canvas. The sample will be cropped and resampled to 208x104 logical pixels; one tile is 16px wide. Hard solid logical pixels only; no anti-aliasing, blur or gradients.
UPPER: finished material draft_cave_stone; use the attached upper-ref.png first tile. LOWER: Dark cooled lava crust with sparse warm orange fissures..
LAYOUT: 16 four-corner masks; NW=1 NE=2 SE=4 SW=8. Show every mask in this ONE sheet. Matching edges of every reusable tile must have exactly the same pixels.
VIEW: 2:1 isometric diamonds, height tile width/2; keep everything outside the diamond field transparent, including the sample corners. Flat even light. No outline.
SUBJECT: 16-bit RPG cave boundary tiles: cool blue-gray stone islands over cooled lava, subtle warm orange seams, readable borders, even lighting and seamless 16px diamond tile joins.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
STYLE CONCEPT: Classic 16-bit RPG pixel art. Balanced curved and angular motifs. Several discrete shade bands in connected pixel clusters. Readable material grain and highlight shapes. Moderate readable texture detail. Calm atmosphere. Apply this concept to the texture only; the logical grid, supplied palette, required grain and seamless repetition take priority.
PALETTE: ONLY #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #253040, #49586a, #9aa5b8, #e8742c. Use the supplied material palettes and preserve their texture character.
```
