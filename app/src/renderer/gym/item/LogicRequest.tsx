// 에이전트에게 고쳐 달라고 하기 on the scene head: a request (from a bug memo or words), and earlier ones.
import { useEffect, useRef, useState } from 'react'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { autoRunNotice } from '../../../shared/agents'
import { EXPERIMENT_LABEL } from '../../../shared/experiments'
import type { ExperimentRow, GymFailure } from '../../../shared/types'
import type { BugMemoSelection } from '../BugMemoPanel'

/** The head's 에이전트에게 맡기기: off, why (its title), and what to do first when it is a bug memo to save. */
export interface AskState { disabled: boolean; reason: string | null; wait: '메모 저장' | null; send: () => void }

export function LogicRequest({ gameId, scene, bug, bugActive, failure, gymRevision, onRequest }: { gameId: string; scene: string; bug: BugMemoSelection; bugActive: boolean; failure: GymFailure | null
  /** Counts this game's gym changes (LogicGym listens once for the page): a new value reads the requests again. */
  gymRevision: number
  /**
   * The 화면 머리 asks the agent (a reproduced failure, V4b review P2): its 주 버튼 is 에이전트에게 맡기기, off until
   * something is written; the field stays here without its own button. Handed up (null: the button is here).
   */
  onRequest?: (state: AskState | null) => void
}) {
  const [sceneWant, setSceneWant] = useState('')
  const [memoWant, setMemoWant] = useState('')
  const [feedback, setFeedback] = useState<{ memoId?: string; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const selectedMemo = bug.entry?.memo
  const memo = bugActive ? selectedMemo : undefined
  const needsInput = bugActive && bug.needsInput
  const dirty = bugActive && bug.dirty
  const blocked = dirty ? '메모 저장 전' : (bugActive ? bug.entry?.problem : null) ?? null
  const message = feedback?.memoId === memo?.id ? feedback?.text : undefined
  const want = memo ? memoWant : sceneWant
  const setWant = memo ? setMemoWant : setSceneWant
  useEffect(() => { setMemoWant(selectedMemo?.expected ?? '') }, [selectedMemo?.id, selectedMemo?.expected])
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
  const sendRef = useRef<() => void>(() => undefined)
  const off = needsInput || busy || Boolean(blocked) || (!failure && want.trim() === '')
  useEffect(() => { onRequest?.({ disabled: off, reason: blocked, wait: dirty ? '메모 저장' : null, send: () => sendRef.current() }) },
    [onRequest, off, blocked, dirty])
  useEffect(() => () => onRequest?.(null), [onRequest])
  const send = async (): Promise<void> => {
    if (off) return
    setBusy(true)
    const setMessage = (text: string): void => setFeedback({ memoId: memo?.id, text })
    try {
      const request = { want: want.trim() || '이 실패를 고쳐 주세요', problem: '', keep: '' }
      const evidence = failure ? { item: failure.item, runId: failure.runId } : undefined
      const saved = await (async () => {
        if (memo) return window.wb.gymBugRequestFix(gameId, memo.id, request, evidence)
        const made = await window.wb.createExperiment(gameId, { name: `${scene} 고치기`, kind: 'logic', targetLabel: scene, scene, staging: null, importedFrom: null })
        if (!made.ok) return made
        return window.wb.saveExperimentRequest(gameId, made.id, request, null, evidence)
      })()
      if (!saved.ok) { setMessage(saved.message); return }
      setWant('')
      setMessage(autoRunNotice(saved.autoRun) ?? '요청 저장함 · 결과는 할 일에서')
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  sendRef.current = () => void send()
  // 로직 검사 (Logic-Scene, V4): the side panel's foot, the field under its label and the button at its right.
  return <section className="review-redo gym-logic-request" aria-label="에이전트에게 맡기기">
    {!needsInput && <>
      <label className="caption" htmlFor="gym-logic-ask">에이전트에게 맡길 것</label>
      <input id="gym-logic-ask" className="input" aria-label="에이전트에게 맡길 것" value={want} onChange={(e) => setWant(e.target.value)}
        // With the head's button (onRequest) Enter in the field sends nothing: only the button asks, as the first request
        // on an experiment page (V3 68).
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!onRequest) void send() } }} />
      {!onRequest && <Button disabled={off} disabledReason={blocked} onClick={() => void send()}>에이전트에게 맡기기</Button>}
      {memo && <span className="caption">버그 메모 · {memo.expected}</span>}
      {blocked && <span className="caption">{blocked}</span>}
      {message && <span role="status" className="caption">{message}</span>}
    </>}
    {earlier.length > 0 && <details className="gym-logic-earlier"><summary className="caption">이 장면에 맡긴 요청 {earlier.length}개</summary>
      <ul>{earlier.map((row) => <li key={row.id} className="caption">{row.displayName ?? row.name} · {EXPERIMENT_LABEL[row.state]} · 요청 {row.attempts}번{row.adopted ? ` · 결과 ${row.adopted} 확정` : ''}</li>)}</ul>
      <p className="caption">결과는 할 일에서 결정</p></details>}
  </section>
}
