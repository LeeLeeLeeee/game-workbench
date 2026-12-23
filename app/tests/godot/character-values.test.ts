import { it } from 'vitest'
import { playTestGame, testSkill, type TestActor, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const open = (view: TestRoom['view'], actors: TestActor[]): TestRoom =>
  ({ view, pass: [...Array(8).fill('.'.repeat(40)), view === 'side' ? '#'.repeat(40) : '.'.repeat(40)], actors })
const hero = (x: number, asset = 'hero'): TestActor => ({ asset, at: [x, 128], tag: 'player' })
const foe = (asset: string, x: number, more: object = {}): TestActor => ({ asset, at: [x, 128], tag: 'enemy', ...more })
const all = ['기준그림', '대기', '걷기', '뛰기', '점프', '착지', '맞기', '쓰러지기', '공격', '숨쉬기', '달리기', '도약', '쿵', '움찔', '쿵쓰러짐']

// W155: a character's health, speed, sight and motions come from the game's settings, a placed enemy's own values first.
it('plays every character with its own values, and without any as before', async () => {
  const rooms: Record<string, TestRoom> = {}
  for (const view of ['side', 'top-down'] as const) {
    rooms[`${view}-set`] = open(view, [hero(40, 'fast'), foe('tough', 460), foe('tough', 540, { override: { hp: 2, speed: 20, sight: 3.5 } }), { ...foe('tough', 600), tag: 'boss' }])
    rooms[`${view}-plain`] = open(view, [hero(40), foe('plain', 460), { ...foe('plain', 600), tag: 'boss' }])
  }
  const motions = { idle: '숨쉬기', move: '달리기', jump: '도약', land: '쿵', hit: '움찔', defeat: '쿵쓰러짐' }
  await playTestGame(godot, {
    characters: { hero: all, fast: all, plain: ['기준그림', '공격'], tough: all },
    skills: [testSkill('skill-hero', 'hero'), testSkill('skill-fast', 'fast'), testSkill('skill-plain', 'plain'), testSkill('skill-tough', 'tough')],
    settings: { fast: { hp: 20, speed: 160, motions }, tough: { hp: 8, speed: 60, sight: 10, motions: { ...motions, idle: '없는동작', hit: '없는동작' } } },
    rooms
  }, 'character-values.gd', 'VALUES_OK')
})
