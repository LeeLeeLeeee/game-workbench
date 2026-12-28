// 게임에서 빼기: where the game uses an asset. Files are searched as plain JSON for the asset's name, so a use in a
// field this app does not know, or in a room it refuses to open, still counts. A file that cannot be read is said, never skipped.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, type Dirent } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { REMOVAL_KIND_LABELS, type AssetUse, type RemovalKind, type RemovalPlan, type RemovalTarget } from '../../shared/assetRemoval'
import { CHARACTER_SETTINGS_FILE } from '../../shared/characterSettings'
import { GAME_SCREEN_FILE } from '../../shared/gameScreen'
import { roomVersionsFolder } from '../../shared/maker/roomVersions'
import { PLAY_ID, isRecord } from '../../shared/validators'
import { STATUSES_FILE } from '../../shared/status/status'
import { WEAPONS_FILE } from '../../shared/weapons'
import { readMakeDisplayName } from '../maker/management'
import { effectSetRoot } from './aixelEffectSetStore'
import { readAssetInfo } from './layout'
import { configuredRegistrationRoot } from './registeredDirectory'
import { registeredAsset } from './scan'

export const REMOVED_ROOT = '.workbench/removed-assets'
export const SKILL_NAMES_FILE = 'workbench-skills.json'
export const skillFolder = (id: string): string => `assets/skills/${id}`
export const effectFolder = (id: string): string => `assets/effects/${id}`
const soundFolder = (id: string): string => `assets/sounds/${id}`
const posix = (path: string): string => path.split(sep).join('/')
const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null

/** What is taken out: the target, or a set with the effects only it has. */
export interface RemovalSubject { title: string; kind: RemovalKind; asset: string | null; effects: string[]; sets: string[]; sounds: string[]; folders: string[] }

function effectSet(game: string, id: string): { name: string; effects: string[] } {
  const raw: unknown = JSON.parse(readFileSync(join(game, effectSetRoot, id, 'set.json'), 'utf8'))
  if (!isRecord(raw) || !isRecord(raw.phases)) throw new Error('이펙트 세트를 읽을 수 없습니다.')
  return { name: text(raw.name) ?? id,
    effects: [...new Set(Object.values(raw.phases).filter((value): value is string => typeof value === 'string' && PLAY_ID.test(value)))] }
}

/** A broken sound goes under its folder's name. */
export function soundName(game: string, id: string): string {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(game, soundFolder(id), 'sound.json'), 'utf8'))
    return isRecord(raw) && text(raw.name) || id
  } catch { return id }
}

