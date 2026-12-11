import { ATTEMPT_LABEL } from '../../shared/experiments'
import type { AttemptView } from '../../shared/contracts/gym'
import type { CharacterRow } from '../../shared/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { GymPlayConnection, GymPlayConnectionAction, PlayAddonState } from '../../shared/gymPlayConnection'
import { errorText } from '../input'
import { Button } from '../ui'
import { PlayAddonUpdate, usePlayAddon } from './PlayAddonUpdate'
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
      if (event.gameId === gameId && ['gym', 'settings', 'effects'].includes(event.scope)) read()
    })
    return () => { active = false; off(); window.removeEventListener('focus', read) }
  }, [gameId, revision])
  return loaded?.gameId === gameId ? loaded : null
}

const stages = { files: '파일 넣는 중', enable: '켜는 중', import: '가져오는 중' }

export function useGymAddon(gameId: string) {
  const [read, setRead] = useState<{ gameId: string; state?: PlayAddonState; error?: string }>()
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState('')
  const [notice, setNotice] = useState('')
  const [log, setLog] = useState('')
  const [importFailed, setImportFailed] = useState(false)
  const [edited, setEdited] = useState<{ files: string[]; token: string }>()
  const serial = useRef(0)
  const refresh = useCallback((): void => {
    const request = ++serial.current
    void window.wb.gymAddon(gameId).then(
      (state) => { if (serial.current === request) setRead({ gameId, state }) },
      (error) => { if (serial.current === request) setRead({ gameId, error: errorText(error) }) })
  }, [gameId])
  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'gym') refresh() })
    return () => { serial.current++; off(); window.removeEventListener('focus', refresh) }
  }, [gameId, refresh])
  return { ...(read?.gameId === gameId ? read : undefined), refresh,
    busy, stage, notice, log, importFailed, edited, setBusy, setStage, setNotice, setLog, setImportFailed, setEdited }
}

