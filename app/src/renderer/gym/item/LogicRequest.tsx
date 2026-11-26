// 에이전트에게 고쳐 달라고 하기 on the scene head: a request (from a bug memo or words), and earlier ones.
import { useEffect, useState } from 'react'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { autoRunNotice } from '../../../shared/agents'
import { EXPERIMENT_LABEL } from '../../../shared/experiments'
import type { ExperimentRow } from '../../../shared/types'
import type { BugMemoSelection } from '../BugMemoPanel'

export function LogicRequest({ gameId, scene, bug, gymRevision }: { gameId: string; scene: string; bug: BugMemoSelection
  /** Counts this game's gym changes (LogicGym listens once for the page): a new value reads the requests again. */
  gymRevision: number
}) {
  const [want, setWant] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const memo = bug.entry?.memo
  const blocked = bug.dirty ? '메모를 먼저 저장하세요' : bug.entry?.problem ?? null
  useEffect(() => { setWant(memo?.expected ?? ''); setMessage('') }, [memo?.id, memo?.expected])
  // Earlier requests about this scene (the experiment list is gone): newest first, decided in 할 일.
  const [earlier, setEarlier] = useState<ExperimentRow[]>([])
  useEffect(() => {
    let alive = true
    const load = (): void => { window.wb.listExperiments(gameId).then((rows) => {
      if (alive) setEarlier(rows.filter((row) => row.kind === 'logic' && row.target === scene).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
    }, () => undefined) }
    load()
    return () => { alive = false }
  }, [gameId, scene, gymRevision])
  const send = async (): Promise<void> => {
    if (busy || blocked || want.trim() === '') return
    setBusy(true)
    try {
      const request = { want: want.trim(), problem: '', keep: '' }
      const saved = await (async () => {
        if (memo) return window.wb.gymBugRequestFix(gameId, memo.id, request)
        const made = await window.wb.createExperiment(gameId, { name: `${scene} 고치기`, kind: 'logic', targetLabel: scene, scene, staging: null, importedFrom: null })
        if (!made.ok) return made
        return window.wb.saveExperimentRequest(gameId, made.id, request, null)
      })()
      if (!saved.ok) { setMessage(saved.message); return }
      setWant('')
      setMessage(`${autoRunNotice(saved.autoRun) ?? '요청을 저장했습니다.'} 결과가 오면 할 일에 올라옵니다.`)
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  // 로직 검사 (Logic-Scene, V4): the side panel's foot, the field under its label and the button at its right.
  return <section className="review-redo gym-logic-request" aria-label="에이전트에게 맡기기">
    <label className="caption" htmlFor="gym-logic-ask">에이전트에게 맡길 것</label>
    <input id="gym-logic-ask" className="input" aria-label="에이전트에게 고쳐 달라고 할 것" placeholder="예: 발판 끝에서 늦게 눌러도 점프되게" value={want} onChange={(e) => setWant(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }} />
    <Button disabled={busy || Boolean(blocked) || want.trim() === ''} disabledReason={blocked} onClick={() => void send()}>에이전트에게 고쳐 달라고 하기</Button>
    {memo && <span className="caption">버그 메모 · {memo.expected}</span>}
    {blocked && <span className="caption">{blocked}</span>}
    {message && <span role="status" className="caption">{message}</span>}
    {earlier.length > 0 && <details className="gym-logic-earlier"><summary className="caption">이 장면에 맡긴 요청 {earlier.length}개</summary>
      <ul>{earlier.map((row) => <li key={row.id} className="caption">{row.name} · {EXPERIMENT_LABEL[row.state]} · 요청 {row.attempts}번{row.adopted ? ` · 결과 ${row.adopted} 확정` : ''}</li>)}</ul>
      <p className="caption">결과는 할 일에서 결정</p></details>}
  </section>
}
