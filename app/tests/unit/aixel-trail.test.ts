// W219: a v4 character bundle carries a snake's head, body and tail (docs: _lead/w219/contract.md).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { applyAixelImport, importAixelBundle, planAixelImport, recoverAixelImports } from '../../src/main/assets/aixelImport'
import { readAixelBundle } from '../../src/main/assets/aixelBundle'
import { aixelMaker } from '../../src/main/assets/aixelIdentity'
import { readAssetLayout } from '../../src/main/assets/layout'
import { registrationRecordPath } from '../../src/main/assets/registrationState'
import { readLibraryView } from '../../src/main/aixel/library'
import { sha256 } from '../../src/main/infra/jsonStore'
import { productionSettings, saveGameMake } from '../../src/main/productionFiles'
import { carryAnswers } from '../../src/renderer/assets/aixel/carry'
import type { AixelImportApply, AixelImportPlan } from '../../src/shared/aixelImport'
import { trailWay } from '../../src/shared/characterStage'
import type { MovementTrail, SnakeTrail, WalkTrail } from '../../src/shared/snakeTrail'
import fixture from '../fixtures/aixel-bundle/export.json'
import { SNAKE as snake, SNAKE_PARTS as parts, WALK as walk, sendSnake, snakePicture as picture, snakeRed, type SentSnake, type SnakePart as Part } from '../fixtures/aixel-snake'

const fixtureDir = fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url))
const dir = 'assets/characters/aixel_2vf0nqje8094qauf01sebn48t6'
const basis = '기준그림.png'
let root: string, game: string, bundle: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-trail-'))
  game = join(root, 'game')
  bundle = join(root, 'bundle')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  cpSync(fixtureDir, bundle, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const send = (exportVersion: number, sent: SentSnake = {}, folder = bundle) => sendSnake(folder, readFileSync(join(fixtureDir, basis)), exportVersion, sent)
const apply = (plan: AixelImportPlan, answers: AixelImportApply['answers'] = {}) => applyAixelImport(game, { bundle: plan.bundle,
  planHash: plan.planHash, comparison: plan.comparison, answers, gameValues: plan.suggested ?? undefined })
const inGame = (name: string) => join(game, dir, name)
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
const trailInGame = () => json(inGame('asset.json')).trail as SnakeTrail | undefined
const red = (part: Part) => snakeRed(inGame(`trail-${part}.png`))
const paint = (part: Part, value: number, [width, height] = [snake[part].width, snake[part].height]) => writeFileSync(inGame(`trail-${part}.png`), picture(width, height, value))
const editTrail = (change: (trail: SnakeTrail) => void) => {
  const asset = json(inGame('asset.json'))
  change(asset.trail as SnakeTrail)
  writeFileSync(inGame('asset.json'), JSON.stringify(asset))
}
const state = (plan: AixelImportPlan, part: Part) => plan.files.find(file => file.path === `trail-${part}.png`)?.state
const fileChoice = (part: Part) => 'file:trail-' + part + '.png'
const settingsFile = 'workbench-characters.json'
const follow = (enabled = true) => {
  const text = JSON.stringify({ version: 1, characters: { [dir.split('/').at(-1)!]: { trail: { enabled, count: 6, box: [-8, -8, 8, 8] } } } })
  writeFileSync(join(game, settingsFile), text)
  return text
}
/** A v3 bundle: aixel never puts the trail in one that carries a 모형. */
const sendModel = (exportVersion: number) => send(exportVersion, { trail: null, version: 3, files: { 'walk.png': picture(32, 32, 5) },
  motions: { walk: { frameWidth: 32, frameHeight: 32, frameCount: 1, pictureSource: 'model' } } })
const keepTrail = { 'removed-trail': { kind: 'removed-trail', pick: 'keep' } } as const
const trailChoices = (plan: AixelImportPlan) => plan.choices.filter(choice => choice.kind !== 'removed-motion').map(choice => choice.id)

it('installs the three pictures and the points as they were sent, and adds only the first controls', () => {
  expect(saveGameMake(productionSettings(game), 'top-down', 16, 2)).toEqual({ ok: true })
  send(1)
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'first-install', choices: [], bundleSummary: { trail: { count: 9, parts: parts.map(part => ({ part })) } } })
  expect(apply(plan)).toMatchObject({ status: 'installed' })
  expect(trailInGame()).toEqual(snake)
  expect(json(inGame('asset.json')).version).toBe(1)
  for (const part of parts) expect(readFileSync(inGame(`trail-${part}.png`))).toEqual(readFileSync(join(bundle, `trail-${part}.png`)))
  expect(json(join(game, settingsFile)).characters).toEqual({ [dir.split('/').at(-1)!]: { earlyAttack: true } })
  expect(readAssetLayout(join(game, dir))).toMatchObject({ trail: snake, issue: null })
  expect(planAixelImport(bundle, game).status).toBe('same')
})

