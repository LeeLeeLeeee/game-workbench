import { describe, it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W170: a room holds only the boss's body; the hands set on the character come with it and share its health.
describe.each(['side', 'top-down'] as const)('a boss with hands in a %s room', (view) => {
  it('keeps its hands in place, reaches with them, counts one hit once and falls whole', async () => {
    const side = view === 'side'
    const open = '.'.repeat(48), floor = '#'.repeat(48)
    const y = side ? 160 : 152
    const room = (boss: { at: [number, number]; scale?: number; facing?: string }, more: object = {}): TestRoom => ({
      view, pass: side ? [...Array(10).fill(open), floor, floor] : Array(12).fill(open),
      actors: [{ asset: 'hero', at: [40, y], tag: 'player' }, { asset: 'body', tag: 'boss', ...boss }], more
    })
    const wide = [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -40, width: 90, height: 80 } }]
    await playTestGame(godot, {
      characters: { hero: ['기준그림', '공격'], body: ['기준그림'], fist: ['기준그림', '공격', '쓰러지기'] },
      skills: [testSkill('hero-wide', 'hero', { hitboxes: wide }), testSkill('fist-hit', 'fist')],
      weapons: ['club'],
      settings: {
        body: { hp: 9, parts: [{ character: 'fist', at: [-40, -24] }, { character: 'fist', at: [40, -24], facing: 'left' }, { character: 'gone', at: [0, 0] }], drops: [{ item: 'club' }] },
        fist: { hp: 2, speed: 240, sight: 8, attacks: [{ skill: 'fist-hit', to: 1.5 }], drops: [{ item: 'club' }] }
      },
      rooms: {
        first: room({ at: [560, y] }, { roomId: 'first', exits: [{ id: 'east', cell: [47, 9], link: { room: 'next', exit: 'west' } }] }),
        second: room({ at: [400, y], scale: 2, facing: 'left' }),
        next: room({ at: [560, y] }, { roomId: 'next', exits: [{ id: 'west', cell: [0, 9], link: { room: 'first', exit: 'east' } }] })
      }
    }, 'boss-hands.gd', 'HANDS_OK')
  }, 90_000)
})
