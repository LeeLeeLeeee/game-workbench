import { createPortal } from 'react-dom'
import { useEffect, useId, useState, type PointerEvent } from 'react'
import type { CharacterSizeReference } from '../../../shared/contracts/maker'
import { PROP_LIGHT_COLORS, PROP_LIGHT_COLOR_NAMES, PROP_LIGHT_RANGES, propLightRangeLabel, defaultPropPlacement, finishedPropSettings, isPropFix, isPropLight, propCanvas, propDiamond, propFixProblem, type PropGlowSettings, type PropPlacement } from '../../../shared/maker/prop'
import type { Point } from '../../../shared/maker/projection'
import { Button } from '../../ui'
import type { FinalOutputProps } from './FinalOutput'
import { PropGuide } from './PropSetup'

type Handle = 'anchor' | 'light' | 'tl' | 'tr' | 'bl' | 'br'
const HANDLES: readonly { id: Handle; label: string }[] = [
  { id: 'tl', label: '부딪히는 영역 왼쪽 위' }, { id: 'tr', label: '부딪히는 영역 오른쪽 위' },
  { id: 'bl', label: '부딪히는 영역 왼쪽 아래' }, { id: 'br', label: '부딪히는 영역 오른쪽 아래' }, { id: 'anchor', label: '바닥 기준점' },
  { id: 'light', label: '빛이 나오는 자리' }
]
const HANDLE_COLORS: Partial<Record<Handle, string>> = { anchor: '#ff3b70', light: '#ffc94d' }
type Shown = PropPlacement & { light?: Point; glow?: PropGlowSettings | null }

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(n)))

