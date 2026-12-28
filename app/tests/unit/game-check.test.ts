import { describe, expect, it } from 'vitest'
import { gameFindings, isKept, type CheckedAsset, type CheckFacts } from '../../src/shared/gameCheck'
import type { GameMap, GameMapDoor, GameMapRoom } from '../../src/shared/maker/gameMap'

const asset = (name: string, more: Partial<CheckedAsset> = {}): CheckedAsset => ({ name, title: name, kind: 'character', scale: 1, paletteName: null, paletteIssue: null,
  motions: [{ name: '걷기', bad: [], off: [], frame: 0, model: false }], ...more })
const door = (id: string, links: GameMapDoor['links'] = []): GameMapDoor => ({ id, name: id, at: [8, 16], links })
const room = (name: string, doors: GameMapDoor[], hero = false): GameMapRoom => ({ name, title: name, size: [320, 180], view: 'side', inGame: true,
  layout: { doors, heroes: hero ? [{ asset: 'hero', at: [0, 0] }] : [], characters: [], pass: ['.'] } })
const map = (rooms: GameMapRoom[], start: string | null): GameMap => ({ rooms, positions: {}, start: start === null ? null : { room: start }, screen: [480, 270], clearColor: '#000000', items: [], canUndo: false, canRedo: false })
const facts = (more: Partial<CheckFacts> = {}): CheckFacts => ({ overview: null, map: null, notices: null, rooms: [], assets: [], unused: [], ...more })
const off = (...colors: string[]): CheckedAsset['motions'] => [{ name: 'tiles', bad: [], off: colors, frame: 0, model: false }]

describe('게임 검사', () => {
  it('opens the matching palette and motion for each warning', () => {
    const key = asset('key', { motions: [
      { ...off()[0], name: 'icon', productionOff: ['#ffffff'], frame: 2 },
      { ...off('#123456')[0], name: 'held', productionOff: [] }
    ] })
    const found = gameFindings(facts({ assets: [key] }))
    expect(found).toHaveLength(2)
    expect(found).toContainEqual(expect.objectContaining({ says: expect.stringContaining('게임 팔레트'), open: { view: 'asset', name: 'key', motion: 'held', frame: 0, gamePalette: true } }))
    expect(found).toContainEqual(expect.objectContaining({ says: expect.stringContaining('제작 팔레트'), open: { view: 'asset', name: 'key', motion: 'icon', frame: 2 } }))
  })

  it('finds nothing in a game whose checks all pass', () => {
    const linked = map([room('a', [door('right', [{ room: 'b', exit: 'left' }])], true), room('b', [door('left', [{ room: 'a', exit: 'right' }]), door('out')])], 'a')
    expect(gameFindings(facts({ map: linked, assets: [asset('hero')] }))).toEqual([])
  })

  it('says which door leads nowhere and which room cannot be reached, and opens the map there', () => {
    const broken = map([room('a', [door('right', [{ room: 'gone', exit: 'left' }]), door('up', [{ room: 'b', exit: 'none' }])], true), room('b', [door('left')])], 'a')
    expect(gameFindings(facts({ map: broken })).map(({ id, open }) => [id, open])).toEqual([
      ['door:a/right', { view: 'map', room: 'a', door: 'right' }], ['door:a/up', { view: 'map', room: 'a', door: 'up' }], ['room-reach:b', { view: 'map', room: 'b' }]])
  })

  it('says which rooms in the game name motions that are gone, before those that only differ', () => {
    const found = gameFindings(facts({ map: map([room('a', [], true)], 'a'), oldMotions: [{ room: 'b', missing: [], differs: true }, { room: 'a', missing: ['인사'], differs: true }] }))
    expect(found.map(({ id, group }) => [id, group])).toEqual([['room-motions:a', 'broken'], ['room-motions:b', 'old']])
    expect(found[0].says).toContain('인사')
  })

  it('leaves the rooms of a game that starts in its own scene alone', () => {
    expect(gameFindings(facts({ map: map([room('a', []), room('b', [])], null) }))).toEqual([])
  })

  it('tells a stray colour once, on the wall it comes from, and on a room only for colours of its own', () => {
    const wall = asset('wall', { kind: 'wall', motions: off('#111111', '#222222') })
    const found = gameFindings(facts({ assets: [wall, asset('one', { kind: 'map', motions: off('#111111') }), asset('two', { kind: 'map', motions: off('#111111', '#333333') })] }))
    expect(found.map(({ id, rooms }) => [id, rooms])).toEqual([['palette:wall', ['one', 'two']], ['palette:two', ['one']]])
  })

  it('puts what breaks the game before looks, and unused assets last', () => {
    const bad = asset('bat', { scale: 1.5, motions: [{ name: '걷기', bad: [{ id: 'size', label: '크기', detail: '프레임 16×16 · 시트 40×16' }], off: [], frame: 0, model: false }] })
    const found = gameFindings(facts({ unused: [{ type: 'asset', id: 'old', title: '옛것' }], assets: [bad, asset('old')] }))
    expect(found.map(({ id, group }) => [id, group])).toEqual([['size:bat', 'broken'], ['scale:bat', 'look'], ['unused:asset/old', 'unused']])
  })

  it('keeps 「그대로 둠」 only while the finding says the same', () => {
    const [first] = gameFindings(facts({ assets: [asset('wall', { motions: off('#111111') })] }))
    const [more] = gameFindings(facts({ assets: [asset('wall', { motions: off('#111111', '#222222') })] }))
    const kept = { [first.id]: first.mark }
    expect([isKept(kept, first), isKept(kept, more), isKept({}, first)]).toEqual([true, false, false])
  })
})
