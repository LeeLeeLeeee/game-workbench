import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { canonical, effectDefinition, effectLayers, effectPaletteProblems, parseEffect, parseSkill, preserveSkillSounds, PLAY_ID, skillDefinition, skillEffectIds, skillIssues, withEffectLayers, type EffectFile, type SkillFile } from '../../shared/playAssets'
import type { EffectEntry, PlayAssetList, PlaySaveResult, SheetImport, SkillEntry } from '../../shared/types'
import { readAixelManagement } from '../aixel/library'
import { readSettings, writeJsonAtomic } from '../workbench'
import { decodePng } from './checks'
import { listSounds } from './sounds'
import { getCharacter, readPalette } from './scan'
import { skillSoundIds } from '../../shared/skillFeedback'
import { within } from '../infra/pathGuard'
import { DISPLAY_EDGE } from '../../shared/display'
import { isRecord } from '../../shared/validators'
import { deliveryOf } from '../../shared/play/combatPrimitives'
import { deleteSkillPathLink } from './pathStore'
import { readSkillNames, setSkillProjectileEffect, skillNamesForDeletion } from './skillNames'

// <game>/assets/effects/<id>/effect.json (+ sheet.png) and <game>/assets/skills/<id>/skill.json.
// Every path is checked to stay a real folder inside the game (no symlink escapes); writes are atomic.

export type PlayKind = 'effects' | 'skills'
const FILE: Record<PlayKind, string> = { effects: 'effect.json', skills: 'skill.json' }
const PENDING = '.import-sheet.png'


/** `<game>/assets/<kind>`, created on demand; refuses a symlinked or escaping folder. */
export function playRoot(game: string, kind: PlayKind, create: boolean): string | null {
  const realGame = realpathSync(game)
  let dir = game
  for (const part of ['assets', kind]) {
    dir = join(dir, part)
    if (!existsSync(dir)) {
      if (!create) return null
      mkdirSync(dir)
    }
    const stat = lstatSync(dir)
    if (stat.isSymbolicLink() || !stat.isDirectory() || !within(realpathSync(dir), realGame)) throw new Error(`${relative(game, dir)}는 게임 안의 일반 폴더여야 합니다.`)
  }
  return dir
}

function entryDir(game: string, kind: PlayKind, id: string, create = false): string {
  if (!PLAY_ID.test(id)) throw new Error(`잘못된 ID입니다: ${id}`)
  const root = playRoot(game, kind, create)
  if (root === null) throw new Error(`${id}를 찾을 수 없습니다.`)
  const dir = join(root, id)
  if (existsSync(dir)) {
    const stat = lstatSync(dir)
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`${id} 폴더가 일반 폴더가 아닙니다.`)
  }
  return dir
}

function plainFile(file: string): boolean {
  if (!existsSync(file)) return false
  const stat = lstatSync(file)
  return stat.isFile() && !stat.isSymbolicLink()
}

function readJson(file: string): { value: unknown } | { problem: string } {
  if (!plainFile(file)) return { problem: '파일이 없습니다' }
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (error) {
    return { problem: `JSON을 읽을 수 없습니다: ${error instanceof Error ? error.message : String(error)}` }
  }
}

function ids(game: string, kind: PlayKind): string[] {
  const root = playRoot(game, kind, false)
  if (root === null) return []
  return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && PLAY_ID.test(entry.name)).map((entry) => entry.name).sort()
}

const dataUrl = (file: string): string => `data:image/png;base64,${readFileSync(file).toString('base64')}`

/** Sheet problems against the actual PNG: missing file, unreadable, or a size that does not match the frames. */
function sheetProblem(file: string, effect: EffectFile): string | null {
  const layers = effectLayers(effect).filter((layer) => layer.style === 'sheet')
  if (!layers.length) return null
  if (!plainFile(file)) return 'sheet.png가 없습니다. 프레임 시트를 가져오세요.'
  try {
    const png = decodePng(readFileSync(file))
    if (Math.max(png.width, png.height) > DISPLAY_EDGE && layers.some((layer) => layer.sheet.display === 'smooth')) {
      return `매끄러운 시트는 가로·세로 ${DISPLAY_EDGE}px 이하여야 합니다. 현재 ${png.width}×${png.height}px입니다.`
    }
    for (const layer of layers) {
      const { frameWidth: w, frameHeight: h, frameCount: n } = layer.sheet
      if (png.width !== w * n || png.height !== h) return `${layer.id}: sheet.png는 ${png.width}×${png.height}인데 프레임 정보는 ${w * n}×${h}(${w}×${h} × ${n})입니다.`
    }
  } catch {
    return 'sheet.png를 PNG로 읽을 수 없습니다.'
  }
  return null
}

