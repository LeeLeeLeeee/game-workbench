import { it } from 'vitest'
import type { MotionHand } from '../../src/shared/weapon'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const hand = (...xs: number[]): MotionHand => ({ version: 1, source: 'marked', frames: xs.map(x => ({ at: [x, 9], pose: 'held', layer: 'front' })) })
const views = ['side', 'top-down', 'quarter'] as const

// A campfire anywhere in the game changes what a fall forgets, so each is a game of its own.
it.each([false, true])('대사 뒤 대기와 걷기는 다른 상태에서 돌아온 뒤에도 이어지고, 대화 완료는 그 배치에만 남는다 (모닥불 %s)', async rest => {
  const rooms = Object.fromEntries(views.map((view): [string, TestRoom] => {
    const side = view === 'side'
    const y = side ? 96 : 104
    const words = { lines: ['받아!', '고마워!'], again: 'off', lineMotions: [
      { line: '받아!', motion: null, speakerMotion: '물기', after: { hero: { asset: 'hero', idle: '빈손대기', move: '빈손걷기' }, speakerIdle: '물기' } },
      { line: '고마워!', motion: null }] }
    const name = view.replace('-', '_')
    return [name, { view, pass: [...Array<string>(side ? 6 : 14).fill('.'.repeat(24)), ...(side ? ['#'.repeat(24)] : [])],
      actors: [{ asset: 'hero', at: [80, y], tag: 'player' }, { asset: 'guide', at: [90, y], tag: 'npc', idleMotion: '대기', talk: words },
        { asset: 'guide', at: [200, y], tag: 'npc', talk: { ...words, again: { line: '또 왔네' } } }] as TestRoom['actors'],
      more: { roomId: name, ...(rest && { rest: [300, y] }) } }]
  }))
  await playTestGame(godot, {
    characters: { hero: ['기준그림', '대기', '걷기', '공격', '맞음', '점프', '빈손대기', '빈손걷기'], guide: ['기준그림', '대기', '물기'] },
    hands: { hero: { 기준그림: hand(10), 대기: hand(10, 10, 10), 걷기: hand(10, 10, 10), 빈손대기: hand(4, 5, 6), 빈손걷기: hand(3, 4, 5), 공격: hand(9, 9, 9) } },
    weapons: ['stick'], skills: [testSkill('swing', 'hero')], settings: { hero: { weapon: 'stick' } }, rooms, published: true
  }, 'talk-after.gd', 'TALK AFTER OK')
}, 90_000)
