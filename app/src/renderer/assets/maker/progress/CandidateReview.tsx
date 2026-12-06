// 디자인 고르기: 후보 위에서 표시하고, 기존 단추와 숫자 키로도 고릅니다.
import { useId, useRef, useState, type ReactNode } from 'react'
import type { JobStep } from '../../../../shared/maker/job'
import type { MakerActionResult, MakerView } from '../../../../shared/types'
import { Badge, Button } from '../../../ui'
import { StageMark, StageTag, StageToolbar, type StageAction } from '../../../ui/StageOverlay'
import { CandidateNote, checkIssues } from '../ReviewNotes'
import { previewQuality, previewSummary } from '../helpers'
import type { ImageDoodle, ImageFn, ImageOverlay, ImageStage } from './MakerImage'
import { DesignMarkup } from './DesignMarkup'
import './candidate-review.css'

interface CandidateProps {
  view: MakerView
  pickStep: JobStep
  candidateView: 'silhouette' | 'original'
  /** Offered again after a failed 픽셀 그림; the last pick is marked. */
  repick: { on: boolean; lastChoice: string | null }
  frozen: boolean
  image: ImageFn
  roomDoodle?: ImageDoodle
  onPick: (file: string) => void
  onCompareMarkup?: (file: string) => void
  /** Tries kept off the list, shown after the regular candidates. */
  rejected?: readonly string[]
  rejectedPick?: RejectedPick
  onStage?: boolean
  stageMarkup?: CandidateMarkup
}

interface RejectedPick {
  step: JobStep
  disabled: boolean
  /** name: the card's own words (agy 후보 5), for the confirm window's title. */
  onPick: (file: string, name: string, reason: string) => void
}

type CandidateCard = { file: string; content: ReactNode }

interface CandidateMarkup {
  gameId: string
  confirmsLaterSteps: boolean
  disabled: boolean
  onSent: (result: MakerActionResult) => void
}

type CandidateOverlay = (file: string, name: string, action?: StageAction, reason?: string, markup?: CandidateMarkup) => ImageOverlay
type EditorState = 'open' | 'closed'

function useCandidateOverlay(view: MakerView, attempt: number) {
  const [selected, setSelected] = useState<string | null>(null)
  // Once opened, keep this card's draft and undo history while another candidate is selected.
  const [editors, setEditors] = useState<Partial<Record<string, EditorState>>>({})
  const asset = `${view.displayName ?? view.char} · 시도 ${attempt}`
  function openMarkup(file: string) {
    setSelected(file)
    setEditors(current => ({ ...current, [file]: 'open' }))
  }
  const overlay: CandidateOverlay = (file, name, action, reason, markup) => stage => <CandidateStage
    stage={stage} char={view.char} asset={asset} attempt={attempt} file={file} name={name} action={action} reason={reason}
    markup={markup} selected={file === selected} onSelect={() => setSelected(file)} editor={editors[file]}
    onOpenMarkup={() => openMarkup(file)} onCloseMarkup={() => setEditors(current => ({ ...current, [file]: 'closed' }))} />
  return { overlay, openMarkup }
}

function CandidateStage({ stage, char, asset, attempt, file, name, action, reason, markup, selected, onSelect, editor, onOpenMarkup, onCloseMarkup }: {
  stage: ImageStage
  char: string
  asset: string
  attempt: number
  file: string
  name: string
  action?: StageAction
  reason?: string
  markup?: CandidateMarkup
  selected: boolean
  onSelect: () => void
  editor?: EditorState
  onOpenMarkup: () => void
  onCloseMarkup: () => void
}) {
  const [pointed, setPointed] = useState(false)
  const [focused, setFocused] = useState(false)
  const { box, bounds } = stage
  const label = `${asset} · ${name}`
  const editing = selected && editor === 'open' && markup !== undefined
  const toolbar = (actions: StageAction[]) => <StageToolbar box={box} bounds={bounds} label={label} actions={actions}>
    <span className="mk-candidate-context" title={label}>{label}</span>
    {reason && <span className="mk-candidate-context" title={reason}>{reason}</span>}
  </StageToolbar>

  return <div className="mk-candidate-overlay">
    <button type="button" className="mk-candidate-hit" aria-label={`${name} 그림에 도구 열기`} aria-pressed={selected}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      onMouseEnter={() => setPointed(true)} onMouseLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onClick={onSelect} />
    {(selected || pointed || focused) && <StageMark box={box} selected={selected} />}
    {!selected && (pointed || focused) && <StageTag box={box} bounds={bounds}>{name}</StageTag>}
    {selected && !editing && toolbar([
      ...(action ? [action] : []),
      ...(markup ? [{ label: '표시하고 다시 요청', disabled: markup.disabled, onClick: onOpenMarkup }] : []),
    ])}
    {markup && editor && <DesignMarkup gameId={markup.gameId} char={char} file={file} comparing={false}
      confirmsLaterSteps={markup.confirmsLaterSteps} onClose={onCloseMarkup} onSent={markup.onSent}
      stage={{ box, picture: stage.picture, attempt, open: editing, disabled: markup.disabled, name, render: (parts, request, busy) => editing && <>
        {parts?.drawing}
        {toolbar([...(action ? [{ ...action, disabled: action.disabled || busy }] : []), ...(parts?.tools ?? []), request])}
      </> }} />}
  </div>
}

