import type { CharacterView } from '../../shared/types'
import { isRecord } from '../workbench'

export function parseAixelRig(raw: unknown): Required<Pick<CharacterView, 'body' | 'weaponPart' | 'hasPartRig'>> | undefined {
  if (!isRecord(raw)) return undefined
  const { body, weaponPart, hasPartRig } = raw
  if (body !== null && body !== 'biped' && body !== 'quadruped' && body !== 'custom') return undefined
  if (typeof weaponPart !== 'boolean' || typeof hasPartRig !== 'boolean') return undefined
  return { body, weaponPart, hasPartRig }
}
