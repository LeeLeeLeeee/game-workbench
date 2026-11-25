import { skillIssues, type EffectFile, type SkillFile } from '../../../shared/playAssets'
import type { PlayAssetList } from '../../../shared/contracts/assets'
import { getCharacter } from '../../assets/scan'
import { Refusal, type OpsDeps } from './context'

/** Frame counts per character/motion, read once per call. */
export function motionFrames(gamePath: string): (character: string, motion: string) => number | null {
  const cache = new Map<string, Map<string, number> | null>()
  return (character, motion) => {
    if (!cache.has(character)) {
      const view = getCharacter(gamePath, character)
      cache.set(character, view ? new Map(view.motions.map((item) => [item.name, item.sheet.frameCount])) : null)
    }
    return cache.get(character)?.get(motion) ?? null
  }
}

export function effectsOf(list: PlayAssetList): Map<string, EffectFile> {
  return new Map(list.effects.flatMap((entry) => entry.effect ? [[entry.id, entry.effect] as const] : []))
}

/** Character/motion presence plus the skill rules against those frames and the given effects. */
export function skillProblems(skill: SkillFile, frames: (character: string, motion: string) => number | null, effects: ReadonlyMap<string, EffectFile>): string[] {
  const count = frames(skill.character, skill.motion)
  const missing = count === null ? [`캐릭터 ${skill.character}의 동작 ${skill.motion}을 찾을 수 없습니다(list_characters로 확인).`] : []
  return [...missing, ...skillIssues(skill, count, effects)]
}

/**
 * Before an existing effect/skill file is replaced: the user must not be editing it in the app. When the screen state
 * cannot be read, the overwrite is refused too (fail closed); reads and new files do not need this.
 */
export async function ensureNotEditing(deps: OpsDeps, key: string, what: '이펙트' | '스킬'): Promise<void> {
  const reply = await deps.renderer({ kind: 'state' }, 5000)
  if (!reply.ok) {
    throw new Refusal('screen-unknown', `앱 화면 상태를 확인하지 못해 기존 ${what} 파일을 덮어쓰지 않았습니다: ${reply.message}`,
      `앱 창이 열려 있는지 확인하고 다시 시도하세요. 새 ${what} 만들기와 조회는 지금도 할 수 있습니다.`)
  }
  const editing = reply.screen.unsaved.find((item) => item.startsWith(`${key} `))
  if (editing) throw new Refusal('user-editing', `사용자가 앱에서 이 ${what} 편집 중이며 저장하지 않은 변경이 있습니다: ${editing}`, '사용자에게 저장하거나 되돌린 뒤 다시 요청해 달라고 하세요.')
}
