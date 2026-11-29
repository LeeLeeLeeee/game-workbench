import { useEffect, useMemo, useRef } from 'react'
import { partNames, type SideSkeleton } from '../../../shared/maker/projection'
import { REF_BACKGROUND, REF_COLORS, referencePixels, type ReferenceFigure } from '../../../shared/maker/stickFigure'
import { partLabel, pixelScale } from './helpers'

/** The ground line under the soles: shown here only, skeleton-ref.png has none (styles.css pearl). */
const GROUND = '#d4d4d5'

/** The reference picture from shared/maker (as skeleton-ref.png: white, grey flesh, dark bones, a blue weapon, red joints) at a whole-number scale. */
export function StickCanvas({ skeleton, box, label, reference, displayScale }: { skeleton: SideSkeleton; box: number; label: string; reference?: ReferenceFigure; displayScale?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const figure = useMemo(() => reference ?? referencePixels(skeleton), [skeleton, reference])
  const scale = displayScale ?? Math.max(1, Math.floor(pixelScale(figure.width, figure.height, box)))
  const width = figure.width * scale
  const height = figure.height * scale

  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    ctx.canvas.width = Math.round(width * dpr)
    ctx.canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = REF_BACKGROUND
    ctx.fillRect(0, 0, width, height)
    // The row under the soles, so the ground line reads without covering a pixel of the figure.
    if (!reference) {
      ctx.fillStyle = GROUND
      ctx.fillRect(0, (skeleton.groundY + 1) * scale, width, scale)
    }
    for (const p of figure.pixels) {
      ctx.fillStyle = REF_COLORS[p.tone]
      ctx.fillRect(p.x * scale, p.y * scale, scale, scale)
    }
  }, [figure, reference, skeleton.groundY, scale, width, height])

  return <canvas ref={ref} className="mk-stick" style={{ width, height }} role="img" aria-label={label} />
}

/** 캔버스, 바닥선, 키, 관절, 나눌 부위: what the skeleton fixes for the next steps. */
export function SkeletonFacts({ skeleton }: { skeleton: SideSkeleton }) {
  const parts = partNames(skeleton)
  return (
    <>
      <dl className="mk-facts">
        <div>
          <dt>캔버스</dt>
          <dd>
            {skeleton.canvas[0]}×{skeleton.canvas[1]}
          </dd>
        </div>
        <div>
          <dt>바닥선</dt>
          <dd>{skeleton.groundY}</dd>
        </div>
        <div>
          <dt>키</dt>
          <dd>{skeleton.height}px</dd>
        </div>
        <div>
          <dt>뼈</dt>
          <dd>{skeleton.bones.length}개</dd>
        </div>
      </dl>
      <div className="mk-parts">
        <span className="caption">나눌 부위 {parts.length}개</span>
        <p className="secondary">{parts.map(partLabel).join(' · ')}</p>
      </div>
    </>
  )
}
