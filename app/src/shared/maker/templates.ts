// Skeleton templates (architecture §3-2): functions that make a starting skeleton once. Nothing here is saved; the
// skeleton they make is, so changing a number below never changes a character that already exists.
import { posedBones } from './projection'
import { applyPosePreset, scaleHeight, withBoneDefaults, type BodyKind, type BoneGroup, type BoneSide, type Skeleton, type StoredBone } from './skeleton3d'
import { roundHalfUp, type Vec3 } from './vec3'
import { TEMPLATE_HUMAN_HEIGHT, evenCharacterHeight } from './kinds'

interface TemplateCardData {
  id: string
  label: string
  /** One line under the card. */
  line: string
  body: BodyKind
}

export const TEMPLATE_CARDS = [
  { id: 'human', label: '사람', line: '머리 1/7 · 두 발', body: 'biped' },
  { id: 'small', label: '소인', line: '머리 1/3 · 짧은 다리 · 긴 팔', body: 'biped' },
  { id: 'giant', label: '거인', line: '머리 1/9 · 넓은 어깨', body: 'biped' },
  { id: 'quadruped', label: '네발 동물', line: '다리 4개 · 꼬리', body: 'quadruped' },
  { id: 'spider', label: '거미', line: '다리 8개 · 머리가슴과 배', body: 'custom' },
  { id: 'limbless', label: '팔다리 없음', line: '바닥에 닿는 몸통 하나', body: 'custom' },
  { id: 'empty', label: '빈 뼈대', line: '뿌리 하나에서 직접 만듭니다', body: 'custom' }
] as const satisfies readonly TemplateCardData[]

export type TemplateId = (typeof TEMPLATE_CARDS)[number]['id']

export interface TemplateCard extends TemplateCardData {
  id: TemplateId
}

export const TEMPLATE_IDS: readonly TemplateId[] = TEMPLATE_CARDS.map((t) => t.id)

export function templateById(id: string): TemplateCard | null {
  return TEMPLATE_CARDS.find((t) => t.id === id) ?? null
}

export function isLimblessSkeleton(skeleton: Skeleton, quarter = false): boolean {
  return skeleton.from.template === 'limbless' && skeleton.bones.length > 0 && (quarter || skeleton.bones.length === 1) && skeleton.bones.every((bone) => bone.group === 'torso')
}

/** Radius left out = the default flesh for its group (withBoneDefaults). */
const bone = (
  name: string,
  parent: string | null,
  head: Vec3,
  tail: Vec3,
  connected: boolean,
  group: BoneGroup,
  side: BoneSide,
  partOf: string | null = null
): StoredBone => ({ name, parent, head, tail, connected, side, group, partOf })

/** A shoulder or hip: from the spine point out to where the limb hangs, no flesh, part of the body. */
const girdle = (name: string, parent: string, at: Vec3, z: number, connected: boolean, side: BoneSide, partOf: string): StoredBone => ({
  ...bone(name, parent, at, [at[0], at[1], z], connected, 'torso', side, partOf),
  radius: 0
})

/** Shares of the height, used once when the skeleton is made. */
interface BipedShape {
  height: number
  head: number
  neck: number
  torso: number
  /** Thigh's share of the leg. */
  thighShare: number
  shoulder: number
  hip: number
  upperArm: number
  foreArm: number
  foot: number
}

const BIPEDS: Record<'human' | 'small' | 'giant', BipedShape> = {
  human: { height: TEMPLATE_HUMAN_HEIGHT, head: 0.14, neck: 0.04, torso: 0.35, thighShare: 0.52, shoulder: 0.24, hip: 0.16, upperArm: 0.17, foreArm: 0.15, foot: 0.1 },
  small: { height: 48, head: 0.3, neck: 0.02, torso: 0.38, thighShare: 0.5, shoulder: 0.26, hip: 0.18, upperArm: 0.2, foreArm: 0.18, foot: 0.12 },
  giant: { height: 96, head: 0.11, neck: 0.03, torso: 0.37, thighShare: 0.52, shoulder: 0.34, hip: 0.2, upperArm: 0.2, foreArm: 0.18, foot: 0.1 }
}

