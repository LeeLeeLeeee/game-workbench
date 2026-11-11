import { useEffect, useRef, useState } from 'react'
import type { Point } from '../../../shared/maker/projection'
import { partColour, partTransformAttr, partTransforms, readPartChecks, readPartRig, type JointCheck, type PartChecks, type PartRig, type SuspectCells } from '../../../shared/maker/partReview'
import { stageScale } from '../../../shared/maker/review'
import { Button } from '../../ui'
import { jointFinding, partLabel, type PartReviewSection } from './helpers'

interface Layer { name: string; src: string; tint: string; bounds: [number, number, number, number] }
export interface PartReviewData { rig: PartRig; layers: Layer[]; checks: PartChecks }

async function layerImage(gameId: string, char: string, folder: string, name: string, rig: PartRig): Promise<string | null> {
  const src = await window.wb.makerImage(gameId, char, `${folder}/layers/${name}.png`).catch(() => null)
  if (src !== null) return src
  const json: unknown = await window.wb.makerJson(gameId, char, `${folder}/parts/${name}.json`).catch(() => null)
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

function tinted(src: string, colour: string, canvasSize: Point): Promise<Pick<Layer, 'tint' | 'bounds'> | null> {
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
      let x0 = canvas.width, y0 = canvas.height, x1 = -1, y1 = -1
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
        if (pixels[(y * canvas.width + x) * 4 + 3] === 0) continue
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
      }
      const bounds: Layer['bounds'] = x1 < 0 ? [0, 0, 1, 1] : [x0 - 2, y0 - 2, x1 - x0 + 5, y1 - y0 + 5]
      ctx.globalCompositeOperation = 'source-atop'
      ctx.globalAlpha = 0.65
      ctx.fillStyle = colour
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      resolve({ tint: canvas.toDataURL(), bounds })
    }
    bitmap.onerror = () => resolve(null)
    bitmap.src = src
  })
}

export function usePartReview(gameId: string, char: string, version: string | null, folder: string, canvas: Point, enabled: boolean): PartReviewData | null {
  const identity = `${gameId}/${char}/${folder}/${canvas.join(',')}/${enabled}`
  const [loaded, setLoaded] = useState<{ identity: string; data: PartReviewData } | null>(null)
  const [w, h] = canvas
  useEffect(() => {
    let alive = true
    if (!enabled) return
    void Promise.all([
      window.wb.makerJson(gameId, char, `${folder}/rig.json`).catch(() => null),
      window.wb.makerJson(gameId, char, `${folder}/checks.json`).catch(() => null)
    ]).then(async ([json, checks]) => {
      const rig = readPartRig(json, [w, h])
      if (rig === null) return
      const layers = await Promise.all(rig.parts.map(async (part, i): Promise<Layer | null> => {
        const src = await layerImage(gameId, char, folder, part.name, rig)
        if (src === null) return null
        const tint = await tinted(src, partColour(i), rig.canvas)
        return tint === null ? null : { name: part.name, src, ...tint }
      }))
      if (alive) setLoaded({ identity, data: { rig, layers: layers.filter((l): l is Layer => l !== null), checks: readPartChecks(checks, rig) } })
    })
    return () => { alive = false }
  }, [gameId, char, version, folder, w, h, enabled, identity])
  return enabled && loaded?.identity === identity ? loaded.data : null
}

interface PictureProps {
  data: PartReviewData
  mode: 'map' | 'solo' | 'motion'
  solo: string
  backdrop: 'dark' | 'light'
  onJoint: (joint: JointCheck) => void
  playing: boolean
  onPlaying: (playing: boolean) => void
}

