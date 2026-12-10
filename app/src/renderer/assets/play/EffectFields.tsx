import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CharacterView } from '../../../shared/types'
import { DISPLAY_EDGE, MAX_RESOLUTION } from '../../../shared/display'
import { allowedAttach, ATTACH_LABEL, EFFECT_EVENTS, EFFECT_PALETTES, effectLife, effectLayers, HEX, materialLife, PARAM_SPECS, resolveEffectColor, STYLE_LABEL, withEffectLayers, type ColorStop, type CurvePoint, type EffectFile, type EffectLayer, type EffectPalettes, type NumSpec, type SheetSpec, type SkillFile } from '../../../shared/playAssets'
import { Button, Icon, Keycap } from '../../ui'
import { decodeImage, drawEffect, type EffectDrawOptions } from '../../gym/playDraw'
import { sprite } from '../../gym/effectsDraw'
import { NumberInput } from '../../gym/NumberInput'
import { Playhead } from '../../gym/playback'
import { StageView, type StagePlay } from '../../gym/StageView'
import { stagingToProfile } from '../../gym/bundles'
import type { Scene } from '../../gym/effects'
import { useSheetBitmap } from '../sprite'
import { isEditableTarget } from '../../input'
import { controlTarget } from '../../ui/decisionKeys'
import '../../gym/effects.css'
import './play.css'

// An effect's fields and preview, used by 이펙트 한 장 (the earlier 이펙트 편집 screen is gone, 2026-11-15).

const WORLD = { w: 160, h: 112, ground: 92 }
const gamePixels = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2, useGrouping: false })

function Slider({ spec, value, onChange, disabled }: { spec: NumSpec; value: number; onChange: (value: number) => void; disabled?: boolean }) {
  const id = `pa-${spec.key}`
  return <div className="fx-prm">
    <label className="fx-prm-lbl" htmlFor={id}>{spec.label}</label>
    <input id={id} type="range" min={spec.min} max={spec.max} step={spec.step} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} />
    <span className="fx-prm-val"><NumberInput value={value} min={spec.min} max={spec.max} label={`${spec.label} 값 (${spec.unit})`} disabled={disabled} onCommit={onChange} /><span className="fx-unit">{spec.unit}</span></span>
  </div>
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="pa-color"><span className="fx-lbl">{label}</span><input type="color" aria-label={label} value={HEX.test(value) ? value : '#ffffff'} onChange={(event) => onChange(event.target.value)} /><span className="mono caption">{value}</span></label>
}

export function sheetResolution(height: number, attackerHeight: number | undefined): number | undefined {
  return attackerHeight ? Math.max(1, Math.min(MAX_RESOLUTION, height / attackerHeight)) : undefined
}

export function resizeSheet(sheet: SheetSpec, next: Partial<SheetSpec>): SheetSpec {
  const merged = { ...sheet, ...next }
  const durations = Array.from({ length: merged.frameCount }, (_, index) => merged.durations[index] ?? merged.durations[merged.durations.length - 1] ?? 100)
  return { ...merged, durations, anchor: { x: Math.min(merged.anchor.x, merged.frameWidth), y: Math.min(merged.anchor.y, merged.frameHeight) } }
}

