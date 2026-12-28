import { useEffect, useRef, useState } from 'react'
import { skillKeyLabel, type SkillKey } from '../../shared/characterSettings'
import type { SkillEntry } from '../../shared/types'
import { errorText } from '../input'
import { Button } from '../ui'
import './removed-motion.css'

export function RemovedMotionNotice({ gameId, entry, onPick, onChanged, stage, pickNow, disabled }: {
  gameId: string; entry: SkillEntry; onPick: (at: Element) => void; onChanged: (unbound?: SkillKey[]) => void
  stage?: boolean; pickNow?: boolean; disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const first = useRef(pickNow)
  const pick = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!first.current || !pick.current || disabled) return
    first.current = false
    onPick(pick.current)
  }, [disabled, onPick])
  const skill = entry.skill
  if (!entry.motionIssue || !skill) return null
  const keys = entry.playerKeys?.map(skillKeyLabel)
  const repair = async (action: 'restore' | 'unbind') => {
    setBusy(true)
    setProblem('')
    try {
      const result = await window.wb.repairSkillMotion(gameId, entry.id, skill.character, skill.motion, action, entry.playerKeys)
      if (!result.ok) return setProblem(result.message)
      onChanged(action === 'unbind' ? entry.playerKeys : undefined)
    } catch (error) { setProblem(errorText(error)) } finally { setBusy(false) }
  }
  return <div className={stage ? 'ss-pill removed-motion' : 'al-notice removed-motion'} role="status">
    <strong>{entry.motionIssue === 'png' ? '동작 PNG가 없어요' : entry.removedMotion ? '쓰던 동작이 없어요' : '동작이 없어요'}</strong>
    <span>{[skill.name, ...keys ?? [], ...entry.playerUse?.map(use => use === 'weapon' ? '무기' : '자동 공격') ?? [], entry.enemyUse && '적 공격'].filter(Boolean).join(' · ')}{skill.motion !== skill.name && ' (‘' + skill.motion + '’)'}</span>
    <span ref={pick}><Button disabled={busy || disabled} onClick={event => onPick(event.currentTarget)}>다른 동작 고르기</Button></span>
    {!!keys?.length && <Button disabled={busy || disabled} onClick={() => void repair('unbind')}>키에서 빼기</Button>}
    {entry.removedMotion && <Button title={'가져올 때 지운 ‘' + skill.motion + '’ 동작의 모든 방향 그림과 컷 설정만 되살립니다. 다른 동작과 키는 그대로 둡니다.'} disabled={busy || disabled} onClick={() => void repair('restore')}>지운 동작만 복구</Button>}
    {problem && <span role="alert">{problem}</span>}
  </div>
}