export function CandidateReview({ view, pickStep, candidateView, repick, frozen, image, roomDoodle, onPick, onCompareMarkup, rejected = [], rejectedPick, onStage, stageMarkup }: CandidateProps) {
  const { overlay: candidateOverlay, openMarkup } = useCandidateOverlay(view, pickStep.attempt)
  const overlay = onStage ? candidateOverlay : undefined
  const warnings = sharedWarnings(view, [...pickStep.candidates, ...rejected])
  const cards = pickStep.candidates.map((file, i) => {
    const preview = view.previews[file] ?? null
    const number = i + 1
    const particle = [0, 3, 6].includes(number % 10) ? '으로' : '로'
    const name = candidateName(view, file, number)
    const proceed = `${name}${particle} ${repick.on ? '다시 ' : ''}진행`
    const action = pickStep.state === 'failed' || pickStep.waiting?.kind === 'pick' ? undefined
      : { label: '이걸로 진행', primary: true, disabled: frozen || !pickStep.canPick, onClick: () => onPick(file) }
    const content = <div key={file} className="mk-candidate">
      {image(file, name, 640, false, undefined, pickStep.state === 'failed', roomDoodle, undefined, overlay?.(file, name, action, undefined, stageMarkup))}
      <CandidateNote preview={preview} oneLine kind={view.job.kind} sharedWarnings={warnings} />
      <WallOutline file={preview?.wallOutline?.file} image={image} />
      {view.job.kind === 'wall' && preview?.ok === false && pickStep.canPick && <p className="mk-preview-problem">
        이 후보는 픽셀 변환(02)에서 실패합니다. {preview.wallOutline?.repairable
          ? '변환 뒤 표시된 조각을 손질할 수 있습니다.' : '다른 후보를 고르거나 디자인을 다시 요청하세요.'}
      </p>}
      {pickStep.state !== 'failed' && (pickStep.waiting?.kind === 'pick'
        ? pickStep.waiting.choice === file && <Badge text="고름" tier="done" />
        // A candidate is picked with one click or its number; the white button is the screen's own (Rules.dc.html).
        : <Button keycapAfter={String(number)} aria-label={`${proceed} (${number})`} disabled={frozen || !pickStep.canPick} onClick={() => onPick(file)}>
          {proceed}</Button>)}
      {overlay && stageMarkup && !stageMarkup.disabled &&
        <Button aria-label={`${name} 고칠 곳 표시`} onClick={() => openMarkup(file)}>고칠 곳 표시</Button>}
      {onCompareMarkup && <Button aria-label={`${name} 결과 위에 표시`} onClick={() => onCompareMarkup(file)}>결과 위에 표시</Button>}
      {repick.on && pickStep.waiting === null && file === repick.lastChoice && <span className="caption">지난번에 고른 후보</span>}
    </div>
    return { file, name, content }
  })
  const allCards = [...cards, ...rejected.map((file, i) =>
    rejectedTry(view, file, i + 1, image, warnings, roomDoodle, rejectedPick, overlay, pickStep.candidates.length))]
  return (
    <CandidateGrid view={view} candidateView={candidateView} cards={allCards} warnings={warnings}>
      <CandidateQualityDetails view={view} cards={allCards} />
      {pickStep.state === 'failed' && <p className="caption">{hasVisualExclusion(view, rejected)
        ? '후보별로 제외 이유와 검사 결과를 확인하세요.' : '실패한 후보입니다. 문제 위치와 검사 결과를 확인한 뒤 다시 요청하세요.'}</p>}
      {repick.on && pickStep.waiting === null && <p className="caption">이 디자인을 픽셀 그림으로 옮기지 못했습니다. 다른 후보를 고르면 픽셀 변환부터 다시 합니다. 지난 시도는 보관됩니다.</p>}
    </CandidateGrid>
  )
}

