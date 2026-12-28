import { firstStrikeBox } from '../../shared/strikePicture'
import { removedMotions, restoreRemovedMotion } from './removedMotion'
import { characterSettingsOf, saveCharacterSettings } from '../characterSettings'
import { registeredDirectory } from './registeredDirectory'
import { SKILL_KEYS, type SkillKey } from '../../shared/characterSettings'
import { skillKeys } from '../../shared/characterStage'
import { weaponArms } from '../weapons'
import { saveTiming } from './timing'
import { readImportedEffectSets } from './aixelEffectSetStore'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { defaultHitFrame, effectDefinition, effectLayers, effectPaletteProblems, findSkillMotion, newSkill, parseEffect, parseSkill, preserveSkillSounds, PLAY_ID, skillDefinition, skillEffectIds, skillIssues, withEffectLayers, type EffectFile, type MotionTiming, type RoomAttackMotion, type RoomPlayerAttackStatus, type SheetSpec, type SkillFile } from '../../shared/playAssets'
import { DEFAULT_SCENE, type CombatView } from '../../shared/play/types'
import { arenaRules, hurtMiddle } from '../../shared/arenaCombat'
import type { ActionResult, EffectEntry, PlayAssetList, PlaySaveResult, SkillEntry } from '../../shared/types'
import { readAixelManagement } from '../aixel/library'
import { readSettings, writeJsonAtomic } from '../workbench'
import { boxForBody, paintedBounds, paintedReach, startShot, withNewBox } from '../../shared/skillStage'
import { decodePng } from './checks'
import { listSounds } from './sounds'
import { getCharacter, listCharacters, readPalette } from './scan'
import { skillSoundIds } from '../../shared/skillFeedback'
import { within } from '../infra/pathGuard'
import { DISPLAY_EDGE } from '../../shared/display'
import { isRecord } from '../../shared/validators'
import { isDirectionId } from '../../shared/animation'
import { deliveryOf } from '../../shared/play/combatPrimitives'
import { deleteSkillPathLink } from './pathStore'
import { readSkillNames, setSkillProjectileEffect, skillNamesForDeletion } from './skillNames'
import { readStatuses, writeStatuses } from './statuses'
import { resolveStatus, type NamedStatus, type StatusesView } from '../../shared/status/status'
import { findNamedMotion, MOTION_NAME_LABEL, MOTION_USES, normalizeMotionName, type MotionNameRules, type MotionNameRulesResult } from '../../shared/motionUse'

// <game>/assets/effects/<id>/effect.json (+ sheet.png) and <game>/assets/skills/<id>/skill.json.
// Every path is checked to stay a real folder inside the game (no symlink escapes); writes are atomic.

export type PlayKind = 'effects' | 'skills'
const FILE: Record<PlayKind, string> = { effects: 'effect.json', skills: 'skill.json' }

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

/** Compares one PNG against the frame definitions that use it. */
function sheetProblem(file: string, name: SheetSpec['file'], sheets: SheetSpec[]): string | null {
  if ((name !== 'sheet.png' && !lstatSync(join(file, '..'), { throwIfNoEntry: false })?.isDirectory()) || !plainFile(file)) {
    return name === 'sheet.png' ? 'sheet.png가 없습니다. 프레임 시트를 가져오세요.' : `${name}이 없습니다.`
  }
  try {
    const png = decodePng(readFileSync(file))
    if (name !== 'sheet.png' && png.width > 16384) return `${name}은 가로 16384px 이하여야 합니다.`
    if (Math.max(png.width, png.height) > DISPLAY_EDGE && sheets.some((sheet) => sheet.display === 'smooth')) {
      return `매끄러운 시트는 가로·세로 ${DISPLAY_EDGE}px 이하여야 합니다. 현재 ${png.width}×${png.height}px입니다.`
    }
    for (const { frameWidth: w, frameHeight: h, frameCount: n } of sheets) {
      if (png.width !== w * n || png.height !== h) return `${name}은 ${png.width}×${png.height}인데 프레임 정보는 ${w * n}×${h}(${w}×${h} × ${n})입니다.`
    }
  } catch {
    return `${name}을 PNG로 읽을 수 없습니다.`
  }
  return null
}

