import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { effectDefinition, effectLayers, parseEffect, skillIssues, STYLE_LABEL, withEffectLayers } from '../../../shared/playAssets'
import { bakeEffect } from '../../assets/effectBake'
import { createEffect, listPlayAssets, saveEffect } from '../../assets/playAssets'
import { getCharacter, listCharacters } from '../../assets/scan'
import { gameOf, ok, Refusal, type Handlers, type OpsDeps } from './context'
import { effectsOf, ensureNotEditing, motionFrames, skillProblems } from './references'

export function assetsHandlers(deps: OpsDeps): Pick<Handlers, 'list_characters' | 'list_effects_skills' | 'save_effect' | 'bake_effect'> {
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
          problem: entry.problem, usedBy: entry.usedBy, hasSheet: entry.sheetImage !== null, file: `${entry.dir}/effect.json`, definition: entry.effect ? effectDefinition(entry.effect) : null
        })),
        skills: list.skills.map((entry) => ({
          id: entry.id, name: entry.skill?.name ?? entry.id, character: entry.skill?.character ?? null, motion: entry.skill?.motion ?? null,
          problem: entry.problem, missingEffects: entry.missing, missingSounds: entry.missingSounds ?? [], issues: entry.skill ? skillProblems(entry.skill, frames, effects) : [], file: `${entry.dir}/skill.json`, definition: entry.skill
        }))
      })
    },

    save_effect: async ({ gameId, effect }) => {
      const game = gameOf(deps, gameId)
      const list = listPlayAssets(game.path)
      const existing = effect.id ? list.effects.find((entry) => entry.id === effect.id) : undefined
      if (effect.id && !existing) throw new Refusal('unknown-effect', `이펙트 ${effect.id}가 없습니다.`, '새로 만들려면 id를 빼세요.')
      if (existing?.effect?.version === 1) throw new Refusal('legacy-effect', '옛 형식 이펙트는 복제본에서 고칠 수 있습니다.')
      if (existing && !('layers' in effect) && existing.effect?.version === 2 && (existing.effect.layers.length !== 1 || existing.effect.style === 'sheet')) {
        throw new Refusal('invalid', '기존 층을 편집하려면 v2의 layers 전체를 보내세요.')
      }
      const parsed = parseEffect({ version: 1, ...effect, id: effect.id ?? 'new' })
      if (!parsed.ok) throw new Refusal('invalid', parsed.problems.join(' · '))
      const next = withEffectLayers(parsed.value, [...effectLayers(parsed.value)])
      const warnings = next.layers.flatMap((layer) => [
        ...(layer.trigger !== 'inherit' && layer.trigger.kind === 'motion' ? [`${layer.id}: 동작 사건은 시전·명중 기준으로 미리 재생합니다.`] : []),
        ...(layer.colorRamp?.some(({ color }) => typeof color !== 'string' && color.palette !== 'game')
          ? [`${layer.id}: 공격자·피격자 팔레트는 재생할 때 확인합니다.`] : [])
      ])
      if (existing) {
        await ensureNotEditing(deps, `effect:${existing.id}`, '이펙트')
        // A new style must still fit every skill that references this effect.
        const frames = motionFrames(game.path)
        const after = effectsOf(list).set(existing.id, next)
        const broken = list.skills.flatMap((entry) => entry.skill && entry.skill.effects.some((item) => item.effect === existing.id)
          ? skillIssues(entry.skill, frames(entry.skill.character, entry.skill.motion), after).map((issue) => `${entry.skill?.name}: ${issue}`) : [])
        if (broken.length) throw new Refusal('breaks-skills', `이 변경은 이 이펙트를 쓰는 스킬의 규칙에 맞지 않습니다: ${broken.join(' · ')}`)
      }
      const saved = existing ? saveEffect(game.path, next, false) : createEffect(game.path, next)
      if (!saved.ok) throw new Refusal('save-failed', saved.message)
      const path = `assets/effects/${saved.id}/effect.json`
      const sha256 = createHash('sha256').update(readFileSync(join(game.path, path))).digest('hex')
      return ok({ id: saved.id, created: !existing, path, file: path, version: 2, sha256, warnings, usedBy: existing?.usedBy ?? [],
        next: existing ? '이 이펙트를 참조한 스킬은 바뀐 정의를 읽습니다. 진행 중인 실험 시도의 묶음은 저장 당시 사본이라 바뀌지 않습니다.' : 'save_skill로 스킬에 참조를 추가하세요.' })
    },

    bake_effect: async ({ gameId, ...input }) => {
      const result = bakeEffect(gameOf(deps, gameId).path, input)
      if (!result.ok) throw new Refusal('bake-failed', result.message)
      const { effectId, sourceHash, layers, warnings } = result.record
      return ok({ effectId, sourceHash, layers, warnings })
    }
  }
}
