import type { ActionResult } from '../shared/types'
import { WEAPONS_FILE, readWeaponsFile, withWeaponArms, type WeaponArms, type WeaponArmsView } from '../shared/weapons'
import { registrationJson, registrationPath } from './assets/registrationOutput'
import { writeJsonAtomic } from './infra/jsonStore'

function readFile(game: string): unknown {
  try { return registrationJson(game, WEAPONS_FILE) } catch { throw new Error('무기 설정 파일을 읽을 수 없습니다. 파일은 그대로 두었습니다.') }
}

export function weaponArms(game: string): WeaponArmsView {
  try {
    const problems: string[] = []
    const weapons = readWeaponsFile(readFile(game), problems)
    return { weapons, problem: problems.length ? problems.join('\n') : null }
  } catch (error) {
    return { weapons: {}, problem: error instanceof Error ? error.message : String(error) }
  }
}

export function saveWeaponArms(game: string, item: string, arms: WeaponArms | null): ActionResult {
  try {
    const next = withWeaponArms(readFile(game), item, arms)
    if (next) writeJsonAtomic(registrationPath(game, WEAPONS_FILE).path, next, false)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
