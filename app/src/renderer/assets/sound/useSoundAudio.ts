import { useEffect, useMemo, useState } from 'react'
import { analyzePcm, pickSound, soundPitch, soundRate, type SoundAnalysis, type SoundDetail } from '../../../shared/sounds'
import type { SoundWindow } from '../../../shared/playAssets'
import { soundDue } from '../../gym/effects'
import type { SoundPlay } from './SoundParts'

export interface DecodedSound {
  detail: SoundDetail | null
  /** Its first file. */
  buffer: AudioBuffer | null
  analysis: SoundAnalysis | null
  /** The Hz written in that file. */
  rate?: number | null
  /** Every file, in the order of soundSources. */
  takes: { buffer: AudioBuffer; analysis: SoundAnalysis; rate: number | null }[]
  problem: string | null
}

/** Decodes before playback; the stage drives triggers from its existing clock. */
export class SoundAudio {
  items = new Map<string, DecodedSound>()
  loading = false
  private context: AudioContext | null = null
  private sources = new Map<AudioBufferSourceNode, { gain: GainNode; at: number; duration: number }>()
  private listeners = new Set<(id: string, play: SoundPlay) => void>()
  private generation = 0
  /** The file each sound was heard from last. */
  private last = new Map<string, number>()
  private closed = false
  constructor(private changed: () => void = () => undefined, private create: () => AudioContext = () => new AudioContext()) {}
  activate(): void { this.closed = false }
  private audio(): AudioContext {
    this.context ??= this.create()
    return this.context
  }
  unlock(): void {
    try { void this.audio().resume().catch(() => undefined) } catch { /* Decode reports unsupported audio too. */ }
  }
  async load(ids: readonly string[], read: (id: string) => Promise<SoundDetail>, decodeRate: 'original' | 'playback' = 'playback'): Promise<void> {
    const generation = ++this.generation
    this.stop()
    this.loading = ids.length > 0
    this.items = new Map([...this.items].filter(([id]) => ids.includes(id)))
    this.changed()
    const entries = await Promise.all([...new Set(ids)].map(async (id): Promise<[string, DecodedSound]> => {
      let detail: SoundDetail | null = null
      try {
        detail = await read(id)
        if (!detail.sound || !detail.audio || detail.problem) throw new Error('소리 파일 없음')
        if (generation !== this.generation || this.closed) return [id, { detail, buffer: null, analysis: null, takes: [], problem: null }]
        const takes = await Promise.all(detail.audios.map(async (url) => {
          const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
          const rate = soundRate(bytes) // Decoding takes the bytes away.
          // The sound editor cuts at an original sample boundary, independent of the speaker rate.
          const playback = this.audio()
          const decoder = decodeRate === 'original' && rate && rate !== playback.sampleRate && rate >= 3000 && rate <= 384000
            ? new OfflineAudioContext(1, 1, rate) : playback
          const buffer = await decoder.decodeAudioData(bytes.buffer)
          const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel))
          return { buffer, analysis: analyzePcm(channels, buffer.sampleRate), rate }
        }))
        return [id, { detail, ...takes[0], takes, problem: null }]
      } catch {
        return [id, { detail, buffer: null, analysis: null, takes: [], problem: detail?.audio ? '재생 실패' : '소리 파일 없음' }]
      }
    }))
    if (generation !== this.generation || this.closed) return
    this.items = new Map(entries)
    this.loading = false
    this.changed()
  }
  /** One of its files at a pitch, as the game picks them; `take` plays that file as it was recorded. */
  play(id: string, volume = 100, speed = 1, loop?: boolean, take?: number, fixedPitch = false): boolean {
    const item = this.items.get(id)
    if (!item?.buffer || !this.context || this.closed || volume <= 0) return false
    const at = take ?? pickSound(item.takes.length, this.last.get(id) ?? -1, Math.random())
    const pitch = item.detail?.sound?.pitch
    if (take === undefined) this.last.set(id, at)
    try {
      const source = this.context.createBufferSource()
      const gain = this.context.createGain()
      const buffer = item.takes[at]?.buffer ?? item.buffer, rate = !fixedPitch && take === undefined && pitch ? soundPitch(pitch, Math.random()) : 1
      source.buffer = buffer
      source.loop = loop ?? item.detail?.sound?.loop ?? false
      source.playbackRate.value = speed * rate
      gain.gain.value = volume / 100
      source.connect(gain).connect(this.context.destination)
      source.onended = () => { this.sources.delete(source); source.disconnect(); gain.disconnect() }
      this.sources.set(source, { gain, at: this.context.currentTime, duration: buffer.duration })
      source.start()
      for (const heard of this.listeners) heard(id, { file: at, rate })
      return true
    } catch {
      item.problem = '재생 실패'
      this.changed()
      return false
    }
  }
  step(windows: readonly SoundWindow[], previous: number, step: { t: number; wrapped: boolean; ended: boolean }, total: number, speed: number, enabled: boolean): void {
    if (!enabled) { this.stop(); return }
    for (const window of windows) if (soundDue(window.t0, previous, step, total)) this.play(window.ref.sound, window.ref.volume, speed)
    if (step.wrapped || step.ended) this.stop()
  }
  end(windows: readonly SoundWindow[], minimum: number): number {
    return windows.reduce((end, window) => {
      const item = this.items.get(window.ref.sound)
      return Math.max(end, window.t0 + (item?.detail?.sound?.loop ? 1 : Math.max(0, ...item?.takes.map(({ buffer }) => buffer.duration) ?? []) * 1000))
    }, minimum)
  }
  stop(): void {
    for (const source of this.sources.keys()) { try { source.stop() } catch { /* Already ended. */ } }
    this.sources.clear()
  }
  /** Hears every play started here: which file it was and how high. */
  listen(heard: (id: string, play: SoundPlay) => void): () => void {
    this.listeners.add(heard)
    return () => { this.listeners.delete(heard) }
  }
  /** Gets quieter for this long, then stops. */
  fade(seconds: number): void {
    const now = this.context?.currentTime ?? 0
    for (const [source, { gain }] of this.sources) {
      gain.gain.setValueAtTime(gain.gain.value, now)
      gain.gain.linearRampToValueAtTime(0, now + seconds)
      source.stop(now + seconds)
    }
    this.sources.clear()
  }
  /** How loud what sounds now is. */
  setVolume(volume: number): void {
    for (const { gain } of this.sources.values()) gain.gain.value = volume / 100
  }
  /** How far the sound started last has got, from 0 to 1; null while nothing sounds. */
  position(): number | null {
    const last = [...this.sources.values()].at(-1)
    return last && this.context && last.duration > 0 ? (this.context.currentTime - last.at) % last.duration / last.duration : null
  }
  /** A sound started here is still sounding (not ended, stopped or dropped by a reload). */
  isPlaying(): boolean {
    return this.sources.size > 0
  }
  dispose(): void {
    this.closed = true
    ++this.generation
    this.stop()
    this.items.clear()
    void this.context?.close().catch(() => undefined)
    this.context = null
  }
}

/** Shared by the sound detail and skill previews; a game change closes the previous context. */
export function useSoundAudio(gameId: string, ids: readonly string[], decodeRate: 'original' | 'playback' = 'playback'): SoundAudio {
  const [, redraw] = useState(0)
  const audio = useMemo(() => new SoundAudio(() => redraw((value) => value + 1)), [gameId])
  const key = [...new Set(ids)].sort().join(',')
  useEffect(() => { audio.activate(); return () => audio.dispose() }, [audio])
  useEffect(() => {
    const load = (): void => { void audio.load(key ? key.split(',') : [], (id) => window.wb.getSound(gameId, id), decodeRate) }
    load()
    return window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'assets') load() })
  }, [audio, gameId, key, decodeRate])
  return audio
}
