import { relative } from 'node:path'
import { CHARACTER_SETTINGS_FILE, readCharacterSettingsFile, withCharacterSettings, type CharacterGame, type CharacterSettings, type PickupEffects } from '../shared/characterSettings'
import { STANDIN_ITEM } from '../shared/maker/standin'
import { ASSET_NAME, PLAY_ID } from '../shared/validators'
import { snakeHurtbox } from '../shared/characterStage'
import type { CombatBox } from '../shared/combat'
import { EASY_JUMP, JUMP_DEFAULTS, JUMP_LIMITS, type CharacterJump } from '../shared/jump'
import type { ActionResult, CharacterView } from '../shared/types'
import { registeredDirectory } from './assets/registeredDirectory'
import { registrationJson, registrationPath } from './assets/registrationOutput'
import { registeredAssets } from './assets/scan'
import { characterMotionsForPlay } from './characterMotions'
import { writeJsonAtomic } from './infra/jsonStore'
import { codeStartScene, startSceneOf } from './maker/roomMainScene'
import { getGameMake, productionSettings } from './productionFiles'
import { isRecord } from './workbench'

const unreadable = '캐릭터 설정 파일을 읽을 수 없습니다. 파일은 그대로 두었습니다.'

function readFile(game: string): unknown {
  try { return registrationJson(game, CHARACTER_SETTINGS_FILE) } catch { throw new Error(unreadable) }
}

const pickupItem = (item: string): boolean => item === '@default' || item === STANDIN_ITEM || ASSET_NAME.test(item)
const pickupId = (id: unknown): id is string | null => id === null || typeof id === 'string' && PLAY_ID.test(id)

function pickupFile(game: string) {
  const saved = readFile(game)
  const raw = saved === undefined ? { version: 1, characters: {} } : saved
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.characters)) throw new Error(unreadable)
  if (raw.pickupEffects !== undefined && !isRecord(raw.pickupEffects)) throw new Error(unreadable)
  return { raw, saved: raw.pickupEffects ?? {} }
}

/** An entry that cannot be read is skipped, as the game does. */
const usable = (saved: Record<string, unknown>): PickupEffects =>
  Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, string | null] => pickupItem(entry[0]) && pickupId(entry[1])))

export function pickupEffects(game: string): PickupEffects {
  return usable(pickupFile(game).saved)
}

export function savePickupEffect(game: string, item: string, id: string | null | undefined): PickupEffects {
  if (!pickupItem(item)) throw new Error('아이템 이름을 확인하세요')
  if (id !== undefined && !pickupId(id)) throw new Error('줍기 이펙트 ID를 확인하세요')
  const { raw, saved } = pickupFile(game)
  const effects = { ...saved }
  if (id === undefined || item === '@default' && id === null) delete effects[item]
  else effects[item] = id
  writeJsonAtomic(registrationPath(game, CHARACTER_SETTINGS_FILE).path, { ...raw, pickupEffects: Object.keys(effects).length ? effects : undefined }, false)
  return usable(effects)
}

export function readCharacterGame(game: string, character: string): CharacterGame {
  const rest = { motionNames: characterMotionsForPlay(game), codeStart: codeStartScene(game), startScene: startSceneOf(game) }
  try {
    const problems: string[] = []
    const all = readCharacterSettingsFile(readFile(game), problems)
    return { ...rest, settings: Object.hasOwn(all, character) ? all[character] : {}, problem: problems.length ? problems.join('\n') : null }
  } catch (error) {
    return { ...rest, settings: {}, problem: error instanceof Error ? error.message : String(error) }
  }
}

/** Every character's settings, as the game reads them: none when the file cannot be read. */
export function characterSettingsOf(game: string): Record<string, CharacterSettings> {
  try { return readCharacterSettingsFile(readFile(game)) } catch { return {} }
}

/** The only place the game hits this character: its head or walking body, or null to use the normal motion. */
export function snakeHead(game: string, character: CharacterView): CombatBox | null {
  if (!character.trail) return null
  const settings = new Map(Object.entries(characterSettingsOf(game))).get(character.name) ?? {}
  return snakeHurtbox(character, settings, getGameMake(productionSettings(game)).view)
}

export function saveCharacterSettings(game: string, character: string, settings: CharacterSettings): ActionResult {
  try {
    const next = withCharacterSettings(readFile(game), character, settings)
    if (next) writeJsonAtomic(registrationPath(game, CHARACTER_SETTINGS_FILE).path, next, false)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** The file with one character's motion names following an import's renames, or undefined when nothing changes. */
export function renamedCharacterMotions(bytes: Buffer | null, character: string, renames: ReadonlyMap<string, string>): unknown {
  if (!bytes) return undefined
  let raw: unknown
  // An unreadable file stays as it is, as the game ignores it.
  try { raw = JSON.parse(bytes.toString('utf8')) } catch { return undefined }
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.characters) || !Object.hasOwn(raw.characters, character)) return undefined
  const entry = raw.characters[character]
  if (!isRecord(entry) || !isRecord(entry.motions)) return undefined
  if (!Object.values(entry.motions).some((name) => typeof name === 'string' && renames.has(name))) return undefined
  const motions = Object.fromEntries(Object.entries(entry.motions)
    .map(([state, name]) => [state, typeof name === 'string' ? renames.get(name) ?? name : name]))
  return { ...raw, characters: { ...raw.characters, [character]: { ...entry, motions } } }
}

/** A new character of a side-view game starts with the easy jump. */
export function giveFirstControls(game: string, character: string, side: boolean): void {
  const own = new Map(Object.entries(characterSettingsOf(game))).get(character)
  // A file that cannot be read stays as it is.
  if (!own) saveCharacterSettings(game, character, { earlyAttack: true, ...(side && { jump: EASY_JUMP }) })
}

/** Characters placed with any of the requested roles in registered rooms. */
export function roomActors(game: string, tags: string[]): Set<string> {
  const found = new Set<string>()
  for (const { kind, name } of registeredAssets(game).assets) {
    if (kind !== 'map') continue
    try {
      const map = registrationJson(game, `${relative(game, registeredDirectory(game, name))}/map.json`)
      for (const actor of isRecord(map) && Array.isArray(map.actors) ? map.actors : []) {
        if (isRecord(actor) && typeof actor.tag === 'string' && tags.includes(actor.tag) && typeof actor.asset === 'string') found.add(actor.asset)
      }
    } catch { /* Skip rooms that cannot be read. */ }
  }
  return found
}

/** Before the app replaces a side_body.gd changed by hand: its two numbers go to the heroes that have no jump of their own. */
export function keepHandJump(game: string, script: string): void {
  const number = (name: string, scale: number, key: 'cells' | 'riseMs'): CharacterJump => {
    const written = Number(new RegExp(`^@export var ${name}\\b[^=\\n]*=\\s*([\\d.]+)`, 'm').exec(script)?.[1]) * scale
    if (!Number.isFinite(written) || written === JUMP_DEFAULTS[key]) return {}
    const { min, max, step } = JUMP_LIMITS[key]
    return { [key]: Math.max(min, Math.min(max, Math.round(written / step) * step)) }
  }
  const jump = { ...number('jump_cells', 1, 'cells'), ...number('rise_seconds', 1000, 'riseMs') }
  if (!Object.keys(jump).length) return
  for (const hero of roomActors(game, ['player'])) {
    const { settings, problem } = readCharacterGame(game, hero)
    if (!problem && !settings.jump) saveCharacterSettings(game, hero, { ...settings, jump })
  }
}