export function ParamsEditor({ draft, onChange, source, attackerHeight, locked }: {
  draft: EffectLayer; onChange: (next: EffectLayer) => void; source: string | null; attackerHeight?: number
  /** Why the sheet values cannot be edited here (an aixel-managed sheet); they are shown, not edited. */
  locked?: string
}) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => {
    if (!source) { setSize(null); return }
    let alive = true
    void decodeImage(source).then((bitmap) => {
      if (alive) setSize(bitmap ? { width: bitmap.width, height: bitmap.height } : null)
      bitmap?.close()
    })
    return () => { alive = false }
  }, [source])
  if (draft.style === 'sheet' && locked) {
    const sheet = draft.sheet
    return <div className="pa-params">
      <p className="caption">{locked}</p>
      <dl className="pa-locked">
        <dt>표시 방식</dt><dd>{sheet.display === 'smooth' ? `매끄러움 · 게임 1px당 그림 ${sheet.resolution ?? 1}px` : '픽셀'}</dd>
        <dt>프레임</dt><dd>{sheet.frameWidth}×{sheet.frameHeight}px × {sheet.frameCount}장</dd>
        <dt>프레임 시간</dt><dd>{sheet.durations.join(', ')}ms</dd>
        <dt>반복</dt><dd>{sheet.loop ? '반복함' : '한 번'}</dd>
        <dt>기준점</dt><dd>({sheet.anchor.x}, {sheet.anchor.y})</dd>
      </dl>
    </div>
  }
  if (draft.style === 'sheet') {
    const sheet = draft.sheet
    const smooth = sheet.display === 'smooth'
    const resolution = sheet.resolution ?? 1
    const edge = smooth ? DISPLAY_EDGE : 1024
    const setSheet = (next: Partial<SheetSpec>): void => onChange({ ...draft, sheet: resizeSheet(sheet, next) })
    const mismatch = size && (size.width !== sheet.frameWidth * sheet.frameCount || size.height !== sheet.frameHeight)
    return <div className="pa-params">
      <div className="pa-sheet-fields">
        <label className="xp-field"><span className="fx-lbl">표시 방식</span>
          <select className="input" aria-label="표시 방식" value={smooth ? 'smooth' : 'pixel'} onChange={(event) => {
            const display = event.target.value === 'smooth' ? 'smooth' : undefined
            setSheet({ display, resolution: display && source ? sheetResolution(sheet.frameHeight, attackerHeight) : undefined })
          }}><option value="pixel">픽셀</option><option value="smooth">매끄러움</option></select>
        </label>
        {smooth && <label className="xp-field"><span className="fx-lbl">게임 1px당 그림 px</span>
          <NumberInput value={resolution} min={1} max={MAX_RESOLUTION} fractional label="게임 1px당 그림 px"
            commitUnchanged={!source && sheet.resolution === undefined} onCommit={(value) => setSheet({ resolution: value })} />
        </label>}
      </div>
      {smooth && attackerHeight && <Button variant="text" onClick={() => setSheet({ resolution: sheetResolution(sheet.frameHeight, attackerHeight) })}>공격자 키에 맞추기</Button>}
      {!source && <p className="caption fx-problem">아직 시트가 없습니다. 가로로 프레임을 이은 PNG를 가져오세요.</p>}
      {size && <p className={`caption${mismatch ? ' fx-problem' : ''}`}>시트 {size.width}×{size.height} · 프레임 {sheet.frameWidth}×{sheet.frameHeight} × {sheet.frameCount} = {sheet.frameWidth * sheet.frameCount}×{sheet.frameHeight}{mismatch ? ` · 프레임 폭 × 프레임 수(${sheet.frameWidth * sheet.frameCount})가 시트 폭(${size.width})과 달라 저장할 수 없습니다. 프레임 폭이나 프레임 수를 고치세요.` : ''}</p>}
      <div className="pa-sheet-fields">
        <label className="xp-field"><span className="fx-lbl">프레임 폭</span><NumberInput value={sheet.frameWidth} min={1} max={edge} label="프레임 폭" onCommit={(value) => setSheet({ frameWidth: value })} /></label>
        <label className="xp-field"><span className="fx-lbl">높이</span><NumberInput value={sheet.frameHeight} min={1} max={edge} label="프레임 높이" onCommit={(value) => setSheet({ frameHeight: value })} /></label>
        <label className="xp-field"><span className="fx-lbl">프레임 수</span><NumberInput value={sheet.frameCount} min={1} max={64} label="프레임 수" onCommit={(value) => {
          const width = size ? size.width / value : 0
          setSheet(Number.isInteger(width) && width > 0 && width <= edge ? { frameCount: value, frameWidth: width } : { frameCount: value })
        }} /></label>
      </div>
      {size && <p className="caption">프레임 수를 바꾸면 시트 폭을 그 수로 나눠 프레임 폭을 맞춥니다.</p>}
      <p className="caption">프레임 {sheet.frameWidth}×{sheet.frameHeight}px → 게임 {gamePixels.format(sheet.frameWidth / resolution)}×{gamePixels.format(sheet.frameHeight / resolution)}px</p>
      <div className="pa-durations"><span className="fx-lbl">프레임 시간 (ms)</span>
        {sheet.durations.map((ms, index) => <NumberInput key={index} value={ms} min={20} max={60000} label={`프레임 ${index + 1} 시간 (ms)`} onCommit={(value) => setSheet({ durations: sheet.durations.map((old, i) => i === index ? value : old) })} />)}
        <Button variant="text" onClick={() => setSheet({ durations: sheet.durations.map(() => sheet.durations[0]) })}>모두 첫 프레임 시간으로</Button>
      </div>
      <label className="fx-check"><input type="checkbox" checked={sheet.loop} onChange={(event) => setSheet({ loop: event.target.checked })} />반복 (이 이펙트를 붙인 동작이 끝날 때까지)</label>
      <div className="pa-sheet-fields">
        <label className="xp-field"><span className="fx-lbl">기준점 x</span><NumberInput value={sheet.anchor.x} min={0} max={sheet.frameWidth} label="기준점 x" onCommit={(value) => setSheet({ anchor: { ...sheet.anchor, x: value } })} /></label>
        <label className="xp-field"><span className="fx-lbl">기준점 y</span><NumberInput value={sheet.anchor.y} min={0} max={sheet.frameHeight} label="기준점 y" onCommit={(value) => setSheet({ anchor: { ...sheet.anchor, y: value } })} /></label>
      </div>
      <p className="caption">기준점은 프레임 그림 안의 한 점입니다. 스킬에서 정한 ‘붙는 위치’에 이 점이 오게 그림을 놓습니다.</p>
    </div>
  }
  const params = new Map<string, unknown>(Object.entries(draft.params))
  const num = (key: string): number => { const value = params.get(key); return typeof value === 'number' ? value : 0 }
  const setParam = (key: string, value: unknown): void => onChange({ ...draft, params: { ...draft.params, [key]: value } } as EffectLayer) // same style, one field replaced
  const sparks = draft.style === 'sparks' ? draft.params : null
  const palette = sparks && (<div className="pa-palette">{sparks.colors.map((color, index) => <span key={index} className="pa-swatch">
        <input type="color" aria-label={`색 ${index + 1}`} value={color} onChange={(event) => setParam('colors', sparks.colors.map((old, i) => i === index ? event.target.value : old))} />
        {sparks.colors.length > 1 && <button type="button" className="pa-x" aria-label={`색 ${index + 1} 빼기`} onClick={() => setParam('colors', sparks.colors.filter((_, i) => i !== index))}>×</button>}</span>)}
        {sparks.colors.length < 4 && <Button variant="text" onClick={() => setParam('colors', [...sparks.colors, '#ffffff'])}>색 추가</Button>}</div>)
  return <div className="pa-params">
    {draft.style === 'ring' && <ColorField label="색" value={draft.params.color} onChange={(value) => setParam('color', value)} />}
    {draft.style === 'dust' && <ColorField label="색" value={draft.params.color} onChange={(value) => setParam('color', value)} />}
    {draft.style === 'trail' && <ColorField label="입힐 색" value={draft.params.tint} onChange={(value) => setParam('tint', value)} />}
    {(draft.style === 'slash' || draft.style === 'lines' || draft.style === 'streak') && <ColorField label="색" value={draft.params.color} onChange={(value) => setParam('color', value)} />}
    {draft.style === 'orb' && <>
      <ColorField label="바깥 색" value={draft.params.color} onChange={(value) => setParam('color', value)} />
      <ColorField label="가운데 색" value={draft.params.core} onChange={(value) => setParam('core', value)} />
    </>}
    {draft.style === 'slash' && <p className="caption">각도는 0° = 바라보는 앞, +는 아래쪽입니다. 휘두르기 궤적은 무기 그림과 다른 층(fx.&lt;이름&gt;)에 둡니다.</p>}
    {(draft.style === 'orb' || draft.style === 'streak') && <p className="caption">스킬의 ‘날아가는 몸통 이펙트’로 붙이면 공격 물체를 따라 그려집니다. 수명은 공격 물체 수명 이상으로 두세요. 꼬리는 나아가는 방향 뒤로 끌립니다.</p>}
    {draft.style === 'sparks' && <>
      <label className="xp-field"><span className="fx-lbl">색 출처</span><select className="input" aria-label="색 출처" value={draft.params.colorSource} onChange={(event) => setParam('colorSource', event.target.value === 'target' ? 'target' : 'fixed')}>
        <option value="target">맞는 캐릭터의 색 (없으면 아래 색)</option><option value="fixed">아래 고정 색</option></select></label>
      {draft.params.colorSource === 'target' ? <details>
        <summary>캐릭터 색이 없을 때 쓸 색</summary>
        <p className="caption">캐릭터 색을 읽지 못할 때만 씁니다.</p>
        {palette}
      </details> : <div><span className="fx-lbl">반짝임 색</span>{palette}</div>}
      <label className="xp-field"><span className="fx-lbl">모양</span><select className="input" aria-label="입자 모양" value={draft.params.shape} onChange={(event) => setParam('shape', event.target.value === 'square' ? 'square' : 'star')}>
        <option value="star">반짝임 (작아지는 별)</option><option value="square">파편 (날아가는 조각)</option></select></label>
    </>}
    {(draft.style === 'stroke' ? [] : PARAM_SPECS[draft.style]).map((spec) => <Slider key={spec.key} spec={spec} value={num(spec.key)} onChange={(value) => setParam(spec.key, value)} />)}
  </div>
}

