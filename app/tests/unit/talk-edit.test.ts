import { talkDirection } from '../../src/renderer/assets/maker/TalkBodies'
import { talkRows } from '../../src/shared/maker/map'
import { expect, it } from 'vitest'
import { afterLine, talkFace, withLine } from '../../src/renderer/assets/maker/talkEdit'
import { withActorTag } from '../../src/renderer/assets/maker/spawnEdit'

it('writes, adds and takes away lines, keeping the portrait', () => {
  const talk = { lines: ['어서 와', '조심해'], face: 'elder' }
  expect(withLine(undefined, 0, ' 안녕 ')).toEqual({ lines: ['안녕'] })
  expect(withLine(talk, 1, '잘 가')).toEqual({ lines: ['어서 와', '잘 가'], face: 'elder' })
  expect(withLine(talk, 2, '또 와')?.lines).toHaveLength(3)
  expect(withLine(talk, 0, '')).toEqual({ lines: ['조심해'], face: 'elder' })
  expect(withLine({ lines: ['하나'] }, 0, '  ')).toBeUndefined()
  expect(withLine(talk, 0, '어서 와')).toBe(talk)
})
it('someone who fights does not talk', () => {
  const actor = { asset: 'elder', tag: '', at: [0, 0] as [number, number], scale: 1, order: 0, idleMotion: '숨쉬기', talk: { lines: ['안녕'] } }
  expect(withActorTag(actor, 'enemy')).not.toHaveProperty('talk')
  expect(withActorTag(actor, 'enemy')).not.toHaveProperty('idleMotion')
  expect(withActorTag(actor, 'treasure').idleMotion).toBe('숨쉬기')
  expect(withActorTag(actor, 'treasure').talk).toEqual(actor.talk)
})

it('keeps the next matching expression after an older editor changed lines', () => {
  const lineMotions = [{ line: '뭐?', motion: '웃음' }, { line: '뭐?', motion: '화남' }, { line: '왜?', motion: '슬픔' }]
  const read = (...lines: string[]) => talkRows({ lines, lineMotions }).map(r => r.motion)
  expect(read('뭐?', '왜?')).toEqual(['웃음', '슬픔'])
  expect(read('뭐?', '네?', '왜?')).toEqual(['웃음', null, '슬픔'])
  expect(read('뭐?', '뭐?')).toEqual(['웃음', '화남'])
  expect(read('뭐?')).toEqual(['웃음'])
  expect(talkRows({ face: 'new', lines: ['뭐?'] })[0].motion).toBeNull()
  const talk = { lines: lineMotions.map(r => r.line), lineMotions }
  expect(withLine(talk, 0, '')?.lineMotions?.[0].motion).toBe('화남')
  expect(withLine(talk, 1, '네?')?.lineMotions?.[1]).toEqual({ line: '네?', motion: '화남' })
})

it('keeps both actions on the right occurrence while editing repeated lines', () => {
  const first = { line: '응', motion: null, heroMotion: '내밀기' }
  const second = { line: '응', motion: '웃음', heroMotion: '인사', speakerMotion: '반기기' }
  const talk = { lines: ['응', '응'], lineMotions: [first, second] }
  expect(withLine(talk, 0, '')?.lineMotions).toEqual([second])
  expect(withLine(talk, 1, '응!')?.lineMotions).toEqual([first, { ...second, line: '응!' }])
  expect(withLine(talk, 2, '또 봐')?.lineMotions?.[2]).toEqual({ line: '또 봐', motion: null })
})

it('cuts the old kind of face from the painted body, as the game does', () => {
  const data = new Uint8Array(64 * 64 * 4)
  for (let y = 20; y < 60; y++) for (let x = 22; x < 42; x++) data[(y * 64 + x) * 4 + 3] = 255
  const face = talkFace({ width: 64, height: 64, data })
  expect([face?.width, face?.height]).toEqual([20, 20])
  expect(face?.data.every((value, index) => index % 4 !== 3 || value === 255)).toBe(true)
  expect(talkFace({ width: 8, height: 8, data: new Uint8Array(256) })).toBeNull()
})

it('shows both faces only for nearly level quarter-view dialogue', () => {
  const pair = (dy: number) => [talkDirection(40, dy, 'quarter', 'quarter'), talkDirection(-40, -dy, 'quarter', 'quarter')]
  for (const dy of [-10, 0, 10]) expect(pair(dy)).toEqual(['se', 'sw'])
  for (const dy of [11, 20]) {
    expect(pair(dy)).toEqual(['se', 'nw'])
    expect(pair(-dy)).toEqual(['ne', 'sw'])
  }
  expect([talkDirection(40, 0, 'top-down', 'top-down'), talkDirection(-40, 0, 'top-down', 'top-down')]).toEqual(['e', 'w'])
})

it('keeps the later pose on its own line, replacing both player slots when the character changes', () => {
  const talk = { lines: ['봐', '봐'], again: { line: '고마워' } }
  const first = afterLine(talk, 1, 'bird', 'move', 'step')
  const both = afterLine(first, 1, 'bird', 'speakerIdle', 'smile')
  const swapped = afterLine(both, 1, 'fox', 'idle', 'look')
  expect(talkRows(swapped)[0].after).toBeUndefined()
  const renamed = withLine(swapped, 1, '받아')!
  expect(talkRows(renamed)[1].after).toEqual({ speakerIdle: 'smile', hero: { asset: 'fox', idle: 'look' } })
  expect(renamed.again).toEqual(talk.again)
  expect(afterLine(first, 1, 'bird', 'move', '')).toEqual(talk)
})
