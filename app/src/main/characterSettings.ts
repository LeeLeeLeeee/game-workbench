import { CHARACTER_SETTINGS_FILE, readCharacterSettingsFile, withCharacterSettings, type CharacterGame, type CharacterSettings } from '../shared/characterSettings'
import type { ActionResult } from '../shared/types'
import { registrationJson, registrationPath } from './assets/registrationOutput'
import { characterMotionsForPlay } from './characterMotions'
import { writeJsonAtomic } from './infra/jsonStore'
import { codeStartScene, startSceneOf } from './maker/roomMainScene'
import { isRecord } from './workbench'

const unreadable = '캐릭터 설정 파일을 읽을 수 없습니다. 파일은 그대로 두었습니다.'

function readFile(game: string): unknown {
  try { return registrationJson(game, CHARACTER_SETTINGS_FILE) } catch { throw new Error(unreadable) }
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
