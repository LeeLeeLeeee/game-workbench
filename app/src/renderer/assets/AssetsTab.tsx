import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject
} from 'react'
import type { PlayAssetList } from '../../shared/types'
import type {
  AutoCheck,
  CheckId,
  CharacterListView,
  CharacterView,
  MakeListRow,
  MotionView,
  PixelPos,
  Verdict
} from '../../shared/types'
import { blurOnEscape, errorText, positiveInt } from '../input'
import { Badge, Button, Icon, Keycap } from '../ui'
import { PaletteColors } from '../ui/PaletteColors'
import { useDebounced } from '../useDebounced'
import { DEFAULT_AMBIENT, WARM, WHITE, decodeNormals, defaultLight, lightFrame, type Light } from './light'
import { MakerPanel } from './maker/MakerPanel'
import { AssetLibrary } from './AssetLibrary'
import { EffectEditor } from './play/EffectEditor'
import { PlayNew } from './play/PlayNew'
import { SkillEditor } from './play/SkillEditor'
import type { PlayLocation } from '../gym/EffectsLab'
import { AsepriteButton } from './AsepriteButton'
import { AnimationPanel } from './AnimationPanel'
import { StaticAssetPreview } from './StaticAssetPreview'
import { FrameCanvas, findPixels, fitScale, readPixels, useSheetBitmap } from './sprite'
import './assets.css'

/** 배율 steps; the stage offers the three largest that fit (4/6/8 for 32px frames on the Main artboard). */
const SCALE_STEPS = [1, 2, 3, 4, 6, 8]
/** .stage in assets.css: padding and the gaps around the canvas column. */
const STAGE_PAD = 12
const STAGE_GAP = 8
/** Half of .light-handle (44px): a light circle's centre stays this far inside the stage, so it is never clipped. */
const HANDLE_RADIUS = 22
/** Room a light tag needs right of its circle; with less, the tag goes to the left. */
const TAG_ROOM = 100
const NONE: PixelPos[] = []

/**
 * What the stage outlines: every off-palette pixel (팔레트 check), semi-transparent pixels (투명 배경 check),
 * the normal map's issue pixels (노멀맵 check), or one color.
 */
type Highlight = { kind: 'off' } | { kind: 'semi' } | { kind: 'normal' } | { kind: 'color'; hex: string } | null

/** Light preview (docs/asset-light-preview.md): 그린 명암 (drawn) or 빛 계산 (light). */
interface LightState {
  view: 'drawn' | 'light'
  lights: Light[]
  /** Index of the light the card edits. */
  selected: number
  ambient: number
  flip: boolean
}

const INITIAL_LIGHT: LightState = { view: 'drawn', lights: [], selected: 0, ambient: DEFAULT_AMBIENT, flip: false }
const MAX_LIGHTS = 3
const SWATCHES = [
  { name: '흰색', rgb: WHITE },
  { name: '따뜻한 색', rgb: WARM }
]

/**
 * Light state per game, in memory only (never in .workbench). Module level because App remounts AssetsTab per game
 * and unmounts it on the gym tab; the lights stay across motions, characters and tabs until the app closes.
 */
const lightStates = new Map<string, LightState>()

function sameColor(a: Light['color'], b: Light['color']): boolean {
  return a.every((v, i) => v === b[i])
}

function cssColor(color: Light['color']): string {
  return `rgb(${color.map((v) => Math.round(v * 255)).join(' ')})`
}

function isLightHandle(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.lightHandle !== undefined
}

export interface AssetLocation { name: string; motion: string; frame: number }

interface AssetsTabProps {
  initialLocation?: AssetLocation | null
  onGym: (location: AssetLocation) => void
  gameId: string
  gameName: string
  /** Character to open first (restored last location); falls back to the first one. */
  initialCharacter: string | null
  onOpenSettings: () => void
  /** A judgment was written; the sidebar count may change. */
  onJudged: () => void
  /** Effect/skill asset to open first (returning from the Gym). */
  initialPlay?: PlayLocation | null
  onGymPlay?: (location: PlayLocation) => void
}

function pickCharacter(list: CharacterListView, wanted: string | null): string | null {
  if (wanted && list.characters.some((c) => c.name === wanted)) return wanted
  return list.characters[0]?.name ?? null
}

/** plan-v1: after G/F move on to the next motion that still needs a verdict (unjudged or changed). */
function nextToJudge(motions: MotionView[], from: number): number | null {
  for (let step = 1; step < motions.length; step++) {
    const i = (from + step) % motions.length
    const { verdict, changed } = motions[i].judgment
    if (verdict === null || changed) return i
  }
  return null
}