it('lists a v4 character in the library', () => {
  const library = join(root, 'library')
  mkdirSync(join(library, 'exports'), { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: fixture.libraryId, name: '시험' }))
  send(1, {}, join(library, 'exports', fixture.assetId))
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })).toMatchObject({ entries: [{ kind: 'character', status: 'new' }] })
})

it('reads an ordinary character exactly as before', () => {
  cpSync(fixtureDir, bundle, { recursive: true })
  const read = readAixelBundle(bundle)
  expect(read).toMatchObject({ kind: 'character', trail: null })
  importAixelBundle(bundle, game)
  expect(json(inGame('asset.json'))).not.toHaveProperty('trail')
  expect(json(join(game, registrationRecordPath(aixelMaker(fixture.assetId))))).not.toHaveProperty('aixelBundleTrail')
  expect(readAssetLayout(join(game, dir))).not.toHaveProperty('trailIssue')
})

it.each<[string, SentSnake, string]>([
  ['v4 without a trail', { trail: null, version: 4 }, '몸통 수'],
  ['a trail in v2', { version: 2 }, 'v4 묶음에만'],
  ['a trail in v1', { version: 1 }, 'v4 묶음에만'],
  ['too few bodies', { trail: { ...snake, count: 2 } }, '몸통 수'],
  ['a point outside the picture', { trail: { ...snake, head: { ...snake.head, back: [32, 16] } } }, '연결점'],
  ['a body with no length', { trail: { ...snake, body: { ...snake.body, back: [18, 8] } } }, '연결점'],
  ['a missing picture', { files: { 'trail-tail.png': null } }, 'trail-tail.png'],
  ['a picture of another size', { files: { 'trail-head.png': picture(31, 32, 10) } }, '31×32'],
  ['a blank picture', { files: { 'trail-body.png': picture(20, 16, 10, 0) } }, '비어'],
  ['a picture file over 4 MB', { files: { 'trail-body.png': Buffer.concat([picture(20, 16, 10), Buffer.alloc(4 * 1024 * 1024)]) } }, '4MB'],
  ['a file that is not a PNG', { files: { 'trail-body.png': Buffer.from('not a png') } }, '읽을 수 없습니다'],
  ['an unknown extra file', { files: { 'trail-wing.png': picture(4, 4, 10) } }, '파일 목록'],
  ['a motion with a part\'s name', { motions: { 'trail-head': { frameWidth: 32, frameHeight: 32, frameCount: 1 } } }, '이름이 같은']
])('refuses %s and writes nothing', (_name, sent, why) => {
  send(1, sent)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining(why) })
  expect(existsSync(join(game, dir))).toBe(false)
})

it('stops on a picture changed after sending and keeps the installed one', () => {
  send(1)
  importAixelBundle(bundle, game)
  send(2, { red: { body: 99 } })
  writeFileSync(join(bundle, 'trail-body.png'), picture(20, 16, 50))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('SHA-256') })
  expect(red('body')).toBe(10)
})

it('adds a trail to a character installed without one, then takes two untouched updates', () => {
  send(1, { trail: null })
  importAixelBundle(bundle, game)
  send(2)
  let plan = planAixelImport(bundle, game)
  expect([plan.status, plan.choices, state(plan, 'head')]).toEqual(['update', [], 'bundle-added'])
  expect(apply(plan)).toMatchObject({ status: 'updated', received: expect.arrayContaining(['뱀의 머리 그림과 연결점']) })
  const wider: SnakeTrail = { ...snake, count: 11, body: { width: 24, height: 16, front: [22, 8], back: [2, 8] } }
  send(3, { trail: wider, red: { body: 77 } })
  plan = planAixelImport(bundle, game)
  expect([plan.choices, state(plan, 'head'), state(plan, 'body')]).toEqual([[], 'unchanged', 'bundle-changed'])
  expect(apply(plan)).toMatchObject({ received: expect.arrayContaining(['기본 몸통 수 9 → 11마디', '뱀의 몸통 그림과 연결점']) })
  expect(trailInGame()).toEqual(wider)
  expect(red('body')).toBe(77)
})

it('keeps a picture edited in the game over two updates that leave that part alone', () => {
  send(1)
  importAixelBundle(bundle, game)
  paint('head', 200)
  for (const edition of [2, 3]) {
    send(edition, { red: { tail: edition * 20 } })
    const plan = planAixelImport(bundle, game)
    expect(plan.choices).toEqual([])
    expect(apply(plan)).toMatchObject({ status: 'updated' })
    expect([red('head'), red('tail')]).toEqual([200, edition * 20])
  }
})