/** Use the attempt's file order and reserve both rows while a material's candidates are rechecked. */
export function MaterialCandidateReview({ view, pickStep, candidateView, files, frozen, image, onPick, canRecheck, rejectedPick }: Pick<CandidateProps,
  'view' | 'pickStep' | 'candidateView' | 'frozen' | 'image' | 'onPick' | 'rejectedPick'> & { files: readonly string[]; canRecheck: boolean }) {
  const { overlay } = useCandidateOverlay(view, pickStep.attempt)
  const retryInstruction = /(?:픽셀 )?칸이 또렷한 견본으로 다시 요청하세요\.$/
  const cards = files.map((file, i) => {
    const number = i + 1
    const name = candidateName(view, file, number)
    const proceed = `${name}${[0, 3, 6].includes(number % 10) ? '으로' : '로'} 진행`
    const preview = view.previews[file] ?? null
    const summary = previewSummary(preview)
    const passed = pickStep.state === 'needs_review' && pickStep.candidates.includes(file)
    const problems = [...(summary?.problems ?? []), ...(view.rejectedChecks?.[file] ?? []).map(check => check.detail)]
    const recheckHint = canRecheck && !passed && problems.some(problem => retryInstruction.test(problem))
      ? '다시 검사하거나 다시 요청할 수 있습니다.' : undefined
    const reasons = [...new Set(recheckHint ? problems.map(problem => problem.replace(retryInstruction, '').trimEnd()) : problems)]
    const result = passed ? '검사 통과' : problems.length || preview?.ok === false || preview?.fits === false ? '검사에 떨어짐'
      : preview ? '미리보기 통과 · 후보 선택 대기' : '검사 결과 없음'
    const { drawnSize, logicalSize } = preview ?? {}
    const reduction = passed && drawnSize && logicalSize && drawnSize.some((size, i) => size !== logicalSize[i])
      ? `${drawnSize.join('×')}칸으로 읽어 ${logicalSize.join('×')}칸으로 줄임` : undefined
    const reason = view.rejectedPickReasons?.[file]
    const rejectedSaved = rejectedPick?.step.waiting
    const rejectedChosen = rejectedSaved?.fromRejected && rejectedSaved.choice === file
    const useRejected = !passed && reason && rejectedPick && !rejectedChosen
      ? { label: '이대로 쓰기', disabled: rejectedPick.disabled || rejectedSaved != null, onClick: () => rejectedPick.onPick(file, name, reason) }
      : undefined
    const action = passed && pickStep.waiting?.kind !== 'pick'
      ? { label: '이걸로 진행', primary: true, disabled: frozen || !pickStep.canPick, onClick: () => onPick(file) }
      : useRejected
    const note = [recheckHint, result, reduction, ...reasons, summary?.line].filter(Boolean).join(' · ')
    return { file, content: <div key={file} className="mk-candidate">
      {image(file, name, 640, false, undefined, false, undefined, undefined, overlay(file, name, action, passed ? undefined : note))}
      <p className="caption mk-lines-2 mk-material-candidate-check" title={note}>{note}</p>
      <div className="mk-material-candidate-action">
        {passed && (pickStep.waiting?.kind === 'pick'
          ? pickStep.waiting.choice === file && <Badge text="고름" tier="done" />
          : <Button keycapAfter={String(number)} aria-label={`${proceed} (${number})`} disabled={frozen || !pickStep.canPick}
            onClick={() => onPick(file)}>{proceed}</Button>)}
        {rejectedChosen && <Badge text="고름" tier="done" />}
        {useRejected && <Button disabled={useRejected.disabled} onClick={useRejected.onClick}>{useRejected.label}</Button>}
      </div>
    </div> }
  })
  return <CandidateGrid view={view} candidateView={candidateView} cards={cards}>{null}</CandidateGrid>
}

