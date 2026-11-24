import { createHash, randomUUID } from 'node:crypto'
import { existsSync, linkSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { getCharacter } from '../assets/scan'
import { PLAY_ID } from '../../shared/playAssets'
import type { ActionResult } from '../../shared/types'
import { playRoot } from '../assets/playAssets'
import { parseSkillCases } from './combatCases'

export function skillChecksDir(gamePath: string, skillId: string): string | null {
  if (typeof skillId !== 'string' || !PLAY_ID.test(skillId)) return null
  const root = playRoot(gamePath, 'skills', false)
  if (!root) return null
  const dir = join(root, skillId)
  if (!existsSync(dir)) return null
  if (!lstatSync(dir).isDirectory()) throw new Error('스킬 폴더가 일반 폴더가 아닙니다.')
  return dir
}

export function saveSkillChecks(gamePath: string, skillId: string, checks: unknown): ActionResult {
  try {
    writeSkillChecks(gamePath, skillId, checks)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export class CheckConflict extends Error {}

export function writeSkillChecks(gamePath: string, skillId: string, checks: unknown, baseSha256?: string) {
  let temp: string | undefined
  try {
    const data = parseSkillCases(checks)
    const dir = skillChecksDir(gamePath, skillId)
    if (!dir) throw new Error('저장된 스킬을 찾을 수 없습니다.')
    const skill = join(dir, 'skill.json')
    if (!existsSync(skill) || !lstatSync(skill).isFile()) throw new Error('저장된 스킬을 찾을 수 없습니다.')
    for (const name of new Set(data.cases.map((row) => row.targetAsset))) {
      const target = getCharacter(gamePath, name)
      if (!target || (target.kind ?? 'character') !== 'character') throw new Error(`피격자 에셋 ${name}을 찾을 수 없습니다.`)
      const bad = target.motions.find((motion) => motion.hurtboxProblem)
      if (bad) throw new Error(`${name} · ${bad.name} · ${bad.hurtboxProblem}`)
    }
    const output = join(dir, 'checks.json')
    const existing = existsSync(output)
    const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
    if (existing) {
      if (!lstatSync(output).isFile()) throw new Error('검사 파일은 일반 파일이어야 합니다.')
      if (!baseSha256) throw new CheckConflict('이 스킬에 저장한 검사 배치가 이미 있습니다.')
      if (sha(output) !== baseSha256) throw new CheckConflict('검사 배치가 바뀌었습니다. 다시 읽어 주세요.')
    } else if (baseSha256 && sha(skill) !== baseSha256) {
      throw new CheckConflict('스킬 또는 검사 배치가 바뀌었습니다. 다시 읽어 주세요.')
    }
    temp = join(dir, `.checks-${randomUUID()}.json`)
    const bytes = JSON.stringify(data, null, 2) + '\n'
    writeFileSync(temp, bytes, { flag: 'wx' })
    if (existing) renameSync(temp, output)
    else linkSync(temp, output)
    return { path: relative(gamePath, output), sha256: createHash('sha256').update(bytes).digest('hex'), caseIds: data.cases.map((row) => row.id) }
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST') throw new CheckConflict('이 스킬에 저장한 검사 배치가 이미 있습니다.')
    throw error
  } finally {
    if (temp) rmSync(temp, { force: true })
  }
}
