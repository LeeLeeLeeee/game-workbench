import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { FrameBox } from '../../shared/combat'
import { MAX_BOX } from '../../shared/play/types'
import type { ActionResult } from '../../shared/types'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { makeDir } from '../productionFiles'
import { pendingRegistration } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'

const plain = (name: string): boolean => name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name)
const int = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

/** S2: replaces motions.<motion>.hurtboxes in <characterDir>/<character>/asset.json, keeping every other field. */
export function saveHurtboxes(gamePath: string, character: string, motion: string, hurtboxes: FrameBox[]): ActionResult {
  if (!plain(character) || !motion) return { ok: false, message: '캐릭터나 동작 이름이 올바르지 않습니다.' }
  try {
    const destination = hurtboxDirectory(gamePath, character)
    const maker = relative(gamePath, join(makeDir(gamePath), character))
    const configured = relative(gamePath, destination)
    return withRegistrationLock(gamePath, maker, configured, () => {
      if (hurtboxDirectory(gamePath, character) !== destination) throw new Error('등록 폴더 설정이 바뀌었습니다. 새 폴더를 확인한 뒤 다시 시도하세요.')
      if (migrationReservation(gamePath, { maker, dir: configured })) throw new Error(migrationBusyText)
      const pending = pendingRegistration(gamePath, maker, configured)
      if (pending) throw new Error(`중단된 에셋 등록을 먼저 복원하세요: ${pending}`)
      return saveHurtboxFile(gamePath, character, motion, join(destination, 'asset.json'), hurtboxes)
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

function hurtboxDirectory(game: string, character: string): string {
  const { characterDir } = readSettings(game)
  if (characterDir === null) throw new Error('게임 설정에 캐릭터 폴더가 없습니다.')
  return join(resolve(game, characterDir), character)
}

function saveHurtboxFile(gamePath: string, character: string, motion: string, file: string, hurtboxes: FrameBox[]): ActionResult {
  if (!existsSync(file)) return { ok: false, message: `${character}의 asset.json이 없습니다.` }
  try {
    if (!realpathSync(file).startsWith(realpathSync(gamePath) + sep)) return { ok: false, message: '게임 폴더 밖의 파일은 고치지 않습니다.' }
  } catch {
    return { ok: false, message: `${character}의 asset.json을 찾을 수 없습니다.` }
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return { ok: false, message: `${character}/asset.json을 읽을 수 없어 고치지 않았습니다.` }
  }
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions) || !Object.hasOwn(raw.motions, motion)) return { ok: false, message: `asset.json에 ${motion} 동작이 없습니다.` }
  const entry = raw.motions[motion]
  if (!isRecord(entry) || !int(entry.frameCount, 1, 4096)) return { ok: false, message: `${motion} 동작의 프레임 수를 읽을 수 없습니다.` }
  const count = entry.frameCount
  const ids = new Set<string>()
  for (const [index, box] of hurtboxes.entries()) {
    const path = `hurtboxes[${index}]`
    if (!isRecord(box) || typeof box.id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(box.id) || ids.has(box.id)) return { ok: false, message: `${path}: ID가 비었거나 겹칩니다.` }
    if (!int(box.from, 0, count - 1) || !int(box.to, box.from, count - 1)) return { ok: false, message: `${path}: 프레임 범위가 동작(${count}프레임) 밖입니다.` }
    const b = box.box
    if (!isRecord(b) || !int(b.x, -MAX_BOX, MAX_BOX) || !int(b.y, -MAX_BOX, MAX_BOX) || !int(b.width, 1, MAX_BOX) || !int(b.height, 1, MAX_BOX)) return { ok: false, message: `${path}.box: 정수 좌표와 양수 크기가 필요합니다.` }
    if (b.groundY !== undefined && !Number.isSafeInteger(b.groundY)) return { ok: false, message: `${path}.box.groundY: 정수 바닥선이 필요합니다.` }
    ids.add(box.id)
  }
  const clean = hurtboxes.map(({ id, from, to, box }) => ({ id, from, to, box: {
    x: box.x, y: box.y, width: box.width, height: box.height, ...(box.groundY === undefined ? {} : { groundY: box.groundY }), ...(box.turn === false ? { turn: false } : {})
  } }))
  try {
    writeJsonAtomic(file, { ...raw, motions: { ...raw.motions, [motion]: { ...entry, hurtboxes: clean } } })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `${character}/asset.json을 저장할 수 없습니다. 파일을 확인한 뒤 다시 저장하세요. (${reason})` }
  }
  return { ok: true }
}
