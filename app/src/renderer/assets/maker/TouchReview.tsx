import { useState, type ReactNode } from 'react'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { TouchReview } from '../../../shared/types'
import { Button, FloatingPanel } from '../../ui'
import { comparisonLabel } from './helpers'

type ImageFn = (file: string, caption: string, box: number) => ReactNode

/** 픽셀 그림 보기: as drawn, its silhouette (against the backdrop) or its values in grey. */
export type TouchView = 'original' | 'silhouette' | 'gray'
export const TOUCH_VIEWS: readonly { id: TouchView; label: string }[] = [{ id: 'original', label: '원래' }, { id: 'silhouette', label: '실루엣' }, { id: 'gray', label: '흑백' }]

/**
 * 픽셀 그림 확정: the chosen design, 02's conversion and 04's touched picture side by side, each fitted and pixelated. `view`
 * turns the two pixel pictures into their silhouette or grey values (maker.css); the design stays as drawn.
 */
export function TouchCompare({ review, image, view, room }: { review: TouchReview; image: ImageFn; view: TouchView; room?: ReactNode }) {
  const shown: [string | null, string][] = [[review.design, '고른 디자인'], [review.pixel, '변환 결과'], [review.base, '손질한 픽셀 그림']]
  const compare = <div role="group" aria-label="픽셀 그림 비교" className="mk-touch-compare" data-view={view}>
    {shown.map(([file, caption]) => file !== null ? image(file, caption, 640) : <figure key={caption} className="mk-figure">
      <figcaption className="caption">{caption}</figcaption>
      <div className="mk-img-stage mk-image-fit"><span className="caption">그림이 아직 없습니다</span></div>
    </figure>)}
  </div>
  return room ? <>{room}<details className="mk-wall-pieces"><summary>디자인과 변환 결과 비교</summary>{compare}</details></> : compare
}

/**
 * Beside the comparison: how many cells were changed by hand and why, the details that must survive as a checklist (for
 * my own look, not saved), and 04's review sheets in a floating panel so the page stays one screen.
 */
export function TouchNotes({ review, image, kind }: { review: TouchReview; image: ImageFn; kind: ReadyAssetKind }) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set())
  const [sheets, setSheets] = useState(false)
  const { count, reasons } = review.patches
  return <section aria-label="손질 확인" className="mk-touch-notes">
    <p className="caption">{kind === 'wall' ? '조각 사이 돌 줄눈이 이어지나요? 윗면 색이 고른가요?' : '실루엣만으로 무엇인지 읽히나요? · 흑백에서 얼굴이 몸과 갈리나요? · 빛이 한쪽에서 오나요?'}</p>
    {review.sketchImage && <details className="mk-touch-sketch">
      <summary>내 그림</summary>
      <img className="mk-sketch-reference" src={review.sketchImage} alt="내 그림" />
    </details>}
    {count === 0 ? <p className="caption">손질 단계에서 고친 칸 없음</p> : <details className="mk-touch-patches">
      <summary>고친 칸 {count}개</summary>
      <ul>{reasons.map((r) => <li key={r.reason}>{r.reason} <span className="caption">· {r.count}칸</span></li>)}</ul>
    </details>}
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
    {review.comparisons.length > 0 && <Button pressed={sheets} onClick={() => setSheets(!sheets)}>비교 그림 {review.comparisons.length}장 {sheets ? '닫기' : '보기'}</Button>}
    {sheets && <FloatingPanel id="touch-comparisons" title="비교 그림" onClose={() => setSheets(false)}>
      <p className="caption">손질한 픽셀 그림을 같은 게임의 다른 에셋과 나란히 놓은 그림입니다.</p>
      <div className="mk-touch-sheets">{review.comparisons.map((file) => image(file, comparisonLabel(file), 440))}</div>
    </FloatingPanel>}
  </section>
}