it('asks when both sides changed a part, and keeps the picture with its own points', () => {
  send(1)
  importAixelBundle(bundle, game)
  paint('body', 200)
  const wider: SnakeTrail = { ...snake, body: { width: 24, height: 16, front: [22, 8], back: [2, 8] } }
  send(2, { trail: wider, red: { body: 77, tail: 55 } })
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'file', id: fileChoice('body'), trail: { part: 'body', pointsDiffer: true } }])
  expect(apply(plan)).toMatchObject({ status: 'needs-choices', missing: [fileChoice('body')] })
  expect(red('tail')).toBe(10)
  expect(apply(plan, { [fileChoice('body')]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['뱀의 몸통 그림과 연결점']) })
  expect([red('body'), red('tail'), trailInGame()]).toEqual([200, 55, snake])
  // The kept part stays without asking while aixel leaves it alone, and is asked about again once it changes.
  send(3, { trail: wider, red: { body: 77, tail: 56 } })
  let next = planAixelImport(bundle, game)
  expect(next.choices).toEqual([])
  expect(apply(next)).toMatchObject({ status: 'updated' })
  expect([red('body'), trailInGame()]).toEqual([200, snake])
  paint('body', 201)
  send(4, { trail: wider, red: { body: 78, tail: 56 } })
  next = planAixelImport(bundle, game)
  expect(apply(next, { [fileChoice('body')]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  expect([red('body'), trailInGame()]).toEqual([78, wider])
})

it('keeps points and a body count edited in asset.json, and asks when aixel moved the same points', () => {
  send(1)
  importAixelBundle(bundle, game)
  editTrail(trail => { trail.count = 5; trail.head.back = [4, 16] })
  send(2, { trail: { ...snake, count: 12 } })
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['기본 몸통 수 5마디', '뱀의 머리 그림과 연결점']) })
  expect(trailInGame()).toEqual({ ...snake, count: 5, head: { ...snake.head, back: [4, 16] } })
  editTrail(trail => { trail.head.back = [5, 16] })
  send(3, { trail: { ...snake, count: 12, head: { ...snake.head, back: [6, 16] } } })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id: fileChoice('head'), trail: { part: 'head', pointsDiffer: true } }])
})

it('puts back a deleted picture and points that cannot be read on the next update', () => {
  send(1)
  importAixelBundle(bundle, game)
  rmSync(inGame('trail-tail.png'))
  editTrail(trail => { trail.head.back = [99, 99] })
  expect(readAssetLayout(join(game, dir))).toMatchObject({ trailIssue: expect.any(String) })
  send(2)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  expect(trailInGame()).toEqual(snake)
  expect(red('tail')).toBe(10)
})

it('never overwrites an edited picture that no longer fits its points without asking', () => {
  send(1)
  importAixelBundle(bundle, game)
  paint('head', 200, [40, 40])
  send(2)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ id: fileChoice('head'), keepGameDisabledReason: expect.stringContaining('40×40') }])
  expect(apply(plan, { [fileChoice('head')]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'needs-choices' })
  expect(red('head')).toBe(200)
  expect(apply(plan, { [fileChoice('head')]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  expect(red('head')).toBe(10)
})

it.each(['keep', 'delete'] as const)('asks before a bundle with the basic motions only takes the trail away (%s)', pick => {
  send(1)
  importAixelBundle(bundle, game)
  const settings = follow()
  send(2, { trail: null })
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([{ kind: 'removed-trail', id: 'removed-trail', uses: [{ file: settingsFile, label: expect.stringContaining('지나온 길 따라가기') }] }])
  expect(parts.map(part => state(plan, part))).toEqual(['bundle-removed', 'bundle-removed', 'bundle-removed'])
  expect(apply(plan)).toMatchObject({ status: 'needs-choices', missing: ['removed-trail'] })
  expect(apply(plan, { 'removed-trail': { kind: 'removed-trail', pick } })).toMatchObject({ status: 'updated' })
  expect(trailInGame()).toEqual(pick === 'keep' ? snake : undefined)
  expect(parts.map(part => existsSync(inGame(`trail-${part}.png`)))).toEqual(Array(3).fill(pick === 'keep'))
  expect(readFileSync(join(game, 'workbench-characters.json'), 'utf8')).toBe(settings)
  // Asked once: a later basic bundle leaves the kept pictures, and a new trail comes back.
  send(3, { trail: null })
  const basic = planAixelImport(bundle, game)
  expect(basic.choices).toEqual([])
  expect(apply(basic)).toMatchObject({ status: 'updated' })
  expect(trailInGame()).toEqual(pick === 'keep' ? snake : undefined)
  send(4, { red: { head: 44 } })
  // The kept head was never edited in the game, so the new one goes in like any other update.
  const back = planAixelImport(bundle, game)
  expect([back.choices, state(back, 'head'), state(back, 'body')]).toEqual([[], ...pick === 'keep' ? ['bundle-changed', 'unchanged'] : ['bundle-added', 'bundle-added']])
  expect(apply(back)).toMatchObject({ status: 'updated' })
  expect(red('head')).toBe(44)
})

it('leaves the snake alone when aixel sends a 모형, and compares the next trail as if it had not been sent', () => {
  send(1)
  importAixelBundle(bundle, game)
  const settings = follow()
  const files = parts.map(part => readFileSync(inGame(`trail-${part}.png`)))
  for (const edition of [2, 3]) {
    sendModel(edition)
    const plan = planAixelImport(bundle, game)
    expect(trailChoices(plan)).toEqual([])
    expect(parts.map(part => state(plan, part))).toEqual(['unchanged', 'unchanged', 'unchanged'])
    expect(apply(plan)).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['뱀의 머리·몸통·꼬리 그림과 연결점']) })
    expect(trailInGame()).toEqual(snake)
    expect(parts.map(part => readFileSync(inGame(`trail-${part}.png`)))).toEqual(files)
    expect(readFileSync(join(game, settingsFile), 'utf8')).toBe(settings)
  }
  send(4, { red: { head: 90 } })
  const plan = planAixelImport(bundle, game)
  expect([trailChoices(plan), parts.map(part => state(plan, part))]).toEqual([[], ['bundle-changed', 'unchanged', 'unchanged']])
  importAixelBundle(bundle, game)
  expect([red('head'), red('body')]).toEqual([90, 10])
})

