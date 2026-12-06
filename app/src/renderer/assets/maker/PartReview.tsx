import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PartMoveBasis, PartMoveChange } from '../../../shared/contracts/maker'
import type { Point } from '../../../shared/maker/projection'
import { canPush, crumbOnTop, drawnBox, hiddenCells, lassoCells, partColour, partMoveSummary, partRing, readPartChecks, readPartRig, topLayer, type CrumbCluster, type JointCheck, type PartChecks, type PartRig, type SuspectCells } from './progress/partReview'
import { strokeCells } from '../../../shared/maker/review'
import { Button, Spinner } from '../../ui'
import { jointFinding, partLabel } from './helpers'
import { useStageCamera } from './stageCamera'

/** mask: 1 where the layer has a pixel. ring (outline) and hidden (hidden fill) are white-cell masks (null when empty). */
interface Layer { name: string; src: string; tint: string; mask: Uint8Array; ring: string | null; hidden: string | null }
/** owner: each cell's part as drawn (the front-most layer), null where the picture is empty. */
export interface PartReviewData { rig: PartRig; layers: Layer[]; checks: PartChecks; owner: (string | null)[]; basis: PartMoveBasis | null; moveProblem: string | null; canPrepare: boolean }

const LIT = '#ffd24d'
const SELECTED_CELL = '#27e3d2'
const COVERED_CELL = '#ff69bd'
const EXTRA_CELL = '#ff923e'
/** The outline of the part that suspect cells may belong to. */
const COUNTERPART = '#5fd4ff'

export function PartName({ name, read = false }: { name: string; read?: boolean }) {
  return <span className="mk-part-name">
    {read && <span className="secondary">부위</span>}
    <span className="mk-part-label">{partLabel(name)}</span><code>{name}</code>
  </span>
}

async function layerImage(gameId: string, char: string, folder: string, name: string, rig: PartRig): Promise<string | null> {
  const src = await window.wb.makerImage(gameId, char, `${folder}/layers/${name}.png`).catch(() => null)
  if (src !== null) return src
  const json: unknown = await window.wb.makerJson(gameId, char, `${folder}/parts/${name}.json`).catch(() => null)
  return partMapImage(json, rig)
}

function partMapImage(json: unknown, rig: PartRig): string | null {
  if (typeof json !== 'object' || json === null || !('at' in json) || !('rows' in json)) return null
  const { at, rows } = json
  if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => typeof n === 'number' && Number.isInteger(n)) || !Array.isArray(rows) || !rows.every((r) => typeof r === 'string')) return null
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = rig.canvas
  const ctx = canvas.getContext('2d')
  if (ctx === null) return null
  rows.forEach((row: string, y: number) => [...row].forEach((symbol, x) => {
    const colour = rig.symbols[symbol]
    if (colour === null || colour === undefined) return
    ctx.fillStyle = colour
    ctx.fillRect(at[0] + x, at[1] + y, 1, 1)
  }))
  return canvas.toDataURL()
}

function tinted(src: string, colour: string, canvasSize: Point): Promise<Pick<Layer, 'tint' | 'mask'> | null> {
  return new Promise((resolve) => {
    const bitmap = new Image()
    bitmap.onload = () => {
      if (bitmap.naturalWidth !== canvasSize[0] || bitmap.naturalHeight !== canvasSize[1]) { resolve(null); return }
      const canvas = document.createElement('canvas')
      ;[canvas.width, canvas.height] = canvasSize
      const ctx = canvas.getContext('2d')
      if (ctx === null) { resolve(null); return }
      ctx.drawImage(bitmap, 0, 0)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const mask = new Uint8Array(canvas.width * canvas.height).map((_, k) => pixels[k * 4 + 3] > 0 ? 1 : 0)
      ctx.globalCompositeOperation = 'source-atop'
      ctx.globalAlpha = 0.65
      ctx.fillStyle = colour
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      resolve({ tint: canvas.toDataURL(), mask })
    }
    bitmap.onerror = () => resolve(null)
    bitmap.src = src
  })
}

/** One colour on the set cells; null when none are set. */
function cellsImage(cells: Uint8Array, [w, h]: Point, colour: string): string | null {
  if (!cells.includes(1)) return null
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = [w, h]
  const ctx = canvas.getContext('2d')
  if (ctx === null) return null
  ctx.fillStyle = colour
  cells.forEach((set, k) => { if (set) ctx.fillRect(k % w, Math.floor(k / w), 1, 1) })
  return canvas.toDataURL()
}

export function usePartReview(gameId: string, char: string, version: string, folder: string, canvas: Point, enabled: boolean, reviewable: boolean, requireComplete: boolean) {
  const asset = JSON.stringify([gameId, char, folder, canvas])
  const [refresh, setRefresh] = useState(0)
  const identity = JSON.stringify([asset, version, enabled, reviewable, requireComplete, refresh])
  const [loaded, setLoaded] = useState<{ asset: string; identity: string; data: PartReviewData | null } | null>(null)
  const [w, h] = canvas
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const finish = (data: PartReviewData | null) => {
      if (alive) setLoaded({ asset, identity, data })
    }
    void (async () => {
      const snapshot = reviewable ? await window.wb.makerPartReview?.(gameId, char).catch(() => null) ?? null : null
      const [json, checks] = snapshot === null ? await Promise.all([
        window.wb.makerJson(gameId, char, `${folder}/rig.json`).catch(() => null),
        window.wb.makerJson(gameId, char, `${folder}/checks.json`).catch(() => null)
      ]) : [snapshot.rig, snapshot.checks]
      if (!alive) return
      const rig = readPartRig(json, [w, h])
      if (rig === null) return finish(null)
      const read = await Promise.all(rig.parts.map(async (part, i): Promise<Omit<Layer, 'ring' | 'hidden'> | null> => {
        const src = snapshot === null ? await layerImage(gameId, char, folder, part.name, rig) : partMapImage(snapshot.parts[part.name], rig)
        if (src === null) return null
        const tint = await tinted(src, partColour(i), rig.canvas)
        return tint === null ? null : { name: part.name, src, ...tint }
      }))
      if (!alive) return
      const drawn = read.filter((l): l is Omit<Layer, 'ring' | 'hidden'> => l !== null)
      const missingParts = drawn.length !== read.length
      if (requireComplete && missingParts) return finish(null)
      const hidden = hiddenCells(drawn.map((l) => l.mask))
      const layers = drawn.map((l, i): Layer => ({ ...l, ring: cellsImage(partRing(l.mask, ...rig.canvas), rig.canvas, '#fff'), hidden: cellsImage(hidden[i], rig.canvas, '#fff') }))
      const masks = drawn.map((l) => l.mask)
      const owner = Array.from({ length: rig.canvas[0] * rig.canvas[1] }, (_, k): string | null => drawn[topLayer(masks, k)]?.name ?? null)
      finish({ rig, layers, checks: readPartChecks(checks, rig), owner, basis: snapshot?.basis ?? null,
        moveProblem: missingParts ? '일부 부위 파일이 없어 칸을 옮길 수 없습니다.' : snapshot?.problem ?? null,
        canPrepare: !missingParts && snapshot?.canPrepare === true })
    })().catch(() => finish(null))
    return () => { alive = false }
  }, [gameId, char, folder, w, h, enabled, reviewable, requireComplete, asset, identity])
  const current = loaded?.identity === identity ? loaded : null
  // Keep the picture mounted while reading a new result for this asset. Only the current snapshot can be edited.
  const data = enabled ? current?.data ?? null : null
  const preview = enabled && loaded?.asset === asset ? loaded.data : null
  return { data, preview, loading: enabled && current === null, reload: () => setRefresh((n) => n + 1) }
}

