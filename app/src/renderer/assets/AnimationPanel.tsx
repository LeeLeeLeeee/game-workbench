import { useCallback, useEffect, useState } from 'react'
import { ANIMATION_PRESETS, type AnimationRequest, type AnimationView } from '../../shared/animation'
import type { CharacterView } from '../../shared/types'
import { errorText } from '../input'
import { Button } from '../ui'
import { AgentHandoff } from '../ui/AgentHandoff'
import { FrameCanvas, fitScale, useSheetBitmap } from './sprite'
import './animation.css'

function freeName(character: CharacterView, name: string): string {
  if (!character.motions.some((m) => m.name === name)) return name
  let n = 2
  while (character.motions.some((m) => m.name === `${name}_${n}`)) n++
  return `${name}_${n}`
}

export function AnimationPanel({ gameId, character, sourceMotion, sourceFrame, onPublished }: {
  gameId: string; character: CharacterView; sourceMotion: string; sourceFrame: number
  onPublished: (motion: string) => void
}) {
  const first = ANIMATION_PRESETS[0]
  const [request, setRequest] = useState<AnimationRequest>(() => ({ motion: freeName(character, first.id),
    sourceMotion, sourceFrame, frameCount: first.frames, durationMs: first.ms, loop: first.loop,
    direction: '기준 그림과 같은 방향', brief: first.plan, route: 'sheet' }))
  const [jobs, setJobs] = useState<AnimationView[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const job = jobs.find((j) => j.spec.id === selected)
  const source = character.motions.find((m) => m.name === request.sourceMotion)
  const bitmap = useSheetBitmap(source?.sheet.image ?? null)
  const reload = useCallback(async () => {
    try { setJobs(await window.wb.animationList(gameId, character.name)) }
    catch (e) { setError(errorText(e)) }
  }, [gameId, character.name])
  useEffect(() => {
    void reload()
    return window.wb.onChanged((e) => {
      if (e.gameId === gameId && ['maker', 'assets', 'settings'].includes(e.scope)) void reload()
    })
  }, [gameId, reload])
  useEffect(() => { setConfirmed(false); setReason(''); setNotice('') }, [selected, job?.sheet?.image])
  const patch = (change: Partial<AnimationRequest>): void => setRequest((r) => ({ ...r, ...change }))
  const perform = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await action(); await reload() }
    catch (e) { setError(errorText(e)) }
    finally { setBusy(false) }
  }
  const create = (): void => {
    void perform(async () => {
      const result = await window.wb.animationCreate(gameId, character.name, request)
      if (!result.ok) throw new Error(result.message)
      setSelected(result.id)
    })
  }


  return <section className="animation-panel" aria-label="애니메이션 제작">
    <div className="animation-toolbar">
      <div className="animation-tabs">
        <Button pressed={selected === null} onClick={() => setSelected(null)}>새 동작 요청</Button>
        {jobs.map((j) => <Button key={j.spec.id} pressed={selected === j.spec.id} onClick={() => setSelected(j.spec.id)}>
          {j.spec.motion} <span className="caption">{j.label}</span>
        </Button>)}
      </div>
      <Button onClick={() => void reload()}>새로고침</Button>
    </div>
    <ol className="animation-steps" aria-label="애니메이션 제작 순서">
      {['동작 요청', '에이전트 생성 · Aseprite 손질', '재생 검토 · 등록'].map((label, i) =>
        <li key={label} aria-current={(selected === null ? 0 : job?.state === 'review' || job?.state === 'published' ? 2 : 1) === i ? 'step' : undefined}><b>{i+1}</b>{label}</li>)}
    </ol>
    {error && <p role="alert" className="animation-error">{error}</p>}
    {notice && <p role="status" className="caption">{notice}</p>}
    {!selected && <div className="animation-request">
      <div className="animation-source">
        {source && <FrameCanvas bitmap={bitmap} sheet={source.sheet} frame={request.sourceFrame} scale={fitScale(source.sheet, 120)} label="기준 프레임" />}
        <span className="caption">기준 그림 · 원본 보존</span>
        <label>기준 동작<select value={request.sourceMotion} onChange={(e) => patch({ sourceMotion: e.target.value, sourceFrame: 0 })}>
          {character.motions.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
        </select></label>
        <label>기준 프레임<input type="number" min={1} max={source?.sheet.frameCount ?? 1} value={request.sourceFrame+1}
          onChange={(e) => patch({ sourceFrame: Number(e.target.value)-1 })} /></label>
        <span className="caption">{source?.sheet.frameWidth}×{source?.sheet.frameHeight}px 캔버스를 이어받습니다.</span>
        <span className="caption">기준 그림의 실제 사용 색을 유지합니다.</span>
      </div>
      <div className="animation-fields">
        <div className="animation-presets" role="group" aria-label="동작 예시">
          {ANIMATION_PRESETS.map((p) => <Button key={p.id} onClick={() => patch({ motion: freeName(character, p.id), frameCount: p.frames, durationMs: p.ms, loop: p.loop, brief: p.plan })}>{p.label}</Button>)}
        </div>
        <div className="animation-field-row">
          <label className="animation-name">동작 이름<input value={request.motion} maxLength={48} onChange={(e) => patch({ motion: e.target.value })} placeholder="idle" /></label>
          <label>프레임<input type="number" min={2} max={16} value={request.frameCount} onChange={(e) => patch({ frameCount: Number(e.target.value) })} /></label>
          <label>기본 시간(ms)<input type="number" min={20} max={60000} step={10} value={request.durationMs} onChange={(e) => patch({ durationMs: Number(e.target.value) })} /></label>
          <label className="animation-check"><input type="checkbox" checked={request.loop} onChange={(e) => patch({ loop: e.target.checked })} />반복 재생</label>
        </div>
        <p className="caption">영문 소문자·숫자·_·- 사용. 기존 동작이 있으면 새 이름으로 추가합니다. 시간은 Aseprite에서 프레임별로 조절할 수 있습니다.</p>
        <label>방향<input value={request.direction} onChange={(e) => patch({ direction: e.target.value })} /></label>
        <label>어떤 동작인가요?<textarea rows={3} value={request.brief} onChange={(e) => patch({ brief: e.target.value })} /></label>
        <p className="caption">PNG 연속 프레임 시트로 제작합니다. 한 이미지의 연속 그림을 나누고, Aseprite에서 그림과 프레임별 시간을 손질합니다.</p>
        <div><Button variant="primary" disabled={busy || !source} onClick={create}>제작 요청 만들기</Button></div>
      </div>
    </div>}
    {job && <div className="animation-job">
      <div className="animation-job-heading"><strong>{job.spec.motion}</strong><span>{job.label}</span><span className="caption">{job.spec.frameCount}프레임 · {job.spec.frameWidth}×{job.spec.frameHeight}px · {job.spec.loop ? '반복' : '마지막 자세 유지'}</span></div>
      <p className={job.stale ? 'animation-error' : 'secondary'}>{job.message}</p>
      <p className="caption">{job.spec.brief}</p>
      {job.sheet && <ClipPreview key={job.spec.id} job={job} />}
      {job.state !== 'published' && !job.stale && <div className="animation-execution">
        {job.sheet ? <details><summary>에이전트 전달 내용 다시 보기</summary>
          <AgentHandoff commands={job.commands} returnTo="PNG와 Aseprite 결과가 저장되면 이 화면에서 재생하며 검토하세요." />
        </details> : <AgentHandoff commands={job.commands} returnTo="PNG와 Aseprite 결과가 저장되면 이 화면에서 재생하며 검토하세요." />}
        <Button disabled={busy} onClick={() => void perform(async () => { const r = await window.wb.animationOpen(gameId, character.name, job.spec.id); if (!r.ok) throw new Error(r.message) })}>Aseprite로 열기</Button>
      </div>}
      {job.review && <details className="animation-review-notes"><summary>에이전트가 확인한 점 · 남은 한계</summary><p>{job.review}</p></details>}
      {job.state === 'review' && <div className="animation-approval">
        <p className="caption">자동 검사 통과: {job.checks.join(' · ')}. 그림의 완성도를 보장하는 검사는 아닙니다.</p>
        <label className="animation-check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />얼굴·장비, 발 미끄러짐, 동작 타이밍과 끝 연결을 재생·정지하며 확인했습니다.</label>
        <Button variant="primary" disabled={busy || !job.canPublish || !confirmed} onClick={() => void perform(async () => {
          const r = await window.wb.animationPublish(gameId, character.name, job.spec.id)
          if (!r.ok) throw new Error(r.message)
          onPublished(job.spec.motion)
        })}>동작으로 등록</Button>
      </div>}
      {job.state !== 'published' && <div className="animation-retry">
        <label>수정할 점<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 3~4프레임에서 검을 잡은 손이 바뀝니다." /></label>
        <Button disabled={busy || !reason.trim()} onClick={() => void perform(async () => {
          const r = await window.wb.animationRetry(gameId, character.name, job.spec.id, reason)
          if (!r.ok) throw new Error(r.message)
          setSelected(r.id)
        })}>수정 요청 만들기</Button><span className="caption">이전 결과를 보존하고 새 요청을 만듭니다.</span>
      </div>}
      {job.state === 'published' && <Button onClick={() => onPublished(job.spec.motion)}>등록된 동작 보기</Button>}
    </div>}
  </section>
}