it.each<[string, () => void]>([
  ['a 모형', () => { sendModel(2); importAixelBundle(bundle, game) }],
  ['the basic motions', () => { send(2, { trail: null }); expect(apply(planAixelImport(bundle, game), keepTrail)).toMatchObject({ status: 'updated' }) }],
  ['another part', () => { send(2, { red: { tail: 60 } }); importAixelBundle(bundle, game) }]
])('still asks before covering a part edited in the game once %s came in between', (_name, between) => {
  send(1)
  importAixelBundle(bundle, game)
  paint('head', 200)
  editTrail(trail => { trail.count = 5; trail.body.back = [3, 8] })
  between()
  expect([red('head'), trailInGame()]).toEqual([200, { ...snake, count: 5, body: { ...snake.body, back: [3, 8] } }])
  send(3, { trail: { ...snake, count: 12, body: { ...snake.body, back: [4, 8] } }, red: { head: 90, tail: 60 } })
  const plan = planAixelImport(bundle, game)
  expect(trailChoices(plan)).toEqual([fileChoice('head'), fileChoice('body')])
  expect(plan.files.find(file => file.path === 'trail-head.png')?.pixels?.game).toBeGreaterThan(0)
  expect(apply(plan, { [fileChoice('head')]: { kind: 'file', pick: 'keep-game' }, [fileChoice('body')]: { kind: 'file', pick: 'take-bundle' } }))
    .toMatchObject({ status: 'updated', kept: expect.arrayContaining(['기본 몸통 수 5마디']) })
  expect([red('head'), red('tail'), trailInGame()]).toEqual([200, 60, { ...snake, count: 5, body: { ...snake.body, back: [4, 8] } }])
  // The answer holds until aixel changes that part again.
  send(4, { trail: { ...snake, count: 12, body: { ...snake.body, back: [4, 8] } }, red: { head: 90, tail: 61 } })
  expect(trailChoices(planAixelImport(bundle, game))).toEqual([])
  importAixelBundle(bundle, game)
  send(5, { trail: { ...snake, count: 12, body: { ...snake.body, back: [4, 8] } }, red: { head: 91, tail: 61 } })
  const last = planAixelImport(bundle, game)
  expect(trailChoices(last)).toEqual([fileChoice('head')])
  expect(last.files.find(file => file.path === 'trail-head.png')?.pixels?.game).toBeGreaterThan(0)
})

it('asks about the basic motions once, whether a 모형 came before or after the answer', () => {
  send(1)
  importAixelBundle(bundle, game)
  sendModel(2)
  importAixelBundle(bundle, game)
  const basic = (edition: number) => { send(edition, { trail: null }); return planAixelImport(bundle, game) }
  let plan = basic(3)
  expect(plan.choices.find(choice => choice.kind === 'removed-trail')).toEqual({ kind: 'removed-trail', id: 'removed-trail', uses: [] })
  expect(apply(plan, keepTrail)).toMatchObject({ status: 'updated' })
  sendModel(4)
  importAixelBundle(bundle, game)
  expect(trailChoices(basic(5))).toEqual([])
  importAixelBundle(bundle, game)
  // Sent once more, it is asked about again.
  send(6)
  importAixelBundle(bundle, game)
  plan = basic(7)
  expect(trailChoices(plan)).toEqual(['removed-trail'])
  expect(apply(plan, { 'removed-trail': { kind: 'removed-trail', pick: 'delete' } })).toMatchObject({ status: 'updated' })
  expect(trailInGame()).toBeUndefined()
  sendModel(8)
  importAixelBundle(bundle, game)
  expect(existsSync(inGame('trail-head.png'))).toBe(false)
  send(9, { red: { head: 70 } })
  importAixelBundle(bundle, game)
  expect([red('head'), trailInGame()]).toEqual([70, snake])
})