interface PictureProps {
  data: PartReviewData
  /** 부위 색 (true) or 원래 색. */
  tint: boolean
  /** The hovered or pinned part, shown lit on the picture. */
  active: string | null
  /** A hovered suspect from 다른 부위의 픽셀이 섞였나요?: it lights the part its cells are in and the part they may belong to. */
  suspect: SuspectCells | null
  crumb?: CrumbCluster | null
  previewCells?: readonly Point[]
  backdrop: 'dark' | 'light'
  onHover: (name: string | null) => void
  onPin: (name: string | null) => void
  /**
   * 부위 고치기 (끌어서 밀기) while on: the picture stays on the part being widened (hovering changes nothing), a left drag
   * pushes its border into the neighbours, Alt + drag gives cells back and the right button pans.
   */
  edit?: PartEdit | null
  editable?: boolean
  /** 겹쳐 보기 (2026-11-23): only these parts are drawn (null = all); the pointer names the front-most part drawn. */
  shownParts?: ReadonlySet<string> | null
  /** 겹쳐 보기: each drawn part's hidden fill in pink, at its own place in the order (a part in front covers it). */
  fills?: boolean
}

/** 겹쳐 보기's colour for the cells a part fills where others hide it. */
const FILL = '#ff3fbf'

/** The cell under the pointer, the part drawn there (null on an empty cell) and whether Alt is held. */
interface PointerCell { cell: Point; name: string | null; alt: boolean }

/** A cell outside the widened part's reach. */
const FAR = '#ff6b6b'

/** The cells a drag from `from` to `to` crosses, each touching the one before on a side (a diagonal step goes round). */
function dragCells(from: Point, to: Point): Point[] {
  const out: Point[] = []
  for (const p of strokeCells(from, to)) {
    const last = out.at(-1)
    if (last !== undefined && last[0] !== p[0] && last[1] !== p[1]) out.push([p[0], last[1]])
    out.push(p)
  }
  return out
}

function cellSquares(cells: readonly Point[]): string {
  return cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('')
}

/** How many cells changed hands between two states of 부위 고치기. */
function changedCells(from: ReadonlyMap<string, string>, to: ReadonlyMap<string, string>): number {
  let n = 0
  for (const key of new Set([...from.keys(), ...to.keys()])) if (from.get(key) !== to.get(key)) n++
  return n
}

/**
 * The whole picture with one part lit (2026-11-18): the others dim, the lit part is drawn on top with its hidden fill
 * hatched, a yellow outline and its joint. A part shown alone lost where it sat on the body. Suspect cells (pink) show only
 * with the part they are in (lit) and, outlined in sky blue, the part they may belong to; always on, they explained nothing.
 * In 부위 고치기 the yellow outline follows the widened part's land as it grows, and the cell under the pointer shows what a
 * drag there would do.
 */