export function readEffect(game: string, id: string): EffectEntry {
  const dir = entryDir(game, 'effects', id)
  const rel = relative(game, dir).split(sep).join('/')
  const base = { id, dir: rel, effect: null, sheetImage: null, aseprite: null, usedBy: [],
    ...(readAixelManagement(game, dir) ? { aixelManaged: true as const } : {}) }
  const read = readJson(join(dir, FILE.effects))
  if ('problem' in read) return { ...base, problem: read.problem }
  const parsed = parseEffect(read.value)
  if (!parsed.ok) return { ...base, problem: parsed.problems.join(' · ') }
  if (parsed.value.id !== id) return { ...base, problem: `파일의 id(${parsed.value.id})가 폴더 이름(${id})과 다릅니다.` }
  const sheet = join(dir, 'sheet.png')
  const problem = sheetProblem(sheet, parsed.value)
  return { ...base, effect: parsed.value, problem, sheetImage: parsed.value.style === 'sheet' && plainFile(sheet) ? dataUrl(sheet) : null,
    aseprite: plainFile(join(dir, 'sheet.aseprite')) ? `${rel}/sheet.aseprite` : null }
}

export function readSkill(game: string, id: string): SkillEntry {
  const dir = entryDir(game, 'skills', id)
  const base = { id, dir: relative(game, dir).split(sep).join('/'), skill: null, missing: [] }
  const read = readJson(join(dir, FILE.skills))
  if ('problem' in read) return { ...base, problem: read.problem }
  const parsed = parseSkill(read.value)
  if (!parsed.ok) return { ...base, problem: parsed.problems.join(' · ') }
  if (parsed.value.id !== id) return { ...base, problem: `파일의 id(${parsed.value.id})가 폴더 이름(${id})과 다릅니다.` }
  return { ...base, skill: parsed.value, problem: null }
}

function hasCurrentEffectBake(game: string, entry: EffectEntry): boolean {
  if (!entry.effect || entry.problem) return false
  const dir = join(game, entry.dir)
  try {
    const pointer = readJson(join(dir, 'baked', 'latest.json'))
    if ('problem' in pointer || !isRecord(pointer.value)) return false
    const { sourceHash, effectFileHash, sheetFileHash, visible } = pointer.value
    if (typeof sourceHash !== 'string' || !/^[0-9a-f]{64}$/.test(sourceHash) || visible === false) return false
    const hash = (name: string) => createHash('sha256').update(readFileSync(join(dir, name))).digest('hex')
    if (hash(FILE.effects) !== effectFileHash || (sheetFileHash != null && hash('sheet.png') !== sheetFileHash)) return false
    const baked = join(dir, 'baked', sourceHash)
    const manifest = readJson(join(baked, 'manifest.json'))
    return 'value' in manifest && isRecord(manifest.value) && manifest.value.effectId === entry.id &&
      manifest.value.sourceHash === sourceHash && Array.isArray(manifest.value.layers) && manifest.value.layers.some(layer =>
        isRecord(layer) && typeof layer.id === 'string' && PLAY_ID.test(layer.id) &&
        plainFile(join(baked, `${layer.id}.png`)) && plainFile(join(baked, `${layer.id}.tres`)))
  } catch {
    return false
  }
}

export function hasSavedSkill(game: string): boolean {
  return ids(game, 'skills').some((id) => readSkill(game, id).skill !== null)
}

