import { PortraitPreview } from './Portrait'
import { AssetRoleSelect } from './AssetRoleSelect'
import { CharacterScreen } from './character/CharacterScreen'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isAssetFps } from '../../shared/assetsStatus'
import { DIRECTION_LABELS, characterMotionSummary, directionReference, isBasePicture, missingMotionDirectionsNotice } from '../../shared/animation'
import type { CharacterListView, CharacterView, MotionView, WeaponItem } from '../../shared/types'
import { errorText, isEditableTarget, positiveInt } from '../input'
import { useNewest } from '../wb/useNewest'
import { AixelNewVersionLink, AixelOpenButton, useAixelNotices } from './aixel/entry'
import { Button, Keycap, ReviewLayout, ReviewListContext, ScreenHeader, Spinner, useNarrow, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../ui'
import { controlTarget } from '../ui/decisionKeys'
import { ASSET_KINDS, isCharacter } from '../../shared/maker/kinds'
import { useWorkbenchQuery } from '../wb/useWorkbenchQuery'
import { useCombatView } from '../gym/combatPlayback'
import { motionLabels, ownSkills } from '../../shared/characterStage'
import { combatMotionLine } from '../motionUse'
import { RenameDialog } from './maker/MakerActions'
import { useAssetRemoval } from './removal/AssetRemoval'
import { STATIC_HELP, StaticProps, StaticReadBar, StaticStage, StaticViewBar, staticFileLabel, useStaticState, type StaticView } from './StaticAssetPreview'
import { useAssetOverview } from './home/AssetsHome'
import { RoomEditor, type InitialRoomTool, type RoomAssetRequest } from './maker/RoomEditor'
import { useSheetBitmap } from './sprite'
import { AutoChecks, visibleAssetChecks } from './player/AutoChecks'
import { NONE, highlightPixels, type Highlight } from './player/highlight'
import { PaletteCard } from './player/PaletteCard'
import { PlayerReadBar, PlayerViewBar, SpriteStage, characterMotionLabel, compareOptions, scaleOptions, type Compare } from './player/SpritePlayer'
import { EquipmentPanel, useEquipment } from './equipment/EquipmentPanel'
import { ItemCombatCard } from './equipment/ItemCombatCard'
import { WeaponStage } from './equipment/WeaponStage'
import { effectKindsFor, effectTargetFile, effectTargetKey, type AssetEffect } from '../../shared/assetEffects'
import { selectShaderEffects } from '../../shared/effectShader'
import { EffectClockRead, EffectReadout, EffectSpriteStage, EffectStaticStage, EffectViewControls, ViewTabs } from './effects/EffectStage'
import { useEffectClock } from './effects/effectClock'
import { useAssetEffects } from './effects/useAssetEffects'
import { useEffectMaterial } from './effects/useEffectMaterial'
import { materialStatus } from './effects/materialStatus'
import { EffectPanel, MaterialBox } from './effects/EffectPanel'
import './assets.css'
import './asset-sheet.css'

/** A frame cell or the 재생 button: parts of the player, which leave Space to it (2차 V1 decision). */
function playerControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.as-frame, .as-play') !== null
}

/** `side`: the 검사·장비 tab beside the picture (kept over 「aixel에서 가져오기」). */
export interface AssetLocation { name: string; motion: string; frame: number; gamePalette?: true; side?: 'checks' | 'equipment' }
export type RequestMotion = (character: string, motionName: string) => void

interface AssetsTabProps {
  initialLocation?: AssetLocation | null
  registrationMigrated?: boolean
  onGym: (location: AssetLocation) => void
  gameId: string
  /** Character to open first (restored last location); falls back to the first one. */
  initialCharacter: string | null
  newSkill?: { current: boolean; unused?: true }
  rememberSelection?: boolean
  onOpenSettings: (tab?: 'palette') => void
  onLibrary: () => void
  onNewRoomAsset?: (request: RoomAssetRequest) => void
  backLabel?: string
  initialRoomTool?: InitialRoomTool
  /** Opens the make page of an asset made in this game (관절·부위 다시 요청). */
  onMake?: (char: string, registered?: boolean, roomTool?: RoomAssetRequest['tool']) => void
  /** aixel에서 가져오기 at one aixel asset (새 묶음 알림). */
  onMigration?: () => void
  /** `at`: the motion, cut and side tab shown, to come back to. */
  onAixelImport?: (assetId: string | null, at?: AssetLocation) => void
  onShowCharacter?: (name: string) => void
  onOpenSkill?: (id: string, character: string) => void
  onRequestMotion?: RequestMotion
  /** The asset shown is a room (the app reopened on it), so the top bar can light 「방」. */
  onRoomShown?: () => void
}

function pickCharacter(list: CharacterListView, wanted: string | null): string | null {
  if (wanted && list.characters.some((c) => c.name === wanted)) return wanted
  return list.characters[0]?.name ?? null
}

function patchMotion(view: CharacterView | null, name: string, patch: (m: MotionView) => MotionView): CharacterView | null {
  if (!view) return view
  return { ...view, motions: view.motions.map((m) => (m.name === name ? patch(m) : m)) }
}

function supportsEquipment(view: CharacterView): boolean {
  return (view.kind ?? 'character') === 'character' &&
    (view.aixelManaged === true || view.swapWeapon === true || view.motions.some((motion) => motion.hand !== undefined))
}

