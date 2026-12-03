import { randomUUID } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LabDraft } from '../../shared/lab'
import { readSkillEffect } from '../../shared/playAssets'
import type { ActionResult, LabList, PlaySaveResult } from '../../shared/types'
import { isRecord } from '../../shared/validators'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

const ID = /^lab-[a-f0-9]{12}$/
const folder = 'gym/lab'
const message = (error: unknown): string => error instanceof Error ? error.message : String(error)

function checkEffects(effects: unknown): void {
  if (effects === undefined) return
  if (!Array.isArray(effects) || effects.length > 16) throw new Error('이펙트는 16개까지 넣을 수 있습니다.')
  const problems: string[] = []
  effects.forEach((entry, index) => readSkillEffect(entry, index, problems))
  if (problems.length) throw new Error(problems.join(' · '))
}

function ensureIgnored(game: string): void {
  const ignore = resolveInside(game, join(folder, '.gdignore'))
  if (existsSync(ignore)) return
  try { writeFileSync(ignore, '', { flag: 'wx' }) }
  catch (error) { if (!isRecord(error) || error.code !== 'EEXIST') throw error }
}

function readDraft(value: unknown): LabDraft {
  const actor = (ref: unknown): boolean => isRecord(ref) && typeof ref.name === 'string' && !!ref.name.trim() &&
    typeof ref.motion === 'string' && !!ref.motion.trim() && typeof ref.facesLeft === 'boolean'
  const whole = (n: unknown): boolean => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  if (!isRecord(value) || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 40 ||
      typeof value.memo !== 'string' || (value.pick !== 'A' && value.pick !== 'B') || (value.scene !== 'hit' && value.scene !== 'miss') ||
      !actor(value.attacker) || !actor(value.target) || !whole(value.hitFrame) || !whole(value.seed) || typeof value.savedAt !== 'string') {
    throw new Error('실험 이름, 장면, 캐릭터와 저장 값을 확인하세요.')
  }
  for (const profile of [value.A, value.B]) {
    if (!isRecord(profile) ||
        !['hitstop', 'knockback', 'flash', 'particles', 'ringSize', 'trailCount', 'dustCount', 'shake', 'shakeMs', 'screenFlash', 'soundOffset', 'volume']
          .every((key) => Number.isSafeInteger(profile[key])) ||
        !['ring', 'trail', 'dust'].every((key) => typeof profile[key] === 'boolean')) throw new Error('A/B 연출 값을 확인하세요.')
  }
  checkEffects(value.effects)
  if (value.equip !== undefined && (!isRecord(value.equip) ||
      (value.equip.attacker !== undefined && typeof value.equip.attacker !== 'string'))) throw new Error('공격자 장비 ID를 확인하세요.')
  return value as unknown as LabDraft
}

function labFile(game: string, id: string, mustExist = false): string {
  if (!ID.test(id)) throw new Error('자유 실험 ID가 올바르지 않습니다.')
  return resolveInside(game, join(folder, id + '.json'), { mustExist, mustBeFile: mustExist })
}

export function labList(game: string): LabList {
  const result: LabList = { entries: [], problems: [] }
  try {
    const dir = resolveInside(game, folder)
    if (!existsSync(dir)) return result
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
      const id = name.slice(0, -5)
      try {
        const raw: unknown = JSON.parse(readFileSync(labFile(game, id, true), 'utf8'))
        if (!isRecord(raw) || raw.version !== 1 || raw.id !== id) throw new Error('형식 버전이나 ID를 확인하세요.')
        result.entries.push({ ...readDraft(raw), version: 1, id })
      } catch (error) {
        result.problems.push(`${name} · ${message(error)}`)
      }
    }
    result.entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.id.localeCompare(b.id))
  } catch (error) {
    result.problems.push(message(error))
  }
  return result
}

export function labSave(game: string, draft: LabDraft): PlaySaveResult {
  try {
    const entry = readDraft(draft)
    const id = 'lab-' + sha256(entry.name + entry.savedAt).slice(0, 12)
    const dir = resolveInside(game, folder)
    mkdirSync(dir, { recursive: true })
    ensureIgnored(game)
    const file = labFile(game, id)
    const exists = existsSync(file)
    if (exists && !statSync(file).isFile()) throw new Error('같은 ID의 자유 실험 경로가 일반 파일이 아닙니다.')
    if (exists) return { ok: true, id }
    // Publish the complete JSON only if no other app instance has saved this ID.
    const temporary = join(dir, '.' + randomUUID() + '.tmp')
    try {
      writeJsonAtomic(temporary, { ...entry, version: 1, id }, false)
      try { linkSync(temporary, file) }
      catch (error) {
        if (!isRecord(error) || error.code !== 'EEXIST') throw error
        labFile(game, id, true)
      }
    } finally {
      rmSync(temporary, { force: true })
    }
    return { ok: true, id }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}

export async function labDelete(game: string, id: string, trash: (path: string) => Promise<void>): Promise<ActionResult> {
  try {
    await trash(labFile(game, id, true))
    return { ok: true }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}
