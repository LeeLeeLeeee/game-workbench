import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { AssetPresentation, MotionView, PixelPos } from '../../shared/types'
import { ASSET_KINDS, type ReadyAssetKind } from '../../shared/maker/kinds'
import { mapCellPosition, mapTileHeight, type MapSettings } from '../../shared/maker/map'
import { Button } from '../ui'

/**
 * A static asset (소품, 재질, 타일셋, 방) on the registered-asset screen (Asset-Static.dc.html): the whole image, no frames.
 * The toggles sit in the 보기 줄, the numbers in the 읽는 줄 and a map's props in the side panel.
 */
/** The toggles the 보기 줄 changes, kept across the asset's images. */
export interface StaticState {
  actual: boolean; setActual: (on: boolean) => void
  guides: boolean; setGuides: (on: boolean) => void
  repeat: boolean; setRepeat: (on: boolean) => void
  variant: number; setVariant: (index: number) => void
  /** The scale the stage last drew at (the 보기 줄 says it). */
  scale: number; setScale: (scale: number) => void
}

export type StaticView = StaticState & { kind: ReadyAssetKind; motion: MotionView; presentation?: AssetPresentation }

export function useStaticState(): StaticState {
  const [actual, setActual] = useState(false)
  const [guides, setGuides] = useState(true)
  const [repeat, setRepeat] = useState(true)
  const [variant, setVariant] = useState(0)
  const [scale, setScale] = useState(1)
  return { actual, setActual, guides, setGuides, repeat, setRepeat, variant, setVariant, scale, setScale }
}

/** The words for a known image file of a non-character asset (`tiles`, `lower` are file names); others keep their name. */
export function staticFileLabel(kind: ReadyAssetKind, name: string): string {
  if (name === 'tiles') return kind === 'material' ? '재질 그림' : '타일 시트'
  if (name === 'lower') return '아래 바탕'
  if (name === 'map-preview') return '배치 초안'
  // aixel names the files after its own id, which says nothing to a person.
  const made = /^aixel_[a-z0-9]{26}(.*)$/.exec(name)
  if (made) return made[1] === '.poses' ? '쥔 자세들' : made[1] === '.animation' ? '움직임 컷들' : `그림${made[1].replace(/^[._-]/, ' ')}`
  return name
}

/** What the presentation file says about this image (each null unless it is that kind's main image). */
function parts(view: StaticView) {
  const { presentation, motion } = view
  return {
    material: presentation?.kind === 'material' && motion.name === 'tiles' ? presentation.data : null,
    tileset: presentation?.kind === 'tileset' && motion.name === 'tiles' ? presentation.data : null,
    map: presentation?.kind === 'map' && motion.name === 'map-preview' ? presentation.data : null,
    prop: presentation?.kind === 'prop' ? presentation.data : null
  }
}

export function StaticViewBar({ view }: { view: StaticView }) {
  const { material, tileset, map, prop } = parts(view)
  const label = ASSET_KINDS.find((entry) => entry.id === view.kind)?.label ?? view.kind
  const selected = material ? Math.min(view.variant, material.variants - 1) : 0
  return <>
    <b className="view-title">{map ? '배치 초안' : `${label} · ${staticFileLabel(view.kind, view.motion.name)}`}</b>
    <span className="view-gap" />
    <div role="group" aria-label="보기" className="view-seg">
      <Button variant="segment" pressed={view.actual} onClick={() => view.setActual(!view.actual)}>실제 크기</Button>
      {material && <><Button variant="segment" pressed={view.repeat} onClick={() => view.setRepeat(!view.repeat)}>반복 보기</Button>
        {Array.from({ length: material.variants }, (_, i) => <Button key={i} variant="segment" pressed={selected === i} onClick={() => view.setVariant(i)}>변형 {i + 1}</Button>)}</>}
      {(material || tileset || map || prop) && <Button variant="segment" pressed={view.guides} onClick={() => view.setGuides(!view.guides)}>기준선</Button>}
    </div>
    <span className="secondary">{view.scale >= 1 ? `${view.scale}배` : '화면에 맞춤'}</span>
  </>
}

