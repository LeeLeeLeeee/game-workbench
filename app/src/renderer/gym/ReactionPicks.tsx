import { useState } from 'react'
import { reactionMotion } from '../../shared/motionUse'
import { DEFAULT_SCENE, REACTION_LABELS, type CombatScene, type ReactionKey } from '../../shared/play/types'
import type { CharacterView } from '../../shared/types'
import { MotionThumb, useCharacterArt } from '../assets/character/characterArt'
import type { RequestMotion } from '../assets/AssetsTab'
import { errorText } from '../input'

/** Which motions the target plays when hit and when it falls, picked by their pictures. */
export function ReactionPicks({ gameId, target, reactions, reaction, onChange, onSaved, onRequestMotion }: {
  gameId: string; target: CharacterView | null; reaction: Exclude<ReactionKey, 'death'>
  reactions: CombatScene['reactions']; onChange: (value: CombatScene['reactions']) => void
  onSaved: (name: string, value: CombatScene['reactions']) => void; onRequestMotion: RequestMotion
}) {
  const art = useCharacterArt(target)
  const [saving, setSaving] = useState(false), [problem, setProblem] = useState('')
  const usual = { ...DEFAULT_SCENE.reactions, ...target?.reactions }
  const changed = (Object.keys(REACTION_LABELS) as ReactionKey[]).some((key) => usual[key] !== reactions[key])
  const save = async (): Promise<void> => {
    if (!target || !changed || saving) return
    setSaving(true)
    setProblem('')
    const result = await window.wb.saveReactions(gameId, target.name, reactions).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
    setSaving(false)
    if (result.ok) onSaved(target.name, reactions)
    else setProblem(result.message)
  }
  const row = (key: ReactionKey, title: string, wanted: 'hurt' | 'die') => {
    const now = reactions[key], pick = (motion: string | null): void => onChange({ ...reactions, [key]: motion })
    return <div className="ss-pop-column" role="group" aria-label={title}><span className="cs-pop-text">{title}</span>
      <div className="ss-pop-row">
        <button type="button" aria-pressed={!now} disabled={saving} title="원래 그림을 그대로 둡니다" onClick={() => pick(null)}>그대로</button>
        {target?.motions.filter(({ unregistered, dir }) => !unregistered && !dir).map(({ name }) => <button key={name} type="button" className="cs-pop-motion" aria-pressed={now === name} disabled={saving} onClick={() => pick(name)}>
          <MotionThumb art={art?.all.get(name)} width={34} height={34} />{name}</button>)}
        {target && !now && !reactionMotion(target.motions, wanted) && <button type="button" onClick={() => onRequestMotion(target.name, wanted)}>{wanted === 'die' ? '쓰러짐' : '피격'} 동작 만드는 곳 보기</button>}
      </div></div>
  }
  return <div className="ss-pop-column">
    {row(reaction, `맞을 때 · ${REACTION_LABELS[reaction]}`, 'hurt')}
    {row('death', '쓰러질 때', 'die')}
    {target?.reactionWarnings?.map((warning) => <span key={warning} className="cs-pop-text cs-pop-long">{warning}</span>)}
    {problem && <span className="cs-pop-text cs-pop-long" role="alert">{problem}</span>}
    <div className="ss-pop-row"><button type="button" disabled={!target || !changed || saving} onClick={() => void save()}>이 캐릭터 기본으로 저장</button>
      {target && !changed && <span className="cs-pop-text">저장한 값과 같음</span>}</div>
  </div>
}
