import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readLibraryView } from '../../src/main/aixel/library'
import { importAixelBundle } from '../../src/main/assets/aixelImport'
import { aixelAssetName, aixelEffectName } from '../../src/main/assets/aixelIdentity'
import { removeAsset, removedAssets, restoreAsset } from '../../src/main/assets/assetRemoval'
import { REMOVED_ROOT, namedIn, removalPlan } from '../../src/main/assets/assetUses'
import { listCharacters } from '../../src/main/assets/scan'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { RemovalPlan, RemovalTarget } from '../../src/shared/assetRemoval'
import character from '../fixtures/aixel-bundle/export.json'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { fixturePng } from '../fixtures/png'

vi.setConfig({ testTimeout: 30_000 })

let root: string
let game: string
let library: string
const data = (value: unknown) => Buffer.from(JSON.stringify(value))
const read = (path: string) => JSON.parse(readFileSync(join(game, path), 'utf8'))
const put = (path: string, value: unknown) => {
  mkdirSync(dirname(join(game, path)), { recursive: true })
  writeFileSync(join(game, path), typeof value === 'string' ? value : data(value))
}
const image = (width: number, height: number, shade = 32) => fixturePng(width, height, pixels => {
  pixels.fill(shade)
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
})
const palette = { file: null, colors: ['#123456', '#abcdef'] }

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-asset-removal-'))
  game = join(root, 'game')
  library = join(root, 'library')
  put('project.godot', '')
  // The app writes this on its first save in a game.
  put('.workbench/.gitignore', 'runs/\nattempts/\n')
  put('.workbench/settings.json', { characterDir: 'assets/characters', palette: null })
  // The game's own maker settings: a file among the maker folders.
  put('art/make/_game.json', { view: 'topdown' })
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), data({ schemaVersion: 1, libraryId: character.libraryId, name: '시험 라이브러리' }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function install(kind: string, files: Record<string, Buffer>, extra: Record<string, unknown> = {}) {
  const assetId = randomUUID()
  const bundle = join(library, 'exports', assetId)
  publishAixelBundle(bundle, character.libraryId, { assetId, kind, name: `시험 ${kind}`, ...extra }, { 'asset.json': data({ version: 1, kind, palette }), ...files })
  const { dir } = importAixelBundle(bundle, game)
  return { assetId, bundle, dir, name: basename(dir) }
}
const prop = () => install('prop', { 'prop.json': data({ footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 } }), 'prop.png': image(32, 16) })
const item = () => install('item', { 'item.json': data({ size: 16, grip: [2, 4] }), 'item.png': image(16, 16) })
const effectFiles = () => ({ 'effect.json': data({ sheet: { file: 'sheet.png', frameWidth: 12, frameHeight: 12, frameCount: 1, durations: [100], loop: true, anchor: { x: 0, y: 0 } } }), 'sheet.png': image(12, 12) })
function hero() {
  const bundle = join(library, 'exports', character.assetId)
  cpSync(fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url)), bundle, { recursive: true })
  const { dir } = importAixelBundle(bundle, game)
  return { dir, name: basename(dir), bundle, assetId: character.assetId }
}
function effectSet() {
  const [cast, travel] = [randomUUID(), randomUUID()]
  const members = Object.fromEntries([cast, travel].flatMap((id) => {
    const files: Record<string, Buffer> = { 'asset.json': data({ version: 1, kind: 'effect' }), ...effectFiles() }
    const manifest = data({ version: 2, libraryId: character.libraryId, assetId: id, exportVersion: 1, kind: 'effect', name: id, profile: null, motions: {},
      rig: { body: null, weaponPart: false, hasPartRig: false }, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)])) })
    return Object.entries({ ...files, 'export.json': manifest }).map(([name, bytes]) => [`effects/${id}/${name}`, bytes])
  }))
  const set = install('effect-set', { 'asset.json': data({ version: 1, kind: 'effect-set' }), 'set.json': data({ version: 1, phases: { cast, travel, hit: cast, end: null } }), ...members })
  return { ...set, cast: aixelEffectName(cast), travel: aixelEffectName(travel), members: [cast, travel] }
}

