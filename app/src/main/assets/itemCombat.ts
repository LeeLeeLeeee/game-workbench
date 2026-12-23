import { join, relative } from 'node:path'
import type { ActionResult } from '../../shared/types'
import { isRecord } from '../../shared/validators'
import { isItemCombat, type ItemCombat } from '../../shared/weapon'
import { readJsonOptional, writeJsonAtomic } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { makeDir } from '../productionFiles'
import { weaponItem } from './equipment'
import { registeredDirectoryForWrite } from './registeredDirectory'
import { pendingRegistration } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'

export function saveItemCombat(game: string, name: string, combat: ItemCombat): ActionResult {
  try {
    if (!isItemCombat(combat)) throw new Error('피해 더하기, 곱하기, 스킬 이름을 확인해 주세요.')
    const destination = registeredDirectoryForWrite(game, name)
    const configured = relative(game, destination)
    const maker = relative(game, join(makeDir(game), name))
    return withRegistrationLock(game, maker, configured, () => {
      if (registeredDirectoryForWrite(game, name) !== destination) throw new Error('등록 폴더 설정이 바뀌었습니다.')
      if (migrationReservation(game, { maker, dir: configured })) throw new Error(migrationBusyText)
      const pending = pendingRegistration(game, maker, configured)
      if (pending) throw new Error(`중단된 에셋 등록을 먼저 복원하세요: ${pending}`)
      if (!weaponItem(game, name)) throw new Error('자세 그림이 등록된 무기를 찾을 수 없습니다.')
      const file = resolveInside(game, join(configured, 'item.json'), { mustBeFile: true, label: 'item.json' })
      const item = readJsonOptional(file)
      if (!isRecord(item)) throw new Error('item.json을 읽을 수 없습니다.')
      const { add, multiply } = combat.damage
      writeJsonAtomic(file, { ...item, combat: { damage: { add, multiply }, skills: combat.skills } })
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
