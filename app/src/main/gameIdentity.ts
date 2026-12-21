import { isAbsolute } from 'node:path'
import { registrationJson, safeRegistrationPath } from './assets/registrationOutput'
import { isRecord } from './workbench'

export const GAME_IDENTITY = '.workbench/game-id.json'

export function readGameIdentity(folder: string): { id: string; folder: string } | undefined {
  let value: unknown
  try { value = registrationJson(folder, GAME_IDENTITY) } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
  if (isRecord(value) && value.version === 1 && safeRegistrationPath(value.id) && !value.id.includes('/') &&
      typeof value.folder === 'string' && isAbsolute(value.folder) && !value.folder.includes('\0')) {
    return { id: value.id, folder: value.folder }
  }
}
