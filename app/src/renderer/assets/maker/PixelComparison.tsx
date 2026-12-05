import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import type { StepCheck } from '../../../shared/maker/files'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { Point } from '../../../shared/maker/projection'
import { Button } from '../../ui'
import { StageMark, StageTag } from '../../ui/StageOverlay'
import { checkDetail, checkLabel, pixelScale } from './helpers'
import { boundsOf, type ComparisonImage, type Rect } from './comparisonImages'
import type { Backdrop } from './progress/MakerImage'
import { useStageCamera } from './stageCamera'
import { TOUCH_VIEWS, TouchPatchOverlay, type TouchView } from './TouchReview'
import './pixel-joint-review.css'

interface ComparisonProps {
  design: { image: ComparisonImage; silhouette: Rect } | null
  designSource: ComparisonImage | null
  pixel: ComparisonImage | null
  picture: ComparisonImage
  touched: boolean
  backdrop: Backdrop
  view: TouchView
  onView: (view: TouchView) => void
  selection: { id?: string; regions: Rect[] } | null
  patches?: readonly Rect[] | null
}

function cellColor(image: ComparisonImage, x: number, y: number): string | null {
  if (image.pixels === null || x < 0 || y < 0 || x >= image.width || y >= image.height) return null
  const at = 4 * (y * image.width + x)
  const [r, g, b, a] = image.pixels.subarray(at, at + 4)
  if (a === 0) return '투명'
  const hex = [r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('').toUpperCase()
  return a === 255 ? `#${hex}` : `#${hex} · 불투명도 ${Math.round(a * 100 / 255)}%`
}

export function PixelComparison({ design, designSource, pixel, picture, touched, backdrop, view, onView, selection, patches = null }: ComparisonProps) {
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [split, setSplit] = useState(50)
  const [compare, setCompare] = useState<'pixel' | 'design' | null>(null)
  const [mode, setMode] = useState<'fit' | 'actual' | 'design'>('fit')
  const [pointer, setPointer] = useState<Point | null>(null)
  const dividerDrag = useRef<{ id: number; before: number } | null>(null)
  useLayoutEffect(() => {
    if (stage === null) return
    const resize = () => setRoom({ width: stage.clientWidth, height: stage.clientHeight })
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])

  const source = mode === 'design' ? designSource : null
  const left = compare === 'design' ? design?.image : compare === 'pixel' ? pixel : null
  const extent = source ?? (left ? boundsOf([picture, compare === 'design' ? design?.silhouette ?? left : left]) : picture)
  const scale = mode === 'fit' ? pixelScale(extent.width, extent.height, Math.max(1, room.width - 32), Math.max(1, room.height - 32)) : 1
  const fit: Point = [extent.width * scale, extent.height * scale]
  const camera = useStageCamera(stage, fit, room, true, undefined, { scale, fixed: mode !== 'fit' })
  const zoom = scale * camera.zoom
  const origin: Point = [Math.round(camera.view.at[0]) - extent.x * zoom, Math.round(camera.view.at[1]) - extent.y * zoom]
  const { aim } = camera
  useLayoutEffect(() => aim(null), [aim, scale])
  const [focused, setFocused] = useState<ComparisonProps['selection']>(null)
  // A warning targets the picture under review, including when the design source is open.
  useLayoutEffect(() => {
    if (selection === focused || room.width === 0) return
    if (selection === null) {
      setFocused(null)
      return
    }
    if (mode === 'design') {
      setMode('fit')
      return
    }
    const target = boundsOf(selection.regions)
    const magnification = target.width * zoom > room.width || target.height * zoom > room.height ? 1 : camera.zoom
    const next = scale * magnification
    aim({ zoom: magnification, at: [
      room.width / 2 - (target.x + target.width / 2 - extent.x) * next,
      room.height / 2 - (target.y + target.height / 2 - extent.y) * next
    ] })
    if (left) {
      const leftEdge = 50 - 50 * target.width * next / room.width
      setSplit(Math.max(0, Math.min(35, Math.floor(leftEdge) - 1)))
    }
    setFocused(selection)
  }, [selection, focused, mode, room.width, room.height, zoom, scale, camera.zoom, extent.x, extent.y, aim, left])

  const leftLabel = compare === 'design' ? '고른 디자인' : '변환 결과'
  const rightLabel = touched ? '손질한 픽셀 그림' : '변환 결과'
  const defaultCompare = touched && pixel ? 'pixel' : design ? 'design' : null
  const sample = source || pointer === null ? null : left && pointer[0] < room.width * split / 100 ? left : picture
  const cell = sample && pointer && sample.pixels ? {
    x: Math.floor((pointer[0] - origin[0]) / zoom - sample.x),
    y: Math.floor((pointer[1] - origin[1]) / zoom - sample.y)
  } : null
  const color = sample && cell ? cellColor(sample, cell.x, cell.y) : null
  const stageBox = (rect: Rect) => ({
    x: origin[0] + rect.x * zoom, y: origin[1] + rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom
  })
  const place = (rect: Rect): CSSProperties => {
    const box = stageBox(rect)
    return { left: box.x, top: box.y, width: box.width, height: box.height }
  }
  const setView = (next: typeof mode) => {
    setMode(next)
    setPointer(null)
    aim(null)
  }
  const setComparison = (next: typeof compare) => {
    setCompare(next)
    setFocused(null)
    setView(mode === 'actual' ? 'actual' : 'fit')
  }
  const slide = (value: number) => setSplit(Math.max(0, Math.min(100, Math.round(value))))
  const dragSplit = (e: PointerEvent<HTMLDivElement>) => {
    if (dividerDrag.current?.id !== e.pointerId || !stage) return
    const box = stage.getBoundingClientRect()
    slide(100 * (e.clientX - box.left) / box.width)
  }
  const cancelSplit = (divider: HTMLDivElement, pointerId: number) => {
    const drag = dividerDrag.current
    if (drag?.id !== pointerId) return
    dividerDrag.current = null
    setSplit(drag.before)
    if (divider.hasPointerCapture(pointerId)) divider.releasePointerCapture(pointerId)
  }
  const keySplit = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && dividerDrag.current) {
      e.stopPropagation()
      cancelSplit(e.currentTarget, dividerDrag.current.id)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      return
    }
    const value = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 0, End: 100 }[e.key]
    if (value === undefined) return
    e.preventDefault()
    slide(value)
  }

  return <figure className="mk-figure mk-split-comparison" role="group" aria-label="픽셀 그림 보기">
    <div className="mk-canvas-tools" role="group" aria-label="픽셀 그림 보기 전환">
      {TOUCH_VIEWS.map(({ id, label }) => <Button key={id} variant="segment" pressed={!source && view === id}
        onClick={() => { if (source) setView('fit'); onView(id) }}>{label}</Button>)}
      {defaultCompare && <Button variant="segment" pressed={!source && compare === defaultCompare}
        onClick={() => setComparison(!source && compare === defaultCompare ? null : defaultCompare)}>
        {defaultCompare === 'pixel' && design ? '변환 결과와 비교' : '비교'}
      </Button>}
      {touched && pixel && design && <Button pressed={!source && compare === 'design'}
        onClick={() => setComparison(!source && compare === 'design' ? null : 'design')}>고른 디자인과 비교</Button>}
      <Button pressed={mode === 'actual'} onClick={() => setView(mode === 'actual' ? 'fit' : 'actual')}>실제 크기 (1배)</Button>
      {designSource && <Button pressed={!!source} onClick={() => setView(source ? 'fit' : 'design')}>디자인 원본 (1배)</Button>}
      <span className="caption mk-split-zoom">{Number(zoom.toFixed(2))}배</span>
    </div>
    <div ref={setStage} className="mk-img-stage mk-split-stage" data-backdrop={backdrop} data-view={view}
      tabIndex={0} aria-label={source ? '디자인 원본' : rightLabel}
      onPointerDown={(e) => {
        if (e.button === 0) e.currentTarget.focus({ preventScroll: true })
        setPointer(null)
        camera.startPan(e)
      }} onPointerMove={(e) => {
        camera.movePan(e)
        if (e.buttons !== 0 || e.pointerType === 'touch') return
        const box = e.currentTarget.getBoundingClientRect()
        setPointer([e.clientX - box.left, e.clientY - box.top])
      }} onPointerLeave={() => setPointer(null)} onPointerUp={camera.endPan}
      onPointerCancel={camera.cancelPan} onLostPointerCapture={camera.cancelPan}
      onKeyDown={(e) => { if (e.key === 'Escape' && camera.cancelPan()) e.stopPropagation() }}
      onDoubleClick={() => aim(null)}>
      {source ? <img src={source.src} alt="디자인 원본" style={place(source)} draggable={false} /> : <>
        {left && <div className="mk-split-layer" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
          <img src={left.src} alt={leftLabel} style={place(left)} data-pixel={compare === 'pixel'} draggable={false} />
        </div>}
        <div className="mk-split-layer" style={left ? { clipPath: `inset(0 0 0 ${split}%)` } : undefined}>
          <img src={picture.src} alt={rightLabel} style={place(picture)} data-pixel="true" draggable={false} />
          {touched && patches && <TouchPatchOverlay regions={patches} width={picture.width} height={picture.height}
            className="mk-split-patches" style={place(picture)} />}
        </div>
        {patches === null && selection && <div role="img" aria-label={selection.id?.startsWith('human-check/') ? '사람이 볼 위치' : '경고 위치'}>
          {selection.regions.map((region, index) => <StageMark key={`${region.x},${region.y},${index}`} box={stageBox(region)} selected />)}
        </div>}
        {left && <>
          <span className="mk-split-label">{leftLabel}</span>
          <span className="mk-split-label mk-split-label-right">{rightLabel}</span>
          <div className="mk-split-divider" data-actual={mode === 'actual' || undefined}
            role="slider" aria-label="비교 분할선" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={split} aria-valuetext={`${leftLabel} ${split}%`} tabIndex={0} style={{ left: `${split}%` }}
            onKeyDown={keySplit} onPointerDown={(e) => {
              e.stopPropagation()
              if (e.button !== 0 || dividerDrag.current) return
              setPointer(null)
              dividerDrag.current = { id: e.pointerId, before: split }
              e.currentTarget.focus({ preventScroll: true })
              e.currentTarget.setPointerCapture(e.pointerId)
            }} onPointerMove={dragSplit} onPointerUp={(e) => {
              if (dividerDrag.current?.id === e.pointerId) dividerDrag.current = null
            }} onPointerCancel={(e) => cancelSplit(e.currentTarget, e.pointerId)}
            onLostPointerCapture={(e) => cancelSplit(e.currentTarget, e.pointerId)}
            onDoubleClick={(e) => e.stopPropagation()}>
            <span aria-hidden="true">‹ ›</span>
          </div>
        </>}
        {cell && color && sample && pointer && <>
          <StageMark box={stageBox({ x: cell.x + sample.x, y: cell.y + sample.y, width: 1, height: 1 })} />
          <StageTag bounds={room} box={{ x: pointer[0] + 8, y: pointer[1], width: 0, height: 0 }}>
            {cell.x}, {cell.y} · {color}
          </StageTag>
        </>}
      </>}
      <div className="mk-pixel-preview">
        <span>실제 크기 (1배)</span>
        <img src={picture.src} alt={rightLabel} width={picture.width} height={picture.height} draggable={false} />
      </div>
    </div>
  </figure>
}