it('puts back a part deleted in the game after a 모형 came in between', () => {
  send(1)
  importAixelBundle(bundle, game)
  rmSync(inGame('trail-tail.png'))
  sendModel(2)
  importAixelBundle(bundle, game)
  expect(existsSync(inGame('trail-tail.png'))).toBe(false)
  send(3)
  importAixelBundle(bundle, game)
  expect([red('tail'), trailInGame()]).toEqual([10, snake])
})

it('says that the game follows the trail only while it is turned on, and drops the answer when that changes', () => {
  send(1)
  importAixelBundle(bundle, game)
  const settings = follow(false)
  send(2, { trail: null })
  const off = planAixelImport(bundle, game)
  expect(off.choices).toEqual([{ kind: 'removed-trail', id: 'removed-trail', uses: [] }])
  const answers = { 'removed-trail': { kind: 'removed-trail', pick: 'delete' } } as const
  follow()
  expect(apply(off, answers)).toMatchObject({ status: 'stale' })
  expect(carryAnswers(off, planAixelImport(bundle, game), answers)).toEqual({})
  for (const text of ['not json', settings.slice(0, -1)]) {
    writeFileSync(join(game, settingsFile), text)
    expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'removed-trail', uses: [] }])
  }
})

it('stops a snake sent to this game with a colour outside its palette', () => {
  bundle = join(root, 'library/exports-by-game/A', fixture.assetId)
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/game-id.json'), JSON.stringify({ version: 1, id: 'A', folder: realpathSync(game) }))
  expect(saveGameMake(productionSettings(game), 'top-down', 16, 2)).toEqual({ ok: true })
  const { data } = PNG.sync.read(readFileSync(join(fixtureDir, basis)))
  const colors = new Set(['10 150 90'])
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]) colors.add(data.subarray(i, i + 3).join(' '))
  writeFileSync(join(game, 'game.gpl'), ['GIMP Palette', ...colors].join('\n'))
  const settings = join(game, '.workbench/settings.json')
  writeFileSync(settings, JSON.stringify({ ...(existsSync(settings) ? json(settings) : {}), palette: 'game.gpl' }))
  const manifest = { targetProfile: { gameId: 'A', version: 1 }, targetCamera: 'top-down' }
  send(1, { manifest, red: { tail: 11 } })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('trail-tail.png에 현재 게임 팔레트 밖 색') })
  expect(existsSync(join(game, dir))).toBe(false)
  send(1, { manifest })
  importAixelBundle(bundle, game)
  expect(trailInGame()).toEqual(snake)
})

it('adds the trail to a character moved in by aixel migrate, in its own folder', () => {
  send(1, { trail: null })
  importAixelBundle(bundle, game)
  const old = 'assets/characters/old-snake', lock = join(game, 'art/make/old-snake')
  renameSync(join(game, dir), join(game, old))
  rmSync(join(game, old, '.workbench-registration'))
  rmSync(join(game, aixelMaker(fixture.assetId)), { recursive: true })
  mkdirSync(lock, { recursive: true })
  writeFileSync(join(lock, 'aixel-managed.json'), JSON.stringify({ version: 1, managedBy: 'aixel', libraryId: fixture.libraryId, assetId: fixture.assetId,
    name: 'old-snake', registeredDir: old, exportVersion: 1, migratedAt: '2026-12-01T00:00:00.000Z', motions: { 기준그림: fixture.motions.기준그림.motionId },
    gameFiles: Object.fromEntries(['asset.json', basis].map(name => [name, sha256(readFileSync(join(game, old, name)))])) }))
  send(2)
  const plan = planAixelImport(bundle, game)
  expect([plan.installed, plan.choices, state(plan, 'head')]).toMatchObject([{ asset: 'old-snake', base: 'migrate' }, [], 'bundle-added'])
  expect(apply(plan)).toMatchObject({ status: 'updated', dir: old })
  expect(json(join(game, old, 'asset.json')).trail).toEqual(snake)
  expect(existsSync(join(game, dir))).toBe(false)
  send(3, { red: { head: 77 } })
  importAixelBundle(bundle, game)
  expect(snakeRed(join(game, old, 'trail-head.png'))).toBe(77)
})

