import { soundSources, withSources, type DroppedSound, type SoundFile } from '../../../shared/sounds'
import { errorText } from '../../input'

export interface SoundStep { back: () => void; forth: () => void; trimmed?: string }

/** Changes to the files of a sound, saved at once and put among the steps of the screen that asks. */
export function soundEdit(gameId: string, note: (step: SoundStep) => void, onProblem: (message: string) => void) {
  const store = async (sound: SoundFile): Promise<boolean> => {
    const result = await window.wb.saveSound(gameId, sound).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
    if (!result.ok) onProblem(`소리를 저장하지 못했습니다 · ${result.message}`)
    return result.ok
  }
  /** Files taken out stay in the folder, so the sound as it was can be saved again. Its name and 반복 are left as they are now. */
  const go = (id: string, { more, file, pitch }: SoundFile) => (): void => void window.wb.getSound(gameId, id)
    .then(({ sound }) => sound && store(withSources(sound, [file, ...more ?? []], pitch ?? 0)), (error: unknown) => onProblem(errorText(error)))
  const change = async (before: SoundFile, after: SoundFile): Promise<void> => {
    if (await store(after)) note({ back: go(before.id, before), forth: go(after.id, after) })
  }
  return {
    pitch: (sound: SoundFile, pitch: number): Promise<void> => change(sound, withSources(sound, soundSources(sound), pitch)),
    remove: (sound: SoundFile, file: number): Promise<void> => change(sound, withSources(sound, soundSources(sound).filter((_name, index) => index !== file))),
    /** `files` null: chosen in the file window. */
    add: async (sound: SoundFile, files: DroppedSound[] | null, replace?: string): Promise<void> => {
      try {
        const result = await window.wb.addSoundFiles(gameId, sound.id, files, replace)
        if (!result.ok) { if (!result.canceled) onProblem(result.message); return }
        const { sound: after } = await window.wb.getSound(gameId, sound.id)
        if (!after) return
        const trimmed = replace && soundSources(after).find((name) => !soundSources(sound).includes(name))
        note({ back: go(sound.id, sound), forth: go(sound.id, after), trimmed })
      } catch (error) { onProblem(errorText(error)) }
    },
    /** Several files become one sound. Its id, or null when none was made. */
    make: async (files: DroppedSound[] | null): Promise<string | null> => {
      try {
        const result = files ? await window.wb.importSoundFiles(gameId, files) : await window.wb.importSound(gameId)
        if (result.ok) return result.id
        if (!result.canceled) onProblem(result.message)
      } catch (error) { onProblem(errorText(error)) }
      return null
    }
  }
}

/** The first audible frame is kept in every channel. The original file stays on disk. */
export function trimmedWave(buffer: AudioBuffer, leadingMs: number): DroppedSound {
  const { numberOfChannels, sampleRate, length } = buffer
  const first = Math.round(leadingMs * sampleRate / 1000)
  if (first <= 0 || first >= length) throw new Error('자를 앞 무음이 없습니다.')
  const stride = numberOfChannels * 2
  const bytes = new Uint8Array(44 + (length - first) * stride)
  const view = new DataView(bytes.buffer)
  const text = (at: number, word: string) => bytes.set(new TextEncoder().encode(word), at)
  text(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numberOfChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * stride, true)
  view.setUint16(32, stride, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, bytes.length - 44, true)
  for (let channel = 0; channel < numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = first, at = 44 + channel * 2; i < length; i++, at += stride) {
      view.setInt16(at, Math.max(-32768, Math.min(32767, Math.round(samples[i] * (samples[i] < 0 ? 32768 : 32767)))), true)
    }
  }
  return { name: 'trimmed.wav', bytes }
}