function effectSheets(effect: EffectFile) {
  const sheets = new Map<SheetSpec['file'], SheetSpec[]>()
  for (const layer of effectLayers(effect)) {
    if (layer.style !== 'sheet') continue
    const group = sheets.get(layer.sheet.file)
    if (group) group.push(layer.sheet)
    else sheets.set(layer.sheet.file, [layer.sheet])
  }
  return sheets
}

/** 「aixel에서 열기」: the aixel ID of an aixel-managed effect, else null. */
export function effectAixelId(game: string, id: string): string | null {
  return readAixelManagement(game, entryDir(game, 'effects', id))?.assetId ?? null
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
  const layerImages: Record<string, string> = {}
  const layerImageHashes: Record<string, string> = {}
  const problems: string[] = []
  const sheets = effectSheets(parsed.value)
  for (const [name, specs] of sheets) {
    const file = join(dir, name)
    const problem = sheetProblem(file, name, specs)
    if (problem) problems.push(problem)
    else if (name !== 'sheet.png') {
      const png = readFileSync(file)
      layerImages[name] = `data:image/png;base64,${png.toString('base64')}`
      layerImageHashes[name] = createHash('sha256').update(png).digest('hex')
    }
  }
  return { ...base, effect: parsed.value, problem: problems.join(' · ') || null,
    ...([...sheets.keys()].some(name => name !== 'sheet.png') && { layerImages, layerImageHashes }), sheetImage: sheets.has('sheet.png') && plainFile(sheet) ? dataUrl(sheet) : null,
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
    const layers = [...effectSheets(entry.effect).keys()].filter(name => name !== 'sheet.png')
    const layerHashes = pointer.value.layerFileHashes
    if (layers.length || layerHashes !== undefined) {
      if (!isRecord(layerHashes) || Object.keys(layerHashes).length !== layers.length ||
        layers.some(name => !Object.hasOwn(layerHashes, name) || layerHashes[name] !== hash(name))) return false
    }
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

export const listSkills = (game: string): SkillEntry[] => ids(game, 'skills').map((id) => readSkill(game, id))

export function hasSavedSkill(game: string): boolean {
  return ids(game, 'skills').some((id) => readSkill(game, id).skill !== null)
}

export function listEffects(game: string) {
  return ids(game, 'effects').map((id) => {
    const entry = readEffect(game, id)
    return { ...entry, baked: hasCurrentEffectBake(game, entry) }
  })
}

export function skillEntries(game: string): SkillEntry[] {
  const names = new Map<string, string[]>()
  for (const [name, entry] of Object.entries(readSkillNames(game).table.skills)) {
    const list = names.get(entry.skill)
    if (list) list.push(name)
    else names.set(entry.skill, [name])
  }
  return ids(game, 'skills').map((id) => ({ ...readSkill(game, id), gameNames: names.get(id) ?? [] }))
}

function attackPicture(rows: Record<string, unknown>, name: string) {
  // Keep the runtime's order: direct timing first, then the first directional timing in asset.json.
  return attackTimingLength(rows[name]) > 0 ? name : Object.keys(rows).find(key => {
    const row = rows[key]
    return isRecord(row) && row.of === name && isDirectionId(row.dir) && attackTimingLength(row) > 0
  })
}

/** Why the game passes over an attack (side_fight.gd _has_attack_motion), without decoding its PNG. Reads the layout once.
 * 'cuts': the motion is there, but it ends before the hit or its layout is incomplete. */
function attackProblems(game: string, character: string) {
  let dir = '', rows: Record<string, unknown> = {}
  try {
    dir = registeredDirectory(game, character)
    const asset = readJson(join(dir, 'asset.json'))
    if ('value' in asset && isRecord(asset.value) && isRecord(asset.value.motions)) rows = asset.value.motions
  } catch { /* A folder that cannot be read has no playable motions. */ }
  const files = new Map<string, boolean>()
  const drawn = (picture: string) => {
    const known = files.get(picture)
    if (known !== undefined) return known
    const found = statSync(join(dir, picture + '.png'), { throwIfNoEntry: false })?.isFile() ?? false
    files.set(picture, found)
    return found
  }
  return ({ motion, activeEnd }: SkillFile): 'motion' | 'png' | 'cuts' | undefined => {
    const picture = motion ? attackPicture(rows, motion) : undefined
    if (!picture || /[\\/\0]/.test(picture)) return 'motion'
    if (!drawn(picture)) return 'png'
    const row = rows[picture]
    const whole = isRecord(row) && [row.frameWidth, row.frameHeight, row.frameCount]
      .every(value => typeof value === 'number' && Number.isInteger(value) && value > 0)
    return whole && Number(row.frameCount) > activeEnd && attackTimingLength(row) > activeEnd ? undefined : 'cuts'
  }
}

/** This character's skills the game can use now, for the attack it gives Z by itself. */
export function readyEntries(game: string, character: string, entries: SkillEntry[]): SkillEntry[] {
  const problem = attackProblems(game, character)
  return entries.filter(({ skill }) => skill?.character === character && !problem(skill))
}

export function repairSkillMotion(game: string, id: string, character: string, motion: string, action: 'restore' | 'unbind' | 'rebind', expected?: SkillKey[]): ActionResult {
  try {
    const entries = skillEntries(game)
    const skill = entries.find(row => row.id === id)?.skill
    if (!skill || !motion || character !== skill.character || (action !== 'rebind' && motion !== skill.motion))
      return { ok: false, message: '스킬이 바뀌었습니다. 다시 열어 주세요.' }
    if (action === 'restore') {
      restoreRemovedMotion(game, character, motion)
      return { ok: true }
    }
    const settings = characterSettingsOf(game)[character] ?? {}
    // Without keys of its own the game already gives Z to the next attack: writing an empty list would take that away.
    const stale = { ok: false as const, message: '키 설정이 바뀌었습니다. 캐릭터에서 확인하세요.' }
    if (!settings.keys || (expected !== undefined && (!Array.isArray(expected) || !expected.length || !expected.every(key => SKILL_KEYS.includes(key))))) return stale
    const keys = { ...settings.keys }
    if (action === 'rebind') {
      if (!expected || expected.some(key => keys[key])) return stale
      for (const key of expected) keys[key] = id
      return saveCharacterSettings(game, character, { ...settings, keys })
    }
    const problem = attackProblems(game, character)(skill)
    if (action !== 'unbind' || !problem || problem === 'cuts')
      return { ok: false, message: '동작을 다시 확인하세요.' }
    const bound = skillKeys(entries, character, keys).get(id)
    if (!bound?.length) return { ok: false, message: '이미 키에서 빠졌습니다.' }
    if (expected ? bound.join() !== expected.join() : !removedMotions(game, character, [motion]).has(motion)) return stale
    for (const key of bound) delete keys[key]
    return saveCharacterSettings(game, character, { ...settings, keys })
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}

/** Settings can outlive a deleted character: nobody can fix its keys, and no game uses them. */
function characterExists(game: string, character: string): boolean {
  try { return existsSync(registeredDirectory(game, character)) } catch { return false }
}

/** One broken file is listed with its problem; it never empties the list or gets rewritten. */
export function listPlayAssets(game: string): PlayAssetList {
  const effects = listEffects(game)
  const named = readStatuses(game).statuses
  const skills = skillEntries(game)
  const sounds = listSounds(game)
  const knownSounds = new Set(sounds.filter((entry) => entry.sound && !entry.problem).map((entry) => entry.id))
  const known = new Set(effects.map((entry) => entry.id))
  const settings = new Map(Object.entries(characterSettingsOf(game)))
  const armed = new Set(Object.values(weaponArms(game).weapons).map((arms) => arms.skill))
  const bindings = new Map<string, ReturnType<typeof skillKeys>>()
  const missingSkillKeys: NonNullable<PlayAssetList['missingSkillKeys']> = []
  for (const [character, config] of settings) {
    if (!config.keys) continue
    const assigned = skillKeys(skills, character, config.keys)
    bindings.set(character, assigned)
    if (!characterExists(game, character)) continue
    for (const [id, keys] of assigned) {
      // A file that cannot be read says so in the list; the skill is not gone.
      if (!skills.some(row => row.id === id && (!row.skill || row.skill.character === character))) missingSkillKeys.push({ character, id, keys })
    }
  }
  for (const character of new Set(skills.flatMap(row => row.skill ? [row.skill.character] : []))) {
    const own = skills.filter(row => row.skill?.character === character)
    const names = own.flatMap(row => row.skill?.motion ? [row.skill.motion] : [])
    const problemOf = attackProblems(game, character)
    const config = settings.get(character)
    const assigned = bindings.get(character)
    let removed: ReturnType<typeof removedMotions> | undefined
    try { removed = removedMotions(game, character, names) }
    catch { /* A broken or inaccessible import history must not hide the other skills. */ }
    for (const row of own) {
      const issue = row.skill && problemOf(row.skill)
      if (!issue) continue
      row.unavailableMotion = true
      const motion = row.skill?.motion
      if (!motion || issue === 'cuts') continue
      if (removed?.has(motion)) row.removedMotion = true
      if (config?.attacks?.some(a => a.skill === row.id) || config?.phases?.some(p => p.attacks.some(a => a.skill === row.id))) row.enemyUse = true
      if (row.removedMotion || assigned?.has(row.id) || config?.auto === row.id || armed.has(row.id) || row.enemyUse) row.motionIssue = issue
    }
    if (!assigned) bindings.set(character, skillKeys(own, character, undefined))
  }
  for (const skill of skills) {
    if (!skill.skill) continue
    const { character } = skill.skill
    const keys = bindings.get(character)?.get(skill.id)
    if (keys) skill.playerKeys = keys
    const use = [...(settings.get(character)?.auto === skill.id ? ['auto' as const] : []), ...(armed.has(skill.id) ? ['weapon' as const] : [])]
    if (use.length) skill.playerUse = use
    skill.missingSounds = skillSoundIds(skill.skill).filter((id) => !knownSounds.has(id))
    const refs = usedEffectIds(skill.skill, named)
    skill.missing = refs.filter((effect) => !known.has(effect))
    for (const effect of effects) if (refs.includes(effect.id)) effect.usedBy.push({ id: skill.id, name: skill.skill.name })
  }
  const effectSets = readImportedEffectSets(game).map(({ id, name, phases }) => ({ id, name, phases }))
  return { effects, skills, ...(missingSkillKeys.length ? { missingSkillKeys } : {}), ...(sounds.length ? { sounds } : {}), ...(effectSets.length ? { effectSets } : {}) }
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
    } catch (error) {
      // taken meanwhile: try the next number
      if (!isRecord(error) || error.code !== 'EEXIST') throw error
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

/** Refuses while a skill references the effect, naming those skills. */
export function deleteEffect(game: string, id: string): PlaySaveResult {
  try {
    const list = listPlayAssets(game)
    const users = list.skills.filter((entry) => entry.skill && skillEffectIds(entry.skill).includes(id))
    const held = Object.values(readStatuses(game).statuses).filter((status) => status.effect?.id === id)
    if (held.length) return { ok: false, message: `이 이펙트를 쓰는 상태가 있어 지울 수 없습니다: ${held.map(({ name }) => name).join(', ')}` }
    if (users.length) return { ok: false, message: `이 이펙트를 쓰는 스킬이 있어 지울 수 없습니다: ${users.map((skill) => skill.skill?.name ?? skill.id).join(', ')}` }
    rmSync(entryDir(game, 'effects', id), { recursive: true })
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

function usedEffectIds(skill: SkillFile, named: Readonly<Record<string, NamedStatus>>): string[] {
  const id = resolveStatus(skill, named)?.effect?.id
  return [...new Set([...skillEffectIds(skill), ...(id ? [id] : [])])]
}

function roomAttackSkills(game: string): SkillFile[] {
  return ids(game, 'skills').flatMap((id) => readSkill(game, id).skill ?? [])
}

export function readMotionNameRules(file: string): MotionNameRulesResult {
  const loaded = readJson(file)
  if ('problem' in loaded) {
    return { error: loaded.problem === '파일이 없습니다' ? '동작 이름 규칙 파일이 없습니다.' : '동작 이름 규칙 파일을 JSON으로 읽을 수 없습니다.' }
  }
  if (!isRecord(loaded.value)) return { error: '동작 이름 규칙 파일은 이름 목록을 담은 객체여야 합니다.' }
  const rules: Record<keyof MotionNameRules, string[]> = { idle: [], walk: [], attack: [], shoot: [], hurt: [], die: [] }
  for (const kind of [...MOTION_USES, 'shoot', 'hurt', 'die'] as const) {
    const names = loaded.value[kind]
    if (!Array.isArray(names) || names.length === 0 ||
      !names.every((name: unknown): name is string => typeof name === 'string' && name.trim().length > 0)) {
      return { error: `동작 이름 규칙 · ${MOTION_NAME_LABEL[kind]} 이름 목록에는 비어 있지 않은 이름이 필요합니다.` }
    }
    rules[kind] = names.map(normalizeMotionName)
  }
  return { rules }
}

function attackTimingLength(entry: unknown): number {
  if (!isRecord(entry)) return 0
  const durations = entry.durations
  if (durations !== undefined && !Array.isArray(durations)) return 0
  if (durations?.length) {
    return durations.every(ms => typeof ms === 'number' && Number.isFinite(ms) && ms > 0) ? durations.length : 0
  }
  return typeof entry.frameCount === 'number' && Number.isInteger(entry.frameCount) && entry.frameCount > 0 ? entry.frameCount : 0
}

function roomAttackChoices(game: string, actor: ReturnType<typeof getCharacter>, skills: SkillFile[], rules: MotionNameRules) {
  const motions = actor?.kind === 'character' ? actor.motions.filter(motion => motion.hasVisibleFrames) : []
  const manifest = actor?.kind === 'character' ? readJson(join(game, actor.dir, 'asset.json')) : null
  const rows = manifest && 'value' in manifest && isRecord(manifest.value) && isRecord(manifest.value.motions)
    ? manifest.value.motions
    : {}
  const ready = (name: string) => {
    const chosen = attackPicture(rows, name)
    if (chosen === undefined) return undefined
    const motion = motions.find(motion => motion.name === chosen)
    if (!motion || motion.expectedFrames === null || motion.expectedFrames > motion.sheet.frameCount ||
      !motion.checks.some(({ id, status }) => id === 'size' && status === 'pass')) return undefined
    const row = rows[chosen]
    if (!isRecord(row) || row.frameWidth !== motion.sheet.frameWidth || row.frameHeight !== motion.sheet.frameHeight ||
      row.frameCount !== motion.expectedFrames) return undefined
    return { ...motion, frameCount: Math.min(motion.expectedFrames, attackTimingLength(row)) }
  }
  const existing = skills.find((skill) => {
    if (skill.version !== 2 || skill.character !== actor?.name || !['melee', 'dash', 'projectile', 'area'].includes(deliveryOf(skill)?.kind ?? '')) return false
    const motion = ready(skill.motion)
    return motion && skill.activeEnd < motion.frameCount
  })
  if (existing) return { existing, attack: null, missingFrames: false }
  const choices: { label: RoomAttackMotion; kind: 'projectile' | 'melee'; names: readonly string[] }[] = [
    { label: '쏘기', kind: 'projectile', names: rules.shoot },
    { label: '공격', kind: 'melee', names: rules.attack }
  ]
  for (const { label, kind, names } of choices) {
    const readyMotions = motions.filter(motion => ready(motion.of ?? motion.name) !== undefined)
    const candidate = findNamedMotion(readyMotions, names)
    const motionName = candidate?.of ?? candidate?.name
    const motion = motionName === undefined ? undefined : ready(motionName)
    if (motion && motionName !== undefined) return { existing, attack: { motion, motionName, label, kind }, missingFrames: false }
  }
  const missingFrames = choices.some(({ names }) => findNamedMotion(motions, names) !== undefined)
  return { existing, attack: null, missingFrames }
}

const MISSING_ATTACK_FRAMES = '공격 동작의 프레임 정보가 없습니다.'

export function roomPlayerAttack(game: string, character: string, result: MotionNameRulesResult): RoomPlayerAttackStatus {
  if ('error' in result) throw new Error(result.error)
  const { existing, attack, missingFrames } = roomAttackChoices(game, getCharacter(game, character), roomAttackSkills(game), result.rules)
  if (existing) return { hasSkill: true, motion: null }
  return { hasSkill: false, motion: attack?.label ?? null, ...(missingFrames ? { missingFrames } : {}) }
}

export function createRoomPlayerAttack(game: string, character: string, view: CombatView, result: MotionNameRulesResult): PlaySaveResult {
  if ('error' in result) return { ok: false, message: result.error }
  try {
    const skills = roomAttackSkills(game)
    const actor = getCharacter(game, character)
    const { existing, attack, missingFrames } = roomAttackChoices(game, actor, skills, result.rules)
    if (existing) return { ok: true, id: existing.id }
    if (!attack) return { ok: false, message: missingFrames ? MISSING_ATTACK_FRAMES : '주인공에게 쏘기나 공격 동작이 없습니다.' }
    const { motion, motionName, label, kind } = attack
    const names = new Set(skills.map(({ name }) => name))
    let name = label
    for (let number = 2; names.has(name); number++) name = label + ' ' + number
    const { frameCount } = motion
    const hit = defaultHitFrame(frameCount, motion.frameIntents)
    const skill = newSkill('new', name, character, motionName, frameCount, hit, kind, view)
    const smooth = motion.sheet.display === 'smooth'
    const directional = view === 'top' && kind !== 'projectile' && actor?.directions
    if (!smooth && !directional) return createSkill(game, skill)
    const { frameWidth, frameHeight } = motion.sheet
    const image = decodePng(readFileSync(join(game, motion.file)))
    const bounds = paintedBounds(image.data, image, motion.sheet, hit)
    const reach = paintedReach(bounds, frameWidth, motion.groundY ?? frameHeight, actor?.gameScale ?? 1)
    if (kind === 'projectile') {
      const middle = -(reach.top + reach.bottom) / 2
      return createSkill(game, startShot(skill, { x: 0, y: -(view === 'side' ? Math.min(middle, lowestEnemyMiddle(game)) : middle) }, view))
    }
    const fallback = smooth ? boxForBody(reach, view, true) : skill.hitbox
    if (!directional || !actor) return createSkill(game, withNewBox(skill, fallback))
    const box = firstStrikeBox(actor, motion, hit, (m, cut) => {
      const png = m === motion ? image : decodePng(readFileSync(join(game, m.file)))
      const { frameWidth: width, frameHeight: height } = m.sheet
      const data = new Uint8Array(width * height * 4)
      for (let y = 0; y < height; y++) {
        const start = (y * png.width + cut * width) * 4
        data.set(png.data.subarray(start, start + width * 4), y * width * 4)
      }
      return { width, height, feet: m.groundY ?? height, data }
    }, fallback)
    return createSkill(game, withNewBox(skill, box))
  } catch (error) { return fail(error) }
}

/** Side shots fly level, so a new one leaves low enough for the game's shortest enemy. */
function lowestEnemyMiddle(game: string): number {
  return Math.min(...listCharacters(game).characters.filter(({ role }) => role === 'enemy' || role === 'boss')
    .map(({ name }) => hurtMiddle(arenaRules('side', DEFAULT_SCENE, getCharacter(game, name)))))
}

function projectilePicture(game: string, skill: SkillFile, mapped?: string): string | undefined {
  const body = deliveryOf(skill)?.bodyEffect
  if (!body || body === mapped) return body
  return hasCurrentEffectBake(game, readEffect(game, body)) ? body : undefined
}

export function createSkill(game: string, draft: SkillFile): PlaySaveResult {
  let unfinished: string | undefined
  try {
    if (draft.version !== 2) return { ok: false, message: '공격 방식을 선택한 뒤 v2로 저장하세요.' }
    const { id, dir } = claim(game, 'skills', 'skill')
    unfinished = dir
    const parsed = parseSkill({ ...draft, id })
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const problems = validateSkillReferences(game, parsed.value)
    if (problems.length) return { ok: false, message: problems.join(' · ') }
    const body = projectilePicture(game, parsed.value)
    const file = join(dir, FILE.skills)
    writeJsonAtomic(file, skillDefinition(parsed.value))
    try {
      if (body) setSkillProjectileEffect(game, id, body)
    } catch (error) {
      rmSync(file)
      throw error
    }
    unfinished = undefined
    return { ok: true, id }
  } catch (error) { return fail(error) } finally {
    if (unfinished) {
      try { rmdirSync(unfinished) } catch (error) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes((error as NodeJS.ErrnoException).code ?? '')) {
          console.warn('Could not clean up the new skill folder', error)
        }
      }
    }
  }
}

function usesOf(game: string): StatusesView['uses'] {
  const uses: StatusesView['uses'] = {}
  for (const { skill } of listSkills(game)) {
    const id = skill?.combat?.status
    if (skill && typeof id === 'string') (uses[id] ??= []).push({ id: skill.id, name: skill.name })
  }
  return uses
}

export const listStatuses = (game: string): StatusesView => ({ ...readStatuses(game), uses: usesOf(game) })
const statusUsers = (game: string, id: string): StatusesView['uses'][string] => usesOf(game)[id] ?? []

/** `statuses`: the shared statuses that change with it, null for one taken out. Either everything is written or nothing. */
export function saveSkill(game: string, skill: SkillFile, statuses: Readonly<Record<string, NamedStatus | null>> = {}, timing?: MotionTiming): PlaySaveResult {
  if (timing) return saveTiming(game, skill, timing, listSkills(game), () => saveSkill(game, skill, statuses))
  let putBack = (): void => {}
  try {
    if (skill.version !== 2) return { ok: false, message: '공격 방식을 선택한 뒤 v2로 저장하세요.' }
    const dir = entryDir(game, 'skills', skill.id)
    if (!plainFile(join(dir, FILE.skills))) return { ok: false, message: `${skill.id} 스킬 파일이 없습니다. 목록을 새로 고치세요.` }
    const file = join(dir, FILE.skills)
    const previous = readSkill(game, skill.id).skill
    const parsed = parseSkill(previous ? preserveSkillSounds(skill, previous) : skill)
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    for (const id of Object.keys(statuses).filter((key) => !statuses[key])) {
      const names = statusUsers(game, id).filter((user) => user.id !== skill.id).map(({ name }) => `「${name}」`)
      if (names.length) return { ok: false, message: `${names.join(', ')}에서 쓰는 상태라 지우지 않았습니다.` }
    }
    const problems = validateSkillReferences(game, parsed.value, statuses)
    if (problems.length) return { ok: false, message: problems.join(' · ') }
    const mappedBody = readSkillNames(game).table.projectileEffects?.[skill.id]
    const nextBody = projectilePicture(game, parsed.value, mappedBody)
    const before = nextBody !== mappedBody ? readJson(file) : null
    if (before && 'problem' in before) return { ok: false, message: before.problem }
    if (Object.keys(statuses).length) putBack = writeStatuses(game, statuses)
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
  } catch (error) {
    putBack()
    return fail(error)
  }
}

function validateSkillReferences(game: string, skill: SkillFile, changes: Readonly<Record<string, NamedStatus | null>> = {}): string[] {
  const motion = findSkillMotion(getCharacter(game, skill.character)?.motions, skill.motion)
  if (!motion) return ['등록한 캐릭터와 동작을 선택하세요.']
  const effects = new Map(skillEffectIds(skill).flatMap((id) => {
    const effect = readEffect(game, id).effect
    return effect ? [[id, effect] as const] : []
  }))
  const sounds = new Set(listSounds(game).filter((entry) => entry.sound && !entry.problem).map((entry) => entry.id))
  const status = skill.combat?.status, shared = typeof status === 'string' && !changes[status] ? readStatuses(game) : null
  const lost = shared && typeof status === 'string' && (changes[status] === null || !Object.hasOwn(shared.statuses, status))
  const unread = Object.values(changes).flatMap((change) => change?.effect && !readEffect(game, change.effect.id).effect ? [`상태 「${change.name}」의 이펙트가 없습니다: ${change.effect.id}`] : [])
  return [...skillIssues(skill, motion.sheet.frameCount, effects), ...unread, ...(lost ? [shared.problem ?? `함께 쓰는 상태가 없습니다: ${status}`] : []),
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