export function StaticStage({ view, pixels }: { view: StaticView; pixels: PixelPos[] }) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState([480, 360])
  useLayoutEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => setSpace([entry.contentRect.width, entry.contentRect.height]))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])
  const { sheet } = view.motion
  const { material, tileset, map, prop } = parts(view)
  const tiled = material && view.repeat
  const selected = material ? Math.min(view.variant, material.variants - 1) : 0
  const width = tiled ? material.tileSize * (material.repeat === 'vertical' ? 1 : 3) : sheet.sheetWidth
  const height = tiled ? material.tileSize * (material.repeat === 'horizontal' ? 1 : 3) : sheet.sheetHeight
  const fit = Math.min((space[0] - 24) / width, (space[1] - 24) / height, 12)
  const scale = view.actual ? Math.min(1, Math.max(0.01, fit)) : fit >= 1 ? Math.floor(fit) : Math.max(0.01, fit)
  const setScale = view.setScale
  useLayoutEffect(() => setScale(scale), [scale, setScale])
  const settings: MapSettings | null = map ? { size: map.size, tileSize: map.tileSize, view: map.view, tilesets: [], props: [], description: '' } : null
  const dots = pixels.slice(0, 12000).map((p) => {
    const x = (p.frame - 1) * sheet.frameWidth + p.x
    if (!tiled) return `M${x},${p.y}h1v1h-1z`
    if (x < selected * material.tileSize || x >= (selected + 1) * material.tileSize || p.y >= material.tileSize) return ''
    const cells: string[] = []
    for (let y = 0; y < height; y += material.tileSize) for (let xx = 0; xx < width; xx += material.tileSize) {
      cells.push(`M${xx + x - selected * material.tileSize},${y + p.y}h1v1h-1z`)
    }
    return cells.join('')
  }).join('')
  const label = ASSET_KINDS.find((entry) => entry.id === view.kind)?.label ?? view.kind
  return <section ref={box} className="as-stage static-preview-stage" aria-label={`${label} 미리보기`}>
    <svg role="img" style={{ imageRendering: sheet.display ? 'auto' : undefined }} aria-label={`${staticFileLabel(view.kind, view.motion.name)} 전체 그림`} width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`}>
      {tiled ? <><defs><pattern id={id} width={material.tileSize} height={material.tileSize} patternUnits="userSpaceOnUse"><svg width={material.tileSize} height={material.tileSize} viewBox={`${selected * material.tileSize} 0 ${material.tileSize} ${material.tileSize}`}><image href={sheet.image} width={sheet.sheetWidth} height={sheet.sheetHeight} /></svg></pattern></defs><rect width={width} height={height} fill={`url(#${id})`} /></> : <image href={sheet.image} width={width} height={height} />}
      {view.guides && material && tiled && <path d={Array.from({ length: 4 }, (_, i) => `M${i * material.tileSize},0V${height}M0,${i * material.tileSize}H${width}`).join('')} className="static-guide" />}
      {view.guides && tileset && tileset.tiles.map((tile) => <g key={tile.index}><rect x={tile.atlas[0] * tileset.tileWidth} y={tile.atlas[1] * tileset.tileHeight} width={tileset.tileWidth} height={tileset.tileHeight} className={tileset.mismatches.some((m) => m.a === tile.index || m.b === tile.index) ? 'static-guide static-error' : 'static-guide'} /><text x={tile.atlas[0] * tileset.tileWidth + 1} y={tile.atlas[1] * tileset.tileHeight + 4} className="static-tile-label">{tile.index}</text></g>)}
      {view.guides && map && settings && <g transform={`translate(${map.preview.origin.join(' ')})`}>
        {map.terrain.flatMap((row, y) => row.map((_, x) => { const [px, py] = mapCellPosition(settings, x, y); const w = map.tileSize, h = mapTileHeight(settings); return map.view === 'quarter' ? <path key={`${x},${y}`} d={`M${px + w / 2},${py}l${w / 2},${h / 2}l${-w / 2},${h / 2}l${-w / 2},${-h / 2}z`} className="static-guide" /> : <rect key={`${x},${y}`} x={px} y={py} width={w} height={h} className="static-guide" /> }))}
        {map.props.map((p, i) => { const [x, y] = mapCellPosition(settings, p.x, p.y); return <g key={i}><title>{p.name} · 칸 ({p.x}, {p.y})</title><circle cx={x + map.tileSize / 2} cy={y + mapTileHeight(settings) / 2} r={2} className="static-anchor" /><text x={x + map.tileSize / 2 + 2} y={y + mapTileHeight(settings) / 2} className="static-tile-label">{i + 1}</text></g> })}
      </g>}
      {view.guides && prop && <><rect {...prop.collision} className="static-collision" /><path d={`M${prop.anchor[0] - 3},${prop.anchor[1]}h6M${prop.anchor[0]},${prop.anchor[1] - 3}v6`} className="static-guide static-anchor" /></>}
      {dots && <path d={dots} fill="#ff5454" fillOpacity="0.7" />}
    </svg>
  </section>
}

