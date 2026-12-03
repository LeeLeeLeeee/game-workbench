import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { CHAR_NAME } from '../../shared/maker/spec'
import type { MakerActionResult } from '../../shared/types'
import { isRecord, writeJsonAtomic } from '../workbench'
import { makeDir } from './store'
import { realInside } from '../infra/pathGuard'
import { pendingRegistration } from '../assets/registrationState'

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

export function renameMake(gamePath: string, char: string, name: string): MakerActionResult {
  try {
    const trimmed = checkedMakeDisplayName(name)
    const dir = assetDirectory(gamePath, char)
    const file = join(dir, '_display.json')
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) throw new Error('이름 파일이 바로가기여서 수정할 수 없습니다.')
    writeJsonAtomic(file, { name: trimmed })
    return { ok: true }
  } catch (e) {
    return failure(e)
  }
}

export async function deleteMake(gamePath: string, char: string, trash: (path: string) => Promise<void>): Promise<MakerActionResult> {
  try {
    const dir = assetDirectory(gamePath, char)
    const pending = pendingRegistration(gamePath, relative(gamePath, dir))
    if (pending) throw new Error(`중단된 등록을 먼저 복원하세요: ${pending}`)
    await trash(dir)
    return { ok: true }
  } catch (e) {
    return failure(e)
  }
}
