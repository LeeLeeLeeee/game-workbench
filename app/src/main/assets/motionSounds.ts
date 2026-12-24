import { readMotionSounds, type MotionSound } from '../../shared/motionSounds'
import type { ActionResult } from '../../shared/types'
import { isRecord } from '../workbench'
import { editMotion } from './hand'
import { parseMotionLayout } from './layout'

/** Replaces motions.<motion>.sounds in the character's asset.json, in the order of the cuts. */
export function saveMotionSounds(game: string, character: string, motion: string, sounds: MotionSound[] | null): ActionResult {
  return editMotion(game, character, motion, (entry) => {
    if (!isRecord(entry)) throw new Error(`asset.json에서 ${motion} 동작을 읽을 수 없습니다.`)
    const { sounds: _before, ...kept } = entry
    if (!sounds?.length) return kept
    const clean = readMotionSounds(sounds, parseMotionLayout(motion, entry).frameCount)
    if (clean?.length !== sounds.length || new Set(clean.map(({ cut, sound }) => `${cut}:${sound}`)).size !== clean.length) {
      throw new Error('컷 번호, 소리, 음량을 확인해 주세요. 한 컷에 같은 소리는 한 번만 놓을 수 있습니다.')
    }
    return { ...kept, sounds: clean.sort((a, b) => a.cut - b.cut) }
  })
}
