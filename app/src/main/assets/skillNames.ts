import { existsSync, lstatSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { SKILL_GAME_NAME, type SkillNameTable, type SkillNamesImportPreview, type SkillNamesImportResult, type SkillNamesImportSource, type SkillNamesRead } from '../../shared/skillNames'
import { isRecord, PLAY_ID } from '../../shared/validators'
import type { ActionResult } from '../../shared/types'
import { readJsonOptional, sha256, writeJsonAtomic } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

const TABLE = 'workbench-skills.json'
const IMPORTS = '.workbench/skill-name-imports.json'
const SKILL_PATH = /^res:\/\/assets\/skills\/([^/]+)\/skill\.json$/
const CONFLICT = '다른 곳에서 바뀌었습니다. 다시 읽은 뒤 누르세요.'
const pathFor = (id: string): string => `res://assets/skills/${id}/skill.json`
const messageFor = (error: unknown): string => error instanceof Error ? error.message : String(error)

function parseJson(bytes: string): unknown {
  try { return JSON.parse(bytes) } catch { throw new Error('JSON 형식이 올바르지 않습니다.') }
}

function skillExists(game: string, id: string): boolean {
  if (!PLAY_ID.test(id)) return false
  try {
    resolveInside(game, pathFor(id).slice(6), { mustBeFile: true })
    return true
  } catch { return false }
}

function readTable(game: string): SkillNamesRead & { raw: Record<string, unknown> | null; document?: Record<string, unknown> } {
  const result: SkillNamesRead = { table: { version: 1, skills: {} }, sha256: null, problems: [] }
  try {
    const file = resolveInside(game, TABLE, { label: '스킬 대응표' })
    if (!existsSync(file)) return { ...result, raw: {} }
    if (!lstatSync(file).isFile()) throw new Error('스킬 대응표가 일반 파일이 아닙니다.')
    const bytes = readFileSync(file)
    result.sha256 = sha256(bytes)
    const data = parseJson(bytes.toString('utf8'))
    if (!isRecord(data) || data.version !== 1 || !isRecord(data.skills)) {
      throw new Error('version이 1이고 skills가 객체여야 합니다.')
    }
    const skills: [string, SkillNameTable['skills'][string]][] = []
    for (const [name, entry] of Object.entries(data.skills)) {
      if (!SKILL_GAME_NAME.test(name)) result.problems.push(`${name}의 이름 형식이 올바르지 않습니다.`)
      else if (!isRecord(entry) || typeof entry.skill !== 'string' || entry.path !== pathFor(entry.skill)) {
        result.problems.push(`${name}의 스킬과 경로가 일치하지 않습니다.`)
      } else if (!skillExists(game, entry.skill)) result.problems.push(`${name}이 가리키는 스킬 ${entry.skill}이 없습니다.`)
      else skills.push([name, { skill: entry.skill, path: entry.path }])
    }
    const projectileEffects = isRecord(data.projectileEffects)
      ? Object.fromEntries(Object.entries(data.projectileEffects).flatMap(([id, value]) =>
        PLAY_ID.test(id) && typeof value === 'string' && PLAY_ID.test(value) ? [[id, value] as const] : []))
      : undefined
    return { ...result, table: { version: 1, skills: Object.fromEntries(skills), ...(projectileEffects && { projectileEffects }) },
      raw: data.skills, document: data }
  } catch (error) {
    return { ...result, raw: null, problems: [messageFor(error)] }
  }
}

export function readSkillNames(game: string, includeImports = false): SkillNamesRead {
  const { table, sha256, problems, raw } = readTable(game)
  const result = { table, sha256, problems }
  if (!includeImports || sha256 === null || !raw) return result
  const imports: SkillNamesImportSource[] = []
  try {
    const file = resolveInside(game, IMPORTS, { label: '스킬 이름 가져오기 기록' })
    for (const entry of readImportSources(file) ?? []) {
      const references = sourceReferences(game, entry.source).sort()
      if (references.length) imports.push({ ...entry, references })
    }
  } catch (error) { problems.push(messageFor(error)) }
  return { ...result, imports }
}

export function skillNamesForDeletion(game: string, id: string): string[] {
  const { raw } = readTable(game)
  return Object.entries(raw ?? {}).filter(([, entry]) => isRecord(entry) && entry.skill === id).map(([name]) => name)
}

function writeTable(game: string, expected: string | null, update: (skills: Map<string, unknown>, valid: SkillNameTable['skills']) => void): void {
  const current = readTable(game)
  if (current.sha256 !== expected) throw new Error(CONFLICT)
  if (!current.raw) throw new Error(`스킬 대응표를 쓸 수 없습니다. ${current.problems[0]}`)
  const skills = new Map(Object.entries(current.raw))
  update(skills, current.table.skills)
  writeJsonAtomic(resolveInside(game, TABLE, { label: '스킬 대응표' }), { ...current.document, version: 1, skills: Object.fromEntries(skills) }, false)
}

export function setSkillProjectileEffect(game: string, skill: string, effect: string | undefined): void {
  const current = readTable(game)
  if (!current.raw) throw new Error(`스킬 대응표를 쓸 수 없습니다. ${current.problems[0]}`)
  const raw = current.document?.projectileEffects
  if (raw !== undefined && !isRecord(raw)) throw new Error('스킬 대응표의 projectileEffects 형식을 확인하세요.')
  const projectileEffects = new Map(Object.entries(raw ?? {}))
  if (effect) projectileEffects.set(skill, effect)
  else if (!projectileEffects.delete(skill)) return
  writeJsonAtomic(resolveInside(game, TABLE, { label: '스킬 대응표' }), {
    ...current.document, version: 1, skills: current.raw, projectileEffects: Object.fromEntries(projectileEffects)
  }, false)
}

export function setSkillNames(game: string, skill: string, names: string[], expected: string | null): ActionResult {
  try {
    if (!skillExists(game, skill)) throw new Error('스킬 파일을 찾을 수 없습니다.')
    if (!Array.isArray(names) || names.some((name) => typeof name !== 'string' || !SKILL_GAME_NAME.test(name))) {
      throw new Error('이름은 영문 소문자로 시작하고 영문 소문자, 숫자, 밑줄을 써서 48자 이내로 적으세요.')
    }
    writeTable(game, expected, (skills, valid) => {
      for (const name of names) {
        if (skills.has(name) && !Object.hasOwn(valid, name)) throw new Error(`스킬 대응표에서 ${name} 항목을 먼저 고치세요.`)
      }
      for (const [name, entry] of Object.entries(valid)) {
        if (entry.skill === skill) skills.delete(name)
      }
      for (const name of names) skills.set(name, { skill, path: pathFor(skill) })
    })
    return { ok: true }
  } catch (error) { return { ok: false, message: messageFor(error) } }
}

export function previewSkillNamesImport(game: string, source: string): SkillNamesImportPreview {
  const preview: SkillNamesImportPreview = { skills: {}, problems: [] }
  try {
    const file = resolveInside(game, source, { label: '가져올 JSON 파일' })
    if (!source.toLowerCase().endsWith('.json')) throw new Error('JSON 파일을 고르세요.')
    if (!existsSync(file) || !lstatSync(file).isFile()) throw new Error('가져올 JSON 파일이 없습니다.')
    const data = parseJson(readFileSync(file, 'utf8'))
    if (!isRecord(data) || !isRecord(data.skills)) throw new Error('skills가 객체여야 합니다.')
    const entries = Object.entries(data.skills)
    const existing = readTable(game).raw ?? {}
    const skills: [string, SkillNameTable['skills'][string]][] = []
    for (const [name, path] of entries) {
      const id = typeof path === 'string' ? SKILL_PATH.exec(path)?.[1] : undefined
      let problem: string | undefined
      if (!SKILL_GAME_NAME.test(name)) problem = '이름 형식이 올바르지 않습니다.'
      else if (!id || !PLAY_ID.test(id) || path !== pathFor(id)) problem = '스킬 경로 형식이 올바르지 않습니다.'
      else if (!skillExists(game, id)) problem = `스킬 ${id}이 없습니다.`
      else if (Object.hasOwn(existing, name)) problem = '대응표에 이미 있는 이름입니다.'
      else skills.push([name, { skill: id, path: pathFor(id) }])
      if (problem) preview.problems.push(`가져오지 못함: ${name} — ${problem}`)
    }
    return { ...preview, skills: Object.fromEntries(skills), source: relative(game, file).split(sep).join('/'), count: entries.length }
  } catch (error) { return { ...preview, problems: [messageFor(error)] } }
}

type ImportSource = Pick<SkillNamesImportSource, 'source' | 'names'>

function readImportSources(file: string): ImportSource[] | undefined {
  const data = readJsonOptional(file)
  if (data === undefined) return undefined
  if (!Array.isArray(data) || !data.every((entry): entry is ImportSource =>
    isRecord(entry) && typeof entry.source === 'string' &&
    Array.isArray(entry.names) && entry.names.every((name) => typeof name === 'string' && SKILL_GAME_NAME.test(name)))) {
    throw new Error('스킬 이름 가져오기 기록의 형식이 올바르지 않습니다.')
  }
  return data
}

// Read comments and string literals as whole tokens so the key must appear in code.
const SKILL_SOURCE_TOKENS = /#[^\r\n]*|(\.\s*skills\b|\[\s*(?:"skills"|'skills')\s*\]|\bget\s*\(\s*(?:"skills"|'skills'))|("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*')/g

function readsSkillSource(script: string, source: string): boolean {
  let hasSource = false
  let hasSkills = false
  for (const [, key, literal] of script.matchAll(SKILL_SOURCE_TOKENS)) {
    if (key) hasSkills = true
    if (literal === '"res://' + source + '"' || literal === "'res://" + source + "'") hasSource = true
    if (hasSource && hasSkills) return true
  }
  return false
}

function sourceReferences(game: string, source: string, folder = game): string[] {
  const references: string[] = []
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory() && !entry.name.startsWith('.')) references.push(...sourceReferences(game, source, path))
    if (!entry.isFile() || !entry.name.endsWith('.gd')) continue
    const script = readFileSync(path, 'utf8')
    if (readsSkillSource(script, source)) {
      references.push(relative(game, path).split(sep).join('/'))
    }
  }
  return references
}

