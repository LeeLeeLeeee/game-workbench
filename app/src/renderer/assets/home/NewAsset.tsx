import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import { AUTO_RUN_LIMIT, type AutoRun } from '../../../shared/agents'
import type { PalettePickResult } from '../../../shared/contracts/maker'
import { ArtStylePicker } from '../maker/ArtStylePicker'
import { PaletteSwatches } from '../maker/CriteriaForm'
import { materialStylePrompt } from '../../../shared/maker/requests'
import { artStylePrompt, ART_STYLES, type ArtStyleId } from '../../../shared/maker/artStyles'
import { CHARACTER_VIEWS, WEAPON_MODES, isLegCount, type WeaponMode, type CharacterCameraView, type Criteria, type CriteriaPatch, type Outline, type SpecOptions } from '../../../shared/maker/files'
import { ASSET_KINDS, DEFAULT_TILE_SIZE, KIND_POLICY, assetIdTaken, kindOf, usesGameTileSize, type AssetIds, type CameraView, type ReadyAssetKind } from '../../../shared/maker/kinds'
import { MAP_ASSET_FIELDS, isMapSettings, mapAssetChoices, mapSizeProblem, type MapAssets } from '../../../shared/maker/map'
import { reconcileRoomDoodle, roomDoodleInBounds, roomDoodleTerrains, type RoomDoodleDraft } from '../../../shared/maker/roomDoodle'
import { isPropSettings } from '../../../shared/maker/prop'
import { projectSide } from '../../../shared/maker/projection'
import { groundJoints, validateSkeleton, type CheckProblem, type Skeleton } from '../../../shared/maker/skeleton3d'
import { ASSET_NAME, CHARACTER_VIEW_LABELS, canSwapWeapon, characterView, heldObjectHint, viewConflict, type AssetSetup, type CharacterStart, type SpecStart } from '../../../shared/maker/spec'
import { KIND_USER_STAGES } from '../../../shared/maker/stages'
import { QUARTER_PARTS_MESSAGE, wantsParts } from '../../../shared/maker/steps'
import { characterReference } from '../../../shared/maker/stickFigure'
import { generateSkeletonAtHeight, isLimblessSkeleton } from '../../../shared/maker/templates'
import { tilesetMaterialProblem, tilesetMaterialsReady, tilesetSizeProblem, type FinishedMaterial } from '../../../shared/maker/tileset'
import { DEFAULT_WALL, isWallSettings, WALL_SETTINGS_MESSAGE } from '../../../shared/maker/wall'
import type { MakerActionResult, MakerView, NewAssetDefaults, PresetView, StyleRefOption } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, FloatingPanel, Icon, ScreenHeader, SidePanel, SideSlotHost, Spinner, useScreenHelp, type ScreenHelp } from '../../ui'
import { Dropdown } from '../../ui/Dropdown'
import { useAgentSettings } from '../../wb/AgentSettingsContext'
import { screenOf } from '../maker/kindScreens'
import { useMakerActions } from '../maker/MakerActions'
import { RequestPreview } from '../maker/RequestPreview'
import { RoomDoodleCanvas, useRoomDoodleUndo, useSavedRoomDoodle } from '../maker/RoomDoodleCanvas'
import { SketchCanvas } from '../maker/SketchCanvas'
import { partLabel } from '../maker/helpers'
import { DetailSettings } from './DetailSettings'
import { KindSettings, kindHelp, type Settings, type Template } from './KindSettings'
import { useSessionSlot } from '../../wb/SessionMemoryContext'
import './home.css'

/** 새 에셋 makes the picture kinds; 이펙트 and 스킬 are made in 스킬·이펙트. */
const KINDS = ASSET_KINDS.filter((k) => k.ready).map((k) => ({ id: k.id as ReadyAssetKind, label: k.label, examples: k.examples }))
const NAME_EXAMPLES: Record<ReadyAssetKind, readonly [string, string]> = {
  character: ['werewolf', '늑대인간'],
  item: ['lamp_oil', '등불 기름병'],
  prop: ['crate', '나무 상자'],
  material: ['stone_floor', '돌바닥'],
  tileset: ['forest_ground', '숲 바닥 타일'],
  wall: ['archive_wall', '서고 벽'],
  map: ['forest_room', '숲 속 쉼터']
}
const WALL_VIEW_HELP = '게임 설정에서 시점을 쿼터뷰로 바꾸면 벽 세트를 만들 수 있습니다.'
const WEAPON_LABELS: Record<WeaponMode, string> = { none: '없음', part: '그림에 붙은 무기', item: '바꿔 끼우는 무기' }
type StyleEditor = 'style' | 'palette' | 'outline'
const OUTLINES: readonly { id: Outline; label: string; note: string }[] = [
  { id: 'darkest', label: '외곽선 1px', note: '가장 어두운 한 색으로 두릅니다' },
  { id: 'hue-dark', label: '색마다 어두운 외곽선', note: '재질마다 한 단계 어두운 색' },
  { id: 'none', label: '외곽선 없음', note: '명암만으로 모양을 나눕니다' }
]
/** What the agent does at each stage, and (white) what I do there. */
const STEP_LINES: Record<string, [string, string]> = {
  design: ['디자인 2장을 그립니다.', '하나를 고릅니다.'],
  pixel: ['픽셀 그림으로 옮깁니다.', '그림을 확정합니다.'],
  joints: ['관절을 찾습니다.', '위치를 확정합니다.'],
  parts: ['부위로 나눕니다.', '확정하면 게임에 들어갑니다.'],
  finish: ['마무리합니다.', '확정하면 게임에 들어갑니다.'],
  poses: ['무기 자세 네 가지를 만듭니다.', '잡는 점과 끝점을 확정합니다.']
}
const MAP_LINES: Record<string, [string, string]> = { pixel: ['칸 색상표로 줄입니다.', '색상표를 확정합니다.'], finish: ['배치 초안을 만듭니다.', '확정하면 게임에 들어갑니다.'] }
/** The last stage's confirm puts the asset in the game (a character without parts: its pixel picture). */
const LAST_LINE = '확정하면 게임에 들어갑니다.'

/** 새 에셋's sentences, moved into "?" (Asset-New.dc.html keeps names, values and state on screen). */
function newAssetHelp(kind: ReadyAssetKind, parts: boolean, batch: boolean, autoContinue: boolean): string[] {
  return [
    '보이는 이름을 적으면 파일 ID가 채워집니다. 파일 ID는 영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자입니다.',
    '설명에 적은 글이 그림 AI에게 그대로 갑니다. 영어로 적으면 그림이 더 잘 맞습니다.',
    ...(kind === 'character' ? ['팔다리를 따로 움직일 캐릭터: 켜면 그림을 머리·몸통·팔·다리 같은 부위로 잘라 둡니다. 나중에 부위를 돌려 걷기·공격 동작을 만듭니다. 내가 확정할 단계가 둘(관절, 부위) 늘어납니다.',
      ...(parts ? ['부위로 움직일 캐릭터는 옆모습 뼈대로 움직이므로 옆모습으로 그립니다.'] : [])] : []),
    kind === 'item' ? '자세히 정하기에서 게임 시점을 정합니다.' : kind !== 'character' ? '자세히 정하기에서 시점과 한 칸 크기를 정합니다. 초안을 저장하면 두 값이 고정됩니다.' : '',
    '그림체: 선택한 그림체는 디자인 요청에 들어갑니다.',
    '그림체 참고: 게임에 넣은 에셋 하나를 고르면 그 그림을 그림 AI에게 함께 보냅니다. 그림 AI는 그림체만 따라 그리고 모양·자세는 따르지 않습니다.',
    '팔레트: .gpl 파일을 고르면 색을 읽어 옵니다. 게임 폴더 밖 파일은 palettes/에 복사해서 씁니다. 색을 누르면 바꾸고 ×로 뺍니다. 2–64색을 씁니다.',
    ...(batch ? [`여러 개 한꺼번에: 뼈대·크기와 그림체·색은 모두 같게 씁니다. 자동 실행은 동시에 ${AUTO_RUN_LIMIT}개까지이고, 나머지는 대기했다가 차례로 시작합니다.`] : []),
    '진행 순서: 에이전트가 하는 일과 내가 하는 일이 번갈아 나옵니다.',
    autoContinue ? '확정하면 다음 단계는 에이전트가 바로 이어서 합니다.' : '확정한 뒤 실행을 누르면 에이전트가 이어서 합니다(설정에서 자동 이어서 실행을 켤 수 있습니다).'
  ].filter((line) => line !== '')
}

interface Style { artStyle: ArtStyleId | null; palette: Criteria['palette']; outline: Outline }
/** One asset to make: from the form, or one line of 여러 개 한꺼번에. */
interface Entry { char: string; title: string; description: string }
type Outcome = { char: string; text: string; ok: boolean }
/** A simple-form choice that 자세히 정하기 also edits (its own setup and the whole 기준); `options` = 부위·그림체 참고. */
type SaveField = 'description' | 'style' | 'palette' | 'outline' | 'setup'
type DraftWrite = () => Promise<MakerActionResult>
type FormField = SaveField | 'options'

/** The kinds drawn with an outline (the others refuse one, KIND_POLICY noOutline). */
const outlined = (kind: ReadyAssetKind): boolean => KIND_POLICY[kind].noOutline === null
/** The game's view and tile size on the kinds that follow them. */
const withGame = (s: Settings, view: CameraView, tileSize: number, keepLayout: boolean): Settings => ({
  ...s,
  prop: { ...s.prop, tileSize, view }, material: { ...s.material, tileSize, view },
  tileset: { ...s.tileset, tileSize, view, layout: keepLayout ? s.tileset.layout : view === 'side' ? 16 : 47 },
  wall: { ...s.wall, tileSize }, map: { ...s.map, tileSize, view }
})
const DETAIL_UNSAVED = '자세히 정하기에서 바꾼 내용을 저장하지 못해 시작하지 않았습니다. 자세히 정하기를 열어 안내를 확인한 뒤 다시 눌러 주세요.'
/** How long a start waits for 자세히 정하기's saves before it stops; the edits stay and the next press tries again. */
const DETAIL_WAIT_MS = 10_000
const DETAIL_SLOW = '자세히 정하기의 저장이 10초 안에 끝나지 않아 멈췄습니다. 입력한 내용은 그대로 있습니다. 잠시 뒤 다시 눌러 주세요.'

/** Each kind's start from the form's settings (a map's description goes with its setup). */
const START_OF: Record<ReadyAssetKind, (s: Settings, description: string) => SpecStart> = {
  character: (s) => {
    const start: CharacterStart = s.template.kind === 'template' ? { kind: 'template', template: s.template.id } : { kind: 'preset', name: s.template.preset.name }
    return { kind: 'character', start }
  },
  item: (s) => ({ kind: 'item', item: s.item }),
  prop: (s) => ({ kind: 'prop', prop: s.prop }),
  material: (s) => ({ kind: 'material', material: s.material }),
  tileset: (s) => ({ kind: 'tileset', tileset: s.tileset }),
  wall: (s) => ({ kind: 'wall', wall: s.wall }),
  map: (s, description) => ({ kind: 'map', map: { ...s.map, description } })
}
const startOf = (kind: ReadyAssetKind, s: Settings, description: string): SpecStart => START_OF[kind](s, description)