export function PartPicture({ data, tint, active, suspect, crumb, previewCells = [], backdrop, onHover, onPin, edit = null, editable = false, shownParts = null, fills = false }: PictureProps) {
  const { rig, layers, checks, owner } = data
  const drawn = shownParts === null ? layers : layers.filter((l) => shownParts.has(l.name))
  /** Each cell's front-most part among those drawn (the whole owner when all are). */
  const seen = useMemo(() => {
    if (shownParts === null) return owner
    const kept = layers.filter((l) => shownParts.has(l.name))
    const masks = kept.map((l) => l.mask)
    return owner.map((_, k) => kept[topLayer(masks, k)]?.name ?? null)
  }, [shownParts, layers, owner])
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [area, setArea] = useState<Point>([640, 340])
  /** The stage's inner box (padding included): where the camera places the picture. */
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [pointer, setPointer] = useState<PointerCell | null>(null)
  /** The drag under way (부위 고치기), for the count beside the pointer: the cells before it and whether it gives back. */
  const [dragging, setDragging] = useState<{ before: ReadonlyMap<string, string>; back: boolean } | null>(null)
  const [trace, setTrace] = useState<Point[]>([])
  const traceRef = useRef<Point[]>([])
  const picture = useRef<SVGSVGElement>(null)
  /** The drag's last cell (so a fast drag covers every crossed cell) and whether it gives back; null when no drag. */
  const drag = useRef<{ last: Point; back: boolean } | null>(null)
  const id = useId()
  const [w, h] = rig.canvas
  // 1× frames the cells the parts draw (all of them, so turning parts off in 겹쳐 보기 does not move the picture), not the
  // whole canvas, and fills the stage without rounding down to whole pixels; the rest of the canvas is a pan away.
  const [x0, y0, x1, y1] = useMemo(() => drawnBox(layers.map((l) => l.mask), w, h, 2) ?? [0, 0, w, h], [layers, w, h])
  const scale = Math.min(area[0] / (x1 - x0), area[1] / (y1 - y0))
  const { view, zoom, aim, startPan, movePan, endPan } = useStageCamera(stage, [w * scale, h * scale], room, true, [(x0 + x1) / 2 * scale, (y0 + y1) / 2 * scale])
  const shown = scale * zoom
  const zoomPercent = Math.round(shown * 100)
  const moves = edit?.cells ?? null
  const lasso = edit?.tool === 'lasso'
  const selection = lasso ? edit?.selection ?? null : null
  const receiving = edit?.receiving ?? ''
  const unavailable = edit?.busy || Boolean(edit?.problem)
  const target = lasso ? null : edit?.target ?? null
  const litName = crumb ? null : edit !== null ? target : suspect?.part ?? active
  const lit = shownParts === null ? layers.find((l) => l.name === litName) ?? null : null
  const suspects = crumb || edit !== null || shownParts !== null ? [] : suspect !== null ? [suspect] : checks.suspects.filter((s) => s.part === litName)
  const counterparts = layers.filter((l) => l !== lit && suspects.some((s) => s.suggestedPart === l.name))
  const pinkCells = suspects.reduce((n, s) => n + s.cells.length, 0)
  const pivot = rig.parts.find((p) => p.name === litName)?.pivot
  const label = tint ? '부위 색 지도' : '부위 원래 색'
  const colourOf = (part: string): string => partColour(Math.max(0, rig.parts.findIndex((p) => p.name === part)))
  /** 부위 고치기: the outline of the widened part's land now (its own cells and those it took). */
  const land = useMemo(() => {
    if (moves === null || target === null) return null
    const mask = new Uint8Array(w * h).map((_, k) => (moves.get(`${k % w},${Math.floor(k / w)}`) ?? owner[k]) === target ? 1 : 0)
    return cellsImage(partRing(mask, w, h), [w, h], '#fff')
  }, [moves, target, owner, w, h])
  /** One colour on a white-cell mask's cells. */
  const masked = (key: string, src: string, colour: string): ReactNode => <>
    <mask id={`${id}-${key}`} maskUnits="userSpaceOnUse" x={0} y={0} width={w} height={h}>
      <image href={src} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
    </mask>
    <rect data-outline={colour} width={w} height={h} fill={colour} mask={`url(#${id}-${key})`} />
  </>
  /** A part's outline in one colour: its white-cell ring as a mask over a filled rect. */
  const outline = (layer: Layer, colour: string): ReactNode => layer.ring && masked(`ring-${layer.name}`, layer.ring, colour)

  useEffect(() => {
    if (stage === null) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0 && entry.contentRect.height > 0) setArea([entry.contentRect.width, entry.contentRect.height])
      setRoom({ width: stage.clientWidth, height: stage.clientHeight })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])

  /** The canvas cell at this screen point (empty ones too), or null outside the picture. */
  const cellAt = (clientX: number, clientY: number, clamp = false): Point | null => {
    const box = picture.current?.getBoundingClientRect()
    if (box === undefined) return null
    const x = Math.floor((clientX - box.left) / box.width * w)
    const y = Math.floor((clientY - box.top) / box.height * h)
    if (clamp) return [Math.max(0, Math.min(w - 1, x)), Math.max(0, Math.min(h - 1, y))]
    return x < 0 || y < 0 || x >= w || y >= h ? null : [x, y]
  }
  const partAt = (clientX: number, clientY: number): string | null => {
    const at = cellAt(clientX, clientY)
    return at === null ? null : seen[at[1] * w + at[0]]
  }
  const dragTo = (e: { clientX: number; clientY: number; altKey: boolean }, start: boolean): void => {
    const at = cellAt(e.clientX, e.clientY)
    if (edit === null || at === null) return
    if (start || drag.current === null) {
      drag.current = { last: at, back: e.altKey }
      setDragging({ before: edit.cells, back: e.altKey })
    }
    const from = drag.current.last
    drag.current.last = at
    edit.onStroke(dragCells(from, at), drag.current.back, start)
  }
  const endDrag = (): boolean => {
    if (drag.current === null) return false
    drag.current = null
    setDragging(null)
    return true
  }

  const clearTrace = (): void => {
    traceRef.current = []
    setTrace([])
  }
  const track = (at: Point): void => {
    const last = traceRef.current.at(-1)
    if (last?.[0] === at[0] && last[1] === at[1]) return
    traceRef.current = [...traceRef.current, at]
    setTrace(traceRef.current)
  }
  const selected = selection?.cells ?? []
  const selectPainted = (cells: Point[]): void => {
    const painted = cells.filter(([x, y]) => owner[y * w + x] !== null)
    edit?.onSelect(painted.length > 0 ? { cells: painted, skipped: 0 } : null)
  }
  const crumbVisible = crumb ? crumb.cells.filter((cell) => crumbOnTop(crumb, cell, owner, w)) : []
  const crumbCovered = crumb ? crumb.cells.filter((cell) => !crumbOnTop(crumb, cell, owner, w)) : []
  const count = selected.filter(([x, y]) => {
    const key = `${x},${y}`
    const held = moves?.get(key) ?? owner[y * w + x]
    return held !== null && held !== receiving
  }).length
  const skipped = selected.length - count + (selection?.skipped ?? 0)
  const bounds = selected.reduce(([left, top, right, bottom], [x, y]) =>
    [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)], [w, h, 0, 0])
  const anchor = view.at[0] + (bounds[0] + bounds[2]) / 2 * shown
  const above = view.at[1] + bounds[1] * shown - 38
  const toolbarTop = Math.max(4, Math.min(room.height - 36, above >= 4 ? above : view.at[1] + bounds[3] * shown + 4))
  const hoveredName = lasso && pointer ? moves?.get(pointer.cell.join(',')) ?? pointer.name : null
  const arrow: Partial<Record<string, Point>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

  /** 부위 고치기: what a drag over the pointer's cell would do now, shown on that cell. */
  const preview = ((): { fill: string; stroke: string; dashed: boolean; text: string } | null => {
    if (edit === null || lasso || unavailable || pointer === null) return null
    const key = pointer.cell.join(',')
    const own = owner[pointer.cell[1] * w + pointer.cell[0]]
    const held = edit.cells.get(key) ?? own
    if (held === null || own === null) return null
    if (dragging?.back ?? pointer.alt) {
      return edit.cells.has(key) ? { fill: colourOf(own), stroke: '#fff', dashed: false, text: `${partLabel(own)}에게 돌려주기` }
        : { fill: 'none', stroke: '#fff', dashed: true, text: '옮긴 칸만 돌려줍니다' }
    }
    if (target === null) return { fill: 'none', stroke: '#fff', dashed: true, text: '넓힐 부위를 먼저 고르세요' }
    if (held === target) return { fill: 'none', stroke: LIT, dashed: false, text: `${partLabel(target)} 영역` }
    if (canPush(owner, w, h, edit.cells, target, pointer.cell)) return { fill: colourOf(target), stroke: '#fff', dashed: false, text: `${partLabel(held)} → ${partLabel(target)}` }
    return { fill: 'none', stroke: FAR, dashed: true, text: `${partLabel(target)}에 닿은 칸만 가져옵니다` }
  })()
  const moved = dragging !== null && moves !== null ? changedCells(dragging.before, moves) : 0
  const tipText = edit === null ? null
    : dragging !== null ? (dragging.back ? `돌려줌 ${moved}칸` : `${target === null ? '' : partLabel(target)} +${moved}칸`) : preview?.text
  const tip = pointer && tipText && <text className="mk-joint-name" x={Math.min(Math.max(pointer.cell[0] + 0.5, 4), w - 4)} y={pointer.cell[1] < 4 ? pointer.cell[1] + 4 : pointer.cell[1] - 1}
    textAnchor="middle" fontSize={13 / shown} strokeWidth={3 / shown} pointerEvents="none">{tipText}</text>
  const tipAt = pointer && pointer.name === litName ? pointer.cell : pivot

  // The wheel zooms around the pointer and a drag pans, as on 관절; a press let go without moving pins the part under it
  // (or lets go on an empty cell), and a double click fits the picture again. In 부위 고치기 the left drag pushes borders.
  return <figure className="mk-figure mk-part-picture" data-editable={editable}>
    <div ref={setStage} className="mk-img-stage" data-backdrop={backdrop} data-pan="true" data-editing={edit !== null}
      tabIndex={lasso ? 0 : undefined} aria-label={lasso ? '부위 올가미 무대' : undefined}
      onPointerDown={(e) => {
        if (!e.isPrimary) return
        if (e.target instanceof Element && e.target.closest('.mk-part-lasso-tools')) return
        if (edit === null) { startPan(e); return }
        if (e.button !== 0) { startPan(e, 2); return }
        if (unavailable) return
        e.currentTarget.setPointerCapture(e.pointerId)
        if (!lasso) { dragTo(e, true); return }
        const at = cellAt(e.clientX, e.clientY)
        if (at === null) return
        e.currentTarget.focus({ preventScroll: true })
        edit.onSelect(null)
        track(at)
      }}
      onPointerMove={(e) => {
        const at = cellAt(e.clientX, e.clientY)
        const name = at === null ? null : seen[at[1] * w + at[0]]
        setPointer(at === null ? null : { cell: at, name, alt: e.altKey })
        if (edit === null) onHover(name)
        if (lasso && traceRef.current.length > 0) {
          const clamped = cellAt(e.clientX, e.clientY, true)
          if (clamped) track(clamped)
        } else if (drag.current !== null) dragTo(e, false)
        else movePan(e)
      }}
      onPointerLeave={() => { setPointer(null); if (edit === null) onHover(null) }}
      onPointerCancel={() => { clearTrace(); endDrag(); endPan() }}
      onLostPointerCapture={() => { if (traceRef.current.length > 0) clearTrace() }}
      onPointerUp={(e) => {
        if (edit && lasso && traceRef.current.length > 0) {
          const at = cellAt(e.clientX, e.clientY, true)
          if (at) track(at)
          selectPainted(lassoCells(traceRef.current, w, h))
          clearTrace()
          return
        }
        if (endDrag()) return
        if (!endPan() && edit === null) onPin(partAt(e.clientX, e.clientY))
      }}
      onKeyDown={(e) => {
        if (!edit || !lasso) return
        if (e.target === e.currentTarget && e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          if (!unavailable && selection && receiving !== '' && count > 0) edit.onMoveSelection(receiving)
          return
        }
        if (unavailable) return
        if (e.key === 'Escape' && (selection || traceRef.current.length > 0)) {
          e.preventDefault()
          e.stopPropagation()
          clearTrace()
          edit.onSelect(null)
          return
        }
        if (e.target !== e.currentTarget || selection === null) return
        const direction = arrow[e.key]
        if (e.key === 'Delete') {
          e.preventDefault()
          e.stopPropagation()
          edit.onSelect(null)
        } else if (direction !== undefined) {
          e.preventDefault()
          e.stopPropagation()
          const step = e.shiftKey ? 10 : 1
          const dx = Math.max(-bounds[0], Math.min(w - bounds[2], direction[0] * step))
          const dy = Math.max(-bounds[1], Math.min(h - bounds[3], direction[1] * step))
          selectPainted(selected.map(([x, y]) => [x + dx, y + dy]))
        }
      }}
      onContextMenu={(e) => { if (edit !== null) e.preventDefault() }}
      onDoubleClick={(e) => { if (!(e.target instanceof Element && e.target.closest('.mk-part-lasso-tools'))) aim(null) }}>
      <span className="mk-zoom-badge" aria-label={`확대 ${zoomPercent}%`}>{zoomPercent}%</span>
      <svg ref={picture} role="img" aria-label={label} width={w * shown} height={h * shown} viewBox={`0 0 ${w} ${h}`}
        style={{ position: 'absolute', left: 0, top: 0, margin: 0, transform: `translate(${view.at[0]}px, ${view.at[1]}px)` }}>
        <defs>
          <pattern id={`${id}-hatch`} width={1.5 / zoom} height={1.5 / zoom} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={0.5 / zoom} height={1.5 / zoom} fill="#fff" />
          </pattern>
          {lit?.hidden && <mask id={`${id}-hidden`} maskUnits="userSpaceOnUse" x={0} y={0} width={w} height={h}>
            <image href={lit.hidden} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
          </mask>}
          {fills && drawn.map((l) => l.hidden && <mask key={l.name} id={`${id}-fill-${l.name}`} maskUnits="userSpaceOnUse" x={0} y={0} width={w} height={h}>
            <image href={l.hidden} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
          </mask>)}
        </defs>
        {drawn.map((l) => <g key={l.name}>
          <image data-part={l.name} href={tint ? l.tint : l.src} width={w} height={h}
            opacity={edit !== null ? (target !== null && l.name !== target ? 0.6 : 1) : lit !== null && lit !== l ? 0.25 : 1} style={{ imageRendering: 'pixelated' }} />
          {fills && l.hidden && <rect data-fill={l.name} width={w} height={h} fill={FILL} opacity={0.75} mask={`url(#${id}-fill-${l.name})`} pointerEvents="none" />}
        </g>)}
        {counterparts.map((l) => <g key={l.name} data-counterpart={l.name} pointerEvents="none">
          <image href={l.src} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
          {outline(l, COUNTERPART)}
        </g>)}
        {lit && edit === null && <g data-lit={lit.name} pointerEvents="none">
          <image href={lit.src} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
          {lit.hidden && <rect data-hidden-fill="" width={w} height={h} fill={`url(#${id}-hatch)`} mask={`url(#${id}-hidden)`} opacity={0.75} />}
          {outline(lit, LIT)}
        </g>}
        {suspects.flatMap((s, i) => s.cells.map(([x, y]) => <rect key={`${i}-${x}-${y}`} x={x} y={y} width={1} height={1} fill="#ff00c8" stroke="#fff" strokeWidth={0.15 / zoom} pointerEvents="none" />))}
        {/* Moved cells in their new part's colour (부위 색); on 원래 색 the land outline shows the widened part's, a thin outline the others'. */}
        {moves && [...moves].map(([key, part]) => {
          const [x, y] = key.split(',').map(Number)
          return <rect key={`move-${key}`} data-move={part} x={x} y={y} width={1} height={1} pointerEvents="none"
            fill={tint ? colourOf(part) : 'none'} fillOpacity={0.85} stroke={!tint && part !== target ? colourOf(part) : 'none'} strokeWidth={2 / shown} />
        })}
        {land && <g data-land={target} pointerEvents="none">{masked('land', land, LIT)}</g>}
        {lit && pivot && <circle cx={pivot[0] + 0.5} cy={pivot[1] + 0.5} r={0.9 / zoom} fill={LIT} stroke="#161622" strokeWidth={0.3 / zoom} pointerEvents="none" />}
        {preview && pointer && <rect data-preview="" x={pointer.cell[0]} y={pointer.cell[1]} width={1} height={1} pointerEvents="none"
          fill={preview.fill} fillOpacity={0.9} stroke={preview.stroke} strokeWidth={2 / shown} strokeDasharray={preview.dashed ? `${3 / shown} ${2 / shown}` : undefined} />}
        {tip}
        {lasso && hoveredName && pointer && trace.length === 0 && selected.length === 0 && <rect x={pointer.cell[0]} y={pointer.cell[1]}
          width={1} height={1} fill="#fff" fillOpacity={0.06} stroke="#fff" strokeOpacity={0.55} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {lasso && trace.length > 0 && <polygon points={trace.map(([x, y]) => `${x + 0.5},${y + 0.5}`).join(' ')}
          fill="#fff" fillOpacity={0.06} fillRule="evenodd" stroke="#fff" strokeOpacity={0.55} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {crumbVisible.length > 0 && <path d={cellSquares(crumbVisible)} fill={SELECTED_CELL} fillOpacity={0.85} pointerEvents="none" />}
        {crumbCovered.length > 0 && <path d={cellSquares(crumbCovered)} fill={COVERED_CELL} fillOpacity={0.85} pointerEvents="none" />}
        {previewCells.length > 0 && <path d={cellSquares(previewCells)} fill={EXTRA_CELL} fillOpacity={0.85} pointerEvents="none" />}
        {selected.length > 0 && <path d={cellSquares(selected)} fill={SELECTED_CELL} fillOpacity={0.85} pointerEvents="none" />}
      </svg>
      {edit === null && litName && tipAt && <span role="tooltip" className="mk-part-tip" style={{
        top: Math.max(4, Math.min(room.height - 28, view.at[1] + (tipAt[1] + 0.5) * shown - 30)),
        transform: `translateX(clamp(4px, calc(${view.at[0] + (tipAt[0] + 0.5) * shown}px - 50%), calc(${room.width - 4}px - 100%)))`
      }}><PartName name={litName} /></span>}
      {lasso && hoveredName && pointer && trace.length === 0 && selected.length === 0 && <span role="tooltip" className="mk-part-tip mk-part-lasso-tip" style={{
        top: Math.max(4, view.at[1] + pointer.cell[1] * shown - 28),
        transform: `translateX(clamp(4px, ${view.at[0] + pointer.cell[0] * shown}px, calc(${room.width - 4}px - 100%)))`
      }}>{partLabel(hoveredName)}</span>}
      {edit && selected.length > 0 && <div role="group" aria-label="고른 칸 옮기기" className="mk-part-lasso-tools" style={{
        top: toolbarTop, transform: `translateX(clamp(4px, calc(${anchor}px - 50%), calc(${room.width - 4}px - 100%)))`
      }}>
        <span>{count}칸 고름 · {skipped}칸 건너뜀</span>
        <select aria-label="보낼 부위" value={receiving} disabled={unavailable} onChange={(e) => edit.onReceive(e.target.value)}>
          <option value="">보낼 부위</option>
          {rig.parts.map((part) => <option key={part.name} value={part.name}>{partLabel(part.name)}</option>)}
        </select>
        <Button variant="primary" disabled={!receiving || count === 0 || unavailable} onClick={() => edit.onMoveSelection(receiving)}>옮기기</Button>
      </div>}
    </div>
    <figcaption className="caption">{lasso
      ? `${pointer ? `X ${pointer.cell[0]} · Y ${pointer.cell[1]}` : '칸을 둘러 고르세요'} · 방향키 1칸 · Shift 10칸 · Del/Esc 풀기`
      : edit !== null ? `${label} · ${target === null ? '넓힐 부위를 목록에서 고르세요' : `노란 테두리가 ${partLabel(target)} 영역`}. 왼쪽 버튼으로 끌면 맞닿은 이웃 칸을 가져오고, Alt(Option)를 누른 채 끌면 돌려줍니다. 오른쪽 버튼으로 끌면 그림이 움직입니다.`
      : <>{label}{lit && ` · ${partLabel(lit.name)}${lit.hidden ? ' · 빗금은 가려진 곳을 채운 칸' : ''}`}
        {pinkCells > 0 && ` · 분홍 ${pinkCells}칸은 하늘색 테두리 부위(${counterparts.map((l) => partLabel(l.name)).join(', ')}) 것일 수 있습니다`}
        {layers.length < rig.parts.length && ' · 일부 부위 그림이 없습니다'}</>}</figcaption>
  </figure>
}

/** 부위 고치기's commands above the picture (2026-11-18): the part being widened, the cells moved so far, undo and apply. */
export function PartEditBar({ edit }: { edit: PartEdit | null }) {
  const gained = new Map<string, number>()
  for (const part of edit?.cells.values() ?? []) gained.set(part, (gained.get(part) ?? 0) + 1)
  const locked = edit === null || edit.busy || Boolean(edit.problem)
  return <div className="mk-edit-bar" data-inactive={edit === null}>
    <div role="toolbar" aria-label="부위 고치기 도구" className="mk-canvas-tools">
      <Button variant="segment" pressed={edit?.tool === 'push'} disabled={locked} onClick={() => edit?.onTool('push')}>밀기</Button>
      <Button variant="segment" pressed={edit?.tool === 'lasso'} disabled={locked} onClick={() => edit?.onTool('lasso')}>올가미</Button>
      <Button disabled={!edit?.canUndo || locked} onClick={edit?.onUndo}>되돌리기</Button>
      <Button disabled={!edit?.cells.size || locked} onClick={edit?.onClear}>처음으로</Button>
      <Button variant="primary" disabled={!edit?.cells.size || locked} aria-busy={edit?.busy || undefined} onClick={edit?.onApply}>적용하기</Button>
      <Button disabled={edit === null || edit.busy} onClick={edit?.onStop}>그만두기</Button>
    </div>
    <p role="status" className="caption mk-view-purpose">{edit?.busy && <Spinner />}{edit?.problem || edit?.note || (gained.size === 0 ? '아직 옮긴 칸이 없습니다.'
      : `옮길 칸 ${[...gained].map(([part, n]) => `${partLabel(part)} +${n}`).join(' · ')}. 적용하기를 누르면 부위를 다시 자릅니다.`)}</p>
  </div>
}

interface ControlsProps {
  moveNote: string | null
  actionNote: string
  actionBusy: boolean
  onPrepare: (() => void) | null
  onEraseHidden: (() => void) | null
  preview: { erase: boolean; changes: readonly PartMoveChange[] } | null
  onConfirmMoves: (mode: 'selected' | 'together') => void
  changes?: Record<string, string>
  data: PartReviewData
  pinned: string | null
  onHover: (name: string | null) => void
  onPin: (name: string | null) => void
  /** Starts 부위 고치기 widening the pinned part; null when it cannot be done now. */
  onFixPart: ((name: string | null, tool?: PartTool) => void) | null
  onSuggest: ((suspect: SuspectCells) => void) | null
  /** A suspect item under the pointer (or its button focused) shows on the picture. */
  onSuspect: (suspect: SuspectCells | null) => void
  pickedCrumb: CrumbCluster | null
  onHoverCrumb: (crumb: CrumbCluster | null) => void
  onPickCrumb: (crumb: CrumbCluster) => void
  /** 부위 고치기 while on: the cells handed over so far and its commands (shown above the picture); null = off. */
  edit: PartEdit | null
}

/** 부위 고치기's state and commands, kept by the stage screen (Progress). */
export type PartTool = 'push' | 'lasso'
export interface PartSelection { cells: Point[]; skipped: number }

export interface PartEdit {
  /** Cells handed to other parts so far ("x,y" → part). */
  cells: ReadonlyMap<string, string>
  /** The part whose land a drag widens (the pinned one); null until one is picked. */
  target: string | null
  canUndo: boolean
  busy: boolean
  note: string
  problem: string | null
  tool: PartTool
  selection: PartSelection | null
  receiving: string
  onTool: (tool: PartTool) => void
  onSelect: (selection: PartSelection | null) => void
  onReceive: (part: string) => void
  onMoveSelection: (part: string) => void
  onUndo: () => void
  onClear: () => void
  onApply: () => void
  onStop: () => void
  /** A drag's cells in order, each touching the one before; `back` (Alt) gives cells back, `start` is the press. */
  onStroke: (cells: Point[], back: boolean, start: boolean) => void
}

/** PartReviewControls' how-to sentences, for the review screen's "?". */
export const PART_CONTROLS_HELP = {
  list: '마우스를 올리면 그림에서 그 부위가 밝게 보이고, 누르면 고정됩니다. 먼 쪽은 몸 뒤쪽, 가까운 쪽은 화면 쪽이며 목록은 뒤에서 앞으로 겹치는 순서입니다.',
  fix: '부위를 고른 뒤 그 부위에서 이웃 부위 쪽으로 끌면, 맞닿은 칸을 땅따먹기처럼 가져옵니다. 이어진 칸만 가져오므로 떨어진 조각이 생기지 않고, 적용하면 몇 초 안에 부위를 다시 자릅니다.',
  suspects: '항목에 마우스를 올리면 그림에 분홍 칸, 그 칸이 든 부위(노란 테두리), 칸이 속할 것 같은 부위(하늘색 테두리)가 보입니다. 그림자의 일부일 수도 있으니 그림을 보고 판단하세요.'
} as const

function PartMovePreview({ changes, actionBusy, onConfirmMoves, eraseButton, children }: {
  changes: readonly PartMoveChange[] | null
  actionBusy: boolean
  onConfirmMoves: ControlsProps['onConfirmMoves']
  eraseButton?: ReactNode
  children: ReactNode
}) {
  return <section aria-label={eraseButton ? '가려진 부스러기 지우기 미리 보기' : '함께 정리 미리 보기'}
    className={eraseButton ? 'mk-erase-preview' : 'mk-move-preview'}>
    {!eraseButton && <h3 className="h-card">함께 정리 미리 보기</h3>}
    <div className="mk-move-preview-body" aria-live="polite">
      <div>
        {changes ? <>
          <p className="caption">무대에서 주황으로 칠한 칸입니다.</p>
          <ul className="mk-quality-list">{partMoveSummary(changes, partLabel).map((line) => <li key={line}>{line}</li>)}</ul>
        </> : children}
      </div>
    </div>
    {changes ? <div className="mk-view-tabs">
      <Button variant="primary" disabled={actionBusy} onClick={() => onConfirmMoves('together')}>함께 적용</Button>
      <Button variant="ghost" disabled={actionBusy} onClick={() => onConfirmMoves('selected')}>고른 칸만 적용</Button>
    </div> : eraseButton}
  </section>
}

/** The parts list, 부위 고치기 and the suspect cells; their how-to sentences are in "?" (PART_CONTROLS_HELP). */
export function PartReviewControls({ changes, data, pinned, onHover, onPin, onFixPart, onSuggest, onSuspect, pickedCrumb, onHoverCrumb, onPickCrumb, edit, moveNote, actionNote, actionBusy, onPrepare, onEraseHidden, preview, onConfirmMoves }: ControlsProps) {
  const suspectCells = (name: string): number => data.checks.suspects.filter((s) => s.part === name).reduce((n, s) => n + s.cells.length, 0)
  const coveredCount = (crumb: CrumbCluster): number => crumb.cells.filter(([x, y]) => data.owner[y * data.rig.canvas[0] + x] === crumb.hidden).length
  const covered = pickedCrumb ? coveredCount(pickedCrumb) : 0
  const crumbs = data.checks.crumbs ?? []
  const moveChanges = preview && !preview.erase ? preview.changes : null
  const showErase = moveNote !== null && crumbs.some((crumb) => coveredCount(crumb) > 0)
  const crumbNote = pickedCrumb && (covered > 0
    ? `${partLabel(pickedCrumb.hidden)} 아래에 가려진 칸 ${covered}개를 겹쳐 보기에서 확인한 뒤 지울 수 있습니다.`
    : `무대에 ${pickedCrumb.cells.length}칸을 표시했습니다.`)
  return <div className="mk-part-controls">
    {moveNote !== null && !data.canPrepare && (crumbs.length > 0 || moveChanges !== null) && <PartMovePreview changes={moveChanges}
      actionBusy={actionBusy} onConfirmMoves={onConfirmMoves}>
      <p className="caption">적용하기를 누르면 함께 정리할 칸을 여기서 확인합니다.</p>
    </PartMovePreview>}
    {crumbs.length > 0 && <section aria-label="부스러기 고르기">
      <h3 className="h-card">부스러기</h3>
      <ul className="mk-quality-list">{crumbs.map((crumb) => {
        const label = partLabel(crumb.hidden)
        const endsInConsonant = /[가-힣]$/.test(label) && (label.charCodeAt(label.length - 1) - 0xac00) % 28 !== 0
        return <li key={crumb.hidden}>
          <Button variant="segment" pressed={pickedCrumb === crumb} disabled={actionBusy}
            onPointerEnter={() => onHoverCrumb(crumb)} onPointerLeave={() => onHoverCrumb(null)}
            onFocus={() => onHoverCrumb(crumb)} onBlur={() => onHoverCrumb(null)} onClick={() => onPickCrumb(crumb)}>
            {label}{endsInConsonant ? '을' : '를'} 숨기면 드러나는 {crumb.cells.length}칸
          </Button>
        </li>
      })}</ul>
      {showErase ? <PartMovePreview changes={preview?.erase ? preview.changes : null}
        actionBusy={actionBusy} onConfirmMoves={onConfirmMoves}
        eraseButton={<div className="mk-view-tabs">
          <Button disabled={onEraseHidden === null || covered === 0 || actionBusy}
            disabledReason={covered === 0 ? '가려진 부스러기가 있는 항목을 먼저 고르세요.' : edit?.cells.size ? '옮긴 칸을 먼저 적용하거나 지우세요.' : null}
            onClick={() => onEraseHidden?.()}>가려진 부스러기 지우기</Button>
        </div>}>
        <p className="caption">{crumbNote}</p>
      </PartMovePreview> : <p className="caption mk-crumb-note" role="status">{crumbNote}</p>}
    </section>}
    <section aria-label="부위 목록">
      <h3 className="h-card">부위 {data.rig.parts.length}개</h3>
      <ol className="mk-part-legend">{data.rig.parts.map((p, i) => {
        const suspects = suspectCells(p.name)
        // A layer with no cell at all lost them to a neighbour (often after 조각 합치기): it cannot be posed.
        const empty = data.layers.find((l) => l.name === p.name)?.mask.includes(1) === false
        return <li key={p.name}>
          <Button variant="segment" pressed={pinned === p.name} disabled={!data.layers.some((l) => l.name === p.name)}
            onPointerEnter={() => onHover(p.name)} onPointerLeave={() => onHover(null)} onFocus={() => onHover(p.name)} onBlur={() => onHover(null)}
            onClick={() => onPin(p.name)}>
            <span className="mk-part-swatch" style={{ background: partColour(i) }} aria-hidden="true" />{partLabel(p.name)}
            {changes?.[p.name] && <span className="mk-part-flag">{changes[p.name]}</span>}
            {empty && <span className="mk-part-flag">빈 부위</span>}
            {suspects > 0 && <span className="mk-part-flag">섞인 듯한 칸 {suspects}</span>}
          </Button>
        </li>
      })}</ol>
    </section>
    {/* Always there while fixes can be sent (2026-11-18 부위 고치기), so pinning does not change the column's height. */}
    {moveNote !== null && <section aria-label="부위 고치기">
      <h3 className="h-card">부위 고치기</h3>
      <div className="mk-view-tabs">
        {data.canPrepare
          ? <Button disabled={onPrepare === null || actionBusy} onClick={() => onPrepare?.()}>이 시도를 고칠 수 있게 준비</Button>
          : <>
            <Button disabled={onFixPart === null || pinned === null || edit !== null || actionBusy} disabledReason={moveNote || (pinned === null ? '목록이나 그림에서 부위를 먼저 누르세요' : null)}
              onClick={() => onFixPart?.(pinned)}>{pinned === null ? '부위 영역 넓히기' : `${partLabel(pinned)} 영역 넓히기`}</Button>
            <Button disabled={onFixPart === null || edit !== null || actionBusy} onClick={() => onFixPart?.(pinned, 'lasso')}>올가미로 고르기</Button>
          </>}
      </div>
      <p className="caption mk-part-move-note" aria-live="polite">{actionNote || moveNote}</p>
    </section>}
    <section aria-label="부위 배정 확인">
      <h3 className="h-card">다른 부위의 픽셀이 섞였나요?</h3>
      {!data.checks.hasSuspectCheck ? <p className="caption">섞인 칸을 찾는 검사를 아직 하지 않았습니다.</p> : data.checks.suspects.length === 0 ? <p className="caption">따로 살펴볼 픽셀이 없습니다.</p> : <ul className="mk-quality-list">{data.checks.suspects.map((s, i) => <li key={i} onPointerEnter={() => onSuspect(s)} onPointerLeave={() => onSuspect(null)}>
        <span className="caption">{partLabel(s.part)}에 있는 분홍 {s.cells.length}칸이 {partLabel(s.suggestedPart)}의 일부인지 확인하세요.</span>
        {onSuggest && <Button disabled={actionBusy} onFocus={() => onSuspect(s)} onBlur={() => onSuspect(null)} onClick={() => onSuggest(s)}>{partLabel(s.suggestedPart)} 부위로 고치기</Button>}
      </li>)}</ul>}
    </section>
  </div>
}

/** 겹쳐 보기's sides: a part named _near is on the viewer's side, _far behind the body, the rest is the body. */
type LayerSide = 'body' | 'near' | 'far'
const sideOf = (name: string): LayerSide => name.includes('_near') ? 'near' : name.includes('_far') ? 'far' : 'body'
const SIDE_LABEL: Record<LayerSide, string> = { body: '몸', near: '가까운 쪽', far: '먼 쪽' }

/**
 * 겹쳐 보기 (2026-11-23, 사용자 요청): every part with a check box. Checked parts are drawn in order (back to front), so
 * turning off a part in front shows what the parts behind it filled there; 채운 칸 표시 marks those filled cells in pink.
 */
export function PartLayerView({ data, backdrop, active, suspect, crumb, previewCells, onHover, onPin, shownInLayers, controlsBelow, tint, edit, editable }:
  Omit<PictureProps, 'shownParts' | 'fills'> & { shownInLayers: boolean; controlsBelow: boolean }) {
  const names = data.layers.map((l) => l.name)
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(names))
  const [fills, setFills] = useState(false)
  /** Cells each part shows with every part on, and the cells it fills where others hide it. */
  const counts = useMemo(() => new Map(data.layers.map((l) => {
    const visible = data.owner.reduce((n, o) => o === l.name ? n + 1 : n, 0)
    const all = l.mask.reduce((n, v) => n + v, 0)
    return [l.name, { visible, filled: all - visible }]
  })), [data])
  const sides = (['body', 'near', 'far'] as const).filter((s) => names.some((n) => sideOf(n) === s))
  const only = (keep: (name: string) => boolean): void => setShown(new Set(names.filter(keep)))
  const toggle = (name: string, on: boolean): void => setShown((was) => {
    const next = new Set(was)
    if (on) next.add(name)
    else next.delete(name)
    return next
  })
  const tools =
    <div role="toolbar" aria-label="겹쳐 볼 부위 고르기" className="mk-view-tabs">
      <Button onClick={() => only(() => true)}>모두 켜기</Button>
      <Button onClick={() => only(() => false)}>모두 끄기</Button>
      {sides.length > 1 && sides.map((s) => <Button key={s} onClick={() => only((n) => sideOf(n) === s)}>{SIDE_LABEL[s]}만</Button>)}
      {sides.includes('near') && <Button onClick={() => only((n) => sideOf(n) !== 'near')}>가까운 쪽 빼고</Button>}
      <label className="mk-check mk-layer-fill"><input type="checkbox" checked={fills} onChange={(e) => setFills(e.target.checked)} />채운 칸 표시</label>
    </div>
  return <div className="mk-layer-view" data-layers={shownInLayers}>
    {shownInLayers && !controlsBelow && tools}
    <PartPicture data={data} tint={tint} active={active} suspect={suspect} crumb={crumb} previewCells={previewCells} edit={edit} editable={editable}
      backdrop={backdrop} onHover={onHover} onPin={onPin} shownParts={shownInLayers ? shown : null} fills={shownInLayers && fills} />
    {shownInLayers && <div className="mk-layer-controls">
      {controlsBelow && tools}
      <p className="caption">켠 부위 {shown.size}개 / {names.length}개{fills && ' · 분홍은 가려진 곳에 채운 칸'} · 목록은 뒤에서 앞으로 겹치는 순서입니다.</p>
      <div className="mk-layer-groups">{sides.map((s) => <section key={s} aria-label={`${SIDE_LABEL[s]} 부위`}>
        <h4 className="caption">{SIDE_LABEL[s]}</h4>
        <ol className="mk-layer-list">{data.layers.map((l, i) => sideOf(l.name) !== s ? null : <li key={l.name}>
          <label className="mk-check">
            <input type="checkbox" checked={shown.has(l.name)} onChange={(e) => toggle(l.name, e.target.checked)} />
            <span className="mk-part-swatch" style={{ background: partColour(i) }} aria-hidden="true" />
            <span className="mk-layer-name">{partLabel(l.name)}</span>
            <span className="caption mk-layer-count">보이는 {counts.get(l.name)?.visible ?? 0} · 채운 {counts.get(l.name)?.filled ?? 0}</span>
          </label>
          <Button variant="text" onClick={() => only((n) => n === l.name)}>이것만</Button>
        </li>)}</ol>
      </section>)}</div>
    </div>}
  </div>
}

