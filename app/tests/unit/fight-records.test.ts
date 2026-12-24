import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { deleteFight, listFights, saveFight } from '../../src/main/gym/fightRecords'
import { ARENA_STEP, simulateArena, type ArenaScene } from '../../src/shared/arena'
import { arenaRules, laneArena } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { fightHits, fightMoments, firstValueDifference, pastCharacter, sameFightValues, totalDamage, type FightDraft } from '../../src/shared/fightRecord'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import type { CharacterView } from '../../src/shared/types'
import type { MotionHand } from '../../src/shared/weapon'
import { reachOf, setReach } from '../../src/renderer/gym/fightReach'

const skill: SkillFile = { ...newSkill('strike', '베기', 'knight', 'attack', 2, 0, 'melee'), version: 2, activeStart: 0, activeEnd: 1, damage: 2, effects: [],
  hitboxes: [{ id: 'strike', from: 0, to: 1, group: 1, box: { x: 5, y: -30, width: 25, height: 30 } }] }
const placed = { ...DEFAULT_SCENE, attackerX: 60, targetX: 80 }
const arena: ArenaScene = laneArena(placed, 500)
const replay = (by: SkillFile) => simulateArena(by, by.combat!, arena, [100, 100], arenaRules('side', placed), false, true)
const hand: MotionHand = { version: 1, source: 'marked', frames: [{ at: [4, 5], pose: 'held', layer: 'front' }, { at: [4, 5], pose: 'held', layer: 'front' }] }
const motion = { file: 'assets/characters/knight/attack.png', durations: [100, 100], hand }
const draft = (name = '창병 둘'): FightDraft => ({ name, scene: { ...placed, arena }, hits: fightHits(replay(skill)),
  values: { view: 'side', skill, effects: [], statuses: {}, item: null, attacker: { name: 'knight', motions: { attack: motion } }, target: { name: 'slime_lava', motions: {} } } })

let game = ''
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-fights-'))
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  cpSync(join(__dirname, '../../../examples/sprite-lab/assets/characters/knight'), join(game, 'assets/characters/knight'), { recursive: true })
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('an older game without gym/fights has none, and reading makes no folder', () => {
  expect(listFights(game)).toEqual({ fights: [], problems: [] })
  expect(existsSync(join(game, 'gym'))).toBe(false)
})

it('keeps the input, the values and the picture hashes under the name, and never writes over another', () => {
  const first = saveFight(game, draft()), second = saveFight(game, draft('창병 둘'))
  expect(first).toMatchObject({ ok: true }); expect(second).toMatchObject({ ok: true })
  expect(readdirSync(join(game, 'gym/fights')).sort()).toEqual(['창병 둘 2.json', '창병 둘.json'])
  const file = JSON.parse(readFileSync(join(game, 'gym/fights/창병 둘.json'), 'utf8'))
  expect(file).toMatchObject({ version: 1, name: '창병 둘', scene: { arena: { inputs: arena.inputs, targets: arena.targets } }, values: { attacker: { motions: { attack: { hand } } } } })
  expect(Object.keys(file.pictures)).toEqual([motion.file])
  const { fights, problems } = listFights(game)
  expect(problems).toEqual([])
  expect(fights.map(({ name, picturesChanged }) => [name, picturesChanged])).toEqual([['창병 둘', false], ['창병 둘 2', false]])
  expect(fights[0].hits).toEqual(draft().hits)
  expect(sameFightValues(fights[0].values, draft().values)).toBe(true)
})

it('says when a picture is no longer the recorded one, and leaves a broken file alone', () => {
  saveFight(game, draft())
  writeFileSync(join(game, motion.file), 'another picture')
  writeFileSync(join(game, 'gym/fights/망가짐.json'), '{"version":1}')
  const { fights, problems } = listFights(game)
  expect(fights[0].picturesChanged).toBe(true)
  expect(problems).toEqual(['망가짐.json · 싸움 기록의 형식이 아닙니다.'])
  expect(readFileSync(join(game, 'gym/fights/망가짐.json'), 'utf8')).toBe('{"version":1}')
})