/** A registered asset (에셋 › 게임에 들어간 것): loads it, then shows its sheet (AssetSheet). */
export function AssetsTab({ gameId, rememberSelection = true, newSkill, initialCharacter, initialLocation, registrationMigrated, onGym, onOpenSettings, onLibrary, backLabel = '에셋', initialRoomTool, onNewRoomAsset, onMake, onAixelImport, onMigration, onRoomShown, onShowCharacter, onOpenSkill, onRequestMotion }: AssetsTabProps) {
  const [initial] = useState(initialCharacter)
  const [list, setList] = useState<CharacterListView | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [character, setCharacter] = useState<CharacterView | null>(null)
  const [weapons, setWeapons] = useState<WeaponItem[] | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string | null>(null)
  /** 「그림 살피기」 of a character, on this motion: its frames, checks and colours. Null: its stage. */
  const [inspected, setInspected] = useState<AssetLocation | null>(initialLocation ?? null)

  const started = useNewest()
  const loadList = useCallback(async () => {
    const newest = started()
    try {
      const next = await window.wb.listCharacters(gameId)
      if (!newest()) return
      setList(next)
      setError(null)
      setSelected((current) => pickCharacter(next, current ?? initial))
    } catch (e) {
      if (newest()) setError(errorText(e))
    }
  }, [gameId, initial, started])

  useEffect(() => {
    void loadList()
  }, [loadList])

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
      async (view) => {
        const items = view && (supportsEquipment(view) || view.kind === 'item')
          ? await window.wb.weaponItems(gameId).catch(() => null) : []
        if (!alive) return
        setWeapons(items)
        setCharacter(view)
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
    if (rememberSelection && selected) void window.wb.setLast({ gameId, tab: 'assets', item: selected })
  }, [gameId, selected, rememberSelection])
  const shownRoom = character?.kind === 'map' && character.name === selected
  useEffect(() => { if (shownRoom) onRoomShown?.() }, [shownRoom, onRoomShown])

  const frame = (children: ReactNode, title = '에셋', actions?: ReactNode): ReactNode => <div className="review-screen" role="region" aria-label="게임에 넣은 에셋">
    <ScreenHeader back={{ label: backLabel, onClick: onLibrary }} title={title} actions={actions} />
    <div className="as-message">{children}</div>
  </div>
  if (list && list.characters.length === 0) return frame(<p className="caption">등록 에셋을 찾을 수 없습니다.</p>)
  if (error) return frame(<p role="alert">{error}</p>)
  if (!list || !character || character.name !== selected) return frame(<p className="caption" role="status"><Spinner />에셋을 불러오는 중…</p>, selected ?? '에셋')
  if (character.role === 'portrait' && !inspected) return frame(<PortraitPreview gameId={gameId} info={character.portrait}
    motions={character.motions.filter(m => !m.unregistered)} />, character.displayName || character.name,
    <Button onClick={() => setInspected({ name: character.name, motion: '기준그림', frame: 0 })}>그림 살피기</Button>)
  const isStage = isCharacter(character) && character.motions.some((motion) => !motion.unregistered)
  if (isStage && !inspected && !(registrationMigrated && character.name === initialCharacter)) return <CharacterScreen newSkill={initialCharacter === character.name ? newSkill : undefined} key={JSON.stringify([gameId, character.name])} gameId={gameId}
    character={character} characters={list.characters} backLabel={backLabel} onBack={onLibrary} onCharacter={setCharacter} onReload={() => { setRevision((r) => r + 1); void loadList() }}
    onInspect={(motion) => setInspected({ name: character.name, motion: motion ?? '', frame: 0 })} onShow={onShowCharacter ?? setSelected} onOpenSkill={onOpenSkill && ((id) => onOpenSkill(id, character.name))}
    onRequestMotion={onRequestMotion} onAixelImport={onAixelImport && ((assetId) => onAixelImport(assetId))} onMigration={onMigration}
    onGym={(motion) => onGym({ name: character.name, motion, frame: 0 })} />
  return <AssetSheet key={JSON.stringify([gameId, character.name])} gameId={gameId} character={character} weapons={weapons}
    registeredAssets={list.characters} initialLocation={isStage || character.role === 'portrait' ? inspected : initialLocation ?? null}
    registrationMigrated={registrationMigrated && character.name === initialCharacter}
    onCharacter={setCharacter} onReload={() => { setRevision((r) => r + 1); void loadList() }}
    onGym={onGym} onOpenSettings={onOpenSettings} onLibrary={isStage || character.role === 'portrait' ? () => setInspected(null) : onLibrary} backLabel={character.role === 'portrait' ? '초상 미리 보기' : isStage ? '캐릭터 무대' : backLabel} initialRoomTool={initialRoomTool} onNewRoomAsset={onNewRoomAsset} onMake={onMake} onAixelImport={onAixelImport} onMigration={onMigration} />
}

/** A failing check's words for the 상태 한 줄: how many fail across the asset, then the first one. */
function checkStatus(checks: MotionView['checks']): ScreenStatus | null {
  const failing = checks.filter((c) => c.status === 'fail')
  if (failing.length === 0) return null
  return { word: `자동 검사 실패 ${failing.length}`, rest: `${failing[0].label} · ${failing[0].detail}` }
}

const KEYS_HELP = 'Space 재생·멈추기, ← → 컷, ↑ ↓ 동작'
/** The effects tab's sentences (design-notes "?에 넣을 글"). */
const EFFECT_HELP = [
  '켜진 효과를 위에서부터 적용합니다. 빛 번짐은 그 줄까지 만든 그림에 적용합니다.',
  // Godot에서 연결 (design-notes "?에 넣을 글"; the 지원하는 연결 / 지원하지 않음 note at the top of effect.gdshader,
  // effectShader.ts godotEffectShader, F2a-fix3-picks).
  'Godot에서 연결: 캐릭터는 그 동작을 재생하는 노드의, 맵과 소품은 그 그림을 보이는 노드의 Material에 effect.tres를 넣습니다.',
  '지원하는 연결: Sprite2D(그림 한 장 전체, 또는 region_rect나 hframes/vframes로 고른 한 프레임. 반전, 배율, centered, offset 포함), AnimatedSprite2D(SpriteFrames의 한 프레임. 트림한 AtlasTexture와 margin 포함), 직접 그리기(사각형 하나에 그림 한 장이나 한 프레임. 원본보다 크게 그리면 fx_rect_scale에 그리는 크기 ÷ 원본 크기).',
  '지원하지 않음: 한 사각형에 여러 프레임을 한꺼번에 그리기, 그림보다 넓은 영역에 투명 여백을 더해 그리기, 트림한 아틀라스 프레임에 안개.'
]

