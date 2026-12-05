import { useState, type CSSProperties, type ReactNode } from 'react'
import type { TouchPatchRect, TouchReview } from '../../../shared/types'
import { Button } from '../../ui'
import { comparisonLabel } from './helpers'
import type { ImageFn } from './progress/MakerImage'

export function TouchPatchOverlay({ regions, width, height, className, style }: {
  regions: readonly TouchPatchRect[]; width: number; height: number; className: string; style?: CSSProperties
}) {
  const path = regions.map(({ x, y, width, height }) => `M${x} ${y}h${width}v${height}h-${width}z`).join('')
  return <svg className={className} role="img" aria-label="고친 칸 표시" style={style}
    viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
    <path d={path} fill="rgba(255, 0, 170, 0.82)" />
  </svg>
}

export interface TouchMarks {
  /** null selects all reasons; a null TouchMarks object turns the overlay off. */
  reason: string | null
}

/** 픽셀 그림 보기: as drawn, its silhouette (against the backdrop) or its values in grey. */
export type TouchView = 'original' | 'silhouette' | 'gray'
export const TOUCH_VIEWS: readonly { id: TouchView; label: string }[] = [{ id: 'original', label: '원래' }, { id: 'silhouette', label: '실루엣' }, { id: 'gray', label: '흑백' }]

/**
 * 픽셀 그림 확정: the chosen design, 02's conversion and 04's touched picture side by side, each fitted and pixelated. `view`
 * turns the two pixel pictures into their silhouette or grey values (maker.css); the design stays as drawn.
 */
export function TouchCompare({ review, image, view, onView, room, patches }: {
  review: TouchReview; image: ImageFn; view: TouchView; onView?: (view: TouchView) => void; room?: ReactNode; patches?: TouchPatchRect[]
}) {
  const shown: [string | null, string][] = [[review.design, '고른 디자인'], [review.pixel, '변환 결과'], [review.base, '손질한 픽셀 그림']]
  const compare = <div role="group" aria-label="픽셀 그림 비교" className="mk-touch-compare" data-view={view}>
    {shown.map(([file, caption], index) => file !== null
      ? index === 2 ? image(file, caption, 640, false, undefined, false, undefined, patches ?? null) : image(file, caption, 640) : <figure key={caption} className="mk-figure">
      <figcaption className="caption">{caption}</figcaption>
      <div className="mk-img-stage mk-image-fit"><span className="caption">그림이 아직 없습니다</span></div>
    </figure>)}
  </div>
  const views = onView && <div role="group" aria-label="픽셀 그림 보기" className="light-views">
    {TOUCH_VIEWS.map(({ id, label }) => <Button key={id} variant="segment" pressed={view === id} onClick={() => onView(id)}>{label}</Button>)}
  </div>
  return room ? <>{room}<details className="mk-wall-pieces"><summary>디자인과 변환 결과 비교</summary>{views}{compare}</details></>
    : <>{views}{compare}</>
}

function shortReason(reason: string): string {
  const colon = reason.indexOf(':')
  if (colon >= 0) return reason.slice(0, colon).trim() || reason
  const letters = [...reason]
  return letters.length > 12 ? `${letters.slice(0, 12).join('')}…` : reason
}

export function TouchNotes({ review, image, marks, onMarks, details }: {
  review: TouchReview; image: ImageFn; marks?: TouchMarks | null; onMarks?: (marks: TouchMarks | null) => void; details?: ReactNode
}) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set())
  const [showDetails, setShowDetails] = useState(false)
  const [showAllReasons, setShowAllReasons] = useState(false)
  const { count, reasons } = review.patches
  const rankedReasons = [...reasons].sort((a, b) => b.count - a.count)
  const visibleReasons = showAllReasons ? rankedReasons : rankedReasons.slice(0, 3)
  const rest = rankedReasons.length - 3
  const canMark = count > 0 && review.base !== null && onMarks !== undefined
  return <section aria-label="손질 확인" className="mk-touch-notes">
    {review.sketchImage && <details className="mk-touch-sketch">
      <summary>내 그림</summary>
      <img className="mk-sketch-reference" src={review.sketchImage} alt="내 그림" />
    </details>}
    {count === 0 ? <p className="caption">손질 단계에서 고친 칸 없음</p> : <p className="mk-touch-summary">
      {visibleReasons.map(({ reason, count }, index) => {
        const label = `${shortReason(reason)} ${count}칸`
        return <span key={reason}>{canMark
          ? <button type="button" aria-pressed={marks?.reason === reason} title={reason}
            onClick={() => onMarks(marks?.reason === reason ? { reason: null } : { reason })}>{label}</button>
          : label}{index < visibleReasons.length - 1 && ','}</span>
      })}
      {rest > 0 && <button type="button" aria-expanded={showAllReasons} onClick={() => setShowAllReasons(!showAllReasons)}>
        {showAllReasons ? '접기' : `외 ${rest}가지 · 모두 보기`}
      </button>}
    </p>}
    {canMark && <div className="mk-touch-controls">
      <Button pressed={marks != null} onClick={() => onMarks(marks ? null : { reason: null })}>고친 칸 보기</Button>
      <span className="caption" role="status" title={marks?.reason ?? undefined}>보는 중: {marks?.reason ? shortReason(marks.reason) : '전체'}</span>
    </div>}
    {review.mustKeep.length > 0 && <fieldset className="mk-keep">
      <legend>꼭 남길 디테일 ({checked.size}/{review.mustKeep.length})</legend>
      {review.mustKeep.map((detail) => <label key={detail}>
        <input type="checkbox" checked={checked.has(detail)} onChange={(e) => setChecked((now) => {
          const next = new Set(now)
          if (e.target.checked) next.add(detail)
          else next.delete(detail)
          return next
        })} />{detail}
      </label>)}
    </fieldset>}
    {(details || reasons.length > 0 || review.comparisons.length > 0) && <details className="mk-touch-patches"
      onToggle={(event) => setShowDetails(event.currentTarget.open)}>
      <summary>상세 보기</summary>
      {details}
      {reasons.length > 0 && <ul>{reasons.map((r) => <li key={r.reason}>{r.reason} <span className="caption">· {r.count}칸</span></li>)}</ul>}
      {showDetails && review.comparisons.length > 0 && <div className="mk-touch-sheets">
        {review.comparisons.map((file) => image(file, comparisonLabel(file), 440))}
      </div>}
    </details>}
  </section>
}