function patchMotion(view: CharacterView | null, name: string, patch: (m: MotionView) => MotionView): CharacterView | null {
  if (!view) return view
  return { ...view, motions: view.motions.map((m) => (m.name === name ? patch(m) : m)) }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function highlightPixels(highlight: Highlight, motion: MotionView, bitmap: ImageBitmap | null): PixelPos[] {
  if (!highlight) return NONE
  if (highlight.kind === 'off') return motion.offPixels
  if (highlight.kind === 'normal') return motion.normalIssuePixels
  const off = highlight.kind === 'color' ? motion.offPalette.find((c) => c.hex === highlight.hex) : undefined
  if (off) return off.positions
  if (!bitmap) return NONE
  if (highlight.kind === 'semi') return findPixels(bitmap, motion.sheet, (_r, _g, _b, a) => a > 0 && a < 255)
  const n = parseInt(highlight.hex.slice(1), 16)
  const [R, G, B] = [n >> 16, (n >> 8) & 255, n & 255]
  return findPixels(bitmap, motion.sheet, (r, g, b, a) => a === 255 && r === R && g === G && b === B)
}

/** Scales whose canvas (frame plus 1px pad each side) fits in `room` CSS px; at least 1배. */
function scaleOptions(frameWidth: number, room: number, frameHeight: number, height: number): number[] {
  const fits = SCALE_STEPS.filter((s) => (frameWidth + 2) * s <= room && (frameHeight + 2) * s <= height).slice(-3)
  return fits.length > 0 ? fits : [1]
}

function highlightName(highlight: Highlight): string {
  if (!highlight) return ''
  if (highlight.kind === 'off') return '기준 밖 색'
  if (highlight.kind === 'semi') return '반투명'
  if (highlight.kind === 'normal') return '노멀맵'
  return `색 ${highlight.hex}`
}

/** Main artboard: character list column + character detail (player, motion table, checks, palette, judgment). */
export function AssetsTab({ gameId, gameName, initialCharacter, initialLocation, onGym, onOpenSettings, onJudged, initialPlay = null, onGymPlay }: AssetsTabProps) {
  const [play, setPlay] = useState<{ kind: 'effect' | 'skill'; id: string | null } | null>(initialPlay)
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [initial] = useState(initialCharacter)
  const [libraryOpen, setLibraryOpen] = useState(initialCharacter === null)
  const [list, setList] = useState<CharacterListView | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [character, setCharacter] = useState<CharacterView | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [motionName, setMotionName] = useState<string | null>(initialLocation?.motion ?? null)
  const [frame, setFrame] = useState(initialLocation?.frame ?? 0)
  const [playing, setPlaying] = useState(true)
  const [animationOpen, setAnimationOpen] = useState(false)
  const [scale, setScale] = useState(6)
  const [highlight, setHighlight] = useState<Highlight>(null)
  const [memo, setMemo] = useState('')
  const [fpsDraft, setFpsDraft] = useState('')
  const [light, setLightState] = useState<LightState>(() => lightStates.get(gameId) ?? INITIAL_LIGHT)
  const [makeRows, setMakeRows] = useState<MakeListRow[]>([])
  /** The 새 에셋 panel in the detail column: char null = not created yet (시점·종류, then 뼈대 고르기). */
  const [maker, setMaker] = useState<{ char: string | null } | null>(null)
  /** Bumped by every 새 에셋 press, so pressing it mid-setup starts over at 시점·종류. */
  const [fresh, setFresh] = useState(0)
  const memoRef = useRef<HTMLTextAreaElement>(null)
  const memoSave = useDebounced()

  const updateLight = (change: (state: LightState) => LightState): void =>
    setLightState((state) => {
      const next = change(state)
      lightStates.set(gameId, next)
      return next
    })

  const loadList = useCallback(async () => {
    try {
      const next = await window.wb.listCharacters(gameId)
      setList(next)
      setError(null)
      setSelected((current) => pickCharacter(next, current ?? initial))
    } catch (e) {
      setError(errorText(e))
    }
  }, [gameId, initial])

  useEffect(() => {
    void loadList()
  }, [loadList])

  const loadPlays = useCallback(async () => {
    try { setPlays(await window.wb.listPlayAssets(gameId)) } catch { setPlays({ effects: [], skills: [] }) }
  }, [gameId])
  useEffect(() => {
    void loadPlays()
    return window.wb.onChanged((event) => { if (event.gameId === gameId && (event.scope === 'effects' || event.scope === 'settings')) void loadPlays() })
  }, [gameId, loadPlays])

  const loadMakers = useCallback(async () => {
    try {
      setMakeRows(await window.wb.makerList(gameId))
    } catch {
      // The 만드는 중 group is extra: when it cannot be read, the asset list still works without it.
      setMakeRows([])
    }
  }, [gameId])

  useEffect(() => {
    void loadMakers()
    return window.wb.onChanged((event) => {
      if (event.gameId === gameId && event.scope === 'maker') void loadMakers()
    })
  }, [gameId, loadMakers])

  useEffect(
    () =>
      window.wb.onChanged((event) => {
        if (event.gameId !== gameId) return
        if (event.scope !== 'assets' && event.scope !== 'settings') return
        void loadList()
        setRevision((r) => r + 1)
      }),
    [gameId, loadList]
  )

  useEffect(() => {
    if (!selected) return
    let alive = true
    window.wb.getCharacter(gameId, selected).then(
      (view) => {
        if (alive) setCharacter(view)
      },
      (e: unknown) => {
        if (alive) setError(errorText(e))
      }
    )
    return () => {
      alive = false
    }
  }, [gameId, selected, revision])

  useEffect(() => {
    if (selected && !libraryOpen) void window.wb.setLast({ gameId, tab: 'assets', item: selected })
  }, [gameId, selected, libraryOpen])

  const motions = character?.motions ?? []
  const primaryImage = character?.kind === 'tileset' || character?.kind === 'material' ? 'tiles' : null
  const requestedIndex = motions.findIndex((m) => m.name === motionName)
  const motionIndex = requestedIndex >= 0 ? requestedIndex : Math.max(0, motions.findIndex((m) => m.name === primaryImage))
  const motion: MotionView | null = motions[motionIndex] ?? null
  const motionKey = character && motion ? `${character.name}/${motion.name}` : null
  const isCharacter = (character?.kind ?? 'character') === 'character'
  const count = Math.max(1, motion?.sheet.frameCount ?? 1)
  const shown = frame % count
  const typedFps = positiveInt(fpsDraft)
  const fps = typedFps !== null && typedFps <= 60 ? typedFps : (motion?.fps ?? 12)
  useEffect(() => { setAnimationOpen(false) }, [gameId, selected])

  // Another motion: show its memo and FPS. A pending memo save for the previous motion runs first.
  useEffect(() => {
    void memoSave.flush()
    setMemo(motion?.judgment.memo ?? '')
  }, [motionKey])

  useEffect(() => {
    setFpsDraft(motion ? String(motion.fps) : '')
  }, [motionKey, motion?.fps])

  useEffect(() => {
    if (!isCharacter || !playing || !motionKey || animationOpen || libraryOpen || maker !== null) return
    const id = window.setTimeout(() => {
      if (shown === count - 1 && motion?.loop === false) { setPlaying(false); return }
      setFrame((f) => (f + 1) % count)
    }, motion?.durations?.[shown] ?? 1000 / fps)
    return () => window.clearTimeout(id)
  }, [isCharacter, playing, motionKey, fps, count, shown, motion?.durations, motion?.loop, animationOpen, libraryOpen, maker])

  const bitmap = useSheetBitmap(motion?.sheet.image ?? null)
  const pixels = useMemo(() => (motion ? highlightPixels(highlight, motion, bitmap) : NONE), [highlight, motion, bitmap])
  const frameOutline = useMemo(() => pixels.filter((p) => p.frame === shown + 1), [pixels, shown])

  const normalMaps = isCharacter && (list?.normalMaps ?? false)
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

  const patchLight = (index: number, patch: Partial<Light>): void =>
    updateLight((state) => ({ ...state, lights: state.lights.map((l, i) => (i === index ? { ...l, ...patch } : l)) }))

  const selectCharacter = (name: string): void => {
    setMaker(null)
    setLibraryOpen(false)
    setSelected(name)
    setMotionName(null)
    setFrame(0)
    setPlaying(true)
  }

  const selectMotion = (index: number): void => {
    const next = motions[index]
    if (!next) return
    setMotionName(next.name)
    setFrame(0)
  }

  const step = (delta: number): void => {
    setPlaying(false)
    setFrame((shown + delta + count) % count)
  }

  const judge = (verdict: Verdict): void => {
    if (!character || !motion) return
    const name = motion.name
    // Save a pending memo first, so it cannot land after this verdict.
    void memoSave.flush().then(() => window.wb.setAssetJudgment(gameId, character.name, name, verdict, memo)).then(() => {
      setRevision((r) => r + 1)
      void loadList()
      onJudged()
    })
    setCharacter((view) => patchMotion(view, name, (m) => ({ ...m, judgment: { ...m.judgment, verdict, changed: false } })))
    const next = nextToJudge(motions, motionIndex)
    if (next !== null) selectMotion(next)
  }

  const changeMemo = (text: string): void => {
    if (!character || !motion) return
    setMemo(text)
    const [name, motionId] = [character.name, motion.name]
    memoSave.schedule(() => window.wb.setAssetMemo(gameId, name, motionId, text))
    // Memo saves bring no refetch: keep the loaded motion in step, so coming back to it shows this memo.
    setCharacter((view) => patchMotion(view, motionId, (m) => ({ ...m, judgment: { ...m.judgment, memo: text } })))
  }

  const changeFps = (text: string): void => {
    setFpsDraft(text)
    const n = positiveInt(text)
    if (!character || !motion || n === null || n > 60) return
    const name = motion.name
    void window.wb.setFps(gameId, character.name, name, n)
    setCharacter((view) => patchMotion(view, name, (m) => ({ ...m, fps: n })))
  }

  // Keyboard per plan-v1 §3; never while typing in a field.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // The maker panel has no player: no motion keys while it is open.
      if (libraryOpen || maker !== null || animationOpen || !motion || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isTyping(e.target)) return
      // A focused light circle uses the arrows to move the light.
      if (e.code.startsWith('Arrow') && isLightHandle(e.target)) return
      switch (e.code) {
        case 'ArrowUp':
          selectMotion(Math.max(0, motionIndex - 1))
          break
        case 'ArrowDown':
          selectMotion(Math.min(motions.length - 1, motionIndex + 1))
          break
        case 'Space':
          if (!isCharacter) return
          if (!playing && motion.loop === false && shown === count-1) setFrame(0)
          setPlaying((p) => !p)
          break
        case 'ArrowLeft':
          if (!isCharacter) return
          step(-1)
          break
        case 'ArrowRight':
          if (!isCharacter) return
          step(1)
          break
        case 'KeyG':
          if (!e.repeat) judge('good')
          break
        case 'KeyF':
          if (!e.repeat) judge('fix')
          break
        case 'KeyM':
          memoRef.current?.focus()
          break
        case 'KeyL':
          if (!normalMaps) return
          if (!e.repeat) setView(lit ? 'drawn' : 'light')
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const rows = list?.characters ?? []
  const listColumn = (
    <AssetLibrary gameName={gameName} characters={rows} makes={makeRows} selected={selected} maker={maker}
      notice={error ?? (list && !list.characterDir ? '등록 에셋 폴더가 연결되지 않았습니다. 제작은 바로 시작할 수 있습니다.' : list && !list.dirExists ? '설정한 에셋 폴더를 찾을 수 없습니다. 경로를 확인하세요.' : null)} onOpenSettings={onOpenSettings}
      onCharacter={selectCharacter} onMake={(char) => setMaker({ char })}
      onNew={() => { setMaker({ char: null }); setFresh((n) => n + 1) }}
      plays={plays} currentPlay={play?.id ? `${play.kind}:${play.id}` : null}
      onEffect={(id) => { setMaker(null); setPlay({ kind: 'effect', id }) }} onSkill={(id) => { setMaker(null); setPlay({ kind: 'skill', id }) }} />
  )

  if (play !== null) {
    const back = (): void => { setPlay(null); setLibraryOpen(true) }
    const open = (next: { kind: 'effect' | 'skill'; id: string }): void => { setPlay(next); void loadPlays() }
    const gym = (kind: 'effect' | 'skill') => (id: string): void => onGymPlay?.({ kind, id })
    if (play.id === null) return <PlayNew gameId={gameId} kind={play.kind} characters={rows} onClose={back} onCreated={(id) => open({ kind: play.kind, id })} />
    if (!plays) return <main className="detail-col placeholder" role="status">불러오는 중…</main>
    const effect = play.kind === 'effect' ? plays.effects.find((entry) => entry.id === play.id) : undefined
    const skill = play.kind === 'skill' ? plays.skills.find((entry) => entry.id === play.id) : undefined
    if (effect) return <EffectEditor key={effect.id} gameId={gameId} entry={effect} characters={rows} onClose={back} onOpenSkill={(id) => open({ kind: 'skill', id })}
      onGym={gym('effect')} onDuplicated={(id) => open({ kind: 'effect', id })} onDeleted={() => { back(); void loadPlays() }} />
    if (skill) return <SkillEditor key={skill.id} gameId={gameId} entry={skill} plays={plays} characters={rows} onClose={back} onOpenEffect={(id) => open({ kind: 'effect', id })}
      onGym={gym('skill')} onDuplicated={(id) => open({ kind: 'skill', id })} onDeleted={() => { back(); void loadPlays() }} />
    return <main className="detail-col"><Button variant="text" icon={<Icon name="chevronLeft" />} onClick={back}>에셋 목록</Button>
      <p role="alert">{play.kind === 'effect' ? '이펙트' : '스킬'} {play.id}를 찾을 수 없습니다. 파일이 지워졌거나 이동했습니다.</p></main>
  }

  if (maker !== null) {
    return (
      <main className="detail-col maker-workbench">
        <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={() => { setMaker(null); setLibraryOpen(true) }}>에셋 목록</Button>
        <div className="maker-content">
          <MakerPanel
            key={maker.char ?? `new-${fresh}`}
            gameId={gameId}
            gameName={gameName}
            char={maker.char}
            onCreated={(char) => {
              setMaker({ char })
              void loadMakers()
            }}
            onUpdated={loadMakers}
            registered={rows.some((row) => row.name === maker.char)}
            onRegistered={async (name) => {
              const next = await window.wb.listCharacters(gameId)
              setList(next)
              setRevision((value) => value + 1)
              selectCharacter(name)
            }}
            onDeleted={() => {
              setMaker(null)
              setLibraryOpen(true)
              void loadMakers()
            }}
            onClose={() => { setMaker(null); setLibraryOpen(true) }}
            onPlayAsset={(kind) => { setMaker(null); setPlay({ kind, id: null }) }}
          />
        </div>
      </main>
    )
  }

  if (libraryOpen || (list && rows.length === 0)) return <>{listColumn}</>
  if (error) return <main className="detail-col"><Button onClick={() => setLibraryOpen(true)}>에셋 목록</Button><p role="alert">{error}</p></main>
  if (!character) return <main className="detail-col placeholder" role="status">에셋을 불러오는 중…</main>

  const offColors = new Map(motion?.offPalette.map((c) => [c.hex, c]))
  const selectedColor = highlight?.kind === 'color' ? motion?.colors.find((c) => c.hex === highlight.hex) : undefined
  const isColor = (hex: string): boolean => highlight?.kind === 'color' && highlight.hex === hex
  const palettePressed = highlight?.kind === 'off' || (highlight?.kind === 'color' && offColors.has(highlight.hex))
  const semiPressed = highlight?.kind === 'semi'
  const normalPressed = highlight?.kind === 'normal'
  const toggleColor = (hex: string): void => setHighlight(isColor(hex) ? null : { kind: 'color', hex })
  const toggleCheck = (id: CheckId): void => {
    if (id === 'palette') {
      setHighlight(palettePressed ? null : { kind: 'off' })
      return
    }
    if (id === 'normal') {
      setHighlight(normalPressed ? null : { kind: 'normal' })
      return
    }
    setHighlight(semiPressed ? null : { kind: 'semi' })
  }
  const checkPressed = (id: CheckId): boolean => {
    if (id === 'palette') return palettePressed
    if (id === 'normal') return normalPressed
    return semiPressed
  }

  const paletteCard = motion && (
    <section aria-label="팔레트" className="panel">
      <div className="panel-head">
        <span className="eyebrow">{character.name}가 쓴 색</span>
        {character.paletteName && (
          <span className="caption">
            기준 {character.paletteName}
            {character.paletteIssue && ` (${character.paletteIssue})`}
          </span>
        )}
      </div>
      <div className="swatches">
        {motion.colors.map((c) => {
          const off = offColors.get(c.hex)
          const detail = `${c.hex} · ${off?.detail ?? `${c.count}픽셀`}${off ? ' · 기준 밖' : ''}`
          return (
            <button
              key={c.hex}
              type="button"
              className={`swatch${off ? ' swatch-off' : ''}`}
              aria-label={c.hex}
              aria-description={detail}
              aria-pressed={isColor(c.hex)}
              title={detail}
              style={{ background: c.hex }}
              onClick={() => toggleColor(c.hex)}
            />
          )
        })}
      </div>
      <div className="caption" aria-live="polite">
        {selectedColor
          ? `${selectedColor.hex} · ${offColors.get(selectedColor.hex)?.detail ?? `${selectedColor.count}픽셀`}${offColors.has(selectedColor.hex) ? ' · 기준 밖' : ''}`
          : '색을 누르면 그림에서 사용 위치를 표시합니다.'}
      </div>
      {motion.offSummary && (
        <div className="caption">점선: {motion.offSummary}</div>
      )}
      <details className="baseline-palette">
        <summary>
          {character.paletteSource === 'production' ? '제작 팔레트' : '게임 기준 팔레트'} · {character.paletteSwatches.length > 0
            ? `${character.paletteSwatches.length}색`
            : character.paletteIssue ? '확인 필요' : '미지정'}
        </summary>
        <div className="baseline-palette-body">
          {character.paletteSwatches.length > 0 ? (
            <>
              <p className="caption">{character.paletteOrigin && `${character.paletteOrigin}. `}이 목록에 없는 색은 ‘기준 밖’으로 표시합니다.</p>
              <PaletteColors colors={character.paletteSwatches} />
            </>
          ) : (
            <p className="caption">{character.paletteIssue ?? '게임 설정에서 기준 팔레트를 지정할 수 있습니다.'}</p>
          )}
          {character.paletteSource !== 'production' && <Button onClick={onOpenSettings}>기준 팔레트 설정</Button>}
        </div>
      </details>
      {character.paletteSource === 'production' && character.gamePalette && <details className="baseline-palette">
        <summary>게임 팔레트와 비교 · {character.gamePalette.name ?? '미지정'}</summary>
        <div className="baseline-palette-body">
          <p className="caption">{character.gamePalette.issue ?? (motion.gamePaletteDifference
            ? `게임 기준과 다른 색 ${motion.gamePaletteDifference.colors}개 · ${motion.gamePaletteDifference.pixels}픽셀. 제작 실패에는 포함하지 않습니다.`
            : '게임 팔레트를 지정하면 제작 색과 비교할 수 있습니다.')}</p>
          <PaletteColors colors={character.gamePalette.swatches} />
          <Button onClick={onOpenSettings}>게임 팔레트 설정</Button>
        </div>
      </details>}
    </section>
  )

  return (
    <main className="detail-col registered-asset">
        <div className="detail-head">
          <div className="detail-title"><Button variant="text" icon={<Icon name="chevronLeft" />} onClick={() => setLibraryOpen(true)}>에셋 목록</Button>
            <div className="eyebrow">{gameName} · 에셋</div>
            <h1 className="h-page">{character.displayName ?? character.name}</h1>
            <div className="secondary">{character.summary}</div>
          </div>
          <div className="asset-file-actions">
            {isCharacter && <Button pressed={animationOpen} disabled={!motion} onClick={() => setAnimationOpen((open) => !open)}>{animationOpen ? '동작 목록으로' : '애니메이션 만들기'}</Button>}
            <AsepriteButton key={character.name} gameId={gameId} name={character.name} source="registered" motion={motion?.name} />
            <Button icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(gameId, character.dir)}>파일 위치 열기</Button>
          </div>
        </div>
        {animationOpen && motion && <AnimationPanel key={character.name} gameId={gameId} character={character} sourceMotion={motion.name} sourceFrame={shown}
          onPublished={(name) => { setMotionName(name); setFrame(0); setPlaying(true); setRevision((r) => r+1); void loadList(); setAnimationOpen(false) }} />}
        {!animationOpen && !motion && <p className="secondary">표시할 PNG가 없습니다.</p>}

      {!animationOpen && motion && <div className="asset-workspace">
        <aside className="motion-rail" aria-label={isCharacter ? '동작' : '이미지 파일'}>
          <div className="list-head"><span className="eyebrow">{isCharacter ? '동작' : '이미지 파일'}</span><span className="caption">{motions.length}</span></div>
          {motions.map((entry, index) => <button key={entry.name} type="button" className="motion-row" aria-current={index === motionIndex ? 'true' : undefined} onClick={() => selectMotion(index)}>
            <span className="motion-row-title">{entry.name}</span>
            <Badge {...entry.judgmentBadge} />
            <span className="caption motion-row-meta">{isCharacter ? `${entry.framesLabel} 프레임` : `${entry.sheet.sheetWidth}×${entry.sheet.sheetHeight}`} · 자동 {entry.autoBadge.text}</span>
            {normalMaps && <span className="caption motion-row-meta">노멀맵 {entry.light ? '있음' : '없음'}</span>}
          </button>)}
          <div className="rail-footer"><p className="caption">그림을 확인한 뒤 판단을 남기세요.</p>{isCharacter && <Button onClick={() => onGym({ name: character.name, motion: motion.name, frame: shown })}>Gym에서 테스트</Button>}</div>
        </aside>
        <section className="asset-artboard" aria-label="그림 작업 공간">
              {!isCharacter ? <StaticAssetPreview key={`${character.name}/${motion.name}`} kind={character.kind!} presentation={character.presentation} motion={motion} pixels={pixels} /> : <Player
                characterName={character.name}
                motion={motion}
                reference={motions.find((entry) => entry.name !== motion.name && entry.sheet.frameCount === 1 &&
                  ['기준그림', 'base'].includes(entry.name.toLowerCase())) ?? null}
                bitmap={bitmap}
                stageImage={litFrame ?? bitmap}
                stageFrame={litFrame ? 0 : shown}
                stageOutline={stageOutline}
                lights={lightsShown ? light : null}
                normalMaps={normalMaps}
                onLightSelect={(selected) => updateLight((state) => ({ ...state, selected }))}
                onLightMove={(index, x, y) => patchLight(index, { x, y })}
                frame={shown}
                count={count}
                fps={fps}
                fpsDraft={fpsDraft}
                scale={scale}
                playing={playing}
                highlight={highlight}
                onFps={changeFps}
                onScale={setScale}
                onPlaying={(play) => { if (play && motion.loop === false && shown === count-1) setFrame(0); setPlaying(play) }}
                onStep={step}
                onFrame={(i) => {
                  setPlaying(false)
                  setFrame(i)
                }}
              />}
        </section>
        <aside className="asset-inspector" aria-label="검수 패널">
              <section aria-label="판단" className="panel">
                <div className="panel-head center">
                  <span className="eyebrow">판단 · {motion.name}</span>
                  <Badge {...motion.judgmentBadge} />
                </div>
                <div className="judge-buttons">
                  <Button keycap="G" bright pressed={motion.judgment.verdict === 'good'} onClick={() => judge('good')}>
                    좋음
                  </Button>
                  <Button keycap="F" bright pressed={motion.judgment.verdict === 'fix'} onClick={() => judge('fix')}>
                    수정 필요
                  </Button>
                </div>
                <Memo value={memo} inputRef={memoRef} onChange={changeMemo} onBlur={() => void memoSave.flush()} />
                <p className="caption">입력하면 바로 저장합니다. 판단하면 다음 미확인 {isCharacter ? '동작' : '이미지'}으로 넘어갑니다.</p>
              </section>
                <section aria-label="자동 검사" className="panel checks">
                  <div className="panel-head">
                    <span className="eyebrow">자동 검사 · {motion.name}</span>
                    <span className="caption">
                      {[motion.file, motion.light?.normalFile].flatMap((f) => (f ? [f.split('/').pop()] : [])).join(', ')} 저장 직후
                      갱신
                    </span>
                  </div>
                  {motion.checks.map((check) => (
                    <CheckRow
                      key={check.id}
                      check={isCharacter ? check : { ...check, label: check.id === 'frameCount' ? '이미지 칸 수' : check.label, detail: check.id === 'size' ? check.detail.replace('프레임', '칸').replace('시트', '전체 그림') : check.detail }}
                      normalIssues={motion.normalIssuePixels.length}
                      pressed={checkPressed(check.id)}
                      onToggle={() => toggleCheck(check.id)}
                      onOpenSettings={onOpenSettings}
                    />
                  ))}
                </section>
          <details className="inspector-fold"><summary>사용한 색 · 기준 팔레트</summary>{paletteCard}</details>
          {normalMaps && <details className="inspector-fold"><summary>빛 미리보기</summary>
                  <LightCard
                    motion={motion}
                    state={light}
                    onStage={lightsShown}
                    onView={setView}
                    onSelect={(selected) => updateLight((state) => ({ ...state, selected }))}
                    onAdd={() =>
                      updateLight((state) => {
                        const added = newLight(state.lights.length)
                        if (state.lights.length >= MAX_LIGHTS || !added) return state
                        // A new light is shown on the stage: 빛 계산 turns on.
                        return { ...state, view: 'light', lights: [...state.lights, added], selected: state.lights.length }
                      })
                    }
                    onRemove={(index) =>
                      updateLight((state) => {
                        const lights = state.lights.filter((_, i) => i !== index)
                        // Without lights there is nothing to show: back to 그린 명암; the next L places light 1 again.
                        const view = lights.length > 0 ? state.view : 'drawn'
                        return { ...state, view, lights, selected: Math.max(0, Math.min(state.selected, lights.length - 1)) }
                      })
                    }
                    onPatch={patchLight}
                    onAmbient={(ambient) => updateLight((state) => ({ ...state, ambient }))}
                    onFlip={() => updateLight((state) => ({ ...state, flip: !state.flip }))}
                  />
          </details>}
        </aside>
      </div>}
    </main>
  )
}

interface PlayerProps {
  characterName: string
  motion: MotionView
  reference: MotionView | null
  bitmap: ImageBitmap | null
  /** What the stage and 실제 크기 show: the sheet, or the lit frame (then stageFrame is 0). */
  stageImage: CanvasImageSource | null
  stageFrame: number
  /** Outlined pixels as drawn on the stage (mirrored with the lit, flipped frame). */
  stageOutline: PixelPos[]
  /** Lights on the stage while 빛 계산 is on; null otherwise. */
  lights: { lights: Light[]; selected: number } | null
  /** The game has normal maps: show the L hint. */
  normalMaps: boolean
  onLightSelect: (index: number) => void
  /** New position in sprite pixels, already kept inside the stage. */
  onLightMove: (index: number, x: number, y: number) => void
  /** 0-based frame on the stage. */
  frame: number
  count: number
  fps: number
  fpsDraft: string
  /** Chosen 배율; when it does not fit this stage, the middle option is shown. */
  scale: number
  playing: boolean
  highlight: Highlight
  onFps: (text: string) => void
  onScale: (scale: number) => void
  onPlaying: (playing: boolean) => void
  onStep: (delta: number) => void
  onFrame: (index: number) => void
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

function Player(props: PlayerProps) {
  const { motion, reference, bitmap, frame, count } = props
  const [referenceMode, setReferenceMode] = useState<'poses' | 'base'>('poses')
  const poses = motion.keyPoses
  const showPoses = Boolean(poses && (referenceMode === 'poses' || !reference))
  const hasReference = showPoses || reference !== null
  const referenceBitmap = useSheetBitmap(showPoses ? poses!.image : reference?.sheet.image ?? null)
  const poseIndex = Math.max(0, poses?.frames.findLastIndex((at) => at <= frame + 1) ?? 0)
  const poseFrame = poses?.frames[poseIndex]
  const sourceRect = showPoses && referenceBitmap && poses ? {
    x: poseIndex % poses.columns * referenceBitmap.width / poses.columns,
    y: Math.floor(poseIndex / poses.columns) * referenceBitmap.height / Math.ceil(poses.frames.length / poses.columns),
    width: referenceBitmap.width / poses.columns,
    height: referenceBitmap.height / Math.ceil(poses.frames.length / poses.columns)
  } : undefined
  const intent = motion.frameIntents?.[frame]
  const fpsId = useId()
  const stageRef = useRef<HTMLDivElement>(null)
  const actualRef = useRef<HTMLDivElement>(null)
  const sepRef = useRef<HTMLSpanElement>(null)
  const scalesRef = useRef<HTMLDivElement>(null)
  const spriteRef = useRef<HTMLDivElement>(null)
  /** Light being dragged with the pointer. */
  const dragging = useRef<number | null>(null)
  /** Light circle with keyboard focus (shows the arrow hint). */
  const [focused, setFocused] = useState<number | null>(null)
  /** Widest canvas the stage holds beside the reference, or the 실제 크기 box. */
  const [room, setRoom] = useState(0)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  /** The sprite box's top-left in the stage; it moves with the 배율, the stage size and the title row. */
  const [spriteAt, setSpriteAt] = useState({ x: 0, y: 0 })
  /** The 배율 segment wrapped to its own line, so its separator would trail the line above. */
  const [wrapped, setWrapped] = useState(false)
  useLayoutEffect(() => {
    const [stage, actual, sep, segment] = [stageRef.current, actualRef.current, sepRef.current, scalesRef.current]
    if (!stage || !actual || !sep || !segment) return
    const measure = (): void => {
      const innerWidth = stage.clientWidth - 2 * STAGE_PAD
      setRoom(hasReference ? (innerWidth - STAGE_GAP) / 2 : innerWidth - 2 * STAGE_GAP - actual.offsetWidth)
      setStageSize({ width: stage.clientWidth, height: stage.clientHeight })
      setWrapped(segment.getBoundingClientRect().top >= sep.getBoundingClientRect().bottom)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [stage, actual, segment]) observer.observe(el)
    return () => observer.disconnect()
  }, [hasReference])
  useLayoutEffect(() => {
    const [stage, sprite] = [stageRef.current?.getBoundingClientRect(), spriteRef.current?.getBoundingClientRect()]
    if (!stage || !sprite) return
    const [x, y] = [sprite.left - stage.left, sprite.top - stage.top]
    setSpriteAt((at) => (at.x === x && at.y === y ? at : { x, y }))
  })
  const fittingScales = scaleOptions(Math.max(motion.sheet.frameWidth, showPoses ? 0 : reference?.sheet.frameWidth ?? 0), room, Math.max(motion.sheet.frameHeight, showPoses ? 0 : reference?.sheet.frameHeight ?? 0), Math.max(1, stageSize.height - 110))
  const scales = hasReference && !fittingScales.includes(1) ? [1, ...fittingScales.slice(-2)] : fittingScales
  const scale = scales.includes(props.scale) ? props.scale : scales[Math.floor(scales.length / 2)]
  const offFrames = new Set(motion.offPixels.map((p) => p.frame))
  const thumbScale = fitScale(motion.sheet, 64)
  const lights = props.lights
  const stageLabel =
    `${props.characterName} ${motion.name} ${frame + 1}번 프레임` +
    (lights ? `. 그린 그림에 ${motion.light ? '노멀맵으로 ' : ''}빛 ${lights.lights.length}개를 계산한 모습` : '') +
    (props.highlight ? `. ${highlightName(props.highlight)} 픽셀에 테두리 표시` : '')
  const lightMeta = lights ? ` · 빛 계산${motion.light ? '' : ' · 노멀맵 없음 · 굴곡 없이 계산'}` : ''

  /**
   * Moves a light to sprite pixel (x, y), kept where its whole circle is inside the stage (lights may leave the
   * frame). The canvas has a 1px pad.
   */
  const moveLight = (index: number, x: number, y: number): void => {
    const clamp = (v: number, at: number, size: number): number =>
      Math.min(Math.floor((size - HANDLE_RADIUS - at) / scale - 1), Math.max(Math.ceil((HANDLE_RADIUS - at) / scale - 1), Math.round(v)))
    props.onLightMove(index, clamp(x, spriteAt.x, stageSize.width), clamp(y, spriteAt.y, stageSize.height))
  }

  /** Pointer drag; only while the primary button is down (a lost pointer capture leaves no drag behind). */
  const dragLight = (index: number, e: ReactPointerEvent<HTMLButtonElement>): void => {
    const sprite = spriteRef.current?.getBoundingClientRect()
    if (dragging.current !== index || (e.buttons & 1) === 0 || !sprite) return
    moveLight(index, (e.clientX - sprite.left) / scale - 1, (e.clientY - sprite.top) / scale - 1)
  }

  /**
   * A light circle's centre in sprite-box px, kept inside the stage like moveLight: after a 배율 or stage size
   * change a light keeps its sprite pixel but its circle stays reachable at the stage edge.
   */
  const inStage = (v: number, at: number, size: number): number => Math.min(size - HANDLE_RADIUS, Math.max(HANDLE_RADIUS, at + v)) - at

  const nudgeLight = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number, light: Light): void => {
    if (e.key === 'Escape') {
      stageRef.current?.focus()
      return
    }
    const arrow = ARROWS[e.key]
    if (!arrow) return
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    moveLight(index, light.x + arrow[0] * step, light.y + arrow[1] * step)
  }

  return (
    <section aria-label="재생" className="player">
      <div ref={stageRef} className={`stage${hasReference ? ' has-reference' : ''}`} tabIndex={-1}>
        <div className="stage-head">
          <div className="stage-title">
            <span className="stage-motion">{motion.name}</span>
            <span className="caption">
              프레임 {frame + 1} / {count}
            </span>
          </div>
          <span className="stage-meta">
            {scale}배{hasReference && scale === 1 ? ' · 실제 크기' : ''} · {motion.durations ? `${motion.durations[frame]}ms` : `${props.fps} FPS`}{lightMeta}
          </span>
        </div>
        {hasReference && (
          <div className="stage-comparison-labels caption">
            <span>동작 그림</span>
            <div className="stage-reference-heading">
              {poses && reference ? (
                <div role="group" aria-label="비교 그림" className="reference-modes">
                  <Button variant="segment" pressed={showPoses} onClick={() => setReferenceMode('poses')}>핵심 자세</Button>
                  <Button variant="segment" pressed={!showPoses} onClick={() => setReferenceMode('base')}>캐릭터 원본</Button>
                </div>
              ) : <span>{showPoses ? '핵심 자세' : '기준 그림'}</span>}
              <span>{showPoses ? `생성 원본 ${poseIndex + 1}/${poses!.frames.length} · 프레임 ${poseFrame} 기준${poseFrame === frame + 1 ? '' : ' · 중간 프레임 참고'}` : `${reference!.sheet.frameWidth}×${reference!.sheet.frameHeight}`}</span>
            </div>
          </div>
        )}
        <div ref={spriteRef} className="stage-sprite">
          <FrameCanvas
            bitmap={props.stageImage}
            sheet={motion.sheet}
            frame={props.stageFrame}
            scale={scale}
            pad={1}
            outline={props.stageOutline}
            label={stageLabel}
          />
          {lights?.lights.map((light, i) => {
            const [cx, cy] = [(1 + light.x) * scale, (1 + light.y) * scale]
            const [hx, hy] = [inStage(cx, spriteAt.x, stageSize.width), inStage(cy, spriteAt.y, stageSize.height)]
            // The tag sits up and right of the circle unless that crosses the stage's right edge or top padding.
            const tagLeft = spriteAt.x + hx + 16 + TAG_ROOM > stageSize.width - STAGE_PAD
            const tagBelow = spriteAt.y + hy - 30 < STAGE_PAD
            const diameter = 2 * light.radius * scale
            const selected = i === lights.selected
            return (
              <Fragment key={i}>
                {diameter <= Math.min(stageSize.width, stageSize.height) && (
                  <span aria-hidden="true" className="light-radius" style={{ left: cx - diameter / 2, top: cy - diameter / 2, width: diameter, height: diameter }} />
                )}
                <button
                  type="button"
                  className="light-handle"
                  data-light-handle=""
                  aria-label={`빛 ${i + 1} 위치 x ${light.x}, y ${light.y}. 끌거나 화살표 키로 옮깁니다`}
                  aria-pressed={selected}
                  style={{ left: hx - HANDLE_RADIUS, top: hy - HANDLE_RADIUS }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    e.currentTarget.setPointerCapture(e.pointerId)
                    dragging.current = i
                    props.onLightSelect(i)
                  }}
                  onPointerMove={(e) => dragLight(i, e)}
                  onPointerUp={() => stageRef.current?.focus()}
                  onLostPointerCapture={() => {
                    dragging.current = null
                  }}
                  onFocus={() => {
                    setFocused(i)
                    props.onLightSelect(i)
                  }}
                  onBlur={() => setFocused(null)}
                  onKeyDown={(e) => nudgeLight(e, i, light)}
                >
                  {selected && <span aria-hidden="true" className="light-ring" />}
                  <span aria-hidden="true" className="light-dot" style={{ background: cssColor(light.color) }} />
                </button>
                {(selected || focused === i) && (
                  <span
                    aria-hidden="true"
                    className="light-tag"
                    style={{ left: tagLeft ? hx - 16 : hx + 16, top: tagBelow ? hy + 8 : hy - 30, transform: tagLeft ? 'translateX(-100%)' : undefined }}
                  >
                    {focused === i ? '화살표: 빛 옮김' : `빛 ${i + 1} · 높이 ${light.height}`}
                  </span>
                )}
              </Fragment>
            )
          })}
        </div>
        {hasReference && (
          <div className="stage-reference">
            <FrameCanvas bitmap={referenceBitmap} sheet={showPoses ? motion.sheet : reference!.sheet} frame={0} scale={scale} pad={1}
              sourceRect={sourceRect}
              label={showPoses ? `${props.characterName} ${motion.name} 핵심 자세 ${poseIndex + 1}, 프레임 ${poseFrame} 기준` : `${props.characterName} 기준 그림`} />
          </div>
        )}
        <div ref={actualRef} className="stage-actual">
          <FrameCanvas bitmap={props.stageImage} sheet={motion.sheet} frame={props.stageFrame} scale={1} />
          <span className="caption">실제 크기</span>
        </div>
      </div>

      {intent && (
        <div className="frame-intent" role="region" aria-label="프레임 의도">
          <div className="frame-intent-current"><span className="caption">프레임 {frame + 1} 의도</span><strong>{intent.intent}</strong></div>
          <div className="frame-intent-next"><span>{frame === count - 1 && motion.loop === false ? '마무리' : '다음 변화'}</span> · {intent.next}</div>
        </div>
      )}

      <div className="controls">
        <Button variant="icon" aria-label="이전 프레임" icon={<Icon name="chevronLeft" size={18} />} onClick={() => props.onStep(-1)} />
        <Button
          variant="icon"
          aria-label="재생"
          pressed={props.playing}
          icon={<Icon name={props.playing ? 'pause' : 'play'} size={18} />}
          onClick={() => props.onPlaying(!props.playing)}
        />
        <Button variant="icon" aria-label="다음 프레임" icon={<Icon name="chevronRight" size={18} />} onClick={() => props.onStep(1)} />
        <span aria-hidden="true" className="controls-sep" />
        <label htmlFor={fpsId} className="fps-label">
          {motion.durations ? '프레임 시간' : 'FPS'}
        </label>
        {motion.durations ? <span className="caption">{motion.durations[frame]}ms · {motion.loop === false ? '한 번' : '반복'}</span> : <input
          id={fpsId}
          type="number"
          min={1}
          max={60}
          className="fps-input"
          value={props.fpsDraft}
          onChange={(e) => props.onFps(e.target.value)}
          onKeyDown={blurOnEscape}
        />}
        <span ref={sepRef} aria-hidden="true" className="controls-sep" style={wrapped ? { visibility: 'hidden' } : undefined} />
        <div ref={scalesRef} role="group" aria-label="배율" className="scales">
          {scales.map((s) => (
            <Button key={s} variant="segment" pressed={scale === s} onClick={() => props.onScale(s)}>
              {s}배
            </Button>
          ))}
        </div>
      </div>

      <div className="duration-timeline" role="group" aria-label="프레임 시간표">
        {Array.from({ length: count }, (_, index) => {
          const duration = motion.durations?.[index] ?? Math.round(1000 / props.fps)
          return <button key={index} type="button" style={{ flexGrow: duration }} aria-pressed={frame === index} aria-label={`${index + 1}번 프레임 · ${duration}ms`} title={`${index + 1}번 · ${duration}ms`} onClick={() => props.onFrame(index)}>{index + 1}<small>{duration}ms</small></button>
        })}
      </div>
      <p className="caption timeline-total">전체 {Math.round(motion.durations?.reduce((sum, value) => sum + value, 0) ?? count * 1000 / props.fps)}ms · 칸의 너비는 재생 시간입니다</p>

      <div role="group" aria-label="프레임" className={`frames${motion.frameIntents ? ' has-intents' : ''}`}>
        {Array.from({ length: count }, (_, i) => {
          const marked = offFrames.has(i + 1)
          const note = motion.frameIntents?.[i]
          const label = `프레임 ${i + 1}` + (note ? `, ${note.intent}` : '') +
            (i === frame ? ', 지금 보는 프레임' : '') + (marked ? ', 기준 밖 색 있음' : '')
          return (
            <button
              key={i}
              type="button"
              className="frame-btn"
              aria-label={label}
              aria-pressed={i === frame ? true : undefined}
              title={note ? `${i + 1}. ${note.intent} · ${note.next}` : undefined}
              onClick={() => props.onFrame(i)}
            >
              <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={i} scale={thumbScale} />
              {marked ? (
                <span className="frame-mark">
                  {i + 1}
                  <span aria-hidden="true" className="frame-dot" />
                </span>
              ) : (
                i + 1
              )}
              {note && <span className="frame-intent-label">{note.intent}</span>}
            </button>
          )
        })}
      </div>

      <div className="key-hints">
        <span>
          <Keycap>Space</Keycap>재생
        </span>
        <span>
          <Keycap>←</Keycap>
          <Keycap>→</Keycap>프레임
        </span>
        <span>
          <Keycap>↑</Keycap>
          <Keycap>↓</Keycap>동작
        </span>
        {props.normalMaps && (
          <span>
            <Keycap>L</Keycap>빛 계산
          </span>
        )}
        <span>
          <Keycap>G</Keycap>
          <Keycap>F</Keycap>판단
        </span>
        <span>
          <Keycap>M</Keycap>메모
        </span>
      </div>
    </section>
  )
}

