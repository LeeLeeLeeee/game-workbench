import { FieldReader, PLAY_ID, isRecord } from './validators'

// What each weapon of the game does in the hero's hand, one file per game. weapons.gd reads the same values.
// It is apart from item.json, which an import from aixel can replace.

export const WEAPONS_FILE = 'workbench-weapons.json'
export const MAGAZINE_MAX = 99, RESERVE_MAX = 999, RELOAD_MAX = 10_000, RELOAD_STEP = 100, RELOAD_DEFAULT = 1000

export interface WeaponArms {
  /** The skill on Z while this weapon is in the hand. */
  skill: string
  /** Shots it holds. Missing: it never runs out, and the two below wait unused. */
  magazine?: number
  /** Shots it comes with besides those. Missing: endless. */
  reserve?: number
  reloadMs?: number
}

export interface WeaponArmsView { weapons: Record<string, WeaponArms>; problem: string | null }

/** One weapon. Without a skill it is none at all; another wrong value is reported and left out, as the game does. */
export function readWeaponArms(raw: unknown, problems: string[] = []): WeaponArms | undefined {
  const own: string[] = []
  const skill = new FieldReader(raw, own).str('skill', { pattern: PLAY_ID, label: '스킬 ID여야 합니다' })
  if (own.length || !isRecord(raw)) { problems.push(...own); return undefined }
  const result: WeaponArms = { skill }
  for (const [key, min, max, step] of [['magazine', 1, MAGAZINE_MAX, 1], ['reserve', 0, RESERVE_MAX, 1], ['reloadMs', RELOAD_STEP, RELOAD_MAX, RELOAD_STEP]] as const) {
    const value = raw[key]
    if (value === undefined) continue
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max && value % step === 0) result[key] = value
    else problems.push(`${key}: ${min}–${max} ${step === 1 ? '정수' : `사이, ${step}씩`}여야 합니다`)
  }
  return result
}

/** Every weapon in the file. A missing file (undefined) has none; an unreadable one has none and says why. */
export function readWeaponsFile(raw: unknown, problems: string[] = []): Record<string, WeaponArms> {
  if (raw === undefined) return {}
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.weapons)) {
    problems.push('무기 설정 파일을 읽을 수 없습니다')
    return {}
  }
  return Object.fromEntries(Object.entries(raw.weapons).flatMap(([name, value]) => {
    const own: string[] = []
    const arms = readWeaponArms(value, own)
    problems.push(...own.map((problem) => `${name}.${problem}`))
    return arms ? [[name, arms]] : []
  }))
}

/**
 * The file's contents with one weapon replaced, or taken out for null. Names this app does not know stay. Undefined when
 * there is no file and nothing to write. Throws rather than replace what it cannot read.
 */
export function withWeaponArms(raw: unknown, item: string, arms: WeaponArms | null): Record<string, unknown> | undefined {
  const problems: string[] = []
  if (raw !== undefined && (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.weapons))) problems.push('무기 설정 파일을 읽을 수 없습니다. 파일은 그대로 두었습니다.')
  if (arms) readWeaponArms(arms, problems)
  if (problems.length) throw new Error(problems.join('\n'))
  if (raw === undefined && !arms) return undefined
  const file = isRecord(raw) ? raw : { version: 1 }
  const weapons = new Map(isRecord(file.weapons) ? Object.entries(file.weapons) : [])
  const saved = weapons.get(item)
  if (arms) {
    const entry: Record<string, unknown> = isRecord(saved) ? { ...saved } : {}
    for (const key of ['skill', 'magazine', 'reserve', 'reloadMs'] as const) {
      if (arms[key] === undefined) delete entry[key]
      else entry[key] = arms[key]
    }
    weapons.set(item, entry)
  } else weapons.delete(item)
  return { ...file, weapons: Object.fromEntries(weapons) }
}
