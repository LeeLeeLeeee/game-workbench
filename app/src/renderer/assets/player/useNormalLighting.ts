// Light preview (docs/asset-light-preview.md) on a registered asset: 그린 명암 or 빛 계산, up to three lights per game
// kept for the session, and the shown frame drawn under them.
import { useEffect, useMemo, useState } from 'react'
import type { MotionView, PixelPos } from '../../../shared/types'
import { useSessionSlot } from '../../wb/SessionMemoryContext'
import { DEFAULT_AMBIENT, decodeNormals, defaultLight, lightFrame, type Light } from '../light'
import { readPixels, useSheetBitmap } from '../sprite'

export interface LightState {
  view: 'drawn' | 'light'
  lights: Light[]
  /** Index of the light the card edits. */
  selected: number
  ambient: number
  flip: boolean
}

const INITIAL_LIGHT: LightState = { view: 'drawn', lights: [], selected: 0, ambient: DEFAULT_AMBIENT, flip: false }
export const MAX_LIGHTS = 3

interface LightingArgs {
  gameId: string
  motion: MotionView | null
  /** The motion's sheet, read. */
  bitmap: ImageBitmap | null
  /** 0-based frame shown. */
  shown: number
  /** The game has normal maps (a character): 빛 계산 can be on. */
  normalMaps: boolean
  /** Outlined pixels of the shown frame, as drawn unlit. */
  frameOutline: PixelPos[]
}

export function useNormalLighting({ gameId, motion, bitmap, shown, normalMaps, frameOutline }: LightingArgs) {
  /**
   * Light state per game, in memory only (never in .workbench). In the session memory because App remounts AssetsTab
   * per game and unmounts it on the gym tab; the lights stay across motions, characters and tabs until the app closes.
   */
  const lightStates = useSessionSlot('asset-light', () => new Map<string, LightState>())
  const [light, setLightState] = useState<LightState>(() => lightStates.get(gameId) ?? INITIAL_LIGHT)

  const updateLight = (change: (state: LightState) => LightState): void =>
    setLightState((state) => {
      const next = change(state)
      lightStates.set(gameId, next)
      return next
    })

  const lit = normalMaps && light.view === 'light'
  const colorPixels = useMemo(() => (bitmap ? readPixels(bitmap) : null), [bitmap])
  const normalBitmap = useSheetBitmap(lit ? (motion?.light?.normal ?? null) : null)
  // A normal map of another size fails the 노멀맵 check; it cannot be laid over the sheet, so the stage shows no lights.
  const normalMismatch =
    normalBitmap !== null && motion !== null && (normalBitmap.width !== motion.sheet.sheetWidth || normalBitmap.height !== motion.sheet.sheetHeight)
  const lightsShown = lit && !normalMismatch
  const normals = useMemo(() => {
    if (!normalBitmap || !motion || normalMismatch) return null
    const { sheetWidth, sheetHeight } = motion.sheet
    const data = readPixels(normalBitmap)
    return data ? decodeNormals(data, sheetWidth, sheetHeight) : null
  }, [normalBitmap, motion, normalMismatch])
  // The shown frame under the lights, drawn synchronously (also while a light is dragged).
  const litFrame = useMemo(() => {
    if (!lightsShown || !motion || !colorPixels) return null
    if (motion.light && !normals) return null
    const { sheetWidth, frameWidth, frameHeight } = motion.sheet
    const data = lightFrame({ rgba: colorPixels, sheetWidth, frameWidth, frameHeight, frame: shown, normals }, light)
    const canvas = new OffscreenCanvas(frameWidth, frameHeight)
    canvas.getContext('2d')?.putImageData(new ImageData(data, frameWidth, frameHeight), 0, 0)
    return canvas
  }, [lightsShown, motion, colorPixels, normals, shown, light])
  const stageOutline = useMemo(() => {
    if (!litFrame || !light.flip || !motion) return frameOutline
    return frameOutline.map((p) => ({ ...p, x: motion.sheet.frameWidth - 1 - p.x }))
  }, [litFrame, light.flip, motion, frameOutline])

  /** Light n for the current motion; null until its pixels are read (it is placed from the motion's opaque box). */
  const newLight = (n: number): Light | null => {
    if (!motion || !colorPixels) return null
    const { sheetWidth, frameWidth, frameHeight } = motion.sheet
    return defaultLight(colorPixels, sheetWidth, frameWidth, frameHeight, n)
  }

  /** L / the 보기 buttons. The first time on, light 1 is placed for the current motion. */
  const setView = (view: LightState['view']): void =>
    updateLight((state) => {
      if (view === 'drawn' || state.lights.length > 0) return { ...state, view }
      const first = newLight(0)
      return first ? { ...state, view, lights: [first], selected: 0 } : { ...state, view }
    })

  // 빛 계산 turned on before the motion's pixels were read: light 1 is placed once they are.
  useEffect(() => {
    if (lit && light.lights.length === 0 && colorPixels) setView('light')
  }, [lit, light.lights.length, colorPixels])

  const patch = (index: number, change: Partial<Light>): void =>
    updateLight((state) => ({ ...state, lights: state.lights.map((l, i) => (i === index ? { ...l, ...change } : l)) }))

  return {
    state: light,
    /** 빛 계산 is on (the game has normal maps). */
    lit,
    /** The lights are drawn on the stage (빛 계산 with a usable normal map or none). */
    lightsShown,
    /** The shown frame lit, or null (the sheet is shown as drawn). */
    litFrame,
    /** The outline as drawn on the stage (mirrored with the lit, flipped frame). */
    stageOutline,
    setView,
    select: (selected: number): void => updateLight((state) => ({ ...state, selected })),
    patch,
    add: (): void =>
      updateLight((state) => {
        const added = newLight(state.lights.length)
        if (state.lights.length >= MAX_LIGHTS || !added) return state
        // A new light is shown on the stage: 빛 계산 turns on.
        return { ...state, view: 'light', lights: [...state.lights, added], selected: state.lights.length }
      }),
    remove: (index: number): void =>
      updateLight((state) => {
        const lights = state.lights.filter((_, i) => i !== index)
        // Without lights there is nothing to show: back to 그린 명암; the next L places light 1 again.
        const view = lights.length > 0 ? state.view : 'drawn'
        return { ...state, view, lights, selected: Math.max(0, Math.min(state.selected, lights.length - 1)) }
      }),
    setAmbient: (ambient: number): void => updateLight((state) => ({ ...state, ambient })),
    flip: (): void => updateLight((state) => ({ ...state, flip: !state.flip }))
  }
}

export type NormalLighting = ReturnType<typeof useNormalLighting>