/** A check detail with frame ranges (`1–8`) kept on one line. */
function keepRanges(detail: string): ReactNode[] {
  return detail.split(/(\d+–\d+)/).map((part, i) => (i % 2 === 1 ? <span key={i} className="nowrap">{part}</span> : part))
}

/**
 * One 자동 검사 row. Failing palette / transparency rows and failing or 다시 확인 노멀맵 rows toggle the pixel outline;
 * 기준 없음 rows offer 기준 정하기.
 */
function CheckRow(props: { check: AutoCheck; normalIssues: number; pressed: boolean; onToggle: () => void; onOpenSettings: () => void }) {
  const { check } = props
  const cells = (
    <>
      <span className="check-label">{check.label}</span>
      <Badge {...check.badge} />
      <span className="check-detail">{keepRanges(check.detail)}</span>
    </>
  )
  if (check.status === 'no_baseline') {
    return (
      <div className="check-row">
        <span className="check-label">{check.label}</span>
        <Badge {...check.badge} />
        <span className="check-detail with-action">
          {check.detail}
          <Button variant="text" onClick={props.onOpenSettings}>
            기준 정하기
          </Button>
        </span>
      </div>
    )
  }
  // A 노멀맵 row with nothing to outline (크기 다름, unreadable file) is not a toggle.
  const outlinable =
    check.id === 'normal'
      ? check.status !== 'pass' && props.normalIssues > 0
      : check.status === 'fail' && (check.id === 'palette' || check.id === 'transparency')
  if (!outlinable) return <div className="check-row">{cells}</div>
  return (
    <button type="button" className="check-row" aria-pressed={props.pressed} onClick={props.onToggle}>
      {cells}
    </button>
  )
}

