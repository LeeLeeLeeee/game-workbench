import { it } from 'vitest'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W155 E5: a flying enemy keeps its height in a side room, comes straight at the hero and goes back; from above it walks.
it('flies an enemy in a side room and walks it in a room from above', async () => {
  const open = '.'.repeat(40), floor = '#'.repeat(40)
  const wall = '.'.repeat(22) + '#' + '.'.repeat(17)
  const room = (view: 'side' | 'top-down', at: [number, number], more: string[] = []): TestRoom => ({
    view, actors: [{ asset: 'hero', at: [40, view === 'side' ? 128 : 120], tag: 'player' }, { asset: 'bat', at, tag: 'enemy' }],
    pass: view === 'side' ? [...(more.length ? more : Array(8).fill(open)), floor, floor] : Array(10).fill(open)
  })
  await playTestGame(godot, {
    characters: { hero: ['기준그림'], bat: ['기준그림', '대기', '걷기', '떨어지기', '공격', '쓰러지기'] },
    skills: [testSkill('bat-bite', 'bat')],
    settings: { bat: { fly: true } },
    rooms: { side: room('side', [480, 72]), walled: room('side', [400, 72], [...Array(3).fill(open), ...Array(5).fill(wall)]), top: room('top-down', [480, 72]) }
  }, 'flying-enemy.gd', 'FLY_OK')
})
