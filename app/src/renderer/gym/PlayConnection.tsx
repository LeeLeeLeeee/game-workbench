import { useEffect, useState } from 'react'
import type { GymPlayConnection, GymPlayConnectionAction } from '../../shared/gymPlayConnection'
import { errorText } from '../input'
import { Button } from '../ui'
import './playConnection.css'

export function usePlayConnection(gameId: string, revision = 0) {
  const [loaded, setLoaded] = useState<{ gameId: string; connection?: GymPlayConnection; error?: string } | null>(null)
  useEffect(() => {
    let active = true
    let serial = 0
    const read = (): void => {
      const request = ++serial
      void window.wb.gymPlayConnection(gameId).then(
        (connection) => { if (active && serial === request) setLoaded({ gameId, connection }) },
        (error) => { if (active && serial === request) setLoaded({ gameId, error: errorText(error) }) }
      )
    }
    read()
    window.addEventListener('focus', read)
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && ['gym', 'settings'].includes(event.scope)) read()
    })
    return () => { active = false; off(); window.removeEventListener('focus', read) }
  }, [gameId, revision])
  return loaded?.gameId === gameId ? loaded : null
}

export function PlayConnection({ gameId }: { gameId: string }) {
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ action: GymPlayConnectionAction | 'editor'; message: string }>()
  const data = usePlayConnection(gameId, revision)
  const connection = data?.connection
  const act = async (action: GymPlayConnectionAction | 'editor'): Promise<void> => {
    setBusy(true)
    setNotice(undefined)
    try {
      const result = action === 'editor' ? await window.wb.openGodotEditor(gameId) : await window.wb.gymPlayConnect(gameId, action)
      if (!result.ok) setNotice({ action, message: result.message })
      else if (action !== 'open-guide') setRevision((value) => value + 1)
    } catch (error) { setNotice({ action, message: errorText(error) }) }
    finally { setBusy(false) }
  }
  const current = connection?.step
  const actions = (step: number) => {
    if (!connection) return null
    if (step === 1 && current === 1) {
      return connection.gymCopied ? <>
        <Button variant="primary" disabled={busy} onClick={() => void act('editor')}>Godot 편집기 열기</Button>
        <Button disabled={busy} onClick={() => setRevision((value) => value + 1)}>다시 확인</Button>
      </> : <Button variant="primary" disabled={busy} onClick={() => void act('install-gym')}>검사 애드온 넣기</Button>
    }
    if (step === 2 && current === 2) return <Button variant="primary" disabled={busy} onClick={() => void act('install-runtime')}>실행 애드온 넣기</Button>
    if (step === 3 && connection.runtimeInstalled) return <>
      <Button variant="text" disabled={busy} onClick={() => void act('open-guide')}>잇기 안내 보기 ›</Button>
      {current === 3 && <Button variant="primary" disabled={busy} onClick={() => void act('confirm-wiring')}>공격·피격·HP를 이었음</Button>}
    </>
    if (step === 4 && (current === 4 || connection.ready)) return <Button variant={connection.ready ? 'text' : 'primary'} disabled={busy}
      onClick={() => void act('pick-scene')}>{connection.scene ? '전투 장면 다시 고르기' : '전투 장면 고르기'}</Button>
    return null
  }
  const steps = [
    { title: '검사 애드온 넣기', detail: 'addons/gym', done: connection?.gymInstalled, complete: '넣음' },
    { title: '실행 애드온 넣기', detail: 'addons/workbench_play', done: connection?.runtimeInstalled, complete: '넣음' },
    { title: '공격·피격·HP 잇기', detail: '게임 코드에서 공격 시작과 맞았을 때의 처리를 연결하세요.', done: connection?.wiringConfirmed, complete: '이었음' },
    { title: '내 게임 전투 장면 고르기', detail: connection?.scene, done: connection?.ready, complete: '연결됨' }
  ]
  return <details className="gym-play-connection" open={!connection?.ready}>
    <summary>게임과 연결{connection?.ready && <span> · 연결됨</span>}</summary>
    {!data && <p className="caption">연결 상태를 읽는 중입니다.</p>}
    {data?.error && <p role="alert" className="caption">{data.error}</p>}
    {connection && <ol>
      {steps.map((entry, index) => {
        const step = index + 1
        const pickProblem = step === 4 && notice?.action === 'pick-scene' ? notice.message : undefined
        const reason = pickProblem ?? (current === step ? connection.problem : undefined)
        return <li key={entry.title}>
          <div><strong>{String(step).padStart(2, '0')} · {entry.title}</strong>
            {entry.detail && <div className="caption">{entry.detail}</div>}
            {reason && <p role={pickProblem ? 'alert' : undefined} className="caption gym-play-reason">{reason}</p>}
          </div>
          <div className="gym-play-actions">
            <span className="caption">{entry.done ? entry.complete : reason ? '막힘' : '아직'}</span>
            {actions(step)}
          </div>
        </li>
      })}
    </ol>}
    {notice && notice.action !== 'pick-scene' && <p role="alert" className="gym-play-reason">{notice.message}</p>}
  </details>
}