export function importSkillNames(game: string, source: string, expected: string | null): SkillNamesImportResult {
  try {
    if (readTable(game).sha256 !== expected) throw new Error(CONFLICT)
    const preview = previewSkillNamesImport(game, source)
    const entries = Object.entries(preview.skills)
    if (!preview.source || !entries.length) throw new Error(preview.problems[0] ?? '가져올 이름이 없습니다.')
    const normalized = preview.source
    const references = sourceReferences(game, normalized).sort()
    const file = resolveInside(game, IMPORTS, { label: '스킬 이름 가져오기 기록' })
    const before = readImportSources(file)
    const imports = new Map(before?.map((entry) => [entry.source, entry]))
    const names = [...new Set([...(imports.get(normalized)?.names ?? []), ...entries.map(([name]) => name)])]
    imports.set(normalized, { source: normalized, names })
    // Record the source before publishing the table, and restore the record if the table write fails.
    let recorded = false
    try {
      writeTable(game, expected, (skills) => {
        for (const [name, entry] of entries) skills.set(name, entry)
        writeJsonAtomic(file, [...imports.values()])
        recorded = true
      })
    } catch (error) {
      if (recorded && before) writeJsonAtomic(file, before)
      if (recorded && !before) rmSync(file, { force: true })
      throw error
    }
    return { ok: true, references }
  } catch (error) { return { ok: false, message: messageFor(error) } }
}