/** Every file of the game with its bytes; the locks and empty archive root come and go. */
function tree(at = game): Record<string, string> {
  return Object.fromEntries(readdirSync(at, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name)).map((file) => [relative(game, file), sha256(readFileSync(file))] as const)
    .filter(([path]) => !path.startsWith('.workbench/registration-locks')).sort(([a], [b]) => a.localeCompare(b)))
}
const asset = (id: string): RemovalTarget => ({ type: 'asset', id })
const room = (name: string, placement: Record<string, unknown>, spec: Record<string, unknown> = {}) => {
  put(`art/make/${name}/spec.json`, { kind: 'map', map: { tilesets: [], wallSets: [], props: [], ...spec } })
  put(`art/make/${name}/05-map/placement.json`, placement)
}
const seen = ({ uses }: RemovalPlan) => uses.map(({ title, how, open }) => ({ title, how, view: open.view }))
function removed(target: RemovalTarget, withSkills = false): string {
  const result = removeAsset(game, target, withSkills)
  if (!result.ok) throw new Error(result.message)
  return result.id
}
const isNew = (assetId: string) => {
  const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })
  if (view.state !== 'ready') throw new Error(JSON.stringify(view))
  return view.entries.find((entry) => entry.source.assetId === assetId)?.installed === null
}

it('takes an unused prop out, lists it as new, and brings every byte and hand edit back', () => {
  const one = prop()
  put(`${one.dir}/game-notes.txt`, '손으로 적은 것')
  put(`${one.dir}/prop.json`, { ...read(`${one.dir}/prop.json`), anchor: [12, 16] })
  put('.workbench/judgments.json', '{"assets": {"other/x": 1, "' + one.name + '/base": {"a":1}},  "fps": {}}')
  const before = tree()
  expect(removalPlan(game, asset(one.name))).toMatchObject({ kind: 'prop', uses: [], skills: [], unread: [], notes: [] })
  const id = removed(asset(one.name))
  expect(existsSync(join(game, one.dir))).toBe(false)
  expect(existsSync(join(game, '.workbench/aixel-imports', one.assetId))).toBe(false)
  expect(read('.workbench/judgments.json')).toEqual({ assets: { 'other/x': 1 }, fps: {} })
  expect(isNew(one.assetId)).toBe(true)
  expect(removedAssets(game)).toMatchObject({ items: [{ id, kind: 'prop', thumb: { frameWidth: 32 } }], unread: [] })
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(tree()).toEqual(before)
  expect(isNew(one.assetId)).toBe(false)
  expect(removedAssets(game)).toEqual({ items: [], unread: [] })
})

it('does not mix a new import with the archived one, and refuses to put the old one on top of it', () => {
  const one = prop()
  put(`${one.dir}/game-notes.txt`, '옛것')
  const id = removed(asset(one.name))
  const old = tree(join(game, REMOVED_ROOT))
  importAixelBundle(one.bundle, game)
  expect(existsSync(join(game, one.dir, 'game-notes.txt'))).toBe(false)
  expect(tree(join(game, REMOVED_ROOT))).toEqual(old)
  const now = tree()
  expect(removedAssets(game).items[0].problem).toContain('먼저 빼세요')
  expect(restoreAsset(game, id)).toMatchObject({ ok: false, message: expect.stringContaining('먼저 빼세요') })
  expect(tree()).toEqual(now)
  // Both can wait in the archive; the older one comes back alone.
  removed(asset(one.name))
  expect(removedAssets(game).items).toHaveLength(2)
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(readFileSync(join(game, one.dir, 'game-notes.txt'), 'utf8')).toBe('옛것')
})

