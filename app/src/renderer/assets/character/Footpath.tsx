import { useEffect, useMemo, useRef, useState } from 'react'
import type { EffectEntry } from '../../../shared/contracts/assets'
import { effectLayers } from '../../../shared/playAssets'
import { effectImageSources, effectSheetKey } from '../../gym/playDraw'
import { useOwnedBitmaps } from '../../gym/stageAssets'
import type { Footpath, PathStyle } from '../../../shared/characterSettings'
import type { SoundEntry } from '../../../shared/sounds'
import { useSoundAudio } from '../sound/useSoundAudio'
import { Button } from '../../ui'
import type { StageLayout } from './stagePicture'

const defaults: Footpath = { enabled: false, width: 3, color: '#ffe184' }

function stampSheet(entry: EffectEntry) {
  if (!entry.baked || !entry.effect) return
  const layers = effectLayers(entry.effect)
  if (layers.length === 1 && !layers[0].hidden && layers[0].style === 'sheet') return layers[0].sheet
}

export function usePathStamp(effects: readonly EffectEntry[] | undefined, id?: string) {
  const entry = effects?.find(item => item.id === id)
  const sources = useMemo(() => new Map(entry ? effectImageSources(entry) : []), [entry])
  const sheets = useOwnedBitmaps(sources)
  const sheet = entry && stampSheet(entry)
  if (!sheet || !id) return
  const image = sheets.get(effectSheetKey(id, sheet.file))
  if (!image) return
  const { frameWidth: w, frameHeight: h } = sheet
  const frame = Math.floor(sheet.frameCount / 2), cols = Math.floor(image.width / w)
  return { image, w, h, x: frame % cols * w, y: Math.floor(frame / cols) * h }
}

/** React's onChange comes at every step of a drag in the color window; the browser's own change event once, when it closes. */
function PathColor({ value, change }: { value: string; change: (color: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const keep = useRef(change)
  keep.current = change
  useEffect(() => {
    const node = input.current
    if (!node) return
    const done = () => { keep.current(node.value); setDraft(null) }
    node.addEventListener('change', done)
    return () => node.removeEventListener('change', done)
  }, [])
  return <input ref={input} type="color" value={draft ?? value} onChange={event => setDraft(event.target.value)} />
}

function LineControls({ value, set, prefix = '' }: { value: PathStyle; set: (edit: Partial<PathStyle>) => void; prefix?: string }) {
  return <>
    <label>{prefix}색 <PathColor value={value.color} change={color => set({ color })} /></label>
    <label>{prefix}굵기 <select value={value.width} onChange={e => set({ width: Number(e.target.value) })}>
      {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}px</option>)}
    </select></label>
  </>
}

function PathSounds({ gameId, sounds, value, set }: {
  gameId: string; sounds: readonly SoundEntry[]; value: Footpath; set: (edit: Partial<Footpath>) => void
}) {
  const audio = useSoundAudio(gameId, [value.blockSound, value.rewindSound].filter((id): id is string => !!id))
  const [looping, setLooping] = useState(false)
  const stop = () => { audio.stop(); setLooping(false) }
  useEffect(() => { if (looping && !audio.isPlaying()) setLooping(false) })
  function pick(key: 'blockSound' | 'rewindSound', label: string) {
    const id = value[key], loop = key === 'rewindSound'
    const playing = loop && looping
    return <div>
      <label>{label}<select value={id ?? ''} onChange={e => { stop(); set({ [key]: e.target.value || undefined }) }}>
        <option value="">소리 없음</option>
        {id && !sounds.some(item => item.id === id) && <option value={id}>찾을 수 없음</option>}
        {sounds.map(item => <option key={item.id} value={item.id}>{item.sound?.name ?? item.id}</option>)}
      </select></label>
      <Button aria-label={label + (playing ? ' 멈추기' : ' 듣기')} disabled={!id || !audio.items.get(id)?.buffer} onClick={() => {
        stop()
        if (!id || playing) return
        audio.unlock()
        if (audio.play(id, 60, 1, loop) && loop) setLooping(true)
      }}>{playing ? '멈추기' : '듣기'}</Button>
    </div>
  }
  return <div className="cs-path-sounds">{pick('blockSound', '막힐 때')}{pick('rewindSound', '되감는 동안')}</div>
}

