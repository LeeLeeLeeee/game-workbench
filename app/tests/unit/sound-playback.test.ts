import { describe, expect, it, vi } from 'vitest'
import { SoundAudio } from '../../src/renderer/assets/sound/useSoundAudio'
import { Playhead } from '../../src/renderer/gym/playback'
import type { SoundDetail } from '../../src/shared/sounds'
import type { SoundWindow } from '../../src/shared/playAssets'
import { wav } from '../fixtures/wav'

const detail: SoundDetail = { id: 'sound-1', dir: 'assets/sounds/sound-1', sound: { version: 1, id: 'sound-1', name: '타격', file: 'source.wav', loop: false }, audio: 'data:audio/wav;base64,AAAA', audios: ['data:audio/wav;base64,AAAA'], problem: null }
const windows: SoundWindow[] = [{ index: 0, t0: 0, ref: { sound: 'sound-1', at: 'start', frame: 0, when: 'always', volume: 60 } }]

function setup() {
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; playbackRate: { value: number }; loop: boolean }[] = []
  const buffer = { numberOfChannels: 1, sampleRate: 1000, duration: 0.8, getChannelData: () => new Float32Array(800).fill(0.5) }
  const gain = { gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() }
  const context = {
    currentTime: 0, destination: {}, resume: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn().mockResolvedValue(buffer),
    createGain: () => gain,
    createBufferSource: () => {
      const source = { buffer: null, loop: false, playbackRate: { value: 1 }, onended: null as (() => void) | null,
        connect: () => gain, disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(() => source.onended?.()) }
      sources.push(source)
      return source
    }
  }
  // The fake implements only the Web Audio members used by the controller.
  const audio = new SoundAudio(() => undefined, () => context as unknown as AudioContext)
  return { audio, context, sources, gain }
}

