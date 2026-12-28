import { expect, it } from 'vitest'
import { added, playerStartChoices } from '../../src/renderer/assets/maker/roomEdits'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import type { RoomPlacement } from '../../src/shared/maker/room'

type Assets = Parameters<typeof added>[5]
// `added` reads only the role and whether it is a stand-in.
const assets = { props: {}, actors: { hero: { role: 'player' }, temp: { role: 'player', standin: true }, foe: { role: 'enemy' } } } as unknown as Assets
const tags = (...names: string[]): string[] => names.reduce((map, name) =>
  added(map, { kind: 'actor', name }, [40, 40], [4, 4], true, assets, {}).next,
blankRoom({ view: 'quarter', tileSize: 16, size: [12, 12] }, {}, null) as RoomPlacement).actors.map(actor => actor.tag)

it('makes the first hero of a room its hero, and later ones someone to talk to', () => {
  expect(tags('hero', 'hero', 'foe', 'hero')).toEqual(['player', '', 'enemy', ''])
})

it('does not count a stand-in as the hero of the room', () => {
  expect(tags('temp', 'hero', 'hero')).toEqual(['player', 'player', ''])
})

it('offers the remaining hero placements only when the last start disappears and waits for a choice', () => {
  const actor = { asset: 'hero', tag: '', at: [40, 40] as [number, number], order: 1, scale: 1 }
  const actors = [
    actor, { ...actor, asset: 'temp', order: 2 }, { ...actor, asset: 'foe', order: 3 },
    { ...actor, tag: 'enemy', order: 4 }, { ...actor, order: 5 }
  ]
  expect(playerStartChoices({ actors: [...actors, { ...actor, tag: 'player', order: 6 }] }, assets)).toEqual([])
  expect(playerStartChoices({ actors }, assets)).toEqual([0, 4])
  expect(actors.map(a => a.tag)).toEqual(['', '', '', 'enemy', ''])
  expect(playerStartChoices({ actors: actors.slice(1, 4) }, assets)).toEqual([])
})
