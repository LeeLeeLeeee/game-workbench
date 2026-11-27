import { PLAY_ID, type Parsed } from './playAssets'

export interface SoundFile {
  version: 1
  id: string
  name: string
  file: 'source.wav' | 'source.ogg'
  loop: boolean
}

export interface SoundEntry {
  id: string
  dir: string
  sound: SoundFile | null
  problem: string | null
}

export interface SoundDetail extends SoundEntry { audio: string | null }
export type SoundImport = { ok: true; id: string; godotImportRequired: true } | { ok: false; message: string; canceled?: boolean }

export function parseSound(value: unknown): Parsed<SoundFile> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problems: ['소리 정보가 아닙니다'] }
  const v = value as Record<string, unknown>
  const problems: string[] = []
  if (v.version !== 1) problems.push('version: 1이어야 합니다')
  if (typeof v.id !== 'string' || !PLAY_ID.test(v.id)) problems.push('소리 ID가 올바르지 않습니다')
  if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 40) problems.push('이름은 1–40자여야 합니다')
  if (v.file !== 'source.wav' && v.file !== 'source.ogg') problems.push('WAV 또는 OGG 파일이어야 합니다')
  if (typeof v.loop !== 'boolean') problems.push('반복 재생 값이 올바르지 않습니다')
  if (problems.length) return { ok: false, problems }
  return { ok: true, value: { version: 1, id: v.id as string, name: v.name as string, file: v.file as SoundFile['file'], loop: v.loop as boolean } }
}

export interface SoundAnalysis {
  durationMs: number
  sampleRate: number
  channels: number
  peak: number
  peakDb: number | null
  leadingMs: number
  silent: boolean
  late: boolean
  hot: boolean
  waveform: number[]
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
  return { durationMs: length / rate * 1000, sampleRate, channels: channels.length, peak,
    peakDb: peak > 0 ? 20 * Math.log10(peak) : null, leadingMs, silent: peak <= threshold,
    late: first < length && leadingMs > 30, hot: peak >= Math.pow(10, -1 / 20), waveform }
}