describe('attached sound playback', () => {
  // V1 review P2-4: the sound page's Space and play mark follow what is really sounding; a reload stops the sound.
  it('says whether a sound is playing: on play, off when it is stopped, reloaded or ends', async () => {
    const { audio, sources } = setup()
    await audio.load(['sound-1'], async () => detail)
    audio.unlock()
    expect(audio.isPlaying()).toBe(false)
    expect(audio.play('sound-1', 100, 1, true)).toBe(true)
    expect(audio.isPlaying()).toBe(true)
    await audio.load(['sound-1'], async () => detail)
    expect(sources[0].stop).toHaveBeenCalled()
    expect(audio.isPlaying()).toBe(false)
    audio.play('sound-1', 100, 1, false)
    expect(audio.isPlaying()).toBe(true)
    audio.stop()
    expect(audio.isPlaying()).toBe(false)
  })

  it('keeps the Hz of each file, not of what it was decoded to', async () => {
    const { audio, context } = setup()
    const url = `data:audio/wav;base64,${wav(0.1).toString('base64')}`
    // As in the browser, decoding empties the bytes it is given.
    const decode = context.decodeAudioData.getMockImplementation()!
    context.decodeAudioData.mockImplementation(async (bytes: ArrayBuffer) => { structuredClone(bytes, { transfer: [bytes] }); return decode(bytes) as unknown })
    await audio.load(['sound-1'], async () => ({ ...detail, audio: url, audios: [url, detail.audios[0]] }))
    expect(audio.items.get('sound-1')?.takes.map(({ rate }) => rate)).toEqual([22050, null])
    expect(audio.items.get('sound-1')?.rate).toBe(22050)
  })

  it('keeps the current detail mounted while reloading it, and removes unrelated sounds', async () => {
    const { audio } = setup()
    await audio.load(['sound-1'], async () => detail)
    let ready: (value: SoundDetail) => void = () => undefined
    const loading = audio.load(['sound-1'], () => new Promise((resolve) => { ready = resolve }))
    expect(audio.items.get('sound-1')?.detail).toBe(detail)
    ready(detail); await loading
    await audio.load([], async () => detail)
    expect(audio.items.size).toBe(0)
  })
  it('prepares decoding, then triggers once on the stage clock at the chosen volume and speed', async () => {
    const { audio, context, sources, gain } = setup()
    let ready: (value: SoundDetail) => void = () => undefined
    const loading = audio.load(['sound-1', 'sound-1'], () => new Promise((resolve) => { ready = resolve }))
    expect(audio.loading).toBe(true)
    expect(audio.play('sound-1')).toBe(false)
    ready(detail)
    await loading
    expect(context.decodeAudioData).toHaveBeenCalledOnce()
    expect(sources).toHaveLength(0)
    audio.unlock()
    expect(context.resume).toHaveBeenCalledOnce()
    audio.step(windows, 0, { t: 16, wrapped: false, ended: false }, 900, 2, true)
    audio.step(windows, 16, { t: 32, wrapped: false, ended: false }, 900, 2, true)
    expect(sources).toHaveLength(1)
    expect(sources[0].start).toHaveBeenCalledOnce()
    expect(sources[0].playbackRate.value).toBe(2)
    expect(gain.gain.value).toBe(0.6)
    expect(audio.end(windows, 300)).toBe(800)
  })

  it('stops for pause, seek, A/B or game disposal, and each repeat boundary', async () => {
    const { audio, sources, context } = setup()
    await audio.load(['sound-1'], async () => detail)
    const head = new Playhead()
    head.silence = () => audio.stop()
    for (const control of [() => head.seek(50), () => head.play(0), () => audio.stop()]) {
      audio.play('sound-1')
      control()
      expect(sources.at(-1)?.stop).toHaveBeenCalledOnce()
    }
    await audio.load(['sound-1'], async () => ({ ...detail, sound: { ...detail.sound!, loop: true } }))
    audio.step(windows, 0, { t: 16, wrapped: false, ended: false }, 300, 1, true)
    expect(sources.at(-1)?.loop).toBe(true)
    expect(audio.end(windows, 300)).toBe(300)
    audio.step(windows, 290, { t: 0, wrapped: true, ended: false }, 300, 1, true)
    expect(sources.at(-1)?.stop).toHaveBeenCalledOnce()
    const count = sources.length
    audio.step(windows, 0, { t: 16, wrapped: false, ended: false }, 300, 1, true)
    expect(sources).toHaveLength(count + 1)
    audio.step(windows, 290, { t: 300, wrapped: false, ended: true }, 300, 1, true)
    expect(sources.at(-1)?.stop).toHaveBeenCalledOnce()
    audio.play('sound-1')
    audio.dispose()
    expect(sources.at(-1)?.stop).toHaveBeenCalledOnce()
    expect(context.close).toHaveBeenCalledOnce()
    expect(audio.play('sound-1')).toBe(false)
  })

  it('stays silent when disabled or unavailable and ignores an old decode after disposal', async () => {
    const { audio, sources, context } = setup()
    await audio.load(['sound-1'], async () => detail)
    audio.step(windows, 0, { t: 16, wrapped: false, ended: false }, 900, 1, false)
    expect(sources).toHaveLength(0)
    context.decodeAudioData.mockRejectedValueOnce(new Error('unsupported'))
    await audio.load(['sound-1'], async () => detail)
    expect(audio.items.get('sound-1')?.problem).toBe('재생 실패')
    expect(() => audio.step(windows, 0, { t: 16, wrapped: false, ended: false }, 900, 1, true)).not.toThrow()
    let ready: (value: SoundDetail) => void = () => undefined
    const loading = audio.load(['sound-1'], () => new Promise((resolve) => { ready = resolve }))
    audio.dispose()
    ready(detail)
    await loading
    expect(audio.items.size).toBe(0)
    expect(audio.play('sound-1')).toBe(false)
  })

  it('tells who listens which file was heard, how far it has got, and fades out', async () => {
    const { audio, sources, context, gain } = setup()
    await audio.load(['sound-1'], async () => detail)
    const heard = vi.fn(), off = audio.listen(heard)
    expect(audio.position()).toBeNull()
    audio.play('sound-1', 40, 1, true, 0)
    expect(heard).toHaveBeenCalledWith('sound-1', { file: 0, rate: 1 })
    context.currentTime = 1
    expect(audio.position()).toBeCloseTo(0.25)
    audio.setVolume(70)
    expect(gain.gain.value).toBe(0.7)
    audio.fade(0.5)
    expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 1.5)
    expect(sources[0].stop).toHaveBeenCalledWith(1.5)
    expect(audio.isPlaying()).toBe(false)
    off()
    audio.play('sound-1')
    expect(heard).toHaveBeenCalledOnce()
  })
})