it('finds each place a room uses an asset, in the room being made, its unsaved edits and the game', () => {
  const { name } = prop()
  const cases: [Record<string, unknown>, string][] = [
    [{ props: [{ name }] }, '소품'], [{ exits: [{ openFrame: name }] }, '문 그림'], [{ actors: [{ asset: name }] }, '세워 둔 캐릭터'],
    [{ actors: [{ asset: 'x', spawn: { list: [name] } }] }, '나오는 적'], [{ items: [{ asset: name }] }, '놓은 아이템'],
    [{ exits: [{ reward: { asset: name } }] }, '문이 주는 아이템'], [{ props: [{ name: 'x', change: { drop: { asset: name } } }] }, '부수면 나오는 아이템'],
    [{ terrains: [{ material: name }] }, '바닥 재질'], [{ walls: [[null, `${name}:low`]] }, '벽'], [{ tilesets: [{ name }] }, '타일셋'], [{ somethingNew: name }, '방에서 씀']
  ]
  for (const [placement, how] of cases) {
    room('cave', placement)
    expect(seen(removalPlan(game, asset(name)))).toEqual([{ title: 'cave', how: [how], view: 'room' }])
  }
  room('cave', { props: [], unusedTilesets: [name], missingTilesets: [{ a: name }] }, { tilesets: [name], props: [name] })
  expect(removalPlan(game, asset(name)).uses).toEqual([])
  room('cave', { props: [] }, { wallSets: [name] })
  expect(seen(removalPlan(game, asset(name)))).toEqual([{ title: 'cave', how: ['방 재료로 고른 벽'], view: 'room' }])

  room('cave', { props: [] })
  put('.workbench/room-drafts/cave--1.json', { base: { props: [] }, placement: { props: [{ name }] } })
  expect(seen(removalPlan(game, asset(name)))).toMatchObject([{ how: ['저장하지 않은 편집의 소품'] }])
  rmSync(join(game, '.workbench/room-drafts/cave--1.json'))
  put('assets/characters/cave/map.json', { props: [{ name }] })
  put('generated/rooms/cave/published.tscn', `data = "{\\"props\\":[{\\"name\\":\\"${name}\\"}]}"`)
  expect(removalPlan(game, asset(name)).uses).toMatchObject([{ title: 'cave', how: ['소품', '게임에 넣은 방'], open: { view: 'room', name: 'cave', registered: true } }])
  expect(removeAsset(game, asset(name), false)).toMatchObject({ ok: false })
  expect(listCharacters(game).characters.map((row) => row.name)).toContain(name)
})

it('only tells about past versions of a room, and about an archive git would leave out', () => {
  const { name } = prop()
  room('cave', { props: [] })
  put('art/make/cave/room-versions/2.json', { props: [{ name }] })
  put('art/make/cave/room-versions/1.json', { props: [{ name }] })
  expect(removalPlan(game, asset(name))).toMatchObject({ uses: [], notes: ['지난 판으로 되돌리면 비어 보임: cave 1·2판'] })
  execFileSync('git', ['init', '-q', game])
  expect(removalPlan(game, asset(name)).notes).toHaveLength(1)
  put('.gitignore', '.workbench/\n')
  expect(removalPlan(game, asset(name)).notes[1]).toContain('이 컴퓨터에만 남습니다')
  expect(removeAsset(game, asset(name), false)).toMatchObject({ ok: true })
})

it('finds start weapons, dropped items, hands, the game screen and code', () => {
  const { name, dir } = item()
  put('workbench-characters.json', { version: 1, characters: { boss: { weapon: name, drops: [{ item: name }], parts: [{ character: name, at: [0, 0] }], motions: { idle: name } } } })
  put('workbench-screen.json', { version: 1, coin: { at: { left: 1, top: 1 }, image: `${dir}/${name}.png` } })
  put('scripts/loot.gd', `const COIN := "${name}"\n`)
  put('addons/other/x.gd', `# ${name}x\n`)
  put('.godot/cache.cfg', name)
  expect(seen(removalPlan(game, asset(name)))).toEqual([
    { title: 'boss', how: ['시작 무기', '쓰러지면 떨어뜨리는 것', '몸에 붙은 손'], view: 'asset' },
    { title: '게임 화면', how: ['화면 조각 그림'], view: 'game-screen' },
    { title: 'loot.gd', how: ['게임 코드'], view: 'file' }
  ])
})

