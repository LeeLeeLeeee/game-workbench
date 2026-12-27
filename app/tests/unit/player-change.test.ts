import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSkill, listPlayAssets, saveSkill } from '../../src/main/assets/playAssets'
import { characterSettingsOf } from '../../src/main/characterSettings'
import { changePlayer, stepPlayerChange } from '../../src/main/maker/playerChange'
import { saveWeaponArms, weaponArms } from '../../src/main/weapons'
import { createBlankRoom } from '../../src/main/maker/roomEditor'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { EASY_JUMP } from '../../src/shared/jump'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import { resizeSkill } from '../../src/shared/play/resizeSkill'
import { readPlacement } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.'), getPath: () => tmpdir() }, dialog: {}, shell: {}, BrowserWindow: {}, ipcMain: {} }))

let game: string
let rooms: string[]
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-player-change-'))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  character('old', ['공격', '구르기'])
  character('new', ['공격', '걷기'], { gameScale: 2 })
  character('friend', ['공격'])
  rooms = [0, 1, 2].map(() => {
    const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 17] }, 'right')
    if (!made.ok) throw new Error(made.message)
    return made.room
  })
  stand(rooms[0], ['old', 'player'])
  stand(rooms[1], ['old', 'enemy'], ['old', 'player'])
  stand(rooms[2], ['friend', 'player'])
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

function character(name: string, motions: string[], more: Record<string, unknown> = {}, tall = 12): void {
  const folder = join(game, 'assets/characters', name)
  mkdirSync(folder, { recursive: true })
  const frames = (count: number) => ({ frameWidth: 12, frameHeight: 12, frameCount: count, fps: 8, loop: false })
  const png = (count: number) => PNG.sync.write(new PNG({ width: 12 * count, height: 12, fill: true }))
  const standing = new PNG({ width: 12, height: 12 })
  standing.data.fill(255, (12 - tall) * 12 * 4)
  writeFileSync(join(folder, '기준그림.png'), PNG.sync.write(standing))
  for (const motion of motions) writeFileSync(join(folder, `${motion}.png`), png(4))
  writeFileSync(join(folder, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', role: 'player', ...more,
    motions: { 기준그림: frames(1), ...Object.fromEntries(motions.map((motion) => [motion, frames(4)])) } }))
}
function stand(room: string, ...actors: [string, string][]): void {
  const file = join(game, 'art/make', room, '05-map/placement.json')
  const placement = JSON.parse(readFileSync(file, 'utf8'))
  placement.actors = actors.map(([asset, tag], order) => ({ asset, at: [40 + order * 30, 240], scale: 1, tag, order }))
  writeFileSync(file, JSON.stringify(placement))
}
const skill = (name: string, who: string, motion: string): string => {
  const made = createSkill(game, newSkill('new', name, who, motion, 4, 2, 'melee', 'side'))
  if (!made.ok) throw new Error(made.message)
  return made.id
}
const settings = (characters: Record<string, CharacterSettings>) =>
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters }))
const stood = () => rooms.map((room) => readPlacement(game, room).actors.map(({ asset, tag, scale }) => `${asset}/${tag}/${scale}`))
const skills = () => listPlayAssets(game).skills.flatMap(({ skill: entry }) => entry ? [`${entry.character}/${entry.name}`] : []).sort()
const change = (everyRoom = true) => {
  const result = changePlayer(game, { room: rooms[0], from: ['old'], to: 'new', everyRoom })
  if (!result.ok) throw new Error(result.message)
  return result
}
const step = (id: string, way: 'undo' | 'redo') => expect(stepPlayerChange(game, id, way)).toMatchObject({ ok: true, skipped: [] })

