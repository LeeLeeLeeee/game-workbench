import { useEffect, useMemo, useRef, useState } from 'react'
import type { CharacterRow, CharacterView, EffectEntry } from '../../../shared/types'
import { canonical, effectLife, HEX, PARAM_SPECS, parseEffect, STYLE_LABEL, type EffectFile, type NumSpec, type SheetSpec } from '../../../shared/playAssets'
import { Button, Icon } from '../../ui'
import { useUnsaved } from '../../control/appControl'
import { decodeImage, drawEffect } from '../../gym/playDraw'
import { sprite } from '../../gym/effectsDraw'
import { NumberInput } from '../../gym/StageView'
import { useSheetBitmap } from '../sprite'
import './play.css'

const WORLD = { w: 160, h: 112, ground: 92 }

type Status = { kind: 'saved' } | { kind: 'dirty' } | { kind: 'error'; message: string } | { kind: 'done'; message: string }

/** Save state shown next to the actions: 변경됨 / 저장됨 / 저장 실패. */
export function StatusLine({ status, external, onReload }: { status: Status; external: boolean; onReload: () => void }) {
  return <span className="pa-status" role="status">
    {status.kind === 'dirty' ? '저장 안 한 변경 있음' : status.kind === 'error' ? `저장 실패 · ${status.message}` : status.kind === 'done' ? status.message : '저장됨'}
    {external && <> · 파일이 밖에서 바뀌었습니다 <Button variant="text" onClick={onReload}>파일 내용 불러오기</Button></>}
  </span>
}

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

