import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { soundEdit, type SoundStep } from '../../src/renderer/assets/sound/soundEdit'
import type { SoundFile } from '../../src/shared/sounds'

const three: SoundFile = { version: 2, id: 'sound-1', name: '발소리', file: 'source.wav', more: ['source-2.wav', 'source-3.wav'], pitch: 8, loop: false }
let stored: SoundFile, steps: SoundStep[], problem: ReturnType<typeof vi.fn<(message: string) => void>>
const saveSound = vi.fn(async (_game: string, sound: SoundFile) => { stored = sound; return { ok: true } })

beforeEach(() => {
  stored = three
  steps = []
  problem = vi.fn<(message: string) => void>()
  saveSound.mockClear()
  vi.stubGlobal('window', { wb: { saveSound, getSound: async () => ({ sound: stored }) } })
})
afterEach(() => vi.unstubAllGlobals())
const edit = () => soundEdit('g', (step) => steps.push(step), problem)

it('takes a file out and brings it back, leaving a name given since as it is', async () => {
  await edit().remove(three, 0)
  expect(stored).toMatchObject({ file: 'source-2.wav', more: ['source-3.wav'], pitch: 8 })
  stored = { ...stored, name: '돌바닥' }
  steps[0].back()
  await vi.waitFor(() => expect(stored).toEqual({ ...three, name: '돌바닥' }))
  steps[0].forth()
  await vi.waitFor(() => expect(stored).toMatchObject({ file: 'source-2.wav', name: '돌바닥' }))
})
it('changes how far the pitch goes as one step', async () => {
  await edit().pitch(three, 12)
  expect(stored.pitch).toBe(12)
  steps[0].back()
  await vi.waitFor(() => expect(stored.pitch).toBe(8))
})
it('makes no step of what could not be saved, and says why', async () => {
  saveSound.mockResolvedValueOnce({ ok: false, message: '파일이 잠겨 있음' } as unknown as { ok: true })
  await edit().pitch(three, 12)
  expect(steps).toEqual([])
  expect(problem).toHaveBeenCalledWith('소리를 저장하지 못했습니다 · 파일이 잠겨 있음')
})
