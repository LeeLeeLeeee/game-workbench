import { CHARACTER_MOTION_DEFAULTS, CHARACTER_MOTION_STATES, type CharacterMotionNames } from '../shared/characterMotions'
import { registrationJson, registrationPath } from './assets/registrationOutput'
import { writeJsonAtomic } from './infra/jsonStore'
import { isRecord } from './workbench'

const FILE = 'workbench-character-motions.json'

function readFile(game: string) {
  const raw = registrationJson(game, FILE)
  if (raw === undefined) return undefined
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.names)) throw new Error('동작 이름 설정을 읽을 수 없습니다.')
  return { ...raw, names: raw.names }
}

function motionName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.trim()
  return name !== '.' && name !== '..' && !/[\\/:\u0000-\u001f]/u.test(name) ? name : undefined
}

export function characterMotionsForPlay(game: string): CharacterMotionNames {
  try { return readCharacterMotions(game) } catch { return { ...CHARACTER_MOTION_DEFAULTS } }
}

export function readCharacterMotions(game: string): CharacterMotionNames {
  const names = readFile(game)?.names
  const result = { ...CHARACTER_MOTION_DEFAULTS }
  if (names) {
    for (const state of CHARACTER_MOTION_STATES) result[state] = motionName(names[state]) || result[state]
  }
  return result
}

export function saveCharacterMotions(game: string, input: unknown): CharacterMotionNames {
  if (!isRecord(input)) throw new Error('동작 이름을 읽을 수 없습니다.')
  const results = { ...CHARACTER_MOTION_DEFAULTS }
  for (const state of CHARACTER_MOTION_STATES) {
    const name = motionName(input[state])
    if (name === undefined) throw new Error('동작 이름에 경로 문자를 넣을 수 없습니다.')
    results[state] = name || results[state]
  }
  const raw = readFile(game)
  const names = { ...raw?.names }
  for (const state of CHARACTER_MOTION_STATES) {
    if (results[state] === CHARACTER_MOTION_DEFAULTS[state]) delete names[state]
    else names[state] = results[state]
  }
  if (raw || Object.keys(names).length) {
    writeJsonAtomic(registrationPath(game, FILE).path, { ...raw, version: 1, names }, false)
  }
  return results
}