export function EffectEditor({ gameId, entry, characters, onClose, onOpenSkill, onGym, onDuplicated, onDeleted }: {
  gameId: string; entry: EffectEntry; characters: CharacterRow[]; onClose: () => void
  onOpenSkill: (id: string) => void; onGym: (id: string) => void; onDuplicated: (id: string) => void; onDeleted: () => void
}) {
  const [draft, setDraft] = useState<EffectFile | null>(entry.effect)
  const [saved, setSaved] = useState(entry.effect ? canonical(entry.effect) : '')
  const [status, setStatus] = useState<Status>({ kind: 'saved' })
  const [imported, setImported] = useState<{ width: number; height: number; image: string } | null>(null)
  const fileVersion = entry.effect ? canonical(entry.effect) : entry.problem ?? ''
  const dirty = draft !== null && canonical(draft) !== saved || imported !== null
  const external = dirty && fileVersion !== saved && entry.effect !== null
  useUnsaved(`effect:${entry.id}`, `이펙트 ‘${draft?.name ?? entry.id}’ 저장 안 한 변경`, dirty, { gameId, tab: 'assets' })

  // A changed file replaces the editor only when nothing is unsaved; otherwise the banner offers to load it.
  useEffect(() => {
    if (dirty || !entry.effect) return
    setDraft(entry.effect)
    setSaved(canonical(entry.effect))
  }, [fileVersion]) // reacts to the file only; unsaved edits are kept
  useEffect(() => { setStatus(dirty ? { kind: 'dirty' } : (current) => current.kind === 'done' ? current : { kind: 'saved' }) }, [dirty])

  const leave = (): void => { if (!dirty || window.confirm('저장하지 않은 변경이 있습니다. 버리고 나갈까요?')) onClose() }
  const reload = (): void => { if (entry.effect) { setDraft(entry.effect); setSaved(canonical(entry.effect)); setImported(null) } }
  const save = async (): Promise<void> => {
    if (!draft) return
    const result = await window.wb.saveEffect(gameId, draft, imported !== null)
    if (!result.ok) { setStatus({ kind: 'error', message: result.message }); return }
    setSaved(canonical(draft))
    setImported(null)
    setStatus({ kind: 'done', message: `저장했습니다 · ${entry.dir}/effect.json${entry.usedBy.length ? ` · 이 이펙트를 쓰는 스킬 ${entry.usedBy.length}개에도 반영됩니다` : ''}` })
  }

  if (!draft) {
    return <main className="detail-col pa-page" aria-label="이펙트 편집">
      <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={onClose}>에셋 목록</Button>
      <h1 className="h-section">{entry.id}</h1>
      <p role="alert" className="fx-problem">이 이펙트 파일을 읽을 수 없습니다: {entry.problem}</p>
      <p className="caption">파일을 자동으로 고치거나 기본값으로 덮어쓰지 않습니다. 파일 위치에서 effect.json을 고치거나 복구하세요.</p>
      <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치 열기</Button>
    </main>
  }

  const set = (next: EffectFile): void => setDraft(next)
  const problems = (() => { const parsed = parseEffect(draft); return parsed.ok ? [] : parsed.problems })()
  return <main className="detail-col pa-page" aria-label="이펙트 편집">
    <div className="pa-head">
      <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={leave}>에셋 목록</Button>
      <div className="pa-title"><div className="eyebrow">이펙트 · {STYLE_LABEL[draft.style]} · <span className="mono">{draft.id}</span></div><h1 className="h-section">{draft.name}</h1></div>
      <StatusLine status={status} external={external} onReload={reload} />
      <div className="pa-actions">
        <Button variant="primary" disabled={!dirty || problems.length > 0} onClick={() => void save()}>저장</Button>
        <Button disabled={!dirty} onClick={reload}>되돌리기</Button>
        <Button onClick={() => { if (dirty && !window.confirm('저장하지 않은 변경은 복제에 들어가지 않습니다. 계속할까요?')) return; void window.wb.duplicateEffect(gameId, draft.id).then((result) => result.ok ? onDuplicated(result.id) : setStatus({ kind: 'error', message: result.message })) }}>복제</Button>
        <Button onClick={() => { if (!window.confirm(`이펙트 “${draft.name}”을 지울까요? 파일이 삭제됩니다.`)) return; void window.wb.deleteEffect(gameId, draft.id).then((result) => result.ok ? onDeleted() : setStatus({ kind: 'error', message: result.message })) }}>삭제</Button>
        <Button onClick={() => { if (dirty) setStatus({ kind: 'error', message: 'Gym은 저장된 파일을 읽습니다. 먼저 저장하세요.' }); else onGym(draft.id) }}>Gym에서 시험</Button>
      </div>
    </div>
    <div className="pa-grid">
      <aside className="pa-settings" aria-label="이펙트 설정">
        <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="이펙트 이름" maxLength={40} value={draft.name} onChange={(event) => set({ ...draft, name: event.target.value })} /></label>
        <label className="xp-field"><span className="fx-lbl">설명</span><textarea className="input" rows={2} aria-label="이펙트 설명" maxLength={300} value={draft.description} onChange={(event) => set({ ...draft, description: event.target.value })} /></label>
        <ParamsEditor gameId={gameId} draft={draft} onChange={set} imported={imported} onImported={setImported} existing={entry.sheetImage} />
        {problems.length > 0 && <ul className="pa-problems" role="alert">{problems.map((item) => <li key={item}>{item}</li>)}</ul>}
        {entry.problem && entry.effect && <p className="caption fx-problem">{entry.problem}</p>}
      </aside>
      <section className="pa-center" aria-label="이펙트 미리보기">
        <EffectPreview gameId={gameId} effect={draft} sheet={imported?.image ?? entry.sheetImage} characters={characters} />
      </section>
      <aside className="pa-side" aria-label="사용과 파일">
        <section className="fx-panel"><h2 className="h-card">사용 중인 스킬 {entry.usedBy.length}</h2>
          {entry.usedBy.length ? <ul className="pa-links">{entry.usedBy.map((skill) => <li key={skill.id}><Button variant="text" onClick={() => onOpenSkill(skill.id)}>{skill.name}</Button></li>)}</ul>
            : <p className="caption">아직 이 이펙트를 쓰는 스킬이 없습니다. 스킬 편집에서 참조로 추가하세요.</p>}
          <p className="caption">스킬은 이 정의를 ID로 참조합니다. 저장하면 모든 사용처에 반영되고, 스킬의 위치·크기 보정은 스킬에 따로 남습니다.</p>
        </section>
        <section className="fx-panel"><h2 className="h-card">파일</h2>
          <p className="caption mono">{entry.dir}/effect.json{draft.style === 'sheet' ? ' · sheet.png' : ''}</p>
          <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치 열기</Button>
          {entry.aseprite && <Button onClick={() => void window.wb.openEffectAseprite(gameId, draft.id)}>Aseprite로 열기</Button>}
        </section>
      </aside>
    </div>
  </main>
}