it('changes the hero of the other rooms with its values and skills, and takes all of it back at once', () => {
  const [cut, roll] = [skill('베기', 'old', '공격'), skill('구르기', 'old', '구르기')]
  settings({ old: { hp: 12, speed: 100, nearMiss: { enabled: true, cells: 0.5 }, footpath: { enabled: true, width: 3, color: '#ffe184', blocks: true }, keys: { Z: cut, X: cut, Shift: roll } } })
  const before = { stood: stood(), skills: skills(), settings: characterSettingsOf(game) }

  const result = change()
  expect(result).toMatchObject({ rooms: 1, skipped: [], copied: ['베기'], lost: [{ name: '구르기', why: '‘구르기’ 동작 없음' }] })
  // The open room is its editor's; another hero and the old one as an enemy stay.
  expect(stood()).toEqual([['old/player/1'], ['old/enemy/1', 'new/player/2'], ['friend/player/1']])
  const after = characterSettingsOf(game)
  expect(after.old).toEqual(before.settings.old)
  expect(after.new).toMatchObject({ hp: 12, speed: 100, nearMiss: { enabled: true, cells: 0.5 }, footpath: { enabled: true, width: 3, color: '#ffe184', blocks: true } })
  const copy = after.new.keys?.Z
  expect(after.new.keys).toEqual({ Z: copy, X: copy })
  expect(listPlayAssets(game).skills.find(({ id }) => id === copy)?.skill).toMatchObject({ character: 'new', name: '베기', motion: '공격' })

  step(result.id, 'undo')
  expect({ stood: stood(), skills: skills(), settings: characterSettingsOf(game) }).toEqual(before)
  step(result.id, 'redo')
  expect(characterSettingsOf(game).new).toMatchObject({ hp: 12, speed: 100 })
  expect(stood()[1]).toEqual(['old/enemy/1', 'new/player/2'])
  step(result.id, 'undo')
  expect({ stood: stood(), skills: skills(), settings: characterSettingsOf(game) }).toEqual(before)
})

it('moves the skill on a weapon with the hero, which would not fire in the new one\'s hand (W176)', () => {
  const [shot, other] = [skill('지팡이 탄', 'old', '공격'), skill('활', 'friend', '공격')]
  saveWeaponArms(game, 'staff', { skill: shot, magazine: 8 })
  saveWeaponArms(game, 'bow', { skill: other })
  settings({ old: { weapon: 'staff' } })
  const before = { weapons: weaponArms(game), skills: skills() }

  // In one room only, the old hero still uses it.
  expect(change(false).lost).toEqual([{ name: '지팡이 탄', why: '무기에 단 스킬은 한 주인공만 쓸 수 있음' }])
  expect({ weapons: weaponArms(game), skills: skills() }).toEqual(before)

  const result = change()
  expect(result).toMatchObject({ copied: ['지팡이 탄'], lost: [] })
  const { staff, bow } = weaponArms(game).weapons
  expect([staff.magazine, bow.skill]).toEqual([8, other])
  expect(listPlayAssets(game).skills.find(({ id }) => id === staff.skill)?.skill).toMatchObject({ character: 'new', name: '지팡이 탄' })
  step(result.id, 'undo')
  expect({ weapons: weaponArms(game), skills: skills() }).toEqual(before)
})

