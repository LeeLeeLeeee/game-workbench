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
