import { useEffect, useState } from 'react'
import type { TeamRoster } from '../../shared/agents'
import { errorText } from '../input'
import { Button } from './Button'

export function TeamHandoff({ prompt }: { prompt: string }) {
  const [roster, setRoster] = useState<TeamRoster | null>()
  const [selection, setSelection] = useState('')
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('')
  useEffect(() => {
    let alive = true
    window.wb.getTeamRoster().then((r) => { if (alive) setRoster(r) }, (e) => { if (alive) setRoster({ members: [], problem: errorText(e) }) })
    return () => { alive = false }
  }, [])
  if (roster === null) return null
  const members = roster?.members ?? []
  const member = members.find((m) => JSON.stringify([m.team, m.name]) === selection)
  const message = roster
    ? status || (roster.problem && '팀 목록을 읽지 못했습니다.') || (!members.length && '실행 중인 팀이 없습니다.')
    : '팀 목록 읽는 중'
  const send = async (): Promise<void> => {
    if (!member || sending) return
    setSending(true)
    setStatus('보내는 중입니다.')
    try {
      const result = await window.wb.sendToTeam(member.team, member.name, prompt)
      setStatus(result.ok ? `${member.name}에게 보냈습니다.` : result.message)
    } catch (error) {
      console.warn('팀원에게 작업 지시를 보내지 못했습니다.', error)
      setStatus('팀원에게 작업 지시를 보내지 못했습니다.')
    }
    finally { setSending(false) }
  }
  return <div className="handoff-team"><div className="handoff-actions">
    <select className="input" style={{ fieldSizing: 'content' }} aria-label="작업 지시를 받을 팀원" disabled={sending || !members.length} value={selection} onChange={(e) => { setSelection(e.target.value); setStatus('') }}>
      <option value="">팀원 선택</option>
      {members.map((m) => { const id = JSON.stringify([m.team, m.name]); return <option key={id} value={id}>{m.team} · {m.name}</option> })}
    </select>
    <Button disabled={!member || sending} onClick={() => void send()}>팀원에게 보내기</Button>
  </div><p role="status" className="caption" title={roster?.problem}>{message}</p></div>
}
