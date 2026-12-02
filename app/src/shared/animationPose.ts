export type PosePoint = [x: number, y: number]

/** The individual pose channels used by clip.py. Frames in plans and in the editor are 1-based. */
export interface AnimationPose {
  rot?: Record<string, number>
  world?: Record<string, number>
  move?: Record<string, PosePoint>
  ik?: Record<string, PosePoint>
  attach?: Record<string, string | null>
  order?: Record<string, number>
  turn?: boolean
  air?: boolean
  note?: string
}

/** Weapon endpoints in the unrotated registered part image, relative to its top left. */
export type WeaponTips = Record<string, PosePoint>

export interface PoseBone { name: string; parent: string | null; pivot: PosePoint }

export interface PoseWeapon {
  slot: string
  bone: string
  part: string
  at: PosePoint
  size: PosePoint
  image: string
}

export interface PoseRig {
  canvas: PosePoint
  groundY: number | null
  reachTolerance: number
  bones: PoseBone[]
  chains: Record<string, { bones: [string, string]; end: PosePoint; bend?: number }>
  slots: string[]
  weapons: PoseWeapon[]
}

export interface PoseSession {
  id: string
  sha256: string
  rig: PoseRig
  tips: WeaponTips
}

export interface PoseRenderRequest {
  frame: number
  sequence: number
  pose: AnimationPose
}

export interface PosePreview {
  image: string
  joints: Record<string, { at: PosePoint; angle: number }>
  ends: Record<string, { at: PosePoint; target: PosePoint | null; gap: number }>
  tips: WeaponTips
  clipped: number
  bottom: number | null
  groundOffset: number | null
}

export interface PoseRenderResult {
  frame: number
  sequence: number
  preview: PosePreview
}

/** The form keeps confirmed cuts and the tip snapshot together for request attachment. */
export interface PoseEditorDraft {
  sha256: string
  canvas: PosePoint
  poses: Record<number, AnimationPose>
  tips: WeaponTips
}
