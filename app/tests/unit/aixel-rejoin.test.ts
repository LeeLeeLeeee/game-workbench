import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyAixelImport, importAixelBundle, planAixelImport } from '../../src/main/assets/aixelImport'
import * as registration from '../../src/main/assets/registrationTransaction'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { AixelImportApply, AixelImportPlan, RejoinAnswers } from '../../src/shared/aixelImport'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import fixture from '../fixtures/aixel-bundle/export.json'
import layout from '../fixtures/aixel-bundle/asset.json'

const fixtureDir = fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url))
const shortName = 'aixel_2vf0nqje8094qauf01sebn48t6'
let root: string
let game: string
let bundle: string
let dir: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-rejoin-'))
  game = join(root, 'game')
  bundle = join(root, 'bundle')
  dir = join(game, 'assets/characters', shortName)
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

type Motion = { id?: number; fill?: number; of?: string; dir?: string; hand?: unknown; cuts?: string[] }
const motionId = (n: number) => String(n).padStart(8, '0') + '-0000-4000-8000-000000000000'
const count = ({ cuts }: Motion) => cuts?.length ?? 2
function strip(motion: Motion, fallback = 100) {
  const image = new PNG({ width: count(motion) * 4, height: 4 })
  image.data.fill(motion.fill ?? fallback)
  return PNG.sync.write(image)
}
const fields = (motion: Motion) => ({ frameWidth: 4, frameHeight: 4, frameCount: count(motion), durations: Array.from({ length: count(motion) }, () => 75),
  of: motion.of, dir: motion.dir, hand: motion.hand })

/** One edition with these motions beside the base picture. With cuts it is a v2 bundle. */
function send(edition: number, motions: Record<string, Motion>) {
  rmSync(bundle, { recursive: true, force: true })
  cpSync(fixtureDir, bundle, { recursive: true })
  const v2 = Object.values(motions).some(({ cuts }) => cuts)
  const files: Record<string, string> = { ...fixture.files }
  const refs: Record<string, unknown> = { 기준그림: { ...fixture.motions.기준그림, ...(v2 && { cutIds: ['base'] }) } }
  for (const [name, motion] of Object.entries(motions)) {
    const picture = strip(motion)
    writeFileSync(join(bundle, name + '.png'), picture)
    files[name + '.png'] = sha256(picture)
    refs[name] = { motionId: motionId(motion.id!), cutIds: motion.cuts }
  }
  const asset = JSON.stringify({ ...layout, motions: { ...layout.motions, ...Object.fromEntries(Object.entries(motions).map(([name, motion]) => [name, fields(motion)])) } })
  writeFileSync(join(bundle, 'asset.json'), asset)
  files['asset.json'] = sha256(asset)
  writeFileSync(join(bundle, 'export.json'), JSON.stringify({ ...fixture, version: v2 ? 2 : 1, exportVersion: edition, motions: refs, files }))
}

type Layout = { motions: Record<string, Record<string, unknown>> }
const installed = (): Layout => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
const names = () => Object.keys(installed().motions).filter(name => name !== '기준그림').sort()
/** A motion made or changed in the game, which no import knows. */
function draw(name: string, motion: Motion = {}) {
  const current = installed()
  current.motions[name] = fields(motion)
  writeFileSync(join(dir, 'asset.json'), JSON.stringify(current))
  writeFileSync(join(dir, name + '.png'), strip(motion, 200))
}
function skill(motion: string) {
  const folder = join(game, 'assets/skills/wave')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'skill.json'), JSON.stringify(skillDefinition(newSkill('wave', '인사', shortName, motion, 2, 1))))
}
const skillMotion = () => JSON.parse(readFileSync(join(game, 'assets/skills/wave/skill.json'), 'utf8')).motion
const color = (name: string) => PNG.sync.read(readFileSync(join(dir, name + '.png'))).data[0]

const plan = (rejoins?: RejoinAnswers) => planAixelImport(bundle, game, undefined, rejoins)
function answer(pick: 'link' | 'skip' | 'rename', name = '새 이름') {
  const { rejoin } = plan()
  return plan(Object.fromEntries(rejoin!.motions.map(({ id }, i) => [id, pick === 'rename' ? { pick, name: name + (i || '') } : { pick }])))
}
const apply = (next: AixelImportPlan, answers: AixelImportApply['answers'] = {}) =>
  applyAixelImport(game, { bundle, planHash: next.planHash, comparison: next.comparison, rejoins: next.rejoins, answers })
/** Two editions: the second leaves the motion out and the person keeps it. */
function keep(name: string, motion: Motion, edited?: Motion) {
  send(1, { [name]: motion })
  importAixelBundle(bundle, game)
  if (edited) draw(name, edited)
  send(2, {})
  expect(apply(plan(), { ['removed:' + motionId(motion.id!)]: { kind: 'removed-motion', pick: 'keep' } }).status).toBe('updated')
}
function start(motions: Record<string, Motion> = {}) {
  send(1, motions)
  importAixelBundle(bundle, game)
}