export function FootpathPanel({ value = defaults, effects, gameId, sounds, change, close }: {
  gameId: string; sounds: readonly SoundEntry[]
  effects: readonly EffectEntry[]
  value?: Footpath; change: (next: Footpath) => void; close: () => void
}) {
  const stitch = value.stitch ?? { enabled: false, width: 2, color: '#8192b7' }
  const setStitch = (edit: Partial<PathStyle>) => set({ stitch: { ...stitch, ...edit } })
  const options = effects.filter(stampSheet)
  const set = (edit: Partial<Footpath>) => change({ ...value, ...edit })
  return <div className="cs-keys cs-path" role="group" aria-label="지나온 길 설정"
    onChange={event => { if (event.target instanceof HTMLElement) event.target.blur() }}>
    <div><strong>지나온 길에 선 남기기</strong>
      <Button pressed={value.enabled} onClick={() => set({ enabled: !value.enabled })}>{value.enabled ? '켜짐' : '꺼짐'}</Button>
      <span>← → 걸어서 확인</span>
      <Button onClick={close}>닫기</Button>
    </div>
    {value.enabled && <>
      <div>
        <LineControls value={value} set={set} />
        <label>남는 시간 <select value={value.short ? 'short' : 'room'} onChange={e => set({ short: e.target.value === 'short' })}>
          <option value="short" disabled={value.blocks}>잠깐 · 2초</option><option value="room">방을 나갈 때까지</option>
        </select></label>
      </div>
      <div>
        <label><input type="checkbox" checked={!!value.knots} onChange={e => set({ knots: e.target.checked })} />주운 곳에 매듭</label>
        <label><input type="checkbox" disabled={value.short} checked={!!value.blocks} onChange={e => set({ blocks: e.target.checked })} />지나온 선은 다시 못 지나감</label>
      </div>
      {(options.length > 0 || value.effect) && <label>한 칸마다 찍을 그림
        <select value={value.effect ?? ''} onChange={e => set({ effect: e.target.value || undefined })}>
          <option value="">없음</option>
          {value.effect && !options.some(item => item.id === value.effect) && <option value={value.effect}>찾을 수 없음</option>}
          {options.map(item => <option key={item.id} value={item.id}>{item.effect?.name} · 가운데 컷</option>)}
        </select>
      </label>}
      {value.short && <small>선을 막으려면 남는 시간을 「방을 나갈 때까지」로 바꾸세요.</small>}
      {value.blocks && <PathSounds gameId={gameId} sounds={sounds} value={value} set={set} />}
      {value.blocks && <small>되짚으면 선이 감기고 주운 것이 돌아옵니다. 잠깐만 남기려면 선 막기를 끄세요.</small>}
    </>}
    <div>
      <label><input type="checkbox" checked={stitch.enabled} onChange={e => setStitch({ enabled: e.target.checked })} />다닐 칸 점선</label>
      {stitch.enabled && <LineControls value={stitch} prefix="점선 " set={setStitch} />}
    </div>
  </div>
}

export type Step = { x: number; time: number; start: boolean; distance: number }

export function drawFootpath(ctx: CanvasRenderingContext2D, steps: Step[], path: Footpath | undefined,
  { floor, zoom }: StageLayout, x: number, air: boolean, now: number, cell: number, stamp: ReturnType<typeof usePathStamp>) {
  if (path?.stitch?.enabled) {
    const { color, width } = path.stitch
    ctx.fillStyle = color
    for (let i = 2; i * zoom < ctx.canvas.width; i += 8)
      ctx.fillRect(i * zoom, floor - Math.floor(width / 2) * zoom, 4 * zoom, width * zoom)
  }
  if (!path?.enabled || now < (steps.at(-1)?.time ?? 0)) steps.length = 0
  if (!path?.enabled) return
  if (path.short) while (steps.length && steps[0].time < now - 2000) steps.shift()
  const last = steps.at(-1), before = steps.at(-2)
  if (air) {
    if (last && !last.start) steps.push({ x, time: now, start: true, distance: 0 })
  } else if (!last || last.start || last.x !== x) {
    const back = last && before && !last.start && !before.start && (last.x - before.x) * (x - last.x) < 0
    if (back && path.blocks) steps.pop()
    else if (!path.short && before && !before.start && last && !last.start && !back) steps.pop()
    const from = steps.at(-1)
    const distance = from && !from.start ? from.distance + Math.abs(x - from.x) : 0
    steps.push({ x, time: now, start: false, distance })
  }
  ctx.fillStyle = path.color
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1], b = steps[i]
    if (a.start || b.start) continue
    ctx.fillRect(Math.round(Math.min(a.x, b.x)) * zoom, floor - Math.floor(path.width / 2) * zoom,
      (Math.abs(Math.round(b.x) - Math.round(a.x)) + 1) * zoom, path.width * zoom)
  }
  if (!stamp) return
  const scale = cell * 0.65 / Math.max(stamp.w, stamp.h)
  const w = Math.round(stamp.w * scale), h = Math.round(stamp.h * scale)
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1], b = steps[i]
    if (a.start || b.start) continue
    for (let d = (Math.floor(a.distance / cell) + 1) * cell; d <= b.distance; d += cell) {
      const x = a.x + Math.sign(b.x - a.x) * (d - a.distance)
      ctx.drawImage(stamp.image, stamp.x, stamp.y, stamp.w, stamp.h,
        Math.round(x - w / 2) * zoom, floor - Math.floor(h / 2) * zoom, w * zoom, h * zoom)
    }
  }
}
