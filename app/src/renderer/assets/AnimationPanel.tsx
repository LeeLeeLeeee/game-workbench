import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { autoRunNotice } from '../../shared/agents'
import { ANIMATION_PRESETS, BODY_MOVEMENT, MOVEMENT_LABELS, fittingStyle, type AnimationRequest, type AnimationView, type MotionPreset } from '../../shared/animation'
import type { CharacterView, SpriteSheet } from '../../shared/types'
import { errorText } from '../input'
import { Button, ReviewLayout, ScreenHeader, Spinner, useScreenHelp, type ScreenHelp, type ScreenStatus } from '../ui'
import { AgentHandoff, useStartRun } from '../ui/AgentHandoff'
import type { AgentId } from '../../shared/agents'
import { decisionKeyIgnored } from '../ui/decisionKeys'
import { FrameCanvas, fitScale, useSheetBitmap } from './sprite'
import './animation.css'

function freeName(character: CharacterView, name: string): string {
  if (!character.motions.some((m) => m.name === name)) return name
  let n = 2
  while (character.motions.some((m) => m.name === `${name}_${n}`)) n++
  return `${name}_${n}`
}

/**
 * A character's animation requests, fresh as files change and as app-launched agents start or end (2026-11-18: the
 * character screen shows the ones under way too, not only 애니메이션 만들기). `asset` null lists nothing.
 */
export function useAnimationJobs(gameId: string, asset: string | null): { jobs: AnimationView[]; error: string; reload: () => Promise<void> } {
  const key = `${gameId}/${asset ?? ''}`
  const [listed, setListed] = useState<{ key: string; jobs: AnimationView[]; error: string }>({ key: '', jobs: [], error: '' })
  const reload = useCallback(async () => {
    if (asset === null) return
    try { setListed({ key, jobs: await window.wb.animationList(gameId, asset), error: '' }) }
    catch (e) { setListed((was) => ({ ...was, key, error: errorText(e) })) }
  }, [gameId, asset, key])
  useEffect(() => {
    void reload()
    return window.wb.onChanged((e) => {
      if (e.gameId === gameId && ['maker', 'assets', 'settings'].includes(e.scope)) void reload()
    })
  }, [gameId, reload])
  // An app-launched agent starting or ending changes the job's message before any file does.
  useEffect(() => {
    const states = new Map<string, string>()
    return window.wb.onAgentRun((run) => {
      if (run.target.kind !== 'animation' || run.target.gameId !== gameId || run.target.asset !== asset || states.get(run.key) === run.state) return
      states.set(run.key, run.state)
      void reload()
    })
  }, [gameId, asset, reload])
  // Another character's list is never shown for this one while its own loads.
  return listed.key === key ? { jobs: listed.jobs, error: listed.error, reload } : { jobs: [], error: '', reload }
}