it('asks about the hand of a game motion that no import recorded', () => {
  const hand = (x: number) => ({ version: 1, source: 'marked', frames: [0, 1].map(() => ({ at: [x, 1], pose: 'held', layer: 'back' })) })
  start()
  draw('인사', { fill: 100, hand: hand(3) })
  send(2, {})
  importAixelBundle(bundle, game)
  send(3, { 인사: { id: 5, hand: hand(1) } })
  const next = answer('link')
  expect(next.choices).toMatchObject([{ kind: 'hand', id: 'hand:' + motionId(5) }])
  expect(apply(next, { ['hand:' + motionId(5)]: { kind: 'hand', pick: 'keep-game' } }).status).toBe('updated')
  expect(installed().motions['인사'].hand).toEqual(hand(3))
})

it.each(['link', 'rename', 'skip'] as const)('W306: shows the direction that clashes and leaves the known motion where it is (%s)', pick => {
  start({ 걷기: { id: 1 } })
  skill('걷기')
  draw('걷기-ne', { of: '걷기', dir: 'ne' })
  send(2, { 걷기: { id: 1 }, '걷기-ne': { id: 2, of: '걷기', dir: 'ne' } })
  expect(plan().rejoin?.motions).toMatchObject([{ name: '걷기', game: { name: '걷기-ne' }, incoming: { name: '걷기-ne' } }])
  const next = answer(pick)
  expect(next.choices.map(({ id }) => id)).toEqual(pick === 'link' ? ['file:걷기-ne.png'] : [])
  expect(apply(next, pick === 'link' ? { 'file:걷기-ne.png': { kind: 'file', pick: 'keep-game' } } : {}).status).toBe('updated')
  expect(names()).toEqual(pick === 'rename' ? ['걷기', '걷기-ne', '새 이름', '새 이름-ne'] : ['걷기', '걷기-ne'])
  expect(installed().motions['걷기-ne'].of).toBe('걷기')
  expect(color('걷기-ne')).toBe(200)
  expect(skillMotion()).toBe('걷기')
})

it.each(['rename', 'skip'] as const)('W306: keeps every direction of the game motion when the bundle brings only some (%s)', pick => {
  start({ 걷기: { id: 1 }, '걷기-ne': { id: 2, of: '걷기', dir: 'ne' }, '걷기-nw': { id: 3, of: '걷기', dir: 'nw' } })
  send(2, { 걷기: { id: 11, fill: 50 }, '걷기-ne': { id: 12, of: '걷기', dir: 'ne', fill: 50 } })
  const next = answer(pick)
  expect(next.choices).toEqual([])
  expect(apply(next).status).toBe('updated')
  expect(names()).toEqual(expect.arrayContaining(['걷기', '걷기-ne', '걷기-nw']))
  expect(color('걷기')).toBe(100)
})

it('W306: a skipped motion is not a removed one, and the next edition asks again', () => {
  start({ x: { id: 1 } })
  skill('x')
  draw('y')
  send(2, { y: { id: 1, fill: 60 } })
  const next = answer('skip')
  expect(next.choices).toEqual([])
  expect(apply(next).status).toBe('updated')
  expect([names(), color('x'), color('y'), skillMotion()]).toEqual([['x', 'y'], 100, 200, 'x'])
  send(3, { y: { id: 1, fill: 61 } })
  expect(plan().rejoin?.motions).toMatchObject([{ skipped: true }])
})

it.each(['rename', 'skip'] as const)('W306: a new motion with the name another one was received under does not block the character (%s)', pick => {
  start()
  draw('jump')
  send(2, { jump: { id: 7, fill: 30 } })
  expect(apply(answer('rename', '도약')).status).toBe('updated')
  send(3, { jump: { id: 7, fill: 31 }, 도약: { id: 8, fill: 40 } })
  expect(plan().rejoin?.motions).toMatchObject([{ name: '도약', linkProblem: expect.stringContaining('다른 동작') }])
  expect(answer('link').rejoin).toBeDefined()
  expect(apply(answer(pick)).status).toBe('updated')
  expect(names()).toEqual(pick === 'rename' ? ['jump', '도약', '새 이름'].sort() : ['jump', '도약'])
  expect([color('jump'), color('도약')]).toEqual([200, 31])
})

it('W306: two motions that swapped names can both be left or renamed', () => {
  start({ x: { id: 1, fill: 10 }, y: { id: 2, fill: 20 } })
  send(2, { y: { id: 1, fill: 11 }, x: { id: 2, fill: 21 } })
  expect(plan().rejoin?.motions.every(({ linkProblem }) => linkProblem)).toBe(true)
  const skipped = answer('skip')
  expect(skipped.choices).toEqual([])
  expect(apply(skipped).status).toBe('updated')
  expect([color('x'), color('y')]).toEqual([10, 20])
})