const TRIGGER_LABEL = { inherit: '이펙트를 부른 사건', cast: '시전', hit: '명중', block: '막힘', kill: '쓰러짐', miss: '빗나감', motion: '동작 사건' }
const PALETTE_LABEL = { game: '게임 팔레트', attacker: '공격자 색', target: '피격자 색' }

export function LayerFields({ layer, onChange }: { layer: EffectLayer; onChange: (layer: EffectLayer) => void }) {
  const trigger = layer.trigger
  return <div className="fx-layer-grid">
    <label className="xp-field fx-layer-wide"><span className="fx-lbl">시작 사건</span><select className="input" value={trigger === 'inherit' ? trigger : trigger.kind} onChange={(event) => {
      const kind = EFFECT_EVENTS.find((value) => value === event.target.value)
      onChange({ ...layer, trigger: kind ? { kind } : event.target.value === 'motion' ? { kind: 'motion', id: 'contact' } : 'inherit' })
    }}>{(['inherit', ...EFFECT_EVENTS, 'motion'] as const).map((key) => <option key={key} value={key}>{TRIGGER_LABEL[key]}</option>)}</select></label>
    <label className="xp-field"><span className="fx-lbl">지연 (ms)</span><NumberInput value={layer.delayMs} min={0} max={Number.MAX_SAFE_INTEGER} label="지연 (ms)" onCommit={(delayMs) => onChange({ ...layer, delayMs })} /></label>
    {trigger !== 'inherit' && trigger.kind === 'motion' && <label className="xp-field fx-layer-wide"><span className="fx-lbl">동작 사건 ID</span><input className="input" maxLength={48} value={trigger.id} onChange={(event) => onChange({ ...layer, trigger: { kind: 'motion', id: event.target.value } })} /></label>}
    <label className="xp-field"><span className="fx-lbl">기준점</span><select className="input" value={layer.attach ?? ''} onChange={(event) => {
      const attach = allowedAttach(layer.style).find((value) => value === event.target.value)
      const { attach: _old, ...rest } = layer
      onChange(attach ? { ...rest, attach } : rest)
    }}><option value="">스킬이 정한 위치</option>{allowedAttach(layer.style).map((value) => <option key={value} value={value}>{ATTACH_LABEL[value]}</option>)}</select></label>
    <label className="xp-field"><span className="fx-lbl">움직임</span><select className="input" value={layer.follow} onChange={(event) => onChange({ ...layer, follow: event.target.value === 'anchor' ? 'anchor' : 'world' })}><option value="world">그 자리에 남음</option><option value="anchor">따라감</option></select></label>
    <label className="xp-field"><span className="fx-lbl">앞뒤</span><select className="input" value={layer.order < 0 ? 'behind' : 'front'} onChange={(event) => onChange({ ...layer, order: event.target.value === 'behind' ? -1 : 0 })}><option value="behind">캐릭터 뒤</option><option value="front">캐릭터 앞</option></select></label>
    <label className="xp-field"><span className="fx-lbl">배율</span><input className="input" type="number" min={0.01} step={0.05} value={layer.scale} onChange={(event) => { if (event.target.valueAsNumber > 0) onChange({ ...layer, scale: event.target.valueAsNumber }) }} /></label>
    {(['offsetX', 'offsetY'] as const).map((key, i) => <label className="xp-field" key={key}><span className="fx-lbl">오프셋 {i ? 'Y' : 'X'} (px)</span><input className="input" type="number" step={0.1} value={layer[key]} onChange={(event) => { if (Number.isFinite(event.target.valueAsNumber)) onChange({ ...layer, [key]: event.target.valueAsNumber }) }} /></label>)}
  </div>
}

