import { join, relative } from 'node:path'
import type { ActionResult } from '../../shared/types'
import { isMotionHand, type MotionHand } from '../../shared/weapon'
import { readJsonOptional } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { makeDir } from '../productionFiles'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'
import { parseMotionLayout } from './layout'
import { registeredDirectoryForWrite } from './registeredDirectory'
import { pendingRegistration } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'

/** Changes one motion of a registered character's asset.json, keeping every other field. `edit` throws to refuse. */
export function editMotion(game: string, character: string, motion: string, edit: (entry: unknown) => unknown): ActionResult {
  return editMotions(game, character, (motions, _dir, write) => {
    if (!Object.hasOwn(motions, motion)) throw new Error(`asset.json에 ${motion} 동작이 없습니다.`)
    motions[motion] = edit(motions[motion])
    write()
  })
}

export function editMotions(game: string, character: string, edit: (motions: Record<string, unknown>, dir: string, write: () => void) => void): ActionResult {
  try {
    if (!readSettings(game).characterDir) throw new Error('게임 설정에 캐릭터 폴더가 없습니다.')
    const destination = registeredDirectoryForWrite(game, character)
    const configured = relative(game, destination)
    const maker = relative(game, join(makeDir(game), character))
    return withRegistrationLock(game, maker, configured, () => {
      if (!readSettings(game).characterDir || registeredDirectoryForWrite(game, character) !== destination) {
        throw new Error('등록 폴더 설정이 바뀌었습니다.')
      }
      if (migrationReservation(game, { maker, dir: configured })) throw new Error(migrationBusyText)
      const pending = pendingRegistration(game, maker, configured)
      if (pending) throw new Error(`중단된 에셋 등록을 먼저 복원하세요: ${pending}`)
      const file = resolveInside(game, join(configured, 'asset.json'), { mustBeFile: true, label: 'asset.json' })
      const raw = readJsonOptional(file)
      if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions)) throw new Error('asset.json에 동작 목록이 없습니다.')
      edit(raw.motions, destination, () => writeJsonAtomic(file, raw))
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export function saveHand(game: string, character: string, motion: string, hand: MotionHand | null): ActionResult {
  return editMotion(game, character, motion, (entry) => {
    if (hand === null) {
      if (isRecord(entry)) delete entry.hand
      return entry
    }
    const { frameCount, frameWidth, frameHeight } = parseMotionLayout(motion, entry)
    if (!isRecord(entry) || !isMotionHand(hand, frameCount, frameWidth, frameHeight)) {
      throw new Error('손 정보의 프레임 수, 좌표, 자세를 확인해 주세요.')
    }
    return { ...entry, hand }
  })
}
