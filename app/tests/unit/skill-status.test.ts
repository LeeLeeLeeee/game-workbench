import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { listStatuses } from '../../src/main/assets/statuses'
import { saveSkill } from '../../src/main/assets/playAssets'
import { simulateArena, type ArenaRules, type ArenaScene } from '../../src/shared/arena'
import { DEFAULT_COMBAT } from '../../src/shared/combat'
import { newSkill, parseSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import { readStatusesFile, resolveStatus, STATUS_KINDS, STATUS_SAMPLES, statusProblems, withStatuses, type NamedStatus, type SkillStatus } from '../../src/shared/status/status'
import { putStatus, stepStatus, type StatusBody } from '../../src/shared/status/statusRules'
import { bodyColour, bodyColourKey, standOf, statusFigure, statusLook, type StatusStand } from '../../src/shared/status/statusLook'
import { fixturePng } from '../fixtures/png'

const { fire, ice, shock } = STATUS_SAMPLES
const swing = (status?: SkillStatus | string, more: Partial<SkillFile> = {}): SkillFile => ({ ...newSkill('swing', '베기', 'hero', 'attack', 3, 1, 'melee'), damage: 3, cooldownMs: 600, ...more,
  hitboxes: [{ id: 'a', from: 1, to: 1, group: 1, box: { x: 0, y: -30, width: 60, height: 30 } }], combat: { ...DEFAULT_COMBAT, delivery: { kind: 'melee' }, ...(status && { status }) } })
const rules: ArenaRules = { view: 'side', hurtbox: { x: -12, y: -30, width: 24, height: 30 }, floorY: 146 }
/** Presses at these times, at one target 40px ahead. */
function fight(presses: number[], given: Partial<ArenaRules>, ms = 6000, target: Partial<ArenaScene['targets'][number]> = {}) {
  const at = { fire: true, dx: 0, dy: 0, aimX: 200, aimY: 146 }
  const scene: ArenaScene = { attacker: { x: 100, y: 146 }, aim: { x: 200, y: 146 }, durationMs: ms, obstacles: [],
    targets: [{ id: 'A', x: 140, y: 146, hp: 100, resistance: 100, defense: 'normal', blockPercent: 100, invincibleMs: 0, ...target }],
    inputs: presses.flatMap((time) => [{ ...at, time }, { ...at, time: time + 1, fire: false }]) }
  const states = simulateArena(swing(), swing().combat!, scene, [100, 100, 100], { ...rules, ...given }, false, true)
  return { states, events: states.at(-1)!.eventsV2!.map(({ kind, time, damage }) => ({ kind, time, ...(damage !== undefined && { damage }) })) }
}
const only = (events: { kind: string; time: number }[], kind: string) => events.filter((event) => event.kind === kind).map(({ time }) => time)

describe('the format', () => {
  it('reads the four samples, keeps what it does not know and refuses what is out of range', () => {
    for (const kind of STATUS_KINDS) expect(statusProblems(STATUS_SAMPLES[kind])).toEqual([])
    const skill = parseSkill(skillDefinition(swing({ ...fire, picture: 'later' } as SkillStatus)))
    expect(skill.ok && skill.value.combat?.status).toMatchObject({ kind: 'fire', picture: 'later' })
    for (const wrong of [{ ms: 499 }, { ms: 550 }, { ms: 6100 }, { cover: 9 }, { damagePerSecond: 1.5 }, { kind: 'wind' }, { layers: {} }]) {
      expect(parseSkill(skillDefinition(swing({ ...fire, ...wrong } as SkillStatus))).ok, JSON.stringify(wrong)).toBe(false)
    }
  })

  it('finds a shared status by its ID, and keeps unknown entries of the file', () => {
    const named: NamedStatus = { ...fire, name: '센 불' }
    const file = withStatuses({ version: 1, later: 1, statuses: { odd: { kind: 'wind' } } }, { 'status-1': named })
    expect(file).toEqual({ version: 1, later: 1, statuses: { odd: { kind: 'wind' }, 'status-1': named } })
    const statuses = readStatusesFile(file)
    expect(resolveStatus(swing('status-1'), statuses)).toEqual(named)
    expect(resolveStatus(swing('status-2'), statuses)).toBeUndefined()
    expect(resolveStatus(swing(ice), statuses)).toBe(ice)
    expect(() => withStatuses({ version: 2 }, {})).toThrow('그대로')
    expect(withStatuses(undefined, { 'status-1': null })).toBeUndefined()
  })
})

describe('saving', () => {
  let game = ''
  afterEach(() => rmSync(game, { recursive: true, force: true }))
  const path = (file: string) => join(game, file)
  function start(...skills: SkillFile[]) {
    game = mkdtempSync(join(tmpdir(), 'wb-status-'))
    const hero = path('assets/characters/hero')
    mkdirSync(hero, { recursive: true }); mkdirSync(path('.workbench'))
    writeFileSync(path('.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    writeFileSync(join(hero, 'attack.png'), fixturePng(24, 8, (data) => data.fill(255)))
    writeFileSync(join(hero, 'asset.json'), JSON.stringify({ version: 1, motions: { attack: { frameWidth: 8, frameHeight: 8, frameCount: 3, durations: [100, 100, 100] } } }))
    for (const skill of skills) {
      mkdirSync(path(`assets/skills/${skill.id}`), { recursive: true })
      writeFileSync(path(`assets/skills/${skill.id}/skill.json`), JSON.stringify(skillDefinition(skill), null, 2) + '\n')
    }
  }
  const named: NamedStatus = { ...fire, name: '센 불' }
  const FILE = 'workbench-statuses.json'

  it('leaves a skill without a status and its game as they were', () => {
    start(swing())
    const before = readFileSync(path('assets/skills/swing/skill.json'), 'utf8')
    expect(saveSkill(game, swing())).toEqual({ ok: true, id: 'swing' })
    expect(readFileSync(path('assets/skills/swing/skill.json'), 'utf8')).toBe(before)
    expect(existsSync(path(FILE))).toBe(false)
    expect(listStatuses(game)).toEqual({ statuses: {}, uses: {}, problem: null })
  })

  it('saves a skill with the statuses it changes, or neither', () => {
    start(swing(), swing('status-1', { id: 'other', name: '찌르기' }))
    expect(saveSkill(game, swing('status-1'))).toMatchObject({ ok: false, message: expect.stringContaining('status-1') })
    expect(saveSkill(game, swing('status-1'), { 'status-1': named })).toMatchObject({ ok: true })
    expect(listStatuses(game)).toEqual({ statuses: { 'status-1': named }, problem: null, uses: { 'status-1': [{ id: 'other', name: '찌르기' }, { id: 'swing', name: '베기' }] } })
    const before = readFileSync(path(FILE), 'utf8')
    expect(saveSkill(game, swing(), { 'status-1': null })).toMatchObject({ ok: false, message: expect.stringContaining('찌르기') })
    expect(saveSkill(game, swing(), { 'status-1': { ...named, ms: 1 } })).toMatchObject({ ok: false })
    expect(readFileSync(path(FILE), 'utf8')).toBe(before)
    expect(saveSkill(game, swing(undefined, { id: 'other', name: '찌르기' }))).toMatchObject({ ok: true })
    expect(saveSkill(game, swing(), { 'status-1': null })).toMatchObject({ ok: true })
    expect(listStatuses(game).statuses).toEqual({})
  })

  it('does not write over a file it cannot read', () => {
    start(swing())
    writeFileSync(path(FILE), '{ broken')
    expect(listStatuses(game).problem).toContain('그대로')
    expect(saveSkill(game, swing('status-1'), { 'status-1': named }).ok).toBe(false)
    expect(readFileSync(path(FILE), 'utf8')).toBe('{ broken')
  })
})

describe('the rules', () => {
  it('starts on the hit, hurts every full second and ends', () => {
    const { states, events } = fight([0], { status: fire })
    expect(events.filter(({ kind }) => kind.startsWith('status') || kind === 'hit')).toEqual([
      { kind: 'hit', time: 100, damage: 3 }, { kind: 'status', time: 100 },
      { kind: 'status-damage', time: 1100, damage: 2 }, { kind: 'status-damage', time: 2100, damage: 2 },
      { kind: 'status-damage', time: 3100, damage: 2 }, { kind: 'status-end', time: 3100 }])
    const target = (time: number) => states.findLast((state) => state.time <= time)!.targets[0]
    expect(target(3200).status).toMatchObject({ at: 100, until: 3100, endedAt: 3100 })
    expect(target(3910).status).toBeUndefined()
    expect(target(5000).hp).toBe(91)
  })

  it('counts the time anew on another hit but not the second of its damage', () => {
    const { events } = fight([0, 700, 1400], { status: fire })
    expect(only(events, 'status')).toEqual([100, 800, 1500])
    expect(only(events, 'status-damage')).toEqual([1100, 2100, 3100, 4100])
    expect(only(events, 'status-end')).toEqual([4500])
  })

  it('stays off a body that blocks, is safe or dies, and ends with a body it kills', () => {
    expect(only(fight([0], { status: fire }, 2000, { defense: 'block' }).events, 'status')).toEqual([])
    expect(only(fight([0], { status: fire }, 2000, { defense: 'invincible', invincibleMs: 9000 }).events, 'status')).toEqual([])
    expect(only(fight([0], { status: fire }, 2000, { hp: 3 }).events, 'status')).toEqual([])
    const { states, events } = fight([0], { status: fire }, 4000, { hp: 6 })
    expect([only(events, 'status-damage'), only(events, 'kill'), only(events, 'status-end')]).toEqual([[1100, 2100], [2100], [2100]])
    expect(states.at(-1)!.targets[0]).toMatchObject({ hp: 0, reaction: 'death' })
  })

  it('holds a stopped body in its cut and slows a slowed one to 40%', () => {
    const clock = (status: SkillStatus) => {
      const { states } = fight([0], { status }, 2600), at = (time: number) => states.findLast((state) => state.time <= time)!.targets[0]
      return { went: at(2400).clock! - at(1400).clock!, reaction: at(150).reaction }
    }
    expect(clock(ice)).toEqual({ went: 0, reaction: undefined })
    expect(clock({ ...ice, move: 'slow' })).toEqual({ went: 400, reaction: 'light' })
    expect(clock(fire)).toEqual({ went: 1000, reaction: 'light' })
  })

  it('stops a boss for 2 seconds at a time, then only slows it for 4', () => {
    const boss: StatusBody = { stopLimit: { until: 0, restUntil: 0 } }, moves: [number, string][] = []
    // Ice and shock in turn, every half second.
    for (let time = 0; time <= 9000; time++) {
      stepStatus(boss, time)
      if (time % 500 === 0) putStatus(boss, time % 1000 ? shock : ice, time)
      if (moves.at(-1)?.[1] !== boss.status!.move) moves.push([time, boss.status!.move])
    }
    expect(moves).toEqual([[0, 'stop'], [2000, 'slow'], [6000, 'stop'], [8000, 'slow']])
    const enemy: StatusBody = {}
    for (let time = 0; time <= 9000; time++) {
      stepStatus(enemy, time)
      if (time % 500 === 0) putStatus(enemy, ice, time)
      expect(enemy.status!.move).toBe('stop')
    }
  })

  it('knows a boss or the hero among the targets of a fight', () => {
    const moves = (stopLimited: boolean) => new Set(fight([0], { status: ice }, 3000, { stopLimited }).states.map(({ targets: [target] }) => target.status?.move))
    expect(moves(true)).toEqual(new Set([undefined, 'stop', 'slow']))
    expect(moves(false)).toEqual(new Set([undefined, 'stop']))
  })

  it('changes nothing for a skill without one', () => {
    const { states, events } = fight([0, 700], {})
    expect(events.map(({ kind }) => kind)).not.toContain('status')
    expect(states.at(-1)!.targets[0]).not.toHaveProperty('status')
  })
})

it('follows the trunk: mirrored with the body, never on a long weapon, and the same for the same time', () => {
  // A body 20 wide and 60 tall with a spear 4 thick across the whole cell.
  const width = 100, height = 64, data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (x >= 40 && x < 60 && y >= 4 || y >= 30 && y < 34) data.set([120, 90, 60, 255], (y * width + x) * 4)
  const body = statusFigure({ data, frameWidth: width, frameHeight: height, frameCount: 1, feet: height }, 0)!
  expect(body).toMatchObject({ x0: 40, x1: 60, top: 4 })
  for (const kind of STATUS_KINDS) {
    const look = (flip: boolean, scale = 1) => statusLook(body, STATUS_SAMPLES[kind], { left: -50, flip, scale, age: 1000 })
    const { front, back } = look(false), all = [...front, ...back]
    expect(all.length, kind).toBeGreaterThan(1)
    expect(all.every(({ x }) => x > -40 && x < 26), kind).toBe(true)
    expect(look(false)).toEqual(look(false))
    expect(look(false, 2).front.length + look(false, 2).back.length, kind).toBeGreaterThanOrEqual(all.length)
  }
})

/** A plain body in the middle of a cell of 200 × 220. */
function block(wide: number, tall: number, from = 100 - wide / 2) {
  const width = 200, height = 220, data = new Uint8ClampedArray(width * height * 4)
  for (let y = height - tall; y < height; y++) for (let x = from; x < from + wide; x++) data.set([120, 90, 60, 255], (y * width + x) * 4)
  return statusFigure({ data, frameWidth: width, frameHeight: height, frameCount: 1, feet: height }, 0)!
}

it('keeps the ice and the ground where the character stands while its cuts lean and stretch', () => {
  const standing = block(30, 84), leaning = block(50, 60, 90), stand = standOf(standing, -100)
  const place = { left: -100, flip: false, scale: 1, age: 1000, stand }
  const [still, moved] = [standing, leaning].map((body) => statusLook(body, ice, place))
  const row = ({ front, back }: typeof still) => [...front, ...back].filter(({ name }) => name === 'ice')
  expect(row(still).length).toBeGreaterThan(3)
  expect(row(moved)).toEqual(row(still))
  expect(moved.ground).toEqual(still.ground)
})

it('takes the size from how high it stands, not from the cut on show', () => {
  const bolts = (body: ReturnType<typeof block>, stand?: StatusStand) => Math.max(...Array.from({ length: 30 }, (_, i) =>
    statusLook(body, shock, { left: -100, flip: false, scale: 1, age: 300 + i * 70, stand }).front.length))
  expect([bolts(block(20, 30)), bolts(block(30, 60)), bolts(block(30, 84)), bolts(block(90, 200))]).toEqual([1, 3, 3, 7])
  expect(bolts(block(30, 40), standOf(block(30, 84), -100))).toBe(3)
  expect(statusLook(block(20, 30), fire, { left: -100, flip: false, scale: 1, age: 1000 }).front).toEqual([])
})

it('has the same key only for ages that colour the body the same', () => {
  const body = block(30, 84), cells = Array.from({ length: 84 * 34 }, (_, i) => [83 + i % 34, 136 + Math.floor(i / 34)])
  for (const kind of STATUS_KINDS) {
    const seen = new Map<string, string>(), status = { ...STATUS_SAMPLES[kind], cover: 100 }
    for (let age = 0; age < 700; age += 7) {
      const key = bodyColourKey(body, status, age), colours = cells.map(([x, y]) => bodyColour(body, status, age, x, y, 120, 90, 60)).join()
      expect(seen.get(key) ?? colours, `${kind} ${age}`).toBe(colours)
      seen.set(key, colours)
    }
    expect(seen.size, kind).toBeLessThan(100)
  }
})