it('makes a copied skill for the height of the new hero, leaving speed, damage and times', () => {
  // 4 px drawn at 1x, and 12 px drawn at 2x: six times as tall.
  character('old', ['공격', '구르기', '쏘기', '찍기'], {}, 4)
  character('new', ['공격', '구르기', '쏘기', '찍기'], { gameScale: 2 })
  const make = (motion: string, kind: 'melee' | 'dash' | 'projectile' | 'area', change: (skill: SkillFile) => void) => {
    const draft = newSkill('new', motion, 'old', motion, 4, 2, kind, 'side')
    change(draft)
    const made = createSkill(game, draft)
    if (!made.ok) throw new Error(made.message)
    return made.id
  }
  const cut = make('공격', 'melee', (draft) => { draft.hitboxes = [{ id: 'cut', from: 2, to: 2, group: 1, box: { x: 2, y: -28, width: 28, height: 26 } }] })
  const roll = make('구르기', 'dash', (draft) => { draft.hitboxes = []; draft.combat!.dashDistance = 30 })
  const shot = make('쏘기', 'projectile', (draft) => {
    draft.anchors = { muzzle: [{ frame: 0, x: 9, y: -14 }] }
    Object.assign(draft.combat!.delivery!, { origin: 'muzzle', radius: 5 })
  })
  const area = make('찍기', 'area', (draft) => { Object.assign(draft.combat!.delivery!, { radius: 8 }) })
  settings({ old: { keys: { Z: cut, Shift: roll, X: shot, C: area } } })
  const before = listPlayAssets(game).skills
  const result = change()
  expect(result.lost).toEqual([])
  const keys = characterSettingsOf(game).new.keys
  const [oldShot, ...copies] = [shot, keys?.Z, keys?.Shift, keys?.X, keys?.C].map((id) => listPlayAssets(game).skills.find((entry) => entry.id === id)?.skill)
  expect(copies[0]).toMatchObject({ damage: 1, cooldownMs: 600, hitboxes: [{ box: { x: 12, y: -168, width: 168, height: 156 } }] })
  expect(copies[1]).toMatchObject({ hitboxes: [], combat: { dashDistance: 180, dashMs: 180 } })
  expect(copies[2]).toMatchObject({ anchors: { muzzle: [{ frame: 0, x: 54, y: -84 }] } })
  expect(copies[2]?.combat?.delivery).toEqual(oldShot?.combat?.delivery)
  expect(copies[3]).toMatchObject({ combat: { delivery: { kind: 'area', radius: 48 } } })
  step(result.id, 'undo')
  expect(listPlayAssets(game).skills).toEqual(before)
})

it('puts a box on the feet row of the new motion', () => {
  const skill = { ...newSkill('a', '베기', 'old', '공격', 4, 2, 'melee', 'side'),
    hitboxes: [{ id: 'cut', from: 2, to: 2, group: 1, box: { x: 2, y: -10, width: 10, height: 8, groundY: 33 } }] }
  // Row 33 is 2 px under the motion's own feet, so the game put it at -8.
  expect(resizeSkill(skill, 3, { scale: 1, groundY: 31 }, 95).hitboxes?.[0].box).toEqual({ x: 6, y: -24, width: 30, height: 24, groundY: 95 })
  expect(resizeSkill(skill, 1, { scale: 1, groundY: 33 }).hitboxes?.[0].box).toEqual({ x: 2, y: -10, width: 10, height: 8 })
})

it('keeps what the new hero already has', () => {
  const [cut, mine] = [skill('베기', 'old', '공격'), skill('공격', 'new', '공격')]
  settings({ old: { hp: 12, speed: 100, keys: { Z: cut } }, new: { hp: 7, keys: { Q: mine } } })
  const result = change()
  expect(result).toMatchObject({ lost: [], copied: [] })
  expect(characterSettingsOf(game).new).toEqual({ hp: 7, speed: 100, keys: { Q: mine } })
  step(result.id, 'undo')
  expect(characterSettingsOf(game).new).toEqual({ hp: 7, keys: { Q: mine } })
})

it('gives a new hero with the easy jump the old one\'s height beside it, and takes back only that', () => {
  settings({ old: { jump: { cells: 3.75, riseMs: 500, lateMs: 200 } }, new: { jump: EASY_JUMP } })
  const result = change()
  expect(characterSettingsOf(game).new).toEqual({ jump: { cells: 3.75, riseMs: 500, lateMs: 100, earlyMs: 100, lowCells: 1.5 } })
  step(result.id, 'undo')
  expect(characterSettingsOf(game).new).toEqual({ jump: EASY_JUMP })
  settings({ old: { hp: 3 }, new: { jump: EASY_JUMP } })
  change()
  expect(characterSettingsOf(game).new).toEqual({ hp: 3, jump: EASY_JUMP })
})

