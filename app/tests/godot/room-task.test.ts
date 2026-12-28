import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('counts, times and restarts a room challenge once', async () => {
  const open = Array.from({ length: 9 }, () => '.'.repeat(24))
  const pool = open.map((row, y) => y >= 3 && y <= 5 ? `${row.slice(0, 10)}!!!!${row.slice(14)}` : row)
  const hero = { asset: 'hero', at: [24, 24] as [number, number], tag: 'player' }
  const foe = (at: [number, number], more: object = {}) => ({ asset: 'biter', at, tag: 'enemy', ...more })
  const line = (at: [number, number], count: number, nextWhenLeft?: number) =>
    foe(at, { tag: 'spawn', spawn: { list: Array(count).fill('biter'), gapMs: 500, ...(nextWhenLeft !== undefined && { nextWhenLeft }) } })
  const room = (actors: TestRoom['actors'], more: object, pass = open): TestRoom => ({ view: 'top-down', pass, actors: [hero, ...actors], more })
  const schedule = (nextWhenLeft: number) => [[1, 2, 3], [1, 3]].map((waveNos, i) => {
    const spawn = { list: waveNos.map(() => 'biter'), gapMs: 500, nextWhenLeft, waveNos }
    return { ...foe([120 + 140 * i, 72], { tag: 'spawn' }), spawn }
  })
  const waveWaitMs = [200, 200, 200]
  const three = [foe([120, 72]), foe([184, 72]), foe([250, 100])]
  const door = { id: 'out', cell: [23, 4], opens: 'task' }
  const ice = {
    assetRoot: 'res://assets', hazard: { hero: 1, enemy: 'fall' },
    terrains: [{ id: 'floor', pass: 'walk' }], terrain: open.map(row => Array(row.length).fill('floor')),
    props: [{ name: 'ice', x: 11, y: 4, pass: 'walk', timedChange: { to: 'broken', seconds: 2, pass: 'hazard' } }]
  }
  await playTestGame(godot, {
    props: ['ice'],
    characters: { hero: ['기준그림', '공격'], biter: ['기준그림'] },
    skills: [testSkill('gun', 'hero')],
    weapons: ['pistol'],
    arms: { pistol: { skill: 'gun', magazine: 6, reserve: 12 } },
    settings: { hero: { weapon: 'pistol' } },
    published: true,
    rooms: {
      iceLast: room([foe([184, 72])], { ...ice, task: { fell: 1, seconds: 2, end: 'lose' } }),
      iceBoth: room([foe([184, 72])], { ...ice, task: { fell: 1, seconds: 2, end: 'win' } }),
      iceHold: room([], { ...ice, task: { seconds: 2, end: 'win' } }),
      count: room([...three, foe([300, 24], { tag: 'boss' }), line([300, 120], 1)], { task: { fell: 9, end: 'win' }, hazard: { hero: 1, enemy: 'fall' } }, pool),
      last: room([foe([184, 72])], { task: { fell: 1, end: 'win' } }),
      returning: room([foe([120, 72]), line([184, 72], 3, 0)], { task: { fell: 1, seconds: 10, end: 'lose' }, rest: [24, 40], exits: [door] }),
      air: room([foe([184, 72])], { task: { fell: 1, seconds: 1, end: 'lose' } }),
      king: room([foe([184, 72], { tag: 'boss', end: true })], { task: { fell: 5, seconds: 1, end: 'lose' } }),
      water: room([], { task: { seconds: 1, end: 'win' }, hazard: { hero: 1, enemy: 'fall' } }, pool),
      late: room([], { task: { fell: 1, seconds: 1, end: 'lose' }, hazard: { hero: 1, enemy: 'fall' } }, pool),
      alive: room([], { task: { seconds: 1, end: 'win' }, exits: [door] }),
      both: room(three, { task: { fell: 2, end: 'win' }, exits: [door, { id: 'clear', cell: [23, 6], opens: 'enemy-clear' }] }),
      goal: room(three, { task: { seconds: 5, end: 'win' }, goal: { item: null, count: 0, area: [1, 1, 1, 1] } }),
      groups: room([...schedule(0), foe([30, 24], { tag: 'npc', talk: { lines: ['Hello'] } })],
        { waveWaitMs, task: { fell: 5, end: 'win' }, hazard: { hero: 1, enemy: 'fall' } }, pool),
      oneLeft: room(schedule(1), { waveWaitMs }),
      short: room(schedule(0), { waveWaitMs, task: { seconds: 1, end: 'win' } }),
      through: room(schedule(1), { waveWaitMs, rest: [24, 40], task: { seconds: 1, end: 'win' }, exits: [door] }),
      placed: room([...schedule(0), foe([200, 110])], { waveWaitMs, exits: [{ id: 'clear', cell: [23, 6], opens: 'enemy-clear' }] }),
      partial: room(schedule(0), { waveWaitMs, rest: [24, 40] }),
      changed: room(schedule(0).map(a => ({ ...a, spawn: { ...a.spawn, list: [...a.spawn.list, 'biter'] } })), { waveWaitMs }),
      waves: room([line([120, 72], 3, 0), line([184, 72], 3, 0)], {}),
      gaps: room([line([120, 72], 3), line([184, 72], 3)], {}),
      camp: room(three, { task: { fell: 3, seconds: 1, end: 'lose' }, rest: [24, 40] }),
      plain: room(three, { rest: [24, 40] })
    }
  }, 'room-task.gd', 'TASK_OK')
})
