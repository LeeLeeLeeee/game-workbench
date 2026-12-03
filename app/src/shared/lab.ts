import type { ActorRef } from './experiments'
import type { SkillEffect } from './play/types'

export interface EffectProfile {
  hitstop: number
  knockback: number
  flash: number
  particles: number
  ring: boolean
  ringSize: number
  trail: boolean
  trailCount: number
  dust: boolean
  dustCount: number
  shake: number
  shakeMs: number
  screenFlash: number
  soundOffset: number
  volume: number
}

export interface LabDraft {
  name: string
  memo: string
  pick: 'A' | 'B'
  A: EffectProfile
  B: EffectProfile
  scene: 'hit' | 'miss'
  attacker: ActorRef
  target: ActorRef
  hitFrame: number
  seed: number
  savedAt: string
  effects?: SkillEffect[]
  equip?: { attacker?: string }
}

/** <game>/gym/lab/<id>.json. The writer derives the ID from name and savedAt. */
export interface LabEntry extends LabDraft {
  version: 1
  id: string
}
