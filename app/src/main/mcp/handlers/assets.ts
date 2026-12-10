import { effectDefinition, STYLE_LABEL } from '../../../shared/playAssets'
import { bakeEffect } from '../../assets/effectBake'
import { listPlayAssets } from '../../assets/playAssets'
import { getCharacter, listCharacters } from '../../assets/scan'
import { gameOf, ok, Refusal, type Handlers, type OpsDeps } from './context'
import { effectsOf, motionFrames, skillProblems } from './references'

export function assetsHandlers(deps: OpsDeps): Pick<Handlers, 'list_characters' | 'list_effects_skills' | 'bake_effect'> {
  return {
    list_characters: async ({ gameId }) => {
      const game = gameOf(deps, gameId)
      const list = listCharacters(game.path)
      const characters = list.characters.map((row) => {
        const view = getCharacter(game.path, row.name)
        return {
          name: row.name, displayName: row.displayName ?? row.name, kind: row.kind,
          motions: (view?.motions ?? []).map((motion) => ({
            name: motion.name, frameWidth: motion.sheet.frameWidth, frameHeight: motion.sheet.frameHeight, frameCount: motion.sheet.frameCount,
            durationsMs: motion.durations ?? null, fps: motion.durations ? null : motion.fps, loop: motion.loop ?? true,
            intents: (motion.frameIntents ?? []).map((item, index) => ({ animFrame: index + 1, intent: item.intent, next: item.next }))
          }))
        }
      })
      return ok({ gameId, characterDir: list.characterDir, characters, next: '스킬의 hitFrame 등 파일 형식 프레임은 0부터, intents의 animFrame은 1부터입니다.' })
    },

    list_effects_skills: async ({ gameId }) => {
      const game = gameOf(deps, gameId)
      const list = listPlayAssets(game.path)
      const effects = effectsOf(list)
      const frames = motionFrames(game.path)
      return ok({
        gameId,
        sounds: list.sounds ?? [],
        effects: list.effects.map((entry) => ({
          id: entry.id, name: entry.effect?.name ?? entry.id, style: entry.effect?.style ?? null, styleLabel: entry.effect ? STYLE_LABEL[entry.effect.style] : null,
          problem: entry.problem, usedBy: entry.usedBy, hasSheet: entry.sheetImage !== null || Object.keys(entry.layerImages ?? {}).length > 0, file: `${entry.dir}/effect.json`, definition: entry.effect ? effectDefinition(entry.effect) : null
        })),
        skills: list.skills.map((entry) => ({
          id: entry.id, name: entry.skill?.name ?? entry.id, character: entry.skill?.character ?? null, motion: entry.skill?.motion ?? null,
          problem: entry.problem, missingEffects: entry.missing, missingSounds: entry.missingSounds ?? [], issues: entry.skill ? skillProblems(entry.skill, frames, effects) : [], file: `${entry.dir}/skill.json`, definition: entry.skill
        }))
      })
    },

    bake_effect: async ({ gameId, ...input }) => {
      const result = bakeEffect(gameOf(deps, gameId).path, input)
      if (!result.ok) throw new Refusal('bake-failed', result.message)
      const { effectId, sourceHash, layers, warnings } = result.record
      return ok({ effectId, sourceHash, layers, warnings })
    }
  }
}
