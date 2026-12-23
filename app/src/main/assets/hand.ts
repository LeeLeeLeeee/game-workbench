import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { ActionResult } from '../../shared/types'
import { isMotionHand, type MotionHand } from '../../shared/weapon'
import { readJsonOptional, sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { makeDir } from '../productionFiles'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'
import { parseMotionLayout } from './layout'
import { registeredDirectoryForWrite } from './registeredDirectory'
import { pendingRegistration } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'

export function saveHand(game: string, character: string, motion: string, hand: MotionHand | null): ActionResult {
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
      if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions) || !Object.hasOwn(raw.motions, motion)) {
        throw new Error(`asset.json에 ${motion} 동작이 없습니다.`)
      }
      const entry = raw.motions[motion]
      if (hand === null) {
        if (isRecord(entry)) delete entry.hand
        writeJsonAtomic(file, raw)
        return { ok: true }
      }
      const { frameCount, frameWidth, frameHeight } = parseMotionLayout(motion, entry)
      if (!isRecord(entry) || !isMotionHand(hand, frameCount, frameWidth, frameHeight)) {
        throw new Error('손 정보의 프레임 수, 좌표, 자세를 확인해 주세요.')
      }
      raw.motions[motion] = { ...entry, hand }
      writeJsonAtomic(file, raw)
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** Register the exact bytes seen by review, if they are still present and valid. */
export function reviewedHand(dir: string, digest: unknown, count: number, width: number, height: number): MotionHand | undefined {
  if (typeof digest !== 'string') return undefined
  try {
    const bytes = readFileSync(resolveInside(dir, 'hand.json', { mustBeFile: true }))
    if (sha256(bytes) !== digest) return undefined
    const hand: unknown = JSON.parse(bytes.toString('utf8'))
    return isMotionHand(hand, count, width, height) ? hand : undefined
  } catch {
    return undefined
  }
}