it('shows the skills, cuts and rooms a sound is heard in, and archives it once none is left', () => {
  put('assets/sounds/step/sound.json', { version: 1, id: 'step', name: '발소리', file: 'source.wav', loop: false })
  put('assets/sounds/step/source.wav', 'wav')
  put('assets/skills/slam/skill.json', { version: 1, id: 'slam', name: '내려치기', sounds: [{ sound: 'step', at: 'frame', frame: 0 }] })
  put('assets/characters/hero/asset.json', { version: 1, kind: 'character', motions: { 걷기: { frameCount: 2, sounds: [{ cut: 0, sound: 'step', volume: 60 }] }, step: { frameCount: 1 } } })
  put('assets/characters/cave/asset.json', { version: 1, kind: 'map' })
  put('assets/characters/cave/map.json', { version: 2, music: { sound: 'step', volume: 40 } })
  const sound: RemovalTarget = { type: 'sound', id: 'step' }
  expect(removalPlan(game, sound)).toMatchObject({ title: '발소리', kind: 'sound' })
  expect(seen(removalPlan(game, sound))).toEqual(expect.arrayContaining([
    { title: '내려치기', how: ['스킬에 붙인 소리'], view: 'skill' }, { title: 'hero', how: ['「걷기」의 컷 소리'], view: 'asset' }, { title: 'cave', how: ['방 음악'], view: 'room' }
  ]))
  expect(seen(removalPlan(game, sound))).toHaveLength(3)
  for (const path of ['assets/skills/slam', 'assets/characters/hero', 'assets/characters/cave']) rmSync(join(game, path), { recursive: true })
  const before = tree(), id = removed(sound)
  expect(existsSync(join(game, 'assets/sounds/step'))).toBe(false)
  expect(removedAssets(game)).toMatchObject({ items: [{ id, kind: 'sound', title: '발소리' }] })
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(tree()).toEqual(before)
})

it.each([
  ['환경음', { ambience: { sound: 'step', volume: 40 } }],
  ['줍는 소리', { pickupSound: { sound: 'step', volume: 40 } }],
  ['다 모은 소리', { goal: { item: 'gear', count: 3, area: [1, 1, 2, 2], sound: 'ding', collectedSound: { sound: 'step', volume: 40 } } }],
  ['방 목표', { goal: { item: 'gear', count: 3, area: [1, 1, 2, 2], sound: 'step', collectedSound: { sound: 'ding', volume: 40 } } }]
])('keeps a sound that is the %s of a room: in the game, being made or not saved yet', (how, map) => {
  put('assets/sounds/step/sound.json', { version: 1, id: 'step', name: '발소리', file: 'source.wav', loop: false })
  put('assets/sounds/step/source.wav', 'wav')
  const sound: RemovalTarget = { type: 'sound', id: 'step' }
  const kept = (words: string) => {
    expect(seen(removalPlan(game, sound))).toEqual([{ title: 'cave', how: [words], view: 'room' }])
    expect(removeAsset(game, sound, false)).toMatchObject({ ok: false })
    expect(existsSync(join(game, 'assets/sounds/step/source.wav'))).toBe(true)
  }
  put('assets/characters/cave/asset.json', { version: 1, kind: 'map' })
  put('assets/characters/cave/map.json', { version: 2, ...map })
  kept(how)
  rmSync(join(game, 'assets/characters/cave'), { recursive: true })
  put('art/make/cave/05-map/placement.json', { version: 2, ...map })
  kept(how)
  put('art/make/cave/05-map/placement.json', { version: 2 })
  put('.workbench/room-drafts/cave--1.json', { base: { version: 2 }, placement: { version: 2, ...map } })
  kept(`저장하지 않은 편집의 ${how}`)
})

it.each(['blockSound', 'rewindSound'])('keeps a sound the hero\'s path uses as its %s', (field) => {
  put('assets/sounds/step/sound.json', { version: 1, id: 'step', name: '발소리', file: 'source.wav', loop: false })
  put('workbench-characters.json', { version: 1, characters: { hero: { footpath: { enabled: true, color: '#ffe184', width: 3, blocks: true, [field]: 'step' } } } })
  const sound: RemovalTarget = { type: 'sound', id: 'step' }
  expect(seen(removalPlan(game, sound))).toEqual([{ title: 'hero', how: ['캐릭터 설정'], view: 'asset' }])
  expect(removeAsset(game, sound, false)).toMatchObject({ ok: false })
})