it('asks about a picture of the same name that the game already had', () => {
  send(1, { trail: null })
  importAixelBundle(bundle, game)
  paint('head', 200)
  send(2)
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id: fileChoice('head'), keepGameDisabledReason: expect.any(String) }])
  expect(red('head')).toBe(200)
})

it('stops when the game has a motion with a part\'s name, and when a basic bundle would put one over a kept part', () => {
  const motions = { 'trail-head': { frameWidth: 32, frameHeight: 32, frameCount: 1 } }
  const files = { 'trail-head.png': picture(32, 32, 200) }
  send(1, { trail: null, motions, files })
  importAixelBundle(bundle, game)
  send(2)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('trail-head') })
  expect(red('head')).toBe(200)

  rmSync(game, { recursive: true })
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  send(1)
  importAixelBundle(bundle, game)
  send(2, { trail: null })
  expect(apply(planAixelImport(bundle, game), { 'removed-trail': { kind: 'removed-trail', pick: 'keep' } })).toMatchObject({ status: 'updated' })
  send(3, { trail: null, motions, files })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('trail-head') })
  expect(red('head')).toBe(10)
})

it.each(['after-originals', 'after-publish'] as const)('puts the old pictures and points back when an update stops at %s', phase => {
  send(1)
  importAixelBundle(bundle, game)
  const files = ['asset.json', ...parts.map(part => `trail-${part}.png`)]
  const before = files.map(name => readFileSync(inGame(name)))
  send(2, { trail: { ...snake, count: 4 }, red: { head: 90, body: 91, tail: 92 } })
  expect(() => importAixelBundle(bundle, game, point => { if (point === phase) throw new Error('interrupted') })).toThrow('interrupted')
  expect(recoverAixelImports(game)).toEqual([{ assetId: fixture.assetId, state: 'restored' }])
  expect(files.map(name => readFileSync(inGame(name)))).toEqual(before)
})

it.each(['side', 'quarter'] as const)('allows movement in %s and drops an answer once the picture changes again', camera => {
  expect(saveGameMake(productionSettings(game), camera, 16, 2)).toEqual({ ok: true })
  send(1)
  expect((planAixelImport(bundle, game).notes ?? []).join(' ')).not.toContain('탑다운 게임에서만')
  importAixelBundle(bundle, game)
  send(2, { trail: null })
  const before = planAixelImport(bundle, game)
  const answers = { 'removed-trail': { kind: 'removed-trail', pick: 'delete' } } as const
  expect(carryAnswers(before, planAixelImport(bundle, game), answers)).toEqual(answers)
  paint('head', 200)
  expect(carryAnswers(before, planAixelImport(bundle, game), answers)).toEqual({})
})

// ── a walker: thighs and shins in the head and tail slots, legs on the body ──
const setChoice = 'file:trail-kinds'
const sendWalk = (exportVersion: number, sent: SentSnake = {}) => send(exportVersion, { trail: walk, ...sent })
const walkInGame = () => json(inGame('asset.json')).trail as MovementTrail | undefined
const editWalk = (change: (trail: WalkTrail) => void) => editTrail(trail => change(trail as unknown as WalkTrail))
const paintWalk = (part: Part, value: number) => writeFileSync(inGame(`trail-${part}.png`), picture(walk[part].width, walk[part].height, value))
const reds = () => parts.map(red)
const followWalk = (box = [-16, -12, 16, 12]) => writeFileSync(join(game, settingsFile), JSON.stringify({ version: 1,
  characters: { [dir.split('/').at(-1)!]: { trail: { enabled: true, box } } } }))

it('installs a walker as it was sent, with its legs and stride', () => {
  sendWalk(1)
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'first-install', choices: [], bundleSummary: { trail: { kind: 'walk', count: 4, stride: 24 } } })
  expect(apply(plan)).toMatchObject({ status: 'installed' })
  expect(walkInGame()).toEqual(walk)
  expect(readAssetLayout(join(game, dir))).toMatchObject({ trail: walk, issue: null })
  for (const part of parts) expect(readFileSync(inGame(`trail-${part}.png`))).toEqual(readFileSync(join(bundle, `trail-${part}.png`)))
  expect(json(join(game, registrationRecordPath(aixelMaker(fixture.assetId))))).toMatchObject({ aixelBundleTrail: walk })
  expect(planAixelImport(bundle, game).status).toBe('same')
})

