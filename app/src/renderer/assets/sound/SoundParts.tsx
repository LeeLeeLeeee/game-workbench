import { useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { MAX_PITCH, type DroppedSound, type SoundAnalysis } from '../../../shared/sounds'

/** What to look at before a sound is used, the most important first. */
export const soundWarnings = ({ silent, late, hot }: SoundAnalysis): string[] => [silent ? '무음' : '', late ? '앞 무음 김' : '', hot ? '소리 왜곡 가능' : ''].filter(Boolean)

/** A sound as bars, small enough for a card. */
export function SoundWave({ waveform, width, height }: { waveform: readonly number[] | undefined; width: number; height: number }) {
  const bars = Math.floor(width / 3)
  const peaks = Array.from({ length: bars }, (_, bar) => Math.max(0, ...(waveform ?? []).slice(Math.floor(bar * (waveform?.length ?? 0) / bars), Math.ceil((bar + 1) * (waveform?.length ?? 0) / bars))))
  const top = Math.max(...peaks, 0.0001)
  return <svg className="snd-wave" width={width} height={height} aria-hidden="true">
    {peaks.map((peak, bar) => { const tall = Math.max(1, peak / top * height); return <rect key={bar} x={bar * 3} y={(height - tall) / 2} width="2" height={tall} /> })}
  </svg>
}

/** How loud: dragged or moved with the arrow keys, and kept when it is let go. */
export function VolumeBar({ label, value, disabled, onPull, onValue }: {
  label: string; value: number; disabled?: boolean
  /** While it is dragged, before it is kept. */
  onPull?: (value: number) => void
  onValue: (value: number) => void
}) {
  const [pulled, setPulled] = useState<number | null>(null)
  const latest = useRef<number | null>(null)
  const shown = pulled ?? value
  const keep = (): void => {
    const next = latest.current
    latest.current = null
    setPulled(null)
    if (next !== null && next !== value) onValue(next)
  }
  return <input type="range" className="snd-volume" min={0} max={100} step={5} aria-label={label} aria-valuetext={`${shown}%`} title={`${label} ${shown}%`} disabled={disabled} value={shown}
    onPointerDown={(event) => event.stopPropagation()}
    onChange={(event) => { latest.current = Number(event.target.value); setPulled(latest.current); onPull?.(latest.current) }}
    onPointerUp={keep} onKeyUp={keep} onBlur={keep} />
}

const SOUND_FILE = /\.(wav|ogg)$/i

/** Lets sound files be dropped from the Finder on whatever takes these handlers. */
export function useSoundDrop(onFiles: (files: DroppedSound[]) => void, onWrong: () => void) {
  const [over, setOver] = useState(false)
  const hasFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')
  // A file let go beside the place would otherwise open in the window, over the app.
  useEffect(() => {
    const keepOut = (event: globalThis.DragEvent): void => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'none'
    }
    window.addEventListener('dragover', keepOut)
    window.addEventListener('drop', keepOut)
    return () => { window.removeEventListener('dragover', keepOut); window.removeEventListener('drop', keepOut) }
  }, [])
  return { over, handlers: {
    onDragOver: (event: DragEvent): void => {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setOver(true)
    },
    onDragLeave: (event: DragEvent): void => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false) },
    onDrop: (event: DragEvent): void => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setOver(false)
      const files = [...event.dataTransfer.files].filter(({ name }) => SOUND_FILE.test(name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      if (!files.length) { onWrong(); return }
      void Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))).then(onFiles)
    }
  } }
}

/** The height of the lane the pitch is drawn in. */
const LANE = 52
const PER_PERCENT = LANE / 2 / (MAX_PITCH + 5)
const SHOWN_PLAYS = 10

export interface SoundPlay { file: number; rate: number }

/** The last plays, each as high as it sounded, and the handle that sets how far they may go. */
export function PitchLane({ pitch, plays, disabled, onPitch }: { pitch: number; plays: readonly SoundPlay[]; disabled?: boolean; onPitch: (pitch: number) => void }) {
  const [pulled, setPulled] = useState<number | null>(null)
  const shown = pulled ?? pitch
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const within = (value: number): number => Math.max(0, Math.min(MAX_PITCH, Math.round(value)))
  const pull = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0 || disabled) return
    event.stopPropagation()
    const { clientY, pointerId } = event
    let next = pitch
    const move = (at: PointerEvent): void => { if (at.pointerId === pointerId) { next = within(pitch - (at.clientY - clientY) / PER_PERCENT); setPulled(next) } }
    const finish = (at: PointerEvent): void => {
      if (at.pointerId !== pointerId) return
      stop.current?.()
      setPulled(null)
      if (at.type === 'pointerup' && next !== pitch) onPitch(next)
    }
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      stop.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }
  return <span className="snd-pitch-group">
    <span className="snd-lane" style={{ height: LANE }}>
      <i style={{ top: LANE / 2 - shown * PER_PERCENT, height: Math.max(1, shown * 2 * PER_PERCENT) }} />
      {plays.slice(-SHOWN_PLAYS).map(({ file, rate }, index, all) => <b key={index} data-last={index === all.length - 1 || undefined}
        style={{ left: 4 + index * 20, top: LANE / 2 - (rate - 1) * 100 * PER_PERCENT }}>{file + 1}</b>)}
      <button type="button" role="slider" className="snd-pitch" aria-label="높낮이 폭" aria-valuemin={0} aria-valuemax={MAX_PITCH} aria-valuenow={shown} aria-valuetext={`위아래로 ${shown}%`}
        title="위아래로 끌어서 높낮이 폭 바꾸기" disabled={disabled} style={{ top: LANE / 2 - shown * PER_PERCENT }} onPointerDown={pull}
        onKeyDown={(event) => {
          const way = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key]
          if (!way || event.metaKey || event.ctrlKey || event.altKey) return
          event.preventDefault()
          event.stopPropagation()
          const next = within(pitch + way * (event.shiftKey ? 5 : 1))
          if (next !== pitch) onPitch(next)
        }} />
    </span>
    <span className="snd-pitch-text">높낮이 ±{shown}%</span>
  </span>
}