/** 자세히: the tool's rotation checks, for reference only (they never block a confirm since 2026-11-18). */
export function PartRotationNotes({ data, stand, joint, onJoint, image, folder, pixelHeight, skeletonHeight }: {
  data: PartReviewData; stand: string | null; joint: JointCheck | null; onJoint: (joint: JointCheck) => void
  image: (file: string, caption: string, box: number) => ReactNode; folder: string; pixelHeight?: number; skeletonHeight?: number
}) {
  const marked = data.checks.joints.filter((j) => j.severity !== 'pass')
  return <section aria-label="회전 점검" className="mk-part-rotation">
    <h3 className="h-card">회전 점검 (참고)</h3>
    <p className="caption">부위를 관절 중심으로 돌려 본 자동 점검입니다. 확정을 막지 않습니다.{pixelHeight !== undefined ? ` 변환한 그림의 키는 ${pixelHeight}px입니다.` : skeletonHeight !== undefined && ` 이 캐릭터의 뼈대 키는 ${skeletonHeight}px입니다.`}</p>
    {stand && image(stand, '기본 자세로 돌려 보기', 420)}
    {!data.checks.hasJointCheck ? <p className="caption">연결 검사 기록이 없습니다.</p> : marked.length === 0 ? <p className="caption">{data.checks.angle}°씩 돌려 봤을 때 벌어지거나 떨어지는 연결이 없습니다.</p> : <>
      <div role="group" aria-label="돌려 본 연결" className="mk-view-tabs">
        {marked.map((j) => <Button key={j.joint} variant="segment" pressed={joint?.joint === j.joint} onClick={() => onJoint(j)}>{partLabel(j.part)} ↔ {partLabel(j.parent)}</Button>)}
      </div>
      {joint && <>
        {image(`${folder}/review/motion-${joint.joint}.png`, `${partLabel(joint.part)} 연결 확인`, 420)}
        <p className="caption">{jointFinding(joint)} 왼쪽부터 원래, −{data.checks.angle}°, +{data.checks.angle}°이며 분홍색은 비게 된 칸, 빨간색은 떨어진 칸입니다.</p>
      </>}
    </>}
  </section>
}