/** `jobs` and the request on screen (`selected`, null = 새 동작 요청) belong to the character screen, which shows them too. */
export function AnimationPanel({ gameId, character, sourceMotion, sourceFrame, jobs, loadError, onReload, selected, onSelect, onPublished }: {
  gameId: string; character: CharacterView; sourceMotion: string; sourceFrame: number
  jobs: AnimationView[]; loadError: string; onReload: () => Promise<void>
  selected: string | null; onSelect: (id: string | null) => void
  onPublished: (motion: string) => void
}) {
  const first = ANIMATION_PRESETS[0]
  // The movement its part rig says (두 발, 네 발); a bat or a slime has none, so the user picks a style there.
  const movement = character.body ? BODY_MOVEMENT[character.body] : null
  const [request, setRequest] = useState<AnimationRequest>(() => ({ motion: freeName(character, first.id),
    sourceMotion, sourceFrame, frameCount: first.frames, durationMs: first.ms, loop: first.loop,
    direction: '기준 그림과 같은 방향', purpose: first.purpose, brief: '', route: 'sheet' }))
  /** The preset whose styles are shown, and the picked style's id ('agent' = the agent picks; null = not picked yet). */
  const [preset, setPreset] = useState<MotionPreset>(first)
  const [styleId, setStyleId] = useState<string | null>(() => fittingStyle(first, movement)?.id ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const job = jobs.find((j) => j.spec.id === selected)
  // 기준 후보 (2026-11-18): every registered motion, and the requests still in review that have a reviewed sheet.
  const drafts = jobs.filter((j) => j.sheet !== null && j.state === 'review' && !j.stale)
  const draftSource = request.sourceJob ? drafts.find((j) => j.spec.id === request.sourceJob) ?? null : null
  const source: { sheet: SpriteSheet } | undefined = request.sourceJob
    ? (draftSource?.sheet ? { sheet: draftSource.sheet } : undefined)
    : character.motions.find((m) => m.name === request.sourceMotion)
  const bitmap = useSheetBitmap(source?.sheet.image ?? null)
  // One picture (기준그림) stays as it is; motions with frames are picked from a list and only that one's frames open.
  const singles = character.motions.filter((m) => m.sheet.frameCount === 1)
  const made = [
    ...character.motions.filter((m) => m.sheet.frameCount > 1).map((m) => ({ key: `m:${m.name}`, label: m.name, sheet: m.sheet, job: null as string | null, motion: m.name })),
    ...drafts.flatMap((j) => j.sheet ? [{ key: `j:${j.spec.id}`, label: `아직 안 넣은 ${j.spec.motion}${j.facts.verdict === 'draft' ? ' (초안)' : ''}`, sheet: j.sheet, job: j.spec.id, motion: j.spec.motion }] : [])
  ]
  const sourceKey = request.sourceJob ? `j:${request.sourceJob}` : `m:${request.sourceMotion}`
  const picked = preset.styles.find((st) => st.id === styleId) ?? null
  /** The made motion whose frames are open: null follows the current 기준, '' closes the list. */
  const [browse, setBrowse] = useState<string | null>(null)
  const browsing = made.find((m) => m.key === (browse ?? sourceKey)) ?? null
  const patch = (change: Partial<AnimationRequest>): void => setRequest((r) => ({ ...r, ...change }))
  // The workspace stays visible beside this panel: the motion or frame picked there becomes the 기준 (the latest pick
  // wins over 기준 동작/기준 프레임 here). The rest of the request being written is kept.
  useEffect(() => {
    setRequest((r) => (r.sourceMotion === sourceMotion && r.sourceFrame === sourceFrame && !r.sourceJob ? r : { ...r, sourceMotion, sourceFrame, sourceJob: undefined }))
  }, [sourceMotion, sourceFrame])
  const perform = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true); setError('')
    try { await action(); await onReload() }
    catch (e) { setError(errorText(e)) }
    finally { setBusy(false) }
  }
  const create = (): void => {
    void perform(async () => {
      const result = await window.wb.animationCreate(gameId, character.name,
        { ...request, style: picked ? { title: picked.title, flow: [...picked.flow] } : null, styleHint: picked ? '' : request.styleHint ?? '' })
      if (!result.ok) throw new Error(result.message)
      onSelect(result.id)
      setNotice(autoRunNotice(result.autoRun) ?? '')
    })
  }


  return <section className="animation-panel" aria-label="애니메이션 제작">
    <div className="animation-toolbar">
      <div className="animation-tabs">
        <Button pressed={selected === null} onClick={() => onSelect(null)}>새 동작 요청</Button>
        {jobs.map((j) => <Button key={j.spec.id} pressed={selected === j.spec.id} icon={j.running ? <Spinner /> : undefined} onClick={() => onSelect(j.spec.id)}>
          {j.spec.motion} <span className="caption">{j.label}</span>
        </Button>)}
      </div>
      <Button onClick={() => void onReload()}>새로고침</Button>
    </div>
    <ol className="animation-steps" aria-label="애니메이션 제작 순서">
      {['동작 요청', '에이전트가 그림 · Aseprite로 손질', '재생해 보고 게임에 넣기'].map((label, i) =>
        <li key={label} aria-current={(selected === null ? 0 : job?.state === 'review' || job?.state === 'published' ? 2 : 1) === i ? 'step' : undefined}><b>{i+1}</b>{label}</li>)}
    </ol>
    {(error || loadError) && <p role="alert" className="animation-error">{error || loadError}</p>}
    {notice && <p role="status" className="caption">{notice}</p>}
    {!selected && <div className="animation-request">
      <div className="animation-source">
        {source && <FrameCanvas bitmap={bitmap} sheet={source.sheet} frame={request.sourceFrame} scale={fitScale(source.sheet, 120)} label="기준 프레임" />}
        <span className="caption">기준 그림: {draftSource ? `아직 안 넣은 ${draftSource.spec.motion}` : request.sourceMotion}의 {request.sourceFrame + 1}번 프레임{draftSource ? '' : ' · 원래 그림은 바뀌지 않습니다'}</span>
        <span className="caption">{source?.sheet.frameWidth}×{source?.sheet.frameHeight}px 캔버스 · 기준 그림의 색 유지</span>
        {/* 2026-11-18: 기준그림 as it is; a made motion (registered, or still in review) is picked first, then one of its frames. */}
        <div className="animation-source-list" aria-label="기준 후보">
          {singles.map((m) => <SourceFrames key={m.name} sheet={m.sheet} label={m.name}
            picked={!request.sourceJob && request.sourceMotion === m.name ? 0 : null}
            onPick={() => { setBrowse(null); patch({ sourceMotion: m.name, sourceFrame: 0, sourceJob: undefined }) }} />)}
          {made.length > 0 && <label>만든 동작에서 고르기<select value={browsing?.key ?? ''} onChange={(e) => setBrowse(e.target.value)}>
            <option value="">동작을 고르세요</option>
            {made.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select></label>}
          {browsing && <>
            <SourceFrames key={browsing.key} sheet={browsing.sheet} label={browsing.label}
              picked={sourceKey === browsing.key ? request.sourceFrame : null}
              onPick={(frame) => patch({ sourceMotion: browsing.motion, sourceFrame: frame, sourceJob: browsing.job ?? undefined })} />
          </>}
        </div>
        {/* One line kept in place whatever it says, so opening a motion or picking a draft frame moves nothing. */}
        <span className="caption animation-source-note">{browsing && sourceKey !== browsing.key ? '프레임을 누르면 기준이 됩니다.'
          : draftSource ? '아직 게임에 넣지 않은 그림을 기준으로 골랐습니다. 그 그림의 흠도 새 동작에 따라올 수 있습니다.' : ''}</span>
      </div>
      <div className="animation-fields">
        <div className="animation-presets" role="group" aria-label="동작 예시">
          {ANIMATION_PRESETS.map((p) => <Button key={p.id} pressed={preset.id === p.id} onClick={() => {
            patch({ motion: freeName(character, p.id), frameCount: p.frames, durationMs: p.ms, loop: p.loop, purpose: p.purpose })
            setPreset(p)
            setStyleId(fittingStyle(p, movement)?.id ?? null)
          }}>{p.label}</Button>)}
        </div>
        {/* 2026-11-18: styles as one-line chips; the picked one's flow (or the AI hint) sits in one box of fixed height. */}
        <div className="animation-styles" role="radiogroup" aria-label="동작 방식">
          {preset.styles.map((st) => <button key={st.id} type="button" role="radio" aria-checked={styleId === st.id} className="animation-style"
            title={`${MOVEMENT_LABELS[st.movement]} · ${st.flow.join(' → ')}`} onClick={() => setStyleId(st.id)}>
            {st.title}{st.movement === movement && <span className="animation-style-fit">맞음</span>}
          </button>)}
          <button type="button" role="radio" aria-checked={styleId === 'agent'} className="animation-style" onClick={() => setStyleId('agent')}>에이전트에게 맡기기</button>
        </div>
        <div className="animation-style-detail">
          <p className="caption">목적: {request.purpose}</p>
          {picked ? <p><b>{picked.title}</b> <span className="caption">{MOVEMENT_LABELS[picked.movement]}{picked.movement === movement ? ' · 이 캐릭터에 맞음' : ''}</span><br />{picked.flow.join(' → ')}</p>
            : styleId === 'agent' ? <textarea aria-label="에이전트에게 줄 설명 (선택)" rows={2} maxLength={300} value={request.styleHint ?? ''}
              placeholder="에이전트에게 줄 설명(선택). 예: 날개로 날아다니고 다리는 거의 안 씀. 걷기는 땅 위를 낮게 나는 모습으로"
              onChange={(e) => patch({ styleHint: e.target.value })} />
            : <p className="caption">{movement === null ? '이 캐릭터는 몸 종류를 알 수 없어 자동으로 고르지 않았습니다. 방식을 하나 고르세요.' : '방식을 하나 고르세요.'}</p>}
        </div>
        <div className="animation-field-row">
          <label className="animation-name">동작 이름<input value={request.motion} maxLength={48} onChange={(e) => patch({ motion: e.target.value })} placeholder="idle" /></label>
          <label>프레임 수<input type="number" min={2} max={16} value={request.frameCount} onChange={(e) => patch({ frameCount: Number(e.target.value) })} /></label>
          <label>한 프레임 기본 시간(ms)<input type="number" min={20} max={60000} step={10} value={request.durationMs} onChange={(e) => patch({ durationMs: Number(e.target.value) })} /></label>
          <label className="animation-check"><input type="checkbox" checked={request.loop} onChange={(e) => patch({ loop: e.target.checked })} />반복 재생</label>
        </div>
        <p className="caption">이름은 영문 소문자·숫자·_·-. 기존 동작과 같은 이름은 쓸 수 없습니다.</p>
        <label>바라보는 방향<input value={request.direction} onChange={(e) => patch({ direction: e.target.value })} /></label>
        <label>추가로 바라는 점 (선택)<textarea rows={2} value={request.brief} placeholder="예: 공격 끝에 숨을 고르듯 어깨가 들썩이게" onChange={(e) => patch({ brief: e.target.value })} /></label>
        <div><Button variant="primary" disabled={busy || !source || styleId === null} disabledReason={styleId === null ? '동작 방식을 고르면 켜집니다' : null} onClick={create}>제작 요청 만들기</Button></div>
      </div>
    </div>}
    {job && <AnimationJobView key={job.spec.id} gameId={gameId} asset={character.name} job={job} onChanged={() => void onReload()}
      onPublished={onPublished} onRetried={(id) => { onSelect(id); void onReload() }} onDeleted={() => { onSelect(null); void onReload() }} />}
  </section>
}