it('finds code that looks an asset up by the name people gave it', () => {
  const { name } = item()
  const { title } = removalPlan(game, asset(name))
  put('scripts/hud.gd', `_text("${title} %d" % count) # ${title}\n`)
  expect(removalPlan(game, asset(name)).uses).toEqual([])
  put('scripts/loot.gd', `const DROPS := ["${title}"]\n`)
  expect(seen(removalPlan(game, asset(name)))).toEqual([{ title: 'loot.gd', how: [`게임 코드에 적힌 이름 「${title}」`], view: 'file' }])
  expect(removeAsset(game, asset(name), false)).toMatchObject({ ok: false })
})

it('counts a wall set the room chose until it is taken out of its materials', () => {
  const { name } = prop()
  room('cave', { wallSets: [] }, { wallSets: [name] })
  expect(seen(removalPlan(game, asset(name)))).toEqual([{ title: 'cave', how: ['방 재료로 고른 벽'], view: 'room' }])
  room('cave', { wallSets: [], unusedWallSets: [name] }, { wallSets: [name] })
  expect(removalPlan(game, asset(name)).uses).toEqual([])
  room('cave', { walls: [[name]], unusedWallSets: [name] }, { wallSets: [name] })
  expect(seen(removalPlan(game, asset(name)))).toEqual([{ title: 'cave', how: ['벽'], view: 'room' }])
})

it('keeps an effect made in the game while a skill has it, and archives it after (was 삭제)', () => {
  put('assets/effects/small-ring/effect.json', { version: 2, id: 'small-ring', name: '작은 고리', layers: [] })
  put('assets/skills/slash/skill.json', { id: 'slash', name: '내려찍기', character: 'knight', effects: [{ effect: 'small-ring', at: 'hit' }] })
  const target: RemovalTarget = { type: 'effect', id: 'small-ring' }
  expect(seen(removalPlan(game, target))).toEqual([{ title: '내려찍기', how: ['스킬에 붙인 이펙트'], view: 'skill' }])
  expect(removeAsset(game, target, true)).toMatchObject({ ok: false })
  put('assets/skills/slash/skill.json', { id: 'slash', name: '내려찍기', character: 'knight', effects: [] })
  const before = tree()
  const id = removed(target)
  expect(existsSync(join(game, 'assets/effects/small-ring'))).toBe(false)
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(tree()).toEqual(before)
})

it('matches a plain name only as a whole path part or string', () => {
  expect(namedIn('load("res://assets/characters/rock/rock.png")', 'rock')).toBe(true)
  expect(namedIn('const A = "rock"', 'rock')).toBe(true)
  expect(namedIn('# a rock here\nvar rock = "rocky" + "big_rock"', 'rock')).toBe(false)
  const aixel = aixelAssetName(character.assetId)
  expect(namedIn(`load(${aixel})`, aixel)).toBe(true)
  expect(namedIn(`${aixel}0`, aixel)).toBe(false)
})

it.each(['art/make/cave/05-map/placement.json', 'assets/characters/cave/map.json', '.workbench/room-drafts/cave--1.json', 'workbench-characters.json',
  'workbench-weapons.json', 'workbench-skills.json', 'workbench-screen.json', 'assets/skills/slash/skill.json', 'assets/effect-sets/burst/set.json'
])('says a broken %s could not be read and removes nothing', (path) => {
  const { name } = prop()
  put(path, '{ broken')
  const before = tree()
  expect(removalPlan(game, asset(name)).unread.map((entry) => entry.path)).toEqual([path])
  expect(removeAsset(game, asset(name), true)).toMatchObject({ ok: false })
  expect(tree()).toEqual(before)
})