export function PropOutput({ gameId, view, version, controls, editable, backdrop, edits, onEdits, onFinishedPropLight }: FinalOutputProps<'prop'>) {
  const [src, setSrc] = useState<string | null>(null)
  const [characters, setCharacters] = useState<CharacterSizeReference[]>([])
  const [saved, setSaved] = useState<Shown | null>(null)
  const [zoom, setZoom] = useState<number | 'fit' | null>(null)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [area, setArea] = useState<Point>([320, 240])
  const id = useId()
  const { prop } = view.spec
  const [width, height] = propCanvas(prop)
  const footprint = defaultPropPlacement(prop).collision
  const fit = Math.max(0.01, Math.min((area[0] - 24) / width, (area[1] - 24) / height))
  const initial = [4, 2, 1].find((value) => value <= fit) ?? fit
  const scale = zoom === 'fit' ? fit : zoom ?? initial
  const pad = 10 / scale
  useEffect(() => {
    if (stage === null) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setArea([width, height])
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.makerImage(gameId, view.char, `${view.char}.png`), window.wb.makerJson(gameId, view.char, 'prop.json').catch(() => null)]).then(([url, json]) => {
      if (!alive) return
      setSrc(url)
      setSaved(readPlacement(json))
    }, () => { if (alive) { setSrc(null); setSaved(null) } })
    function readPlacement(json: unknown): Shown | null {
      if (typeof json !== 'object' || json === null || !('anchor' in json) || !('collision' in json) || !('footprint' in json) || !('tileSize' in json)) return null
      if (JSON.stringify(json.footprint) !== JSON.stringify(prop.footprint) || json.tileSize !== prop.tileSize) return null
      const fix = { anchor: json.anchor, collision: json.collision }
      if (!isPropFix(fix) || !fix.anchor || !fix.collision || propFixProblem(prop, fix) !== null) return null
      const light = 'light' in json && isPropLight(json.light) ? { light: json.light.at, glow: finishedPropSettings(prop, json).light } : {}
      return { ...defaultPropPlacement(prop), anchor: fix.anchor, collision: fix.collision, ...light }
    }
    return () => { alive = false }
  }, [gameId, view.char, prop, version])
  useEffect(() => {
    let alive = true
    void window.wb.makerDefaults(gameId).then(({ registeredCharacters }) => {
      if (alive) setCharacters(registeredCharacters ?? [])
    }, () => { if (alive) setCharacters([]) })
    return () => { alive = false }
  }, [gameId])
  const draft = isPropFix(edits) ? edits : null
  const placement = saved && { ...saved, ...draft }
  const glowEdit = draft?.glow
  const lit = draft?.glow !== undefined ? !!draft.glow : !!saved?.light
  if (src === null) return <div className="mk-empty">아직 결과가 없습니다</div>
  const box = placement?.collision ?? footprint
  const points: Record<Handle, Point> = { anchor: placement?.anchor ?? [0, 0], light: placement?.light ?? [0, 0], tl: [box.x, box.y], tr: [box.x + box.width, box.y], bl: [box.x, box.y + box.height], br: [box.x + box.width, box.y + box.height] }
  const move = (handle: Handle, [x, y]: Point): void => {
    if (handle === 'anchor' || handle === 'light') { onEdits({ ...draft, [handle]: [clamp(x, 0, width), clamp(y, 0, height)] }); return }
    const left = handle === 'tl' || handle === 'bl' ? clamp(x, 0, box.x + box.width - 1) : box.x
    const right = handle === 'tr' || handle === 'br' ? clamp(x, box.x + 1, width) : box.x + box.width
    const top = handle === 'tl' || handle === 'tr' ? clamp(y, footprint.y, box.y + box.height - 1) : box.y
    const bottom = handle === 'bl' || handle === 'br' ? clamp(y, box.y + 1, height) : box.y + box.height
    onEdits({ ...draft, collision: { x: left, y: top, width: right - left, height: bottom - top } })
  }
  const drag = (event: PointerEvent<SVGCircleElement>, handle: Handle): void => {
    if (!editable || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect()
    if (rect) move(handle, [(event.clientX - rect.left) / rect.width * (width + pad * 2) - pad, (event.clientY - rect.top) / rect.height * (height + pad * 2) - pad])
  }
  return <section aria-label="프롭 마무리" className="mk-item-output">
    {controls && createPortal(<>
      <div className="light-views" role="group" aria-label="프롭 배율">{[1, 2, 4].map((value) => <Button variant="segment" key={value} pressed={scale === value} onClick={() => setZoom(value)}>{value}배</Button>)}<Button variant="segment" pressed={zoom === 'fit' || (zoom === null && initial < 1)} onClick={() => setZoom('fit')}>맞춤</Button></div>
    </>, controls)}
    <figure className="mk-figure"><figcaption className="sr-only">{zoom === 'fit' || scale < 1 ? '맞춤' : `${scale}배`} · {backdrop === 'light' ? '밝은' : '어두운'} 바탕</figcaption>
      <div ref={setStage} className="mk-img-stage" data-backdrop={backdrop}>
        <svg width={width * scale + 20} height={height * scale + 20} viewBox={`${-pad} ${-pad} ${width + pad * 2} ${height + pad * 2}`} aria-label="타일 격자 위 프롭">
          <defs><pattern id={id} width={prop.tileSize} height={prop.tileSize} patternUnits="userSpaceOnUse"><path d={`M${prop.tileSize} 0H0V${prop.tileSize}`} fill="none" stroke={backdrop === 'light' ? '#8495a7' : '#8290a0'} strokeWidth={0.4} /></pattern></defs>
          <image href={src} width={width} height={height} style={{ imageRendering: 'pixelated' }} />
          <rect width={width} height={height} fill={`url(#${id})`} opacity={0.35} />
          {prop.view === 'quarter' ? <polygon points={propDiamond(prop).map((p) => p.join(',')).join(' ')} stroke="#4b9bff" strokeDasharray="2 2" strokeWidth={0.5} fill="none" /> : <rect x={footprint.x} y={footprint.y} width={footprint.width} height={footprint.height} stroke="#4b9bff" strokeDasharray="2 2" strokeWidth={0.5} fill="none" />}
          {placement && <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="#27c98e" fillOpacity={0.16} stroke="#27c98e" strokeWidth={0.8} />}
          {placement && HANDLES.filter(({ id: handle }) => handle !== 'light' || (placement.light && lit)).map(({ id: handle, label }) => <circle key={handle} cx={points[handle][0]} cy={points[handle][1]} r={6 / scale} fill={HANDLE_COLORS[handle] ?? '#27c98e'} stroke="#fff" strokeWidth={1 / scale}
            role={editable ? 'button' : undefined} aria-label={editable ? label : undefined} tabIndex={editable ? 0 : undefined} aria-description={`끌거나 방향키로 옮깁니다. 현재 ${points[handle].join(', ')}`} style={{ touchAction: 'none', cursor: editable ? 'move' : undefined }}
            onPointerDown={(e) => { if (!editable) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={(e) => drag(e, handle)}
            onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }}
            onKeyDown={(e) => {
              if (!editable) return
              const delta: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
              const d = delta[e.key]
              if (!d) return
              e.preventDefault()
              move(handle, [points[handle][0] + d[0], points[handle][1] + d[1]])
            }} />)}
        </svg>
      </div>
    </figure>
    {characters.length > 0 && <PropGuide prop={prop} camera={prop.view ?? 'side'} characters={characters} image={src} ground={placement?.anchor[1]} />}
    {placement && placement.light && lit && <p className="caption">빨간 점은 바닥 기준점, 노란 점은 빛이 나오는 자리입니다.{editable && ' 불꽃이나 등잔 쪽으로 끌어 옮기세요.'}</p>}
    {placement ? <p className="caption">기준점 {placement.anchor.join(', ')} · 영역 왼쪽 {box.x} · 위 {box.y} · 크기 {box.width}×{box.height}{placement.light && <> · 빛 자리 {placement.light.join(', ')}</>}</p> : <p role="alert" className="caption">위치와 영역을 아직 정하지 못했습니다. 에이전트의 검사 결과를 확인하세요.</p>}
    {placement && prop.view === 'quarter' && <LightFields glow={placement.glow ?? null} savedGlow={saved?.glow} lit={lit} editable={editable || !!onFinishedPropLight} tileSize={prop.tileSize}
      onChange={(glow) => {
        // Turning the light off also drops a moved light point, which no longer has a light to belong to.
        const { light, ...rest } = draft ?? {}
        onEdits(glow ? { ...rest, ...(light ? { light } : {}), glow } : { ...rest, glow })
      }} />}
    {placement && lit && !!view.propRooms?.length && <p className="caption">
      이 프롭을 놓은 방: {view.propRooms.map(({ name, count, version }) =>
        `${name} ${count}개${version === 1 ? ' (게임에서 빛을 보려면 방도 새 형식으로 넣어야 합니다)' : ''}`).join(', ')}.
      {view.propRooms.some(room => room.version !== 1) && ' 프롭을 게임에 다시 넣으면 새 형식의 방에서 빛을 냅니다.'}
    </p>}
    {onFinishedPropLight && glowEdit !== undefined && <Button onClick={() => onFinishedPropLight(glowEdit)}>
      이 빛 설정으로 마무리 다시 요청
    </Button>}
    {draft && <Button onClick={() => onEdits(null)}>{draft.glow !== undefined ? '위치, 영역, 빛 되돌리기' : placement?.light ? '위치, 영역, 빛 자리 되돌리기' : '위치와 영역 되돌리기'}</Button>}
  </section>
}

