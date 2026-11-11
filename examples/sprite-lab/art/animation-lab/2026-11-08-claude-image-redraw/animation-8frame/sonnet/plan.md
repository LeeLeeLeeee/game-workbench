# plan.md — 8-frame werewolf (claude-sonnet-5-5) — isolated animation-lab comparison, nothing registered

Inputs: my own 4-pose drafts `../../sonnet/{idle,walk,attack}/draft.aseprite` (copied unchanged to `<motion>/source-4pose.aseprite`, sha256 in process.json). 96×84 RGBA, 48-colour recovered palette, binary alpha, transparent 1-px perimeter, ground row 77. Source sheets `references/*-v1.png` are appearance references only.

## What I looked at before planning (not guessed)
Walk poses 1–4 at 14× with a grid, the three source sheets, leg-cluster tone statistics. Findings that drive the plan:
* In **all four** walk poses the right-hand (x larger) leg is the lit leg (non-outline luminance 91–97) and the left leg is the shaded one (72–78). That lit leg is the *near* leg. Walk 1/3 = near leg forward + shaded far leg back; walk 2/4 = near leg raised + far leg supporting. So the same (near) leg does both jobs — exactly the defect the manager described. The far leg never comes forward.
* Near arm = the left, back-bent arm that lies over torso/tail; far arm = the right, forward arm that comes out from behind the chest edge. Counter-swing: near leg forward ⇒ near arm back (as in walk 1).
* Idle keys 1/4 sit at chest y≈31.8 (low), keys 2/3 at y≈29.4 (high, head 1 px up, near hand 1 px up). Feet clusters differ by only 73–93 colour-noise pixels, silhouettes by ≤10 px.
* Attack: striking arm is the right/forward (far) arm in all four poses: guard-low → fully extended → swung down/forward → bent recovery. The left arm stays bent at the hip.

