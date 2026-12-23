import { useState } from 'react'
import type { SkillFile } from '../../../shared/playAssets'
import { eventIdFor, withEventName, type MotionEvent } from '../../../shared/skillFeedback'
import { AddEvent, EVENT_ID, type Adding } from '../SkillTrack'

/** 동작 사건 더하기 on one cut: a moment of the motion that effects, sounds and the game's own code can hang on. */
export function NewEvent({ skill, frame, frames, anchor, onAdd, onClose }: { skill: SkillFile; frame: number; frames: number; anchor: Element | null; onAdd: (events: MotionEvent[]) => void; onClose: () => void }) {
  const [adding, setAdding] = useState<Adding>({ frame, anchor: anchor ?? document.body, choice: null, name: '', code: null, showCode: false })
  const events = skill.motionEvents ?? [], taken = events.map(({ id }) => id)
  const code = adding.choice === 'custom' ? adding.code ?? eventIdFor(adding.name, taken) : adding.choice ?? ''
  const blocked = adding.choice === null ? '이름 고르기 전'
    : adding.choice === 'custom' && !adding.name.trim() ? '보이는 이름 적기 전'
      : !EVENT_ID.test(code) ? '코드 이름은 영문 소문자로 시작 · a-z·0-9·_'
        : taken.includes(code) ? `코드 이름 ${code} 이미 있음` : ''
  return <AddEvent adding={adding} setAdding={(next) => next ? setAdding(next) : onClose()} taken={taken} frames={frames} code={code} blocked={blocked} onAdd={() => {
    if (blocked) return
    const made: MotionEvent = { id: code, frame: adding.frame }
    onAdd([...events, adding.choice === 'custom' ? withEventName(made, adding.name) : made])
  }} />
}