export function PixelComparisonLoading({ backdrop }: { backdrop: Backdrop }) {
  return <figure className="mk-figure mk-split-comparison" role="group" aria-label="픽셀 그림 보기" aria-busy="true">
    <div className="mk-canvas-tools"><span role="status" className="caption">픽셀 그림을 불러오고 있습니다.</span></div>
    <div className="mk-img-stage mk-split-stage" data-backdrop={backdrop} />
  </figure>
}

function warningMarkCount(check: StepCheck, shown: number): string | null {
  if (shown === 0) return null
  const unit = check.id === 'outlineClumps' ? '곳' : '칸'
  // Old outlines and stray checks already have their total in the saved sentence.
  const savedTotal = check.id === 'outlineClumps' ? /외곽선 (?:덩어리|뭉침) (\d+)곳/.exec(check.detail)?.[1]
    : check.id === 'strayPixels' ? /둘레 8칸과 색이 다른 칸 (\d+)개/.exec(check.detail)?.[1] : undefined
  const total = check.cellCount ?? (savedTotal === undefined ? undefined : Number(savedTotal))
  if (total === undefined) return `${shown}${unit} 표시`
  if (total <= shown) return null
  return `${total}${unit === '곳' ? '곳' : '개'} 중 ${shown}${unit} 표시`
}

export function PixelWarnings({ flags, kind, loading, selected, onSelect }: {
  flags: { check: StepCheck; regions: Rect[] }[]
  kind: ReadyAssetKind
  loading: boolean
  selected: string | undefined
  onSelect: (id: string, regions: Rect[]) => void
}) {
  return <section aria-label="자동 검사 주의">
    <h3 className="caption mk-split-warnings-title">자동 검사 주의</h3>
    <ul className="mk-split-warnings">
      {flags.map(({ check, regions }) => {
        const label = checkLabel(check.id, kind)
        const pending = loading && !!check.cells?.length
        const count = warningMarkCount(check, regions.length)
        return <li key={check.id}>
          <div className={check.cells?.length ? 'mk-split-warning-location' : undefined}>
            {regions.length > 0
              ? <>
                <Button pressed={check.id === selected} onClick={() => onSelect(check.id, regions)}>{label} 위치 보기</Button>
                {count && <span className="caption">{count}</span>}
              </>
              : <div>{label}{!pending && <> <span className="caption">· 그림 위치 없음</span></>}</div>}
          </div>
          <p className="caption">{checkDetail(check)}</p>
        </li>
      })}
    </ul>
  </section>
}