/** One broken file is listed with its problem; it never empties the list or gets rewritten. */
export function listPlayAssets(game: string): PlayAssetList {
  const effects = ids(game, 'effects').map((id) => {
    const entry = readEffect(game, id)
    return { ...entry, baked: hasCurrentEffectBake(game, entry) }
  })
  const names = new Map<string, string[]>()
  for (const [name, entry] of Object.entries(readSkillNames(game).table.skills)) {
    const list = names.get(entry.skill)
    if (list) list.push(name)
    else names.set(entry.skill, [name])
  }
  const skills = ids(game, 'skills').map((id) => ({ ...readSkill(game, id), gameNames: names.get(id) ?? [] }))
  const sounds = listSounds(game)
  const knownSounds = new Set(sounds.filter((entry) => entry.sound && !entry.problem).map((entry) => entry.id))
  const known = new Set(effects.map((entry) => entry.id))
  for (const skill of skills) {
    if (!skill.skill) continue
    skill.missingSounds = skillSoundIds(skill.skill).filter((id) => !knownSounds.has(id))
    const refs = skillEffectIds(skill.skill)
    skill.missing = refs.filter((effect) => !known.has(effect))
    for (const effect of effects) if (refs.includes(effect.id)) effect.usedBy.push({ id: skill.id, name: skill.skill.name })
  }
  return { effects, skills, ...(sounds.length ? { sounds } : {}) }
}

function freshId(game: string, kind: PlayKind, prefix: string): string {
  const taken = new Set(ids(game, kind))
  const root = playRoot(game, kind, true)
  for (let n = 1; n < 10000; n++) {
    const id = `${prefix}-${n}`
    if (taken.has(id) || (root !== null && existsSync(join(root, id)))) continue
    return id
  }
  throw new Error('새 ID를 만들 수 없습니다.')
}

/** Creates the folder exclusively (mkdir fails if another process took the ID first). */
function claim(game: string, kind: PlayKind, prefix: string): { id: string; dir: string } {
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = freshId(game, kind, prefix)
    const dir = entryDir(game, kind, id, true)
    try {
      mkdirSync(dir)
      return { id, dir }
    } catch {
      // taken meanwhile: try the next number
    }
  }
  throw new Error('새 ID를 만들 수 없습니다.')
}

const fail = (error: unknown): PlaySaveResult => ({ ok: false, message: error instanceof Error ? error.message : String(error) })

function gameColorProblems(game: string, effect: EffectFile): string[] {
  if (!effectLayers(effect).some((layer) => layer.colorRamp?.some(({ color }) => typeof color !== 'string' && color.palette === 'game'))) return []
  const { palette } = readPalette(game, readSettings(game).palette)
  return effectPaletteProblems(effect, { game: palette ?? [] })
}