/** Shoulders and hips join the torso, the neck joins the head, the pelvis (root) joins the torso: 12 parts (무기 붙이기 adds the 13th). */
function biped(s: BipedShape): StoredBone[] {
  const H = s.height
  const hip = (1 - s.head - s.neck - s.torso) * H
  const headBase = (1 - s.head) * H
  // A neck under 1px would break the bone length rule (소인 at 48px); the torso gives up the difference.
  const shoulder = headBase - Math.max(1, s.neck * H)
  const elbow = shoulder - s.upperArm * H
  const wrist = elbow - s.foreArm * H
  const knee = hip * (1 - s.thighShare)
  const ankle = 0.4 * s.foot * H
  const sw = roundHalfUp((s.shoulder * H) / 2)
  const hw = roundHalfUp((s.hip * H) / 2)
  // The pelvis (root) is as long as the torso's default flesh (0.10 × H) and has none of its own, so the body flesh ends
  // at the hip joint and the thighs come out below it in the side view.
  const waist = hip + 0.1 * H
  const arm = (side: 'far' | 'near', z: number): StoredBone[] => [
    girdle(`shoulder_${side}`, 'torso', [0, shoulder, 0], z, true, side, 'torso'),
    bone(`arm_${side}_up`, `shoulder_${side}`, [0, shoulder, z], [0, elbow, z], true, 'arm', side),
    bone(`arm_${side}_lo`, `arm_${side}_up`, [0, elbow, z], [0, wrist, z], true, 'arm', side)
  ]
  const leg = (side: 'far' | 'near', z: number): StoredBone[] => [
    girdle(`hip_${side}`, 'root', [0, hip, 0], z, false, side, 'torso'),
    bone(`leg_${side}_up`, `hip_${side}`, [0, hip, z], [0, knee, z], true, 'leg', side),
    bone(`leg_${side}_lo`, `leg_${side}_up`, [0, knee, z], [0, ankle, z], true, 'leg', side),
    bone(`foot_${side}`, `leg_${side}_lo`, [0, ankle, z], [s.foot * H, 0, z], true, 'foot', side)
  ]
  return [
    { ...bone('root', null, [0, hip, 0], [0, waist, 0], false, 'torso', 'center', 'torso'), radius: 0 },
    bone('torso', 'root', [0, waist, 0], [0, shoulder, 0], true, 'torso', 'center'),
    bone('neck', 'torso', [0, shoulder, 0], [0, headBase, 0], true, 'neck', 'center', 'head'),
    bone('head', 'neck', [0, headBase, 0], [0, H, 0], true, 'head', 'center'),
    ...arm('far', -sw),
    ...arm('near', sw),
    ...leg('far', -hw),
    ...leg('near', hw)
  ]
}

