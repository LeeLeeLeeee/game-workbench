import { it } from 'vitest'
import { playTestGame, testSkill, type TestActor, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const picture = (name: string): object => ({ file: `res://assets/characters/${name}/${name}.png`, size: [16, 16], anchor: [8, 16] })
const game = {
  characters: { hero: ['기준그림', '걷기', '공격'], friend: ['기준그림'] },
  weapons: ['pistol', 'sword', 'gold-key'],
  arms: { pistol: { skill: 'shoot', magazine: 2, reserve: 3, reloadMs: 300 }, sword: { skill: 'slash' }, 'gold-key': { skill: 'slash' } },
  props: ['lever'],
  skills: [testSkill('shoot', 'hero', { kind: 'projectile' }), testSkill('slash', 'hero')]
}
const itemAssets = { pistol: picture('pistol'), sword: picture('sword'), 'gold-key': picture('gold-key') }

// W168 G4: an empty hand takes a weapon by touch, a full one only with ↑, and the old one stays on the floor.
it('takes, swaps and puts down weapons in rooms of both views', async () => {
  const rooms: Record<string, TestRoom> = {}
  for (const view of ['side', 'top'] as const) {
    const y = view === 'side' ? 96 : 88
    const pass = view === 'side' ? [...Array<string>(6).fill('.'.repeat(24)), '#'.repeat(24)] : Array<string>(12).fill('.'.repeat(24))
    const at = (asset: string, x: number, order: number, more = {}): object => ({ asset, at: [x, y], order, ...more })
    rooms[view] = { view: view === 'side' ? 'side' : 'top-down', pass, actors: [{ asset: 'hero', at: [16, y], tag: 'player' }],
      more: { items: [at('sword', 48, 1), at('pistol', 112, 2), at('pistol', 176, 3), at('gold-key', 240, 4, { role: 'key' })], itemAssets } }
    rooms[`${view}-crowd`] = { ...rooms[view], actors: [...rooms[view].actors, { asset: 'friend', at: [112, y], tag: 'npc', talk: { lines: ['안녕'] } } as TestActor],
      more: { assetRoot: 'res://assets', items: [at('sword', 72, 1), at('pistol', 40, 2), at('pistol', 112, 3), at('pistol', 360, 4)], itemAssets,
        props: [{ name: 'lever', x: 2, y: 5, order: 7 }],
        exits: [{ id: 'left', cell: [0, 5], opens: 'switch', switch: 7 }, { id: 'right', cell: [23, 5], opens: 'key' }] } }
  }
  await playTestGame(godot, { ...game, rooms }, 'weapon-pickup.gd', 'WEAPON PICKUP OK')
}, 90_000)

// The run keeps the weapon and its shots; the settings keep the one a new run starts with.
it.each([true, false])('keeps the weapon through doors and falls, campfire %s', async (fire) => {
  const pass = [...Array<string>(6).fill('.'.repeat(24)), '#'.repeat(24)]
  const actors: TestActor[] = [{ asset: 'hero', at: [40, 96], tag: 'player' }]
  await playTestGame(godot, {
    ...game, hands: { hero: { 기준그림: { version: 1, source: 'marked', frames: [{ at: [10, 9], pose: 'held', layer: 'front' }] } } },
    settings: { hero: { weapon: 'sword' } }, published: true,
    rooms: {
      a: { view: 'side', pass, actors, more: { itemAssets, items: [{ asset: 'pistol', at: [112, 96], order: 1 }],
        exits: [{ id: 'right', cell: [23, 5], link: { room: 'b', exit: 'left' } }] } },
      b: { view: 'side', pass, actors: [], more: { ...(fire && { rest: [200, 96] }), exits: [{ id: 'left', cell: [0, 5], link: { room: 'a', exit: 'right' } }] } }
    }
  }, 'weapon-run.gd', 'WEAPON RUN OK')
}, 90_000)

// What a fallen enemy, a chest and a door give is a weapon like any other, and waits until it is taken.
it('leaves weapons from enemies, chests and doors lying until they are taken, in every view', async () => {
  const rooms: Record<string, TestRoom> = {}
  for (const view of ['side', 'top', 'quarter'] as const) {
    const [width, height, tileSize] = [14, 7, view === 'quarter' ? 32 : 16]
    const pass = view === 'side' ? [...Array<string>(6).fill('.'.repeat(width)), '#'.repeat(width)] : Array<string>(height).fill('.'.repeat(width))
    const at = (x: number): [number, number] => view === 'quarter' ? [(x - 5 + height) * 16, (x + 6) * 8] : [x * 16 + 8, view === 'side' ? 96 : 88]
    const room = (actors: TestActor[], more: object): TestRoom => ({ view: view === 'top' ? 'top-down' : view, pass, tileSize, actors, more: { assetRoot: 'res://assets', ...more } })
    const door = (id: string, x: number, to: string, exit: string, more = {}): object => ({ id, cell: [x, 5], link: { room: `${view}_${to}`, exit }, ...more })
    rooms[`${view}_a`] = room([{ asset: 'hero', at: at(2), tag: 'player' }, { asset: 'friend', at: at(9), tag: 'enemy' }], {
      itemAssets: { axe: picture('axe'), bow: picture('bow') }, props: [{ name: 'lever', x: 5, y: 5, order: 7, change: { to: 'open', drop: { asset: 'axe' } } }],
      exits: [door('right', 13, 'b', 'left', { reward: { asset: 'bow' } })] })
    rooms[`${view}_b`] = room([], { exits: [door('left', 0, 'a', 'right'), door('right', 13, 'c', 'left')] })
    rooms[`${view}_c`] = room([], { rest: at(7), exits: [door('left', 0, 'b', 'right')] })
  }
  await playTestGame(godot, {
    ...game, weapons: ['pistol', 'sword', 'axe', 'bow'], arms: { ...game.arms, axe: { skill: 'slash' }, bow: { skill: 'shoot' } },
    settings: { hero: { weapon: 'sword' }, friend: { drops: [{ item: 'pistol' }] } }, published: true, rooms
  }, 'weapon-gifts.gd', 'WEAPON GIFTS OK')
}, 90_000)