it('takes a character with the skills only it uses, and its settings, when asked to', () => {
  const { name } = hero()
  put('assets/skills/slash/skill.json', { id: 'slash', name: '베기', character: name, effects: [] })
  put('art/make/.paths/.skill-links/slash.json', { version: 1 })
  const mine = { hp: 7, keys: { Z: 'slash' } }
  put('workbench-characters.json', { version: 1, characters: { [name]: mine, boss: { hp: 3 } } })
  put('workbench-skills.json', { version: 1, skills: {}, projectileEffects: { slash: 'spark', other: 'spark' } })
  put('.workbench/equipment.json', { version: 1, held: { [name]: 'sword' } })
  const before = tree()
  expect(removalPlan(game, asset(name))).toMatchObject({ kind: 'character', uses: [], skills: [{ id: 'slash', name: '베기' }] })
  expect(removeAsset(game, asset(name), false)).toMatchObject({ ok: false })
  expect(tree()).toEqual(before)
  const id = removed(asset(name), true)
  expect(existsSync(join(game, 'assets/skills/slash'))).toBe(false)
  expect(read('workbench-characters.json')).toEqual({ version: 1, characters: { boss: { hp: 3 } } })
  expect(read('workbench-skills.json').projectileEffects).toEqual({ other: 'spark' })
  // Someone changes the same file while it is away: that stays, and only what was taken comes back.
  put('workbench-characters.json', { version: 1, characters: { boss: { hp: 9 }, guest: { hp: 1 } } })
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(read('workbench-characters.json')).toEqual({ version: 1, characters: { boss: { hp: 9 }, guest: { hp: 1 }, [name]: mine } })
  const after = tree()
  for (const path of Object.keys(before)) if (path !== 'workbench-characters.json') expect(after[path], path).toBe(before[path])
})

it('keeps a skill that something else uses in the way, naming who', () => {
  const { name } = hero()
  put('assets/skills/slash/skill.json', { id: 'slash', name: '베기', character: name })
  put('workbench-weapons.json', { version: 1, weapons: { sword: { skill: 'slash' } } })
  put('workbench-skills.json', { version: 1, skills: { player_slash: { skill: 'slash', path: 'res://assets/skills/slash/skill.json' } } })
  put('scripts/hero.gd', 'load("res://assets/skills/slash/skill.json")')
  expect(removalPlan(game, asset(name))).toMatchObject({ skills: [], uses: [{ title: '베기',
    how: ['이 캐릭터의 스킬', '게임에서 「player_slash」로 부름', '「sword」도 씀', 'hero.gd에서 씀'], open: { view: 'skill', id: 'slash' } }] })
})

it('takes an effect set with its effects, but not one another set shares', () => {
  const set = effectSet()
  const target: RemovalTarget = { type: 'effect-set', id: basename(set.dir) }
  put('assets/skills/fire/skill.json', { id: 'fire', name: '불', character: 'mage', effects: [{ effect: set.cast }] })
  expect(seen(removalPlan(game, target))).toEqual([{ title: '불', how: ['스킬에 붙인 이펙트'], view: 'skill' }])
  expect(seen(removalPlan(game, { type: 'effect', id: set.travel }))).toEqual([{ title: '시험 effect-set', how: ['이 세트에 든 이펙트'], view: 'effect-set' }])
  rmSync(join(game, 'assets/skills/fire'), { recursive: true })
  const before = tree()
  const id = removed(target)
  for (const effect of [set.cast, set.travel]) expect(existsSync(join(game, 'assets/effects', effect))).toBe(false)
  for (const member of set.members) expect(existsSync(join(game, '.workbench/aixel-imports', member))).toBe(false)
  expect(isNew(set.assetId)).toBe(true)
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(tree()).toEqual(before)
  put('assets/effect-sets/other/set.json', { name: '다른 세트', phases: { cast: set.cast } })
  removed(target)
  expect(existsSync(join(game, 'assets/effects', set.cast))).toBe(true)
  expect(existsSync(join(game, 'assets/effects', set.travel))).toBe(false)
})

it('takes the maker folder of a character that was moved to aixel', () => {
  const { name, dir, assetId } = hero()
  put('art/make/old_hero/aixel-managed.json', { version: 1, managedBy: 'aixel', libraryId: character.libraryId, assetId, name: 'old_hero', registeredDir: dir,
    migratedAt: '2026-01-01T00:00:00.000Z', exportVersion: 1, motions: {}, gameFiles: {} })
  const before = tree()
  const id = removed(asset(name))
  expect(existsSync(join(game, 'art/make/old_hero'))).toBe(false)
  expect(isNew(assetId)).toBe(true)
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(tree()).toEqual(before)
})