function candidateName(view: MakerView, file: string, number: number): string {
  const label = `후보 ${number}`
  return view.designSources ? `${view.designSources[file] === 'agy' ? 'agy' : 'Codex'} ${label}` : label
}

function sharedWarnings(view: MakerView, files: readonly string[]): ReadonlySet<string> {
  if (files.length < 2) return new Set()
  const [first, ...rest] = files.map((file) => {
    const preview = view.previews[file] ?? null
    const quality = previewQuality(preview).filter((q) => q.warn).map((q) => q.text)
    // A passing preview can include a warning about the feet. Failed previews keep their reasons on their cards.
    const problems = preview?.ok && preview.fits ? previewSummary(preview)?.problems ?? [] : []
    return new Set([...quality, ...problems])
  })
  return new Set([...first].filter((text) => rest.every((warnings) => warnings.has(text))))
}

function CandidateGrid({ view, candidateView, cards, children, warnings }: {
  view: MakerView; candidateView?: CandidateProps['candidateView']; cards: CandidateCard[]; children: ReactNode
  warnings?: ReadonlySet<string>
}) {
  const row = (items: CandidateCard[], columns = items.length, notes?: ReactNode, key?: string) =>
    <div key={key} className="mk-candidates" data-layout="decision" data-count={items.length} data-view={candidateView}
      style={{ gridTemplateColumns: `repeat(${Math.max(1, columns)}, minmax(0, 1fr))` }}>
      {items.map(({ content }) => content)}
      {notes}
    </div>
  const { designSources } = view
  return <>
    {warnings && warnings.size > 0 && <div className="mk-candidate-warnings">
      {[...warnings].map((text) => <p key={text} className="mk-preview-problem">모든 후보 · {text}</p>)}
    </div>}
    {designSources ? <div className="mk-candidate-rows">
      {(['codex', 'agy'] as const).map((source) => {
        const group = cards.filter(({ file }) => (designSources[file] ?? 'codex') === source)
        return group.length > 0 && row(group, Math.min(group.length, 3), undefined, source)
      })}
      <div className="mk-candidate-notes">{children}</div>
    </div> : row(cards, cards.length, children)}
  </>
}

