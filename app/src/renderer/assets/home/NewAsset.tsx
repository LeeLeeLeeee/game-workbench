import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import { AUTO_RUN_LIMIT, type AutoRun } from '../../../shared/agents'
import type { PalettePickResult } from '../../../shared/contracts/maker'
import { PaletteSwatches } from '../maker/CriteriaForm'
import { artStylePrompt, ART_STYLES, type ArtStyleId } from '../../../shared/maker/artStyles'
import type { Criteria, CriteriaPatch, Outline } from '../../../shared/maker/files'
import { ASSET_KINDS, KIND_POLICY, assetIdTaken, type AssetIds, type CameraView } from '../../../shared/maker/kinds'
import { roomNameSuggestion, type AssetOverview } from '../../../shared/overview'
import { MAP_ASSET_FIELDS, isMapSettings, mapAssetChoices, mapSizeProblem, type MapAssets, type MapSettings } from '../../../shared/maker/map'
import { reconcileRoomDoodle, roomDoodleInBounds, roomDoodleTerrains, type RoomDoodleDraft } from '../../../shared/maker/roomDoodle'
import { ASSET_NAME } from '../../../shared/maker/spec'
import { KIND_USER_STAGES } from '../../../shared/maker/stages'
import type { MakerActionResult, MakerView, NewAssetDefaults, StyleRefOption } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, FloatingPanel, Icon, ScreenHeader, SidePanel, SideSlotHost, Spinner, useScreenHelp, type ScreenHelp } from '../../ui'
import { Dropdown } from '../../ui/Dropdown'
import { usePendingSave } from '../../wb/pendingSaves'
import { useAgentSettings } from '../../wb/AgentSettingsContext'
import { screenOf } from '../maker/kindScreens'
import { useMakerActions } from '../maker/MakerActions'
import { RequestPreview } from '../maker/RequestPreview'
import { RoomDoodleCanvas, useRoomDoodleUndo, useSavedRoomDoodle } from '../maker/RoomDoodleCanvas'
import { DetailSettings } from './DetailSettings'
import { RoomSettings } from './RoomSettings'
import './home.css'