/** Animation updates SVG transforms directly; React state changes only for user controls. */
export function PartPicture({ data, mode, solo, backdrop, onJoint, playing, onPlaying }: PictureProps) {
  const { rig, layers, checks } = data
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [area, setArea] = useState<Point>([640, 340])
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const groups = useRef(new Map<string, SVGGElement>())
  const elapsed = useRef(0)
  const [w, h] = rig.canvas
  const bounds = mode === 'solo' ? layers.find((l) => l.name === solo)?.bounds ?? [0, 0, w, h] : [0, 0, w, h]
  const [x0, y0, bw, bh] = bounds
  const scale = mode === 'solo' ? Math.max(1, Math.min(16, Math.floor(Math.min((area[0] - 32) / bw, (area[1] - 32) / bh)))) : stageScale(w, h, area)
  const shown = mode === 'solo' ? layers.filter((l) => l.name === solo) : layers
  const label = mode === 'map' ? '부위 색 지도' : mode === 'solo' ? `부위 하나씩 · ${partLabel(solo)}` : '전체 회전 점검'

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = (): void => { setReduced(media.matches); if (media.matches) onPlaying(false) }
    change()
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [onPlaying])
  useEffect(() => {
    if (stage === null) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0 && entry.contentRect.height > 0) setArea([entry.contentRect.width, entry.contentRect.height])
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])
  useEffect(() => {
    if (mode !== 'motion') { for (const g of groups.current.values()) g.removeAttribute('transform'); return }
    let frame = 0
    let last: number | null = null
    const draw = (now: number): void => {
      if (last !== null && playing) elapsed.current += Math.min(now - last, 100)
      last = now
      const poses = partTransforms(rig.parts, Math.sin(elapsed.current * Math.PI * 2 / 6000) * checks.angle)
      for (const p of rig.parts) {
        const pose = poses.get(p.name)
        if (pose === undefined) continue
        groups.current.get(p.name)?.setAttribute('transform', partTransformAttr(p.pivot, pose))
      }
      if (playing) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [mode, playing, rig, checks.angle])

  return <figure className="mk-figure mk-part-picture">
    <div ref={setStage} className="mk-img-stage" data-backdrop={backdrop} data-checker={mode === 'solo'}>
      <svg role="img" aria-label={label} width={bw * scale} height={bh * scale} viewBox={`${x0} ${y0} ${bw} ${bh}`}>
        {shown.map((l) => <g key={l.name} data-part={l.name} ref={(el) => { if (el) groups.current.set(l.name, el); else groups.current.delete(l.name) }}>
          <image href={mode === 'map' ? l.tint : l.src} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
        </g>)}
        {mode === 'map' && <>
          {checks.suspects.flatMap((s, i) => s.cells.map(([x, y]) => <rect key={`${i}-${x}-${y}`} x={x} y={y} width={1} height={1} fill="#ff00c8" stroke="#fff" strokeWidth={0.15} pointerEvents="none" />))}
          {checks.joints.filter((j) => j.severity !== 'pass').map((j) => <circle key={j.joint} cx={j.pivot[0] + 0.5} cy={j.pivot[1] + 0.5} r={1.7} fill={j.severity === 'warning' ? '#efb44a' : '#ed324e'} stroke="#fff" strokeWidth={0.4} role="button" aria-label={`${partLabel(j.part)} 연결 확인`} tabIndex={0}
            onClick={() => onJoint(j)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onJoint(j) } }} />)}
        </>}
      </svg>
    </div>
    <figcaption className="caption">{label}{mode === 'solo' && ' · 가려진 곳 포함'}{layers.length < rig.parts.length && ' · 일부 부위 그림이 없습니다'}</figcaption>
    {mode === 'motion' && <p className="caption">여러 부위를 함께 돌리는 점검용 동작입니다.</p>}
    {mode === 'motion' && <div className="mk-canvas-tools">
      <Button pressed={playing} onClick={() => onPlaying(!playing)}>{playing ? '회전 멈추기' : '회전 재생'}</Button>
      {reduced && !playing && <span className="caption">움직임 줄이기 설정으로 멈췄습니다.</span>}
    </div>}
  </figure>
}

interface ControlsProps {
  data: PartReviewData
  section: PartReviewSection
  joint: JointCheck | null
  solo: string
  onView: (view: string) => void
  onSolo: (name: string) => void
  onJoint: (joint: JointCheck) => void
  onSuggest: ((suspect: SuspectCells) => void) | null
}