export function LayerTimeline({ layers }: { layers: readonly EffectLayer[] }) {
  const ends = layers.map((layer) => layer.delayMs + materialLife(layer))
  const total = Math.max(...ends)
  return <section className="fx-layer-timeline" aria-label="층 타임라인">
    <p className="caption">층 타임라인 · 각 시작 사건 기준 · 0–{total}ms</p>
    {layers.map((layer, i) => {
      const text = `${layer.delayMs}–${ends[i]}ms`
      return <div key={layer.id} className="fx-lane"><span className="fx-lane-lbl" title={STYLE_LABEL[layer.style]}>{STYLE_LABEL[layer.style]}</span>
        <div className="fx-lane-track"><span className="fx-ev fx-band soft fx-band-effect" style={{ left: `${layer.delayMs / total * 100}%`, width: `${(ends[i] - layer.delayMs) / total * 100}%` }} title={text}><i>{text}</i></span></div>
      </div>
    })}
  </section>
}

type LayerPreview = { layer: EffectLayer; palettes: EffectPalettes; sheet: string | null; attacker: CharacterView | null }

export function LayerCurves({ layer, palettes, sheet, attacker, onChange }: LayerPreview & { onChange: (layer: EffectLayer) => void }) {
  const life = materialLife(layer)
  return <div className="fx-layer-curves">
    {(['size', 'opacity'] as const).map((key) => <CurveEditor key={key} name={key} life={life} points={layer.curves?.[key]} onChange={(points) => onChange({ ...layer, curves: { ...layer.curves, [key]: points } })}>
      {key === 'size' && <SizeStrip layer={layer} palettes={palettes} sheet={sheet} attacker={attacker} />}
    </CurveEditor>)}
    {layer.style === 'sheet' ? <p className="caption">프레임 이미지는 시트 색 그대로 재생합니다.</p> : <RampEditor stops={layer.colorRamp} palettes={palettes} color={layer.style === 'sparks' ? layer.params.colors[0] : layer.style === 'trail' ? layer.params.tint : layer.params.color} onChange={(colorRamp) => onChange({ ...layer, colorRamp })} />}
  </div>
}

function CurveEditor({ name, life, points, onChange, children }: { name: 'size' | 'opacity'; life: number; points?: CurvePoint[]; onChange: (points?: CurvePoint[]) => void; children?: ReactNode }) {
  const size = name === 'size'
  const label = size ? '크기' : '진하기'
  const [dragHigh, setDragHigh] = useState<number | null>(null)
  const high = dragHigh ?? (size ? Math.max(2, ...((points ?? []).map((point) => point.value * 1.25))) : 1)
  const set = (index: number, next: Partial<CurvePoint>): void => onChange(points?.map((point, i) => i === index ? { ...point, ...next } : point))
  return <details className="fx-layer-curve"><summary>{label} 곡선{points ? '' : ' · 기본 모양'}</summary>
    {points ? <>
      <svg className="fx-layer-plot" viewBox="0 0 220 64" role="img" aria-label={`${label} 곡선 그래프`}>
        <line x1="8" y1="56" x2="212" y2="56" />
        <polyline points={points.map(({ t, value }) => `${8 + t * 204},${56 - value / high * 48}`).join(' ')} />
        {points.map(({ t, value }, i) => {
          const position = { cx: 8 + t * 204, cy: 56 - value / high * 48 }
          if (i !== 1) return <circle key={i} {...position} r="3" />
          return <circle key={i} {...position} r="6" className="fx-curve-handle"
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              setDragHigh(high)
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
              const matrix = event.currentTarget.getScreenCTM()
              if (!matrix) return
              const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
              const t = Math.max(0.01, Math.min(0.99, Math.round((point.x - 8) / 2.04) / 100))
              const value = Math.max(0, Math.min(high, Math.round((56 - point.y) / 48 * high * 100) / 100))
              set(1, { t, value })
            }}
            onLostPointerCapture={() => setDragHigh(null)} />
        })}
      </svg>
      {children}
      <label className="fx-layer-range"><span>가운데 점 {Math.round(points[1].t * life)}ms</span><input type="range" min={0.01} max={0.99} step={0.01} value={points[1].t} onChange={(event) => set(1, { t: event.target.valueAsNumber })} /></label>
      <div className="fx-layer-grid fx-layer-three">{points.map(({ t, value }, i) => <label className="xp-field" key={i}><span className="fx-lbl">{Math.round(t * life)}ms ({size ? '배' : '%'})</span>
        <input className="input" type="number" min={0} max={size ? undefined : 100} step={size ? 0.05 : 1} value={size ? value : Math.round(value * 100)} onChange={(event) => {
          const number = event.target.valueAsNumber
          if (number >= 0 && (size || number <= 100)) set(i, { value: size ? number : number / 100 })
        }} /></label>)}</div>
      <Button variant="text" onClick={() => onChange()}>기본 모양으로</Button>
    </> : <Button variant="text" onClick={() => onChange([{ t: 0, value: 1 }, { t: 0.5, value: size ? 1 : 0.5 }, { t: 1, value: size ? 1 : 0 }])}>{label} 곡선 추가</Button>}
  </details>
}

