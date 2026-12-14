import { useState } from 'react'
import { AGENT_QUEUE_HELP, type AgentTarget } from '../../shared/agents'
import { errorText } from '../input'
import { Button } from './Button'
import './run-batch.css'

export function useRunBatch(gameId: string, targets: AgentTarget[], reload: () => void | Promise<void>) {
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const send = async () => {
    setSending(true)
    setNotice('')
    try {
      const result = await window.wb.agentRunEnqueue(gameId, targets)
      if (!result.ok) setNotice(result.message)
      else if (result.accepted < targets.length) setNotice(`실행 요청 ${result.accepted}건 · 건너뜀 ${targets.length - result.accepted}건`)
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      try { await reload() } finally { setSending(false) }
    }
  }
  return { sending, notice, send }
}

export function RunBatchAction({ count, sending, notice, send }: {
  count: number; sending: boolean; notice: string; send: () => Promise<void>
}) {
  return <div className="run-batch-action" style={{ gridTemplateRows: '36px auto' }} data-available={count >= 2}>
    <Button variant="text" style={{ minHeight: 36 }} disabled={sending}
      title={AGENT_QUEUE_HELP} onClick={() => void send()}>실행 기다림 {count}건 모두 실행</Button>
    <p role="status" className="caption" title={notice || undefined}>{notice}</p>
  </div>
}