/** A draft's own setup, saved again before its request (a character's skeleton is set when it is made). */
function setupOf(kind: ReadyAssetKind, s: Settings, description: string): AssetSetup | null {
  const start = startOf(kind, s, description)
  return start.kind === 'character' || start.kind === 'template' || start.kind === 'preset' ? null : start
}

const normalizeId = (value: string): string => value.trim().replaceAll('-', '_')
const ID_FORMAT = '파일 ID는 영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자입니다.'
const INITIALS = 'g kk n d tt r m b pp s ss _ j jj ch k t p h'.split(' ')
const VOWELS = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' ')
const FINALS = '_ k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split(' ')

export function assetId(title: string): string {
  if (!title.trim()) return ''
  const romanized = title.normalize('NFKC').toLowerCase().replace(/[가-힣]/g, (char) => {
    const offset = char.charCodeAt(0) - 0xac00
    const initial = INITIALS[Math.floor(offset / 588)]
    const vowel = VOWELS[Math.floor(offset / 28) % 21]
    const final = FINALS[offset % 28]
    return initial.replace('_', '') + vowel + final.replace('_', '')
  })
  const slug = romanized.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  if (!slug) return 'asset'
  return (/^[a-z]/.test(slug) && slug.length > 1 ? slug : `asset_${slug}`).slice(0, 32)
}

export function suggestId(char: string, used: ReadonlySet<string>): string {
  for (let number = 2; ; number++) {
    const suffix = `_${number}`
    const suggestion = char.slice(0, 32 - suffix.length) + suffix
    if (!used.has(suggestion)) return suggestion
  }
}

/** Accept a display name or an explicit file ID with an optional display name. */
export function parseLine(line: string): Entry | { problem: string } {
  const match = /^\s*([^:：]+)[:：]\s*(.*)$/.exec(line)
  if (!match) return { problem: '‘이름: 설명’ 꼴로 적습니다.' }
  const [, name, description] = match
  const explicit = /^([^\s()]+)\s*\(([^()]*)\)$/.exec(name.trim())
  const plain = normalizeId(name)
  const char = explicit ? normalizeId(explicit[1]) : ASSET_NAME.test(plain) ? plain : assetId(name)
  const title = explicit?.[2].trim() ?? (char === plain ? '' : name.trim())
  if (!ASSET_NAME.test(char)) return { problem: ID_FORMAT }
  if (description.trim() === '') return { problem: '설명을 적습니다.' }
  return { char, title, description: description.trim() }
}

const notice = (auto: AutoRun | undefined): string => {
  if (auto?.state === 'started') return '에이전트가 시작했습니다'
  if (auto?.state === 'pending') return '실행 중인 에이전트 다음에 이어서 합니다'
  if (auto?.state === 'queued') return `대기 · 에이전트 ${AUTO_RUN_LIMIT}건이 끝나는 대로 시작합니다${auto.ahead > 0 ? ` (앞에 ${auto.ahead}건)` : ''}`
  if (auto?.state === 'failed') return `요청은 저장했지만 실행하지 못했습니다: ${auto.message}`
  return '요청을 저장했습니다. 실행을 누르면 시작합니다'
}

const problemsOf = (result: MakerActionResult): string[] => result.ok ? [] : result.problems.map((p) => p.message)


function defaultsHint(from: NewAssetDefaults['from']): string {
  if (from?.kind === 'make') return `같은 게임에서 ${from.title === null ? '지난번 에셋' : `지난번 ‘${from.title}’`}에 쓴 값을 가져왔습니다.`
  return from?.kind === 'game' ? '게임 설정의 팔레트를 가져왔습니다.' : '팔레트를 고르세요.'
}

export interface NewAssetSeed {
  kind: ReadyAssetKind
  name: string
  title: string
}

/**
 * 새 에셋 (NewAsset.dc.html): kind, name, what it is, its body or size, 그림체와 색 on one screen; 만들기 시작 saves the
 * request and starts the agent (확정하면 자동으로 이어서 실행). Also 여러 개 한꺼번에 (name and description per line) and a
 * draft whose request was not saved yet (`draft`).
 */
export type NewAssetLeaveGuard = RefObject<((leave: () => void) => void) | null>