it('W306: asks about a loose picture and a name in separate jamo, which cannot be linked', () => {
  start()
  writeFileSync(join(dir, '인사.png'), strip({}, 200))
  send(2, { 인사: { id: 5 } })
  expect(plan().rejoin?.motions).toMatchObject([{ linkProblem: expect.stringContaining('동작 정보') }])
  expect(answer('link').rejoin).toBeDefined()
  expect(apply(answer('skip')).status).toBe('updated')
  expect(color('인사')).toBe(200)
  const current = installed()
  current.motions['인사'.normalize('NFD')] = fields({})
  writeFileSync(join(dir, 'asset.json'), JSON.stringify(current))
  send(3, { 인사: { id: 5 } })
  expect(plan().rejoin?.motions).toMatchObject([{ linkProblem: expect.stringContaining('자모') }])
  expect(apply(answer('rename')).status).toBe('updated')
  expect(color('인사')).toBe(200)
})

it.each(['가'.repeat(121), 'a/b', 'a:b', '.workbench', '기준그림', '인사'.normalize('NFD'), ' '])('W306: asks again for the name %s', name => {
  start()
  draw('인사')
  send(2, { 인사: { id: 5 } })
  expect(answer('rename', name).rejoin).toBeDefined()
})

it('W306: a kept motion deleted in the game comes back as a new one', () => {
  keep('인사', { id: 5 })
  const current = installed()
  delete current.motions['인사']
  writeFileSync(join(dir, 'asset.json'), JSON.stringify(current))
  rmSync(join(dir, '인사.png'))
  send(3, { 인사: { id: 5 } })
  expect(apply(plan())).toMatchObject({ status: 'updated', received: ['인사 동작의 그림'] })
  expect(color('인사')).toBe(100)
})

it('W306: a kept motion takes the new name aixel gave it, with its skill, like any other', () => {
  keep('인사', { id: 5 })
  skill('인사')
  send(3, { 손흔들기: { id: 5, fill: 70 } })
  expect(apply(plan()).status).toBe('updated')
  expect([names(), color('손흔들기'), skillMotion()]).toEqual([['손흔들기'], 70, '손흔들기'])
})

it('W306: compares a kept motion with every cut aixel last sent, also where the game kept another count', () => {
  start({ 인사: { id: 5, cuts: ['a', 'b', 'c'] } })
  draw('인사', { cuts: ['a', 'b', 'c'] })
  send(2, { 인사: { id: 5, fill: 60, cuts: ['a', 'b', 'c', 'd'] } })
  expect(apply(plan(), { 'file:인사.png': { kind: 'file', pick: 'keep-game' } }).status).toBe('updated')
  send(3, {})
  expect(apply(plan(), { ['removed:' + motionId(5)]: { kind: 'removed-motion', pick: 'keep' } }).status).toBe('updated')
  send(4, { 인사: { id: 5, fill: 70, cuts: ['a', 'b', 'c', 'd', 'e'] } })
  expect(plan().files.find(({ path }) => path === '인사.png')?.images?.base).toMatchObject({ frameCount: 4 })
})

it.each(['link', 'rename', 'skip'] as const)('W306: puts everything back when receiving with %s stops midway', pick => {
  start({ 인사: { id: 5 } })
  skill('인사')
  send(2, { 인사: { id: 6, fill: 44 } })
  const next = answer(pick)
  const files = () => [join(dir, 'asset.json'), join(dir, '인사.png'), join(game, 'assets/skills/wave/skill.json'),
    join(game, '.workbench/aixel-imports', fixture.assetId, 'registered-v2.json')].map(path => readFileSync(path))
  const before = files()
  const run = registration.executeRegistration
  const cut = vi.spyOn(registration, 'executeRegistration').mockImplementationOnce((game, request) => run(game, request, point => {
    if (point === 'after-publish') throw new Error('interrupted')
  }))
  try { expect(apply(next).status).toBe('failed') } finally { cut.mockRestore() }
  expect(files()).toEqual(before)
  expect(existsSync(join(dir, '새 이름.png'))).toBe(false)
  expect(apply(answer(pick)).status).toBe('updated')
})

it('W306: keeps the game as it is and says what to do when the bundle changes after the answer', () => {
  start()
  draw('인사')
  send(2, { 인사: { id: 5 } })
  const next = answer('rename')
  send(3, { 인사: { id: 5, fill: 11 } })
  expect(apply(next)).toMatchObject({ status: 'stale', why: expect.stringContaining('다시 고르세요') })
  expect(names()).toEqual(['인사'])
})
