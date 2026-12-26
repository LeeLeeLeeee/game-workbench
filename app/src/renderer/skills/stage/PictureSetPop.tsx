import { useState } from 'react'
import { AIXEL_SET_PHASES } from '../../../shared/aixelImport'
import { deliveryOf } from '../../../shared/play/combatPrimitives'
import { allowedAttach, defaultAttach, effectLayers, type EffectFile, type SkillFile } from '../../../shared/playAssets'
import type { PlayAssetList } from '../../../shared/types'
import { EffectThumb } from '../../assets/play/EffectThumb'
import { Button } from '../../ui'

type PictureSet = NonNullable<PlayAssetList['effectSets']>[number]
const PHASE = { cast: '시전', travel: '날아가는 그림', hit: '맞음', end: '사라지는 그림' }

/** The pictures of one set put on the skill: what it would replace, and why it cannot be put on. */
function putOn(skill: SkillFile, { phases }: PictureSet, effects: ReadonlyMap<string, EffectFile>): { next: SkillFile | null; problem: string | null; replaced: string[] } {
  const combat = skill.combat, delivery = combat?.delivery, flies = deliveryOf(skill)?.kind === 'projectile'
  const filled = AIXEL_SET_PHASES.filter((phase) => phases?.[phase]), old = skill.feedbacks ?? []
  const hangs = (kind: 'cast' | 'hit'): boolean => old.some((piece) => piece.kind === 'effect' && piece.trigger.kind === kind)
  const taken = { cast: skill.effects.some(({ at }) => at === 'start') || hangs('cast'), hit: skill.effects.some(({ at }) => at === 'hit') || hangs('hit'),
    travel: flies && delivery?.kind === 'projectile' && !!delivery.bodyEffect, end: !!delivery?.endEffect }
  const rest = skill.effects.filter((ref) => !(phases?.cast && ref.at === 'start') && !(phases?.hit && ref.at === 'hit'))
  const problem = !filled.length ? '묶음에 이펙트 없음'
    : phases?.travel && !flies ? '「쏘기」에만 붙일 수 있습니다'
      : phases?.end && !delivery ? '공격 방식을 정하면 붙일 수 있습니다'
        : filled.some((phase) => !effects.has(phases?.[phase] ?? '')) ? '묶음에 이펙트 없음'
          : rest.length + Number(!!phases?.cast) + Number(!!phases?.hit) > 16 ? '스킬에 이펙트를 16개까지 붙일 수 있습니다' : null
  if (problem || !phases) return { next: null, problem, replaced: [] }
  const refs = [...rest]
  for (const phase of ['cast', 'hit'] as const) {
    const effect = effects.get(phases[phase] ?? '')
    if (!effect) continue
    const point = phase === 'cast' ? 'attacker' : 'contact', fits = effectLayers(effect).every((layer) => allowedAttach(layer.style).includes(layer.attach ?? point))
    refs.push({ effect: effect.id, at: phase === 'cast' ? 'start' : 'hit', when: phase === 'cast' ? 'always' : 'hit', frame: skill.hitFrame, attach: fits ? point : defaultAttach(effect.style), scale: 1, flip: true, offsetX: 0, offsetY: 0 })
  }
  return { problem, replaced: filled.filter((phase) => taken[phase]).map((phase) => PHASE[phase]), next: { ...skill, effects: refs,
    ...(skill.feedbacks && { feedbacks: old.filter((piece) => piece.kind !== 'effect' || (!(phases.cast && piece.trigger.kind === 'cast') && !(phases.hit && piece.trigger.kind === 'hit'))) }),
    ...(combat && delivery && (phases.travel || phases.end) && { combat: { ...combat, delivery: { ...delivery, ...(phases.travel && { bodyEffect: phases.travel }), ...(phases.end && { endEffect: phases.end }) } } }) } }
}

/** 스킬 그림 묶음: every set by its pictures. One that takes the place of pictures already there asks first. */
export function PictureSetPop({ skill, plays, effects, onPut }: { skill: SkillFile; plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>; onPut: (next: SkillFile) => void }) {
  const [asking, setAsking] = useState<string | null>(null)
  const asked = plays.effectSets?.find(({ id }) => id === asking), change = asked && putOn(skill, asked, effects)
  return <div className="ss-pop-column" role="group" aria-label="스킬 그림 묶음"><span className="cs-pop-text">붙일 그림 묶음</span>
    <div className="ss-sets">{plays.effectSets?.map((set) => {
      const { next, problem, replaced } = putOn(skill, set, effects)
      return <button key={set.id} type="button" aria-label={set.name} aria-pressed={asking === set.id} disabled={!next} onClick={() => { if (replaced.length) setAsking(set.id); else if (next) onPut(next) }}>
        <span>{AIXEL_SET_PHASES.map((phase) => {
          const entry = plays.effects.find(({ id }) => id === set.phases?.[phase])
          return entry?.effect && <i key={phase} title={PHASE[phase]}><EffectThumb effect={entry.effect} sheet={entry.sheetImage} layerImages={entry.layerImages} size={58} transparent /><small>{PHASE[phase]}</small></i>
        })}</span><b>{set.name}</b>{problem && <small>{problem}</small>}</button>
    })}</div>
    {asked && change?.next && <div className="ss-pop-row" role="status"><span className="cs-pop-text">지금 붙은 {change.replaced.join(', ')}을 바꿉니다</span>
      <Button onClick={() => { if (change.next) onPut(change.next) }}>바꾸기</Button><Button variant="text" onClick={() => setAsking(null)}>그만두기</Button></div>}
  </div>
}