/** Runs `act` over and over, dying one step later each time, until it gets through. */
function dyingAtEachStep(act: (checkpoint: (step: string) => void) => void, check: (step: string) => void): string[] {
  const steps: string[] = []
  for (let stop = 0; ; stop++) {
    let count = 0
    try { act((step) => { if (count++ === stop) { steps.push(step); throw new Error('앱이 꺼짐') } }) } catch (error) {
      if (!(error instanceof Error) || error.message !== '앱이 꺼짐') throw error
      check(steps.at(-1)!)
      continue
    }
    return steps
  }
}

it('puts everything back when the app dies at any step of removing, and into the archive for any step of restoring', () => {
  const { name } = hero()
  put('assets/skills/slash/skill.json', { id: 'slash', name: '베기', character: name })
  put('workbench-characters.json', '{"version":1,   "characters":{"' + name + '":{"hp":7},"boss":{"hp":3}}}')
  put('.workbench/judgments.json', { assets: {}, fps: { [`${name}/walk`]: 9 } })
  const whole = tree()
  let id = ''
  const removing = dyingAtEachStep((checkpoint) => {
    const result = removeAsset(game, asset(name), true, checkpoint)
    if (result.ok) id = result.id
  }, (step) => {
    expect(removedAssets(game), step).toEqual({ items: [], unread: [] })
    expect(tree(), step).toEqual(whole)
  })
  expect(removing).toEqual(['prepared', 'recorded', 'move', 'move', 'move', 'shared', 'shared'])

  const away = tree()
  const files = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([path]) => !path.endsWith('record.json')))
  const restoring = dyingAtEachStep((checkpoint) => { restoreAsset(game, id, checkpoint) }, (step) => {
    // Everything was back in the game already: recovery only clears the archive. Taken out again for the last round.
    if (step === 'restored') {
      expect(removedAssets(game)).toEqual({ items: [], unread: [] })
      expect(tree()).toEqual(whole)
      id = removed(asset(name), true)
      return
    }
    expect(removedAssets(game).items, step).toMatchObject([{ id }])
    expect(files(tree()), step).toEqual(files(away))
  })
  expect(restoring).toEqual(['recorded', 'move', 'move', 'move', 'shared', 'shared', 'restored'])
  expect(removedAssets(game)).toEqual({ items: [], unread: [] })
  expect(tree()).toEqual(whole)
}, 60_000)

it('puts only the cut entries back when a settings file changed after the app died', () => {
  const { name } = hero()
  put('workbench-characters.json', { version: 1, characters: { [name]: { hp: 7 }, boss: { hp: 3 } } })
  expect(() => removeAsset(game, asset(name), false, (step) => { if (step === 'shared') throw new Error('앱이 꺼짐') })).toThrow('앱이 꺼짐')
  put('workbench-characters.json', { version: 1, characters: { boss: { hp: 100 } } })
  expect(removedAssets(game).items).toEqual([])
  expect(read('workbench-characters.json')).toEqual({ version: 1, characters: { boss: { hp: 100 }, [name]: { hp: 7 } } })
  expect(removalPlan(game, asset(name)).kind).toBe('character')
})

it('touches nothing when a folder took the place meanwhile, and keeps the archive', () => {
  const { name, dir } = prop()
  expect(() => removeAsset(game, asset(name), false, (step) => { if (step === 'move') throw new Error('앱이 꺼짐') })).toThrow('앱이 꺼짐')
  put(`${dir}/other.txt`, '다른 폴더')
  const before = tree()
  expect(removedAssets(game).items[0].problem).toContain('되돌리지 못했습니다')
  expect(tree()).toEqual(before)
  const other = prop()
  expect(removeAsset(game, asset(other.name), false)).toMatchObject({ ok: false, message: expect.stringContaining('건드리지 않았습니다') })
  rmSync(join(game, dir), { recursive: true })
  expect(removedAssets(game).items).toEqual([])
  expect(existsSync(join(game, dir, 'prop.json'))).toBe(true)
})

it('restores from an archive that was copied with the game, whose folders have new numbers', () => {
  const { name, dir } = prop()
  const before = tree()
  const id = removed(asset(name))
  const copy = join(root, 'copy')
  cpSync(game, copy, { recursive: true })
  rmSync(game, { recursive: true })
  renameSync(copy, game)
  expect(restoreAsset(game, id)).toEqual({ ok: true })
  expect(existsSync(join(game, dir))).toBe(true)
  expect(tree()).toEqual(before)
})