function ParamsEditor({ gameId, draft, onChange, imported, onImported, existing }: {
  gameId: string; draft: EffectFile; onChange: (next: EffectFile) => void
  imported: { width: number; height: number; image: string } | null; onImported: (next: { width: number; height: number; image: string } | null) => void; existing: string | null
}) {
  const [message, setMessage] = useState('')
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const source = imported?.image ?? existing
  useEffect(() => {
    if (!source) { setSize(null); return }
    let alive = true
    void decodeImage(source).then((bitmap) => { if (alive) setSize(bitmap ? { width: bitmap.width, height: bitmap.height } : null) })
    return () => { alive = false }
  }, [source])
  if (draft.style === 'sheet') {
    const sheet = draft.sheet
    const setSheet = (next: Partial<SheetSpec>): void => {
      const merged = { ...sheet, ...next }
      const durations = Array.from({ length: merged.frameCount }, (_, index) => merged.durations[index] ?? merged.durations[merged.durations.length - 1] ?? 100)
      onChange({ ...draft, sheet: { ...merged, durations } })
    }
    const mismatch = size && (size.width !== sheet.frameWidth * sheet.frameCount || size.height !== sheet.frameHeight)
    return <div className="pa-params">
      <div className="pa-row"><Button onClick={() => void window.wb.importEffectSheet(gameId, draft.id).then((result) => {
        if (result === null) return
        if (!result.ok) { setMessage(result.message); return }
        setMessage(`가져옴 ${result.width}×${result.height}. 프레임 정보를 맞춘 뒤 저장하면 이펙트 폴더에 sheet.png로 복사됩니다. 원본 파일은 그대로입니다.`)
        onImported(result)
      })}>PNG 시트 가져오기</Button>{imported && <Button variant="text" onClick={() => { onImported(null); setMessage('가져온 시트를 취소했습니다.') }}>가져오기 취소</Button>}</div>
      {message && <p className="caption" role="status">{message}</p>}
      {!source && <p className="caption fx-problem">아직 시트가 없습니다. 가로로 프레임을 이은 PNG를 가져오세요.</p>}
      {size && <p className={`caption${mismatch ? ' fx-problem' : ''}`}>시트 {size.width}×{size.height} · 프레임 {sheet.frameWidth}×{sheet.frameHeight} × {sheet.frameCount} = {sheet.frameWidth * sheet.frameCount}×{sheet.frameHeight}{mismatch ? ' · 크기가 맞지 않아 저장할 수 없습니다. 시트를 임의로 자르지 않습니다.' : ''}</p>}
      <div className="pa-trio">
        <label className="xp-field"><span className="fx-lbl">프레임 폭</span><NumberInput value={sheet.frameWidth} min={1} max={1024} label="프레임 폭" onCommit={(value) => setSheet({ frameWidth: value })} /></label>
        <label className="xp-field"><span className="fx-lbl">높이</span><NumberInput value={sheet.frameHeight} min={1} max={1024} label="프레임 높이" onCommit={(value) => setSheet({ frameHeight: value })} /></label>
        <label className="xp-field"><span className="fx-lbl">프레임 수</span><NumberInput value={sheet.frameCount} min={1} max={64} label="프레임 수" onCommit={(value) => setSheet({ frameCount: value })} /></label>
      </div>
      {size && <Button variant="text" onClick={() => setSheet({ frameHeight: size.height, frameCount: Math.max(1, Math.round(size.width / Math.max(1, size.height))), frameWidth: size.height })}>정사각 프레임으로 맞추기 (폭 = 높이 {size.height})</Button>}
      <div className="pa-durations"><span className="fx-lbl">프레임 시간 (ms)</span>
        {sheet.durations.map((ms, index) => <NumberInput key={index} value={ms} min={20} max={60000} label={`프레임 ${index + 1} 시간 (ms)`} onCommit={(value) => setSheet({ durations: sheet.durations.map((old, i) => i === index ? value : old) })} />)}
        <Button variant="text" onClick={() => setSheet({ durations: sheet.durations.map(() => sheet.durations[0]) })}>모두 첫 프레임 시간으로</Button>
      </div>
      <label className="fx-check"><input type="checkbox" checked={sheet.loop} onChange={(event) => setSheet({ loop: event.target.checked })} />반복 (붙은 동작이 끝날 때까지)</label>
      <div className="pa-trio">
        <label className="xp-field"><span className="fx-lbl">기준점 x</span><NumberInput value={sheet.anchor.x} min={0} max={sheet.frameWidth} label="기준점 x" onCommit={(value) => setSheet({ anchor: { ...sheet.anchor, x: value } })} /></label>
        <label className="xp-field"><span className="fx-lbl">기준점 y</span><NumberInput value={sheet.anchor.y} min={0} max={sheet.frameHeight} label="기준점 y" onCommit={(value) => setSheet({ anchor: { ...sheet.anchor, y: value } })} /></label>
      </div>
      <p className="caption">기준점은 프레임 안의 픽셀로, 스킬에서 정한 붙는 위치에 놓입니다.</p>
    </div>
  }
  const params = new Map<string, unknown>(Object.entries(draft.params))
  const num = (key: string): number => { const value = params.get(key); return typeof value === 'number' ? value : 0 }
  const setParam = (key: string, value: unknown): void => onChange({ ...draft, params: { ...draft.params, [key]: value } } as EffectFile) // same style, one field replaced
  return <div className="pa-params">
    {draft.style === 'ring' && <ColorField label="색" value={draft.params.color} onChange={(value) => setParam('color', value)} />}
    {draft.style === 'dust' && <ColorField label="색" value={draft.params.color} onChange={(value) => setParam('color', value)} />}
    {draft.style === 'trail' && <ColorField label="입힐 색" value={draft.params.tint} onChange={(value) => setParam('tint', value)} />}
    {draft.style === 'sparks' && <>
      <label className="xp-field"><span className="fx-lbl">색 출처</span><select className="input" aria-label="색 출처" value={draft.params.colorSource} onChange={(event) => setParam('colorSource', event.target.value === 'target' ? 'target' : 'fixed')}>
        <option value="target">맞는 캐릭터의 색 (없으면 아래 색)</option><option value="fixed">아래 고정 색</option></select></label>
      <div className="pa-palette">{draft.params.colors.map((color, index) => <span key={index} className="pa-swatch">
        <input type="color" aria-label={`색 ${index + 1}`} value={color} onChange={(event) => setParam('colors', draft.params.colors.map((old, i) => i === index ? event.target.value : old))} />
        {draft.params.colors.length > 1 && <button type="button" className="pa-x" aria-label={`색 ${index + 1} 빼기`} onClick={() => setParam('colors', draft.params.colors.filter((_, i) => i !== index))}>×</button>}</span>)}
        {draft.params.colors.length < 4 && <Button variant="text" onClick={() => setParam('colors', [...draft.params.colors, '#ffffff'])}>색 추가</Button>}</div>
      <label className="xp-field"><span className="fx-lbl">모양</span><select className="input" aria-label="입자 모양" value={draft.params.shape} onChange={(event) => setParam('shape', event.target.value === 'square' ? 'square' : 'star')}>
        <option value="star">반짝임 (작아지는 별)</option><option value="square">파편 (날아가는 조각)</option></select></label>
    </>}
    {PARAM_SPECS[draft.style].map((spec) => <Slider key={spec.key} spec={spec} value={num(spec.key)} onChange={(value) => setParam(spec.key, value)} />)}
  </div>
}