export function createEffect(game: string, draft: EffectFile): PlaySaveResult {
  try {
    const parsed = parseEffect({ ...draft, id: 'new' })
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const next = withEffectLayers(parsed.value, [...effectLayers(parsed.value)])
    const colorProblems = gameColorProblems(game, next)
    if (colorProblems.length) return { ok: false, message: colorProblems.join(' · ') }
    // The app creates a sheet placeholder before the user selects a PNG.
    if (draft.version === 2 && next.style === 'sheet') return { ok: false, message: '앱에서 프레임 이미지 이펙트를 만든 뒤 시트를 가져오세요.' }
    const { id, dir } = claim(game, 'effects', next.style)
    try {
      writeJsonAtomic(join(dir, FILE.effects), effectDefinition({ ...next, id }))
    } catch (error) {
      rmSync(dir, { recursive: true })
      throw error
    }
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

/** Publish the complete sheet as one directory so observers never see a definition without its pixels. */
export function publishPathEffect(game: string, draft: EffectFile, png: Buffer): PlaySaveResult {
  try {
    const id = 'slash-' + randomUUID()
    const parsed = parseEffect({ ...effectDefinition(draft), id })
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const root = playRoot(game, 'effects', true)!
    const temp = mkdtempSync(join(root, '.path-effect-'))
    try {
      writeFileSync(join(temp, 'sheet.png'), png)
      writeJsonAtomic(join(temp, FILE.effects), effectDefinition(parsed.value))
      chmodSync(temp, 0o777 & ~process.umask())
      renameSync(temp, join(root, id))
    } finally { rmSync(temp, { recursive: true, force: true }) }
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

/**
 * Saves an existing effect. `useImported` moves the sheet picked with importEffectSheet into place first; the PNG
 * must match the frame fields before anything is written.
 */
export function saveEffect(game: string, effect: EffectFile, useImported: boolean): PlaySaveResult {
  try {
    const dir = entryDir(game, 'effects', effect.id)
    const file = join(dir, FILE.effects)
    const previous = readJson(file)
    if ('problem' in previous) return { ok: false, message: previous.problem }
    const saved = parseEffect(previous.value)
    if (!saved.ok) return { ok: false, message: saved.problems.join(' · ') }
    if (saved.value.version === 1 || effect.version !== 2) return { ok: false, message: '옛 형식 이펙트는 복제본에서 고칠 수 있습니다.' }
    const parsed = parseEffect({ ...effect, pathSource: effect.pathSource ?? saved.value.pathSource })
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const colorProblems = gameColorProblems(game, parsed.value)
    if (colorProblems.length) return { ok: false, message: colorProblems.join(' · ') }
    const pending = join(dir, PENDING)
    const sheet = useImported ? pending : join(dir, 'sheet.png')
    if (useImported && !plainFile(pending)) return { ok: false, message: '가져온 시트를 찾을 수 없습니다. 다시 가져오세요.' }
    const problem = sheetProblem(sheet, parsed.value)
    if (problem) return { ok: false, message: problem }
    if (useImported) renameSync(pending, join(dir, 'sheet.png'))
    if (!sameEffect(saved.value, parsed.value)) writeJsonAtomic(file, effectDefinition(parsed.value))
    return { ok: true, id: effect.id }
  } catch (error) { return fail(error) }
}

/** Suggest evenly spaced frames when each has its own run of nontransparent columns. */
function sheetFrameCount(png: ReturnType<typeof decodePng>): number | undefined {
  const runs: { first: number; last: number }[] = []
  let start = -1
  for (let x = 0; x <= png.width; x++) {
    let visible = false
    if (x < png.width) {
      for (let y = 0; y < png.height; y++) {
        if (png.data[(y * png.width + x) * 4 + 3] === 0) continue
        visible = true
        break
      }
    }
    if (visible && start === -1) start = x
    if (!visible && start !== -1) {
      runs.push({ first: start, last: x - 1 })
      if (runs.length > 64) return undefined
      start = -1
    }
  }
  const width = png.width / runs.length
  if (runs.length < 2 || !Number.isInteger(width)) return undefined
  return runs.every(({ first, last }, index) => first >= index * width && last < (index + 1) * width)
    ? runs.length : undefined
}

/** Copies a PNG picked by the user into the effect folder as a pending sheet; the source file is never changed. */
export function importEffectSheet(game: string, id: string, source: string): SheetImport {
  try {
    const dir = entryDir(game, 'effects', id)
    if (readEffect(game, id).effect?.version !== 2) return { ok: false, message: '옛 형식 이펙트는 복제본에서 시트를 가져올 수 있습니다.' }
    const bytes = readFileSync(source)
    const png = decodePng(bytes)
    const tmp = join(dir, `${PENDING}.${process.pid}.tmp`)
    copyFileSync(source, tmp)
    renameSync(tmp, join(dir, PENDING))
    return { ok: true, width: png.width, height: png.height, frameCount: sheetFrameCount(png), image: `data:image/png;base64,${bytes.toString('base64')}` }
  } catch (error) {
    return { ok: false, message: `PNG를 가져올 수 없습니다: ${error instanceof Error ? error.message : String(error)}` }
  }
}

export function duplicateEffect(game: string, id: string): PlaySaveResult {
  try {
    const source = readEffect(game, id)
    if (!source.effect) return { ok: false, message: `${id}를 읽을 수 없어 복제하지 않았습니다: ${source.problem ?? ''}` }
    const { id: copy, dir } = claim(game, 'effects', source.effect.style)
    const from = entryDir(game, 'effects', id)
    for (const file of ['sheet.png', 'sheet.aseprite']) if (plainFile(join(from, file))) copyFileSync(join(from, file), join(dir, file))
    const effect = withEffectLayers({ ...source.effect, id: copy, name: [...`${source.effect.name} 복사`].slice(0, 40).join('') }, [...effectLayers(source.effect)])
    writeJsonAtomic(join(dir, FILE.effects), effectDefinition(effect))
    return { ok: true, id: copy }
  } catch (error) { return fail(error) }
}

/** Refuses while a skill references the effect, naming those skills. */
export function deleteEffect(game: string, id: string): PlaySaveResult {
  try {
    const list = listPlayAssets(game)
    const users = list.skills.filter((entry) => entry.skill && skillEffectIds(entry.skill).includes(id))
    if (users.length) return { ok: false, message: `이 이펙트를 쓰는 스킬이 있어 지울 수 없습니다: ${users.map((skill) => skill.skill?.name ?? skill.id).join(', ')}` }
    rmSync(entryDir(game, 'effects', id), { recursive: true })
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

export function createSkill(game: string, draft: SkillFile): PlaySaveResult {
  try {
    if (draft.version !== 2) return { ok: false, message: '공격 방식을 선택한 뒤 v2로 저장하세요.' }
    const { id, dir } = claim(game, 'skills', 'skill')
    const parsed = parseSkill({ ...draft, id })
    if (!parsed.ok) { rmSync(dir, { recursive: true }); return { ok: false, message: parsed.problems.join(' · ') } }
    const problems = validateSkillReferences(game, parsed.value)
    if (problems.length) { rmSync(dir, { recursive: true }); return { ok: false, message: problems.join(' · ') } }
    writeJsonAtomic(join(dir, FILE.skills), skillDefinition(parsed.value))
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

export function saveSkill(game: string, skill: SkillFile): PlaySaveResult {
  try {
    if (skill.version !== 2) return { ok: false, message: '공격 방식을 선택한 뒤 v2로 저장하세요.' }
    const dir = entryDir(game, 'skills', skill.id)
    if (!plainFile(join(dir, FILE.skills))) return { ok: false, message: `${skill.id} 스킬 파일이 없습니다. 목록을 새로 고치세요.` }
    const file = join(dir, FILE.skills)
    const previous = readSkill(game, skill.id).skill
    const parsed = parseSkill(previous ? preserveSkillSounds(skill, previous) : skill)
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const problems = validateSkillReferences(game, parsed.value)
    if (problems.length) return { ok: false, message: problems.join(' · ') }
    const mappedBody = readSkillNames(game).table.projectileEffects?.[skill.id]
    const previousBody = previous ? deliveryOf(previous)?.bodyEffect : undefined
    const body = deliveryOf(parsed.value)?.bodyEffect
    const baked = body && body !== mappedBody && hasCurrentEffectBake(game, readEffect(game, body))
    if (body && body !== previousBody && body !== mappedBody && !baked) {
      return { ok: false, message: '날아가는 그림으로 쓸 이펙트를 먼저 구우세요.' }
    }
    const nextBody = baked || body === mappedBody ? body : undefined
    const before = nextBody !== mappedBody ? readJson(file) : null
    if (before && 'problem' in before) return { ok: false, message: before.problem }
    writeJsonAtomic(file, skillDefinition(parsed.value))
    if (before) {
      try {
        setSkillProjectileEffect(game, skill.id, nextBody)
      } catch (error) {
        writeJsonAtomic(file, before.value)
        throw error
      }
    }
    return { ok: true, id: skill.id }
  } catch (error) { return fail(error) }
}

function validateSkillReferences(game: string, skill: SkillFile): string[] {
  const motion = getCharacter(game, skill.character)?.motions.find((m) => m.name === skill.motion)
  if (!motion) return ['등록한 캐릭터와 동작을 선택하세요.']
  const effects = new Map(skillEffectIds(skill).flatMap((id) => {
    const effect = readEffect(game, id).effect
    return effect ? [[id, effect] as const] : []
  }))
  const sounds = new Set(listSounds(game).filter((entry) => entry.sound && !entry.problem).map((entry) => entry.id))
  return [...skillIssues(skill, motion.sheet.frameCount, effects),
    ...skillSoundIds(skill).filter((id) => !sounds.has(id)).map((id) => `소리 파일이 없습니다: ${id}`)]
}

export function deleteSkill(game: string, id: string, checkOnly = false): PlaySaveResult {
  try {
    const dir = entryDir(game, 'skills', id)
    if (!lstatSync(dir).isDirectory()) throw new Error(`${id} 폴더가 일반 폴더가 아닙니다.`)
    const names = skillNamesForDeletion(game, id)
    if (names.length) throw new Error(`게임에서 ${names.join(', ')}로 부르는 스킬입니다. 이름을 먼저 빼세요.`)
    if (checkOnly) return { ok: true, id }
    deleteSkillPathLink(game, id)
    if (readSkillNames(game).table.projectileEffects?.[id]) setSkillProjectileEffect(game, id, undefined)
    rmSync(dir, { recursive: true })
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

/** Effect definitions differ from the asset file (canonical JSON). */
export function sameEffect(a: EffectFile, b: EffectFile): boolean {
  return canonical(effectDefinition(a)) === canonical(effectDefinition(b))
}
