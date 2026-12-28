import { expect, it } from 'vitest'
import { added } from '../../src/renderer/assets/maker/roomEdits'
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