it.each<[string, SentSnake, string]>([
  ['a walker in v2', { version: 2 }, 'v4 묶음에만'],
  ['three legs', { trail: { ...walk, count: 3 } }, '보행의 다리 수'],
  ['fewer legs than counted', { trail: { ...walk, legs: walk.legs.slice(0, 2) } }, '보행의 다리 수'],
  ['a stride of nothing', { trail: { ...walk, stride: 0 } }, '보폭'],
  ['a hip off the body', { trail: { ...walk, legs: [{ ...walk.legs[0], hip: [32, 4] }, ...walk.legs.slice(1)] } }, '연결점'],
  ['a thigh with both joints in one place', { trail: { ...walk, head: { ...walk.head, back: [1, 4] } } }, '연결점'],
  ['a key nobody knows', { trail: { ...walk, gait: 'trot' } }, '보행의 다리 수'],
  ['another way of moving', { trail: { ...walk, kind: 'roll' } }, '움직임 종류'],
  ['a thigh of another size', { files: { 'trail-head.png': picture(17, 8, 10) } }, '17×8'],
  ['a blank shin', { files: { 'trail-tail.png': picture(18, 6, 10, 0) } }, '비어']
])('refuses %s and writes nothing', (_name, sent, why) => {
  sendWalk(1, sent)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining(why) })
  expect(existsSync(join(game, dir))).toBe(false)
})