interface LightCardProps {
  motion: MotionView
  state: LightState
  /** The lights are drawn on the stage (빛 계산 with a usable normal map or none). */
  onStage: boolean
  onView: (view: LightState['view']) => void
  onSelect: (index: number) => void
  onAdd: () => void
  onRemove: (index: number) => void
  onPatch: (index: number, patch: Partial<Light>) => void
  onAmbient: (ambient: number) => void
  onFlip: () => void
}

/** Light.dc.html 빛 card: 보기 toggle, light chips (up to 3), the selected light's settings, 주변광 and 좌우 뒤집기. */
function LightCard(props: LightCardProps) {
  const { motion, state } = props
  const lit = state.view === 'light'
  const current = state.lights[state.selected]
  const full = state.lights.length >= MAX_LIGHTS
  const limitId = useId()
  const fileName = (path: string): string | undefined => path.split('/').pop()
  return (
    <section aria-label="빛" className="panel">
      <div className="light-head">
        <div className="light-title">
          <span className="eyebrow">빛 · {motion.name}</span>
          <span className="caption">
            {motion.light ? (
              <>
                노멀맵 <span className="mono">{fileName(motion.light.normalFile)}</span> · 색 <span className="mono">{fileName(motion.file)}</span>
              </>
            ) : (
              motion.noNormalNote
            )}
          </span>
        </div>
        <div role="group" aria-label="보기" className="light-views">
          <Button variant="segment" pressed={!lit} onClick={() => props.onView('drawn')}>
            그린 명암
          </Button>
          <Button variant="segment" pressed={lit} onClick={() => props.onView('light')}>
            빛 계산
            <Keycap>L</Keycap>
          </Button>
        </div>
      </div>
      <div className="light-chips">
        {state.lights.map((light, i) => (
          <button key={i} type="button" className="light-chip" aria-pressed={i === state.selected} onClick={() => props.onSelect(i)}>
            <span aria-hidden="true" className="light-chip-dot" style={{ background: cssColor(light.color) }} />빛 {i + 1}
          </button>
        ))}
        <span className="light-add">
          <Button variant="text" icon={<Icon name="plus" />} disabled={full} aria-describedby={full ? limitId : undefined} onClick={props.onAdd}>
            빛 추가
          </Button>
          {full && (
            <span id={limitId} className="caption">
              3개까지
            </span>
          )}
        </span>
        {props.onStage && <span className={full ? 'caption own-line' : 'caption'}>무대에서 끌어서 옮깁니다</span>}
      </div>
      {current && (
        // Keyed by the light count too: after 지우기 another light can take the selected index, and the fields keep drafts.
        <div key={`${state.selected}/${state.lights.length}`} className="light-edit">
          <div className="light-edit-head">
            <span className="light-name">
              빛 {state.selected + 1}
              <span className="mono light-pos">
                x {current.x} · y {current.y}
              </span>
            </span>
            <Button variant="text" onClick={() => props.onRemove(state.selected)}>
              지우기
            </Button>
          </div>
          <div className="light-fields">
            <NumberField label="높이" unit="px" step={1} min={0} value={current.height} onChange={(height) => props.onPatch(state.selected, { height })} />
            <NumberField label="세기" step={0.01} min={0} value={current.energy} onChange={(energy) => props.onPatch(state.selected, { energy })} />
            <NumberField label="반경" unit="px" step={1} min={1} value={current.radius} onChange={(radius) => props.onPatch(state.selected, { radius })} />
          </div>
          <div role="group" aria-label="빛 색" className="light-colors">
            <span className="light-label">색</span>
            {SWATCHES.map((swatch) => (
              <button
                key={swatch.name}
                type="button"
                className="swatch"
                aria-label={`빛 색 ${swatch.name}`}
                aria-pressed={sameColor(current.color, swatch.rgb)}
                style={{ background: cssColor(swatch.rgb) }}
                onClick={() => props.onPatch(state.selected, { color: swatch.rgb })}
              />
            ))}
          </div>
        </div>
      )}
      <div className="light-fields">
        <NumberField label="주변광" step={0.01} min={0} value={state.ambient} onChange={props.onAmbient} />
        <Button className="light-flip" pressed={state.flip} icon={<Icon name="flip" />} onClick={props.onFlip}>
          좌우 뒤집기
        </Button>
      </div>
    </section>
  )
}

