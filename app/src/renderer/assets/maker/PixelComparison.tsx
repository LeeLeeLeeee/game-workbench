import { useLayoutEffect, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import type { StepCheck } from '../../../shared/maker/files'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { Point } from '../../../shared/maker/projection'
import { Button } from '../../ui'
import { checkDetail, checkLabel, pixelScale } from './helpers'
import { boundsOf, type ComparisonImage, type Rect } from './comparisonImages'
import type { Backdrop } from './progress/MakerImage'
import { useStageCamera } from './stageCamera'
import { TouchPatchOverlay, type TouchView } from './TouchReview'

interface ComparisonProps {
  design: { source: ComparisonImage; image: ComparisonImage; silhouette: Rect } | null
  pixel: ComparisonImage
  base: ComparisonImage | null
  backdrop: Backdrop
  view: TouchView
  selection: { id?: string; regions: Rect[] } | null
  patches?: readonly Rect[] | null
}

export function PixelComparison({ design, pixel, base, backdrop, view, selection, patches = null }: ComparisonProps) {
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [split, setSplit] = useState(50)
  const [compareDesign, setCompareDesign] = useState(false)
  const [mode, setMode] = useState<'fit' | 'actual' | 'design'>('fit')
  useLayoutEffect(() => {
    if (stage === null) return
    const resize = () => setRoom({ width: stage.clientWidth, height: stage.clientHeight })
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])

  const source = mode === 'design' ? design?.source : undefined
  const compareWithDesign = design !== null && (base === null || compareDesign)
  const extent = source ?? boundsOf([pixel, ...(base ? [base] : []), ...(design ? [design.silhouette] : [])])
  const scale = mode === 'fit' ? pixelScale(extent.width, extent.height, Math.max(1, room.width - 32), Math.max(1, room.height - 32)) : 1
  const fit: Point = [extent.width * scale, extent.height * scale]
  const camera = useStageCamera(stage, fit, room, true, undefined, { scale, fixed: mode !== 'fit' })
  const zoom = scale * camera.zoom
  const origin: Point = [Math.round(camera.view.at[0]) - extent.x * zoom, Math.round(camera.view.at[1]) - extent.y * zoom]
  const { aim } = camera
  useLayoutEffect(() => aim(null), [aim, scale])
  const [focused, setFocused] = useState<ComparisonProps['selection']>(null)
  // A warning targets the hand-touched picture, including when the design source is open.
  useLayoutEffect(() => {
    if (selection === null || selection === focused || room.width === 0) return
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
    const leftEdge = 50 - 50 * target.width * next / room.width
    setSplit(Math.max(0, Math.min(35, Math.floor(leftEdge) - 1)))
    setFocused(selection)
  }, [selection, focused, mode, room.width, room.height, zoom, scale, camera.zoom, extent.x, extent.y, aim])

  const left = compareWithDesign ? design.image : pixel
  const right = base ?? pixel
  const leftLabel = compareWithDesign ? '고른 디자인' : '변환 결과'
  const rightLabel = base ? '손질한 픽셀 그림' : '변환 결과'
  const place = (rect: Rect): CSSProperties => ({
    left: origin[0] + rect.x * zoom, top: origin[1] + rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom
  })
  const setView = (next: typeof mode) => {
    setMode(next)
    aim(null)
  }
  const slide = (value: number) => setSplit(Math.max(0, Math.min(100, Math.round(value))))
  const dragSplit = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !stage) return
    const box = stage.getBoundingClientRect()
    slide(100 * (e.clientX - box.left) / box.width)
  }
  const keySplit = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      return
    }
    const value = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 0, End: 100 }[e.key]
    if (value === undefined) return
    e.preventDefault()
    slide(value)
  }

  return <figure className="mk-figure mk-split-comparison" role="group" aria-label="픽셀 그림 비교">
    <div className="mk-canvas-tools">
      {!source && base && design && <Button pressed={compareWithDesign} onClick={() => setCompareDesign(!compareDesign)}>고른 디자인과 비교</Button>}
      {!source && <Button pressed={mode === 'actual'} onClick={() => setView(mode === 'actual' ? 'fit' : 'actual')}>실제 크기 (1배)</Button>}
      {design && <Button pressed={!!source} onClick={() => setView(source ? 'fit' : 'design')}>디자인 원본 (1배)</Button>}
      <span className="caption mk-split-zoom">{Number(zoom.toFixed(2))}배</span>
    </div>
    <div ref={setStage} className="mk-img-stage mk-split-stage" data-backdrop={backdrop} data-view={view}
      onPointerDown={(e) => camera.startPan(e)} onPointerMove={camera.movePan} onPointerUp={camera.endPan}
      onPointerCancel={camera.endPan} onLostPointerCapture={camera.endPan} onDoubleClick={() => aim(null)}>
      {source ? <img src={source.src} alt="디자인 원본" style={place(source)} draggable={false} /> : <>
        <div className="mk-split-layer" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
          <img src={left.src} alt={leftLabel} style={place(left)} data-pixel={!compareWithDesign} draggable={false} />
        </div>
        <div className="mk-split-layer" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
          <img src={right.src} alt={rightLabel} style={place(right)} data-pixel="true" draggable={false} />
          {base && patches && <TouchPatchOverlay regions={patches} width={base.width} height={base.height}
            className="mk-split-patches" style={place(base)} />}
        </div>
        <span className="mk-split-label">{leftLabel}</span>
        <span className="mk-split-label mk-split-label-right">{rightLabel}</span>
        {patches === null && selection && <svg className="mk-split-marks" role="img" aria-label={selection.id?.startsWith('human-check/') ? '사람이 볼 위치' : '경고 위치'}>
          {selection.regions.map((region, index) => <rect key={`${region.x},${region.y},${index}`} x={origin[0] + region.x * zoom} y={origin[1] + region.y * zoom}
            width={region.width * zoom} height={region.height * zoom} />)}
        </svg>}
        <div className="mk-split-divider" data-actual={mode === 'actual' || undefined}
          role="slider" aria-label="비교 분할선" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={split} aria-valuetext={`${leftLabel} ${split}%`} tabIndex={0} style={{ left: `${split}%` }}
          onKeyDown={keySplit} onPointerDown={(e) => {
            if (e.button !== 0) return
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
          }} onPointerMove={dragSplit} onDoubleClick={(e) => e.stopPropagation()}>
          <span aria-hidden="true">‹ ›</span>
        </div>
      </>}
    </div>
  </figure>
}

export function PixelComparisonLoading({ backdrop }: { backdrop: Backdrop }) {
  return <figure className="mk-figure mk-split-comparison" role="group" aria-label="픽셀 그림 비교" aria-busy="true">
    <div className="mk-canvas-tools"><span role="status" className="caption">비교 그림을 읽고 있습니다.</span></div>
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
