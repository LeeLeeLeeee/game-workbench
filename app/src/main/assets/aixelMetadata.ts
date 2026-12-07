import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CharacterView } from '../../shared/types'
import { isRecord } from '../workbench'
import { REGISTRATION_MARKER } from './registrationOutput'

export function parseAixelRig(raw: unknown): Required<Pick<CharacterView, 'body' | 'weaponPart' | 'hasPartRig'>> | undefined {
  if (!isRecord(raw)) return undefined
  const { body, weaponPart, hasPartRig } = raw
  if (body !== null && body !== 'biped' && body !== 'quadruped' && body !== 'custom') return undefined
  if (typeof weaponPart !== 'boolean' || typeof hasPartRig !== 'boolean') return undefined
  return { body, weaponPart, hasPartRig }
}

export function readAixelRig(dir: string) {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(dir, REGISTRATION_MARKER), 'utf8'))
    if (isRecord(raw) && raw.version === 1 && isRecord(raw.source) && raw.source.type === 'asset-tool') {
      return parseAixelRig(raw.rig)
    }
  } catch {
    // Existing registrations can have no marker and still keep their rig on disk.
  }
  return undefined
}