it('keeps a walker edited in the game over updates, and asks part by part when aixel changes the same one', () => {
  sendWalk(1)
  importAixelBundle(bundle, game)
  paintWalk('head', 200)
  editWalk(trail => { trail.stride = 30; trail.legs[0].foot = [40, -16] })
  for (const edition of [2, 3]) {
    sendWalk(edition, { red: { tail: edition * 20 } })
    const plan = planAixelImport(bundle, game)
    expect(plan.choices).toEqual([])
    expect(apply(plan)).toMatchObject({ kept: expect.arrayContaining(['기본 보폭 30px', '보행 윗다리 그림과 연결점', '보행 몸통 그림과 연결점']) })
    expect([red('head'), red('tail'), walkInGame()]).toEqual([200, edition * 20,
      { ...walk, stride: 30, legs: [{ ...walk.legs[0], foot: [40, -16] }, ...walk.legs.slice(1)] }])
  }
  const six: WalkTrail = { ...walk, count: 6, stride: 28, legs: [...walk.legs, { hip: [15, 4], foot: [15, -16], bend: 1 }, { hip: [15, 19], foot: [15, 39], bend: -1 }] }
  sendWalk(4, { trail: six, red: { head: 90, tail: 60 } })
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ id: fileChoice('head'), trail: { part: 'head', kind: 'walk', pointsDiffer: false } },
    { id: fileChoice('body'), trail: { part: 'body', kind: 'walk', pointsDiffer: true } }])
  expect(apply(plan, { [fileChoice('head')]: { kind: 'file', pick: 'keep-game' }, [fileChoice('body')]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  // The legs come with the body they stand on; the stride set in the game stays.
  expect([red('head'), walkInGame()]).toEqual([200, { ...six, stride: 30 }])
})

it('takes updates of a walker nobody edited without asking', () => {
  sendWalk(1)
  importAixelBundle(bundle, game)
  const next: WalkTrail = { ...walk, stride: 40, legs: walk.legs.map(leg => ({ ...leg, bend: leg.bend === 1 ? -1 : 1 })) }
  sendWalk(2, { trail: next, red: { body: 70 } })
  const plan = planAixelImport(bundle, game)
  expect([plan.choices, state(plan, 'body'), state(plan, 'head')]).toEqual([[], 'bundle-changed', 'unchanged'])
  expect(apply(plan)).toMatchObject({ received: expect.arrayContaining(['기본 보폭 24 → 40px']) })
  expect(walkInGame()).toEqual(next)
})

it('turns an untouched snake into a walker and back, all three parts at once', () => {
  send(1)
  importAixelBundle(bundle, game)
  followWalk()
  sendWalk(2, { red: { head: 90 } })
  let plan = planAixelImport(bundle, game)
  expect([plan.choices, parts.map(part => state(plan, part))]).toEqual([[], Array(3).fill('bundle-changed')])
  expect(plan.notes).toEqual(expect.arrayContaining([expect.stringContaining('맞는 범위를 확인')]))
  expect(apply(plan)).toMatchObject({ received: expect.arrayContaining(['뱀 → 보행 (그림 세 장과 연결점)']) })
  expect([walkInGame(), reds()]).toEqual([walk, [90, 10, 10]])
  send(3)
  plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([])
  apply(plan)
  expect([walkInGame(), reds()]).toEqual([snake, [10, 10, 10]])
})

it.each<[string, () => void]>([
  ['picture', () => paint('head', 200)],
  ['joint', () => editTrail(trail => { trail.body.back = [3, 8] })],
  ['body count', () => editTrail(trail => { trail.count = 5 })]
])('never mixes a snake whose %s was edited with a walker: one side gives all three parts', (_name, edit) => {
  send(1)
  importAixelBundle(bundle, game)
  edit()
  // The edit is kept by an update first, so it must be told from the last bundle.
  send(2, { red: { tail: 20 } })
  importAixelBundle(bundle, game)
  const before = [walkInGame(), reds()]
  sendWalk(3, { red: { head: 90, body: 91, tail: 92 } })
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([{ kind: 'file', id: setChoice, path: 'trail-body.png', motion: null, pixels: null,
    related: ['trail-head.png', 'trail-tail.png'], trailKinds: { game: 'snake', bundle: 'walk' } }])
  expect(apply(plan)).toMatchObject({ status: 'needs-choices', missing: [setChoice] })
  expect(apply(plan, { [setChoice]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['게임의 뱀 그림과 연결점']) })
  expect([walkInGame(), reds()]).toEqual(before)
  // Kept while aixel leaves the walker alone, asked about again once it changes.
  sendWalk(4, { red: { head: 90, body: 91, tail: 92 } })
  expect(planAixelImport(bundle, game).choices).toEqual([])
  importAixelBundle(bundle, game)
  expect([walkInGame(), reds()]).toEqual(before)
  sendWalk(5, { red: { head: 90, body: 91, tail: 93 } })
  const again = planAixelImport(bundle, game)
  expect(trailChoices(again)).toEqual([setChoice])
  expect(apply(again, { [setChoice]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  expect([walkInGame(), reds()]).toEqual([walk, [90, 91, 93]])
})

it('asks part by part again when aixel goes back to the snake the game kept', () => {
  send(1)
  importAixelBundle(bundle, game)
  paint('head', 200)
  sendWalk(2)
  expect(apply(planAixelImport(bundle, game), { [setChoice]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  send(3)
  const plan = planAixelImport(bundle, game)
  expect(trailChoices(plan)).toEqual([fileChoice('head')])
  apply(plan, { [fileChoice('head')]: { kind: 'file', pick: 'keep-game' } })
  expect([walkInGame(), red('head')]).toEqual([snake, 200])
})

it('takes only the walker when an edited snake can no longer be drawn', () => {
  send(1)
  importAixelBundle(bundle, game)
  paint('head', 200, [40, 40])
  sendWalk(2)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ id: setChoice, keepGameDisabledReason: expect.stringContaining('40×40') }])
  expect(apply(plan, { [setChoice]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'needs-choices' })
  expect(apply(plan, { [setChoice]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  expect(walkInGame()).toEqual(walk)
})

it('drops the answer about the kinds once the game picture changes again', () => {
  send(1)
  importAixelBundle(bundle, game)
  paint('head', 200)
  sendWalk(2)
  const plan = planAixelImport(bundle, game)
  const answers = { [setChoice]: { kind: 'file', pick: 'take-bundle' } } as const
  expect(carryAnswers(plan, planAixelImport(bundle, game), answers)).toEqual(answers)
  paint('tail', 201)
  expect(carryAnswers(plan, planAixelImport(bundle, game), answers)).toEqual({})
  expect(apply(plan, answers)).toMatchObject({ status: 'stale' })
})

it.each(['keep', 'delete'] as const)('asks before basic motions take a walker away (%s), and leaves it alone for a 모형', pick => {
  sendWalk(1)
  importAixelBundle(bundle, game)
  followWalk()
  sendModel(2)
  expect(trailChoices(planAixelImport(bundle, game))).toEqual([])
  importAixelBundle(bundle, game)
  expect(walkInGame()).toEqual(walk)
  send(3, { trail: null })
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toContainEqual({ kind: 'removed-trail', id: 'removed-trail', walk: true, uses: [{ file: settingsFile, label: '다리로 걷기' }] })
  const words = ['보행 몸통·윗다리·아랫다리 그림과 연결점' + (pick === 'delete' ? '을 지웠습니다.' : '')]
  expect(apply(plan, { 'removed-trail': { kind: 'removed-trail', pick } })).toMatchObject({ status: 'updated', [pick === 'keep' ? 'kept' : 'received']: expect.arrayContaining(words) })
  expect(walkInGame()).toEqual(pick === 'keep' ? walk : undefined)
  expect(existsSync(inGame('trail-head.png'))).toBe(pick === 'keep')
})

it.each(['after-originals', 'after-publish'] as const)('puts the snake back whole when turning it into a walker stops at %s', phase => {
  send(1)
  importAixelBundle(bundle, game)
  const files = ['asset.json', ...parts.map(part => `trail-${part}.png`)]
  const before = files.map(name => readFileSync(inGame(name)))
  sendWalk(2)
  expect(() => importAixelBundle(bundle, game, point => { if (point === phase) throw new Error('interrupted') })).toThrow('interrupted')
  expect(recoverAixelImports(game)).toEqual([{ assetId: fixture.assetId, state: 'restored' }])
  expect(files.map(name => readFileSync(inGame(name)))).toEqual(before)
})
