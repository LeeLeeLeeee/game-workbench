import type { CharacterReactions } from '../../shared/contracts/assets'
import { REACTION_LABELS, type ReactionKey } from '../../shared/play/types'
import { isRecord } from '../../shared/validators'

export function readReactions(value: unknown, motions: Record<string, unknown>): {
  reactions?: CharacterReactions
  reactionWarnings: string[]
} {
  if (value === undefined) return { reactionWarnings: [] }
  if (!isRecord(value)) return { reactions: {}, reactionWarnings: ['피격 동작 연결(reactions)은 객체여야 합니다.'] }
  const reactions: CharacterReactions = {}
  const reactionWarnings: string[] = []
  for (const key of Object.keys(REACTION_LABELS) as ReactionKey[]) {
    if (!Object.hasOwn(value, key)) continue
    const motion = value[key]
    if (motion === null) {
      reactions[key] = null
    } else if (typeof motion === 'string' && Object.hasOwn(motions, motion)) {
      reactions[key] = motion
    } else {
      reactions[key] = null
      reactionWarnings.push(typeof motion === 'string'
        ? `${REACTION_LABELS[key]} 동작 ${motion}가 없습니다.`
        : `${REACTION_LABELS[key]} 동작 이름을 확인하세요.`)
    }
  }
  return { reactions, reactionWarnings }
}