/** Body length L, shoulder height S; legs, neck, head and tail are shares of S (§3-2). The body is one part (spine). */
function quadruped(): StoredBone[] {
  const L = 56
  const S = 36
  const front = 0.7 * S
  const hind = 0.7 * S
  const rad = (40 * Math.PI) / 180
  const neckEnd: Vec3 = [L + 0.35 * S * Math.cos(rad), S + 0.35 * S * Math.sin(rad), 0]
  // The tail hangs back and 30° down in three equal pieces.
  const tail = [0, 1, 2, 3].map((i): Vec3 => [(-0.4 * S * Math.cos(Math.PI / 6) * i) / 3, hind - (0.4 * S * 0.5 * i) / 3, 0])
  const a = Math.max(1, roundHalfUp(S * 0.15))
  const frontLeg = (side: 'far' | 'near', z: number): StoredBone[] => [
    girdle(`shoulder_${side}`, 'chest', [L, front, 0], z, false, side, 'spine'),
    bone(`fl_${side}_up`, `shoulder_${side}`, [L, front, z], [L - 1, front * 0.55, z], true, 'leg', side),
    bone(`fl_${side}_lo`, `fl_${side}_up`, [L - 1, front * 0.55, z], [L, front * 0.15, z], true, 'leg', side),
    bone(`fl_${side}_foot`, `fl_${side}_lo`, [L, front * 0.15, z], [L + front * 0.08, 0, z], true, 'foot', side)
  ]
  // Hind legs bend like a dog's: knee forward, hock back.
  const hindLeg = (side: 'far' | 'near', z: number): StoredBone[] => [
    girdle(`hip_${side}`, 'root', [0, hind, 0], z, false, side, 'spine'),
    bone(`hl_${side}_thigh`, `hip_${side}`, [0, hind, z], [hind * 0.15, hind * 0.65, z], true, 'leg', side),
    bone(`hl_${side}_shin`, `hl_${side}_thigh`, [hind * 0.15, hind * 0.65, z], [-hind * 0.1, hind * 0.3, z], true, 'leg', side),
    bone(`hl_${side}_meta`, `hl_${side}_shin`, [-hind * 0.1, hind * 0.3, z], [0, hind * 0.08, z], true, 'leg', side),
    bone(`hl_${side}_foot`, `hl_${side}_meta`, [0, hind * 0.08, z], [hind * 0.08, 0, z], true, 'foot', side)
  ]
  return [
    bone('root', null, [0, hind, 0], [L / 2, (hind + front) / 2, 0], false, 'torso', 'center', 'spine'),
    bone('spine', 'root', [L / 2, (hind + front) / 2, 0], [L, front, 0], true, 'torso', 'center'),
    bone('chest', 'spine', [L, front, 0], [L, S, 0], true, 'torso', 'center', 'spine'),
    bone('neck', 'chest', [L, S, 0], neckEnd, true, 'neck', 'center', 'head'),
    bone('head', 'neck', neckEnd, [neckEnd[0] + 0.3 * S, neckEnd[1], 0], true, 'head', 'center'),
    bone('tail_1', 'root', tail[0], tail[1], false, 'tail', 'center'),
    bone('tail_2', 'tail_1', tail[1], tail[2], true, 'tail', 'center'),
    bone('tail_3', 'tail_2', tail[2], tail[3], true, 'tail', 'center'),
    ...frontLeg('far', -a),
    ...frontLeg('near', a),
    ...hindLeg('far', -a),
    ...hindLeg('near', a)
  ]
}

/**
 * Legs 1 … 4, front to back (2026-11-22, spider anatomy: the four pairs hang from the torso's underside, left and right
 * of one row). A pair shares its root (`at`, on the torso's line) and only z differs; each leg lies in an upright plane
 * through the root, the near one turned forward and the far one back by the same angle, so from the side both show (a far
 * leg moved back root and all would hang off the body). Upper : lower = 1 : 2.3; legs 1 and 2 reach forward, 3 and 4
 * back, every knee over the body and every tip on the ground; tips front to back near, far, near, … (spider-anatomy.md).
 */
const SPIDER_LEGS: readonly { at: number; near: { knee: Vec3; tip: Vec3 }; far: { knee: Vec3; tip: Vec3 } }[] = [
  { at: 15, near: { knee: [37, 60, 9], tip: [82, 0, 18] }, far: { knee: [30, 60, -20], tip: [61, 0, -55] } },
  { at: 11, near: { knee: [21, 60, 19], tip: [40, 0, 49] }, far: { knee: [14, 60, -22], tip: [21, 0, -57] } },
  { at: 7, near: { knee: [6, 59, 19], tip: [4, 0, 47] }, far: { knee: [-1, 59, -17], tip: [-16, 0, -41] } },
  { at: 3, near: { knee: [-13, 60, 20], tip: [-50, 0, 55] }, far: { knee: [-19, 60, -10], tip: [-67, 0, -24] } }
]
/** Leg flesh: 4–5 cells thick whatever the height (a thinner leg breaks up when turned; a thicker one hides its neighbours). */
const SPIDER_LEG_RADIUS = 2