const STRIP_CELL = 64
const STRIP_FRAMES = 7

function SizeStrip({ layer, palettes, sheet, attacker }: LayerPreview) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const bitmap = useSheetBitmap(layer.style === 'sheet' ? sheet : null)
  const motion = attacker?.motions.find((item) => item.name === 'walk') ?? attacker?.motions[0]
  const figure = useSheetBitmap(layer.style === 'trail' ? motion?.sheet.image ?? null : null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.imageSmoothingEnabled = false
    const effect = withEffectLayers({ id: 'size-preview', name: '', description: '' }, [{ ...layer, delayMs: 0, offsetX: 0, offsetY: 0 }])
    const life = materialLife(layer)
    for (let i = 0; i < STRIP_FRAMES; i++) {
      const left = i * STRIP_CELL
      const origin = { x: left + STRIP_CELL / 2, y: layer.style === 'dust' || layer.style === 'trail' ? STRIP_CELL - 4 : STRIP_CELL / 2 }
      const age = (life - 1) * i / (STRIP_FRAMES - 1)
      ctx.save()
      ctx.beginPath()
      ctx.rect(left, 0, STRIP_CELL, STRIP_CELL)
      ctx.clip()
      drawEffect(ctx, effect, age, origin, {
        seed: 1, scale: 1, flip: false, sheet: bitmap, targetColors: palettes.target ?? [], palettes,
        trailAt: (time) => {
          if (!figure || !motion) return null
          const { frameWidth, frameHeight, frameCount } = motion.sheet
          return { actor: { bitmap: figure, frameWidth, frameHeight }, frame: Math.floor(time / 90) % frameCount,
            x: origin.x - frameWidth / 2, y: origin.y - frameHeight, flip: false }
        }
      })
      ctx.restore()
    }
  }, [layer, bitmap, motion, figure, palettes])
  return <figure className="fx-size-strip">
    <figcaption className="caption">실제 크기 띠 · 1배</figcaption>
    <canvas ref={canvas} width={STRIP_CELL * STRIP_FRAMES} height={STRIP_CELL} role="img" aria-label="시간 순서대로 본 실제 크기" />
  </figure>
}

function RampEditor({ stops, palettes, color, onChange }: { stops?: ColorStop[]; palettes: EffectPalettes; color: string; onChange: (stops?: ColorStop[]) => void }) {
  const set = (index: number, next: Partial<ColorStop>): void => onChange(stops?.map((stop, i) => i === index ? { ...stop, ...next } : stop))
  const add = (): void => {
    if (!stops) { onChange([{ t: 0, color }, { t: 1, color }]); return }
    const end = stops.reduce((best, stop, i) => i > 0 && stop.t - stops[i - 1].t > stops[best].t - stops[best - 1].t ? i : best, 1)
    const t = (stops[end - 1].t + stops[end].t) / 2
    if (t !== stops[end - 1].t && t !== stops[end].t) onChange([...stops.slice(0, end), { t, color: stops[end - 1].color }, ...stops.slice(end)])
  }
  const strip = stops?.map((stop) => `${resolveEffectColor(stop.color, palettes) ?? color} ${stop.t * 100}%`).join(', ')
  return <details className="fx-layer-curve"><summary>색 띠{stops ? '' : ' · 재료 기본색'}</summary>
    {strip && <div className="fx-layer-strip" aria-hidden="true" style={{ background: `linear-gradient(90deg, ${strip})` }} />}
    {stops?.map((stop, index) => {
      const resolved = resolveEffectColor(stop.color, palettes)
      const palette = typeof stop.color === 'string' ? null : stop.color
      const end = index === 0 || index === stops.length - 1
      const swatches = palette ? palettes[palette.palette] ?? [] : []
      return <div className="fx-layer-stop" key={index}>
        <label className="fx-layer-range"><span>위치 {Math.round(stop.t * 100)}%</span>{!end && <input type="range" min={stops[index - 1].t} max={stops[index + 1].t} step="any" value={stop.t} onChange={(event) => {
          const t = event.target.valueAsNumber
          if (t > stops[index - 1].t && t < stops[index + 1].t) set(index, { t })
        }} />}</label>
        <label className="xp-field"><span className="fx-lbl">색 출처</span><select className="input" value={palette?.palette ?? 'literal'} onChange={(event) => {
          const source = EFFECT_PALETTES.find((value) => value === event.target.value)
          if (source) set(index, { color: { palette: source, index: 0 } })
          else set(index, { color: resolved ?? color })
        }}><option value="literal">직접 고른 색</option>{EFFECT_PALETTES.map((value) => <option key={value} value={value}>{PALETTE_LABEL[value]}</option>)}</select></label>
        {palette && !swatches.length ? <label className="xp-field"><span className="fx-lbl">색 자리</span>
          <NumberInput value={palette.index + 1} min={1} max={Number.MAX_SAFE_INTEGER} label="색 자리" onCommit={(number) => set(index, { color: { ...palette, index: number - 1 } })} />
        </label> : palette ? <label className="xp-field"><span className="fx-lbl">색 자리</span><select className="input" value={palette.index} onChange={(event) => set(index, { color: { ...palette, index: Number(event.target.value) } })}>
          {palette.index >= swatches.length && <option value={palette.index}>{palette.index + 1}번 없음</option>}
          {swatches.map((hex, i) => <option key={i} value={i}>{i + 1}번 · {hex}</option>)}
          </select></label> : <ColorField label={`색 띠 ${index + 1}번째 색`} value={resolved ?? color} onChange={(hex) => set(index, { color: hex })} />}
        <span className="fx-layer-swatch caption">{resolved ? <><span style={{ background: resolved }} />{resolved}{!palette && !!palettes.game?.length && !palettes.game.includes(resolved) ? ' · 팔레트 밖' : ''}</> : '색을 읽을 수 없음'}</span>
        {!end && <Button variant="text" onClick={() => onChange(stops.filter((_, i) => i !== index))}>이 색 빼기</Button>}
      </div>
    })}
    <Button variant="text" onClick={add}>{stops ? '색 추가' : '색 띠 추가'}</Button>
    {stops && <Button variant="text" onClick={() => onChange()}>재료 기본색으로</Button>}
  </details>
}

