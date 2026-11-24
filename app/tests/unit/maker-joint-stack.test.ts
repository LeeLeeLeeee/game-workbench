import { describe, expect, it } from 'vitest'
import { nextInStack, stackAt, stackPlace, type StackEntry } from '../../src/renderer/assets/maker/jointStack'

const at = (key: string, x: number, y: number, depth: number): StackEntry<string> => ({ item: key, key, x, y, depth })

describe('jointStack (겹친 관절 고르기, 2026-11-22)', () => {
  // Side view: a leg root's start and end on one point, the far one behind; another joint 10px away.
  const joints = [at('hip1_far:tail', 50, 40, 0.6), at('hip1_near:head', 50, 41, 0.2), at('hip1_near:tail', 51, 40, 0.3), at('leg1_near_up:tail', 60, 40, 0.2)]

  it('takes the joints drawn on the spot, front first', () => {
    expect(stackAt(joints, 50, 40).map((e) => e.key)).toEqual(['hip1_near:head', 'hip1_near:tail', 'hip1_far:tail'])
  })

  it('pressing again walks to the next joint there and comes round', () => {
    const stack = stackAt(joints, 50, 40)
    expect(nextInStack(stack, 'hip1_near:head')).toBe('hip1_near:tail')
    expect(nextInStack(stack, 'hip1_near:tail')).toBe('hip1_far:tail')
    expect(nextInStack(stack, 'hip1_far:tail')).toBe('hip1_near:head')
  })

  it('a joint alone keeps itself, and the label says where in the stack the pick is', () => {
    const alone = stackAt(joints, 60, 40)
    expect(nextInStack(alone, 'leg1_near_up:tail')).toBeNull()
    expect(stackPlace(alone, 'leg1_near_up:tail')).toBeNull()
    expect(stackPlace(stackAt(joints, 50, 40), 'hip1_far:tail')).toBe('3/3')
  })

  it('one depth: the order is by name, the same on every press', () => {
    const flat = [at('b:head', 0, 0, 0), at('a:tail', 1, 0, 0)]
    expect(stackAt(flat, 0, 0).map((e) => e.key)).toEqual(['a:tail', 'b:head'])
  })
})
