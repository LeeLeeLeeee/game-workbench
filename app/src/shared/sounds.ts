import { PLAY_ID, type Parsed } from './playAssets'

/** Version 2 has more than one file or a pitch, which older apps would lose on saving; anything else stays version 1. */
export interface SoundFile {
  version: 1 | 2
  id: string
  name: string
  /** `source.wav`, `source-2.ogg`, …: the first of its files. */
  file: string
  /** The others. Each time one of all is played (pickSound). */
  more?: string[]
  /** How far each play may be higher or lower, in percent (0–20). */
  pitch?: number
  loop: boolean
}

export const MAX_SOUND_FILES = 12
export const MAX_PITCH = 20
/** What a sound made of several files starts with. */
export const DEFAULT_PITCH = 8
const SOURCE = /^source(?:-[1-9]\d{0,3})?\.(?:wav|ogg)$/

export interface SoundEntry {
  id: string
  dir: string
  sound: SoundFile | null
  problem: string | null
}

/** `audio`: the first file as a data URL. `audios`: every file, in the order of soundSources. */
export interface SoundDetail extends SoundEntry { audio: string | null; audios: string[] }
/** A file dropped on a screen. */
export interface DroppedSound { name: string; bytes: Uint8Array }
export interface SoundGenerationRequest { kind: 'effect' | 'music' | 'ambience'; description: string; seconds: string; takes: number }
export type SoundGenerationResult = { ok: true; files: DroppedSound[] } | { ok: false; message: string }
export type SoundImport = { ok: true; id: string; godotImportRequired: true } | { ok: false; message: string; canceled?: boolean }

export const soundSources = (sound: SoundFile): string[] => [sound.file, ...sound.more ?? []]

/** The same sound with these files and this pitch, in the oldest version that can hold them. */
export function withSources(sound: SoundFile, files: readonly string[], pitch = sound.pitch ?? 0): SoundFile {
  const [file, ...more] = files
  const { id, name, loop } = sound
  const plain = more.length === 0 && pitch === 0 && /^source\.(?:wav|ogg)$/.test(file)
  return plain ? { version: 1, id, name, file, loop } : { version: 2, id, name, file, ...(more.length ? { more } : {}), ...(pitch ? { pitch } : {}), loop }
}

// Which file sounds and how high, from random numbers of 0 up to 1. sound_box.gd does the same; tests of both read
// tests/fixtures/sound-cases.json.

/** Any file but the one heard last (`last`, -1 for none). */
export function pickSound(count: number, last: number, random: number): number {
  if (count < 2) return 0
  if (last < 0 || last >= count) return Math.min(Math.floor(random * count), count - 1)
  const at = Math.min(Math.floor(random * (count - 1)), count - 2)
  return at >= last ? at + 1 : at
}

/** How fast to play it, 1 as recorded. */
export const soundPitch = (percent: number, random: number): number => 1 + (random * 2 - 1) * percent / 100

export function parseSound(value: unknown): Parsed<SoundFile> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problems: ['소리 정보가 아닙니다'] }
  const v = value as Record<string, unknown>
  const problems: string[] = []
  const more: unknown = v.more ?? [], pitch: unknown = v.pitch ?? 0
  if (v.version !== 1 && v.version !== 2) problems.push('version: 1이나 2여야 합니다')
  if (typeof v.id !== 'string' || !PLAY_ID.test(v.id)) problems.push('소리 ID가 올바르지 않습니다')
  if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 40) problems.push('이름은 1–40자여야 합니다')
  const files: unknown[] = [v.file, ...(Array.isArray(more) ? more : [null])]
  if (!files.every((file) => typeof file === 'string' && SOURCE.test(file))) problems.push('WAV 또는 OGG 파일이어야 합니다')
  if (new Set(files).size !== files.length || files.length > MAX_SOUND_FILES) problems.push(`소리 파일은 서로 다른 ${MAX_SOUND_FILES}개까지입니다`)
  if (typeof pitch !== 'number' || !Number.isInteger(pitch) || pitch < 0 || pitch > MAX_PITCH) problems.push(`높낮이 폭은 0–${MAX_PITCH}이어야 합니다`)
  if (typeof v.loop !== 'boolean') problems.push('반복 재생 값이 올바르지 않습니다')
  if (problems.length) return { ok: false, problems }
  const base: SoundFile = { version: 1, id: v.id as string, name: v.name as string, file: v.file as string, loop: v.loop as boolean }
  return { ok: true, value: withSources(base, files as string[], pitch as number) }
}

export interface SoundAnalysis {
  durationMs: number
  channels: number
  peak: number
  peakDb: number | null
  leadingMs: number
  silent: boolean
  late: boolean
  hot: boolean
  waveform: number[]
}

/** The Hz a WAV or an OGG (Vorbis) says it has; null when it cannot be read. A decoded buffer has the speaker's instead. */
export function soundRate(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const says = (at: number, text: string): boolean => at + text.length <= bytes.length && [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0))
  const rate = (at: number): number | null => at + 4 <= bytes.length ? view.getUint32(at, true) || null : null
  if (says(0, 'OggS') && bytes.length > 26) {
    const packet = 27 + bytes[26]
    return says(packet, '\x01vorbis') ? rate(packet + 12) : null
  }
  if (!says(0, 'RIFF') || !says(8, 'WAVE')) return null
  let at = 12
  while (at + 8 <= bytes.length && !says(at, 'fmt ')) {
    const size = view.getUint32(at + 4, true)
    at += 8 + size + size % 2
  }
  return says(at, 'fmt ') ? rate(at + 12) : null
}

/** PCM analysis only; the original samples are never changed. Peaks include every channel. */
export function analyzePcm(channels: readonly Float32Array[], sampleRate: number, bins = 128): SoundAnalysis {
  const length = channels.reduce((n, channel) => Math.max(n, channel.length), 0)
  const waveform = Array.from({ length: Math.max(1, bins) }, () => 0)
  const threshold = Math.pow(10, -50 / 20)
  let peak = 0
  let first = length
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const value = Math.abs(channel[i])
      if (!Number.isFinite(value)) continue
      peak = Math.max(peak, value)
      if (value > threshold) first = Math.min(first, i)
      const bin = Math.min(waveform.length - 1, Math.floor(i * waveform.length / Math.max(1, length)))
      waveform[bin] = Math.max(waveform[bin], value)
    }
  }
  const rate = sampleRate > 0 ? sampleRate : 1
  const leadingMs = first / rate * 1000
  return { durationMs: length / rate * 1000, channels: channels.length, peak,
    peakDb: peak > 0 ? 20 * Math.log10(peak) : null, leadingMs, silent: peak <= threshold,
    late: first < length && leadingMs > 30, hot: peak >= Math.pow(10, -1 / 20), waveform }
}