/**
 * One animation request: playback review, 확정하고 동작으로 등록 (after the check box) and 다시 요청. Used by 애니메이션
 * 만들기 and by 할 일, where `decision` shows it as the review screen (AnimationReview) and turns on Enter (확정) and R (다시 요청).
 */
/** One motion's frames as small pictures to pick the 기준 from (one picture: still shown, already picked or not). */
function SourceFrames({ sheet, label, picked, onPick }: { sheet: SpriteSheet; label: string; picked: number | null; onPick: (frame: number) => void }) {
  const bitmap = useSheetBitmap(sheet.image)
  return <div className="animation-source-strip" role="group" aria-label={label}>
    <span className="caption">{label}</span>
    <div className="animation-source-frames">
      {Array.from({ length: sheet.frameCount }, (_, i) => <button key={i} type="button" aria-pressed={picked === i} aria-label={`${label} ${i + 1}번 프레임`} onClick={() => onPick(i)}>
        <FrameCanvas bitmap={bitmap} sheet={sheet} frame={i} scale={fitScale(sheet, 40)} />
      </button>)}
    </div>
  </div>
}

export function AnimationJobView({ gameId, asset, job, onChanged, onPublished, onRetried, onDeleted, decision }: {
  gameId: string; asset: string; job: AnimationView; onChanged: () => void
  onPublished: (motion: string) => void; onRetried: (id: string) => void
  /** 요청 삭제 (2026-11-18): offered where the request list is (애니메이션 만들기), not on 할 일's decision screen. */
  onDeleted?: () => void
  /** 할 일's review screen (Todo-Anim.dc.html): its title and list state; Enter (게임에 넣기) and R (다시 요청) decide. */
  decision?: { title: string; status: ScreenStatus; error: string | null }
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  /** The delete asks once more in the same row before the folder goes to the trash. */
  const [deleting, setDeleting] = useState(false)
  const reasonInput = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { setConfirmed(false); setReason(''); setNotice('') }, [job.spec.id, job.sheet?.image])
  const perform = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await action(); onChanged() }
    catch (e) { setError(errorText(e)) }
    finally { setBusy(false) }
  }
  const publish = (): void => void perform(async () => {
    const r = await window.wb.animationPublish(gameId, asset, job.spec.id)
    if (!r.ok) throw new Error(r.message)
    if (r.trashed) setNotice(`같은 동작(${job.spec.motion})의 다른 요청 ${r.trashed}개를 휴지통으로 옮겼습니다.`)
    onPublished(job.spec.motion)
  })
  const retry = (): void => void perform(async () => {
    const r = await window.wb.animationRetry(gameId, asset, job.spec.id, reason)
    if (!r.ok) throw new Error(r.message)
    setNotice(autoRunNotice(r.autoRun) ?? '')
    onRetried(r.id)
  })
  const canPublish = job.state === 'review' && job.canPublish && confirmed && !busy
  useEffect(() => {
    if (decision === undefined) return
    const onKey = (e: KeyboardEvent): void => {
      if (decisionKeyIgnored(e)) return
      if (e.key === 'Enter' && canPublish) { e.preventDefault(); publish() }
      // R as on 제작 확인: with a reason written it asks again, otherwise the cursor goes in 고칠 점 (U1 review).
      if (e.code === 'KeyR' && job.state !== 'published') {
        e.preventDefault()
        if (reason.trim() !== '' && !busy) retry()
        else reasonInput.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // 할 일 keeps the run to one line; only a result to review means refused commands were merely skipped.
  // 할 일: 실행 is the screen's 주 버튼 when it is the next thing to do; the side panel keeps the agent to run with.
  const agentPick = useState<AgentId | null>(null)
  const target = useMemo(() => ({ kind: 'animation' as const, gameId, asset, id: job.spec.id }), [gameId, asset, job.spec.id])
  const startRun = useStartRun(target, agentPick)
  const runInHead = decision !== undefined && !job.running && !job.stale && job.state !== 'review' && job.state !== 'published'
  const handoff = <AgentHandoff selection={agentPick} startInHead={runInHead} commands={job.commands} target={target} compact={decision !== undefined}
    progressed={job.state === 'review' || job.state === 'published'} returnTo="에이전트가 그림을 저장하면 이 화면에서 재생해 보며 확인하세요." />
  const draft = job.facts.verdict === 'draft' && job.state === 'review'
  const help = useMemo<ScreenHelp>(() => ({ topic: 'motion', items: decision === undefined ? [] : [
    ...(draft ? ['초안 · 에이전트가 끝까지 손질하지 못했습니다. 남은 문제를 보고 다시 요청하거나, 쓸 만하면 그대로 게임에 넣으세요.'] : []),
    ...(job.state === 'review' ? ['재생·정지하며 확인함: 얼굴·장비, 발 미끄러짐, 동작 타이밍과 끝 연결을 재생·정지하며 확인했다는 표시입니다. 표시해야 게임에 넣을 수 있습니다.',
      `자동 검사 통과: ${job.checks.join(' · ')}. 그림의 완성도를 보장하는 검사는 아닙니다.`] : []),
    ...(job.state !== 'published' ? ['다시 요청은 이전 결과를 보존하고 새 요청을 만듭니다.'] : [])
  ] }), [decision === undefined, draft, job.state, job.checks.join('·')])
  useScreenHelp(help)
  if (decision !== undefined) {
    const next = job.state === 'review' ? (confirmed ? '다음: 게임에 넣기' : '다음: 재생해 보고 확인함에 표시') : null
    const status: ScreenStatus = draft ? { word: '초안', rest: [`남은 문제 ${job.facts.open.length}개`, next].filter(Boolean).join(' · ') }
      : job.state === 'review' ? { word: decision.status.word, rest: next } : decision.status
    const meta = `새 동작 · ${job.spec.frameCount}프레임 · ${job.spec.frameWidth}×${job.spec.frameHeight} · ${job.spec.loop ? '반복' : '마지막 자세 유지'}${job.attempt > 1 ? ` · ${job.attempt}번째 요청` : ''}`
    const openable = job.state !== 'published' && !job.stale
    const problem = error || decision.error
    return <AnimationReview job={job} handoff={handoff}
      head={<ScreenHeader title={decision.title} meta={meta} status={status}
        actions={<>
          {openable && <Button disabled={busy} onClick={() => void perform(async () => { const r = await window.wb.animationOpen(gameId, asset, job.spec.id); if (!r.ok) throw new Error(r.message) })}>Aseprite로 열기</Button>}
          {job.state === 'review' && <label className="animation-check review-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />재생·정지하며 확인함</label>}
        </>}
        primary={job.state === 'published' ? <Button variant="primary" onClick={() => onPublished(job.spec.motion)}>게임에 넣은 동작 보기</Button>
          : job.state === 'review' ? <Button variant="primary" keycapAfter="Enter" disabled={!canPublish} onClick={publish}>게임에 넣기</Button>
          : runInHead ? <Button variant="primary" disabled={busy || startRun.agent === null} onClick={() => void perform(async () => { const why = await startRun.start(); if (why !== null) throw new Error(why) })}>실행</Button> : null} />}
      notice={problem ? <p className="animation-error">{problem}</p> : undefined}
      notes={<>
        {notice && <p role="status" className="caption">{notice}</p>}
        {job.stale && <p className="animation-error">{job.message}</p>}
      </>}
      foot={job.state !== 'published' ? <section aria-label="다시 요청" className="review-redo">
        <label htmlFor={`retry-${job.spec.id}`} className="side-panel-title">고칠 점</label>
        <textarea id={`retry-${job.spec.id}`} ref={reasonInput} className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 3~4프레임에서 검을 잡은 손이 바뀝니다." />
        <div className="review-redo-actions"><Button keycapAfter="R" disabled={busy || !reason.trim()} onClick={retry}>다시 요청</Button></div>
      </section> : undefined} />
  }
  return <div className="animation-job">
    <div className="animation-job-heading"><strong>{job.spec.motion}</strong><span>{job.running && <Spinner />}{job.label}</span><span className="caption">{job.spec.frameCount}프레임 · {job.spec.frameWidth}×{job.spec.frameHeight}px · {job.spec.loop ? '반복' : '마지막 자세 유지'}{job.attempt > 1 ? ` · ${job.attempt}번째 요청` : ''}</span></div>
    {(job.spec.style || job.facts.styleLine) && <p className="caption">동작 방식: {job.spec.style ? `${job.spec.style.title}: ${job.spec.style.flow.join(' → ')}` : `${job.facts.styleLine} (에이전트가 정함)`}</p>}
    {!job.spec.style && job.spec.styleHint?.trim() && <p className="caption">에이전트에게 준 설명: {job.spec.styleHint.trim()}</p>}
    {/* 2026-11-18: an unfinished result says so first, with what is left, instead of the same 등록하세요 as a finished one. */}
    {job.facts.verdict === 'draft' && <p role="status"><strong>초안</strong> · 에이전트가 끝까지 손질하지 못했습니다. 아래 남은 문제를 보고 다시 요청하거나, 쓸 만하면 그대로 게임에 넣으세요.</p>}
    {job.facts.open.length > 0 && <section aria-label="남은 문제" className="animation-open">
      <strong>남은 문제 {job.facts.open.length}개</strong>
      <ul>{job.facts.open.map((text) => <li key={text}>{text}</li>)}</ul>
    </section>}
    {error && <p role="alert" className="animation-error">{error}</p>}
    {notice && <p role="status" className="caption">{notice}</p>}
    <p className={job.stale ? 'animation-error' : 'secondary'}>{job.message}</p>
    <p className="caption">{job.spec.brief}</p>
    {job.sheet && <ClipPreview key={job.spec.id} job={job} />}
    {job.facts.metrics && <p className="caption">작업 기록 · {job.facts.metrics}</p>}
    {job.state !== 'published' && !job.stale && <div className="animation-execution">
      {job.sheet ? <details><summary>에이전트에게 준 지시 다시 보기</summary>{handoff}</details> : handoff}
      <Button disabled={busy} onClick={() => void perform(async () => { const r = await window.wb.animationOpen(gameId, asset, job.spec.id); if (!r.ok) throw new Error(r.message) })}>Aseprite로 열기</Button>
    </div>}
    {job.review && <details className="animation-review-notes"><summary>에이전트가 확인한 점 · 남은 한계</summary><p>{job.review}</p></details>}
    {job.state === 'review' && <div className="animation-approval">
      <p className="caption">자동 검사 통과: {job.checks.join(' · ')}. 그림의 완성도를 보장하는 검사는 아닙니다.</p>
      <label className="animation-check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />얼굴·장비, 발 미끄러짐, 동작 타이밍과 끝 연결을 재생·정지하며 확인했습니다.</label>
      <Button variant="primary" disabled={!canPublish} onClick={publish}>확정하고 게임에 넣기</Button>
    </div>}
    {job.state !== 'published' && <div className="animation-retry">
      <label>수정할 점<textarea ref={reasonInput} className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 3~4프레임에서 검을 잡은 손이 바뀝니다." /></label>
      <Button disabled={busy || !reason.trim()} onClick={retry}>다시 요청</Button><span className="caption">이전 결과를 보존하고 새 요청을 만듭니다.</span>
    </div>}
    {job.state === 'published' && <Button onClick={() => onPublished(job.spec.motion)}>게임에 넣은 동작 보기</Button>}
    {onDeleted && <div className="animation-delete">
      {deleting ? <>
        <span className="caption">이 요청과 만든 그림을 휴지통으로 옮길까요?{job.state === 'published' ? ' 게임에 넣은 동작은 그대로 남습니다.' : ''}</span>
        <Button disabled={busy} onClick={() => void perform(async () => {
          const r = await window.wb.animationDelete(gameId, asset, job.spec.id)
          if (!r.ok) throw new Error(r.message)
          onDeleted()
        })}>휴지통으로 옮기기</Button>
        <Button variant="text" disabled={busy} onClick={() => setDeleting(false)}>취소</Button>
      </> : <Button variant="text" disabled={busy || job.running} disabledReason={job.running ? '에이전트가 작업 중이라 지울 수 없습니다' : null} onClick={() => setDeleting(true)}>요청 삭제</Button>}
    </div>}
  </div>
}

/**
 * 할 일 › 애니메이션 확인 (Todo-Anim.dc.html): the clip on the stage with its frames, play and position in the 읽는 줄, and
 * what is left (남은 문제, the picked frame's 기준 그림과 다른 점, checks, the agent's notes) in the side panel.
 */
function AnimationReview({ job, head, notes, notice, foot, handoff }: { job: AnimationView; head: ReactNode; notes: ReactNode; notice?: ReactNode; foot: ReactNode; handoff: ReactNode }) {
  const side = <div className="review-side animation-side">
    {notes}
    {job.facts.open.length > 0 && <section aria-label="남은 문제" className="review-section">
      <h2 className="side-panel-title">남은 문제 <span>{job.facts.open.length}개</span></h2>
      <ul>{job.facts.open.map((text) => <li key={text}>{text}</li>)}</ul>
    </section>}
    {job.sheet && <PickedWarnings job={job} />}
    {(job.spec.style || job.facts.styleLine) && <p className="caption">동작 방식: {job.spec.style ? `${job.spec.style.title}: ${job.spec.style.flow.join(' → ')}` : `${job.facts.styleLine} (에이전트가 정함)`}</p>}
    {!job.spec.style && job.spec.styleHint?.trim() && <p className="caption">에이전트에게 준 설명: {job.spec.styleHint.trim()}</p>}
    {job.state === 'review' && <p className="review-row"><span>자동 검사</span><b>통과</b></p>}
    {job.state !== 'published' && !job.stale && (job.sheet ? <details className="review-fold"><summary>에이전트에게 준 지시</summary>{handoff}</details> : handoff)}
    {job.review && <details className="review-fold animation-review-notes"><summary>에이전트가 확인한 점 · 남은 한계</summary><p>{job.review}</p></details>}
  </div>
  if (!job.sheet) {
    return <ReviewLayout head={head} stage={<div className="mk-empty"><p className={job.stale ? 'animation-error' : 'secondary'}>{job.message}</p></div>} read={null} side={side} notice={notice} foot={foot} />
  }
  return <AnimationClipReview job={job} sheet={job.sheet} head={head} side={side} notice={notice} foot={foot} />
}

/** The picked frame's notes against the reference, plus those about the whole clip; they stay while it plays. */
function PickedWarnings({ job }: { job: AnimationView }) {
  const picked = useContext(PickedFrame)
  const shown = job.facts.warnings.filter((w) => w.frame === 0 || w.frame === picked + 1)
  if (job.facts.warnings.length === 0) return null
  return <section aria-label="기준 그림과 다른 점" className="review-section">
    <h2 className="side-panel-title">기준 그림과 다른 점 <span>고른 프레임 · {picked + 1}번</span></h2>
    {shown.length > 0 ? <ul>{shown.map((w) => <li key={`${w.frame}-${w.text}`}>{w.frame === 0 ? '전체: ' : ''}{w.text}</li>)}</ul> : <p className="caption">없음</p>}
  </section>
}

const PickedFrame = createContext(0)

function AnimationClipReview({ job, sheet, head, side, notice, foot }: { job: AnimationView; sheet: SpriteSheet; head: ReactNode; side: ReactNode; notice?: ReactNode; foot: ReactNode }) {
  const clip = useClip(job, sheet)
  return <PickedFrame.Provider value={clip.picked}><ReviewLayout head={head}
    view={<ClipOnion clip={clip} />}
    stage={<div className="animation-preview review-clip"><ClipStage clip={clip} /><ClipFrames clip={clip} follow="picked" /></div>}
    read={<>
      <ClipPlay clip={clip} />
      <b>{clip.frame + 1} / {sheet.frameCount}</b>
      <span className="secondary">{job.durations[clip.frame]}ms</span>
      <span className="read-gap" />
      {job.facts.metrics && <span className="caption read-shrink" title={`작업 기록 · ${job.facts.metrics}`}>작업 기록 · {job.facts.metrics}</span>}
    </>}
    side={side} notice={notice} foot={foot} /></PickedFrame.Provider>
}

/** A made clip playing: the frame on screen, play/pause, onion skin, and the frame last picked by hand (its notes stay put while it plays). */
interface Clip {
  job: AnimationView; sheet: SpriteSheet
  bitmap: ReturnType<typeof useSheetBitmap>; reference: ReturnType<typeof useSheetBitmap>
  frame: number; playing: boolean; onion: boolean; picked: number
  toggle: () => void; pick: (frame: number) => void; setOnion: (on: boolean) => void
  warned: Set<number>
}

function useClip(job: AnimationView, sheet: SpriteSheet): Clip {
  const bitmap = useSheetBitmap(sheet.image)
  const reference = useSheetBitmap(job.reference.image)
  const [frame, setFrame] = useState(0)
  const [picked, setPicked] = useState(0)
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
  return { job, sheet, bitmap, reference, frame, playing, onion, picked, setOnion,
    toggle: () => { if (!playing && frame === sheet.frameCount-1) setFrame(0); setPlaying(!playing) },
    pick: (i) => { setPlaying(false); setFrame(i); setPicked(i) },
    warned: new Set(job.facts.warnings.map((w) => w.frame)) }
}

/** 기준 그림, the made motion (with the onion skin) and 실제 크기, side by side at one scale. */
function ClipStage({ clip }: { clip: Clip }) {
  const { job, sheet, bitmap, reference, frame, onion } = clip
  return <div className="animation-stage">
      <div className="animation-reference"><FrameCanvas bitmap={reference} sheet={job.reference} frame={0} scale={fitScale(sheet, 200)} label="요청 당시 기준 그림" /><span className="caption">기준 그림 · 같은 배율</span></div>
      <div className="animation-output">
        <div className="animation-canvas-stack">
          {onion && <div className="animation-onion"><FrameCanvas bitmap={bitmap} sheet={sheet} frame={(frame+sheet.frameCount-1)%sheet.frameCount} scale={fitScale(sheet, 200)} /></div>}
          <FrameCanvas bitmap={bitmap} sheet={sheet} frame={frame} scale={fitScale(sheet, 200)} label="만든 동작 미리보기" />
        </div>
        <span className="caption">만든 동작 · 같은 배율</span>
      </div>
      {sheet.frameWidth <= 200 && sheet.frameHeight <= 200 && <div className="animation-actual"><FrameCanvas bitmap={bitmap} sheet={sheet} frame={frame} scale={1} /><span className="caption">실제 크기</span></div>}
    </div>
}

function ClipPlay({ clip }: { clip: Clip }) {
  return <Button pressed={clip.playing} onClick={clip.toggle}>{clip.playing ? '일시정지' : '재생'}</Button>
}

function ClipOnion({ clip }: { clip: Clip }) {
  return <label className="animation-check"><input type="checkbox" checked={clip.onion} onChange={(e) => clip.setOnion(e.target.checked)} />이전 프레임 겹쳐 보기</label>
}

/** `follow`: 할 일 outlines the frame picked by hand, whose notes its side panel shows (the playing one is 3 / 6 in the
 *  읽는 줄); the asset screen's panel outlines the frame playing, as before (U1 review). */
function ClipFrames({ clip, follow }: { clip: Clip; follow: 'picked' | 'playing' }) {
  const { job, sheet, bitmap, warned } = clip
  const marked = follow === 'picked' ? clip.picked : clip.frame
  return <div className="animation-thumbnails" role="group" aria-label="제작 프레임">
    {Array.from({ length: sheet.frameCount }, (_, i) => <button key={i} aria-pressed={marked === i} aria-label={`제작 프레임 ${i+1}`} data-warn={warned.has(i + 1) || undefined}
      title={warned.has(i + 1) ? '기준 그림과 다른 점이 있습니다' : undefined} onClick={() => clip.pick(i)}>
      <FrameCanvas bitmap={bitmap} sheet={sheet} frame={i} scale={fitScale(sheet, 42)} /><span>{i+1} · {job.durations[i]}ms{warned.has(i + 1) ? ' · 확인' : ''}</span>
    </button>)}
  </div>
}

function ClipPreview({ job }: { job: AnimationView }) {
  const clip = useClip(job, job.sheet!)
  const { sheet, frame } = clip
  // Numbers against the reference that look off (clip.py review), listed once under the frames: a list that followed
  // the playing frame grew and shrank every frame and moved the screen (2026-11-18).
  const warnings = [...job.facts.warnings].sort((a, b) => a.frame - b.frame)
  return <div className="animation-preview">
    <ClipStage clip={clip} />
    <div className="animation-actions">
      <ClipPlay clip={clip} />
      <span className="caption">{frame+1} / {sheet.frameCount} · {job.durations[frame]}ms</span>
      <ClipOnion clip={clip} />
    </div>
    <ClipFrames clip={clip} follow="playing" />
    {warnings.length > 0 && <section aria-label="기준 그림과 다른 점" className="animation-warnings">
      <strong>기준 그림과 다른 점</strong>
      <ul>{warnings.map((w) => <li key={`${w.frame}-${w.text}`}>{w.frame === 0 ? '전체' : `${w.frame}번`}: {w.text}</li>)}</ul>
    </section>}
  </div>
}