interface EffectPreviewProps {
  effect: EffectFile
  sheet: string | null
  palettes: EffectPalettes
  attacker: CharacterView | null
  target: CharacterView | null
  map: CharacterView | null
  mapName: string
  skill: SkillFile | null
  skills: { id: string; name: string }[]
  skillId: string
  onSkill: (id: string) => void
  /** Space plays and pauses (the page; not the panel over a skill sheet, whose own stage has Space). */
  spaceKey?: boolean
}

/**
 * The preview's parts: the view choices (보기 줄), the picture (stage), play (읽는 줄) and the layer timeline under it.
 * 이펙트 한 장 (Effect-Sheet.dc.html) lays them out itself; the panel over a skill sheet stacks them (EffectPreview).
 */
export interface EffectPreviewParts { view: ReactNode; stage: ReactNode; read: ReactNode; under: ReactNode; canvas: boolean }

type PreviewMode = 'original' | 'actors' | 'map'

/** Sentences the preview used to show, for "?". */
export const EFFECT_PREVIEW_HELP = [
  '원본 크기의 십자 표시는 이펙트가 붙는 위치입니다. 시간 막대를 끌면 그 순간에 멈춥니다.',
  '‘거미와 기사’는 이 이펙트를 쓰는 스킬이 있을 때, ‘게임 바닥’은 등록한 맵이 있을 때 켜집니다.',
  '흩어지는 모양의 시드가 같으면 파편과 먼지 모양이 같습니다.'
]

/** The preview stacked in one column (the panel over a skill sheet). */
export function EffectPreview(props: EffectPreviewProps) {
  const { view, stage, read, under, canvas } = useEffectPreview(props)
  return <div className="fx-effect-stack">
    <div className="fx-stage-bar fx-effect-choices">{view}</div>
    {stage}
    {canvas && <div className="fx-transport pa-transport fx-effect-transport">{read}</div>}
    {/* This panel has no "?" of its own (V2 review P3-8): the cross is named beside the preview, as before. */}
    {canvas && <p className="caption">십자 표시가 이펙트가 붙는 위치</p>}
    {under}
  </div>
}

