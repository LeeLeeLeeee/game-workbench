import { useEffect, useMemo, useRef, useState } from 'react'
import { GAME_CUT_GAIN, newCutClock, soundsDue, soundsOf, type CutStep, type MotionSound } from '../../../shared/motionSounds'
import type { SoundEntry } from '../../../shared/sounds'
import type { CharacterView, MotionView } from '../../../shared/types'
import { errorText } from '../../input'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { useSoundAudio, type SoundAudio } from '../sound/useSoundAudio'
import type { Art } from './characterArt'
import type { Picture } from './stagePicture'
import type { OtherStep } from './useCharacterGame'

const FLASH_MS = 140

export interface CutSoundsState {
  /** The motion whose cuts take sounds now. */
  motion: string | null
  open: (motion: string | null) => void
  /** The motions as they sound after what was changed here. */
  motions: readonly MotionView[]
  sounds: readonly SoundEntry[]
  audio: SoundAudio
  /** Heard while it moves. */
  on: boolean
  setOn: (on: boolean) => void
  /** Some motion has a sound, so there is something to turn on. */
  any: boolean
  save: (motion: string, sounds: MotionSound[]) => void
  /** Called for every step of the body on the stage, with what it shows. */
  hear: (picture: Picture, now: number) => void
  /** The same for a motion that is only shown; `showing` is another object each time it is shown. */
  hearShown: (art: Art, showing: object, ms: number, frame: number, now: number) => void
}

/** Heard only when asked for, and then on every character until the app closes. */
let soundOn = false

/** The motion the sounds of this one are kept in: a direction without its own shares those of its motion. */
export function soundMotion(motions: readonly MotionView[], motion: MotionView): MotionView {
  const base = motion.sounds || motion.of === undefined ? undefined : motions.find(({ name }) => name === motion.of)
  return base?.sheet.frameCount === motion.sheet.frameCount ? base : motion
}

export function useCutSounds(gameId: string, character: CharacterView, note: (step: OtherStep) => void, onProblem: (text: string) => void): CutSoundsState {
  const [motion, open] = useState<string | null>(null)
  const [on, turn] = useState(soundOn)
  /** Changed here: these go before the asset's own, which may still come from a read older than the last save. */
  const [edits, setEdits] = useState<Record<string, MotionSound[]>>({})
  const { data } = useWorkbenchQuery((wb) => wb.listPlayAssets(gameId), [gameId], { gameId, scopes: ['assets'] })
  const sounds = useMemo(() => (data?.sounds ?? []).filter(({ sound }) => sound !== null), [data])
  const motions = useMemo(() => character.motions.map((entry) => Object.hasOwn(edits, entry.name)
    ? { ...entry, sounds: edits[entry.name].length ? edits[entry.name] : undefined } : entry), [character, edits])
  const used = [...new Set(motions.flatMap((entry) => (entry.sounds ?? []).map(({ sound }) => sound)))]
  const audio = useSoundAudio(gameId, motion === null ? used : [...new Set([...used, ...sounds.map(({ id }) => id)])])
  useEffect(() => { setEdits({}); open(null) }, [character.name])

  const store = async (name: string, next: MotionSound[], before: MotionSound[]): Promise<void> => {
    setEdits((all) => ({ ...all, [name]: next }))
    const result = await window.wb.saveMotionSounds(gameId, character.name, name, next.length ? next : null).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
    if (result.ok) return
    setEdits((all) => ({ ...all, [name]: before }))
    onProblem(`소리를 저장하지 못했습니다 · ${result.message}`)
  }
  const save = (name: string, next: MotionSound[]): void => {
    const before = motions.find((entry) => entry.name === name)?.sounds ?? []
    const sorted = [...next].sort((a, b) => a.cut - b.cut)
    if (JSON.stringify(sorted) === JSON.stringify(before)) return
    void store(name, sorted, before)
    note({ back: () => void store(name, before, sorted), forth: () => void store(name, sorted, before) })
  }

  const heard = useRef({ clock: newCutClock(), now: 0, marked: null as number | null })
  const sound = (name: string, step: CutStep | undefined, now: number): void => {
    const last = heard.current, shown = motions.find((entry) => entry.name === name)
    if (!shown || !step) return
    // Another stage counts from 0 again: what was heard there does not hold these back.
    if (now < last.now) last.clock = newCutClock()
    last.now = now
    const count = shown.sheet.frameCount, cut = step.place === null || name !== motion ? null : ((step.place % count) + count) % count
    if (cut !== last.marked) {
      last.marked = cut
      for (const cell of document.querySelectorAll<HTMLElement>('.cs-cuts [data-cut]')) cell.toggleAttribute('data-now', cell.dataset.cut === String(cut))
    }
    const due = soundsDue(last.clock, name, count, soundsOf(motions, shown), step, now)
    if (!on) return
    for (const { cut, sound: id, volume } of due) {
      audio.play(id, volume * GAME_CUT_GAIN, 1, false)
      const slot = document.querySelector(`.cs-cuts [data-cut="${cut}"]`)
      slot?.setAttribute('data-hit', '')
      window.setTimeout(() => slot?.removeAttribute('data-hit'), FLASH_MS)
    }
  }
  return {
    motion, open, motions, sounds, audio, on, any: used.length > 0, save,
    setOn: (next) => {
      soundOn = next
      turn(next)
      if (next) audio.unlock()
      else audio.stop()
    },
    hear: ({ art, step }, now) => sound(art.motion.name, step, now),
    hearShown: ({ motion: { name, loop, sheet }, ms }, showing, at, frame, now) => {
      const length = ms.reduce((sum, one) => sum + one, 0)
      sound(name, { round: showing, place: loop === false ? frame : Math.floor(at / length) * sheet.frameCount + frame }, now)
    }
  }
}