/** Turning the light on, off or changing it here is sent with the placement and decided by the next finishing run. */
function LightFields({ glow, savedGlow, lit, editable, tileSize, onChange }: {
  glow: PropGlowSettings | null; savedGlow?: PropGlowSettings | null; lit: boolean; editable: boolean; tileSize: number; onChange: (glow: PropGlowSettings | null) => void
}) {
  const initial: PropGlowSettings = savedGlow ?? { color: 'warm', range: 'medium' }
  const current = lit ? glow ?? initial : null
  const savedRadius = typeof initial.range === 'number' ? initial.range : undefined
  return <div className="caption" role="group" aria-label="빛">
    <label><input type="checkbox" checked={!!current} disabled={!editable} onChange={(e) => onChange(e.target.checked ? initial : null)} />빛을 냄</label>
    {current && <>
      {' '}<select aria-label="빛 색" value={current.color} disabled={!editable}
        onChange={(e) => onChange({ ...current, color: PROP_LIGHT_COLORS.find((color) => color === e.target.value) ?? current.color })}>
        {PROP_LIGHT_COLORS.map((color) => <option key={color} value={color}>{PROP_LIGHT_COLOR_NAMES[color]}</option>)}</select>
      {' '}<select aria-label="빛 범위" value={current.range} disabled={!editable}
        onChange={(e) => onChange({ ...current, range: PROP_LIGHT_RANGES.find((range) => range === e.target.value) ?? savedRadius ?? current.range })}>
        {savedRadius !== undefined && <option value={savedRadius}>지금 값 · {savedRadius}</option>}
        {PROP_LIGHT_RANGES.map((range) => <option key={range} value={range}>{propLightRangeLabel(range, tileSize)}</option>)}</select>
    </>}
  </div>
}