/** The preview's state and parts; `effect` null (a file that cannot be read) gives empty parts. */
export function useEffectPreview({ effect, sheet, palettes, attacker, target, map, mapName, skill, skills, skillId, onSkill, spaceKey = false }: Omit<EffectPreviewProps, 'effect'> & { effect: EffectFile | null }): EffectPreviewParts {
  const [mode, setMode] = useState<PreviewMode>('original')
  const [scene, setScene] = useState<Scene>('hit')
  const [playhead] = useState(() => new Playhead())
  const [playing, setPlaying] = useState(true)
  const [light, setLight] = useState(false)
  const [seed, setSeed] = useState(1)
  const clock = useRef<EffectClock>({ age: 0, time: null, read: null, draw: () => undefined })
  const preview = mode === 'actors' && !skills.length || mode === 'map' && !mapName ? 'original' : mode
  const motion = attacker?.motions.find((item) => item.name === skill?.motion)
  const targetMotion = target?.motions.find((item) => item.name === 'idle') ?? target?.motions[0]
  const stagePlay = useMemo((): StagePlay | null => skill && effect && ({
    skill: { ...skill, effects: skill.effects.filter((ref) => ref.effect === effect.id) },
    effects: new Map([[effect.id, effect]]),
    sheets: sheet ? new Map([[effect.id, sheet]]) : new Map()
  }), [skill, effect, sheet])
  const mapMotion = map?.motions.find((item) => item.name === 'map-preview') ?? map?.motions[0]
  const mapScale = stagePlay?.skill.effects[0]?.scale ?? 1
  const layers = effect ? effectLayers(effect) : []
  const life = effect ? effectLife(effect, 800) : 0
  const scattered = layers.some((layer) => layer.style === 'dust' || layer.style === 'sparks' || layer.style === 'lines')
  const canvas = preview !== 'actors'
  const keys = useRef({ canvas, toggle: () => setPlaying((value) => !value) })
  keys.current = { canvas, toggle: () => setPlaying((value) => !value) }
  useEffect(() => {
    if (!spaceKey) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || event.repeat || event.metaKey || event.ctrlKey || event.altKey || !keys.current.canvas) return
      // A focused control keeps Space for itself (V1 review P2-7's rule).
      if (isEditableTarget(event.target) || controlTarget(event.target)) return
      if (document.querySelector('section.help') !== null) return
      event.preventDefault()
      keys.current.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [spaceKey])
  if (!effect) return { view: null, stage: null, read: null, under: null, canvas: false }

  const view = <>
    <div className="view-tabs" role="group" aria-label="이펙트 보기">
      <button type="button" className="view-tab" aria-pressed={preview === 'original'} onClick={() => setMode('original')}>원본 크기</button>
      <button type="button" className="view-tab" aria-pressed={preview === 'actors'} disabled={!skills.length} title={skills.length ? undefined : '이 이펙트를 쓰는 스킬이 없습니다'} onClick={() => setMode('actors')}>거미와 기사</button>
      <button type="button" className="view-tab" aria-pressed={preview === 'map'} disabled={!mapName} title={mapName ? undefined : '등록한 맵이 없습니다'} onClick={() => setMode('map')}>게임 바닥</button>
    </div>
    <span className="view-gap" />
    {preview === 'actors' ? <>
      <label className="fx-preview-skill">스킬 <select className="input" value={skillId} onChange={(event) => onSkill(event.target.value)}>
        {skills.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <div className="view-seg" role="group" aria-label="결과">
        <Button variant="segment" pressed={scene === 'miss'} onClick={() => setScene('miss')}>빈 바닥</Button>
        <Button variant="segment" pressed={scene === 'hit'} onClick={() => setScene('hit')}>{target?.displayName ?? '기사'} 명중</Button>
      </div>
    </> : <>
      {preview === 'original' && <div className="view-seg" role="group" aria-label="바탕"><Button variant="segment" pressed={!light} onClick={() => setLight(false)}>어두운 바탕</Button><Button variant="segment" pressed={light} onClick={() => setLight(true)}>밝은 바탕</Button></div>}
      <span className="secondary fx-effect-scale" title={preview === 'map' ? map?.displayName ?? mapName : undefined}>{preview === 'map' ? mapScale : 1}배</span>
    </>}
  </>
  const stage = preview === 'actors' ? stagePlay && attacker && motion && target && targetMotion
    ? <div className="fx-effect-viewport"><StageView playhead={playhead}
        cast={{ attacker: { title: attacker.displayName ?? attacker.name, motion, facesLeft: false },
          target: { title: target.displayName ?? target.name, motion: targetMotion, facesLeft: true }, waiting: null, hitFrame: stagePlay.skill.hitFrame }}
        show={{ scene, seed: 1, profile: stagingToProfile(stagePlay.skill.staging), play: stagePlay, palettes, seekKey: skillId + scene }}
        sound={{ on: false, onSound: () => undefined }}
        extras={{ slot: null }} /></div>
    : <p className="fx-effect-message" role="status">스킬의 공격 동작과 피격자를 읽을 수 없습니다.</p>
    : <EffectCanvas effect={effect} sheet={sheet} palettes={palettes} attacker={attacker} clock={clock} playing={playing} light={light} seed={seed} life={life}
        scale={preview === 'map' ? mapScale : 1} mapImage={preview === 'map' ? mapMotion?.sheet.image ?? null : undefined} />
  const read = canvas ? <>
    <Button className="fx-play" aria-label={playing ? '일시정지' : '재생'} icon={<Icon name={playing ? 'pause' : 'play'} size={14} />} onClick={() => setPlaying((value) => !value)}>
      {playing ? '일시정지' : '재생'}{spaceKey && <Keycap hidden>Space</Keycap>}</Button>
    <input ref={(el) => { clock.current.time = el }} type="range" aria-label="시간 (ms)" min={0} max={life} step={1} defaultValue={0} className="pa-time"
      onChange={(event) => { setPlaying(false); clock.current.age = event.target.valueAsNumber; clock.current.draw() }} />
    <b ref={(el) => { clock.current.read = el }} className="fx-readout" />
    <span className="secondary">수명 {life}ms</span>
  </> : <span className="secondary">수명 {life}ms · 재생은 무대 아래에서</span>
  const under = <div className="fx-effect-under">
    <LayerTimeline layers={layers} />
    {(scattered || layers.some((layer) => layer.style === 'trail') && !attacker?.motions.length) && <div className="pa-preview-notes">
      {layers.some((layer) => layer.style === 'trail') && !attacker?.motions.length && <span className="caption">잔상을 미리 보려면 등록 캐릭터가 필요합니다.</span>}
      {scattered && canvas && <label className="pa-seed">흩어지는 모양의 시드 <NumberInput value={seed} min={0} max={99999} label="미리보기 시드" onCommit={setSeed} /></label>}
    </div>}
  </div>
  return { view, stage, read, under, canvas }
}

/** The canvas loop's state, shared with the 읽는 줄: the time, the slider and readout it writes, and a redraw. */
interface EffectClock { age: number; time: HTMLInputElement | null; read: HTMLElement | null; draw: () => void }

function EffectCanvas({ effect, sheet, palettes, attacker, mapImage, scale, clock, playing, light, seed, life }: Pick<EffectPreviewProps, 'effect' | 'sheet' | 'palettes' | 'attacker'> & {
  mapImage?: string | null; scale: number; clock: { current: EffectClock }; playing: boolean; light: boolean; seed: number; life: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const bitmap = useSheetBitmap(sheet)
  const terrain = useSheetBitmap(mapImage ?? null)
  const layers = effectLayers(effect)
  const hasTrail = layers.some((layer) => layer.style === 'trail')
  const motion = attacker?.motions.find((item) => item.name === 'walk') ?? attacker?.motions.find((item) => item.sheet.frameCount > 1) ?? attacker?.motions[0]
  const figure = useSheetBitmap(hasTrail ? motion?.sheet.image ?? null : null)
  const sheets = layers.filter((layer) => layer.style === 'sheet')
  const width = Math.max(WORLD.w, ...sheets.map(({ sheet }) => Math.ceil(sheet.frameWidth * 2 / (sheet.resolution ?? 1))), figure && motion ? motion.sheet.frameWidth + 48 : 0, terrain?.width ?? 0)
  const height = Math.max(WORLD.h, ...sheets.map(({ sheet }) => Math.ceil(sheet.frameHeight * 2 / (sheet.resolution ?? 1))), figure && motion ? motion.sheet.frameHeight + 20 : 0, terrain?.height ?? 0)
  const ground = height - (WORLD.h - WORLD.ground)

  const draw = useMemo(() => (): void => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    if (ctx.canvas.width !== Math.round(width * dpr) || ctx.canvas.height !== Math.round(height * dpr)) {
      ctx.canvas.width = Math.round(width * dpr)
      ctx.canvas.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = light ? '#e8e8e8' : '#0b0f15'
    ctx.fillRect(0, 0, width, height)
    if (terrain) {
      const x = Math.round((width - terrain.width) / 2)
      const y = Math.round((height - terrain.height) / 2)
      ctx.drawImage(terrain, x, y)
    } else {
      ctx.fillStyle = light ? '#b0b0b0' : '#2b323d'
      ctx.fillRect(0, ground, width, 1)
    }
    const origin = { x: width / 2, y: !terrain && effect.style === 'dust' ? ground : height / 2 }
    ctx.fillStyle = light ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)'
    ctx.fillRect(origin.x - 1, origin.y, 3, 1)
    ctx.fillRect(origin.x, origin.y - 1, 1, 3)
    const trailAt: EffectDrawOptions['trailAt'] = (time) => {
      if (!figure || !motion) return null
      const { frameWidth, frameHeight, frameCount } = motion.sheet
      return { actor: { bitmap: figure, frameWidth, frameHeight }, frame: Math.floor(time / 90) % frameCount,
        x: Math.round((width - frameWidth) * (0.2 + 0.6 * Math.min(1, time / life))),
        y: (terrain ? origin.y : ground) - frameHeight, flip: false }
    }
    const options: EffectDrawOptions = {
      seed, scale, flip: false, targetColors: palettes.target ?? [], sheet: bitmap, palettes, untilEnd: life, trailAt,
      layerOrigin: (layer, _event, time) => {
        const pose = layer.attach === 'attacker' ? trailAt(time) : null
        if (pose) return { x: pose.x + pose.actor.frameWidth / 2, y: pose.y + pose.actor.frameHeight }
        return { ...origin, y: !terrain && (layer.attach === 'ground' || layer.style === 'dust') ? ground : origin.y }
      }
    }
    const age = clock.current.age
    drawEffect(ctx, effect, age, origin, { ...options, pass: 'behind' })
    const pose = trailAt(age)
    if (pose) sprite(ctx, pose.actor, pose.frame, pose.x, pose.y, pose.flip, 0)
    drawEffect(ctx, effect, age, origin, { ...options, pass: 'front' })
  }, [effect, bitmap, terrain, light, seed, motion, figure, life, palettes, width, height, ground, scale])

  const updateReadout = (): void => {
    const { age, time: slider, read } = clock.current
    const time = Math.round(Math.min(age, life))
    if (slider) slider.value = String(time)
    if (read) read.textContent = `${time} / ${life}ms${age >= life ? ' · 끝남' : ''}`
  }
  clock.current.draw = () => { updateReadout(); draw() }

  useEffect(() => {
    let raf = 0
    let last = 0
    const tick = (now: number): void => {
      if (playing) {
        clock.current.age = (clock.current.age + (last ? Math.min(64, now - last) : 0)) % (life + 300)
        last = now
      }
      updateReadout()
      draw()
      if (playing) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, draw, life])

  return <div className="pa-stage fx-effect-canvas">
    <canvas ref={ref} role="img" aria-label={`${effect.name} 미리보기`} style={{ width, height }} />
    {mapImage === null && <span className="caption fx-effect-message" role="status">등록한 맵의 그림을 읽을 수 없습니다.</span>}
  </div>
}