/** The 읽는 줄: the numbers the presentation file gives (design-notes-r2 "종류별" table). */
export function StaticReadBar({ view, pixels }: { view: StaticView; pixels: PixelPos[] }) {
  const { material, tileset, map, prop } = parts(view)
  const { sheet } = view.motion
  const more = pixels.length > 12000 ? <span className="secondary">붉은 칸 최대 12,000픽셀 표시</span> : null
  if (material) return <><b>{material.tileSize}px 타일</b><span className="secondary read-shrink">{material.repeat === 'both' ? '가로·세로' : material.repeat === 'horizontal' ? '가로' : '세로'} 반복 · 이음새 {material.seams.flat().filter((s) => !s.ok).length}곳 확인 필요</span>{more}</>
  if (tileset) return <><b>타일 {tileset.tiles.length}개</b><span className="secondary read-shrink">이웃 경계 {tileset.pairs}쌍 · 불일치 {tileset.mismatches.length}곳</span>{more}</>
  if (map) return <><b>{map.size.join('×')}칸</b><span className="secondary read-shrink">소품 {map.props.length}개 · 타일셋 누락 {map.missingTilesets.length}쌍 · 세 지형이 만나는 곳 {map.junctions}곳</span>{more}</>
  if (prop) return <><b>바닥 기준점 ({prop.anchor.join(', ')})</b><span className="secondary">{sheet.sheetWidth}×{sheet.sheetHeight}</span>{more}</>
  return <><b>{sheet.sheetWidth}×{sheet.sheetHeight}</b>{!view.presentation && view.kind !== 'item' && <span className="secondary read-shrink">배치 정보 파일 없음 · 그림 전체만 보임</span>}{more}</>
}

/** A map's props, listed in the side panel with their cells. */
export function StaticProps({ view }: { view: StaticView }) {
  const { map } = parts(view)
  if (!map || map.props.length === 0) return null
  return <section aria-label="소품" className="review-section">
    <div className="as-section-head"><h2 className="side-panel-title">소품 {map.props.length}</h2><span className="caption">칸 (x, y)</span></div>
    <ol className="as-props">{map.props.map((p, i) => <li key={i}><span>{p.name}</span><span className="secondary">({p.x}, {p.y})</span></li>)}</ol>
  </section>
}

/** The sentences the static stage shows in "?". */
export const STATIC_HELP = [
  '소품 기준선 · 십자는 바닥 기준점, 주황 영역은 충돌 범위'
]
