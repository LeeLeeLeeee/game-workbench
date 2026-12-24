import { describe, expect, it } from 'vitest'
import { analyzePcm, parseSound, withSources, type SoundFile } from '../../src/shared/sounds'

describe('sound metadata and PCM', () => {
  it('validates fixed source paths, IDs, names and loop values', () => {
    const sound = { version: 1, id: 'sound-1', name: '타격', file: 'source.wav', loop: false }
    expect(parseSound(sound)).toEqual({ ok: true, value: sound })
    for (const change of [{ id: '../x' }, { file: '../source.wav' }, { name: '' }, { loop: 1 }, { version: 3 },
      { more: ['../source-2.wav'] }, { more: ['source.wav'] }, { pitch: 21 }]) {
      expect(parseSound({ ...sound, ...change }).ok).toBe(false)
    }
    expect(parseSound({ ...sound, file: 'source.ogg' }).ok).toBe(true)
  })
  it('uses version 2 only for what an older app would lose', () => {
    const one: SoundFile = { version: 1, id: 'sound-1', name: '발소리', file: 'source.wav', loop: false }
    const three = withSources(one, ['source.wav', 'source-2.wav', 'source-3.ogg'], 8)
    expect(three).toEqual({ ...one, version: 2, more: ['source-2.wav', 'source-3.ogg'], pitch: 8 })
    expect(parseSound(JSON.parse(JSON.stringify(three)))).toEqual({ ok: true, value: three })
    expect(withSources(three, ['source.wav'], 0)).toEqual(one)
    expect(withSources(three, ['source-2.wav'], 0)).toEqual({ ...one, version: 2, file: 'source-2.wav' })
  })
  it('includes all channels in duration, peak, leading silence and waveform', () => {
    const right = new Float32Array(100)
    right[40] = -0.95
    const analysis = analyzePcm([new Float32Array(100), right], 1000, 10)
    expect(analysis.durationMs).toBe(100)
    expect(analysis.channels).toBe(2)
    expect(analysis.leadingMs).toBe(40)
    expect(analysis.peak).toBeCloseTo(0.95)
    expect(analysis.waveform[4]).toBeCloseTo(0.95)
    expect(analysis.hot).toBe(true)
    expect(analysis.late).toBe(true)
    expect(analysis.silent).toBe(false)
  })
  it('distinguishes silence and does not warn at exactly 30 ms', () => {
    const silence = analyzePcm([new Float32Array(100)], 1000)
    expect(silence.silent).toBe(true)
    expect(silence.peakDb).toBeNull()
    expect(silence.late).toBe(false)
    const pcm = new Float32Array(100)
    pcm[29] = 0.001
    pcm[30] = 0.5
    expect(analyzePcm([pcm], 1000).leadingMs).toBe(30)
    expect(analyzePcm([pcm], 1000).late).toBe(false)
  })
})
