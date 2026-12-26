import type { AgentId, ReviewAgentId } from './agents'
import type { AnchorKey, SkillFile } from './playAssets'
import type { CombatBox, FrameBox } from './combat'

export interface SkillBoxParts {
  source: 'rig' | 'frames'
  parts: { id: string; label: string }[]
  attackPart: string
  hurtPart: string
  currentHurtboxes: FrameBox[]
  /** Where each part is drawn, frame by frame; null where it is not. */
  areas?: Record<string, (CombatBox | null)[]>
}
export type SkillBoxPartsResult = { ok: true; parts: SkillBoxParts } | { ok: false; message: string }
export interface SkillBoxProposalInput { skill: SkillFile; attackPart?: string | { item: string }; hurtPart?: string }
export interface SkillBoxFrame { frame: number; attack: CombatBox | null; hurt: CombatBox | null; ground: AnchorKey }
export type SkillBoxProposalResult = { ok: true; frames: SkillBoxFrame[] } | { ok: false; message: string }

export type SkillLookDelivery = 'melee' | 'dash' | 'projectile' | 'area' | 'unknown'
export interface SkillLookCapture { timeMs: number; frame: number | null; image: string }
export interface SkillLookInput { skill: SkillFile; captures: SkillLookCapture[]; author?: AgentId }
export interface SkillLookReport {
  at: string
  reviewer: ReviewAgentId
  basis: string
  expected: { description: string; delivery: SkillLookDelivery; frame: number }
  read: { description: string; delivery: SkillLookDelivery; shot: number | null }
  comparison: { delivery: SkillLookMatch; timing: SkillLookMatch }
  captures: SkillLookCapture[]
}
export type SkillLookMatch = 'same' | 'different' | 'unclear'
export type SkillLookResult = { ok: true; report: SkillLookReport } | { ok: false; message: string }
