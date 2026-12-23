import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSkill } from '../../../shared/playAssets'
import { skillSoundIds } from '../../../shared/skillFeedback'
import { createSkill, listPlayAssets, saveSkill } from '../../assets/playAssets'
import { CheckConflict, writeSkillChecks } from '../../gym/checks'
import type { GymGame, GymService } from '../../gym/service'
import { proposeSkillCases, runSkillCases } from '../../gym/skillAgent'
import { proposeSkillBoxes, skillBoxParts } from '../../gym/skillBoxProposal'
import { gameOf, ok, Refusal, type Handlers, type OpsDeps } from './context'
import { effectsOf, ensureNotEditing, motionFrames, skillProblems } from './references'

const skillPath = (id: string): string => `assets/skills/${id}/skill.json`
const skillSha256 = (game: string, id: string): string => createHash('sha256').update(readFileSync(join(game, skillPath(id)))).digest('hex')

export function skillsHandlers(deps: OpsDeps, gym: GymService, gymGame: (id: string) => GymGame): Pick<Handlers, 'save_skill' | 'propose_skill_boxes' | 'propose_skill_cases' | 'save_skill_checks' | 'run_skill_cases'> {
  return {
    save_skill: async ({ gameId, skill, baseSha256 }) => {
      const game = gameOf(deps, gameId)
      // Before reading: the user may save while the screen answers. Nothing below waits.
      if (skill.id) await ensureNotEditing(deps, `skill:${skill.id}`, '스킬')
      const list = listPlayAssets(game.path)
      const existing = skill.id ? list.skills.find((entry) => entry.id === skill.id) : undefined
      if (skill.id && !existing) throw new Refusal('unknown-skill', `스킬 ${skill.id}가 없습니다.`, '새로 만들려면 id를 빼세요.')
      if (existing && baseSha256 && skillSha256(game.path, existing.id) !== baseSha256) throw new CheckConflict('스킬이 바뀌었습니다. 다시 읽어 주세요.')
      const { id, ...body } = skill
      // The tool does not take a status, so a skill keeps the one it has.
      const status = existing?.skill?.combat?.status
      const draft = { ...body, ...(body.combat && status !== undefined && { combat: { ...body.combat, status } }), version: 2, id: id ?? 'new', sounds: body.sounds ?? existing?.skill?.sounds }
      const parsed = parseSkill(draft)
      if (!parsed.ok) throw new Refusal('invalid', parsed.problems.join(' · '))
      const problems = skillProblems(parsed.value, motionFrames(game.path), effectsOf(list))
      const knownSounds = new Set((list.sounds ?? []).filter((entry) => entry.sound && !entry.problem).map((entry) => entry.id))
      problems.push(...skillSoundIds(parsed.value).filter((id) => !knownSounds.has(id)).map((id) => `소리 파일이 없습니다: ${id}`))
      if (problems.length) throw new Refusal('invalid', problems.join(' · '))
      const saved = existing ? saveSkill(game.path, parsed.value) : createSkill(game.path, parsed.value)
      if (!saved.ok) throw new Refusal('save-failed', saved.message)
      const path = skillPath(saved.id)
      return ok({ id: saved.id, created: !existing, path, file: path, version: 2, sha256: skillSha256(game.path, saved.id), warnings: [] })
    },

    propose_skill_boxes: async ({ gameId, skillId, ...selection }) => {
      const game = gameOf(deps, gameId)
      const skill = listPlayAssets(game.path).skills.find((entry) => entry.id === skillId)?.skill
      if (!skill) throw new Refusal('unknown-skill', '저장한 스킬을 찾지 못했습니다.')
      const parts = skillBoxParts(game.path, skill)
      if (!parts.ok) throw new Refusal('invalid', parts.message)
      const result = proposeSkillBoxes(game.path, { skill, ...selection })
      if (!result.ok) throw new Refusal('invalid', result.message)
      return ok({ ...parts.parts, frames: result.frames })
    },

    propose_skill_cases: async ({ gameId, ...args }) => {
      const result = proposeSkillCases(gymGame(gameId), args)
      gym.notifyAgentChange(gameId)
      return ok(result)
    },

    save_skill_checks: async ({ gameId, skillId, checks, baseSha256 }) => {
      const result = writeSkillChecks(gameOf(deps, gameId).path, skillId, checks, baseSha256)
      gym.notifyAgentChange(gameId)
      return ok(result)
    },

    run_skill_cases: async ({ gameId, ...args }) => {
      const result = await runSkillCases(gymGame(gameId), deps.repo, args)
      gym.notifyAgentChange(gameId)
      return ok(result)
    }
  }
}
