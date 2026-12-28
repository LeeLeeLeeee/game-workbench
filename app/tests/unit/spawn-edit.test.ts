import { expect, it } from 'vitest'
import { joinSpawn, spawnCount, spawnGap, withActorTag } from '../../src/renderer/assets/maker/spawnEdit'

const actor = (asset: string, tag: string) => ({ asset, tag, at: [0, 0] as [number, number], scale: 1, order: 0 })

it('an enemy brought to a 등장 위치 joins the line and leaves its own place', () => {
  const room = { actors: [actor('slime', 'enemy'), withActorTag(actor('bat', 'enemy'), 'spawn')] }
  expect(joinSpawn(room, 1, 'slime', 0)).toEqual({ index: 0, room: { actors: [{ ...actor('bat', 'spawn'), spawn: { list: ['bat', 'slime'], gapMs: 2000 } }] } })
  expect(joinSpawn(room, 0, 'bat')).toBeNull()
  const full = { actors: [{ ...actor('bat', 'spawn'), spawn: { list: Array<string>(30).fill('bat'), gapMs: 500 } }] }
  expect(joinSpawn(full, 0, 'slime')).toBeNull()
})
it('another role takes the line away, which only a 등장 위치 may have', () => {
  expect(withActorTag(withActorTag(actor('bat', 'enemy'), 'spawn'), 'enemy')).toEqual(actor('bat', 'enemy'))
})
it('the end repeats the last enemy and the gap keeps to half seconds', () => {
  const spawn = { list: ['bat', 'slime'], gapMs: 1000 }
  expect(spawnCount(spawn, 4).list).toEqual(['bat', 'slime', 'slime', 'slime'])
  expect(spawnCount(spawn, 0).list).toEqual(['bat'])
  expect(spawnCount(spawn, 99).list).toHaveLength(30)
  expect([1240, 0, 99999].map((ms) => spawnGap(spawn, ms).gapMs)).toEqual([1000, 500, 8000])
})
it('keeps noLaunch between enemy and boss only', () => {
  const enemy = { ...actor('bat', 'enemy'), noLaunch: true as const }
  expect(withActorTag(enemy, 'boss')).toEqual({ ...enemy, tag: 'boss' })
  for (const tag of ['player', 'npc', 'spawn', '']) expect(withActorTag(enemy, tag)).not.toHaveProperty('noLaunch')
})
it('only a placed enemy or boss keeps ending the game', () => {
  const boss = { ...actor('golem', 'boss'), end: true as const }
  expect(withActorTag(boss, 'enemy')).toEqual({ ...boss, tag: 'enemy' })
  expect(withActorTag(boss, 'npc')).toEqual(actor('golem', 'npc'))
  expect(withActorTag(boss, 'spawn')).not.toHaveProperty('end')
  expect(joinSpawn({ actors: [withActorTag(actor('bat', 'enemy'), 'spawn'), boss] }, 0, 'golem', 1)?.room.actors[0]).not.toHaveProperty('end')
})
it('a spawn keeps the chase and turn rules of the enemy, a bystander does not', () => {
  const rules = { trailCells: 1, lunge: { cells: 4, warnMs: 630, turnMs: 1140 } }
  const spawn = withActorTag({ ...actor('crab', 'enemy'), ...rules }, 'spawn')
  expect(spawn).toMatchObject(rules)
  expect(withActorTag(spawn, 'enemy')).toMatchObject(rules)
  expect(withActorTag(spawn, 'npc')).toEqual(actor('crab', 'npc'))
})