it('puts the new hero\'s own skill of the same motion on the key instead of a copy', () => {
  const [cut, mine] = [skill('베기', 'old', '공격'), skill('공격', 'new', '공격')]
  settings({ old: { keys: { Z: cut } } })
  const own = listPlayAssets(game).skills.find(({ id }) => id === mine)
  expect(change()).toMatchObject({ lost: [], copied: [] })
  expect(characterSettingsOf(game).new).toEqual({ keys: { Z: mine } })
  expect(listPlayAssets(game).skills.find(({ id }) => id === mine)).toEqual(own)
})

it('changes only the open room when asked, still with the values', () => {
  settings({ old: { hp: 12 } })
  const before = stood()
  expect(change(false)).toMatchObject({ rooms: 0 })
  expect(stood()).toEqual(before)
  expect(characterSettingsOf(game).new).toEqual({ hp: 12 })
})

it('leaves what was changed after the swap when it is taken back', () => {
  const cut = skill('베기', 'old', '공격')
  settings({ old: { hp: 12, speed: 100, keys: { Z: cut } } })
  const result = change()
  const now = characterSettingsOf(game)
  const copy = listPlayAssets(game).skills.find(({ id }) => id === now.new.keys?.Z)?.skill
  if (!copy) throw new Error('no copy')
  expect(saveSkill(game, { ...copy, damage: 3 })).toMatchObject({ ok: true })
  settings({ ...now, new: { ...now.new, hp: 20 } })
  step(result.id, 'undo')
  expect(characterSettingsOf(game).new).toEqual({ hp: 20 })
  expect(skills()).toEqual(['new/베기', 'old/베기'])
})

it('changes nothing when the settings file cannot be read', () => {
  const file = join(game, 'workbench-characters.json')
  writeFileSync(file, '{')
  const before = stood()
  expect(changePlayer(game, { room: rooms[0], from: ['old'], to: 'new', everyRoom: true })).toMatchObject({ ok: false })
  expect(stood()).toEqual(before)
  expect(readFileSync(file, 'utf8')).toBe('{')
  expect(existsSync(join(game, 'assets/skills'))).toBe(false)
})

it('keeps the stand-in jump and speed at the same feet, and restores the registered values on undo', () => {
  stand(rooms[1], ['@hero', 'player'])
  const before = readPlacement(game, rooms[1]).actors[0]
  const temporary = { speed: 85, jump: { cells: 3.5, riseMs: 400 } }
  const original = { speed: 60, jump: { cells: 2, riseMs: 250 } }
  settings({ '@hero': temporary, new: original })
  const result = changePlayer(game, { room: rooms[0], from: ['@hero'], to: 'new', everyRoom: true })
  if (!result.ok) throw new Error(result.message)
  expect(characterSettingsOf(game).new).toEqual(temporary)
  expect(readPlacement(game, rooms[1]).actors[0]).toEqual({ ...before, asset: 'new', scale: 2 })
  step(result.id, 'undo')
  expect(characterSettingsOf(game).new).toEqual(original)
  expect(readPlacement(game, rooms[1]).actors[0]).toEqual(before)
})

it('keeps what was set on the hero after it took the place of a stand-in in another room', () => {
  stand(rooms[0], ['@hero', 'player'])
  stand(rooms[1], ['new', 'player'])
  settings({ '@hero': { speed: 85, jump: { cells: 3.5, riseMs: 400 } }, new: { speed: 120, jump: { cells: 5, riseMs: 300 } } })
  expect(changePlayer(game, { room: rooms[0], from: ['@hero'], to: 'new', everyRoom: true })).toMatchObject({ ok: true })
  expect(characterSettingsOf(game).new).toMatchObject({ speed: 120, jump: { cells: 5, riseMs: 300 } })
})
