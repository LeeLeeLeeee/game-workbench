import { soundSources, withSources, type DroppedSound, type SoundFile } from '../../../shared/sounds'
import { errorText } from '../../input'

export interface SoundStep { back: () => void; forth: () => void }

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
    add: async (sound: SoundFile, files: DroppedSound[] | null): Promise<void> => {
      try {
        const result = await window.wb.addSoundFiles(gameId, sound.id, files)
        if (!result.ok) { if (!result.canceled) onProblem(result.message); return }
        const { sound: after } = await window.wb.getSound(gameId, sound.id)
        if (after) note({ back: go(sound.id, sound), forth: go(sound.id, after) })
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
