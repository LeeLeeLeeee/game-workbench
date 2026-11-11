# 01 디자인 · draft_cave_arena

에셋 폴더: `art/make/draft_cave_arena/`. 결과 폴더: `01-design/`.
확인: 디자인 후보 선택
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

게임 시점과 타일 격자에 맞춘 맵 전체 컨셉 후보 2장을 만듭니다. 고른 타일셋이 있으면 terrain-ref.png의 순수 재질 타일 띠를 붙이고, 재질과 프롭은 아래 설명으로 사용합니다. 뼈대는 없습니다. 내장 image_gen에 프롬프트 전체를 보내고 PNG와 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. candidates에 적고 needs_review로 멈춥니다.

## 프롬프트

```text
Create ONE overview concept of a complete map on a 16x12 tile grid. Each logical cell is one terrain area, not one sprite pixel. Show readable paths, clear terrain regions and the requested props at their intended locations. No labels, text, grid lines, UI or border.
VIEW: quarter; exact 2:1 isometric diamond grid, fully opaque diamond field with transparent exterior. Preserve grid geometry and the complete map bounds. One tile is 16px wide in the eventual draft.
SUBJECT: Small cave battle arena for a knight fighting a lava slime. Cool blue-gray stone, sparse orange cooled-lava fissures, an open center with clear opposing start areas; chunky boulders only near the edges. 16-bit RPG quarter-view, readable paths and no clutter in the combat area.
STYLE CONCEPT: Classic 16-bit RPG pixel art. Balanced curved and angular contour clusters. Several discrete shade bands forming volume through deliberate connected pixel clusters. Distinguish only the materials already specified, using their highlight shapes. Moderate readable detail sized to the logical grid. A calm, restrained expression and rendering mood. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority. Preserve the subject's identity, outfit, equipment and required details; add no costume or props for the mood.
TERRAINS: 16-bit RPG cave boundary tiles: cool blue-gray stone islands over cooled lava, subtle warm orange seams, readable borders, even lighting and seamless 16px diamond tile joins.; upper terrain: Seamless cool blue-gray cave stone floor, low saturation, broad readable rock clusters and fine cracks. Flat even lighting, no outline, no empty areas; very sparse warm lava reflections.; lower terrain: Dark cooled lava crust with sparse warm orange fissures.
TERRAIN COLOURS: draft_cave_stone: #2f3644; Dark cooled lava crust with sparse warm orange fissures.: #321f15. Use these representative colours for their terrain regions. The attached terrain strip shows one pure tile per terrain in this order.
PROPS: A chunky blue-gray cave boulder, 16-bit RPG pixel art, cool low-saturation rock, clear top highlight and grounded contact shadow. Keep the play area silhouette simple.. Use these by description, in the same camera and scale.
PALETTE: use ONLY #14121a, #3b4252, #6b7385, #a3abbb, #dde3ec, #22301c, #3d5230, #5f7a45, #8ea26a, #d9c99a, #2e1d14, #5a3622, #8a5a36, #b98454, #6e4f1e, #b58a2e, #e8c45a, #8a5040, #c98a6a, #f0c09a, #4a1f14, #8a3a20, #c0602e, #2a5a7a, #2f3644, #321f15. Give each terrain a distinct representative colour. This overview supplies a one-pixel-per-tile colour map and a draft layout for Godot; it is not an engine-ready map.
KEEP: Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
```
