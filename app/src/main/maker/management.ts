import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { CHAR_NAME } from '../../shared/maker/spec'
import type { MakerActionResult } from '../../shared/types'
import { isRecord, writeJsonAtomic } from '../workbench'
import { makeDir } from './store'
import { realInside } from '../infra/pathGuard'
import { pendingRegistration, readRegistration } from '../assets/registrationState'
import { registrationJson, registrationPath } from '../assets/registrationOutput'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { registeredAsset } from '../assets/scan'
import { isAssetRole, type AssetRole } from '../../shared/contracts/assets'

function assetDirectory(gamePath: string, char: string): string {
  if (!CHAR_NAME.test(char)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
  const dir = join(makeDir(gamePath), char)
  if (!existsSync(dir)) throw new Error('없는 에셋입니다.')
  const stat = lstatSync(dir)
  if (stat.isSymbolicLink() || !stat.isDirectory() || !realInside(dir, gamePath)) {
    throw new Error('게임 폴더 안의 에셋만 관리할 수 있습니다.')
  }
  return dir
}

/** UI metadata is separate from spec.json, whose bytes fingerprint the saved production request. */
export function readMakeDisplayName(gamePath: string, char: string): string | null {
  try {
    const file = join(assetDirectory(gamePath, char), '_display.json')
    if (lstatSync(file).isSymbolicLink()) return null
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return isRecord(raw) && typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : null
  } catch {
    return null
  }
}

export function makeDisplayName(gamePath: string, char: string): string {
  return readMakeDisplayName(gamePath, char) ?? char
}

const failure = (e: unknown): MakerActionResult => ({ ok: false, problems: [{ field: 'name', message: e instanceof Error ? e.message : String(e) }] })

export function checkedMakeDisplayName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 80 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error('이름은 줄바꿈 없이 1–80자로 적으세요.')
  }
  return trimmed
}

/**
 * The registered asset this make put in the game, so both carry the same name: a v2 record already proves its folder;
 * a v1 record (registered.json) only when it names this asset and today's folder.
 */
function linkedRegistered(gamePath: string, char: string, maker: string): string | null {
  const asset = registeredAsset(gamePath, char)
  if (!asset) return null
  const dir = relative(gamePath, asset.dir)
  const state = readRegistration(gamePath, maker, char, dir).state
  if (state === 'v2') return dir
  if (state !== 'v1') return null
  const record = registrationJson(gamePath, maker + '/registered.json')
  return isRecord(record) && record.asset === char && record.dir === dir ? dir : null
}

/** The make and its registered asset carry one name (이름 변경 says so), seen from either screen. */
export function sharesDisplayName(gamePath: string, name: string, source: 'make' | 'registered'): boolean {
  try {
    if (!CHAR_NAME.test(name) || !existsSync(join(makeDir(gamePath), name))) return false
    const maker = relative(gamePath, assetDirectory(gamePath, name))
    const linked = linkedRegistered(gamePath, name, maker)
    return linked !== null && (source === 'make' || linked === relative(gamePath, registeredAsset(gamePath, name)?.dir ?? ''))
  } catch {
    return false
  }
}

function writeNameFile(dir: string, name: string) {
  const file = join(dir, '_display.json')
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) throw new Error('이름 파일이 바로가기여서 수정할 수 없습니다.')
  writeJsonAtomic(file, { name })
}

function writeRegisteredName(gamePath: string, dir: string, name: string) {
  const pending = pendingRegistration(gamePath, undefined, dir)
  if (pending) throw new Error(`중단된 등록을 먼저 복원하세요: ${pending}`)
  const file = dir + '/asset.json'
  const previous = registrationJson(gamePath, file)
  if (previous === undefined) return
  if (!isRecord(previous) || previous.version !== 1) throw new Error('asset.json의 형식을 확인하세요.')
  writeJsonAtomic(registrationPath(gamePath, file).path, { ...previous, displayName: name }, false)
}

/** 에셋 관리 → 이름 변경 on a make: its own name file and, when this make put it in the game, the registered asset.json. */
export function renameMake(gamePath: string, char: string, name: string): MakerActionResult {
  try {
    const trimmed = checkedMakeDisplayName(name)
    const dir = assetDirectory(gamePath, char)
    const maker = relative(gamePath, dir)
    const registered = linkedRegistered(gamePath, char, maker)
    withRegistrationLock(gamePath, maker, registered ?? undefined, () => {
      if (migrationReservation(gamePath, { maker, dir: registered ?? undefined })) throw new Error(migrationBusyText)
      if (registered) writeRegisteredName(gamePath, registered, trimmed)
      writeNameFile(dir, trimmed)
    })
    return { ok: true }
  } catch (e) {
    return failure(e)
  }
}

/** 이름 변경 on a registered asset: its asset.json and, when a make put it there, that make's name file. */
export function renameRegisteredAsset(gamePath: string, name: string, displayName: string): MakerActionResult {
  try {
    const trimmed = checkedMakeDisplayName(displayName)
    const asset = registeredAsset(gamePath, name)
    if (!asset) throw new Error('게임에 넣은 에셋을 찾을 수 없습니다.')
    const dir = relative(gamePath, asset.dir)
    const makeFolder = CHAR_NAME.test(name) && existsSync(join(makeDir(gamePath), name)) ? assetDirectory(gamePath, name) : null
    const maker = makeFolder ? relative(gamePath, makeFolder) : undefined
    const linked = maker !== undefined && linkedRegistered(gamePath, name, maker) === dir
    withRegistrationLock(gamePath, linked ? maker : undefined, dir, () => {
      if (migrationReservation(gamePath, { maker: linked ? maker : undefined, dir })) throw new Error(migrationBusyText)
      const file = dir + '/asset.json'
      if (registrationJson(gamePath, file) === undefined) {
        writeJsonAtomic(registrationPath(gamePath, file).path, { version: 1, kind: asset.kind, displayName: trimmed, motions: {} }, false)
      } else writeRegisteredName(gamePath, dir, trimmed)
      if (linked && makeFolder) writeNameFile(makeFolder, trimmed)
    })
    return { ok: true }
  } catch (e) {
    return failure(e)
  }
}

/** `_copy.json`, written by 새 이름으로 복사 in the copy: where it came from and the 기준 그림 it carried. */
export interface CharacterCopy { from: string; basis: string; role?: AssetRole; fromDir?: string }

export function readCharacterCopy(gamePath: string, char: string): CharacterCopy | null {
  try {
    const file = join(assetDirectory(gamePath, char), '_copy.json')
    if (lstatSync(file).isSymbolicLink()) return null
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(raw) || raw.version !== 1 || typeof raw.from !== 'string' || !CHAR_NAME.test(raw.from) || typeof raw.basis !== 'string') return null
    return { from: raw.from, basis: raw.basis, ...(isAssetRole(raw.role) ? { role: raw.role } : {}),
      ...(typeof raw.fromDir === 'string' ? { fromDir: raw.fromDir } : {}) }
  } catch {
    return null
  }
}

export async function deleteMake(gamePath: string, char: string, trash: (path: string) => Promise<void>): Promise<MakerActionResult> {
  try {
    const dir = assetDirectory(gamePath, char)
    const maker = relative(gamePath, dir)
    await withRegistrationLock(gamePath, maker, linkedRegistered(gamePath, char, maker) ?? undefined, () => {
      const pending = pendingRegistration(gamePath, maker)
      if (pending) throw new Error(`중단된 등록을 먼저 복원하세요: ${pending}`)
      return trash(dir)
    })
    return { ok: true }
  } catch (e) {
    return failure(e)
  }
}