## Method (what is reused, what is drawn)
* **Reused**: whole clusters cut from the old keys (head+face, torso/chest, tail, arms, legs, feet) with polygon masks; copied pixel-for-pixel, no new colours (every colour is already in the 48-colour palette).
* **Local transforms** (code, not hand drawing): integer shifts, row insert/delete for breathing, column shear for tail sway, nearest-neighbour rotation of arm/leg/foot pieces about a joint, palette-ramp tone swap (near=lit ↔ far=shaded).
* **Drawn by hand** (explicit pixel painting in the build scripts, listed per frame in process.json): joint/knee/ankle/wrist seams, re-made contours where a limb passes in front of or behind another, exposed-surface fills where a limb left a hole, toe-off/landing foot outlines, crotch/hip overlap swap.
* All of it is applied inside Aseprite: each new frame is created with `Sprite:newFrame` (copy of the nearest key's cel), then the changed pixels are written into that cel by Lua `Image:drawPixel`. Saved `.aseprite` is the source; PNG/JSON are exported from it.

## walk — 100 ms ×8, loop (near = lit leg, far = shaded leg)
Ground row 77 fixed. Planted foot moves back at constant ≈9 px/frame (contact spread 37 px / 4 frames); body stays put; pelvis bob ≤1 px (down at 2/6, up at 4/8).

| # | role | support | near leg | far leg | arms (near/far) |
|---|---|---|---|---|---|
| 1 | near-leg-forward contact (source walk 1 as base) | both | forward, heel-strike, toes slightly up | back, flat | near back / far forward |
| 2 | near support down, far toe-off | near (+far toe) | planted, 9 px further back, knee flexed, body 1 px lower | heel lifting, toe on ground | near moving forward / far moving back |
| 3 | near support, far passing | near | planted under body (lit, in front) | raised, passing beside support leg, behind near leg | arms near neutral |
| 4 | far forward up | near | late stance, behind body | extended forward, foot lifted, toe up | near forward / far back (modest) |
| 5 | far-leg-forward contact **(representative, built first)** | both | back, shaded→lit swap, heel-up, crosses in front at the crotch | forward, heel-strike, shaded | near forward / far back (opposite of 1) |
| 6 | far support down, near toe-off | far (+near toe) | heel lifting at the back | planted, 9 px back, flexed, body 1 px lower | near moving back / far moving forward |
| 7 | far support, near passing (source walk 2 as base) | far | raised, passing (lit, in front) | planted under body | neutral |
| 8 | near forward up | far | extended forward, lifted foot | late stance | near back / far forward (modest) → 1 |

Not allowed and not done: whole-sprite mirror, repeating walk 1–4 as the cycle, whole-image morph.

## idle — 140 ms ×8, loop (feet fixed)
Feet/shins below row 67 are taken from key 1 in every frame (no flicker). Torso/head/arms/tail change; head is moved only as a rigid cluster.
1. exhaled rest — key 1.
2. inhale begins — chest/ribcage +1 px (one pixel row inserted mid-torso, shoulders follow, hands stay), tail tip +1 px up *(drawn)*.
3. inhale — key 2 (chest +2, head +1, near hand +1).
4. peak — key 3 (near hand curls slightly; chest high).
5. exhale begins — chest back −1 while shoulders/head still high, near hand drifts +1 forward (follow-through), tail high *(drawn)*.
6. exhale — key 4 (low).
7. settle undershoot — upper body 1 px below rest (row removed), tail tip starts down, far hand 1 px lower *(drawn)*.
8. follow-through return — rest height, tail tip lowest/delayed, near hand settles → 1 *(drawn)*.

## attack — [160,120,60,60,80,140,160,220] ms, loop false
Same claw hand throughout (right/far arm). Feet planted; weight shift only.
1. guard — source attack 1.
2. load — crouch deeper, torso/head 1–2 px back and down, claw arm folded back toward the body (upper arm/forearm/hand re-posed about the shoulder/elbow), left arm counter-swings *(re-posed pieces + drawn seams)*.
3. accelerate — torso leaning forward, claw arm half-way up/forward, hand rotated with the forearm *(re-posed)*.
4. impact — source attack 2 (arm fully extended), body forward.
5. follow-through — source attack 3 (arm swung down/forward).
6. retract — arm pulled back along the swing path between 5 and 7 *(re-posed)*.
7. settle — source attack 4 (recovery).
8. held guard — a distinct, lower-energy recovery pose (arm resting near the body, torso upright, tail settled), not frame 1 again *(drawn/re-posed)*.

## Order of work
1. status.json = planning → 2. walk representative (frame 5) → export from Aseprite → compare with source walk 1/3 and my 4-pose drawing (hand, wrist, elbow, rear thigh/calf, face) → correct → 3. remaining walk frames → idle → attack → 4. verify, review images, visual-review.md.

---
## 실제로 만든 방식 (as built, 2026-11-08) — 위 계획에서 달라진 점
- walk: 계획의 8역할 그대로(1 근접 앞 접촉 … 8 근접 앞 올림). 몸통 기준은 옛 포즈 1(역할 1·2·5·6), 2(3·4), 4(7·8). 지지 발은 프레임당 ≈9–10px 뒤로. 팔 스윙은 어깨가 상하지 않도록 보수적(±12–25°).
- idle: 계획대로. 정강이·발(행 66–83)은 8프레임 모두 옛 포즈 1의 픽셀을 복사.
- attack: 계획대로 1·4·5·7은 옛 포즈를 앵커로 쓰고(뒷발 재고정, 발 행 73–83 복사), 2·3·6·8이 새 자세. 같은 오른(먼) 손.
- 거절한 방식: 윤곽을 벗겨 다시 만들기(외곽선이 두꺼워지고 팔다리 얇아짐), 큰 팔 회전(−42°, 어깨 분리). 기록은 visual-review.md §2, 반려본은 work/rejected/.
