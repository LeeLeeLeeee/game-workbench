import { CHARACTER_MOTION_DEFAULTS, CHARACTER_MOTION_STATES, type CharacterMotionNames } from '../shared/characterMotions'
import { registrationJson } from './assets/registrationOutput'
import { isRecord } from './workbench'

const FILE = 'workbench-character-motions.json'

function readFile(game: string) {
  const raw = registrationJson(game, FILE)
  if (raw === undefined) return undefined
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.names)) throw new Error('동작 이름 설정을 읽을 수 없습니다.')
  return raw.names
}

function motionName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.trim()
  return name !== '.' && name !== '..' && !/[\\/:\u0000-\u001f]/u.test(name) ? name : undefined
}

export function characterMotionsForPlay(game: string): CharacterMotionNames {
  try { return readCharacterMotions(game) } catch { return { ...CHARACTER_MOTION_DEFAULTS } }
}

function readCharacterMotions(game: string): CharacterMotionNames {
  const names = readFile(game)
  const result = { ...CHARACTER_MOTION_DEFAULTS }
  if (names) {
    for (const state of CHARACTER_MOTION_STATES) result[state] = motionName(names[state]) || result[state]
  }
  return result
}
