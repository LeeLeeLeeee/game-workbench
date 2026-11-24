import type { BodyKind } from './skeleton3d'

/**
 * assembly = the template pose image_gen draws by default (limbs spread clear of the body); rest = no turns (standing,
 * arms hanging); the others are 기준 그림 poses picked instead: walk, run, attack, crouch on two feet, walk and run on four.
 */
export type PosePreset = 'assembly' | 'rest' | 'walk' | 'run' | 'attack' | 'crouch'

export interface PosePresetCard {
  id: PosePreset
  label: string
  bodies: readonly BodyKind[]
}

/** 자세 모음, in menu order. */
export const POSE_PRESETS: readonly PosePresetCard[] = [
  { id: 'assembly', label: '조립 자세', bodies: ['biped', 'quadruped', 'custom'] },
  { id: 'rest', label: '서 있기', bodies: ['biped', 'quadruped', 'custom'] },
  { id: 'walk', label: '걷기', bodies: ['biped', 'quadruped'] },
  { id: 'run', label: '달리기', bodies: ['biped', 'quadruped'] },
  { id: 'attack', label: '공격', bodies: ['biped'] },
  { id: 'crouch', label: '웅크리기', bodies: ['biped'] }
]

export const posePresetsFor = (body: BodyKind): PosePresetCard[] => POSE_PRESETS.filter((p) => p.bodies.includes(body))

/** [near, far] degrees about z on top of the parent, as ASSEMBLY; a centre bone is not turned. */
export type Turns = readonly [number, number]

/** A pose by limb: upper arm, forearm, thigh, shin (front and hind on four feet); the spine and neck; the weapon in the world. */
export interface PoseRecipe {
  arm?: Turns
  forearm?: Turns
  leg?: Turns
  shin?: Turns
  frontLeg?: Turns
  frontShin?: Turns
  hindLeg?: Turns
  hindShin?: Turns
  /** The bone above the pelvis: − leans forward. */
  torso?: number
  /** The first neck bone: + lifts the head back up after a lean. */
  neck?: number
  /** WEAPON_DEG when left out. */
  weapon?: number
}

/**
 * The 기준 그림 poses beside assembly and rest. Arms swing against the legs (near leg forward, near arm back); a shin
 * turned − takes the foot back (a bent knee); the feet stay flat, so the lowest one stands on the ground.
 */
export const RECIPES: Record<Exclude<PosePreset, 'assembly' | 'rest'>, Partial<Record<BodyKind, PoseRecipe>>> = {
  walk: {
    biped: { arm: [-20, 20], forearm: [10, 15], leg: [25, -20], shin: [-10, -30], torso: -3 },
    quadruped: { frontLeg: [20, -15], hindLeg: [-15, 20] }
  },
  run: {
    biped: { arm: [-50, 45], forearm: [80, 80], leg: [50, -35], shin: [-70, -60], torso: -12, neck: 10 },
    quadruped: { frontLeg: [45, 35], hindLeg: [-45, -35] }
  },
  attack: { biped: { arm: [150, 30], forearm: [20, 30], leg: [35, -25], shin: [-15, -10], torso: -8, weapon: 110 } },
  crouch: { biped: { arm: [45, 30], forearm: [40, 40], leg: [80, 60], shin: [-120, -110], torso: -25, neck: 20 } }
}
