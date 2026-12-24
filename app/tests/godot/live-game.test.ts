import { expect, it } from 'vitest'
import { LIVE_ARGS } from '../../src/shared/liveGame'
import { playTestGame, testSkill, type TestGame } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const pass = [...Array<string>(4).fill('.'.repeat(24)), ...Array<string>(2).fill('#'.repeat(24))]
const motions = ['기준그림', '대기', '공격']
const game: TestGame = {
  characters: { hero: motions, slime: ['기준그림', '대기'] },
  skills: [testSkill('slash', 'hero', { name: '베기' })],
  settings: { hero: { hp: 6 }, slime: { hp: 9, speed: 1 } },
  rooms: {
    hall: { view: 'side', pass, actors: [{ asset: 'hero', at: [100, 64], tag: 'player' }, { asset: 'slime', at: [260, 64], tag: 'enemy' }],
      more: { exits: [{ id: 'east', cell: [23, 3], link: { room: 'yard', exit: 'west' } }] } },
    yard: { view: 'side', pass, actors: [{ asset: 'slime', at: [300, 64], tag: 'enemy' }],
      more: { exits: [{ id: 'west', cell: [0, 3], link: { room: 'hall', exit: 'east' } }] } }
  },
  published: true
}

it('켜 둔 게임은 「이 방 처음부터」를 누를 때만 값을 다시 읽고, 못 읽으면 앞의 값으로 들어온 순간부터 다시 한다', async () => {
  expect(await playTestGame(godot, game, 'live-game.gd', 'LIVE GAME OK', [...LIVE_ARGS])).toContain('LIVE GAME OK')
})

it('다르게 켠 게임에는 단추도 F5도 없고 값을 읽는 때도 그대로다', async () => {
  expect(await playTestGame(godot, game, 'live-game.gd', 'LIVE GAME OK')).toContain('LIVE GAME OK')
})
