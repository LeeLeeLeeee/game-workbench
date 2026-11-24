import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { AssetPresentation, MotionView, PixelPos } from '../../shared/types'
import { ASSET_KINDS, type ReadyAssetKind } from '../../shared/maker/kinds'
import { mapCellPosition, mapTileHeight, type MapSettings } from '../../shared/maker/map'
import { Button } from '../ui'

interface Props {
  kind: ReadyAssetKind
  presentation?: AssetPresentation
  motion: MotionView
  pixels: PixelPos[]
}

/** Static assets keep their whole image; no frame slicing or animation controls. */
export function StaticAssetPreview({ kind, presentation, motion, pixels }: Props) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState([480, 360])
  const [guides, setGuides] = useState(true)
  const [repeat, setRepeat] = useState(true)
  const [variant, setVariant] = useState(0)
  const [actual, setActual] = useState(false)
  useLayoutEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => setSpace([entry.contentRect.width, entry.contentRect.height]))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])
  const { sheet } = motion
  const material = presentation?.kind === 'material' && motion.name === 'tiles' ? presentation.data : null
  const tiled = material && repeat
  const selected = material ? Math.min(variant, material.variants - 1) : 0
  const width = tiled ? material.tileSize * (material.repeat === 'vertical' ? 1 : 3) : sheet.sheetWidth
  const height = tiled ? material.tileSize * (material.repeat === 'horizontal' ? 1 : 3) : sheet.sheetHeight
  const fit = Math.min((space[0] - 24) / width, (space[1] - 24) / height, 12)
  const scale = actual ? Math.min(1, Math.max(0.01, fit)) : fit >= 1 ? Math.floor(fit) : Math.max(0.01, fit)
  const tileset = presentation?.kind === 'tileset' && motion.name === 'tiles' ? presentation.data : null
  const map = presentation?.kind === 'map' && motion.name === 'map-preview' ? presentation.data : null
  const prop = presentation?.kind === 'prop' ? presentation.data : null
  const settings: MapSettings | null = map ? { size: map.size, tileSize: map.tileSize, view: map.view, tilesets: [], props: [], description: '' } : null
  const label = ASSET_KINDS.find((entry) => entry.id === kind)?.label ?? kind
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
  return <section className="static-preview" aria-label={`${label} 미리보기`}>
    <div className="panel-head"><strong>{map ? '배치 초안' : label} · {motion.name}</strong><span className="caption">{width}×{height} · {scale >= 1 ? `${scale}배` : '화면에 맞춤'}</span></div>
    <div className="static-preview-toolbar">
      <Button pressed={actual} onClick={() => setActual((v) => !v)}>실제 크기</Button>
      {material && <><Button pressed={repeat} onClick={() => setRepeat((v) => !v)}>반복 보기</Button>{Array.from({ length: material.variants }, (_, i) => <Button key={i} pressed={selected === i} onClick={() => setVariant(i)}>변형 {i + 1}</Button>)}</>}
      {(material || tileset || map || prop) && <Button pressed={guides} onClick={() => setGuides((v) => !v)}>기준선 {guides ? '숨기기' : '보기'}</Button>}
    </div>
    <div ref={box} className="static-preview-stage">
      <svg role="img" aria-label={`${motion.name} 전체 그림`} width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`}>
        {tiled ? <><defs><pattern id={id} width={material.tileSize} height={material.tileSize} patternUnits="userSpaceOnUse"><svg width={material.tileSize} height={material.tileSize} viewBox={`${selected * material.tileSize} 0 ${material.tileSize} ${material.tileSize}`}><image href={sheet.image} width={sheet.sheetWidth} height={sheet.sheetHeight} /></svg></pattern></defs><rect width={width} height={height} fill={`url(#${id})`} /></> : <image href={sheet.image} width={width} height={height} />}
        {guides && material && tiled && <path d={Array.from({ length: 4 }, (_, i) => `M${i * material.tileSize},0V${height}M0,${i * material.tileSize}H${width}`).join('')} className="static-guide" />}
        {guides && tileset && tileset.tiles.map((tile) => <g key={tile.index}><rect x={tile.atlas[0] * tileset.tileWidth} y={tile.atlas[1] * tileset.tileHeight} width={tileset.tileWidth} height={tileset.tileHeight} className={tileset.mismatches.some((m) => m.a === tile.index || m.b === tile.index) ? 'static-guide static-error' : 'static-guide'} /><text x={tile.atlas[0] * tileset.tileWidth + 1} y={tile.atlas[1] * tileset.tileHeight + 4} className="static-tile-label">{tile.index}</text></g>)}
        {guides && map && settings && <g transform={`translate(${map.preview.origin.join(' ')})`}>
          {map.terrain.flatMap((row, y) => row.map((_, x) => { const [px, py] = mapCellPosition(settings, x, y); const w = map.tileSize, h = mapTileHeight(settings); return map.view === 'quarter' ? <path key={`${x},${y}`} d={`M${px + w / 2},${py}l${w / 2},${h / 2}l${-w / 2},${h / 2}l${-w / 2},${-h / 2}z`} className="static-guide" /> : <rect key={`${x},${y}`} x={px} y={py} width={w} height={h} className="static-guide" /> }))}
          {map.props.map((p, i) => { const [x, y] = mapCellPosition(settings, p.x, p.y); return <g key={i}><title>{p.name} · 칸 ({p.x}, {p.y})</title><circle cx={x + map.tileSize / 2} cy={y + mapTileHeight(settings) / 2} r={2} className="static-anchor" /><text x={x + map.tileSize / 2 + 2} y={y + mapTileHeight(settings) / 2} className="static-tile-label">{i + 1}</text></g> })}
        </g>}
        {guides && prop && <><rect {...prop.collision} className="static-collision" /><path d={`M${prop.anchor[0] - 3},${prop.anchor[1]}h6M${prop.anchor[0]},${prop.anchor[1] - 3}v6`} className="static-guide static-anchor" /></>}
        {dots && <path d={dots} fill="#ff5454" fillOpacity="0.7" />}
      </svg>
    </div>
    {pixels.length > 0 && <p className="caption">붉은 칸: 선택한 검사·색상의 위치{pixels.length > 12000 ? ' (최대 12,000픽셀 표시)' : ''}</p>}
    {material && <p className="caption">{material.tileSize}px 타일 · {material.repeat === 'both' ? '가로·세로' : material.repeat === 'horizontal' ? '가로' : '세로'} 반복 · 이음새 {material.seams.flat().filter((s) => !s.ok).length}곳 확인 필요</p>}
    {tileset && <p className="caption">타일 {tileset.tiles.length}개 · 이웃 경계 {tileset.pairs}쌍 · 불일치 {tileset.mismatches.length}곳. 숫자는 타일 번호입니다.</p>}
    {map && <><p className="caption">{map.size.join('×')}칸 · 프롭 {map.props.length}개 · 필요한 타일셋 누락 {map.missingTilesets.length}쌍 · 세 지형이 만나는 곳 {map.junctions}곳. 배치 초안입니다. Godot 씬에는 직접 배치하세요.</p><ol className="static-props">{map.props.map((p, i) => <li key={i}>{p.name} · 칸 ({p.x}, {p.y})</li>)}</ol></>}
    {prop && <p className="caption">민트색 십자: 바닥 기준점(게임에서 이 프롭을 놓는 자리) ({prop.anchor.join(', ')}) · 주황 영역: 부딪히는 영역</p>}
    {!presentation && kind !== 'item' && <p className="caption">이 에셋의 배치 정보 파일이 없어 그림 전체만 보여 줍니다.</p>}
  </section>
}