export function GymAddonCard({ gameId, addon, mode, enabled = mode === 'old', onChanged }: {
  gameId: string; addon: ReturnType<typeof useGymAddon>; mode: 'setup' | 'old'; enabled?: boolean; onChanged?: () => void
}) {
  const { busy, stage, notice, log, importFailed, edited, setBusy, setStage, setNotice, setLog, setImportFailed, setEdited } = addon
  const state = addon.state
  useEffect(() => window.wb.onGymProgress((event) => {
    if (event.gameId === gameId && event.addonStage) setStage(stages[event.addonStage])
  }), [gameId])

  async function enable(token?: string): Promise<void> {
    setBusy(true); setStage('확인 중'); setNotice(''); setLog(''); setEdited(undefined); setImportFailed(false)
    try {
      const result = await window.wb.gymEnable(gameId, token)
      if (result.ok) setNotice(result.warning ?? '')
      else if (result.edited) setEdited({ files: result.edited, token: result.token })
      else {
        setNotice(result.problem)
        setLog(result.log ?? '')
        setImportFailed(result.stage === 'import')
      }
      addon.refresh()
      onChanged?.()
    } catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  async function restore(): Promise<void> {
    setBusy(true)
    try {
      const result = await window.wb.playAddonRestore(gameId, 'gym')
      setNotice(result.ok ? '바꾸기 전 검사 애드온으로 되돌렸습니다.' : result.message)
      addon.refresh()
    } catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  async function openEditor(): Promise<void> {
    try {
      const result = await window.wb.openGodotEditor(gameId)
      if (!result.ok) setNotice(result.message)
    } catch (error) { setNotice(errorText(error)) }
  }
  const old = !!state?.installed && !!state.old.length
  const stopped = state?.interrupted
  if (mode === 'old' && !old && !stopped && !notice && !busy) return null
  const label = importFailed ? '다시 가져오기' : old && (mode !== 'setup' || enabled) ? '앱 것으로 바꾸기'
    : state?.installed ? '다시 켜기' : '검사 애드온 넣기'
  return <div className="play-connection-card" aria-label="로직 검사 애드온">
    {mode === 'setup' && <p>로직 검사에는 게임에 검사 애드온(addons/gym)이 필요합니다. 앱이 파일을 넣고 project.godot에서 켭니다.</p>}
    {mode === 'old' && old && <span className="caption">검사 애드온이 옛 판입니다</span>}
    {stopped ? <>
      <p role="alert">{stopped.problem ?? '애드온 바꾸기가 중간에 멈췄습니다.'}</p>
      {stopped.restorable && <Button disabled={busy} onClick={() => void restore()}>되돌리기</Button>}
    </> : edited ? <>
      <p role="alert">게임에서 고친 파일 {edited.files.join(', ')}도 앱 것으로 바꿉니다. 기존 애드온은 게임의 .workbench/addon-backups에 남깁니다.</p>
      <Button disabled={busy} onClick={() => void enable(edited.token)}>백업하고 바꾸기</Button>
      <Button onClick={() => setEdited(undefined)}>취소</Button>
    </> : (mode === 'setup' || old || importFailed) &&
      <Button variant={mode === 'setup' ? 'primary' : undefined} disabled={busy || !state} onClick={() => void enable()}>{label}</Button>}
    {busy && <span role="status">{stage}</span>}
    {importFailed && <Button onClick={() => void openEditor()}>Godot 편집기 열기</Button>}
    {(notice || addon.error) && <p role="status" className="caption">{notice || addon.error}</p>}
    {log && <pre className="gym-play-reason">{log}</pre>}
  </div>
}

function sceneStatus(connection?: GymPlayConnection): string {
  if (!connection) return '읽는 중'
  if (!connection.scene) return '장면 없음'
  if (!connection.verified || !connection.ready) return '장면 있음 · 검사 통과 전'
  return `연결됨 · ${connection.verified.at.slice(0, 10)} · ${connection.verified.skillName ?? '지운 스킬'}`
}

export function GameConnectionSettings({ gameId }: { gameId: string }) {
  const data = usePlayConnection(gameId)
  const [runtimeError, setRuntimeError] = useState<string>()
  const runtimeAddon = usePlayAddon(gameId, setRuntimeError)
  const [runtime] = runtimeAddon
  const gymAddon = useGymAddon(gameId)
  const { state: gym, error: gymError } = gymAddon
  const gymOld = !!gym?.installed && gym.old.length > 0
  const runtimeOld = !!runtime?.installed && runtime.old.length > 0
  const problem = data?.error || data?.connection?.problem
  const gymEnabled = data?.connection?.gym.enabled
  const gymStatus = gymEnabled ? '켜짐' : gym?.installed ? '파일만 있음 · 꺼짐' : '없음'
  const status = (state: PlayAddonState | null | undefined, installed: string, error?: string): string => {
    if (!state) return error ?? '읽는 중'
    if (state.interrupted) return state.interrupted.problem ?? '설치 중단'
    return state.installed && state.old.length > 0 ? `${installed} · 옛 판` : installed
  }
  return <section className="field wide" aria-label="게임 연결">
    <h3>게임 연결</h3>
    <div className="sk-row"><strong>로직 검사 애드온</strong><span>{status(gym, gymStatus, gymError)}</span></div>
    <div className="sk-row"><strong>실행 애드온</strong><span>{status(runtime, runtime?.installed ? '넣음' : '없음', runtimeError)}</span></div>
    <div className="sk-row"><strong>내 게임 전투 장면</strong><span>{sceneStatus(data?.connection)}</span></div>
    {/* 1-9: an old add-on's Godot error is said in one line, with the update right here; the raw error stays folded. */}
    {problem && (gymOld || runtimeOld ? <>
      <p className="caption">애드온이 옛 판이라 게임의 전투 장면을 읽지 못했습니다. 아래에서 앱 것으로 바꾸면 다시 읽습니다.</p>
      <details className="caption"><summary>Godot이 낸 오류</summary>{problem}</details>
    </> : <p className="caption">{problem}</p>)}
    {gymOld && <GymAddonCard gameId={gameId} addon={gymAddon} mode="old" />}
    {runtimeOld && <PlayAddonUpdate gameId={gameId} addon={runtimeAddon} />}
    {data?.connection?.legacyWired && !data.connection.verified && <p className="caption">예전에 「이었음」으로 표시한 장면입니다. 이제는 내 게임에서 검사 1건이 통과해야 연결됨으로 봅니다.</p>}
  </section>
}

export function SkillGamePreparation({ gameId, connection, error, skill, attacker, characters, saved, onOpenExperiment }: {
  gameId: string; connection?: GymPlayConnection; error?: string; skill: string; attacker: string
  characters: CharacterRow[]; saved: boolean; onOpenExperiment?: (experiment: string, attempt: string | null) => void
}) {
  const [want, setWant] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [latest, setLatest] = useState<{ experiment: string; attempt: AttemptView | null }>()
  const experiment = connection?.wiring?.experiment
  useEffect(() => {
    if (!experiment) return
    let serial = 0
    const read = (): void => {
      const request = ++serial
      void window.wb.getExperiment(gameId, experiment).then(
        (view) => { if (serial === request) setLatest({ experiment, attempt: view.attempts.at(-1) ?? null }) },
        () => { if (serial === request) setLatest({ experiment, attempt: null }) })
    }
    read()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'gym') read() })
    return () => { serial++; off() }
  }, [gameId, experiment])
  const cast = characters.filter((row) => row.kind === 'character')
  const selected = cast.find((row) => row.name === target) ?? cast.find((row) => row.name !== attacker) ?? cast[0]
  const attempt = latest?.experiment === experiment ? latest?.attempt : null
  const working = attempt?.state === 'waiting' || attempt?.state === 'working'
  const open = experiment && onOpenExperiment
    ? <Button onClick={() => onOpenExperiment(experiment, attempt?.record.id ?? null)}>실험 열기</Button> : null

  async function connect(action: GymPlayConnectionAction): Promise<void> {
    setBusy(true); setNotice('')
    try {
      const result = await window.wb.gymPlayConnect(gameId, action)
      if (!result.ok) setNotice(result.message)
    } catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  async function request(): Promise<void> {
    if (!saved || !selected) return
    setBusy(true); setNotice('')
    try {
      const result = await window.wb.gymWiringRequest(gameId, { skill, scene: connection?.scene ?? null, target: selected.name, want })
      if (!result.ok) setNotice(result.message)
      else {
        setWant('')
        if (result.experiment) onOpenExperiment?.(result.experiment, null)
      }
    } catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  if (error) return <p role="alert" className="sk-problem">{error}</p>
  if (!connection) return <p role="status" className="caption">게임 연결 상태를 읽는 중</p>
  return <section className="play-connection-card" aria-label="내 게임 검사 준비">
    <div className="sk-row">
      <strong>실행 애드온</strong>
      {connection.runtimeInstalled && <span>넣음</span>}
      <PlayAddonUpdate gameId={gameId} install compact installLabel="실행 애드온 넣기" />
    </div>
    <div className="sk-row">
      <strong>게임 코드</strong>
      {working && attempt ? <>
        <span>에이전트가 잇는 중 · 시도 {attempt.record.id} · {ATTEMPT_LABEL[attempt.state]}</span>{open}
      </> : <>
        <span>{connection.ready ? connection.scene : '게임의 전투 코드가 실행 애드온을 쓰도록 이어야 합니다.'}</span>
        {connection.runtimeInstalled && !connection.ready && <>
          <label>피격자 <select value={selected?.name ?? ''} onChange={(event) => setTarget(event.target.value)}>
            {cast.map((row) => <option key={row.name} value={row.name}>{row.displayName || row.name}</option>)}
          </select></label>
          <input className="input" aria-label="잇기 요청" placeholder="잇기 요청 (선택)" value={want} maxLength={2000} onChange={(event) => setWant(event.target.value)} />
          <Button disabled={busy || !saved || !selected} disabledReason={saved ? null : '스킬을 먼저 저장하세요'} onClick={() => void request()}>에이전트에게 잇기 맡기기</Button>
        </>}
        <Button disabled={busy || !connection.runtimeInstalled} onClick={() => void connect('pick-scene')}>{connection.ready ? '전투 장면 다시 고르기' : '이미 이은 장면 고르기'}</Button>
        <Button variant="text" disabled={busy} onClick={() => void connect('open-guide')}>잇기 안내 보기</Button>
        {open}
      </>}
    </div>
    <div className="sk-row"><strong>확인</strong><span>{connection.verified && connection.ready ? sceneStatus(connection)
      : '이 스킬로 내 게임에서 검사 1건이 통과하면 연결됨으로 표시합니다.'}</span></div>
    {(notice || connection.problem) && <p role="alert" className="caption">{notice || connection.problem}</p>}
  </section>
}
