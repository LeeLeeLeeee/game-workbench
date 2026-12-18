import { useEffect, useId, useState } from 'react'
import { CHARACTER_MOTION_DEFAULTS, CHARACTER_MOTION_STATES, type CharacterMotionNames } from '../../shared/characterMotions'
import { errorText } from '../input'
import { Button } from '../ui'

const LABELS = {
  move: '걷기 동작',
  attack: '쏘기 동작',
  hit: '맞음 동작',
  defeat: '쓰러짐 동작'
}

export function CharacterMotionSettings({ gameId, path }: { gameId: string; path: string }) {
  const id = useId()
  const [saved, setSaved] = useState<CharacterMotionNames | null>(null)
  const [draft, setDraft] = useState<CharacterMotionNames | null>(null)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let live = true
    void window.wb.getCharacterMotions(gameId).then(names => {
      if (!live) return
      setSaved(names)
      setDraft(names)
    }, error => { if (live) setProblem(errorText(error)) })
    return () => { live = false }
  }, [gameId])

  const dirty = draft && saved && CHARACTER_MOTION_STATES.some(state => draft[state] !== saved[state])

  async function save() {
    if (!draft || !dirty || saving) return
    setSaving(true)
    setProblem('')
    setNotice('')
    try {
      const names = await window.wb.saveCharacterMotions(gameId, path, draft)
      setSaved(names)
      setDraft(names)
      setNotice('동작 이름을 저장했습니다.')
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="settings-grid wide" aria-label="캐릭터 동작 이름" onSubmit={event => { event.preventDefault(); void save() }}>
      {CHARACTER_MOTION_STATES.map(state => (
        <div className="field" key={state}>
          <label htmlFor={`${id}-${state}`} className="field-label">{LABELS[state]}</label>
          <input id={`${id}-${state}`} className="input" type="text" disabled={!draft || saving}
            placeholder={CHARACTER_MOTION_DEFAULTS[state]} value={draft?.[state] ?? ''}
            onChange={event => {
              const value = event.target.value
              setDraft(current => current && { ...current, [state]: value })
              setNotice('')
            }} />
        </div>
      ))}
      <div className="field wide">
        <Button type="submit" disabled={!dirty || saving}>동작 이름 저장</Button>
        {problem && <p className="field-help" role="alert">{problem}</p>}
        {notice && <p className="field-help" role="status">{notice}</p>}
      </div>
    </form>
  )
}
