import { describe, expect, test } from 'vitest'
import { compareScale, FIGHT_MARGIN, fightCamera, seenState, type FightExtent } from '../../src/renderer/gym/fightCamera'
import { bodyFrame } from '../../src/renderer/gym/arenaPicture'
import type { ArenaState } from '../../src/shared/arena'
import type { MotionView } from '../../src/shared/types'

const main = { left: 20, top: 40, right: 180, bottom: 112 }
const size = { width: 1200, height: 420 }

describe('저장한 싸움의 화면', () => {
  test('두 싸움이 지나는 자리를 모두 담고, 한 배율 더 키우면 넘친다', () => {
    const camera = fightCamera({ main, rest: new Map() }, size, 1)
    expect(Number.isInteger(camera.zoom)).toBe(true)
    expect(camera.x).toBeLessThanOrEqual(main.left)
    expect(camera.x + camera.width).toBeGreaterThanOrEqual(main.right)
    expect((main.top - camera.y) * camera.zoom).toBeGreaterThanOrEqual(FIGHT_MARGIN.top - 1)
    expect((camera.y + camera.height - main.bottom) * camera.zoom).toBeGreaterThanOrEqual(FIGHT_MARGIN.bottom - 1)
    const next = camera.zoom + 1
    expect((main.right - main.left) * next + FIGHT_MARGIN.side * 2 > size.width || (main.bottom - main.top) * next + FIGHT_MARGIN.top + FIGHT_MARGIN.bottom > size.height).toBe(true)
  })
  test('맞는 범위에 들지 않은 적은 잘리면 빼고, 다 보이면 둔다', () => {
    const extent: FightExtent = { main, rest: new Map([['B', { left: 100, top: 50, right: 150, bottom: 112 }], ['C', { left: 80, top: -60, right: 130, bottom: 24 }]]) }
    const camera = fightCamera(extent, size, 1)
    expect([...camera.hidden]).toEqual(['C'])
    const state = { targets: [{ id: 'A' }, { id: 'B' }, { id: 'C' }] } as unknown as ArenaState
    expect(seenState(state, camera).targets.map(({ id }) => id)).toEqual(['A', 'B'])
  })
  test('위에 선 적의 다리가 HP 줄에 걸리면 화면 밖에 두고, 걸리지 않으면 함께 담는다', () => {
    const at = (bottom: number): FightExtent => ({ main, rest: new Map([['C', { left: 80, top: bottom - 72, right: 130, bottom }]]) }), tall = { width: 700, height: 900 }
    expect([...fightCamera(at(24), tall, 1).hidden]).toEqual([])
    expect([...fightCamera(at(36), tall, 1).hidden]).toEqual(['C'])
  })
  test('게임 표시 크기로 발을 자리에 맞추고, 기본 장면은 절반 크기 그대로다', () => {
    const motion = { sheet: { frameWidth: 96, frameHeight: 96 }, groundY: 90 } as MotionView
    expect(bodyFrame(motion, 2, true)).toEqual({ scale: 2, left: 96, top: 180 })
    expect(bodyFrame(motion, 2, false)).toEqual({ scale: 0.5, left: 24, top: 48 })
  })
  test.each([[1, 2], [2, 2], [0.5, 2], [0.4, 4], [0.25, 4], [0.2, 6]])('게임 크기 %s배에서 그림 한 점이 견주는 그림의 한 점보다 작지 않다', (scale, by) => {
    expect(compareScale([1, scale])).toBe(by)
    expect(scale * by).toBeGreaterThanOrEqual(1)
  })
})