it('deletes only the chosen fight, to the trash; put back, it is listed as it was', async () => {
  saveFight(game, draft()); saveFight(game, draft())
  const before = listFights(game).fights, [first, second] = before, kept = join(game, 'trashed.json')
  let from = ''
  expect(await deleteFight(game, first.id, () => Promise.reject(new Error('휴지통을 열 수 없습니다.')))).toEqual({ ok: false, message: '휴지통을 열 수 없습니다.' })
  expect(listFights(game).fights).toEqual(before)
  const trash = async (path: string): Promise<void> => { from = path; renameSync(path, kept) }
  expect(await deleteFight(game, first.id, trash)).toEqual({ ok: true })
  expect(listFights(game).fights).toEqual([second])
  expect(await deleteFight(game, first.id, () => Promise.reject(new Error('다시 부르면 안 됨')))).toEqual({ ok: true })
  renameSync(kept, from)
  expect(listFights(game).fights).toEqual(before)
})

it('a name cannot leave the folder, and values that are not a fight are refused', () => {
  expect(saveFight(game, draft('../../밖'))).toMatchObject({ ok: true })
  expect(readdirSync(join(game, 'gym/fights'))).toHaveLength(1)
  expect(existsSync(join(game, '..', '밖.json'))).toBe(false)
  expect(saveFight(game, { ...draft(), scene: { ...placed } })).toMatchObject({ ok: false })
  expect(saveFight(game, { ...draft(), name: ' ' })).toMatchObject({ ok: false })
})

it('the same values play the same; another damage first differs at the hit, by the hit points lost', () => {
  const was = replay(skill), same = replay(skill), harder = replay({ ...skill, damage: 3 })
  expect(firstValueDifference(was, same)).toBeNull()
  const hits = fightHits(was)
  expect(hits.length).toBeGreaterThan(0)
  expect(firstValueDifference(was, harder)).toBe(hits[0].time)
  expect(totalDamage(fightHits(harder)) - totalDamage(hits)).toBe(hits.length)
  const moments = fightMoments(was, harder)
  expect(moments[0]).toBe(0)
  expect(moments.every((time, index) => index === 0 || time > moments[index - 1] && time - moments[index - 1] <= ARENA_STEP)).toBe(true)
})

it('a moved weapon changes no number, but the values are not the same', () => {
  const values = draft().values, moved = { ...hand, frames: hand.frames.map((frame) => frame && { ...frame, at: [6, 5] as [number, number] }) }
  expect(sameFightValues(values, { ...values, attacker: { ...values.attacker, motions: { attack: { ...motion, hand: moved } } } })).toBe(false)
})

it('the character as it was keeps its pictures now, without motions whose cuts are not the same number', () => {
  const now = { name: 'knight', motions: [{ name: 'attack', durations: [50, 50], sheet: { frameCount: 2 } }, { name: 'walk', sheet: { frameCount: 4 } }] } as unknown as CharacterView
  const past = pastCharacter(now, { name: 'knight', motions: { attack: motion, walk: { file: 'walk.png', durations: [80] } } })
  expect(past.motions).toEqual([{ name: 'attack', durations: [100, 100], hand, loop: undefined, hurtboxes: undefined, sheet: { frameCount: 2 } }])
})

it('the reach is where the farthest box ends, and dragging it changes that box only', () => {
  const [state] = replay(skill)
  expect(reachOf(skill, state, 'side')).toMatchObject({ px: 30, end: { x: 90 } })
  const longer = setReach(skill, 48)
  expect(reachOf(longer, state, 'side')?.px).toBe(48)
  expect(longer).toEqual({ ...skill, hitboxes: [{ ...skill.hitboxes![0], box: { x: 5, y: -30, width: 43, height: 30 } }], hitbox: { x: 5, y: -30, width: 43, height: 30 } })
})