function CandidateQualityDetails({ view, cards }: { view: MakerView; cards: { file: string; name: string }[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const measurements = cards.flatMap(({ file, name }) => {
    const clusters = view.previews[file]?.clusters
    if (!clusters) return []
    const line = `외톨이 칸 ${(clusters.isolated * 100).toFixed(1)}% · 덩어리당 ${clusters.mean.toFixed(1)}칸`
    return [<li key={file}>{name} · {line}</li>]
  })
  if (!measurements.length) return null
  return <div className="caption">
    <Button variant="text" aria-label="후보 검사 자세히" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>자세히</Button>
    <dialog ref={dialog} role="dialog" className="mk-manage-dialog" aria-labelledby={title}>
      <h2 id={title}>후보 검사 자세히</h2>
      <ul>{measurements}</ul>
      <p>외톨이 칸이 8%를 넘으면 주의가 뜹니다. 불투명 칸이 400칸 이상이면 덩어리당 6칸 미만일 때도 주의가 뜹니다.</p>
      <form method="dialog"><Button type="submit">닫기</Button></form>
    </dialog>
  </div>
}

function hasVisualExclusion(view: MakerView, files: readonly string[]): boolean {
  return files.some(file => view.rejectedChecks?.[file]?.some(check => check.id === 'visualExclusion'))
}

export function RejectedDesigns({ view, attempt, files, image, roomDoodle, rejectedPick }: {
  view: MakerView; attempt: number; files: readonly string[]; image: ImageFn; roomDoodle?: ImageDoodle; rejectedPick?: RejectedPick
}) {
  const { overlay } = useCandidateOverlay(view, attempt)
  if (files.length === 0 && (view.designSheet || view.agyDesignSheet)) return <>
    {view.designSources ? <div className="mk-dual-sheets">
      {view.designSheet && image(view.designSheet, 'Codex 원본 시트', 640, false, undefined, false)}
      {view.agyDesignSheet && image(view.agyDesignSheet, 'agy 원본 시트', 640, false, undefined, false)}
    </div> : view.designSheet && image(view.designSheet, '자르기 전 원본 시트', 640, false, undefined, false)}
    <p className="caption">{view.designSources && !view.designSheet
      ? '자른 후보가 없어 agy 원본 시트만 보여 줍니다.'
      : view.designSources && !view.agyDesignSheet
        ? '자른 후보가 없어 Codex 원본 시트만 보여 줍니다.'
        : '자른 후보가 없어 원본 시트를 보여 줍니다.'}</p>
  </>
  const warnings = sharedWarnings(view, files)
  const cards = files.map((file, i) => rejectedTry(view, file, i + 1, image, warnings, roomDoodle, rejectedPick, overlay))
  return (
    <CandidateGrid view={view} cards={cards} warnings={warnings}>
      <CandidateQualityDetails view={view} cards={cards} />
      <p className="caption">{hasVisualExclusion(view, files) ? '후보별로 제외 이유와 검사 결과를 확인하세요.'
        : '검사에 떨어져 후보로 올라오지 않은 그림입니다. 이유를 보고 디자인을 다시 요청하세요.'}</p>
    </CandidateGrid>
  )
}

function rejectedTry(view: MakerView, file: string, number: number, image: ImageFn, warnings: ReadonlySet<string>, roomDoodle?: ImageDoodle, pick?: RejectedPick, overlay?: CandidateOverlay, accepted = 0) {
  const preview = view.previews[file] ?? null
  const checks = view.rejectedChecks?.[file] ?? []
  const exclusion = checks.find(check => check.id === 'visualExclusion')
  const visualOnly = exclusion && preview?.ok !== false && preview?.fits !== false && checks.every(check => check === exclusion || check.severity === 'warning')
  const unreadable = !exclusion && checks.length === 0 && preview?.ok !== false && preview?.fits !== false
  const reason = view.rejectedPickReasons?.[file]
  const candidateNumber = accepted + number
  const name = visualOnly || view.designSources ? candidateName(view, file, candidateNumber) : `떨어진 후보 ${number}`
  const saved = pick?.step.waiting
  const chosen = saved?.fromRejected && saved.choice === file
  const said = (id: string, detail: string): boolean => (preview?.checks ?? []).some((c) => !c.ok && c.id === id) || (preview?.problems ?? []).includes(detail)
  const action = visualOnly && reason && pick && !chosen
    ? { label: '이대로 쓰기', disabled: pick.disabled || saved != null, onClick: () => pick.onPick(file, name, reason) } : undefined
  const explanation = reason ?? [...new Set([...checks.map(check => check.detail), ...(previewSummary(preview)?.problems ?? [])])].join(' · ')
  const more = checks.filter((c) => !said(c.id, c.detail))
  const content = <div key={file} className="mk-candidate">
    {/* No alpha marks: a drawing model's semi-transparent edges cover the whole picture; the reason is the dry run's. */}
    {image(file, name, 640, false, undefined, false, roomDoodle?.doodle.view === 'quarter' ? roomDoodle : undefined, undefined,
      overlay?.(file, name, action, explanation || (unreadable ? '확인할 제외 기록 없음' : '검사에 떨어짐')))}
    <p className="mk-rejected-word">{visualOnly ? '그림 판단 제외' : unreadable ? '확인할 제외 기록 없음' : '검사에 떨어짐'}</p>
    {preview && <CandidateNote preview={preview} oneLine kind={view.job.kind} sharedWarnings={warnings} />}
    <WallOutline file={preview?.wallOutline?.file} image={image} />
    {more.map((c) => <p key={c.id} className="mk-preview-problem">{c.detail}</p>)}
    {checkIssues(more, view.job.kind)}
    {visualOnly && <div className="mk-rejected-action">
      {chosen ? <Badge text="고름" tier="done" /> : pick && reason
        ? <Button disabled={pick.disabled || saved != null} onClick={() => pick.onPick(file, name, reason)}>이대로 쓰기</Button> : null}
    </div>}
  </div>
  return { file, name, content }
}

function WallOutline({ file, image }: { file?: string; image: ImageFn }) {
  return file ? <details className="mk-wall-outline">
    <summary>윤곽이 다른 칸 보기</summary>
    {image(file, '분홍색으로 표시한 윤곽 차이', 360, false, 220, false)}
  </details> : null
}