export function PartReviewControls({ data, section, joint, solo, onView, onSolo, onJoint, onSuggest }: ControlsProps) {
  const marked = data.checks.joints.filter((j) => j.severity !== 'pass')
  const failed = marked.filter((j) => j.severity === 'fail').length
  if (section === 'result') return <div className="mk-part-controls">
    <section aria-label="완성 그림 정보">
      <h3 className="h-card">그림 정보</h3>
      <p className="caption">{data.rig.canvas.join(' × ')}px · 부위 {data.rig.parts.length}개</p>
      <p className="caption">나눈 부위를 다시 합친 그림입니다. 부위별 모양과 회전 시 경계는 따로 살펴볼 수 있습니다.</p>
    </section>
    <section aria-label="점검 요약">
      <h3 className="h-card">살펴볼 곳</h3>
      <p className="caption">{data.checks.hasJointCheck ? `연결 ${data.checks.joints.length}곳 검사 · 수정 필요 ${failed}곳 · 살펴볼 연결 ${marked.length - failed}곳` : '연결 점검 기록이 없습니다.'}</p>
      <Button onClick={() => onView('motion')}>연결 점검 열기</Button>
      <p className="caption">{data.checks.hasSuspectCheck ? `다른 부위에 속할 수 있는 픽셀 묶음 ${data.checks.suspects.length}곳` : '부위 배정 검사 기록이 없습니다.'}</p>
      <Button onClick={() => onView('map')}>부위 살펴보기 열기</Button>
    </section>
  </div>
  return <div className="mk-part-controls">
    {section === 'parts' && <section aria-label="부위 목록">
      <h3 className="h-card">부위를 골라 크게 보기</h3>
      <p className="caption">먼 쪽은 몸 뒤쪽, 가까운 쪽은 화면 쪽입니다. 목록은 뒤에서 앞으로 겹치는 순서입니다.</p>
      <ol className="mk-part-legend">{data.rig.parts.map((p, i) => <li key={p.name}>
        <Button variant="segment" pressed={solo === p.name} disabled={!data.layers.some((l) => l.name === p.name)} onClick={() => onSolo(p.name)}>
          <span className="mk-part-swatch" style={{ background: partColour(i) }} aria-hidden="true" />{partLabel(p.name)}
        </Button>
      </li>)}</ol>
    </section>}
    {section === 'connections' && <section aria-label="회전 시 연결 상태">
      <h3 className="h-card">회전하면 부위가 잘 붙어 있나요?</h3>
      <p className="caption">한 관절씩 양쪽으로 {data.checks.angle}° 돌려, 붙어 있던 경계가 비거나 픽셀이 떨어지는지 검사합니다.</p>
      {!data.checks.hasJointCheck ? <p className="caption">아직 연결 검사 기록이 없습니다.</p> : <>
        <p className="caption">검사 {data.checks.joints.length}곳 · 수정 필요 {failed}곳 · 살펴볼 연결 {marked.length - failed}곳</p>
        <p className="caption">작은 경계 변화도 표시합니다. ‘살펴보기’는 오류 확정이 아니므로 비교 그림에서 판단하세요.</p>
        {joint && <details key={joint.joint} className="mk-joint-details">
          <summary>선택한 연결의 각도별 수치</summary>
          <p className="caption">{partLabel(joint.part)} ↔ {partLabel(joint.parent)}</p>
          {joint.poses.map((p) => <p key={p.angle} className="caption">{p.angle > 0 ? '+' : ''}{p.angle}°: 비게 된 픽셀 {p.gap}개 · 떨어진 픽셀 {p.detached}개</p>)}
        </details>}
        {marked.length === 0 ? <p className="caption">검사한 각도에서는 표시할 연결 문제가 없습니다.</p> : <ul className="mk-quality-list">{marked.map((j) => <li key={j.joint}>
        <Button className="mk-joint-finding" pressed={joint?.joint === j.joint} onClick={() => onJoint(j)}>
          <span className="mk-joint-heading"><span>{partLabel(j.part)} ↔ {partLabel(j.parent)}</span><span className="mk-finding-status" data-severity={j.severity}>{j.severity === 'warning' ? '살펴보기' : '수정 필요'}</span></span>
          <span className="caption">{jointFinding(j)}</span>
        </Button>
      </li>)}</ul>}
      </>}
    </section>}
    {section === 'parts' && <section aria-label="부위 배정 확인">
      <h3 className="h-card">다른 부위의 픽셀이 섞였나요?</h3>
      <p className="caption">분홍색 칸은 다른 부위에 속할 가능성이 있는 곳입니다. 그림자의 일부일 수도 있으니 그림을 보고 판단하세요.</p>
      {!data.checks.hasSuspectCheck ? <p className="caption">아직 배정 검사 기록이 없습니다.</p> : data.checks.suspects.length === 0 ? <p className="caption">따로 살펴볼 픽셀이 없습니다.</p> : <ul className="mk-quality-list">{data.checks.suspects.map((s, i) => <li key={i}>
        <span className="caption">{partLabel(s.part)}에 있는 {s.cells.length}개 픽셀이 {partLabel(s.suggestedPart)}의 일부인지 확인하세요.</span>
        {onSuggest && <Button onClick={() => onSuggest(s)}>{partLabel(s.suggestedPart)} 부위로 고치기</Button>}
      </li>)}</ul>}
    </section>}
  </div>
}
export function PartOrderPicture({ data }: { data: PartReviewData }) {
  return <section aria-label="겹침 순서" className="mk-part-order">
    <p className="caption">뒤에서 앞으로</p>
    <ol>{data.rig.parts.map((p, i) => {
      const layer = data.layers.find((l) => l.name === p.name)
      return <li key={p.name}>{layer ? <svg role="img" aria-label={partLabel(p.name)} viewBox={layer.bounds.join(' ')} width={96} height={96}>
        <image href={layer.src} width={data.rig.canvas[0]} height={data.rig.canvas[1]} style={{ imageRendering: 'pixelated' }} />
      </svg> : <span className="caption">그림 없음</span>}<span className="caption">{i + 1}. {partLabel(p.name)}</span></li>
    })}</ol>
  </section>
}