/**
 * 등록 에셋 한 장 (Asset-Sheet, Asset-Base, Asset-Static, Asset-Pending .dc.html): 화면 머리, the motions (and requests
 * not yet in the game) in the 목록 칸, the stage with its 보기 줄 and 읽는 줄, and checks and colours in the side panel.
 * 애니메이션 만들기 opens its form in the side panel (Asset-AnimNew); a request opens its review (Asset-MotionReview).
 */
function AssetSheet({ gameId, character, weapons, registeredAssets, initialLocation, registrationMigrated, onCharacter, onReload, onGym, onOpenSettings, onLibrary, backLabel, initialRoomTool, onNewRoomAsset, onMake, onAixelImport, onMigration }: {
  registrationMigrated?: boolean
  gameId: string; character: CharacterView; initialLocation: AssetLocation | null
  weapons: WeaponItem[] | null
  registeredAssets: CharacterListView['characters']
  onCharacter: (update: (view: CharacterView | null) => CharacterView | null) => void
  onReload: () => void
  onGym: (location: AssetLocation) => void; onOpenSettings: (tab?: 'palette') => void; onLibrary: () => void; backLabel: string; initialRoomTool?: InitialRoomTool; onNewRoomAsset?: (request: RoomAssetRequest) => void; onMake?: (char: string, registered?: boolean, roomTool?: RoomAssetRequest['tool']) => void
  onMigration?: () => void
  onAixelImport?: (assetId: string | null, at?: AssetLocation) => void
}) {
  const aixelNew = useAixelNotices(gameId).notices?.newVersions.find((entry) => entry.asset === character.name)
  const { overview } = useAssetOverview(gameId)
  const narrow = useNarrow()
  const [motionName, setMotionName] = useState<string | null>(initialLocation?.name === character.name ? initialLocation.motion : null)
  const [frame, setFrame] = useState(initialLocation?.name === character.name ? initialLocation.frame : 0)
  const [playing, setPlaying] = useState(true)
  const [compare, setCompare] = useState<Compare>('poses')
  const [scale, setScale] = useState(0)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [effectRoom, setEffectRoom] = useState({ width: 0, height: 0 })
  const [sideTab, setSideTab] = useState<'checks' | 'equipment'>(initialLocation?.name === character.name ? initialLocation.side ?? 'checks' : 'checks')
  const [highlight, setHighlight] = useState<Highlight>(null)
  const [fpsDraft, setFpsDraft] = useState('')
  const [fpsProblem, setFpsProblem] = useState('')
  /** The newest speed on its way to the file, with the one the file has: shown again when it does not save. */
  const unsavedFps = useRef<{ name: string; saved: number } | null>(null)
  const staticState = useStaticState()
  const [viewTab, setViewTab] = useState<'picture' | 'effects' | 'room'>(() => character.hasRoomWork || initialRoomTool ? 'room' : 'picture')
  const [creatingRoom, setCreatingRoom] = useState(false)
  /** 비교 원본 on the effects tab; null = the kind's default (on for characters and props, off for maps). */
  const [effectCompare, setEffectCompare] = useState<boolean | null>(null)
  const [fxDraft, setFxDraft] = useState<AssetEffect | null>(null)
  const [effectActual, setEffectActual] = useState(false)
  const [effectScale, setEffectScale] = useState(1)
  /** A static picture's effects clock plays on its own (a character's follows its frames). */
  const [effectPlaying, setEffectPlaying] = useState(true)
  /** A target in asset-effects.json whose picture is gone (lead decision 1), picked in the 목록 칸's last group. */
  const [missingKey, setMissingKey] = useState<string | null>(null)
  const effects = useAssetEffects(gameId, character.name)
  const clock = useEffectClock()

  const motions = character.motions
  const kind = character.kind ?? 'character'
  const isCharacter = kind === 'character'
  const tag = isCharacter && (character.role === 'player' || character.role === 'enemy' || character.role === 'boss') ? character.role : null
  const combatView = useCombatView(tag ? gameId : undefined)
  const { data: links } = useWorkbenchQuery(async wb => {
    if (!tag) return null
    const [game, plays] = await Promise.all([wb.getCharacterGame(gameId, character.name), wb.listPlayAssets(gameId)])
    return { game, skills: ownSkills(plays.skills, character.name) }
  }, [gameId, character.name, tag], { gameId, scopes: ['characterSettings', 'effects', 'assets', 'settings'] })
  const labels = tag && links && motionLabels(motions, links.game.settings, links.game.motionNames, tag, combatView === 'side', links.skills)
  const primaryImage = kind === 'tileset' || kind === 'material' ? 'tiles' : null
  const requestedIndex = motions.findIndex((m) => m.name === motionName)
  const motionIndex = requestedIndex >= 0 ? requestedIndex : Math.max(0, motions.findIndex((m) => m.name === primaryImage))
  const motion: MotionView | null = motions[motionIndex] ?? null
  const motionKey = motion ? `${character.name}/${motion.name}` : null
  const count = Math.max(1, motion?.sheet.frameCount ?? 1)
  const shown = frame % count
  const importHere = onAixelImport && ((assetId: string | null): void =>
    onAixelImport(assetId, motion ? { name: character.name, motion: motion.name, frame: shown, side: sideTab } : undefined))
  const typedFps = positiveInt(fpsDraft)
  const fps = isAssetFps(typedFps) ? typedFps : (motion?.fps ?? 12)
  const durations = motion ? motion.durations ?? Array.from({ length: count }, () => Math.round(1000 / fps)) : []
  const effectKinds = effectKindsFor(kind)
  const effectsTab = viewTab === 'effects' && effectKinds.length > 0
  const motionKeys = new Set(motions.map((m) => effectTargetKey(kind, m.name)))
  /** Targets with effects whose picture is not there (lead decision 1): listed apart, never moved to another picture. */
  const missingTargets = effectKinds.length > 0 ? effects.keys.filter((key) => !motionKeys.has(key)).sort((a, b) => a.localeCompare(b)) : []
  // With no picture left at all, the effects tab opens on the first target whose picture is gone.
  const missing = !effectsTab ? null : missingKey !== null && missingTargets.includes(missingKey) ? missingKey : motions.length === 0 ? missingTargets[0] ?? null : null
  const effectTarget = missing ?? (motion ? effectTargetKey(kind, motion.name) : null)
  const effectCount = (name: string): number => effects.list(effectTargetKey(kind, name)).length
  useEffect(() => {
    setFpsDraft(motion ? String(motion.fps) : '')
  }, [motionKey, motion?.fps])

  useEffect(() => {
    if (!isCharacter || !playing || !motionKey) return
    const id = window.setTimeout(() => {
      if (shown === count - 1 && motion?.loop === false) { setPlaying(false); return }
      setFrame((f) => (f + 1) % count)
    }, motion?.durations?.[shown] ?? 1000 / fps)
    return () => window.clearTimeout(id)
  }, [isCharacter, playing, motionKey, fps, count, shown, motion?.durations, motion?.loop])

  const bitmap = useSheetBitmap(motion?.sheet.image ?? null, motion?.weaponless)
  const pixels = useMemo(() => (motion ? highlightPixels(highlight, motion, bitmap, character.paletteSwatches) : NONE), [highlight, motion, bitmap, character.paletteSwatches])
  const frameOutline = useMemo(() => pixels.filter((p) => p.frame === shown + 1), [pixels, shown])
  const hasEquipment = supportsEquipment(character)
  const equipment = useEquipment(gameId, hasEquipment ? character.name : null, weapons, motion, shown,
    (name, hand) => onCharacter((view) => patchMotion(view, name, (entry) => ({ ...entry, hand }))))
  const receivedHand = character.aixelManaged === true && motion?.hand?.source === 'rig'

  const directionLayout = character.directions
  const directedReference = motion && directionLayout && motion.sheet.frameCount > 1
    ? directionReference(motions, directionLayout, motion.dir ?? directionLayout.base) : undefined
  const reference = directedReference ?? motions.find((entry) => entry.sheet.frameCount === 1 && isBasePicture(entry.name)) ?? null
  const compares = motion ? compareOptions(motion, reference) : []
  const shownCompare = compares.includes(compare) ? compare : compares[0] ?? null
  const widest = motion ? Math.max(motion.sheet.frameWidth, shownCompare === 'base' ? reference?.sheet.frameWidth ?? 0 : 0) : 1
  const tallest = motion ? Math.max(motion.sheet.frameHeight, shownCompare === 'base' ? reference?.sheet.frameHeight ?? 0 : 0) : 1
  const scales = scaleOptions(widest, tallest, room.width, room.height, equipment.pad)
  // The largest 배율 that fits unless one that fits was picked (Asset-Sheet: 3배 at 1440, 2배 at 1100).
  const shownScale = scales.includes(scale) ? scale : scales[scales.length - 1]

  /** The 목록 칸 rows show motions and missing views. ↑↓ move through them. */
  type Row = { motion: string | null; missing: string | null }
  const variants = new Map<string, MotionView[]>()
  for (const entry of motions) {
    if (!entry.of || !motions.some(base => base.name === entry.of && !base.of)) continue
    const group = variants.get(entry.of)
    if (group) group.push(entry)
    else variants.set(entry.of, [entry])
  }
  const groupedMotions = motions.flatMap(entry => {
    if (entry.of && variants.get(entry.of)?.includes(entry)) return []
    return [entry, ...(variants.get(entry.name) ?? [])]
  })
  const rows: Row[] = [...groupedMotions.map((m) => ({ motion: m.name, missing: null })),
    ...(effectsTab ? missingTargets.map((key) => ({ motion: null, missing: key })) : [])]
  const rowAt = missing !== null ? rows.findIndex((r) => r.missing === missing) : rows.findIndex((r) => r.motion === motion?.name)
  const selectRow = (index: number): void => {
    const row = rows[index]
    if (!row) return
    setMissingKey(row.missing)
    if (row.missing !== null) return
    setMotionName(row.motion)
    setFrame(0)
  }
  /** A frame picked (pressed, or ← →) shows its effects at the frame's start; pausing leaves the clock where it was. */
  const showFrame = (index: number): void => {
    setPlaying(false)
    setFrame(index)
    clock.set(durations.slice(0, index).reduce((sum, ms) => sum + ms, 0))
  }
  const selectHighlight = (next: Highlight): void => {
    setHighlight(next)
    if (!motion || !next) return
    if (count === 1) {
      setPlaying(false)
      return
    }
    const positions = highlightPixels(next, motion, bitmap, character.paletteSwatches)
    if (positions.length === 0) return
    if (positions.some((pixel) => pixel.frame === shown + 1)) {
      setPlaying(false)
      return
    }
    showFrame(positions.reduce((first, pixel) => Math.min(first, pixel.frame), count) - 1)
  }
  const step = (delta: number): void => {
    showFrame((shown + delta + count) % count)
  }
  const changeFps = (text: string): void => {
    setFpsDraft(text)
    const n = positiveInt(text)
    if (!motion || !isAssetFps(n)) return
    const { name } = motion
    const { saved } = unsavedFps.current?.name === name ? unsavedFps.current : { saved: motion.fps }
    const mine = unsavedFps.current = { name, saved }
    onCharacter((view) => patchMotion(view, name, (m) => ({ ...m, fps: n })))
    window.wb.setFps(gameId, character.name, name, n).then(() => {
      setFpsProblem('')
      if (unsavedFps.current === mine) unsavedFps.current = null
      else if (unsavedFps.current?.name === name) unsavedFps.current.saved = n
    }, (e: unknown) => {
      setFpsProblem(`재생 속도를 저장하지 못했습니다. ${errorText(e)}`)
      // A newer one on its way decides.
      if (unsavedFps.current !== mine) return
      unsavedFps.current = null
      onCharacter((view) => patchMotion(view, name, (m) => ({ ...m, fps: mine.saved })))
    })
  }
  // Keyboard per plan-v1 §3; never while typing in a field or using the request form. On a request's review only ↑↓
  // (its own Enter and R decide). Registered once per mount; the handler reads this render's state through the ref.
  const playerKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  playerKey.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isEditableTarget(e.target)) return
    if (document.querySelector('section.help') !== null) return
    switch (e.code) {
      case 'ArrowUp':
        selectRow(Math.max(0, rowAt - 1))
        break
      case 'ArrowDown':
        selectRow(Math.min(rows.length - 1, rowAt + 1))
        break
      case 'Space':
        // The frame cells and 재생 are the player's own: Space there plays or pauses (lead, 2차 V1) instead of pressing them.
        if (controlTarget(e.target) && !playerControl(e.target)) return
        // A static picture's effects clock plays and pauses on its own (AssetFx-Map).
        if (effectsTab && !isCharacter && missing === null) { setEffectPlaying((p) => !p); break }
        if (!isCharacter || count < 2 || !motion) return
        if (!playing && motion.loop === false && shown === count - 1) setFrame(0)
        setPlaying((p) => !p)
        break
      case 'ArrowLeft':
      case 'ArrowRight':
        if (!isCharacter || count < 2) return
        step(e.code === 'ArrowLeft' ? -1 : 1)
        break
      default:
        return
    }
    e.preventDefault()
  }
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => playerKey.current(e)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // The target's Godot material (F2): read on the effects tab for a motion or picture that is there (not 기준그림).
  const isReference = isCharacter && motion?.sheet.frameCount === 1 && (motion.of === '기준그림' || motion.name === reference?.name)
  const materialTarget = effectsTab && missing === null && !isReference ? effectTarget : null
  const material = useEffectMaterial(gameId, character.name, materialTarget, effects.savedVersion, materialTarget !== null && effects.unsaved(materialTarget),
    materialTarget === null ? '' : JSON.stringify(effects.list(materialTarget)), () => materialTarget === null ? Promise.resolve(false) : effects.whenSaved(materialTarget))
  const help = useMemo<ScreenHelp>(() => ({ topic: 'motion', items: [
    ...(effectsTab ? EFFECT_HELP : isCharacter ? [] : STATIC_HELP),
    ...(isCharacter ? [KEYS_HELP] : [])
  ] }), [isCharacter, effectsTab])

  // The effects' clock (impl-plan F1 "시간"): a character's runs while its frames play and stops where it is when paused
  // (the stage never moves on pausing); a picked frame sets it (showFrame). A static picture's runs on its own 재생.
  // A new target starts at 0.
  const clockRuns = effectsTab && missing === null && (isCharacter ? playing && count > 1 : effectPlaying)
  useEffect(() => { clock.play(clockRuns) }, [clock, clockRuns])
  useEffect(() => { clock.set(0) }, [clock, effectTarget])
  useScreenHelp(help)

  const kindLabel = ASSET_KINDS.find((k) => k.id === kind)?.label ?? '에셋'
  const removal = useAssetRemoval()
  const title = character.displayName ?? character.name
  const [renaming, setRenaming] = useState(false)
  const isMap = kind === 'map'
  const registered = overview?.registered.find((row) => row.name === character.name)
  const mapPicture = isMap && viewTab === 'picture'
  const canRemake = mapPicture && registered?.mapDesign
  const remakeButton = onMake && canRemake
    ? <Button onClick={() => onMake(character.name)}>디자인부터 다시 만들기</Button> : null
  // 1-8: the status already says 「aixel에서 관리」; the ID moved to 「…」 so the name keeps its room.
  const aixelGuide = !isMap && (character.aixelManaged ? <>
    {character.aixelAssetId && <AixelOpenButton gameId={gameId} target={{ screen: 'asset', assetId: character.aixelAssetId }} />}
    {importHere && character.aixelAssetId && <Button onClick={() => importHere(character.aixelAssetId ?? null)}>aixel에서 가져오기</Button>}
  </> : onMigration && <Button onClick={onMigration}>aixel로 옮기기</Button>)
  const more: MoreItem[] = [
    { label: '이름 변경', onSelect: () => setRenaming(true) },
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, character.dir) },
  ]
  const aixelId = character.aixelAssetId
  if (aixelId) more.push({ label: 'aixel ID 복사', onSelect: () => void navigator.clipboard.writeText(aixelId) })
  if (isCharacter && motion) more.push({ label: '검사 장면에서 시험', onSelect: () => onGym({ name: character.name, motion: motion.name, frame: shown }) })
  if (removal && !isMap) more.push({ label: '게임에서 빼기', onSelect: () => removal({ type: 'asset', id: character.name }, onLibrary) })
  const back = { label: backLabel, onClick: onLibrary }
  const tabs = effectKinds.length > 0 || isMap
    ? <ViewTabs tab={viewTab} onTab={setViewTab} effects={effectKinds.length > 0} room={isMap} /> : null
  const createRoomButton = isMap && <Button onClick={() => {
    setCreatingRoom((open) => !open)
    setViewTab('room')
  }}>이 방으로 새 방</Button>
  const assetActions = <>{remakeButton}{createRoomButton}</>
  if (isMap && viewTab === 'room') return <RoomEditor key={character.name} gameId={gameId} name={character.name} title={title}
    tabs={tabs} actions={assetActions} backLabel={backLabel} initialTool={initialRoomTool} onNewRoomAsset={onNewRoomAsset} onOpenMaterial={onMake} onBack={onLibrary} form={creatingRoom ? {
      onCancel: () => setCreatingRoom(false),
      onCreated: (name) => {
        setCreatingRoom(false)
        onMake?.(name)
      }
    } : undefined} />

  const directionNotice = directionLayout && missingMotionDirectionsNotice(
    motions.map(({ name, of, dir, sheet }) => ({ name, of, dir, frameCount: sheet.frameCount })),
    directionLayout
  )
  const motionRows = groupedMotions.map(entry => {
    if (!directionLayout || entry.of || entry.sheet.frameCount < 2) return { entry, summary: null }
    const present = directionLayout.drawn.filter(dir => dir === directionLayout.base || variants.get(entry.name)?.some(m => m.dir === dir))
    const summary = [`만든 방향 ${present.length}/${directionLayout.drawn.length}: ${present.map(dir => DIRECTION_LABELS[dir]).join(', ')}`]
    const unrequested = directionLayout.drawn.filter(dir => !present.includes(dir))
    if (unrequested.length) summary.push(`${unrequested.map(dir => DIRECTION_LABELS[dir]).join(', ')} 없음`)
    return { entry, summary: summary.join(' · ') }
  })
  const listColumn = <nav aria-label={isCharacter ? '동작' : '이미지 파일'} className="workspace-list as-list">
    <h2 className="as-list-head">{isCharacter ? <span>{characterMotionSummary(motions)}</span> : <><span>이미지 파일</span><span>{motions.length}</span></>}</h2>
    {directionNotice && <p className="caption as-list-keys">{directionNotice}</p>}
    {motionRows.map(({ entry, summary }, index) => {
      const fx = effectKinds.length > 0 ? effectCount(entry.name) : 0
      const meta = [isCharacter ? `${entry.sheet.frameCount}컷` : fx > 0 ? null : `${entry.sheet.sheetWidth}×${entry.sheet.sheetHeight}`,
        entry.autoBadge.text !== '통과' ? entry.autoBadge.text : null, fx > 0 ? `효과 ${fx}` : null,
        effects.saveFailures.has(effectTargetKey(kind, entry.name)) ? '저장 실패' : null]
      const uses = labels?.get(entry.of || entry.name)
      const rowLabel = isCharacter ? [...uses ?? [], characterMotionLabel(entry)].join(' · ') : staticFileLabel(kind, entry.name)
      const row = <button key={entry.name} type="button" className="as-row" aria-current={missing === null && entry.name === motion?.name ? 'true' : undefined}
        onClick={() => selectRow(index)} title={`${rowLabel} · 자동 검사 ${entry.autoBadge.text}`}>
        <span className="as-row-name">{rowLabel}</span>
        <span className="as-row-meta">{meta.filter(Boolean).join(' · ')}{isCharacter &&
          <span className="as-row-picked" aria-hidden="true">· 고름</span>}</span>
      </button>
      if (summary === null) return row
      return <div key={entry.name}>
        {row}
        <p className="caption as-list-keys">{summary}</p>
      </div>
    })}
    {effectsTab && missingTargets.length > 0 && <>
      {/* Effects whose picture is gone (lead decision 1): kept in the file, shown apart, never moved to another picture. */}
      <h2 className="as-list-head as-list-group"><span>원본 없음</span><span>{missingTargets.length}</span></h2>
      {missingTargets.map((key) => <button key={key} type="button" className="as-row" aria-current={missing === key ? 'true' : undefined}
        onClick={() => selectRow(rows.findIndex((r) => r.missing === key))} title={`${key} · 원본을 찾을 수 없음`}>
        <span className="as-row-name">{key}</span>
        <span className="as-row-meta">효과 {effects.list(key).length}{effects.saveFailures.has(key) ? ' · 저장 실패' : ''}</span>
      </button>)}
    </>}
    <span className="as-list-gap" />
    {rows.length > 1 && <p className="caption as-list-keys"><Keycap>↑</Keycap><Keycap>↓</Keycap> {isCharacter ? '동작 옮기기' : '그림 옮기기'}</p>}
  </nav>

  const checks = motions.flatMap((motion) => visibleAssetChecks(motion, isCharacter))
  const status: ScreenStatus = registrationMigrated ? { word: '등록 기록을 옮겼습니다',
    live: true }
    : character.aixelManaged ? { word: 'aixel에서 관리' }
    : checkStatus(checks) ?? (isCharacter && motions.every((m) => m.sheet.frameCount === 1) ? { word: '기준 그림만' }
      : { word: kind === 'material' ? '등록함' : '게임에 넣음', rest: !checks.length ? undefined : checks.every((c) => c.status === 'pass') ? '자동 검사 모두 통과' : '자동 검사 통과 · 확인할 줄 있음' })
  const combatMotions = tag && !links?.game.settings.motions && !links?.skills.length ? combatMotionLine(motions) : ''
  const head = (headerStatus = status, primary?: ReactNode): ReactNode => <ScreenHeader back={back} title={title} meta={`${kindLabel} · ${character.summary}`}
    notice={importHere && aixelNew ? <AixelNewVersionLink notice={aixelNew} onOpen={importHere} /> : undefined}
    status={headerStatus} more={more}
    primary={primary}
    actions={<>
      {renaming && <RenameDialog asset={{ gameId, name: character.name, source: 'registered' }} name={title} dir={character.dir} onClose={() => setRenaming(false)} save={async (name) => {
        const result = await window.wb.assetRename(gameId, character.name, name)
        if (result.ok) {
          onCharacter(view => view?.name === character.name ? { ...view, displayName: name.trim() } : view)
          onReload()
        }
        return result
      }} />}
      {remakeButton}
      {aixelGuide}{createRoomButton}
      {(isCharacter || kind === 'prop' || kind === 'item') && <AssetRoleSelect character={isCharacter} key={`role:${character.name}`} gameId={gameId} name={character.name} role={character.role}
        onSaved={role => { onCharacter(view => view?.name === character.name ? { ...view, role } : view); onReload() }} />}
      {combatMotions && <span className="caption">게임이 쓰는 동작 · {combatMotions}</span>}
    </>}


    />

  if (effectsTab && effectTarget !== null) {
    // 효과 탭 (AssetFx-*.dc.html): the same 목록 칸 and 화면 머리; the stage shows the effects, the side panel their order and values.
    // The motion or picture shown; null for a target whose picture is gone.
    const shownMotion = missing === null ? motion : null
    const targetLabel = missing ?? (shownMotion ? (isCharacter ? characterMotionLabel(shownMotion) : shownMotion.name) : '')
    const list = effects.list(effectTarget)
    const picked = list.find((e) => e.id === effects.selected(effectTarget)) ?? null
    const ignoredGlows = selectShaderEffects(list).ignoredGlowIds
    const probeId = picked?.kind === 'glow' && picked.on && !ignoredGlows.includes(picked.id) ? picked.id : null
    const compareOn = effectCompare ?? kind !== 'map'
    const shownFx = fxDraft && picked?.id === fxDraft.id ? list.map((e) => (e.id === fxDraft.id ? fxDraft : e)) : list
    const missingPath = missing !== null ? `${character.dir}/${effectTargetFile(kind, missing)}` : ''
    const locked = !effects.loaded ? '불러오는 중' : effects.problem ?? (missing !== null ? '원본을 찾을 수 없음' : isReference ? '기준 그림' : null)
    const fxEdit = locked === null && picked ? { effect: picked, shown: shownFx.find((e) => e.id === picked.id) ?? picked, draft: setFxDraft,
      change: (next: AssetEffect) => effects.change(effectTarget, list.map((e) => (e.id === next.id ? next : e))) } : null
    // A target whose picture is gone keeps only × (빼기), to clear what is left in the file (lead, F1 answer 2).
    const removeOnly = effects.loaded && effects.problem === null && missing !== null
    // What the material is for (AssetFx-Export): 효과 없음, 없음, 만드는 중, 만들어짐, 다시 만들기 필요, 실패.
    const active = selectShaderEffects(list).active.length
    const fxMaterial = materialStatus({ effects: list.length, active, making: material.making, failure: material.failure,
      saveFailed: materialTarget !== null && effects.saveFailures.has(materialTarget), view: material.view })
    const makeMaterial = <Button variant="primary" disabled={materialTarget === null || !fxMaterial.canMake}
      onClick={material.make}>이펙트 재질 만들기</Button>
    // A list that did not save stays on screen as changed; the 상태 한 줄 names the targets, the 알림 칸 says why.
    const failed = [...effects.saveFailures]
    const fxStatus: ScreenStatus = effects.problem ? { word: '효과 파일을 읽을 수 없음', rest: `다음: ${character.dir}/asset-effects.json 고치기` }
      : failed.length > 0 ? { word: '효과 저장 실패', rest: failed.map(([target]) => target).join(', ') }
      : missing !== null ? { word: '원본을 찾을 수 없음', rest: missingPath }
      : isReference ? { word: '기준 그림', rest: '다음: 동작 고르기' }
      : fxMaterial.status
    const fxScales = shownMotion ? scaleOptions(shownMotion.sheet.frameWidth, shownMotion.sheet.frameHeight, effectRoom.width, effectRoom.height) : [1]
    const fxScale = fxScales.includes(scale) ? scale : fxScales[fxScales.length - 1]
    const fxView = <>{tabs}{shownMotion !== null && <EffectViewControls compare={compareOn} onCompare={setEffectCompare}
      scales={isCharacter ? { options: fxScales, scale: fxScale, onScale: setScale } : null}
      actual={isCharacter ? null : { on: effectActual, onToggle: () => setEffectActual((a) => !a), scale: effectScale }} />}</>
    const fxStage = shownMotion === null ? <div className="as-stage"><div className="ae-missing"><b>원본을 찾을 수 없습니다</b><span className="secondary">{missingPath}</span></div></div>
      : isCharacter ? <EffectSpriteStage characterName={character.name} motion={shownMotion} bitmap={bitmap} frame={shown} scale={fxScale} compare={compareOn}
        effects={shownFx} edit={fxEdit} probeId={probeId} clock={clock} onRoom={setEffectRoom} stripPlace={motions.some((m) => m.sheet.frameCount > 1)} narrow={narrow}
        durations={durations} onFrame={showFrame} />
      : <EffectStaticStage label={kindLabel} motion={shownMotion} bitmap={bitmap} compare={compareOn} actual={effectActual} effects={shownFx} edit={fxEdit} probeId={probeId}
        clock={clock} onScale={setEffectScale} />
    // The FPS is read only here: the effects tab writes asset-effects.json and nothing else.
    const fxRead = shownMotion === null ? undefined : <>
      {isCharacter ? <PlayerReadBar motion={shownMotion} frame={shown} playing={playing} durations={durations} narrow={narrow} fps={{ draft: String(fps), onChange: null }}
        onPlaying={(play) => { if (play && shownMotion.loop === false && shown === count - 1) setFrame(0); setPlaying(play) }} onStep={step} intents={false} />
        : <EffectClockRead playing={effectPlaying} onPlaying={setEffectPlaying} clock={clock} />}
      <EffectReadout effect={picked} ignored={picked !== null && ignoredGlows.includes(picked.id)} clock={clock} narrow={narrow} />
    </>
    const failure = material.failure ? `${material.failure} · 기존 파일 보존` : null
    const problem = effects.problem ?? failure ?? material.openError
    return <ReviewListContext.Provider value={listColumn}>
      <ReviewLayout rootLabel="게임에 넣은 에셋" label="그림 작업 공간" head={head(fxStatus, makeMaterial)} view={fxView} stage={fxStage} read={fxRead}
        notice={problem || failed.length > 0 || effects.saveDropped.size > 0 ? <div className="sk-problem ae-notice">
          {problem && <p>{problem}</p>}
          {failure && material.failureDetail && <details><summary>오류 자세히</summary>{material.failureDetail}</details>}
          {failed.map(([target, why]) => <p key={target}>{target}의 효과를 저장하지 못했습니다. 화면의 목록은 파일과 다릅니다. {why}</p>)}
          {[...effects.saveDropped].map(([target, why]) => <p key={`dropped-${target}`}>{target}: {why} 에셋을 다시 열면 지금 폴더의 효과가 보입니다.</p>)}
        </div> : undefined}
        side={<EffectPanel effects={effects} target={effectTarget} label={targetLabel} kinds={effectKinds} locked={locked} removeOnly={removeOnly} narrow={narrow} />}
        foot={materialTarget !== null ? <MaterialBox label={targetLabel} material={material} /> : undefined} />
    </ReviewListContext.Provider>
  }

  if (!motion) {
    return <ReviewListContext.Provider value={listColumn}>
      <ReviewLayout rootLabel="게임에 넣은 에셋" label="그림 작업 공간" head={head()} stage={<p className="secondary">보여 줄 그림 파일이 없습니다.</p>} side={null}
        view={isMap || (effectKinds.length > 0 && missingTargets.length > 0) ? tabs : undefined} />
    </ReviewListContext.Provider>
  }

  const staticView: StaticView | null = isCharacter ? null : { ...staticState, kind, motion, presentation: character.presentation }
  const view = staticView ? <>{tabs}<StaticViewBar view={staticView} /></>
    : <>{tabs}<PlayerViewBar compares={compares} compare={shownCompare} onCompare={setCompare} scales={scales} scale={shownScale} onScale={setScale} /></>
  const combatItem = character.kind === 'item' ? weapons?.find((item) => item.name === character.name) : undefined
  const stage = staticView ? combatItem ? <WeaponStage key={combatItem.name} gameId={gameId} item={combatItem}><StaticStage view={staticView} pixels={pixels} /></WeaponStage>
    : <StaticStage view={staticView} pixels={pixels} />
    : <SpriteStage asset={{ characterName: character.name, motion, reference, bitmap }} frame={shown} scale={shownScale} compare={shownCompare} onRoom={setRoom}
      pad={equipment.pad} equipped={!!equipment.item} held={equipment.held}
      handPoint={sideTab === 'equipment' && (equipment.editing || receivedHand) ? equipment.hand?.at : undefined}
      onHandPick={sideTab === 'equipment' && equipment.editing ? equipment.pick : undefined}
      stripPlace={motions.some((m) => m.sheet.frameCount > 1)} narrow={narrow} durations={durations} onFrame={showFrame}
      overlay={{ stageOutline: frameOutline, highlight, pixels }} />
  const read = staticView ? <StaticReadBar view={staticView} pixels={pixels} />
    : <>{fpsProblem && <p role="alert" className="sk-problem">{fpsProblem}</p>}<PlayerReadBar motion={motion} frame={shown} playing={playing} durations={durations} narrow={narrow} fps={{ draft: fpsDraft, onChange: changeFps }}
      onPlaying={(play) => { if (play && motion.loop === false && shown === count - 1) setFrame(0); setPlaying(play) }} onStep={step} /></>
  const checksSide = <div className="review-side as-side">
    <AutoChecks motion={motion} label={isCharacter ? characterMotionLabel(motion) : staticFileLabel(kind, motion.name)} isCharacter={isCharacter} highlight={highlight} onHighlight={selectHighlight} onOpenSettings={onOpenSettings} />
    <PaletteCard compareGame={initialLocation?.name === character.name && initialLocation.gamePalette} character={character} motion={motion} highlight={highlight} onHighlight={selectHighlight} onOpenSettings={onOpenSettings} />
    {staticView && <StaticProps view={staticView} />}
    {combatItem && <ItemCombatCard gameId={gameId} item={combatItem} />}
    {/* Keyed by the request: a 삭제 confirmation never moves on to another motion's request. */}
  </div>
  const activeSide = sideTab === 'equipment' && hasEquipment ? 'equipment' : 'checks'
  const side = activeSide === 'equipment'
    ? <EquipmentPanel equipment={equipment} registeredAssets={registeredAssets} frame={shown} count={count} receivedHand={receivedHand}
      onEdit={() => { setPlaying(false); equipment.start() }} />
    : checksSide
  const sideHead = hasEquipment ? <>
    <button type="button" className="view-tab" aria-pressed={activeSide === 'checks'} onClick={() => setSideTab('checks')}>검사·색</button>
    {hasEquipment && <button type="button" className="view-tab" aria-pressed={activeSide === 'equipment'} onClick={() => setSideTab('equipment')}>장비</button>}
  </> : undefined
  return <ReviewListContext.Provider value={listColumn}>
    <ReviewLayout rootLabel="게임에 넣은 에셋" label="그림 작업 공간" head={head()} view={view} stage={stage} read={read} side={side} sideHead={sideHead} />
  </ReviewListContext.Provider>
}