/**
 * Torso (머리가슴, where every leg hangs) with the head in front and the abdomen behind (drawn first); eight legs of two
 * bones and no foot, hung from flesh-less hips that join the torso (19 parts); every leg shows at least 52 % of its
 * flesh (maker-templates test; a pair shares its root, so far leg 3 shows 52.7 % at best). Tips stand on the ground
 * already and each far knee stands apart from its near twin, so the assembly pose leaves them as they are (kneeApart).
 */
function spider(): StoredBone[] {
  const z = 4
  const leg = (i: number, side: 'far' | 'near'): StoredBone[] => {
    const { at, [side]: { knee, tip } } = SPIDER_LEGS[i]
    // The root on the torso's line, which rises from (0, 34) to (16, 36); the pair's two roots are one point but for z.
    const y = 34 + at / 8
    const s = side === 'far' ? -z : z
    const n = `leg${i + 1}_${side}`
    return [
      girdle(`hip${i + 1}_${side}`, 'torso', [at, y, 0], s, false, side, 'torso'),
      { ...bone(`${n}_up`, `hip${i + 1}_${side}`, [at, y, s], knee, true, 'leg', side), radius: SPIDER_LEG_RADIUS },
      { ...bone(`${n}_lo`, `${n}_up`, knee, tip, true, 'leg', side), radius: SPIDER_LEG_RADIUS }
    ]
  }
  return [
    { ...bone('root', null, [-6, 34, 0], [0, 34, 0], false, 'torso', 'center', 'torso'), radius: 0 },
    { ...bone('abdomen', 'root', [-6, 34, 0], [-34, 42, 0], false, 'torso', 'center'), radius: 11 },
    { ...bone('torso', 'root', [0, 34, 0], [16, 36, 0], true, 'torso', 'center'), radius: 7 },
    { ...bone('head', 'torso', [16, 36, 0], [24, 34, 0], true, 'head', 'center'), radius: 4 },
    ...[0, 1, 2, 3].flatMap((i) => leg(i, 'far')),
    ...[0, 1, 2, 3].flatMap((i) => leg(i, 'near'))
  ]
}

/** Default flesh from the height as made, then the assembly pose (rounded and in order, like after any edit). */
function settled(body: BodyKind, template: TemplateId, bones: StoredBone[]): Skeleton {
  const r = applyPosePreset(withBoneDefaults({ body, from: { template, preset: null }, bones, pose: {} }), 'assembly')
  // Every template is valid (maker-templates test); a throw here is a bug in the numbers above.
  if (!r.ok) throw new Error(`${template}: ${r.problems.map((p) => p.message).join(' ')}`)
  return r.value
}

export function generateSkeleton(id: TemplateId): Skeleton {
  switch (id) {
    case 'human':
    case 'small':
    case 'giant':
      return settled('biped', id, biped(BIPEDS[id]))
    case 'quadruped':
      return settled('quadruped', id, quadruped())
    case 'spider':
      return settled('custom', id, spider())
    case 'limbless':
      return settled('custom', id, [{ ...bone('body', null, [0, 0, 0], [0, 20, 0], false, 'torso', 'center'), radius: 9 }])
    case 'empty':
      return settled('custom', id, [bone('root', null, [0, 0, 0], [0, 16, 0], false, 'torso', 'center')])
  }
}

export function generateSkeletonAtHeight(id: TemplateId, humanHeight: number | undefined): Skeleton {
  if (humanHeight === undefined || (id !== 'human' && id !== 'small' && id !== 'giant')) return generateSkeleton(id)

  const shape = BIPEDS[id]
  const height = evenCharacterHeight(humanHeight * shape.height / BIPEDS.human.height)
  let skeleton = settled('biped', id, biped({ ...shape, height }))
  // Grounding the assembly pose can change its height. Match the pixel height used by the preview and requests.
  const top = Math.max(...posedBones(skeleton).flatMap((b) => [b.head[1], b.tail[1]]))
  if (Math.ceil(top) !== height) {
    const resized = scaleHeight(skeleton, (height - 0.25) / top)
    if (!resized.ok) throw new Error(`${id}: ${resized.problems.map((p) => p.message).join(' ')}`)
    skeleton = resized.value
  }
  return { ...skeleton, from: { ...skeleton.from, humanHeight } }
}
