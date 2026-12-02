import { useEffect, useRef, useState } from 'react'
import type { GymExpected, GymFailure, GymSnapshotResult } from '../../../shared/types'
import { errorText } from '../../input'
import { Button } from '../../ui'

function condition(rule: GymExpected[string] | undefined): string {
  if (!rule) return '기록 없음'
  if ('op' in rule) return `${rule.op} ${rule.value}`
  return [rule.min !== undefined ? `≥ ${rule.min}` : '', rule.max !== undefined ? `≤ ${rule.max}` : ''].filter(Boolean).join(' · ')
}

function summary(failure: GymFailure, expect: string | null): string {
  const expected = Object.entries(failure.expected ?? {}).map(([key, rule]) => `${key} ${condition(rule)}`).join(', ')
  const actual = Object.entries(failure.actual ?? {}).map(([key, value]) => `${key} = ${value ?? 'null'}`).join(', ')
  return [
    `게임: ${failure.game}`, `장면: ${failure.item}`, `실행 ID: ${failure.runId}`,
    `입력: ${failure.inputPath ?? '입력 없음'}`, `결과: ${failure.resultPath}`,
    `실패 프레임: ${failure.failedFrame === null ? '기록 없음' : `${failure.failedFrame} (0부터)`}`,
    `기대값: ${expected || '기록 없음'}`, ...(expect ? [`장면의 기대 동작: ${expect}`] : []),
    `실제값: ${actual || '기록 없음'}`, `그림: ${failure.snapshotPath ?? '그림 없음'}`
  ].join('\n')
}

export function FailureReport({ gameId, failure, expect, refresh, onCheck, checkDisabled, captureDisabled }: {
  gameId: string; failure: GymFailure; expect: string | null; refresh: () => void; onCheck: () => void; checkDisabled: string | null; captureDisabled: string | null
}) {
  const { item, runId, failedFrame, expected, actual, snapshotPath } = failure
  const keys = [...new Set([...Object.keys(expected ?? {}), ...Object.keys(actual ?? {})])]
  const [feedback, setFeedback] = useState<Extract<GymSnapshotResult, { ok: false }> | null>(null)
  const [image, setImage] = useState<string | null>(null)
  const [imageError, setImageError] = useState<string | null>(null)
  const [copyNote, setCopyNote] = useState('')
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!snapshotPath) return
    let active = true
    void window.wb.gymReadSnapshot(gameId, item, runId).then((data) => {
      if (!active) return
      setImage(data)
      setImageError(data ? null : '저장된 그림 파일을 읽을 수 없습니다.')
    }, (error: unknown) => {
      if (active) setImageError(errorText(error))
    })
    return () => { active = false }
  }, [gameId, item, runId, snapshotPath])

  const capture = async (): Promise<void> => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setFeedback(null)
    try {
      const result = await window.wb.gymCaptureSnapshot(gameId, item, runId)
      if (result.ok) refresh()
      else setFeedback(result)
    } catch (error) {
      setFeedback({ ok: false, message: errorText(error) })
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <section className="gym-block gym-failure" aria-label="실패 리포트">
    <div className="gym-line">
      <h3 className="h-card">실패 리포트</h3>
      <span className="caption">{failedFrame === null ? '실패 프레임 기록 없음' : `실패 프레임 ${failedFrame} (0부터)`}</span>
      <div className="gym-failure-copy">
        <Button onClick={() => void navigator.clipboard.writeText(summary(failure, expect)).then(
          () => setCopyNote('실패 요약을 복사했습니다.'), () => setCopyNote('복사하지 못했습니다.')
        )}>실패 요약 복사</Button>
        <span className="caption" role="status">{copyNote}</span>
      </div>
    </div>
    {expect && <p className="caption">장면의 기대 동작 · {expect}</p>}
    <table className="gym-failure-values">
      <thead><tr><th scope="col">확인 값</th><th scope="col">기대값</th><th scope="col">실제값</th></tr></thead>
      <tbody>{keys.length ? keys.map((key) => <tr key={key}>
        <th scope="row">{key}</th><td>{condition(Object.hasOwn(expected ?? {}, key) ? expected?.[key] : undefined)}</td>
        <td>{Object.hasOwn(actual ?? {}, key) ? String(actual?.[key]) : '기록 없음'}</td>
      </tr>) : <tr><td>—</td><td>기록 없음</td><td>기록 없음</td></tr>}</tbody>
    </table>
    {snapshotPath && image && <figure className="gym-snapshot">
      <button type="button" onClick={() => void window.wb.gymReadSnapshot(gameId, item, runId, true)
        .catch((error: unknown) => setImageError(errorText(error)))}>
        <img src={image} alt={`프레임 ${failedFrame === null ? '' : failedFrame - 1} 그림 · 파일 위치 열기`} />
      </button>
      <figcaption className="caption">{failedFrame === null ? '직전 프레임' : `직전 프레임 ${failedFrame - 1}`}</figcaption>
    </figure>}
    {!snapshotPath && <>
      <div className="gym-line">
        <Button disabled={busy || captureDisabled !== null} disabledReason={captureDisabled}
          onClick={() => void capture()}>{busy ? '직전 프레임 그림 만드는 중' : '직전 프레임 그림 만들기'}</Button>
        {feedback?.next === 'check' && <Button disabled={checkDisabled !== null} disabledReason={checkDisabled} onClick={onCheck}>다시 검사</Button>}
        {feedback?.next === 'addon' && <>
          <Button onClick={() => void window.wb.revealInFinder(gameId, 'addons/gym')}>애드온 폴더 열기</Button>
          <Button onClick={() => void window.wb.revealAddon()}>새 검사 애드온 폴더 열기</Button>
        </>}
      </div>
      {captureDisabled && <p className="caption">{captureDisabled}</p>}
    </>}
    {(feedback || imageError) && <span className="caption" role="status">{feedback?.message ?? imageError}</span>}
  </section>
}