export function NewAsset({ gameId, draft, seed, alternative, onBack, leaveGuard, backLabel = '에셋', onOpen, initialKind = 'character', doorFrame, mapOnly = false }: {
  gameId: string; draft: string | null; onBack: () => void
  backLabel?: string
  leaveGuard?: NewAssetLeaveGuard
  doorFrame?: { tileSize: number }
  seed?: NewAssetSeed
  alternative?: { name: string; kind: ReadyAssetKind }
  /** 이펙트·스킬 are made in 스킬·이펙트 (자세히 정하기 points there). */
  initialKind?: ReadyAssetKind
  mapOnly?: boolean
  /** `notice`: what the asset's page should say on arrival (the agent could not start). */
  onOpen: (char: string, notice?: string | null) => void
}) {
  /**
   * 발을 바닥에 붙이기 pressed in 시작할 수 없습니다 (2026-11-22): per `game/char`, the draft's skeleton before and after,
   * so one 되돌리기 puts it back while the draft still has the grounded one; kept while the screen remounts.
   */
  const grounded = useSessionSlot('new-asset-grounded', () => new Map<string, { before: Skeleton; after: string }>())
  const id = useId()
  const agentSettings = useAgentSettings()
  const autoContinue = agentSettings?.settings.autoContinue ?? false
  const agyAvailable = agentSettings?.found.agy?.path != null
  const agyHelp = agentSettings === null ? 'agy 설치 여부를 확인하는 중입니다.'
    : agyAvailable ? '첫 디자인에서 같은 참조로 후보를 더 만듭니다.' : 'agy 실행 파일을 찾지 못했습니다. 에이전트 설정에서 경로를 확인하세요.'
  /** The asset already made (a draft, or the form after a start that stopped before the request). */
  const [made, setMade] = useState<MakerView | null>(null)
  const [kind, setKind] = useState<ReadyAssetKind>(alternative?.kind ?? seed?.kind ?? initialKind)
  const [batch, setBatch] = useState(false)
  const [title, setTitle] = useState(seed?.title ?? '')
  const [typedId, setChar] = useState<string | null>(seed && ASSET_NAME.test(seed.name) ? seed.name : null)
  const char = typedId ?? assetId(title)
  const [description, setDescription] = useState(doorFrame ? '닫힌 나무 문틀' : '')
  const [lines, setLines] = useState('')
  const [settings, setSettings] = useState<Settings>({
    template: { kind: 'template', id: 'human' }, item: { size: 32, held: false },
    prop: { footprint: [1, 1], tileSize: doorFrame?.tileSize ?? 16, heightAllowance: 2, shadow: false, ...(doorFrame ? { exitFrame: true } : {}) }, material: { tileSize: 16, repeat: 'both', variants: 1 },
    tileset: { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: '' }, lower: { source: 'words', description: '' } },
    wall: DEFAULT_WALL,
    map: { size: [32, 24], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
  })
  const chosenTilesetLayout = useRef(false)
  const [style, setStyle] = useState<Style>({ artStyle: null, palette: { file: null, colors: [] }, outline: 'darkest' })
  const [styleFrom, setStyleFrom] = useState<NewAssetDefaults['from']>()
  /** 부위로 움직일 캐릭터 (characters; off for a new one) and 그림체 참고 (a registered asset of this game, or none). */
  const [makeDirections, setMakeDirections] = useState(false)
  const [parts, setParts] = useState(false)
  const [legCount, setLegCount] = useState<number | null>(null)
  const [agyCandidates, setAgyCandidates] = useState<boolean>()
  const [weaponChoice, setWeaponChoice] = useState<WeaponMode | null>(null)
  /** 보는 방향 (characters); a character with parts is drawn from the side whatever this says. */
  const [charView, setCharView] = useState<CharacterCameraView | null>(null)
  const [styleRef, setStyleRef] = useState<string | null>(null)
  const [sketchChange, setSketchChange] = useState<string | null>()
  const [doodleChange, setDoodleChange] = useState<RoomDoodleDraft>()
  const doodleUndo = useRoomDoodleUndo()
  const doodleLeaveDialog = useRef<HTMLDialogElement>(null)
  const pendingLeave = useRef<(() => void) | null>(null)
  const doodleDirty = doodleChange !== undefined
  const leave = useCallback((action: () => void): void => {
    if (!doodleDirty) {
      action()
      return
    }
    const dialog = doodleLeaveDialog.current
    if (!dialog || dialog.open) return
    pendingLeave.current = action
    dialog.showModal()
  }, [doodleDirty])
  useEffect(() => {
    if (!leaveGuard || !doodleDirty) return
    leaveGuard.current = leave
    return () => { leaveGuard.current = null }
  }, [doodleDirty, leave, leaveGuard])
  const [styleRefs, setStyleRefs] = useState<StyleRefOption[]>([])
  const [editing, setEditing] = useState<StyleEditor | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [presets, setPresets] = useState<PresetView[]>([])
  const [assetsLoaded, setAssetsLoaded] = useState(false)
  const [assetIds, setAssetIds] = useState<AssetIds | null>(null)
  const [materials, setMaterials] = useState<FinishedMaterial[]>([])
  const [mapAssets, setMapAssets] = useState<MapAssets>({ tilesets: [], props: [] })
  const [game, setGame] = useState<Pick<NewAssetDefaults, 'view' | 'tileSize' | 'characterHeightRatio' | 'characterFacing' | 'registeredCharacters'>>({ view: 'side', tileSize: DEFAULT_TILE_SIZE })
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  /** Names this screen made a folder for, until their request is saved: a retry goes on with them. */
  const [memory] = useState(() => ({ created: new Set<string>() }))
  /** 요청문 보기: the saved draft's requests (RequestPreview) are shown in a panel over the form. */
  const [preview, setPreview] = useState(false)
  /**
   * Which simple choices go over the asset: all of them until a draft is read from disk (adopt); after that only the ones
   * changed on this form, since 자세히 정하기 edits the same 기준 and setup (its saves come back through adopt).
   */
  const [edited] = useState(() => ({ all: true, fields: new Set<FormField>() }))
  const [paletteUpdate] = useState(() => ({ current: 0 }))
  /**
   * Waits for 자세히 정하기's pending saves (its editors, the game's view and tile size), so a start, a draft or a
   * preview uses what was just typed there; false when one did not go through.
   */
  const [detailSaves] = useState<{ current: () => Promise<boolean> }>(() => ({ current: () => Promise.resolve(true) }))
  /** The game's view and tile size as last saved in 자세히 정하기: a start that waited for that save makes the asset with them. */
  const [gameNow] = useState<{ current: { view: CameraView; tileSize: number } | null }>(() => ({ current: null }))
  /** Whether 자세히 정하기's typed 한 칸 크기 can be used (8–64px): the tiled kinds cannot start with it otherwise. */
  const [tileValid, setTileValid] = useState(true)
  /** 뼈대 편집: counts up to open 자세히 정하기 at the skeleton editor, with the bone to pick there (뼈대에 고칠 것). */
  const [detailOpen, setDetailOpen] = useState<{ n: number; bone: string | null }>({ n: 0, bone: null })

  const savedDoodle = useSavedRoomDoodle(gameId, made?.char, made?.roomDoodle?.sha256)
  const { map } = settings
  const doodleTerrains = useMemo(() => roomDoodleTerrains(map.tilesets, mapAssets.tilesets, style.palette.colors),
    [map.tilesets, mapAssets.tilesets, style.palette.colors])
  const currentDoodle = doodleChange ?? savedDoodle.draft
  const mapValid = isMapSettings(map)
  const doodle = useMemo(() => {
    if (kind !== 'map' || !mapValid) return null
    const initial: RoomDoodleDraft = { size: map.size, view: map.view, tileSize: map.tileSize, tilesets: map.tilesets,
      terrains: doodleTerrains, cells: [], meanings: {} }
    return reconcileRoomDoodle(currentDoodle ?? initial, map, doodleTerrains)
  }, [kind, mapValid, map, doodleTerrains, currentDoodle])
  const changeDoodle = (edited: RoomDoodleDraft): void => {
    if (!doodle?.clipped || !currentDoodle) {
      setDoodleChange(edited)
      return
    }
    // A size field can pass through a smaller valid number. Keep the hidden cells until the draft is saved.
    setDoodleChange({
      ...edited,
      size: [Math.max(edited.size[0], currentDoodle.size[0]), Math.max(edited.size[1], currentDoodle.size[1])],
      cells: [...edited.cells, ...currentDoodle.cells.filter((cell) => !roomDoodleInBounds(cell, edited.size))]
    })
  }

  // The starting 그림체와 색 (the latest asset's, else the game palette), the game's view and tile size, and the lists.
  useEffect(() => {
    let alive = true
    const paletteRead = paletteUpdate.current
    setAssetsLoaded(false)
    void (async () => {
      try {
        const [defaults, presetList, finished, assets] = await Promise.all([window.wb.makerDefaults(gameId), window.wb.makerPresets(gameId), window.wb.makerMaterials(gameId), window.wb.makerMapAssets(gameId)])
        if (!alive) return
        setPresets(presetList.filter((p) => p.problems.length === 0))
        setMaterials(finished)
        setMapAssets(assets)
        setAssetsLoaded(true)
        setAssetIds(defaults.assetIds ?? { drafts: [], registered: [] })
        const { view, tileSize, characterHeightRatio, characterFacing, registeredCharacters } = defaults
        setGame({ view, tileSize, characterHeightRatio, characterFacing, registeredCharacters })
        if (draft !== null) return
        setSettings((s) => withGame(s, defaults.view, doorFrame?.tileSize ?? defaults.tileSize, chosenTilesetLayout.current))
        const useDefaultPalette = paletteRead === paletteUpdate.current && !edited.fields.has('palette')
        setStyle((current) => ({
          artStyle: defaults.artStyle,
          palette: useDefaultPalette ? defaults.palette ?? { file: null, colors: [] } : current.palette,
          outline: defaults.outline
        }))
        if (useDefaultPalette) setStyleFrom(defaults.from)
      } catch (e) {
        if (alive) setProblems([errorText(e)])
      }
    })()
    return () => { alive = false }
  }, [gameId, draft, edited, paletteUpdate, doorFrame])

  useEffect(() => {
    if (draft !== null || made !== null) return
    let alive = true
    const off = window.wb.onChanged((event) => {
      if (event.gameId !== gameId || event.scope !== 'settings' || edited.fields.has('palette')) return
      const read = ++paletteUpdate.current
      void window.wb.makerDefaults(gameId).then((defaults) => {
        if (!alive || read !== paletteUpdate.current || edited.fields.has('palette')) return
        setStyle((current) => ({ ...current, palette: defaults.palette ?? { file: null, colors: [] } }))
        setStyleFrom(defaults.from)
      }, (e: unknown) => { if (alive && read === paletteUpdate.current) setProblems([errorText(e)]) })
    })
    return () => { alive = false; off() }
  }, [gameId, draft, made, edited, paletteUpdate])

  useEffect(() => {
    let alive = true
    let latest = 0
    const off = window.wb.onChanged((event) => {
      if (event.gameId !== gameId || (event.scope !== 'maker' && event.scope !== 'assets' && event.scope !== 'settings')) return
      const read = ++latest
      void window.wb.makerDefaults(gameId).then(({ view, tileSize, characterHeightRatio, characterFacing, registeredCharacters, assetIds }) => {
        if (!alive || read !== latest) return
        setAssetIds(assetIds ?? { drafts: [], registered: [] })
        const newTileset = kind === 'tileset' && event.scope === 'settings' && draft === null && made === null
        if (kind !== 'character' && !newTileset) return
        if (newTileset) setSettings((s) => withGame(s, view, tileSize, chosenTilesetLayout.current))
        gameNow.current = { view, tileSize }
        setGame({ view, tileSize, characterHeightRatio, characterFacing, registeredCharacters })
      }, (e: unknown) => { if (alive && read === latest) setProblems([errorText(e)]) })
    })
    return () => { alive = false; off() }
  }, [gameId, gameNow, kind, draft, made])

  // 그림체 참고's choices; none when they cannot be read (the request goes without one).
  useEffect(() => {
    let alive = true
    window.wb.makerStyleRefs(gameId).then((list) => { if (alive) setStyleRefs(list) }, () => { if (alive) setStyleRefs([]) })
    return () => { alive = false }
  }, [gameId])

  // A draft opens with what it has (its kind is fixed).
  useEffect(() => {
    if (draft === null) return
    let alive = true
    window.wb.makerGet(gameId, draft).then((view) => {
      if (!alive || view === null) return
      adopt(view)
    }, (e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId, draft])

  const adopt = (view: MakerView): void => {
    const spec = view.spec
    // 부위·그림체 참고 changed here and not saved yet stay: 자세히 정하기's saves come back here but never change them.
    const keepOptions = edited.fields.has('options') && made?.char === view.char
    edited.all = false
    edited.fields.clear()
    if (keepOptions) edited.fields.add('options')
    setMade(view)
    setKind(kindOf(spec))
    setChar(view.char)
    setTitle(view.displayName ?? '')
    setDescription(spec.criteria.description)
    setStyle({ artStyle: spec.criteria.artStyle ?? null, palette: spec.criteria.palette, outline: spec.criteria.outline })
    setStyleFrom(undefined)
    if (!keepOptions) {
      setMakeDirections('skeleton' in spec && spec.directions !== undefined)
      setParts('skeleton' in spec && wantsParts(spec))
      setLegCount('skeleton' in spec ? spec.legCount ?? null : null)
      setAgyCandidates('skeleton' in spec ? spec.agyCandidates : undefined)
      setWeaponChoice('skeleton' in spec ? spec.weapon ?? null : null)
      setCharView('skeleton' in spec ? spec.view ?? 'side' : null)
      setStyleRef(spec.styleRef ?? null)
    }
    setSettings((s) => ({ ...s, ...('item' in spec ? { item: spec.item } : {}), ...('prop' in spec ? { prop: spec.prop } : {}),
      ...('material' in spec ? { material: spec.material } : {}), ...('tileset' in spec ? { tileset: spec.tileset } : {}), ...('wall' in spec ? { wall: spec.wall } : {}), ...('map' in spec ? { map: spec.map } : {}) }))
  }

  const screen = screenOf(kind)
  // A draft shows the skeleton it was made with (spec.skeleton.from), not this screen's default 사람 (2026-11-22).
  const madeSkeleton = made !== null && 'skeleton' in made.spec ? made.spec.skeleton : null
  const savedSketch = made !== null && 'skeleton' in made.spec ? made.spec.sketchSha256 : undefined
  const template = useMemo((): Template => {
    if (madeSkeleton === null) return settings.template
    const preset = presets.find((p) => p.name === madeSkeleton.from.preset)
    return preset !== undefined ? { kind: 'preset', preset } : { kind: 'template', id: madeSkeleton.from.template }
  }, [madeSkeleton, presets, settings.template])
  const humanHeight = game.characterHeightRatio === undefined ? undefined : game.tileSize * game.characterHeightRatio
  const skeleton = useMemo(() => madeSkeleton ?? (settings.template.kind === 'template' ? generateSkeletonAtHeight(settings.template.id, humanHeight) : settings.template.preset.skeleton), [madeSkeleton, settings.template, humanHeight])
  const side = useMemo(() => projectSide(skeleton), [skeleton])
  const quarterCharacter = kind === 'character' && game.view === 'quarter' && made?.job.started !== true
  const reference = useMemo(() => quarterCharacter || isLimblessSkeleton(skeleton)
    ? characterReference(skeleton, side, quarterCharacter ? 'quarter' : 'side', game.tileSize) : undefined,
    [quarterCharacter, skeleton, side, game.tileSize])
  /** A draft's skeleton changed in the editor since it was made: not the template's (or the preset's) any more. */
  const reshaped = useMemo(() => {
    if (madeSkeleton === null) return false
    const start = template.kind === 'template' ? generateSkeletonAtHeight(template.id, madeSkeleton.from.humanHeight) : template.preset.skeleton
    return JSON.stringify(madeSkeleton.bones) !== JSON.stringify(start.bones)
  }, [madeSkeleton, template])
  // A character without parts ends at its pixel picture (requestSteps): 2 stages to decide instead of 4.
  const stages = KIND_USER_STAGES[kind].filter((s) => s.id !== 'complete' && (s.id !== 'directions' || (makeDirections && game.view !== 'side')) && (s.id !== 'poses' || settings.item.madeFor !== undefined) && (kind !== 'character' || parts || (s.id !== 'joints' && s.id !== 'parts')))
  const direction = (camera: CameraView): CharacterCameraView => parts ? 'side' : charView ?? (camera === 'quarter' ? 'three-quarter' : camera === 'top-down' ? game.characterFacing ?? 'side' : 'side')
  const shownView = direction(game.view)
  const equipment = made?.spec.criteria.equipment ?? []
  const weaponHint = heldObjectHint(description, equipment)
  const swapAllowed = canSwapWeapon(skeleton)
  const explicitWeapon = weaponChoice === 'item' && !swapAllowed ? null : weaponChoice
  const weaponFor = (words: string): WeaponMode => explicitWeapon ?? (heldObjectHint(words, equipment) ? 'part' : 'none')
  const options = (camera = game.view, words = description): SpecOptions => kind === 'character'
    ? { parts, legCount, agyCandidates, view: direction(camera), styleRef, weapon: weaponFor(words),
      directions: makeDirections && camera !== 'side' ? { set: camera } : null }
    : { styleRef: kind === 'wall' ? null : styleRef }
  const usedIds = new Set([...(assetIds?.drafts ?? []), ...(assetIds?.registered.map((asset) => asset.name) ?? [])].map((name) => name.toLowerCase()))
  const takenId = (name: string): boolean => assetIds !== null && assetIdTaken(assetIds, name, alternative ? undefined : kind)
  const singleTaken = takenId(char) && made?.char !== char && !memory.created.has(char)
  const singleSuggestion = singleTaken ? suggestId(char, usedIds) : null
  const entries = (() => {
    const parsed = lines.split('\n').flatMap((line, index) => line.trim() ? [{ index, parsed: parseLine(line) }] : [])
    const reserved = new Set(usedIds)
    for (const entry of parsed) if ('char' in entry.parsed) reserved.add(entry.parsed.char)
    const seen = new Set<string>()
    return parsed.map((entry) => {
      const name = 'char' in entry.parsed ? entry.parsed.char : null
      const taken = name !== null && (seen.has(name) || (takenId(name) && !memory.created.has(name)))
      const suggestion = taken ? suggestId(name, reserved) : null
      if (name !== null) seen.add(name)
      if (suggestion !== null) reserved.add(suggestion)
      return { ...entry, suggestion }
    })
  })()
  const runnable = entries.filter((e) => !('problem' in e.parsed))
  const [writes] = useState(() => ({ tail: Promise.resolve(), failed: new Map<SaveField, DraftWrite>() }))
  const [saveErrors, setSaveErrors] = useState<Partial<Record<SaveField, string>>>({})
  const [fileNote, setFileNote] = useState<string | null>(null)
  const [paletteBusy, setPaletteBusy] = useState(false)
  const [paletteShortcut] = useState(() => ({ current: false }))
  useEffect(() => {
    if (editing !== 'palette' || !paletteShortcut.current) return
    paletteShortcut.current = false
    const button = document.getElementById(`${id}-pick-palette`)
    button?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    button?.focus({ preventScroll: true })
  }, [editing, id, paletteShortcut])
  const frozen = busy || (made !== null && (made.locked || made.fileProblem !== null))
  // Keep edits in input order even when a user leaves the form while IPC is still running.
  const saveField = (field: SaveField, write: DraftWrite): void => {
    const persist = async (): Promise<void> => {
      let message: string | undefined
      try {
        const result = await write()
        if (!result.ok) message = problemsOf(result).join(' ')
      } catch (e) {
        message = errorText(e)
      }
      if (message !== undefined) writes.failed.set(field, write)
      else writes.failed.delete(field)
      setSaveErrors((errors) => ({ ...errors, [field]: message }))
      // Detail settings uses the saved grid and palette for its own choices.
      if (message === undefined && made && (field === 'setup' || field === 'palette')) {
        try {
          const fresh = await window.wb.makerGet(gameId, made.char)
          if (fresh) setMade((current) => current?.char === fresh.char ? fresh : current)
        } catch (e) {
          setProblems([`저장한 초안을 다시 읽지 못했습니다. ${errorText(e)}`])
        }
      }
    }
    writes.tail = writes.tail.then(persist, persist)
  }
  const settleFields = async (): Promise<boolean> => {
    await writes.tail
    for (const [field, write] of writes.failed) saveField(field, write)
    await writes.tail
    return writes.failed.size === 0
  }
  const fieldError = (field: SaveField, label: string) => saveErrors[field] &&
    <span role="alert" className="caption na-warn">{label} 저장하지 못했습니다. {saveErrors[field]}</span>
  const saveCriteriaField = (field: SaveField, patch: CriteriaPatch): void => {
    if (made === null) { edited.fields.add(field); return }
    saveField(field, () => window.wb.makerSaveCriteria(gameId, made.char, patch))
  }
  const update = <K extends keyof Settings>(key: K, value: Settings[K]): void => {
    const next = { ...settings, [key]: value }
    if (key === 'tileset' && next.tileset.layout !== settings.tileset.layout) chosenTilesetLayout.current = true
    setSettings(next)
    if (made === null) { edited.fields.add('setup'); return }
    if ((key === 'prop' && !isPropSettings(next.prop)) || (key === 'map' && !isMapSettings(next.map))) return
    const setup = setupOf(kind, next, description)
    if (setup) saveField('setup', () => window.wb.makerSaveSetup(gameId, made.char, setup))
  }
  const changeStyle = (field: 'style' | 'outline' | 'palette', patch: Partial<Style>): void => {
    setStyle((s) => ({ ...s, ...patch }))
    saveCriteriaField(field, field === 'style' ? { ...patch, artStyleOverrides: {} } : patch)
  }
  /** 자세히 정하기 changed the game's view or tile size: new assets start with them (main snapshots them too). */
  const changeGame = (view: CameraView, tileSize: number): void => {
    gameNow.current = { view, tileSize }
    setGame((current) => ({ ...current, view, tileSize }))
    setSettings((s) => withGame(s, view, doorFrame?.tileSize ?? tileSize, made !== null || chosenTilesetLayout.current))
  }

  /**
   * Makes (or goes on with) one asset and saves its 기준. A folder this screen already made for that name (an earlier
   * try that stopped part way) is read again, not made twice.
   */
  const makeOne = async (entry: Entry, existing: MakerView | null): Promise<{ problems: string[]; view: MakerView | null }> => {
    // A draft read here keeps what 자세히 정하기 set; a new asset takes every choice of the form.
    const changed = (field: FormField): boolean => existing === null || edited.all || edited.fields.has(field)
    if (existing !== null) {
      if (!(await settleFields())) return { problems: ['저장하지 못한 칸의 안내를 확인하세요.'], view: existing }
    }
    let view = existing
    if (view === null && memory.created.has(entry.char)) {
      view = await window.wb.makerGet(gameId, entry.char)
      if (view === null) return { problems: ['만들던 에셋을 읽을 수 없습니다. 에셋 목록에서 확인하세요.'], view: null }
    }
    if (view === null) {
      const setup = gameNow.current
      const start = startOf(kind, setup ? withGame(settings, setup.view, doorFrame?.tileSize ?? setup.tileSize, chosenTilesetLayout.current) : settings, entry.description)
      const created = alternative
        ? await window.wb.makerCreateAlternative(gameId, alternative.name, entry.char, start, options(setup?.view, entry.description))
        : await window.wb.makerCreate(gameId, entry.char, start, options(setup?.view, entry.description))
      if (!created.ok) return { problems: problemsOf(created), view: null }
      memory.created.add(entry.char)
    } else {
      const setup = view.job.started || !(changed('setup') || (kind === 'map' && changed('description'))) ? null : setupOf(kind, settings, entry.description)
      if (setup !== null) {
        const saved = await window.wb.makerSaveSetup(gameId, view.char, setup)
        if (!saved.ok) return { problems: problemsOf(saved), view }
      }
      const spec = view.spec
      const nextOptions = options(game.view, entry.description)
      const weaponBoneMissing = 'skeleton' in spec && nextOptions.weapon === 'part' && !spec.skeleton.bones.some(bone => bone.group === 'weapon')
      const weaponChanged = 'skeleton' in spec && (weaponBoneMissing || (spec.weapon !== nextOptions.weapon &&
        (spec.weapon === undefined || (weaponChoice !== null && changed('options')))))
      const directionsChanged = 'skeleton' in spec && spec.directions?.set !== nextOptions.directions?.set
      const otherOptionsChanged = (changed('options') || directionsChanged) && ((kind === 'character' && 'skeleton' in spec &&
        (wantsParts(spec) !== parts || (spec.legCount ?? null) !== legCount || (spec.agyCandidates ?? false) !== (agyCandidates ?? false) || characterView(spec) !== shownView || directionsChanged)) || (spec.styleRef ?? null) !== nextOptions.styleRef)
      if (!view.job.started && (weaponChanged || otherOptionsChanged)) {
        const saved = await window.wb.makerSaveOptions(gameId, view.char, {
          ...(otherOptionsChanged ? nextOptions : {}), weapon: weaponChanged ? nextOptions.weapon : undefined
        })
        if (!saved.ok) return { problems: problemsOf(saved), view }
      }
    }
    if (entry.title !== '' && entry.title !== (view?.displayName ?? '')) {
      const renamed = await window.wb.makerRename(gameId, entry.char, entry.title)
      if (!renamed.ok) return { problems: problemsOf(renamed), view: await window.wb.makerGet(gameId, entry.char) }
    }
    view = await window.wb.makerGet(gameId, entry.char)
    if (view === null) return { problems: ['만든 에셋을 읽을 수 없습니다.'], view: null }
    // Only the choices made here go over the 기준 (main reads it again when saving): 자세히 정하기 or another window
    // keeps the rest, also its own per-step style choices when the style did not change.
    const restyled = changed('style') && style.artStyle !== (view.spec.criteria.artStyle ?? null)
    const palette = kind === 'character' ? style.palette : { file: style.palette.file, colors: style.palette.colors }
    const criteria: CriteriaPatch = { ...(changed('description') ? { description: entry.description } : {}),
      ...(restyled ? { artStyle: style.artStyle, artStyleOverrides: {} } : {}), ...(changed('palette') ? { palette } : {}),
      ...(outlined(kind) && changed('outline') ? { outline: style.outline } : {}) }
    const saved = await window.wb.makerSaveCriteria(gameId, entry.char, criteria)
    if (!saved.ok) return { problems: problemsOf(saved), view }
    if (kind === 'character' && !batch && sketchChange !== undefined) {
      const sketched = await window.wb.makerSaveOptions(gameId, entry.char, { sketch: sketchChange })
      if (!sketched.ok) return { problems: problemsOf(sketched), view }
      setSketchChange(undefined)
      view = (await window.wb.makerGet(gameId, entry.char)) ?? view
    }
    if (kind === 'map' && !batch) {
      if (savedDoodle.loading) return { problems: ['저장한 낙서를 읽는 중입니다.'], view }
      if (doodleChange !== undefined) {
        const result = await window.wb.makerSaveRoomDoodle(gameId, entry.char, doodleChange)
        if (!result.ok) return { problems: result.problems.map(({ message }) => message), view }
        view = (await window.wb.makerGet(gameId, entry.char)) ?? view
        setDoodleChange(undefined)
        doodleUndo.reset()
      }
    }
    return { problems: [], view }
  }

  /** Waits for 자세히 정하기's saves, at most DETAIL_WAIT_MS: why the start stops, or null when all went through. */
  const detailProblem = async (): Promise<string | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const slow = new Promise<'slow'>((done) => { timer = setTimeout(() => done('slow'), DETAIL_WAIT_MS) })
    try {
      const saved = await Promise.race([detailSaves.current(), slow])
      return saved === 'slow' ? DETAIL_SLOW : saved ? null : DETAIL_UNSAVED
    } finally {
      clearTimeout(timer)
    }
  }

  /** 요청 저장 (and the agent, as 자동 이어서 실행 says). The request is saved even when the agent could not start. */
  const send = async (target: string): Promise<{ problems: string[]; auto?: AutoRun }> => {
    const sent = await window.wb.makerSend(gameId, target)
    if (!sent.ok) return { problems: problemsOf(sent) }
    memory.created.delete(target)
    return { problems: [], auto: sent.autoRun }
  }

  const startOne = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    // Never a silent refusal (2026-11-22: a skeleton problem only showed its message and the user thought it started).
    const refused = (list: string[]): void => setProblems(list.map((p) => `시작하지 못했습니다: ${p}`))
    try {
      const waited = await detailProblem()
      if (waited !== null) { refused([waited]); return }
      const prepared = await makeOne({ char, title: title.trim(), description: description.trim() }, made)
      if (prepared.view !== null) setMade(prepared.view)
      if (prepared.problems.length > 0) { refused(prepared.problems); return }
      const sent = await send(char)
      if (sent.problems.length > 0) { refused(sent.problems); return }
      // A request saved but no agent started: the asset's page says why and offers 실행.
      const failed = sent.auto?.state === 'failed' ? `요청은 저장했지만 에이전트를 실행하지 못했습니다: ${sent.auto.message} 아래 ‘실행’을 눌러 다시 시도하세요.` : null
      if (failed === null) { onOpen(char); return }
      setProblems([failed])
      onOpen(char, failed)
    } catch (e) {
      refused([errorText(e)])
    } finally {
      setBusy(false)
    }
  }

  /** Line by line: one line failing (or throwing) never stops the next; the lines that started leave the box. */
  const startMany = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    const done: Outcome[] = []
    // The started lines by their text as the start read them, not their line numbers: those move if the box changed.
    const startLines = lines.split('\n')
    const started: string[] = []
    const names = new Set<string>()
    const waited = await detailProblem().catch(() => DETAIL_UNSAVED)
    if (waited !== null) {
      setProblems([waited])
      setBusy(false)
      return
    }
    for (const { index, parsed } of runnable) {
      if ('problem' in parsed) continue
      if (names.has(parsed.char)) {
        done.push({ char: parsed.char, text: '위 줄과 이름이 같아 만들지 않았습니다. 이름을 바꿔 다시 시작하세요.', ok: false })
        setOutcomes([...done])
        continue
      }
      names.add(parsed.char)
      try {
        const prepared = await makeOne(parsed, null)
        const sent = prepared.problems.length > 0 ? prepared : await send(parsed.char)
        if (sent.problems.length === 0) started.push(startLines[index])
        done.push(sent.problems.length > 0 ? { char: parsed.char, text: sent.problems.join(' '), ok: false } : { char: parsed.char, text: notice('auto' in sent ? sent.auto : undefined), ok: true })
      } catch (e) {
        done.push({ char: parsed.char, text: errorText(e), ok: false })
      }
      setOutcomes([...done])
    }
    setLines((text) => {
      const left = [...started]
      return text.split('\n').filter((line) => {
        if (line.trim() === '') return false
        const at = left.indexOf(line)
        if (at === -1) return true
        left.splice(at, 1)
        return false
      }).join('\n')
    })
    setBusy(false)
  }

  /**
   * 자세히 정하기 on a new asset: its editors change a saved draft, so the form is saved as one first (작성 중). A name is
   * enough (2026-11-22): the description is needed only to start. Whether the draft is there now.
   */
  const prepareDraft = async (): Promise<boolean> => {
    setBusy(true)
    setProblems([])
    try {
      const waited = await detailProblem()
      if (waited !== null) { setProblems([waited]); return false }
      const prepared = await makeOne({ char, title: title.trim(), description: description.trim() }, made)
      if (prepared.problems.length > 0) setProblems(prepared.problems)
      // makeOne read the asset before saving its 기준: the editors open on the saved one.
      const view = prepared.view === null ? null : (await window.wb.makerGet(gameId, prepared.view.char)) ?? prepared.view
      if (view !== null) adopt(view)
      return view !== null
    } catch (e) {
      setProblems([errorText(e)])
      return false
    } finally {
      setBusy(false)
    }
  }

  /** 뼈대 편집: saves the draft first when there is none, then opens 자세히 정하기 at the skeleton editor. */
  const editSkeleton = async (): Promise<void> => {
    if (made === null ? !(await prepareDraft()) : !(await settleFields())) return
    setDetailOpen((o) => ({ n: o.n + 1, bone: null }))
  }

  /** 요청문 보기: the request is built from a saved 기준, so the asset is saved as a draft first (작성 중). */
  const showRequests = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    try {
      const waited = await detailProblem()
      if (waited !== null) { setProblems([waited]); return }
      const prepared = await makeOne({ char, title: title.trim(), description: description.trim() }, made)
      if (prepared.view !== null) setMade(prepared.view)
      if (prepared.problems.length > 0) { setProblems(prepared.problems); return }
      const view = await window.wb.makerPreviewRequests(gameId, char)
      if (view && view.problems.length > 0) setProblems(view.problems.map((p) => p.message))
      // The criteria were saved after makeOne read the asset: the preview's attachments (palette) need the saved one.
      const saved = await window.wb.makerGet(gameId, char)
      if (saved !== null) setMade(saved)
      setPreview(view !== null)
    } catch (e) {
      setProblems([errorText(e)])
    } finally {
      setBusy(false)
    }
  }

  const applyPalette = async (pick: () => Promise<PalettePickResult | null>, source: 'file' | 'default' = 'file'): Promise<void> => {
    setPaletteBusy(true)
    setFileNote(null)
    try {
      const picked = await pick()
      if (picked === null) return
      if (!picked.ok) { setFileNote(picked.message); return }
      changeStyle('palette', { palette: { file: picked.file, colors: picked.colors } })
      if (picked.copied && source === 'default') setFileNote(`기본 팔레트 ${picked.colors.length}색을 ${picked.file}로 만들었습니다.`)
      else setFileNote(`${picked.copied ? `게임 폴더 밖 파일이라 ${picked.file}로 복사했습니다. ` : ''}${picked.colors.length}색을 읽어 팔레트 색에 넣었습니다.`)
      setStyleFrom(undefined)
    } catch (e) {
      setFileNote(errorText(e))
    } finally {
      setPaletteBusy(false)
    }
  }

  // A tileset or map in a quarter view needs an even tile size: said before anything is made (a draft made since keeps its own).
  const sizeProblem = kind === 'tileset' ? tilesetSizeProblem(settings.tileset) : kind === 'map' ? mapSizeProblem(settings.map) : null
  const shapeProblem = kind === 'prop' && !isPropSettings(settings.prop) ? '차지하는 칸은 1–8칸, 위로 솟는 높이는 0–8칸으로 정하세요.'
    : kind === 'map' && !isMapSettings(settings.map) ? '가로·세로 8–128칸으로 정하세요.'
    : kind === 'wall' && !made && (game.view !== 'quarter' || game.tileSize % 2 !== 0)
      ? '자세히 정하기에서 게임 시점을 쿼터뷰로, 한 칸 크기를 8–64px 사이의 짝수로 정하세요.'
      : kind === 'wall' && !isWallSettings(settings.wall) ? WALL_SETTINGS_MESSAGE : null
  const requestSetupProblem = (): string | null => {
    if (kind !== 'map' && kind !== 'tileset') return null
    if (!assetsLoaded) return '재료 목록을 불러와야 합니다.'
    if (kind === 'map') {
      const map = settings.map
      const available = mapAssetChoices(mapAssets, map)
      const missing = MAP_ASSET_FIELDS.flatMap(({ key }) =>
        (map[key] ?? []).filter((name) => !available[key].some((asset) => asset.name === name)))
      return missing.length ? `${missing.join(', ')}을 다시 완성하거나 선택을 해제하세요.` : null
    }
    const tileset = settings.tileset
    const missing = [tileset.upper, tileset.lower].find((side) => side.source === 'asset' && !materials.some((asset) => asset.name === side.name && asset.tileSize === tileset.tileSize))
    if (missing?.source === 'asset') return `${missing.name} 재질이 다시 제작 중이거나 삭제되었습니다. 완성한 재질을 다시 고르거나 글로 적어 주세요.`
    return tilesetMaterialProblem(tileset) ?? (tilesetMaterialsReady(tileset) ? null : '위와 아래에 쓸 재질을 고르거나 설명을 적으세요.')
  }
  const setupProblem = sizeProblem ?? shapeProblem ?? (quarterCharacter && parts ? QUARTER_PARTS_MESSAGE : requestSetupProblem())
  // A 한 칸 크기 typed out of range in 자세히 정하기 is not saved: a tiled kind would start with the older one.
  const tileProblem = made === null && usesGameTileSize(kind) && !tileValid
  const valid = (batch ? runnable.length > 0 && entries.every((e) => !('problem' in e.parsed) && e.suggestion === null) : ASSET_NAME.test(char) && !singleTaken && description.trim() !== '') && (assetIds !== null || made !== null) && setupProblem === null && !tileProblem
  const badName = !batch && char !== '' && !ASSET_NAME.test(char)
  /** A draft needs a usable name (and the game's tile size for the tiled kinds), not a description. */
  const draftable = !batch && ASSET_NAME.test(char) && !singleTaken && (assetIds !== null || made !== null) && sizeProblem === null && shapeProblem === null && !tileProblem
  const nameReason = char === '' ? '이름을 적으면' : badName ? '파일 ID를 영어 소문자·숫자·밑줄로 고치면' : singleTaken ? '쓰지 않는 파일 ID를 적으면' : null
  const draftReason = nameReason !== null ? `${nameReason} 켜집니다.` : assetIds === null && made === null ? '사용 중인 파일 ID를 확인하는 중입니다.' : sizeProblem ?? shapeProblem ?? (tileProblem ? '한 칸 크기를 8–64px로 고치면 켜집니다.' : null)
  // 뼈대에 고칠 것: what 요청 저장 refuses (characterProblems), said before 만들기 시작 rather than after it.
  const check = kind === 'character' ? validateSkeleton(skeleton) : null
  const skeletonIssues: CheckProblem[] = check === null ? [] : [...check.broken, ...check.notReady]
  /** A message's bone names (leg1_far_lo) as the editor names them (먼 1번 다리 아래). */
  const korean = (text: string): string => [...skeleton.bones.map((b) => b.name)].sort((a, b) => b.length - a.length)
    .reduce((t, name) => (partLabel(name) === name ? t : t.replace(new RegExp(`\\b${name}\\b`, 'g'), partLabel(name))), text)
  /** A bone named in 뼈대에 고칠 것: 자세히 정하기 opens at the editor with it picked (the draft is there: a template has no problems). */
  const openAt = (bone: string): void => {
    if (made === null) { void editSkeleton(); return }
    setDetailOpen((o) => ({ n: o.n + 1, bone }))
  }
  const ready = valid && style.palette.colors.length >= 2 && style.palette.colors.length <= 64 && !frozen && skeletonIssues.length === 0
  const groundKey = `${gameId}/${made?.char ?? ''}`
  const draftSkeleton = made !== null && 'skeleton' in made.spec ? made.spec.skeleton : null
  // 되돌리기 only while the draft still holds what 발을 바닥에 붙이기 saved (a later edit keeps its own undo).
  const groundUndo = draftSkeleton !== null && grounded.get(groundKey)?.after === JSON.stringify(draftSkeleton) ? grounded.get(groundKey)?.before ?? null : null
  /** Saves a skeleton over the draft's and reads the draft again (the editors and this screen show it). */
  const saveSkeleton = async (sk: Skeleton): Promise<boolean> => {
    if (made === null) return false
    setBusy(true)
    setProblems([])
    try {
      const saved = await window.wb.makerSaveSkeleton(gameId, made.char, sk)
      if (!saved.ok) { setProblems(problemsOf(saved)); return false }
      const view = await window.wb.makerGet(gameId, made.char)
      if (view !== null) adopt(view)
      return true
    } catch (e) {
      setProblems([errorText(e)])
      return false
    } finally {
      setBusy(false)
    }
  }
  /** 발을 바닥에 붙이기: every joint under the ground raised to it (groundJoints, as the editor's own button). */
  const groundFeet = async (): Promise<void> => {
    if (draftSkeleton === null) return
    const fixed = groundJoints(draftSkeleton)
    if (!fixed.ok) { setProblems(fixed.problems.map((p) => p.message)); return }
    if (await saveSkeleton(fixed.value)) grounded.set(groundKey, { before: draftSkeleton, after: JSON.stringify(fixed.value) })
  }
  const undoGround = async (): Promise<void> => {
    if (groundUndo === null) return
    if (await saveSkeleton(groundUndo)) grounded.delete(groundKey)
  }
  const locked = made !== null
  const styleLabel = ART_STYLES.find((s) => s.id === style.artStyle)?.label ?? '그림체 지정 안 함'
  const paletteFile = style.palette.file
  const paletteName = (styleFrom?.kind === 'game' || paletteFile === 'palettes/game.gpl') ? '게임 팔레트' : '팔레트'
  const firstDesignPalette = kind === 'character' && style.palette.fromDesign
  const paletteLabel = firstDesignPalette ? '첫 디자인에서 색 제안'
    : style.palette.colors.length < 2 ? '팔레트 없음' : `${paletteName} ${style.palette.colors.length}색`
  const [nameExample, titleExample] = doorFrame ? ['archive_door', '서고 문 닫힘'] : NAME_EXAMPLES[kind]

  const outlineLabel = outlined(kind) ? OUTLINES.find((o) => o.id === style.outline)?.label : undefined
  const pixelSize = kind === 'character' ? side.height : kind === 'item' ? settings.item.size : settings[kind].tileSize
  const selectedWeapon = kind === 'character' ? weaponFor(description) : 'none'
  const weaponFromDescription = explicitWeapon === null && heldObjectHint(description, []) !== null
  const openSettings = (field: string, editor?: StyleEditor): void => {
    if (kind === 'character' || field !== 'kind-settings') setSettingsOpen(true)
    if (editor !== undefined) setEditing(editor)
    requestAnimationFrame(() => document.getElementById(`${id}-${field}`)?.focus({ preventScroll: true }))
  }

  const kindSettings = <fieldset id={`${id}-kind-settings`} tabIndex={-1} className="mk-fieldset" disabled={frozen || (!assetsLoaded && (kind === 'prop' || kind === 'map' || kind === 'tileset'))}>
    <KindSettings kind={kind} settings={{ ...settings, template }} update={update} presets={presets} materials={materials} mapAssets={mapAssets} camera={game.view} side={side} locked={locked} reference={reference} quarterCharacter={quarterCharacter}
      tileSize={doorFrame?.tileSize ?? game.tileSize} humanHeight={madeSkeleton ? madeSkeleton.from.humanHeight : humanHeight} registeredCharacters={game.registeredCharacters}
      reshaped={reshaped} onEditSkeleton={batch ? null : () => void editSkeleton()}
      editReason={made !== null ? null : busy ? '초안을 저장하는 중입니다.' : nameReason !== null ? `${nameReason} 뼈대 편집이 열립니다.` : draftReason} />
    {kind === 'character' && <label className="na-field">
      <span className="na-label">다리 수</span>
      <input className="input" type="number" min={0} step={1} value={legCount ?? ''} disabled={made?.job.started === true}
        onChange={(e) => {
          const count = e.target.valueAsNumber
          if (e.target.value !== '' && !isLegCount(count)) return
          edited.fields.add('options')
          setLegCount(e.target.value === '' ? null : count)
        }} />
      <span className="caption">비워 두면 뼈대의 다리 수로 검사합니다.</span>
    </label>}
  </fieldset>
  const descriptionField = <label className="na-field"><span className="na-label">{kind === 'character' ? '어떤 캐릭터인가요?' : `어떤 ${screen.label}인가요?`}</span>
    <textarea className="input" aria-label="설명" rows={3} disabled={frozen} maxLength={kind === 'map' ? 2000 : undefined} value={description} placeholder={screen.criteria.placeholder} onChange={(e) => { setDescription(e.target.value); saveCriteriaField('description', { description: e.target.value }) }} />
    {fieldError('description', '설명을')}
    {made && <span className="caption">{made.locked ? '에이전트가 시작해서 바꿀 수 없습니다' : '입력하면 바로 저장합니다'}</span>}
  </label>
  // A draft is an asset already: it can be renamed, opened in Aseprite or deleted here (에셋 관리), as on its page.
  const manage = useMakerActions({ gameId, view: made, beforeAction: () => Promise.resolve(), onDeleted: onBack, onRenamed: async () => {
    const view = await window.wb.makerGet(gameId, made?.char ?? char)
    if (view !== null) adopt(view)
  } })
  const help = useMemo<ScreenHelp>(() => ({ topic: 'make', items: [...newAssetHelp(kind, parts, batch, autoContinue), ...kindHelp(kind, settings)] }),
    [kind, parts, batch, autoContinue, settings])
  useScreenHelp(help)
  /** What turns 만들기 시작 on, said in the 상태 한 줄 (Rules.dc.html: no "…하면 켜집니다" under the button). */
  const next = busy ? null : assetIds === null && made === null ? '사용 중인 파일 ID 확인 중' : batch
    ? runnable.length === 0 ? '한 줄에 하나씩 이름: 설명 적기' : entries.some((e) => 'problem' in e.parsed || e.suggestion !== null) ? '틀린 줄 고치기' : null
    : char === '' ? '이름 적기' : badName ? '이름을 영어 소문자·숫자·밑줄로 고치기' : singleTaken ? '다른 파일 ID 적기' : description.trim() === '' ? '설명 적기' : null
  const blocker = next ?? setupProblem ?? (style.palette.colors.length < 2 ? '팔레트 고르기' : null) ?? (tileProblem ? '한 칸 크기를 8–64px로 고치기' : null)
    ?? (skeletonIssues.length > 0 ? `뼈대에 고칠 것 ${skeletonIssues.length}개` : null)

  // 자세히 정하기 opens in the side panel (SideSlotHost), over 진행 순서 while it is open (2026-11-25).
  return <SideSlotHost><main className="new-asset review-screen" aria-label={mapOnly ? "새 방 만들기" : "새 에셋"}>
    <ScreenHeader back={{ label: backLabel, onClick: () => leave(onBack) }} title={locked ? `${made.displayName ?? made.char} · 이어서 만들기` : doorFrame ? '문틀용 프롭 만들기' : mapOnly ? '새 방 만들기' : '새 에셋'} meta={screen.label}
      status={busy ? { word: '시작하는 중' } : blocker !== null ? { word: '다음', rest: blocker } : null}
      actions={<>{!batch && <Button variant="text" disabled={busy || !valid} onClick={() => void showRequests()}>요청문 보기</Button>}</>}
      more={manage.items} moreLabel="에셋 관리"
      primary={<Button variant="primary" disabled={!ready} icon={busy ? <Spinner /> : undefined} onClick={() => void (batch ? startMany() : startOne())}>{busy ? '시작하는 중…' : batch && runnable.length > 0 ? `${runnable.length}개 만들기 시작` : '만들기 시작'}</Button>} />
    {manage.dialog}
    <dialog ref={doodleLeaveDialog} className="mk-manage-dialog" aria-labelledby={id + '-doodle-leave-title'}
      aria-describedby={id + '-doodle-leave-note'} onClose={() => { pendingLeave.current = null }}
      onKeyDown={(event) => event.stopPropagation()}>
      <h2 id={id + '-doodle-leave-title'}>저장하지 않은 낙서가 있습니다</h2>
      <p id={id + '-doodle-leave-note'}>이 화면을 나가면 저장하지 않은 수정이 사라집니다.</p>
      <div className="mk-basis-actions">
        <Button autoFocus onClick={() => doodleLeaveDialog.current?.close()}>편집 계속</Button>
        <Button onClick={() => {
          const action = pendingLeave.current
          doodleLeaveDialog.current?.close()
          action?.()
        }}>버리고 진행</Button>
      </div>
    </dialog>

    <div className="workspace">
    <section className="na-form" aria-label="만들 것">
      <div className="na-column">
        {doorFrame && <p className="caption">닫힌 모습과 열린 모습을 따로 만듭니다.</p>}
        {!mapOnly && <div className="na-field" role="group" aria-label="에셋 종류"><span className="na-label">종류</span>
          <div className="na-kinds">{KINDS.filter((k) => alternative ? k.id === alternative.kind : !doorFrame || k.id === 'prop').map((k) => {
            const wallDisabled = k.id === 'wall' && game.view !== 'quarter' && kind !== 'wall'
            return <button key={k.id} type="button" aria-label={k.label} aria-pressed={kind === k.id} disabled={locked || busy || wallDisabled}
              title={wallDisabled ? WALL_VIEW_HELP : undefined} onClick={() => setKind(k.id)}>{k.label}<small>{k.examples}</small></button>
          })}</div>
        </div>}
        {!batch && <div className="na-row">
          <label className="na-field"><span className="na-label">보이는 이름</span>
            <input className="input" value={title} placeholder={titleExample} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="na-field">
            <label className="na-label" htmlFor={`${id}-file-id`}>파일 ID</label>
            <input id={`${id}-file-id`} className="input mono" value={char} disabled={busy || locked} placeholder={nameExample} autoComplete="off" spellCheck={false}
              aria-invalid={badName || singleTaken} aria-describedby={badName || singleTaken ? `${id}-file-id-problem` : undefined}
              onChange={(e) => setChar(normalizeId(e.target.value))} onBlur={() => { if (typedId === '') setChar(null) }} />
            {(badName || singleTaken) && <span id={`${id}-file-id-problem`} className="caption" data-bad="true">
              {badName ? ID_FORMAT : <>이미 쓰는 파일 ID입니다. <button type="button" className="na-link" disabled={busy} onClick={() => singleSuggestion && setChar(singleSuggestion)}>{singleSuggestion} 쓰기</button></>}
            </span>}
          </div>
        </div>}
        {batch ? <div className="na-field">
          {/* The lock note sits at the right of the label's line, hidden but kept in place, so nothing moves when a start begins or ends. */}
          <div className="na-batch-head">
            <label htmlFor={`${id}-lines`} className="na-label">한 줄에 하나씩: 이름과 설명</label>
            <p className="caption na-batch-lock" role="status" style={{ visibility: busy ? 'visible' : 'hidden' }}>만드는 중에는 목록을 고칠 수 없습니다</p>
          </div>
          <textarea id={`${id}-lines`} aria-label="한 줄에 하나씩" className="input mono" rows={6} value={lines} disabled={busy} onChange={(e) => setLines(e.target.value)}
            placeholder={'고블린 궁수: 활을 든 초록 고블린\ngoblin_shield (고블린 방패병): 둥근 나무 방패를 든 고블린'} />
          {entries.length > 0 && <table className="na-batch" aria-label="만들 에셋">
            <thead><tr><th>파일 ID</th><th>보이는 이름</th><th>설명</th></tr></thead>
            <tbody>{entries.map(({ index, parsed, suggestion }) => 'problem' in parsed
              ? <tr key={index}><td colSpan={3} data-bad="true">{index + 1}번째 줄: {parsed.problem}</td></tr>
              : <tr key={index}><td className="mono">{parsed.char}</td><td>{parsed.title || '—'}</td>
                <td>{parsed.description}{suggestion && <span className="caption" data-bad="true"> · 이미 쓰는 ID입니다. 이 줄의 이름을 ‘{suggestion}{parsed.title ? ` (${parsed.title})` : ''}’으로 바꿔 보세요.</span>}</td></tr>)}</tbody>
          </table>}
          {outcomes.length > 0 && <ul className="na-batch-results" aria-label="한꺼번에 만든 결과">
            {outcomes.map((o) => <li key={o.char}><strong className="mono">{o.char}</strong> · {o.text}{o.ok && <> · <button type="button" className="na-link" onClick={() => onOpen(o.char)}>열기</button></>}</li>)}
          </ul>}
        </div> : descriptionField}
        <div className="na-summary" role="group" aria-label="제작 설정 요약">
          <button type="button" className="na-link" onClick={() => openSettings('kind-settings')}>{pixelSize}px</button>
          <button type="button" className="na-link" title={paletteFile ?? undefined} onClick={() => openSettings('style-settings', 'palette')}>{paletteLabel} · 바꾸기</button>
          {outlineLabel && <button type="button" className="na-link" onClick={() => openSettings('style-settings', 'outline')}>{outlineLabel}</button>}
          {style.artStyle !== null && <button type="button" className="na-link" onClick={() => openSettings('style-settings', 'style')}>{styleLabel}</button>}
          {kind !== 'wall' && styleRef !== null && <button type="button" className="na-link" onClick={() => openSettings('style-reference')}>그림체 참고 있음</button>}
          {(savedSketch || sketchChange) && kind === 'character' && !batch && <button type="button" className="na-link" onClick={() => openSettings('sketch')}>내 그림 있음</button>}
          {kind === 'character' && parts && <button type="button" className="na-link" onClick={() => openSettings('parts')}>부위로 움직임</button>}
          {kind === 'character' && makeDirections && game.view !== 'side' && <button type="button" className="na-link" onClick={() => openSettings('directions')}>방향 세트 켜짐</button>}
          {!batch && kind === 'character' && (selectedWeapon !== 'none' || weaponChoice !== null) &&
            <button type="button" className="na-link" onClick={() => openSettings('weapon')}>무기 {WEAPON_LABELS[selectedWeapon]}{weaponFromDescription && ' · 설명에서 고름'}</button>}
          {kind === 'character' && charView !== null && !parts && !quarterCharacter &&
            <button type="button" className="na-link" onClick={() => openSettings('view')}>{CHARACTER_VIEW_LABELS[shownView]}</button>}
          {kind === 'item' && settings.item.held && <button type="button" className="na-link" onClick={() => openSettings('kind-settings')}>{settings.item.madeFor ? '캐릭터용 무기' : '손에 드는 물건'}</button>}
          {batch && <button type="button" className="na-link" onClick={() => openSettings('batch')}>여러 개 만들기</button>}
        </div>
        {setupProblem && <p role="alert" className="na-problems">{setupProblem}</p>}
        {fieldError('setup', '종류별 설정을')}
        {kind !== 'character' && kindSettings}
        <Button className="na-settings-toggle" aria-expanded={settingsOpen} aria-controls={`${id}-settings`}
          onClick={() => setSettingsOpen((current) => !current)}>세부 설정</Button>
      </div>

      <div id={`${id}-settings`} className="na-settings" hidden={!settingsOpen}>
      <div className="na-column">
        <details className="na-sketch na-field" open={savedSketch !== undefined} hidden={kind !== 'character' || batch || (draft !== null && made === null)}>
          <summary id={`${id}-sketch`} className="na-label">내 그림 (선택){savedSketch && sketchChange === undefined ? ' · 저장됨' : ''}</summary>
          <p className="caption">의상, 장비나 색 배치를 그리면 디자인할 때 참고합니다.</p>
          <SketchCanvas key={`${gameId}/${draft ?? ''}/${savedSketch ?? ''}`} gameId={gameId} char={made?.char ?? char}
            sha256={savedSketch} disabled={frozen || made?.job.started === true || kind !== 'character' || batch} onChange={setSketchChange} />
          <div className="na-sketch-save">
            <Button disabled={frozen || made?.job.started === true || !ASSET_NAME.test(char) || singleTaken || (assetIds === null && made === null) || sketchChange === undefined} onClick={() => void prepareDraft()}>그림 저장</Button>
            {made?.stale && <p className="caption" role="status">제작 기준이 바뀌었습니다. ‘만들기 시작’을 눌러 요청을 다시 저장하세요.</p>}
          </div>
        </details>

        <div id={`${id}-style-settings`} tabIndex={-1} className="na-field" role="group" aria-label="그림체와 색">
          <span className="na-label">그림체와 색</span>
          <div className="na-style">
            <button type="button" className="na-choice" aria-expanded={editing === 'style'} onClick={() => setEditing(editing === 'style' ? null : 'style')}>{styleLabel} · 바꾸기</button>
            <button type="button" className="na-choice" title={paletteFile ?? undefined} aria-expanded={editing === 'palette'} onClick={() => setEditing(editing === 'palette' ? null : 'palette')}>{paletteLabel} · 바꾸기</button>
            {outlined(kind) && <button type="button" className="na-choice" aria-expanded={editing === 'outline'} onClick={() => setEditing(editing === 'outline' ? null : 'outline')}>{OUTLINES.find((o) => o.id === style.outline)?.label} · 바꾸기</button>}
          </div>
          {style.palette.colors.length < 2 && <div>
            <Button disabled={frozen || paletteBusy} onClick={() => void applyPalette(() => window.wb.makerCreateDefaultPalette(gameId), 'default')}>기본 팔레트 만들기 (24색)</Button>
          </div>}
          {fileNote && <span role="status" className="caption">{fileNote}</span>}
          {!outlined(kind) && <span className="caption">외곽선 없음</span>}
          {editing === 'style' && kind === 'character' && <ArtStylePicker value={style.artStyle} disabled={frozen} onChange={(artStyle) => changeStyle('style', { artStyle })} onSkeleton={() => void editSkeleton()} onPalette={() => { paletteShortcut.current = true; setEditing('palette') }} />}
          {editing === 'style' && kind !== 'character' && <div className="na-style-edit"><label>그림체 <select className="input" disabled={frozen} value={style.artStyle ?? ''} onChange={(e) => changeStyle('style', { artStyle: ART_STYLES.find((a) => a.id === e.target.value)?.id ?? null })}>
            <option value="">그림체 지정 안 함</option>{ART_STYLES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select></label>
            <details><summary>그림 AI에게 보낼 문장</summary><p>{(kind === 'material' || kind === 'tileset' ? materialStylePrompt({ criteria: style }) : artStylePrompt(style.artStyle)) ?? '그림체 문장을 따로 넣지 않습니다.'}</p></details></div>}
          {editing === 'palette' && <fieldset className="mk-fieldset na-style-edit" aria-label="팔레트" disabled={frozen}>
            <div className="mk-file-row">
              <Button id={`${id}-pick-palette`} icon={<Icon name="folder" />} disabled={paletteBusy} onClick={() => void applyPalette(() => window.wb.makerPickPalette(gameId))}>{style.palette.file === null ? '팔레트 파일 고르기' : '다른 파일 고르기'}</Button>
              {style.palette.file !== null && <>
                <span className="mk-file-name" title={paletteFile ?? undefined}>{paletteName}</span>
                <Button variant="text" onClick={() => { changeStyle('palette', { palette: { ...style.palette, file: null } }); setFileNote(null) }}>파일 빼기</Button>
              </>}
            </div>
            <PaletteSwatches colors={style.palette.colors} onChange={(colors) => changeStyle('palette', { palette: { file: style.palette.file, colors } })} />
            {fieldError('palette', '팔레트를') || <span className="caption">{style.palette.colors.length}색</span>}
          </fieldset>}
          {editing === 'outline' && <div className="na-style-edit na-options" role="radiogroup" aria-label="외곽선">{OUTLINES.map((o) => <label key={o.id}>
            <input type="radio" name={`${id}-outline`} disabled={frozen} checked={style.outline === o.id} onChange={() => changeStyle('outline', { outline: o.id })} /><span className="mk-option-text"><span>{o.label}</span><span className="caption">{o.note}</span></span>
          </label>)}</div>}
          {fieldError('style', '그림체를')}{editing !== 'palette' && fieldError('palette', '팔레트를')}{fieldError('outline', '외곽선을')}
          {firstDesignPalette
            ? <span className="caption">고른 디자인에서 색을 뽑아 이 캐릭터의 픽셀 그림에 쓰고, 게임 팔레트로도 제안합니다.</span>
            : styleFrom !== undefined && (styleFrom !== null || style.palette.colors.length === 0) && <span className="caption">{defaultsHint(styleFrom)}</span>}
        </div>
        {kind !== 'wall' && <div id={`${id}-style-reference`} tabIndex={-1} className="na-field"><label className="na-label" htmlFor={`${id}-style-ref`}>그림체 참고 (선택)</label>
          <Dropdown id={`${id}-style-ref`} aria-label="그림체 참고" value={styleRef ?? ''} disabled={busy || made?.job.started === true}
            onChange={(value) => { edited.fields.add('options'); setStyleRef(value || null) }}
            options={[
              { value: '', label: '없음' },
              ...(styleRef !== null && !styleRefs.some((r) => r.name === styleRef) ? [{ value: styleRef, label: `${styleRef} (찾을 수 없음)` }] : []),
              ...styleRefs.map((r) => ({ value: r.name, label: r.title, detail: ASSET_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind }))
            ]} />
        </div>}
        <div className="na-links">
          {!batch && <DetailSettings gameId={gameId} view={made} openTo={detailOpen.n} openBone={detailOpen.bone} skeletonOnly kind={kind} saves={detailSaves} onGame={changeGame} onTileValid={setTileValid} onSaved={async () => {
            const view = await window.wb.makerGet(gameId, made?.char ?? char)
            if (view !== null) setMade(view)
          }} onPrepare={draftable && !busy ? () => void prepareDraft() : null}
            prepareReason={busy ? null : draftReason} />}
          {!alternative && !doorFrame && !locked && <button id={`${id}-batch`} type="button" className="na-link" aria-pressed={batch} onClick={() => setBatch((b) => !b)}>
            {batch ? '하나만 만들기' : '여러 개 한꺼번에 만들기'}
          </button>}
        </div>
      </div>

      <div className="na-column">
        {kind === 'character' && kindSettings}
        {kind === 'map' && !batch && (draft === null || made !== null) && <details className="na-field" open={made?.roomDoodle !== undefined}>
          <summary className="na-label">방 배치 낙서 (선택)</summary>
          {savedDoodle.error && <p role="alert">{savedDoodle.error}</p>}
          {doodle && !savedDoodle.loading && <RoomDoodleCanvas draft={doodle.draft} terrains={doodleTerrains}
            clipped={doodle.clipped} missing={doodle.missing} disabled={frozen || !assetsLoaded || made?.job.started === true}
            onChange={changeDoodle} onStroke={(edited) => {
              doodleUndo.remember(currentDoodle ?? doodle.draft)
              changeDoodle(edited)
            }} canUndo={doodleUndo.canUndo} onUndo={() => {
              const previous = doodleUndo.take()
              if (previous) setDoodleChange({ ...previous, meanings: doodle.draft.meanings })
            }} />}
          {!mapValid && <p className="caption">맵 크기를 정하면 낙서를 그릴 수 있습니다.</p>}
          {doodleChange !== undefined && <Button disabled={frozen || !draftable || made?.job.started === true}
            onClick={() => void prepareDraft()}>낙서 저장</Button>}
        </details>}
        {kind === 'character' && <div className="na-field">
          <label className="na-check"><input id={`${id}-parts`} type="checkbox" checked={parts} disabled={busy || made?.job.started === true || (quarterCharacter && !parts)}
            onChange={(e) => { edited.fields.add('options'); setParts(e.target.checked) }} />팔다리를 따로 움직일 캐릭터 (관절·부위까지 만들기)</label>
          {parts && <span className="caption">긴 옷과 망토는 부위가 안 나뉩니다.</span>}
          {quarterCharacter && <span className="caption">게임 설정의 쿼터뷰로 그립니다. 관절·부위 만들기는 옆모습에서 지원합니다.</span>}
        </div>}
        {kind === 'character' && <div className="na-field">
          <label className="na-check"><input type="checkbox" checked={agyCandidates === true}
            disabled={busy || made?.job.started === true || (!agyAvailable && agyCandidates !== true)}
            onChange={(e) => { edited.fields.add('options'); setAgyCandidates(e.target.checked) }} />agy 후보도 만들기</label>
          <span className="caption mk-lines-2" title={agyHelp}>{agyHelp}</span>
        </div>}
        {kind === 'character' && <div id={`${id}-weapon`} tabIndex={-1} className="na-field" role="radiogroup" aria-label="무기">
          <span className="na-label">무기</span>
          <div className="na-options">{WEAPON_MODES.map((mode) => <label key={mode}>
            <input type="radio" name={`${id}-weapon`} checked={weaponFor(description) === mode}
              disabled={busy || made?.job.started === true || (mode === 'item' && !swapAllowed)}
              onChange={() => { edited.fields.add('options'); setWeaponChoice(mode) }} />
            {WEAPON_LABELS[mode]}
          </label>)}</div>
          <span className="caption na-weapon-reason">{explicitWeapon !== null ? '직접 고른 무기 방식을 씁니다.'
            : weaponHint && !batch ? `설명에 ‘${weaponHint}’ 낱말이 있어 무기를 따로 나눕니다.` : ''}</span>
          {!swapAllowed && <span className="caption">바꿔 끼우는 무기는 가까운 팔이 있는 두 발 뼈대에서 고를 수 있습니다.</span>}
        </div>}
        {kind === 'character' && game.view !== 'side' && <div className="na-field">
          <label className="na-check"><input id={`${id}-directions`} type="checkbox" checked={makeDirections} disabled={busy || made?.job.started === true}
            onChange={(e) => { edited.fields.add('options'); setMakeDirections(e.target.checked) }} />방향 세트 만들기</label>
          <span className="caption">{game.view === 'quarter' ? '오른쪽 위 그림을 추가합니다.' :
            shownView === 'three-quarter' ? '오른쪽·앞·뒤 그림을 추가합니다.' :
            shownView === 'front' ? '오른쪽·뒤 그림을 추가합니다.' : '앞·뒤 그림을 추가합니다.'}</span>
        </div>}
        {kind === 'character' && !quarterCharacter && <div id={`${id}-view`} tabIndex={-1} className="na-field" role="radiogroup" aria-label="보는 방향">
          <span className="na-label">보는 방향</span>
          <div className="na-options">{CHARACTER_VIEWS.map((v) => <label key={v}>
            <input type="radio" name={`${id}-view`} checked={shownView === v} disabled={busy || made?.job.started === true || (parts && v !== 'side')}
              onChange={() => { edited.fields.add('options'); setCharView(v) }} />{CHARACTER_VIEW_LABELS[v]}
          </label>)}</div>
          {!parts && !batch && viewConflict(description, shownView) !== null && <span className="caption na-warn">{viewConflict(description, shownView)}</span>}
        </div>}
      </div>
      </div>
    </section>

    <SidePanel label="진행 순서">
      <section className="review-section na-order">
        <h2 className="side-panel-title">진행 순서 <span>내가 할 일 {stages.length}번</span></h2>
        <ol>{stages.map((s, i) => {
          const [agent, mine] = (s.id === 'design' && kind === 'character' && agyCandidates === true ? ['디자인 세 안을 그리고, agy도 따로 세 안을 그립니다.', '두 줄의 후보 중 하나를 고릅니다.'] : s.id === 'design' && (kind === 'character' || kind === 'item') ? ['디자인 세 안을 한 장에 그립니다.', '하나를 고릅니다.'] : s.id === 'design' && kind === 'tileset' ? ['경계 타일 견본 한 장을 그립니다.', '견본을 확인합니다.'] : kind === 'wall' && s.id === 'design' ? ['벽 조각 견본 한 장을 그립니다.', '견본을 확인합니다.'] : kind === 'wall' && s.id === 'finish' ? ['높은 벽과 낮은 벽을 만들어 견본 방을 조립합니다.', '이음과 가림을 확인합니다.'] : kind === 'map' ? MAP_LINES[s.id] : undefined) ?? STEP_LINES[s.id] ?? [`${s.label}${s.objectParticle} 만듭니다.`, '확정합니다.']
          const action = i === stages.length - 1 ? LAST_LINE
            : kind === 'item' && s.id === 'finish' ? '아이콘의 잡는 점을 확정합니다.' : mine
          return <li key={s.id}><span className="na-who">{agent}<span>에이전트</span></span><b className="na-who">{action}<span>나</span></b></li>
        })}</ol>
      </section>
      {skeletonIssues.length > 0 && <div role="alert" className="na-blocked">
        <strong>시작할 수 없습니다 · 뼈대에 고칠 것 {skeletonIssues.length}개</strong>
        {skeletonIssues.map((p) => <p key={p.message}>
          {p.about ? <>{p.about.lead}: {p.about.bones.map((b, i) => <Fragment key={b}>{i > 0 && ', '}<button type="button" className="na-link" onClick={() => openAt(b)}>{partLabel(b)}</button></Fragment>)}</> : korean(p.message)}
          {p.fix && <span className="caption"> {p.fix}</span>}
          {/* The fix right here: no tab to find (2026-11-22, user: "확인 탭이 어딨음?"). */}
          {' '}{p.action === 'ground' && made !== null
            ? <Button disabled={busy} onClick={() => void groundFeet()}>발을 바닥에 붙이기</Button>
            : <Button disabled={busy} onClick={() => p.about?.bones[0] ? openAt(p.about.bones[0]) : void editSkeleton()}>뼈대 편집에서 고치기</Button>}
        </p>)}
      </div>}
      {groundUndo !== null && skeletonIssues.length === 0 && <p role="status" className="caption">발을 바닥에 붙였습니다.{' '}
        <button type="button" className="na-link" disabled={busy} onClick={() => void undoGround()}>되돌리기</button></p>}
      {problems.length > 0 && <div role="alert" className="na-problems">{problems.map((p) => <p key={p}>{korean(p)}</p>)}</div>}
      {/* One line per asset is in the form under its input (one scrolling place, U2 review); here only how many. */}
      {outcomes.length > 0 && <p role="status" className="review-row"><span>한꺼번에 만든 결과</span><b>시작 {outcomes.filter((o) => o.ok).length} · 안 됨 {outcomes.filter((o) => !o.ok).length}</b></p>}
      {outcomes.length > 0 && !busy && <p className="caption">결과가 나오면 ‘할 일’에 올라옵니다. 에셋 목록에서도 상태를 볼 수 있습니다.</p>}
    </SidePanel>
    </div>
    {/* On the left, over the form: 진행 순서 and 만들기 시작 stay usable beside it. */}
    {preview && made && <FloatingPanel id="new-asset-request" title="에이전트에게 보낼 요청문" onClose={() => setPreview(false)}
      size={{ x: 24, y: 52, width: Math.min(760, window.innerWidth - 48), height: window.innerHeight - 64 }}>
      <section className="na-preview" aria-label="요청문">
        <div className="panel-head"><h2 className="h-card">{made.job.sent ? '요청문' : '요청문 (아직 보내지 않았습니다)'}</h2><Button onClick={() => setPreview(false)}>요청문 닫기</Button></div>
        <RequestPreview gameId={gameId} view={made} />
      </section>
    </FloatingPanel>}
  </main></SideSlotHost>
}