type StyleEditor = 'style' | 'palette' | 'outline'
const OUTLINES: readonly { id: Outline; label: string; note: string }[] = [
  { id: 'darkest', label: '외곽선 1px', note: '가장 어두운 한 색으로 두릅니다' },
  { id: 'hue-dark', label: '색마다 어두운 외곽선', note: '재질마다 한 단계 어두운 색' },
  { id: 'none', label: '외곽선 없음', note: '명암만으로 모양을 나눕니다' }
]
/** 새 에셋's sentences, moved into "?" (Asset-New.dc.html keeps names, values and state on screen). */
function newAssetHelp(batch: boolean, autoContinue: boolean): string[] {
  return [
    '보이는 이름을 적으면 파일 ID가 채워집니다. 파일 ID는 영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자입니다.',
    '설명에 적은 글이 그림 AI에게 그대로 갑니다. 영어로 적으면 그림이 더 잘 맞습니다.',
    '자세히 정하기에서 시점과 한 칸 크기를 정합니다. 초안을 저장하면 두 값이 고정됩니다.',
    '그림체: 선택한 그림체는 디자인 요청에 들어갑니다.',
    '그림체 참고: 게임에 넣은 에셋 하나를 고르면 그 그림을 그림 AI에게 함께 보냅니다. 그림 AI는 그림체만 따라 그리고 모양·자세는 따르지 않습니다.',
    '팔레트: .gpl 파일을 고르면 색을 읽어 옵니다. 게임 폴더 밖 파일은 palettes/에 복사해서 씁니다. 색을 누르면 바꾸고 ×로 뺍니다. 2–64색을 씁니다.',
    ...(batch ? [`여러 개 한꺼번에: 방 크기와 그림체·색은 모두 같게 씁니다. 자동 실행은 동시에 ${AUTO_RUN_LIMIT}개까지이고, 나머지는 대기했다가 차례로 시작합니다.`] : []),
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

const OUTLINED = KIND_POLICY.map.noOutline === null
const DETAIL_UNSAVED = '자세히 정하기에서 바꾼 내용을 저장하지 못해 시작하지 않았습니다. 자세히 정하기를 열어 안내를 확인한 뒤 다시 눌러 주세요.'
/** How long a start waits for 자세히 정하기's saves before it stops; the edits stay and the next press tries again. */
const DETAIL_WAIT_MS = 10_000
const DETAIL_SLOW = '자세히 정하기의 저장이 10초 안에 끝나지 않아 멈췄습니다. 입력한 내용은 그대로 있습니다. 잠시 뒤 다시 눌러 주세요.'

const setupOf = (map: MapSettings, description: string) => ({ kind: 'map' as const, map: { ...map, description } })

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
  if (auto?.state === 'started') return '실행 중'
  if (auto?.state === 'pending') return '실행 대기'
  if (auto?.state === 'queued') return `실행 대기${auto.ahead > 0 ? ` · 앞에 ${auto.ahead}건` : ''}`
  if (auto?.state === 'failed') return `요청 저장됨 · 실행 실패 · ${auto.message}`
  return '요청 저장됨'
}

const problemsOf = (result: MakerActionResult): string[] => result.ok ? [] : result.problems.map((p) => p.message)


function defaultsHint(from: NonNullable<NewAssetDefaults['from']>): string {
  if (from.kind === 'make') return `가져온 설정 · ${from.title ?? '지난번 에셋'}`
  if (from.kind === 'game-unreadable') return `게임 팔레트 읽기 실패 · ${from.file} · 게임 설정에서 다시 고르기`
  return '게임 설정의 팔레트'
}

export type NewAssetLeaveGuard = RefObject<((leave: () => void) => void) | null>

export interface RoomFormSeed {
  title: string
  description: string
  setup: Pick<MapSettings, 'size' | 'tilesets' | 'wallSets' | 'props'>
}

export function NewAsset({ gameId, draft, alternative, roomSeed, onBack, leaveGuard, backLabel = '게임 지도', onOpen, onPickPalette }: {
  gameId: string; draft: string | null; onBack: () => void
  backLabel?: string
  leaveGuard?: NewAssetLeaveGuard
  alternative?: string
  roomSeed?: RoomFormSeed
  onOpen: (char: string, notice?: string | null) => void
  onPickPalette?: () => void
}) {
  const id = useId()
  const agentSettings = useAgentSettings()
  const autoContinue = agentSettings?.settings.autoContinue ?? false
  /** The asset already made (a draft, or the form after a start that stopped before the request). */
  const [made, setMade] = useState<MakerView | null>(null)
  const [batch, setBatch] = useState(false)
  const [title, setTitle] = useState(roomSeed?.title ?? '')
  const [typedId, setChar] = useState<string | null>(null)
  const autoId = assetId(title)
  const [description, setDescription] = useState(roomSeed?.description ?? '')
  const [lines, setLines] = useState('')
  const [map, setMap] = useState<MapSettings>({ size: [32, 24], tileSize: 16, view: 'side', tilesets: [], props: [], description: '', ...roomSeed?.setup })
  const [style, setStyle] = useState<Style>({ artStyle: null, palette: { file: null, colors: [] }, outline: 'darkest' })
  const [styleFrom, setStyleFrom] = useState<NewAssetDefaults['from']>()
  const [styleRef, setStyleRef] = useState<string | null>(null)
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
  const focusBatchInput = useRef(false)
  useEffect(() => {
    if (!focusBatchInput.current) return
    focusBatchInput.current = false
    const field = document.getElementById(`${id}-${batch ? 'lines' : 'name'}`)
    field?.scrollIntoView({ block: 'nearest' })
    field?.focus({ preventScroll: true })
  }, [batch, id])
  useEffect(() => {
    if (!leaveGuard || !doodleDirty) return
    leaveGuard.current = leave
    return () => { leaveGuard.current = null }
  }, [doodleDirty, leave, leaveGuard])
  const [styleRefs, setStyleRefs] = useState<StyleRefOption[]>([])
  const [editing, setEditing] = useState<StyleEditor | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [assetsLoaded, setAssetsLoaded] = useState(false)
  const [assetIds, setAssetIds] = useState<AssetIds | null>(null)
  const [roomList, setRoomList] = useState<AssetOverview | null>(null)
  useEffect(() => {
    let alive = true
    // Only to warn of a room name in use: when the list cannot be read, the form goes on without it.
    Promise.resolve().then(() => window.wb.assetOverview(gameId)).then((overview) => { if (alive) setRoomList(overview) }, () => undefined)
    return () => { alive = false }
  }, [gameId])
  const [mapAssets, setMapAssets] = useState<MapAssets>({ tilesets: [], props: [] })
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  /** Names this screen made a folder for, until their request is saved: a retry goes on with them. */
  const [memory] = useState(() => ({ created: new Set<string>() }))
  /** 요청문 보기: the saved draft's requests (RequestPreview) are shown in a panel over the form. */
  const [preview, setPreview] = useState(false)
  /** W66 A4-4: what 요청문 보기 changed when it saved the room as a draft (파일 ID locked). */
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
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

  const savedDoodle = useSavedRoomDoodle(gameId, made?.char, made?.roomDoodle?.sha256)
  const doodleTerrains = useMemo(() => roomDoodleTerrains(map.tilesets, mapAssets.tilesets, style.palette.colors),
    [map.tilesets, mapAssets.tilesets, style.palette.colors])
  const currentDoodle = doodleChange ?? savedDoodle.draft
  const mapValid = isMapSettings(map)
  const doodle = useMemo(() => {
    if (!mapValid) return null
    const initial: RoomDoodleDraft = { size: map.size, view: map.view, tileSize: map.tileSize, tilesets: map.tilesets,
      terrains: doodleTerrains, cells: [], meanings: {} }
    return reconcileRoomDoodle(currentDoodle ?? initial, map, doodleTerrains)
  }, [mapValid, map, doodleTerrains, currentDoodle])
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
        const [defaults, assets] = await Promise.all([window.wb.makerDefaults(gameId), window.wb.makerMapAssets(gameId)])
        if (!alive) return
        setMapAssets(assets)
        setAssetsLoaded(true)
        setAssetIds(defaults.assetIds ?? { drafts: [], registered: [] })
        if (draft !== null) return
        setMap((map) => ({ ...map, view: defaults.view, tileSize: defaults.tileSize }))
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
  }, [gameId, draft, edited, paletteUpdate])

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
      void window.wb.makerDefaults(gameId).then(({ assetIds }) => {
        if (!alive || read !== latest) return
        setAssetIds(assetIds ?? { drafts: [], registered: [] })
      }, (e: unknown) => { if (alive && read === latest) setProblems([errorText(e)]) })
    })
    return () => { alive = false; off() }
  }, [gameId])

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
      if (roomSeed && !view.job.started && view.spec.kind === 'map') {
        setTitle(roomSeed.title)
        setDescription(roomSeed.description)
        setMap({ ...view.spec.map, ...roomSeed.setup })
        edited.fields.add('description')
        edited.fields.add('setup')
      }
    }, (e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId, draft, roomSeed])

  const adopt = (view: MakerView): void => {
    const spec = view.spec
    if (spec.kind !== 'map') return
    // 부위·그림체 참고 changed here and not saved yet stay: 자세히 정하기's saves come back here but never change them.
    const keepOptions = edited.fields.has('options') && made?.char === view.char
    edited.all = false
    edited.fields.clear()
    if (keepOptions) edited.fields.add('options')
    setMade(view)
    setChar(view.char)
    setTitle(view.displayName ?? '')
    setDescription(spec.criteria.description)
    setStyle({ artStyle: spec.criteria.artStyle ?? null, palette: spec.criteria.palette, outline: spec.criteria.outline })
    setStyleFrom(undefined)
    if (!keepOptions) setStyleRef(spec.styleRef ?? null)
    setMap(spec.map)
  }

  const screen = screenOf('map')
  const stages = KIND_USER_STAGES.map.filter((stage) => stage.id !== 'complete')
  const usedIds = new Set([...(assetIds?.drafts ?? []), ...(assetIds?.registered.map((asset) => asset.name) ?? [])].map((name) => name.toLowerCase()))
  const takenId = (name: string): boolean => assetIds !== null && assetIdTaken(assetIds, name, alternative ? undefined : 'map')
  // W65d: a file ID made from the name moves on to a free one (forest_room_2) instead of stopping the form; one typed stays.
  // Any ID in use counts, a registered room's too (review 3): only a typed ID may reuse a registered room's on purpose.
  const autoTaken = typedId === null && usedIds.has(autoId.toLowerCase()) && made?.char !== autoId && !memory.created.has(autoId)
  // A saved draft keeps its file ID: renaming the room afterwards must not point 만들기 시작 at a new ID (W66e review 1).
  const char = made?.char ?? typedId ?? (autoTaken ? suggestId(autoId, usedIds) : autoId)
  const singleTaken = takenId(char) && made?.char !== char && !memory.created.has(char)
  // W65d: a listed room of the same name (the list would show two), with 「<이름> 2」 offered as in the quick form.
  const sameName = !batch && roomList ? roomNameSuggestion(title, roomList, made?.char ?? (memory.created.has(char) ? char : undefined)) : null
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
  const [pickingPaletteFor, setPickingPaletteFor] = useState<{ gameId: string; char: string } | null>(null)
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
  usePendingSave(settleFields)
  const fieldError = (field: SaveField, label: string) => saveErrors[field] &&
    <span role="alert" className="caption na-warn">{label} 저장하지 못했습니다. {saveErrors[field]}</span>
  const saveCriteriaField = (field: SaveField, patch: CriteriaPatch): void => {
    if (made === null) { edited.fields.add(field); return }
    saveField(field, () => window.wb.makerSaveCriteria(gameId, made.char, patch))
  }
  const update = (next: MapSettings): void => {
    setMap(next)
    if (made === null) { edited.fields.add('setup'); return }
    if (!isMapSettings(next)) return
    saveField('setup', () => window.wb.makerSaveSetup(gameId, made.char, setupOf(next, description)))
  }
  const changeStyle = (field: 'style' | 'outline' | 'palette', patch: Partial<Style>): void => {
    setStyle((s) => ({ ...s, ...patch }))
    saveCriteriaField(field, field === 'style' ? { ...patch, artStyleOverrides: {} } : patch)
  }
  const chooseGamePalette = (): void => {
    if (made && !frozen) setPickingPaletteFor({ gameId, char: made.char })
    onPickPalette?.()
  }
  const paletteTarget = pickingPaletteFor?.gameId === gameId && pickingPaletteFor.char === made?.char && !frozen && style.palette.colors.length < 2
    ? pickingPaletteFor : null
  // Keep the settings listener while this draft is waiting, but apply its result to the latest form.
  const applyGamePalette = useRef<((target: NonNullable<typeof paletteTarget>, palette: Criteria['palette']) => void) | null>(null)
  useEffect(() => {
    applyGamePalette.current = (target, palette) => {
      if (target !== paletteTarget) return
      changeStyle('palette', { palette })
      setStyleFrom({ kind: 'game' })
      setPickingPaletteFor(null)
    }
  })
  useEffect(() => {
    if (!paletteTarget) return
    let alive = true
    let latest = 0
    const off = window.wb.onChanged((event) => {
      if (event.gameId !== gameId || event.scope !== 'settings') return
      const read = ++latest
      void window.wb.getSettings(gameId).then(({ settings, paletteSwatches }) => {
        if (!alive || read !== latest || settings.palette === null || paletteSwatches.length < 2 || paletteSwatches.length > 64) return
        applyGamePalette.current?.(paletteTarget, { file: settings.palette, colors: paletteSwatches })
      }, (e: unknown) => { if (alive && read === latest) setProblems([errorText(e)]) })
    })
    return () => { alive = false; off() }
  }, [gameId, paletteTarget])
  /** 자세히 정하기 changed the game's view or tile size: new assets start with them (main snapshots them too). */
  const changeGame = (view: CameraView, tileSize: number): void => {
    gameNow.current = { view, tileSize }
    setMap((map) => ({ ...map, view, tileSize }))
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
      const start = setupOf(setup ? { ...map, ...setup } : map, entry.description)
      const created = alternative
        ? await window.wb.makerCreateAlternative(gameId, alternative, entry.char, start, { styleRef })
        : await window.wb.makerCreate(gameId, entry.char, start, { styleRef })
      if (!created.ok) return { problems: problemsOf(created), view: null }
      memory.created.add(entry.char)
    } else {
      const setup = view.job.started || !(changed('setup') || changed('description')) ? null : setupOf(map, entry.description)
      if (setup !== null) {
        const saved = await window.wb.makerSaveSetup(gameId, view.char, setup)
        if (!saved.ok) return { problems: problemsOf(saved), view }
      }
      if (!view.job.started && changed('options') && (view.spec.styleRef ?? null) !== styleRef) {
        const saved = await window.wb.makerSaveOptions(gameId, view.char, { styleRef })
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
    const palette = { file: style.palette.file, colors: style.palette.colors }
    const criteria: CriteriaPatch = { ...(changed('description') ? { description: entry.description } : {}),
      ...(restyled ? { artStyle: style.artStyle, artStyleOverrides: {} } : {}), ...(changed('palette') ? { palette } : {}),
      ...(OUTLINED && changed('outline') ? { outline: style.outline } : {}) }
    const saved = await window.wb.makerSaveCriteria(gameId, entry.char, criteria)
    if (!saved.ok) return { problems: problemsOf(saved), view }
    if (!batch) {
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
      const failed = sent.auto?.state === 'failed' ? `요청 저장됨 · 실행 실패 · ${sent.auto.message}` : null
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

  /** 요청문 보기: the request is built from a saved 기준, so the asset is saved as a draft first (작성 중). */
  const showRequests = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    try {
      const waited = await detailProblem()
      if (waited !== null) { setProblems([waited]); return }
      const first = made === null
      const prepared = await makeOne({ char, title: title.trim(), description: description.trim() }, made)
      if (prepared.view !== null) setMade(prepared.view)
      // W66 A4-4: the button said it saves; once saved, say what that changed.
      if (first && prepared.view !== null) setSavedNotice('초안 저장됨 · 파일 ID 고정')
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

  const applyPalette = async (pick: () => Promise<PalettePickResult | null>): Promise<void> => {
    setPaletteBusy(true)
    setFileNote(null)
    try {
      const picked = await pick()
      if (picked === null) return
      if (!picked.ok) { setFileNote(picked.message); return }
      changeStyle('palette', { palette: { file: picked.file, colors: picked.colors } })
      setFileNote(`${picked.copied ? `게임 폴더 밖 파일이라 ${picked.file}로 복사했습니다. ` : ''}${picked.colors.length}색을 읽어 팔레트 색에 넣었습니다.`)
      setStyleFrom(undefined)
    } catch (e) {
      setFileNote(errorText(e))
    } finally {
      setPaletteBusy(false)
    }
  }

  const sizeProblem = mapSizeProblem(map)
  const shapeProblem = !mapValid ? '가로·세로 8–128칸 필요' : null
  const requestSetupProblem = (): string | null => {
    if (!assetsLoaded) return '재료 목록 확인 필요'
    const available = mapAssetChoices(mapAssets, map)
    const missing = MAP_ASSET_FIELDS.flatMap(({ key }) =>
      (map[key] ?? []).filter((name) => !available[key].some((asset) => asset.name === name)))
    return missing.length ? `${missing.join(', ')}을 다시 완성하거나 선택을 해제하세요.` : null
  }
  const materialsProblem = requestSetupProblem()
  const setupProblem = sizeProblem ?? shapeProblem ?? materialsProblem
  const tileProblem = made === null && !tileValid
  const valid = (batch ? runnable.length > 0 && entries.every((e) => !('problem' in e.parsed) && e.suggestion === null) : ASSET_NAME.test(char) && !singleTaken && !sameName && description.trim() !== '') && (assetIds !== null || made !== null) && setupProblem === null && !tileProblem
  const badName = !batch && char !== '' && !ASSET_NAME.test(char)
  /** A draft needs a usable name (and the game's tile size for the tiled kinds), not a description. */
  const draftable = !batch && ASSET_NAME.test(char) && !singleTaken && !sameName && (assetIds !== null || made !== null) && sizeProblem === null && shapeProblem === null && !tileProblem
  const nameReason = char === '' ? '이름 필요' : badName ? '파일 ID 형식 확인' : singleTaken ? '이미 쓰는 파일 ID' : sameName ? '같은 방 이름' : null
  const draftReason = nameReason ?? (assetIds === null && made === null ? '파일 ID 확인 중' : sizeProblem ?? shapeProblem ?? (tileProblem ? '한 칸 크기 8–64px 필요' : null))
  const ready = valid && style.palette.colors.length >= 2 && style.palette.colors.length <= 64 && !frozen
  const locked = made !== null
  const styleLabel = ART_STYLES.find((s) => s.id === style.artStyle)?.label ?? '그림체 지정 안 함'
  const paletteFile = style.palette.file
  const paletteName = (styleFrom?.kind === 'game' || paletteFile === 'palettes/game.gpl') ? '게임 팔레트' : '팔레트'
  const paletteMissing = style.palette.colors.length < 2
  const paletteProblem = paletteMissing ? '팔레트 없음' : style.palette.colors.length > 64 ? '64색 이하 필요' : null
  const paletteLabel = `${paletteName} ${style.palette.colors.length}색`
  const outlineLabel = OUTLINED ? OUTLINES.find((o) => o.id === style.outline)?.label : undefined
  const openSettings = (field: string, editor?: StyleEditor): void => {
    if (field !== 'kind-settings') setSettingsOpen(true)
    if (editor !== undefined) setEditing(editor)
    requestAnimationFrame(() => document.getElementById(`${id}-${field}`)?.focus({ preventScroll: true }))
  }

  const roomSettings = <fieldset id={`${id}-kind-settings`} tabIndex={-1} className="mk-fieldset" disabled={frozen || !assetsLoaded}>
    <RoomSettings map={map} update={update} mapAssets={mapAssets} />
  </fieldset>
  const descriptionField = <label className="na-field"><span className="na-label">어떤 방인가요?</span>
    <textarea className="input" aria-label="설명" aria-invalid={!description.trim()} aria-describedby={`${id}-description-state`} rows={3} disabled={frozen} maxLength={2000} value={description} placeholder={screen.criteria.placeholder} onChange={(e) => { setDescription(e.target.value); saveCriteriaField('description', { description: e.target.value }) }} />
    {fieldError('description', '설명을')}
    <span id={`${id}-description-state`} className="caption" style={{ minHeight: '1lh' }}>{!description.trim() ? '설명 필요' : made?.locked ? '편집 잠김' : ''}</span>
  </label>
  // A draft is an asset already: it can be renamed, opened in Aseprite or deleted here (에셋 관리), as on its page.
  const manage = useMakerActions({ gameId, view: made, beforeAction: () => Promise.resolve(), onDeleted: onBack, onRenamed: async () => {
    const view = await window.wb.makerGet(gameId, made?.char ?? char)
    if (view !== null) adopt(view)
  } })
  const help = useMemo<ScreenHelp>(() => ({ topic: 'make', items: [...newAssetHelp(batch, autoContinue),
    '쓸 타일셋과 소품: 같은 크기와 시점으로 완성한 에셋입니다. 안 골라도 됩니다.',
    '그림과 배치 초안을 만듭니다. 배치 초안을 확정하면 방 편집기에서 캐릭터, 출입구, 소품을 놓습니다.'] }), [batch, autoContinue])
  useScreenHelp(help)
  const blocker = busy ? null : assetIds === null && made === null ? '파일 ID 확인 중'
    : batch && runnable.length === 0 ? '이름과 설명 필요'
    : batch && entries.some((e) => 'problem' in e.parsed || e.suggestion !== null) ? '목록 확인 필요'
    : materialsProblem ?? (tileProblem ? '한 칸 크기 8–64px 필요' : null)
  // 자세히 정하기 opens in the side panel (SideSlotHost), over 진행 순서 while it is open (2026-11-25).
  return <SideSlotHost><main className="new-asset review-screen" aria-label="새 방 만들기">
    <ScreenHeader back={{ label: backLabel, onClick: () => leave(onBack) }} title={locked ? `${made.displayName ?? made.char} · 이어서 만들기` : '새 방 만들기'} meta={screen.label}
      status={busy ? { word: '시작하는 중' } : blocker !== null ? { word: blocker } : null}
      actions={<>{!batch && <Button variant="text" disabled={busy || !valid} onClick={() => void showRequests()}>{locked ? '요청문 보기' : '요청문 보기 · 작성 중으로 저장'}</Button>}</>}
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
        {!alternative && !locked && <button id={`${id}-batch`} type="button" className="na-link" aria-pressed={batch} disabled={busy} onClick={() => { focusBatchInput.current = true; setBatch((b) => !b) }}>
            {batch ? '하나만 만들기' : '여러 개 한꺼번에 만들기'}
          </button>}
        {!batch && <div className="na-row">
          <div className="na-field"><label className="na-label" htmlFor={`${id}-name`}>보이는 이름</label>
            <input id={`${id}-name`} className="input" value={title} aria-invalid={char === '' || sameName !== null} aria-describedby={`${id}-name-state`} placeholder="숲 속 쉼터" disabled={busy} onChange={(e) => setTitle(e.target.value)} />
            <span id={`${id}-name-state`} className="caption" style={{ minHeight: '1lh' }}>{char === '' && '이름 필요'}{sameName && <>같은 방 이름 · 「{sameName}」 <button type="button" className="na-link" disabled={busy} onClick={() => setTitle(sameName)}>이 이름 쓰기</button></>}</span>
          </div>
          <div className="na-field">
            <label className="na-label" htmlFor={`${id}-file-id`}>파일 ID</label>
            <input id={`${id}-file-id`} className="input mono" value={char} disabled={busy || locked} placeholder="forest_room" autoComplete="off" spellCheck={false}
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
            placeholder={'숲 속 쉼터: 가운데 모닥불이 있는 방\narchive (서고): 벽마다 책장이 있는 방'} />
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
          <button type="button" className="na-link" onClick={() => openSettings('kind-settings')}>{map.tileSize}px</button>
          {paletteMissing && onPickPalette
            ? <Button aria-describedby={`${id}-palette-state`} onClick={chooseGamePalette}>팔레트 고르기</Button>
            : <button type="button" className="na-link" aria-describedby={paletteProblem ? `${id}-palette-state` : undefined} title={paletteFile ?? undefined} onClick={() => openSettings('style-settings', 'palette')}>{paletteLabel} · 바꾸기</button>}
          <span className="caption" id={`${id}-palette-state`}>{paletteProblem}</span>
          {outlineLabel && <button type="button" className="na-link" onClick={() => openSettings('style-settings', 'outline')}>{outlineLabel}</button>}
          {style.artStyle !== null && <button type="button" className="na-link" onClick={() => openSettings('style-settings', 'style')}>{styleLabel}</button>}
          {styleRef !== null && <button type="button" className="na-link" onClick={() => openSettings('style-reference')}>그림체 참고 있음</button>}
          {batch && <button type="button" className="na-link" onClick={() => openSettings('batch')}>여러 개 만들기</button>}
        </div>
        {fieldError('setup', '종류별 설정을')}
        {roomSettings}
        <Button className="na-settings-toggle" aria-expanded={settingsOpen} aria-controls={`${id}-settings`}
          onClick={() => setSettingsOpen((current) => !current)}>세부 설정</Button>
      </div>

      <div id={`${id}-settings`} className="na-settings" hidden={!settingsOpen}>
      <div className="na-column">
        <div id={`${id}-style-settings`} tabIndex={-1} className="na-field" role="group" aria-label="그림체와 색">
          <span className="na-label">그림체와 색</span>
          <div className="na-style">
            <button type="button" className="na-choice" aria-expanded={editing === 'style'} onClick={() => setEditing(editing === 'style' ? null : 'style')}>{styleLabel} · 바꾸기</button>
            {paletteMissing && onPickPalette && <Button onClick={chooseGamePalette}>팔레트 고르기</Button>}
            <button type="button" className="na-choice" title={paletteFile ?? undefined} aria-expanded={editing === 'palette'} onClick={() => setEditing(editing === 'palette' ? null : 'palette')}>{paletteMissing ? '제작 팔레트 정하기' : `${paletteLabel} · 바꾸기`}</button>
            {OUTLINED && <button type="button" className="na-choice" aria-expanded={editing === 'outline'} onClick={() => setEditing(editing === 'outline' ? null : 'outline')}>{OUTLINES.find((o) => o.id === style.outline)?.label} · 바꾸기</button>}
          </div>
          {paletteProblem && <span className="caption">{paletteProblem}</span>}
          {fileNote && <span role="status" className="caption">{fileNote}</span>}
          {!OUTLINED && <span className="caption">외곽선 없음</span>}
          {editing === 'style' && <div className="na-style-edit"><label>그림체 <select className="input" disabled={frozen} value={style.artStyle ?? ''} onChange={(e) => changeStyle('style', { artStyle: ART_STYLES.find((a) => a.id === e.target.value)?.id ?? null })}>
            <option value="">그림체 지정 안 함</option>{ART_STYLES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select></label>
            <details><summary>그림 AI에게 보낼 문장</summary><p>{artStylePrompt(style.artStyle) ?? '그림체 문장을 따로 넣지 않습니다.'}</p></details></div>}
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
          {styleFrom != null && <span className="caption">{defaultsHint(styleFrom)}</span>}
        </div>
        <div id={`${id}-style-reference`} tabIndex={-1} className="na-field"><label className="na-label" htmlFor={`${id}-style-ref`}>그림체 참고 (선택)</label>
          <Dropdown id={`${id}-style-ref`} aria-label="그림체 참고" value={styleRef ?? ''} disabled={busy || made?.job.started === true}
            onChange={(value) => { edited.fields.add('options'); setStyleRef(value || null) }}
            options={[
              { value: '', label: '없음' },
              ...(styleRef !== null && !styleRefs.some((r) => r.name === styleRef) ? [{ value: styleRef, label: `${styleRef} (찾을 수 없음)` }] : []),
              ...styleRefs.map((r) => ({ value: r.name, label: r.title, detail: ASSET_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind }))
            ]} />
        </div>
        <div className="na-links">
          {!batch && <DetailSettings gameId={gameId} view={made} saves={detailSaves} onGame={changeGame} onTileValid={setTileValid} onSaved={async () => {
            const view = await window.wb.makerGet(gameId, made?.char ?? char)
            if (view !== null) setMade(view)
          }} onPrepare={draftable && !busy ? () => void prepareDraft() : null}
            prepareReason={busy ? null : draftReason} />}
          {!alternative && locked && <span className="caption">여러 개 한꺼번에 만들기는 작성 중으로 저장하기 전에만 됩니다. 게임 지도에서 새로 시작하세요.</span>}
        </div>
      </div>

      <div className="na-column">
        {!batch && (draft === null || made !== null) && <details className="na-field" open={made?.roomDoodle !== undefined}>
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
          {!mapValid && <p className="caption">방 크기 확인 필요</p>}
          {doodleChange !== undefined && <Button disabled={frozen || !draftable || made?.job.started === true}
            onClick={() => void prepareDraft()}>낙서 저장</Button>}
        </details>}
      </div>
      </div>
    </section>

    <SidePanel label="진행 순서">
      <section className="review-section">
        <h2 className="side-panel-title">진행 순서</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-2)' }}>
          {stages.map((stage) => <li key={stage.id}>{stage.label}</li>)}
        </ul>
      </section>
      {savedNotice && <p role="status" className="caption">{savedNotice}</p>}
      {problems.length > 0 && <div role="alert" className="na-problems">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
      {/* One line per asset is in the form under its input (one scrolling place, U2 review); here only how many. */}
      {outcomes.length > 0 && <p role="status" className="review-row"><span>한꺼번에 만든 결과</span><b>저장 {outcomes.filter((o) => o.ok).length} · 실패 {outcomes.filter((o) => !o.ok).length}</b></p>}
    </SidePanel>
    </div>
    {/* On the left, over the form: 진행 순서 and 만들기 시작 stay usable beside it. */}
    {preview && made && <FloatingPanel id="new-asset-request" title="에이전트에게 보낼 요청문" onClose={() => setPreview(false)}
      size={{ x: 24, y: 52, width: Math.min(760, window.innerWidth - 48), height: window.innerHeight - 64 }}>
      <section className="na-preview" aria-label="요청문">
        <div className="panel-head"><h2 className="h-card">{made.job.sent ? '요청문' : '요청문 · 저장 전'}</h2><Button onClick={() => setPreview(false)}>요청문 닫기</Button></div>
        <RequestPreview gameId={gameId} view={made} />
      </section>
    </FloatingPanel>}
  </main></SideSlotHost>
}