/** Number input that applies each valid value (≥ min) as it is typed; the parent remounts it for another light. */
function NumberField(props: { label: string; value: number; step: number; min: number; unit?: string; onChange: (value: number) => void }) {
  const id = useId()
  const [draft, setDraft] = useState(String(props.value))
  const change = (text: string): void => {
    setDraft(text)
    const n = Number(text)
    if (text === '' || !Number.isFinite(n) || n < props.min) return
    props.onChange(n)
  }
  return (
    <div className="light-field">
      <label htmlFor={id} className="light-label">
        {props.label}
      </label>
      <input
        id={id}
        type="number"
        className="fps-input"
        step={props.step}
        min={props.min}
        value={draft}
        onChange={(e) => change(e.target.value)}
        onKeyDown={blurOnEscape}
      />
      {props.unit && <span className="caption">{props.unit}</span>}
    </div>
  )
}

function Memo(props: {
  value: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  onChange: (text: string) => void
  onBlur: () => void
}) {
  const id = useId()
  return (
    <div className="memo">
      <label htmlFor={id} className="memo-label">
        메모
        <Keycap>M</Keycap>
        선택
      </label>
      <textarea
        id={id}
        ref={props.inputRef}
        className="input"
        rows={2}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        onBlur={props.onBlur}
        onKeyDown={blurOnEscape}
      />
    </div>
  )
}
