import { expect, test } from 'vitest'
import { rehearsalFrame, type ArenaPicture } from '../../src/renderer/gym/arenaPicture'
import { fightMotion } from '../../src/shared/motionUse'
import type { CharacterView, MotionView } from '../../src/shared/types'

const attack = { name: '때리기', hasVisibleFrames: true } as MotionView
const motions = [attack, ...['e', 'w', 'n'].map(dir => ({
  ...attack, name: '때리기-' + dir, of: attack.name, dir
} as MotionView))]
const actor = { directions: { base: 's', set: 'top-down', drawn: ['e', 's', 'w', 'n'], flip: {} }, motions } as CharacterView

test('판정 쪽의 공격 그림을 고르고 기준 동작은 바꾸지 않는다', () => {
  const faces = [[1, 0], [0, 1], [-1, 0], [0, -1]]
  expect(faces.map(([x, y]) => fightMotion(actor, attack, 'top', { x, y }, false).motion.name))
    .toEqual(['때리기-e', '때리기', '때리기-w', '때리기-n'])
  expect(attack.name).toBe('때리기')
})

test('비어 있는 왼쪽은 오른쪽을 뒤집고, 옆뷰와 방향 없는 캐릭터는 기준 동작을 쓴다', () => {
  const left = { x: -1, y: 0 }
  expect(fightMotion({ ...actor, motions: motions.slice(0, 2) }, attack, 'top', left, false)).toMatchObject({ motion: motions[1], flip: true })
  expect(fightMotion(actor, attack, 'side', left, false)).toEqual({ motion: attack, flip: true })
  expect(fightMotion({ ...actor, directions: undefined }, attack, 'top', left, false)).toEqual({ motion: attack, flip: true })
})



test('방향 없는 위보기와 옆보기는 기존 반 배율과 시트 아래를 발로 쓰는 방식을 유지한다', () => {
  const motion = { ...attack, groundY: 136, sheet: { frameWidth: 160, frameHeight: 192 } } as MotionView
  const picture = { view: 'top', scale: { attacker: 0.25 }, attacker: actor } as ArenaPicture
  expect(rehearsalFrame({ ...picture, view: 'side' }, motion, 'attacker')).toEqual({ scale: 0.5, left: 40, top: 96 })
  expect(rehearsalFrame({ ...picture, attacker: { ...actor, directions: undefined } }, motion, 'attacker')).toEqual({ scale: 0.5, left: 40, top: 96 })
  expect(rehearsalFrame(picture, motion, 'attacker')).toEqual({ scale: 0.25, left: 20, top: 34 })
})