function EffectPreview({ gameId, effect, sheet, characters }: { gameId: string; effect: EffectFile; sheet: string | null; characters: CharacterRow[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const timeRef = useRef<HTMLInputElement>(null)
  const readRef = useRef<HTMLSpanElement>(null)
  const age = useRef(0)
  const [playing, setPlaying] = useState(true)
  const [fit, setFit] = useState(true)
  const [light, setLight] = useState(false)
  const [seed, setSeed] = useState(1)
  const [width, setWidth] = useState(0)
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [refName, setRefName] = useState(characters[0]?.name ?? '')
  const [refView, setRefView] = useState<CharacterView | null>(null)
  const refMotion = refView?.motions.find((m) => m.name === 'walk') ?? refView?.motions.find((m) => m.sheet.frameCount > 1) ?? refView?.motions[0] ?? null
  const refBitmap = useSheetBitmap(effect.style === 'trail' ? refMotion?.sheet.image ?? null : null)
  const life = effectLife(effect, 800)
  const scale = fit ? Math.max(1, Math.floor(Math.min(width / WORLD.w, 420 / WORLD.h))) : 1

  useEffect(() => {
    if (!sheet) { setBitmap(null); return }
    let alive = true
    void decodeImage(sheet).then((next) => { if (alive) setBitmap(next) })
    return () => { alive = false }
  }, [sheet])
  useEffect(() => {
    if (effect.style !== 'trail' || !refName) return
    let alive = true
    void window.wb.getCharacter(gameId, refName).then((next) => { if (alive) setRefView(next) })
    return () => { alive = false }
  }, [gameId, refName, effect.style])
  useEffect(() => {
    const element = wrap.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const draw = useMemo(() => (): void => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    if (ctx.canvas.width !== WORLD.w * scale * dpr) { ctx.canvas.width = WORLD.w * scale * dpr; ctx.canvas.height = WORLD.h * scale * dpr }
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = light ? '#e8e8e8' : '#0b0f15'
    ctx.fillRect(0, 0, WORLD.w, WORLD.h)
    ctx.fillStyle = light ? '#b0b0b0' : '#2b323d'
    ctx.fillRect(0, WORLD.ground, WORLD.w, 1)
    const a = age.current
    const origin = { x: 80, y: effect.style === 'dust' ? WORLD.ground : effect.style === 'sheet' ? 64 : 56 }
    // Attach point marker: a 3px cross (ground for dust).
    ctx.fillStyle = light ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)'
    ctx.fillRect(origin.x - 1, origin.y, 3, 1)
    ctx.fillRect(origin.x, origin.y - 1, 1, 3)
    if (effect.style === 'trail') {
      if (!refBitmap || !refMotion) return
      const { frameWidth: w, frameHeight: h, frameCount } = refMotion.sheet
      const p = effect.params
      const x = (t: number): number => Math.round(16 + (WORLD.w - w - 32) * Math.min(1, Math.max(0, t / p.lifeMs)))
      const frame = (t: number): number => Math.floor(t / 90) % frameCount
      const actor = { bitmap: refBitmap, frameWidth: w, frameHeight: h }
      const n = Number.parseInt(p.tint.slice(1), 16)
      for (let k = p.count; k >= 1; k--) {
        const earlier = a - k * p.gapMs
        if (earlier < 0) continue
        sprite(ctx, actor, frame(earlier), x(earlier), WORLD.ground - h, false, p.tintAmount / 100, (p.alpha / 100) * (1 - (k - 1) / p.count), `${n >> 16},${(n >> 8) & 255},${n & 255}`)
      }
      sprite(ctx, actor, frame(a), x(a), WORLD.ground - h, false, 0)
      return
    }
    drawEffect(ctx, effect, a, origin, { seed, scale: 1, flip: false, targetColors: ['#ffd27a', '#ff9a3c', '#ffffff'], sheet: bitmap })
  }, [effect, bitmap, light, scale, seed, refBitmap, refMotion])

  useEffect(() => {
    let raf = 0
    let last = 0
    const total = life + 300
    const tick = (now: number): void => {
      if (playing) {
        age.current = (age.current + (last ? Math.min(64, now - last) : 0)) % total
        last = now
      }
      if (timeRef.current) timeRef.current.value = String(Math.round(Math.min(age.current, life)))
      if (readRef.current) readRef.current.textContent = `${Math.round(age.current)} / ${life}ms${age.current >= life ? ' · 끝남' : ''}`
      draw()
      if (playing) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, draw, life])

  return <>
    <div className="pa-stage" ref={wrap}>
      <canvas ref={ref} role="img" aria-label={`${effect.name} 미리보기`} style={{ width: WORLD.w * scale, height: WORLD.h * scale }} />
    </div>
    <div className="fx-transport pa-transport">
      <Button variant="icon" className="fx-play" aria-label={playing ? '일시정지' : '재생'} icon={<Icon name={playing ? 'pause' : 'play'} />} onClick={() => setPlaying((value) => !value)} />
      <input ref={timeRef} type="range" aria-label="시간 (ms)" min={0} max={life} step={10} defaultValue={0} className="pa-time"
        onChange={(event) => { setPlaying(false); age.current = Number(event.target.value); draw(); if (readRef.current) readRef.current.textContent = `${age.current} / ${life}ms` }} />
      <span ref={readRef} className="caption fx-readout" />
      <span className="fx-grow" />
      <div className="fx-seg" role="group" aria-label="배율"><Button variant="segment" pressed={!fit} onClick={() => setFit(false)}>1×</Button><Button variant="segment" pressed={fit} onClick={() => setFit(true)}>맞춰 보기 {scale}×</Button></div>
      <div className="fx-seg" role="group" aria-label="바탕"><Button variant="segment" pressed={!light} onClick={() => setLight(false)}>어두운 바탕</Button><Button variant="segment" pressed={light} onClick={() => setLight(true)}>밝은 바탕</Button></div>
    </div>
    <div className="pa-preview-notes">
      <span className="caption">시작 → {effect.style === 'ring' ? '퍼짐 → 옅어짐' : effect.style === 'dust' ? '바닥에서 옆으로 퍼짐·떠오름 → 사라짐' : effect.style === 'sparks' ? '튀어 오름 → 떨어지며 사라짐' : effect.style === 'trail' ? '이동하는 동안 뒤에 남음 → 사라짐' : '프레임 순서대로'} · 수명 {life}ms · 가운데 표시가 붙는 위치</span>
      {(effect.style === 'dust' || effect.style === 'sparks') && <label className="pa-seed">시드 <NumberInput value={seed} min={0} max={99999} label="미리보기 시드" onCommit={setSeed} /></label>}
      {effect.style === 'trail' && <label className="xp-field pa-ref"><span className="fx-lbl">참조 캐릭터 (미리보기만, 파일에 넣지 않음)</span>
        <select className="input" aria-label="참조 캐릭터" value={refName} onChange={(event) => setRefName(event.target.value)}>{characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>}
    </div>
  </>
}
