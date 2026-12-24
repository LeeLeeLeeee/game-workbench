import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyzePcm, parseSound, soundRate, withSources, type SoundFile } from '../../src/shared/sounds'
import { wav } from '../fixtures/wav'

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
  it('reads the Hz written in a WAV and an OGG', () => {
    const plain = wav(0.1)
    expect(soundRate(plain)).toBe(22050)
    // Other chunks may come before the format; one of an odd size has a byte after it.
    const note = Buffer.from('LIST\x03\0\0\0abc\0', 'latin1')
    expect(soundRate(Buffer.concat([plain.subarray(0, 12), note, plain.subarray(12)]))).toBe(22050)
    const ogg = Buffer.from(readFileSync(join(__dirname, 'fixtures/sounds/tone.ogg')))
    expect(soundRate(ogg)).toBe(8000)
    ogg.writeUInt32LE(32000, ogg[26] + 39)
    expect(soundRate(ogg)).toBe(32000)
    for (const cut of [Buffer.alloc(0), plain.subarray(0, 12), plain.subarray(0, 26), ogg.subarray(0, 27), ogg.subarray(0, 41), Buffer.from('RIFF0000WAVE')]) {
      expect(soundRate(cut)).toBeNull()
    }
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
