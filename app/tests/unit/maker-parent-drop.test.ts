// 뼈 목록 끌기와 부모 메뉴 (renderer/assets/maker/parentDrop.ts): which bone a bone can hang from, and why not.
import { describe, expect, it } from 'vitest'
import { dropRefusal, parentChoices } from '../../src/renderer/assets/maker/parentDrop'
import { treeRows } from '../../src/renderer/assets/maker/helpers'
import { setParent } from '../../src/shared/maker/skeleton3d'
import { generateSkeleton } from '../../src/shared/maker/templates'

const human = generateSkeleton('human')

describe('dropRefusal', () => {
  it('lets a bone go on any bone outside itself that is not its parent now', () => {
    expect(dropRefusal(human.bones, 'arm_near_up', 'head')).toBeNull()
    expect(dropRefusal(human.bones, 'leg_far_up', 'torso')).toBeNull()
  })

  it('refuses the top bone, the bone itself, a bone under it and its parent now, each with its own reason', () => {
    const reasons = [
      dropRefusal(human.bones, 'root', 'head'),
      dropRefusal(human.bones, 'arm_near_up', 'arm_near_up'),
      dropRefusal(human.bones, 'torso', 'head'),
      dropRefusal(human.bones, 'arm_near_up', 'shoulder_near')
    ]
    expect(reasons.every((r) => r !== null)).toBe(true)
    expect(new Set(reasons).size).toBe(reasons.length)
  })

  it('agrees with setParent: every drop it allows is one setParent makes', () => {
    for (const moving of human.bones) {
      for (const target of human.bones) {
        if (dropRefusal(human.bones, moving.name, target.name) !== null) continue
        const r = setParent(human, moving.name, target.name)
        expect(r.ok && r.value.bones.find((b) => b.name === moving.name)?.parent).toBe(target.name)
      }
    }
  })
})

describe('parentChoices', () => {
  it('lists every bone in 뼈 목록 order; the bone and those under it cannot be picked, the parent now can', () => {
    const choices = parentChoices(human.bones, 'arm_near_up')
    expect(choices.map((c) => [c.name, c.depth])).toEqual(treeRows(human.bones).map((r) => [r.bone.name, r.depth]))
    const mark = (name: string): string | null | undefined => choices.find((c) => c.name === name)?.mark
    expect(mark('arm_near_up')).toBe('이 뼈')
    expect(mark('arm_near_lo')).toBe('이 뼈 아래')
    expect(mark('shoulder_near')).toBeNull()
    expect(mark('head')).toBeNull()
  })
})
