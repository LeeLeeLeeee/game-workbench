# 01 디자인 · draft_cave_stone

에셋 폴더: `art/make/draft_cave_stone/`. 결과 폴더: `01-design/`.
확인: 디자인 후보 선택
규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

뼈대나 참조 틀 없이, 빈 곳 없는 반복 재질 후보 2장을 만듭니다. 내장 image_gen에 아래 프롬프트 전체를 사용하고 같은 이름의 .prompt.txt·.json을 RUNBOOK 형식으로 남깁니다. 다른 Codex를 실행하지 않습니다. candidates에 적고 needs_review로 멈춥니다.

## 프롬프트

```text
Create a seamless repeating pixel-art texture swatch on an exact 32x32 logical pixel grid, rendered at 16x nearest-neighbor magnification (512x512 px). Every logical pixel is a solid flat-colour square. Fill the entire rectangular canvas with opaque material; no transparent margin, frame, text or grid lines. No anti-aliasing, blur or gradients.
SUBJECT: Seamless cool blue-gray cave stone floor, low saturation, broad readable rock clusters and fine cracks. Flat even lighting, no outline, no empty areas; very sparse warm lava reflections.
STYLE CONCEPT: Classic 16-bit RPG pixel art. Balanced curved and angular motifs. Several discrete shade bands in connected pixel clusters. Readable material grain and highlight shapes. Moderate readable texture detail. Calm atmosphere. Apply this concept to the texture only; the logical grid, supplied palette, required grain and seamless repetition take priority.
VIEW: the top face of an isometric tile, unfolded to rectangular texture coordinates; no isolated diamond or transparent corners. Flat and evenly lit for tiling, with no directional cast shadow or edge lighting. Repeat seamlessly horizontally and vertically; avoid a focal object. A clean 16x16 tile will be selected from this swatch.
KEEP: Keep intentional single-pixel grain, small clusters and repeating motifs appropriate to this material.
PALETTE: use ONLY these colours: #253040, #49586a, #9aa5b8, #e8742c. No outline or contour line anywhere, including the border.
```
