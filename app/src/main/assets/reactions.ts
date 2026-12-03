import { readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { CharacterReactions } from '../../shared/contracts/assets'
import type { ActionResult } from '../../shared/types'
import { REACTION_LABELS, type ReactionKey } from '../../shared/play/types'
import { resolveInside } from '../infra/pathGuard'
import { makeDir } from '../maker/store'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'
import { pendingRegistration } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'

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

export function saveReactions(game: string, character: string, reactions: CharacterReactions): ActionResult {
  try {
    if (typeof character !== 'string' || !character || character === '.' || character === '..' || /[\\/]/.test(character)) {
      throw new Error('캐릭터 이름이 올바르지 않습니다.')
    }
    const characterDir = readSettings(game).characterDir
    if (characterDir === null) throw new Error('게임 설정에 캐릭터 폴더가 없습니다.')
    const destination = relative(game, join(resolve(game, characterDir), character))
    const maker = relative(game, join(makeDir(game), character))
    const rel = join(destination, 'asset.json')
    resolveInside(game, rel, { mustBeFile: true })
    return withRegistrationLock(game, maker, destination, () => {
      if (readSettings(game).characterDir !== characterDir) throw new Error('등록 폴더 설정이 바뀌었습니다. 새 폴더를 확인한 뒤 다시 시도하세요.')
      const pending = pendingRegistration(game, maker, destination)
      if (pending) throw new Error(`중단된 에셋 등록을 먼저 복원하세요. ${pending}`)
      const file = resolveInside(game, rel, { mustBeFile: true })
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions)) throw new Error('asset.json 형식을 확인하세요.')
      const checked = readReactions(reactions, raw.motions)
      if (!checked.reactions || checked.reactionWarnings.length) throw new Error(checked.reactionWarnings.join(' · ') || '피격 동작을 확인하세요.')
      writeJsonAtomic(file, { ...raw, reactions: checked.reactions })
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
