import { useEffect, useMemo, useRef, useState } from 'react'
import type { AnimationPathAttachment, AnimationPathEdit, AnimationView } from '../../shared/animation'
import { animationPathOrigin, placeAnimationPath } from '../../shared/animationPath'
import { DEFAULT_PATH_PLACEMENT, isSkillGuidePath, parsePlacement, PATH_VIEW_NOTICE, type TimedPath } from '../../shared/paths'
import type { CharacterRow, SpriteSheet } from '../../shared/types'
import { errorText } from '../input'
import { Button } from '../ui'
import { PathEditor, pathOption, PathPlacementFields, usePathGameView, usePathListing } from './play/PathEditor'
import { dataUrlToBlob, readPixels } from './sprite'

export interface PendingAnimationPath { edit: AnimationPathEdit; path: TimedPath; label: string }

export function pathFits(selection: PendingAnimationPath, durations: number[]): boolean {
  const { edit, path } = selection
  return edit.startFrame < edit.endFrame && edit.endFrame <= durations.length &&
    (edit.rescale === true || intervalTotal(durations, edit.startFrame, edit.endFrame) === path.points.at(-1)!.tMs)
}

const intervalTotal = (durations: number[], start: number, end: number) =>
  durations.slice(start - 1, end - 1).reduce((sum, ms) => sum + ms, 0)

type PathMarks = Pick<AnimationPathAttachment, 'anchor' | 'points' | 'samples'>

export interface PendingPathPreview {
  selection: PendingAnimationPath
  durations: number[]
  sheet: SpriteSheet
  sourceFrame: number
  direction: string
}

export function usePendingPathMarks(pending?: PendingPathPreview): PathMarks | undefined {
  const [measured, setMeasured] = useState<{ sheet: SpriteSheet; frame: number; anchor: PathMarks['anchor'] | null }>()
  const sheet = pending?.sheet
  const sourceFrame = pending?.sourceFrame
  useEffect(() => {
    if (!sheet || sourceFrame === undefined) return
    const { image, frameWidth, frameHeight } = sheet
    let current = true
    void createImageBitmap(dataUrlToBlob(image), sourceFrame * frameWidth, 0, frameWidth, frameHeight)
      .then((bitmap) => {
        try {
          if (!current) return
          const pixels = readPixels(bitmap)
          const anchor = pixels && animationPathOrigin(pixels, frameWidth, frameHeight, frameWidth, 1)
          setMeasured({ sheet, frame: sourceFrame, anchor })
        } finally { bitmap.close() }
      }).catch(() => { if (current) setMeasured({ sheet, frame: sourceFrame, anchor: null }) })
    return () => { current = false }
  }, [sheet, sourceFrame])
  const anchor = measured && measured.sheet === sheet && measured.frame === sourceFrame ? measured.anchor : null
  return useMemo(() => {
    if (!pending || !anchor || !pathFits(pending.selection, pending.durations)) return
    const { path, edit } = pending.selection
    const intervals = pending.durations.slice(edit.startFrame - 1, edit.endFrame - 1)
    if (intervals.some((ms) => !Number.isFinite(ms) || ms <= 0)) return
    return { anchor, ...placeAnimationPath(path, edit.placement, edit.startFrame, intervals, anchor, pending.direction) }
  }, [anchor, pending])
}

