// 부모 바꾸기 from the 뼈 목록 (2026-11-22, user: "뼈 목록에서 부모 수정하는 게 UI적으로 더 편하지 않을까?"): which bone
// can take a dragged bone as its child, and why not. The change itself is setParent, as 부모 바꾸기 does it.
import type { Bone } from '../../../shared/maker/skeleton3d'
import { treeRows } from './helpers'

type Refusal = 'top' | 'self' | 'below' | 'already'

/** Said beside the list while the dragged bone is over a bone it cannot hang from. */
const SAID: Record<Refusal, string> = {
  top: '맨 위 뼈는 옮길 수 없습니다. 뼈대에는 맨 위 뼈가 하나 있어야 합니다.',
  self: '자기 자신에게는 매달 수 없습니다.',
  below: '자기에게 매달린 뼈에는 매달 수 없습니다.',
  already: '이미 이 뼈에 매달려 있습니다.'
}

/** Beside a 부모 choice that cannot be picked. */
const MARK: Partial<Record<Refusal, string>> = { self: '이 뼈', below: '이 뼈 아래' }

/** The bone and every bone under it. */
function family(bones: readonly Pick<Bone, 'name' | 'parent'>[], name: string): Set<string> {
  const inside = new Set([name])
  for (let grew = true; grew; ) {
    grew = false
    for (const b of bones) {
      if (b.parent === null || inside.has(b.name) || !inside.has(b.parent)) continue
      inside.add(b.name)
      grew = true
    }
  }
  return inside
}

function refusal(bones: readonly Pick<Bone, 'name' | 'parent'>[], moving: string, target: string): Refusal | null {
  const b = bones.find((x) => x.name === moving)
  if (b === undefined) return null
  if (b.parent === null) return 'top'
  if (target === moving) return 'self'
  if (family(bones, moving).has(target)) return 'below'
  if (b.parent === target) return 'already'
  return null
}

/** Why `moving` cannot hang from `target` (shown beside the list), or null when it can. */
export function dropRefusal(bones: readonly Pick<Bone, 'name' | 'parent'>[], moving: string, target: string): string | null {
  const r = refusal(bones, moving, target)
  return r === null ? null : SAID[r]
}

/**
 * The 부모 choices for `bone` in 뼈 목록 order, each with its depth. `mark` says why a choice cannot be picked (이 뼈,
 * 이 뼈 아래); null = it can. The parent it has now is a choice too: the select shows it as chosen.
 */
export function parentChoices(bones: readonly Bone[], bone: string): { name: string; depth: number; mark: string | null }[] {
  return treeRows(bones).map(({ bone: b, depth }) => {
    const r = refusal(bones, bone, b.name)
    return { name: b.name, depth, mark: r === null ? null : MARK[r] ?? null }
  })
}
