import { talkRows } from '../../src/shared/maker/map'
import { expect, it } from 'vitest'
import { withLine } from '../../src/renderer/assets/maker/talkEdit'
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
  const actor = { asset: 'elder', tag: '', at: [0, 0] as [number, number], scale: 1, order: 0, talk: { lines: ['안녕'] } }
  expect(withActorTag(actor, 'enemy')).not.toHaveProperty('talk')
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