export function AnimationPathPicker({ gameId, asset, weaponPart, durations, value, prior, onChange }: {
  gameId: string; asset: string; weaponPart?: boolean; durations: number[]; value: PendingAnimationPath | null; prior?: AnimationPathAttachment
  onChange: (value: PendingAnimationPath | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [drawing, setDrawing] = useState(false)
  const [rows, setRows] = useState<CharacterRow[]>([])
  const [hasWeapon, setHasWeapon] = useState<boolean>()
  const editor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open || weaponPart !== undefined) return
    let current = true
    void window.wb.getCharacter(gameId, asset).then((character) => {
      if (current) setHasWeapon(character?.weaponPart)
    }).catch(() => { if (current) setHasWeapon(undefined) })
    return () => { current = false }
  }, [gameId, asset, open, weaponPart])
  useEffect(() => {
    if (!drawing) return
    editor.current?.querySelector<HTMLElement>('[role="dialog"]')?.focus()
    let current = true
    void window.wb.listCharacters(gameId).then(({ characters }) => {
      if (current) setRows(characters.filter((row) => row.kind === 'character'))
    }).catch(() => { if (current) setRows([]) })
    return () => { current = false }
  }, [drawing, gameId])
  const view = usePathGameView(gameId, open)
  const { listing, problem, reading } = usePathListing(gameId, open && view.view === 'side')
  const [picked, setPicked] = useState<{ path: TimedPath; sha256: string } | null>(prior ?? null)
  const [editing, setEditing] = useState({
    startFrame: prior?.startFrame ?? 1, endFrame: prior?.endFrame,
    placement: prior?.placement ?? DEFAULT_PATH_PLACEMENT, rescale: prior ? prior.durationMs !== prior.path.points.at(-1)!.tMs : false
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const start = editing.startFrame
  const end = editing.endFrame ?? durations.length
  const timing = intervalTotal(durations, start, end)
  const originalMs = picked?.path.points.at(-1)?.tMs
  const savedCopy = prior && !listing.revisions.some((ref) => pathOption(ref) === pathOption(prior.path))
  const choose = async (option: string) => {
    setError('')
    if (prior && option === pathOption(prior.path)) { setPicked(prior); return }
    const ref = listing.revisions.find((r) => pathOption(r) === option)
    setPicked(null)
    if (!ref) return
    setLoading(true)
    try {
      const result = await window.wb.getPath(gameId, ref)
      if (!result.ok) throw new Error(result.message)
      if (!isSkillGuidePath(result.value.path)) throw new Error('발을 기준으로 그린 옆모습의 시간 있는 경로를 골라 주세요.')
      setPicked({ ...result.value, path: result.value.path })
    } catch (cause) { setError(errorText(cause)) }
    finally { setLoading(false) }
  }
  const listProblem = view.problem || problem
  const readingList = !listProblem && (!view.view || reading)
  const hasChoices = Boolean(savedCopy || listing.revisions.length)
  return <><details className="animation-path-form" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{value ? '첨부할 경로 · ' + value.label : prior ? '붙인 경로 · ' + pathOptionLabel(prior.path) : '경로 첨부 (선택)'}</summary>
    <p className="caption">스킬·이펙트에서 그린 칼 궤적을 붙이면, 에이전트가 컷 사이 시간을 그 궤적에 맞춥니다.</p>
    {(weaponPart ?? hasWeapon) === false && <p className="caption">무기 부위가 없어 궤적을 무기 끝과 맞춰 볼 수 없습니다</p>}
    {error && <p className="animation-error">{error}</p>}
    {view.view && view.view !== 'side' && <p className="caption">{PATH_VIEW_NOTICE}</p>}
    {(!view.view || view.view === 'side') && <div className={`animation-path-list${listProblem && hasChoices ? ' animation-path-with-error' : ''}`}>
      {listProblem && <p className="animation-error" role="alert" title={listProblem}>{listProblem}</p>}
      {readingList && <p className="caption" role="status">경로 목록을 읽는 중…</p>}
      {!readingList && hasChoices && <label className="as-field">
        {!listProblem && <span>경로와 저장한 차례</span>}
        <select aria-label="경로와 저장한 차례" className="input" value={picked ? pathOption(picked.path) : ''} disabled={loading}
          onChange={(event) => void choose(event.target.value)}>
          <option value="">경로 선택</option>
          {savedCopy && <option value={pathOption(prior.path)}>{pathOptionLabel(prior.path)} · 요청 사본</option>}
          {listing.revisions.map((ref) => <option key={pathOption(ref)} value={pathOption(ref)}>{pathOptionLabel(ref)}</option>)}
        </select>
      </label>}
      {!readingList && !listProblem && !hasChoices && <div className="as-field">
        <p className="caption">저장한 경로가 없습니다.</p>
        <Button onClick={() => setDrawing(true)} aria-expanded={drawing}>경로 그리기</Button>
      </div>}
    </div>}
    {view.view === 'side' && <>
      {picked && <>
        <p className="caption">{picked.path.meaning}</p>
        <div className="as-field-row">
          <label>시작 컷<input className="input" type="number" min={1} max={durations.length - 1} value={start}
            onChange={(event) => setEditing({ ...editing, startFrame: Number(event.target.value) })} /></label>
          <label>끝 컷<input className="input" type="number" min={2} max={durations.length} value={end}
            onChange={(event) => setEditing({ ...editing, endFrame: Number(event.target.value) })} /></label>
        </div>
        <p className="caption">컷 사이 {timing}ms · 원본 경로 {originalMs}ms</p>
        <details className="review-fold as-fold">
          <summary>자세히</summary>
          <div className="as-fold-body">
            <PathPlacementFields path={picked.path} placement={editing.placement} waitingForHeight={false}
              blankHeightHelp="비워 두면 키에 따른 크기 조정 없이 추가 배율만 적용합니다."
              onChange={(placement) => setEditing({ ...editing, placement })} />
            <p className="caption">시작 컷 발 아래가 원점입니다.</p>
          </div>
        </details>
        <label className="animation-check">
          <input type="checkbox" checked={editing.rescale} onChange={(event) => setEditing({ ...editing, rescale: event.target.checked })} />
          이 요청의 경로 시간만 {timing}ms에 맞추기
        </label>
        <p className="caption animation-path-timing">{editing.rescale
          ? '경로 시간을 컷 간격에 맞춰 첨부합니다.' : '시간이 다르면 위 항목을 켜야 첨부할 수 있습니다.'}</p>
        <Button disabled={!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || start >= end || end > durations.length ||
          !parsePlacement(editing.placement).ok || (timing !== originalMs && !editing.rescale)}
          onClick={() => onChange({ path: picked.path, label: pathOptionLabel(picked.path), edit: { ...editing, endFrame: end, ref: { id: picked.path.id, revision: picked.path.revision }, sha256: picked.sha256 } })}>
          {value || prior ? '경로 대응 다시 확인' : '경로 첨부'}
        </Button>
      </>}
      {value && <Button variant="text" onClick={() => onChange(null)}>첨부 변경 취소</Button>}
    </>}
  </details>
  {drawing && <div ref={editor}><PathEditor gameId={gameId} characters={rows} initialCharacter={asset} initialAnchor="actorFeet"
    onClose={() => setDrawing(false)} onExported={() => setDrawing(false)} /></div>}
  </>
}

function pathOptionLabel(path: { name: string; revision: number } | undefined) {
  return path ? path.name + ' · 저장한 차례 ' + path.revision : ''
}

export function AnimationOverlay({ job, frame, showPath, showPose, pad }: {
  job: AnimationView; frame: number; showPath: boolean; showPose: boolean; pad: number
}) {
  const path = showPath ? job.path : undefined
  const lines = showPose ? job.poseOverlay?.joints[frame] ?? [] : []
  const tips = showPath ? job.poseOverlay?.tips ?? {} : {}
  return <svg className="animation-overlay" viewBox={`${-pad} ${-pad} ${job.spec.frameWidth + 2 * pad} ${job.spec.frameHeight + 2 * pad}`} aria-hidden="true">
    {path && <AnimationPathMarks path={path} frame={frame} />}
    {lines.map(([a, b], i) => <line className="animation-overlay-joint" key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />)}
    {Object.entries(tips).flatMap(([cut, slots]) => Object.entries(slots).map(([slot, [x, y]]) =>
      <circle className={'animation-overlay-tip' + (Number(cut) === frame ? ' selected' : '')}
        key={cut + ':' + slot} cx={x + 0.5} cy={y + 0.5} r={Number(cut) === frame ? 1.2 : 0.65} />))}
  </svg>
}

export function AnimationPathMarks({ path, frame }: { path: PathMarks; frame: number }) {
  const sample = path.samples.find((point) => point.frame === frame)
  return <g className="animation-path-marks" pointerEvents="none" aria-hidden="true">
    <polyline className="animation-path-line" points={path.points.map((p) => p.x + ',' + p.y).join(' ')} />
    <circle className="animation-path-origin" cx={path.anchor.x} cy={path.anchor.y} r={1.2} />
    {sample && <circle className="animation-path-point" cx={sample.x} cy={sample.y} r={1.2} />}
  </g>
}

export function AnimationOverlayReadout({ job, frame, pathShown }: { job: AnimationView; frame: number; pathShown: boolean }) {
  const path = pathShown ? job.path : undefined
  const fixed = job.poseDraft?.poses[frame]
  const sample = path?.samples.find((p) => p.frame === frame)
  const tips = Object.entries(job.poseOverlay?.tips[frame] ?? {})
  if (!fixed && !path) return null
  return <div className="animation-overlay-readout caption">
    {fixed && <p>고정 자세 · {frame}번{fixed.note && <span className="animation-pose-note"> · {fixed.note}</span>}</p>}
    {path && <>
      <p>{pathOptionLabel(path.path)} · {path.path.meaning} · {path.startFrame}–{path.endFrame}번</p>
      {sample && <p>{sample.tMs}ms · 경로 ({sample.x.toFixed(1)}, {sample.y.toFixed(1)})</p>}
      {tips.length > 0 ? tips.map(([slot, [x, y]]) => <p key={slot}>
        {slot} 끝 ({x.toFixed(1)}, {y.toFixed(1)}){sample && path.path.preset === 'weaponTip' &&
          ' · 경로와 ' + Math.hypot(sample.x - x - 0.5, sample.y - y - 0.5).toFixed(1) + 'px'}
      </p>) : <p>{job.spec.rig ? '이 컷은 조립한 무기의 끝점을 확인할 수 없습니다.' : '이 동작에는 끝점을 계산할 부위 리그가 없습니다.'}</p>}
    </>}
  </div>
}