function ClipPreview({ job }: { job: AnimationView }) {
  const sheet = job.sheet!
  const bitmap = useSheetBitmap(sheet.image)
  const reference = useSheetBitmap(job.reference.image)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [onion, setOnion] = useState(false)
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (frame === sheet.frameCount-1 && !job.spec.loop) { setPlaying(false); return }
      setFrame((f) => (f+1) % sheet.frameCount)
    }, job.durations[frame] ?? job.spec.durationMs)
    return () => window.clearTimeout(timer)
  }, [frame, playing, sheet.frameCount, job.durations, job.spec.loop, job.spec.durationMs])
  return <div className="animation-preview">
    <div className="animation-stage">
      <div className="animation-reference"><FrameCanvas bitmap={reference} sheet={job.reference} frame={0} scale={fitScale(sheet, 200)} label="요청 당시 기준 그림" /><span className="caption">기준 그림 · 같은 배율</span></div>
      <div className="animation-output">
        <div className="animation-canvas-stack">
          {onion && <div className="animation-onion"><FrameCanvas bitmap={bitmap} sheet={sheet} frame={(frame+sheet.frameCount-1)%sheet.frameCount} scale={fitScale(sheet, 200)} /></div>}
          <FrameCanvas bitmap={bitmap} sheet={sheet} frame={frame} scale={fitScale(sheet, 200)} label="제작 동작 미리보기" />
        </div>
        <span className="caption">제작 동작 · 같은 배율</span>
      </div>
      {sheet.frameWidth <= 200 && sheet.frameHeight <= 200 && <div className="animation-actual"><FrameCanvas bitmap={bitmap} sheet={sheet} frame={frame} scale={1} /><span className="caption">실제 크기</span></div>}
    </div>
    <div className="animation-actions">
      <Button pressed={playing} onClick={() => { if (!playing && frame === sheet.frameCount-1) setFrame(0); setPlaying(!playing) }}>{playing ? '일시정지' : '재생'}</Button>
      <span className="caption">{frame+1} / {sheet.frameCount} · {job.durations[frame]}ms</span>
      <label className="animation-check"><input type="checkbox" checked={onion} onChange={(e) => setOnion(e.target.checked)} />이전 프레임 겹쳐 보기</label>
    </div>
    <div className="animation-thumbnails" role="group" aria-label="제작 프레임">
      {Array.from({ length: sheet.frameCount }, (_, i) => <button key={i} aria-pressed={frame === i} aria-label={`제작 프레임 ${i+1}`} onClick={() => { setPlaying(false); setFrame(i) }}>
        <FrameCanvas bitmap={bitmap} sheet={sheet} frame={i} scale={fitScale(sheet, 42)} /><span>{i+1} · {job.durations[i]}ms</span>
      </button>)}
    </div>
  </div>
}
