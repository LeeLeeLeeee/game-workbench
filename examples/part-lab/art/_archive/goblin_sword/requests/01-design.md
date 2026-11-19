# 01 디자인 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `01-design/`
- 확인: 2장 이상이면 사용자가 고름
- 규칙: `docs/asset-rules.md`

## 할 일

1. 아래 프롬프트가 `01-design/design-v1.prompt.txt`입니다. 그 파일이 없으면 `gen.sh`가 이 블록을 그대로 저장합니다.
2. 메인 세션에서 `tools/make/gen.sh <캐릭터 폴더> design-v1`을 부릅니다. 참조 그림 `skeleton-ref.png`는 스크립트가 붙입니다. 하위 에이전트에서 부르지 않습니다.
3. 같은 프롬프트로 `tools/make/gen.sh <캐릭터 폴더> design-v2`도 부릅니다. 2장 이상이면 `candidates`에 적고 `needs_review`로 멈춥니다.

## 프롬프트

```text
Create one pixel-art character design authored on an exact logical pixel grid: a single frame of 128x108 logical pixels, rendered at exactly 8x nearest-neighbor magnification (1024x864 px); every logical pixel is one solid square block of one flat colour. No anti-aliasing, gradients, blur or grid lines. Keep the outermost 1-pixel ring transparent. Truly transparent background, no scene, no shadow, no text, labels, numbers or watermark.
SUBJECT: Goblin swordsman soldier: olive-green skin, small fierce orange eyes with a dark pupil, brow line, big hooked nose, mouth with one tusk, long pointed ears with inner shading, spiky dark hair; riveted metal shoulder plates, metal chest plate, leather belt with a buckle, red loincloth, bare legs and feet. Equipment: short sword with a crossguard in the near hand.
SKELETON: Image 1 is a stick figure of this character's skeleton on a grid of 128x108 logical pixels (the same grid as the frame), joints marked in a second colour. Use it only for proportions and pose: the character is 84 logical pixels tall from the soles to the top of the head, all feet on the ground line at row 106, the head is about 25 logical pixels tall. Relaxed standing pose on two legs, arms hanging at the sides. True side view facing right, full body. Never draw the stick figure, its lines or its joint dots.
KEEP: every one of these details stays readable, drawn with deliberate clusters of logical pixels: orange eyes with a dark pupil; tusk; long pointed ears with inner shading; rivets on the shoulder plates; belt buckle. Remove only noisy texture speckle: no scattered single pixels, shading drawn in clean bands and clusters.
PALETTE: use ONLY these colours and keep their full ramps (do not merge shades; every material keeps a shadow, mid and highlight): #1e0d0a, #4b4220, #67602e, #86803e, #a29c4f, #beb669, #4a1c1a, #673129, #803d31, #9f503d, #4e2e23, #643c2c, #794b35, #965e40, #b88d66, #2f1a17, #3d2f2c, #554541, #5b5358, #776561, #927f76, #af9d91, #dbccbe. Thin 1-pixel dark outer contour (#1e0d0a), softer internal edges in darker material tones, upper-left light.
```
