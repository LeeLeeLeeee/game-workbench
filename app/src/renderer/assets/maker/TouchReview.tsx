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
  const { count, reasons } = review.patches
  const rankedReasons = [...reasons].sort((a, b) => b.count - a.count)
  const canMark = count > 0 && review.base !== null && onMarks !== undefined
  return <section aria-label="손질 확인" className="mk-touch-notes">
    {review.sketchImage && <details className="mk-touch-sketch">
      <summary>내 그림</summary>
      <img className="mk-sketch-reference" src={review.sketchImage} alt="내 그림" />
    </details>}
    <p className={count === 0 ? 'caption' : 'mk-touch-summary'}>
      고친 칸 {count.toLocaleString()}
    </p>
    {canMark && <div className="mk-touch-controls">
      <Button pressed={marks != null} onClick={() => onMarks(marks ? null : { reason: null })}>고친 칸 보기</Button>
      <span className="caption" role="status" title={marks?.reason ?? undefined}>{marks === null || marks === undefined ? '표시 꺼짐' : marks.reason ? shortReason(marks.reason) : '전체 표시'}</span>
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
      {reasons.length > 0 && <ul aria-label="손질 이유">{rankedReasons.map(({ reason, count }) => <li key={reason}><span className="mk-touch-summary">
        {canMark
          ? <button type="button" style={{ minHeight: 36 }} aria-pressed={marks?.reason === reason}
            onClick={() => onMarks(marks?.reason === reason ? { reason: null } : { reason })}>{reason}</button>
          : reason}<span className="caption">· {count}칸</span>
      </span></li>)}</ul>}
      {showDetails && review.comparisons.length > 0 && <div className="mk-touch-sheets">
        {review.comparisons.map((file) => image(file, comparisonLabel(file), 440))}
      </div>}
    </details>}
  </section>
}