export function removalSubject(game: string, { type, id }: RemovalTarget): RemovalSubject {
  if (type === 'asset') {
    const found = registeredAsset(game, id)
    if (!found) throw new Error('게임에서 이 에셋을 찾을 수 없습니다.')
    if (found.kind === 'map') throw new Error('방은 여기서 뺄 수 없습니다.')
    return { title: readAssetInfo(found.dir).displayName ?? id, kind: found.kind, asset: id, effects: [], sets: [], sounds: [], folders: [posix(relative(game, found.dir))] }
  }
  if (type === 'sound') {
    if (!PLAY_ID.test(id) || !existsSync(join(game, soundFolder(id)))) throw new Error('게임에서 이 소리를 찾을 수 없습니다.')
    return { title: soundName(game, id), kind: 'sound', asset: null, effects: [], sets: [], sounds: [id], folders: [soundFolder(id)] }
  }
  const folder = type === 'effect' ? effectFolder(id) : `${effectSetRoot}/${id}`
  if (!PLAY_ID.test(id) || !existsSync(join(game, folder))) throw new Error('게임에서 이 이펙트를 찾을 수 없습니다.')
  if (type === 'effect') {
    let name: string | null = null
    try {
      const raw: unknown = JSON.parse(readFileSync(join(game, folder, 'effect.json'), 'utf8'))
      if (isRecord(raw)) name = text(raw.name)
    } catch { /* A broken effect can still be taken out, under its folder's name. */ }
    return { title: name ?? id, kind: 'effect', asset: null, effects: [id], sets: [], sounds: [], folders: [folder] }
  }
  const set = effectSet(game, id)
  const others = new Set<string>()
  for (const entry of readdirSync(join(game, effectSetRoot), { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === id || !PLAY_ID.test(entry.name)) continue
    // An unreadable set is reported by removalPlan, which then removes nothing.
    try { for (const effect of effectSet(game, entry.name).effects) others.add(effect) } catch { /* see above */ }
  }
  const effects = set.effects.filter((effect) => !others.has(effect) && existsSync(join(game, effectFolder(effect))))
  return { title: set.name, kind: 'effect-set', asset: null, effects, sets: [id], sounds: [], folders: [folder, ...effects.map(effectFolder)] }
}

/** Where each value of a JSON file stands, as its keys (list places left out). */
function* strings(value: unknown, keys: readonly string[] = []): Generator<{ keys: readonly string[]; value: string }> {
  if (typeof value === 'string') yield { keys, value }
  else if (Array.isArray(value)) for (const item of value) yield* strings(item, keys)
  else if (isRecord(value)) for (const [key, item] of Object.entries(value)) yield* strings(item, [...keys, key])
}
/** The name itself, or as one part of a path or of `asset:<name>` and `<wall>:low`. */
const names = (value: string, id: string): boolean => value === id || value.split(/[/:]/).includes(id)

const ROOM_USES: Record<string, string> = {
  props: '소품', frame: '문 그림', openFrame: '문 그림', lockedFrame: '문 그림', pictures: '방 그림', actors: '세워 둔 캐릭터', spawn: '나오는 적',
  talk: '말하는 얼굴', items: '놓은 아이템', effects: '놓은 이펙트', reward: '문이 주는 아이템', drop: '부수면 나오는 아이템', tilesets: '타일셋', terrains: '바닥 재질',
  walls: '벽', wallSets: '방 재료로 고른 벽', heightFaces: '벽', music: '방 음악', goal: '방 목표', hazard: '위험 칸',
  ambience: '환경음', pickupSound: '줍는 소리', collectedSound: '다 모은 소리'
}
const CHARACTER_USES: Record<string, string> = {
  landEffect: '착지 이펙트', weapon: '시작 무기', drops: '쓰러지면 떨어뜨리는 것', parts: '몸에 붙은 손', keys: '키에 넣은 스킬', auto: '저절로 쓰는 스킬', attacks: '쓰는 공격', phases: '단계별 공격'
}
/** Kept apart from what the room shows: choices taken back, and settings of the terrain review. */
const ROOM_SKIP = new Set(['terrain', 'unusedTilesets', 'unusedWallSets', 'missingTilesets', 'terrainReviewSettings', 'passEdits', 'designBackground', 'description'])

function found(value: unknown, id: string, labels: Record<string, string>, otherwise: string, skip?: (keys: readonly string[]) => boolean): string[] {
  const how = new Set<string>()
  for (const entry of strings(value)) {
    if (!names(entry.value, id) || skip?.(entry.keys)) continue
    const key = entry.keys.findLast((part) => Object.hasOwn(labels, part))
    how.add(key ? labels[key] : otherwise)
  }
  return [...how]
}
const roomUses = (value: unknown, id: string): string[] => found(value, id, ROOM_USES, '방에서 씀',
  // A terrain's `name` is what people call it, not an asset.
  (keys) => ROOM_SKIP.has(keys[0]) || (keys[0] === 'terrains' && keys.at(-1) === 'name'))

/** aixel's names are unlike any other word; another name counts only inside a path or as a whole string. */
export function namedIn(source: string, id: string): boolean {
  const word = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (/^aixel[_-][0-9a-v]{26}$/.test(id)) return new RegExp(`(?<![\\w-])${word}(?![\\w-])`).test(source)
  return new RegExp(`["'/]${word}(?=["'/\\\\])`).test(source)
}

/** A game may look its assets up by the name people gave them: `const HERO := "토리"`. */
const quoted = (source: string, title: string): boolean => source.includes(`"${title}"`) || source.includes(`'${title}'`)

const CODE = /\.(?:gd|cs|tscn|tres|json|godot|cfg|gdshader)$/i
const ASSET_CODE = /\.(?:gd|cs|tscn|tres)$/i
const SETTINGS = new Set([CHARACTER_SETTINGS_FILE, WEAPONS_FILE, SKILL_NAMES_FILE, GAME_SCREEN_FILE, STATUSES_FILE])

export function gitIgnoresRemoved(game: string): boolean {
  try {
    // Exits 1 when neither is ignored, 128 outside a git folder.
    execFileSync('git', ['-C', game, 'check-ignore', `${REMOVED_ROOT}/x/record.json`, `${REMOVED_ROOT}/x/files/0/x.png`], { stdio: 'ignore', timeout: 5000 })
    return true
  } catch { return false }
}

/** Reads only. */
export function removalPlan(game: string, target: RemovalTarget): RemovalPlan & { subject: RemovalSubject } {
  const subject = removalSubject(game, target)
  const ids = [...(subject.asset ? [subject.asset] : []), ...subject.effects, ...subject.sets, ...subject.sounds]
  const titles = [...new Set([subject.title, ...subject.effects.map((id) => removalSubject(game, { type: 'effect', id }).title)])]
  const uses = new Map<string, AssetUse>()
  const unread = new Map<string, string>()
  const old = new Map<string, number[]>()
  const assetRoot = configuredRegistrationRoot(game)
  const assetRootPath = posix(relative(game, assetRoot))

  const use = (entry: AssetUse): void => {
    if (!entry.how.length) return
    const key = JSON.stringify([entry.open.view, 'name' in entry.open ? entry.open.name : 'id' in entry.open ? entry.open.id : 'path' in entry.open ? entry.open.path : ''])
    const before = uses.get(key)
    uses.set(key, before ? { ...before, how: [...new Set([...before.how, ...entry.how])] } : entry)
  }
  const read = (path: string, title: string): unknown => {
    try { return JSON.parse(readFileSync(join(game, path), 'utf8')) as unknown } catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') unread.set(path, title)
      return undefined
    }
  }
  const list = (path: string, title: string): Dirent[] => {
    try { return readdirSync(join(game, path), { withFileTypes: true }) } catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') unread.set(path, title)
      return []
    }
  }
  const folders = (path: string, title: string): string[] => list(path, title)
    .filter((entry) => !entry.name.startsWith('.') && (entry.isDirectory() || (entry.isSymbolicLink() && existsSync(join(game, path, entry.name, '.')))))
    .map((entry) => entry.name)
  const any = (search: (id: string) => string[]): string[] => [...new Set(ids.flatMap(search))]
  const assetTitle = (name: string): string => readAssetInfo(join(assetRoot, name)).displayName ?? name

  // Rooms: the one being made, edits not saved yet, and the one in the game.
  const made = new Set<string>()
  const inGame = new Set<string>()
  const roomTitle = (name: string): string => readMakeDisplayName(game, name) ?? assetTitle(name)
  const room = (name: string, how: string[]): void => use({ title: roomTitle(name), how, picture: { source: inGame.has(name) ? 'registered' : 'make', name },
    open: { view: 'room', name, registered: inGame.has(name) } })
  for (const name of folders(assetRootPath, '에셋 폴더')) if (existsSync(join(assetRoot, name, 'map.json'))) inGame.add(name)
  for (const name of folders('art/make', '만드는 중인 방')) {
    const dir = `art/make/${name}`
    const spec = read(`${dir}/spec.json`, `방 또는 에셋 「${roomTitle(name)}」의 요청`)
    const work = existsSync(join(game, dir, '05-map'))
    if (!work && !(isRecord(spec) && spec.kind === 'map')) continue
    made.add(name)
    const placed = read(`${dir}/05-map/placement.json`, `방 「${roomTitle(name)}」`) ?? read(`${dir}/map.json`, `방 「${roomTitle(name)}」`)
    room(name, any((id) => roomUses(placed, id)))
    if (!isRecord(spec) || !isRecord(spec.map)) continue
    // Tilesets and walls chosen for the room stop it from going into the game when they are missing; its chosen props do not.
    const unused = (key: string): unknown[] => isRecord(placed) && Array.isArray(placed[key]) ? placed[key] : []
    const { tilesets, wallSets, props } = spec.map
    room(name, any((id) => [
      ...found(tilesets, id, {}, '타일셋').filter(() => !unused('unusedTilesets').includes(id)),
      ...found(wallSets, id, {}, ROOM_USES.wallSets).filter(() => !unused('unusedWallSets').includes(id)),
      ...(placed === undefined ? found(props, id, {}, '방 재료로 고른 소품') : [])]))
  }
  for (const name of inGame) room(name, any((id) => roomUses(read(`${assetRootPath}/${name}/map.json`, `게임에 넣은 방 「${roomTitle(name)}」`), id)))
  for (const entry of list('.workbench/room-drafts', '저장하지 않은 방 편집')) {
    if (!entry.isFile() || !entry.name.includes('--') || !entry.name.endsWith('.json')) continue
    const name = entry.name.split('--')[0]
    const draft = read(`.workbench/room-drafts/${entry.name}`, `방 「${roomTitle(name)}」의 저장하지 않은 편집`)
    if (!isRecord(draft) || isDeepStrictEqual(draft.base, draft.placement)) continue
    room(name, any((id) => roomUses(draft.placement, id)).map((how) => `저장하지 않은 편집의 ${how}`))
  }
  const rooms = new Set([...made, ...inGame])
  const file = (path: string, title = basename(path), how = '게임 코드'): void => use({ title, how: [how], open: { view: 'file', path } })
  const source = (path: string): string => {
    try { return readFileSync(join(game, path), 'utf8') } catch { unread.set(path, basename(path)); return '' }
  }
  for (const name of folders('generated/rooms', '게임에 넣은 방')) {
    const scene = `generated/rooms/${name}/published.tscn`
    if (existsSync(join(game, scene)) && ids.some((id) => namedIn(source(scene), id))) {
      if (rooms.has(name)) room(name, ['게임에 넣은 방'])
      else file(scene)
    }
  }
  // Only told: going back to such a version shows an empty place.
  for (const name of made) {
    for (const entry of list(roomVersionsFolder(name), '방의 지난 판')) {
      const version = /^([1-9]\d*)\.json$/.exec(entry.name)?.[1]
      if (version && ids.some((id) => namedIn(source(`${roomVersionsFolder(name)}/${entry.name}`), id))) old.set(name, [...(old.get(name) ?? []), Number(version)])
    }
  }

  // Characters, weapons, the game screen.
  const settings = read(CHARACTER_SETTINGS_FILE, '캐릭터 설정')
  const characters = isRecord(settings) && isRecord(settings.characters) ? Object.entries(settings.characters) : []
  const weaponFile = read(WEAPONS_FILE, '무기 설정')
  const weapons = isRecord(weaponFile) && isRecord(weaponFile.weapons) ? Object.entries(weaponFile.weapons) : []
  const asset = (name: string, how: string[]): void => use({ title: assetTitle(name), how, picture: { source: 'registered', name }, open: { view: 'asset', name } })
  const byCharacters = (id: string, own: string | null): [string, string[]][] => characters.flatMap(([name, value]) => name === own ? []
    : [[name, found(value, id, CHARACTER_USES, '캐릭터 설정', (keys) => keys[0] === 'motions')]])
  const byWeapons = (id: string, own: string | null): [string, string[]][] => weapons.flatMap(([name, value]) => name === own ? []
    : [[name, found(value, id, {}, '무기로 쓰는 스킬')]])
  for (const id of ids) for (const [name, how] of [...byCharacters(id, subject.asset), ...byWeapons(id, subject.asset)]) asset(name, how)
  if (subject.sounds.length) for (const name of folders(assetRootPath, '에셋 폴더')) {
    const layout = existsSync(join(assetRoot, name, 'asset.json')) ? read(`${assetRootPath}/${name}/asset.json`, `캐릭터 「${assetTitle(name)}」의 동작`) : undefined
    const motions = isRecord(layout) && isRecord(layout.motions) ? Object.entries(layout.motions) : []
    asset(name, motions.flatMap(([motion, value]) => isRecord(value) && any((id) => found(value.sounds, id, {}, motion)).length ? [`「${motion}」의 컷 소리`] : []))
  }
  if (isRecord(settings) && isRecord(settings.pickupEffects)) {
    const pickups = Object.entries(settings.pickupEffects)
    use({ title: '줍기 이펙트', how: pickups.filter(([, effect]) => typeof effect === 'string' && subject.effects.includes(effect))
      .map(([name]) => name === '@default' ? '게임 기본' : assetTitle(name)), open: { view: 'file', path: CHARACTER_SETTINGS_FILE } })
  }
  const screen = read(GAME_SCREEN_FILE, '게임 화면')
  use({ title: '게임 화면', how: any((id) => found(screen, id, {}, '화면 조각 그림')), open: { view: 'game-screen' } })

  // Skills and effect sets.
  const table = read(SKILL_NAMES_FILE, '스킬 이름표')
  const projectiles = isRecord(table) && isRecord(table.projectileEffects) ? Object.entries(table.projectileEffects) : []
  const skills = folders('assets/skills', '스킬 폴더').filter((id) => PLAY_ID.test(id)).flatMap((id) => {
    const skill = read(`${skillFolder(id)}/skill.json`, `스킬 「${id}」`)
    return isRecord(skill) ? [{ id, name: text(skill.name) ?? id, character: skill.character, skill }] : []
  })
  const useSkill = ({ id, name, character }: { id: string; name: string; character: unknown }, how: string[]): void => use({ title: name, how,
    ...(typeof character === 'string' ? { picture: { source: 'registered', name: character } } : {}), open: { view: 'skill', id } })
  const ownSkills = subject.asset === null ? [] : skills.filter(({ character }) => character === subject.asset)
  for (const entry of skills) {
    if (ownSkills.includes(entry)) continue
    useSkill(entry, any((id) => found(entry.skill, id, {}, subject.asset ? '스킬' : subject.sounds.length ? '스킬에 붙인 소리' : '스킬에 붙인 이펙트', (keys) => keys[0] === 'name' || keys[0] === 'description')))
    if (projectiles.some(([skill, effect]) => skill === entry.id && subject.effects.includes(String(effect)))) useSkill(entry, ['날아가는 이펙트'])
  }
  const statusFile = read(STATUSES_FILE, '함께 쓰는 상태')
  for (const status of isRecord(statusFile) && isRecord(statusFile.statuses) ? Object.values(statusFile.statuses) : []) {
    if (isRecord(status) && isRecord(status.effect) && subject.effects.includes(String(status.effect.id))) file(STATUSES_FILE, `상태 「${text(status.name) ?? ''}」`, '상태의 이펙트')
  }
  for (const id of folders(effectSetRoot, '이펙트 세트 폴더')) {
    if (subject.sets.includes(id)) continue
    const set = read(`${effectSetRoot}/${id}/set.json`, `이펙트 세트 「${id}」`)
    if (isRecord(set)) use({ title: text(set.name) ?? id, how: any((effect) => found(set.phases, effect, {}, '이 세트에 든 이펙트')), open: { view: 'effect-set', id } })
  }

  // The game's own files. Pictures' folders hold no code but what somebody put there.
  const assetFolders = [assetRootPath, 'assets/effects', effectSetRoot, 'assets/skills', 'assets/sounds', 'assets/ui', 'assets/fonts']
  const code: { path: string; source: string }[] = []
  const walk = (folder: string, pattern: RegExp): void => {
    for (const entry of list(folder || '.', folder || '게임 폴더')) {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.name.startsWith('.') || path === 'art' || path === 'generated/rooms' || SETTINGS.has(path) || subject.folders.includes(path)) continue
      if (entry.isDirectory()) walk(path, assetFolders.includes(path) ? ASSET_CODE : pattern)
      else if (pattern.test(entry.name)) code.push({ path, source: source(path) })
    }
  }
  walk('', CODE)
  for (const entry of code) {
    const how = /^gym\//.test(entry.path) ? '검사와 실험' : '게임 코드'
    if (ids.some((id) => namedIn(entry.source, id))) file(entry.path, basename(entry.path), how)
    const called = titles.find((title) => quoted(entry.source, title))
    if (called) file(entry.path, basename(entry.path), `${how}에 적힌 이름 「${called}」`)
  }

  // A character's skills go with it unless something else uses them.
  const gameNames = isRecord(table) && isRecord(table.skills) ? Object.entries(table.skills) : []
  const together: RemovalPlan['skills'] = []
  for (const entry of ownSkills) {
    const elsewhere = [
      ...gameNames.filter(([, value]) => isRecord(value) && value.skill === entry.id).map(([name]) => `게임에서 「${name}」로 부름`),
      ...[...byCharacters(entry.id, subject.asset), ...byWeapons(entry.id, subject.asset)].filter(([, how]) => how.length).map(([name]) => `「${assetTitle(name)}」도 씀`),
      ...code.filter(({ path, source }) => !path.startsWith(skillFolder(entry.id) + '/') && (namedIn(source, entry.id) || quoted(source, entry.name))).map(({ path }) => `${basename(path)}에서 씀`)
    ]
    if (elsewhere.length) useSkill(entry, ['이 캐릭터의 스킬', ...elsewhere])
    else together.push({ id: entry.id, name: entry.name })
  }

  const notes = [
    ...(old.size ? [`지난 판으로 되돌리면 비어 보임: ${[...old].map(([name, versions]) => `${roomTitle(name)} ${versions.sort((a, b) => a - b).join('·')}판`).join(', ')}`] : []),
    ...(gitIgnoresRemoved(game) ? ['이 게임의 git은 뺀 에셋을 넣어 두는 곳을 올리지 않습니다. 뺀 에셋은 이 컴퓨터에만 남습니다.'] : [])
  ]
  return { subject, title: subject.title, kind: subject.kind, uses: [...uses.values()], skills: together,
    unread: [...unread].map(([path, title]) => ({ path, title })), notes }
}

export const removalLabel = ({ kind, title }: Pick<RemovalSubject, 'kind' | 'title'>): string => `${REMOVAL_KIND_LABELS[kind]} 「${title}」`
