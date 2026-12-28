import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { FIGHTER_DEFAULTS, SKILL_KEYS, type CharacterSettings } from '../../../shared/characterSettings'
import { SMALL_FONT } from '../../../shared/gameFonts'
import { AUTO_COUNTERS, DEFAULT_END_TEXT, SCREEN_PIECES, screenAnchor, screenPosition, withCounterHidden, withEndText, type GameScreen, type ScreenPiece } from '../../../shared/gameScreen'
import type { GameMap, GameMapRoom } from '../../../shared/maker/gameMap'
import type { Point } from '../../../shared/maker/projection'
import { fontTimes, MAX_FONT_TIMES, needsUiFit, slotTakes, UI_SLOTS, uiSlots, type TextRole, type UiPart, type UiSet, type UiSlot, type UiUse } from '../../../shared/screenUi'
import { PlayAddonUpdate } from '../../gym/PlayAddonUpdate'
import { errorText } from '../../input'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { ScreenHeader } from '../../ui/ScreenHeader'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { useSkills } from '../character/useCharacterGame'
import { useRoomsPlay } from '../maker/useRoomsPlay'
import { useAssetOverview } from './AssetsHome'
import { roomsOf } from './RoomList'
import { ScreenLook, setName, UiPiece, useGameFonts, useUiChoices } from './screenLook'
import { menuPlace, ScreenMenu } from './ScreenMenu'
import { StartTools } from './StartTools'
import { ScreenLookTray } from './ScreenLookTray'
import { Bubble, bubblePlace, EndScreen, endPlace, hudUnits, talkPlace, TalkScreen, type Box } from './screenViews'
import './GameScreenEditor.css'

const LABELS = { health: '체력', boss: '보스 막대', coin: '돈', key: '열쇠', ammo: '탄약', minimap: '미니맵', damageNumbers: '피해 숫자' }
const STYLES = { hearts: '하트', bar: '막대', number: '숫자' } as const
const ICONS = { health: '♥', boss: '', coin: '●', key: '⚿', ammo: '▮', minimap: '▪', damageNumbers: '−3' }
// In HUD pixels. Matches MAX_ROOM_SIZE in screen_minimap.gd.
const MAX_ROOM_SIZE: Point = [24, 16]
type Positional = Exclude<ScreenPiece, 'damageNumbers'>
type Drag = { key: ScreenPiece; mode: 'place' | 'move' | 'width' | 'height'; start: Point; origin: Point; changed: boolean }
type IconOption = { path: string; title: string }
type View = 'start' | 'play' | 'pause' | 'talk' | 'end'
type Zone = { slot: UiSlot; box: Box }
type PartDrag = { part: UiPart; start: Point; zones?: Zone[]; slot?: UiSlot }
const ROLE_LABELS: Record<TextRole, string> = { text: '작은 글자', damage: '피해 숫자', talk: '대사 글자', end: '끝 글자' }
const viewOf = (slot: UiSlot): View => slot === 'talk' || slot === 'bubble' ? 'talk' : slot === 'pointer' ? 'pause' : slot === 'end' || slot === 'again' ? 'end' : 'play'
const isIconPiece = (key: ScreenPiece): key is 'health' | 'coin' | 'key' | 'ammo' => key === 'health' || key === 'coin' || key === 'key' || key === 'ammo'
// Where the game shows it until it is placed: DEFAULT_AMMO in screen_hud.gd.
const DEFAULT_AMMO = { at: { right: 8, bottom: 8 } }
const AMMO_WORDS = '4 / 24'

function addPiece(layout: GameScreen, key: ScreenPiece, screen: Point): GameScreen {
  if ((key === 'health' || key === 'ammo' || key === 'boss') && layout.hidden?.[key]) layout = withCounterHidden(layout, key, false)
  if (layout[key]) return layout
  switch (key) {
    case 'health': return { ...layout, health: { at: { left: 8, top: 8 }, style: 'hearts' } }
    case 'boss': return { ...layout, boss: { at: { left: Math.max(0, Math.round((screen[0] - 200) / 2)), top: 8 }, width: 200 } }
    case 'coin': return { ...layout, coin: { at: { right: 8, top: 30 } } }
    case 'key': return { ...layout, key: { at: { right: 8, top: 50 } } }
    case 'ammo': return { ...layout, ammo: DEFAULT_AMMO }
    case 'minimap': return { ...layout, minimap: { at: { right: 8, bottom: 8 }, width: 84 } }
    case 'damageNumbers': return { ...layout, damageNumbers: true }
  }
}

function withUi(layout: GameScreen, slot: UiSlot, use: UiUse | undefined): GameScreen {
  const { ui, ...rest } = layout
  const next = { ...ui, [slot]: use }
  if (!use) delete next[slot]
  return Object.keys(next).length ? { ...rest, ui: next } : rest
}

/** A part put where it was dropped: the piece it belongs to is placed too, and health becomes a bar. */
function putPart(layout: GameScreen, slot: UiSlot, use: UiUse, screen: Point): GameScreen {
  if (slot === 'heart') {
    const placed = addPiece(layout, 'health', screen)
    const { at, image } = placed.health!
    return withUi({ ...placed, health: { at, style: 'hearts', ...(image && { image }) } }, slot, use)
  }
  const next = withUi(slot === 'health' || slot === 'boss' || slot === 'minimap' ? addPiece(layout, slot, screen) : layout, slot, use)
  return slot === 'health' && next.health && next.health.style !== 'bar' ? { ...next, health: { ...next.health, style: 'bar', width: 80 } } : next
}

function pieceSize(look: ScreenLook, key: Positional, screen: Point, maxHp: number): Point {
  const { layout } = look
  const piece = layout[key]
  if (!piece) return [0, 0]
  const words = (text: string) => look.width(text, look.px('text', 11))
  if (key === 'minimap' && layout.minimap) {
    const width = Math.min(layout.minimap.width, screen[0])
    return [width, Math.min(screen[1], Math.round(width * 0.62))]
  }
  if (key === 'boss' && layout.boss) return [Math.min(layout.boss.width, screen[0]), look.bossTitle + look.barHeight('boss', 10) + 1]
  if (key === 'health' && layout.health) {
    if (layout.health.style === 'bar') return [Math.min(layout.health.width ?? 80, screen[0]), look.barHeight('health', 14)]
    const hp = layout.health
    if (hp.style === 'hearts' && maxHp <= 12) return [maxHp * 18 - 4, 14]
    return [words(`${maxHp}/${maxHp}`) + (hp.image || hp.style === 'hearts' ? 18 : 0), look.row]
  }
  if (key === 'ammo') return [18 + words(AMMO_WORDS), look.row]
  return [look.font ? 18 + words('7') : 25, look.row]
}

const controlsPx = (look: ScreenLook, screen: Point, pixel: boolean): number => look.font ? look.px('text', 11) * hudUnits(screen, pixel) : pixel ? 11 : 16

function controlsTop(look: ScreenLook, screen: Point, words: string, pixel: boolean, maxHp: number, align: boolean): number {
  const { layout } = look
  const base = align ? 8 : pixel ? 26 : 24
  const font = controlsPx(look, screen, pixel)
  const long = look.width(words, font)
  const width = Math.min(long, screen[0] - 16)
  const height = (look.font ? look.height(font) : Math.ceil(font * 1.25)) * Math.ceil(long / Math.max(1, width))
  const boxes = SCREEN_PIECES.flatMap(key => {
    if (key === 'damageNumbers' || !layout[key]) return []
    const [w, h] = pieceSize(look, key, screen, maxHp)
    const [x, y] = screenPosition(layout[key].at, screen, [w, h])
    return [{ x, y, w, h }]
  })
  // Same candidates and clearance as screen_layout.gd.
  const rows = [base, ...boxes.map(({ y, h }) => Math.max(base + 4, y + h + 2)).sort((a, b) => a - b)]
  return rows.find(top => top + height <= screen[1] && boxes.every(({ x, y, w, h }) =>
    8 + width <= x - 2 || 8 >= x + w + 2 || top + height <= y - 2 || top >= y + h + 2)) ?? base
}

/** How many texts do not fit: the keys line, the end line, and pieces that leave the screen or lie over one another. */
function misfits(look: ScreenLook, screen: Point, controls: string, pixel: boolean, maxHp: number): number {
  const boxes = SCREEN_PIECES.flatMap(key => {
    const piece = key === 'damageNumbers' ? undefined : look.layout[key]
    if (key === 'damageNumbers' || !piece) return []
    const size = pieceSize(look, key, screen, maxHp)
    const [x, y] = screenPosition(piece.at, screen, size)
    return [{ x, y, right: x + size[0], bottom: y + size[1] }]
  })
  const over = boxes.filter((box, index) => box.right > screen[0] || box.bottom > screen[1] ||
    boxes.slice(0, index).some(other => box.x < other.right && other.x < box.right && box.y < other.bottom && other.y < box.bottom))
  return over.length + Number(look.width(controls, controlsPx(look, screen, pixel)) > screen[0] - 16) +
    Number(endPlace(look, look.layout.end?.text ?? DEFAULT_END_TEXT, screen, pixel).shrunk)
}

function MiniMap({ map, current, size, edge }: { map: GameMap; current?: string; size: Point; edge: number }) {
  const rooms = map.rooms.filter(room => room.inGame || room.layout).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  if (!rooms.length) return null
  const placed = rooms.filter(room => map.positions[room.name])
  const top = placed.length ? Math.min(...placed.map(room => map.positions[room.name][1])) : 0
  let next = placed.length ? 24 + Math.max(...placed.map(room => map.positions[room.name][0] + room.size[0])) : 0
  const tiles = rooms.map(room => {
    const at: Point = map.positions[room.name] ?? [next, top]
    if (!map.positions[room.name]) next += room.size[0] + 24
    return { room, at }
  })
  const left = Math.min(...tiles.map(({ at }) => at[0]))
  const width = Math.max(...tiles.map(({ at, room }) => at[0] + room.size[0])) - left
  const height = Math.max(...tiles.map(({ at, room }) => at[1] + room.size[1])) - top
  const padding = edge ? Math.min(edge + 1, size[0] / 3, size[1] / 3) : Math.min(4, size[0] / 4, size[1] / 4)
  const scale = Math.min((size[0] - padding * 2) / width, (size[1] - padding * 2) / height,
    MAX_ROOM_SIZE[0] / Math.max(...rooms.map(room => room.size[0])), MAX_ROOM_SIZE[1] / Math.max(...rooms.map(room => room.size[1])))
  const boxes = tiles.map(({ room, at }) => {
    const w = Math.max(1, room.size[0] * scale), h = Math.max(1, room.size[1] * scale)
    const x = (at[0] - left) * scale + (size[0] - width * scale) / 2
    const y = (at[1] - top) * scale + (size[1] - height * scale) / 2
    return { room, x, y, w, h }
  })
  const byName = new Map(boxes.map(box => [box.room.name, box]))
  return <span className={`gs-minimap${edge ? ' drawn' : ''}`}>
    {boxes.flatMap(({ room, x, y, w, h }) => [...new Set(room.layout?.doors.flatMap(door => door.links.map(link => link.room)))].map(name => {
      const target = byName.get(name)
      if (!target || name === room.name) return null
      const dx = target.x + target.w / 2 - (x + w / 2), dy = target.y + target.h / 2 - (y + h / 2)
      return <i key={JSON.stringify([room.name, name])} style={{ left: x + w / 2, top: y + h / 2, width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(dy, dx)}rad)` }} />
    }))}
    {boxes.map(({ room, x, y, w, h }) => <b key={room.name} className={room.name === current ? 'current' : ''} style={{ left: x, top: y, width: w, height: h }} />)}
  </span>
}

function roomPicture(room: GameMapRoom, screen: Point, pixel: boolean, units: number) {
  const { at, size } = room.picture!
  // As camera_zoom in pixel_screen.gd.
  const zoom = !(pixel && screen[0] >= 960 && screen[1] >= 540) && room.view !== 'top-down' && room.size.every((size, axis) => size * 2 <= screen[axis]) ? 2 : 1
  const hero = room.layout?.heroes[0]?.at
  const center = room.size.map((length, axis) => {
    const half = screen[axis] / (2 * zoom), over = length - half * 2
    // As _side_bounds in room_preview.gd.
    if (room.view === 'side' && room.layout && over > 0 && over < room.size[1] / room.layout.pass.length) return axis ? length - half : Math.floor(over / 2) + half
    return hero && length > half * 2 ? Math.max(half, Math.min(length - half, hero[axis])) : length / 2
  })
  return {
    imageRendering: room.picture?.display ? 'auto' as const : undefined,
    left: (screen[0] / 2 + (at[0] - center[0]) * zoom) / units, top: (screen[1] / 2 + (at[1] - center[1]) * zoom) / units,
    width: size[0] * zoom / units, height: size[1] * zoom / units
  }
}

export function GameScreenEditor({ gameId, initialUi, onBack, onOpen }: {
  initialUi?: UiSet['aixel']
  gameId: string; onBack: () => void; onOpen: (room: { name: string; registered: boolean; draft?: boolean }) => void
}) {
  const { overview } = useAssetOverview(gameId)
  const [map, setMap] = useState<GameMap | null>(null)
  const [layout, setLayout] = useState<GameScreen | null>(null)
  const [roomId, setRoomId] = useState('')
  const [picture, setPicture] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [icons, setIcons] = useState<IconOption[]>([])
  const [images, setImages] = useState<Record<string, string | null>>({})
  const [iconPicker, setIconPicker] = useState(false)
  const [roomPicker, setRoomPicker] = useState(false)
  const [selected, setSelected] = useState<ScreenPiece | null>(null)
  const [live, setLive] = useState<GameScreen | null>(null)
  const [moving, setMoving] = useState<ScreenPiece | null>(null)
  const [snapped, setSnapped] = useState(false)
  const [saving, setSaving] = useState(false)
  const saveTask = useRef<Promise<boolean> | null>(null)
  const pressedStep = useRef<'past' | 'future' | null>(null)
  const [history, setHistory] = useState<{ past: GameScreen[]; future: GameScreen[] }>({ past: [], future: [] })
  const [gameTitle, setGameTitle] = useState('게임 제목')
  const [menuSettings, setMenuSettings] = useState(false)
  const [view, setView] = useState<View>('play')
  /** The text of the talk box or the end screen that was pressed. */
  const [textRole, setTextRole] = useState<'talk' | 'end' | null>(null)
  const [dropping, setDropping] = useState<{ part: UiPart; zones: Zone[]; slot?: UiSlot; at: Point } | null>(null)
  const partDrag = useRef<PartDrag | null>(null)
  const [choices, reloadChoices] = useUiChoices(gameId)
  const [setKey, setSetKey] = useState<string | UiSet['aixel']>(initialUi)
  const fontsReady = useGameFonts()
  const [tick, setTick] = useState(0)
  const [scale, setScale] = useState(1)
  const [pixel, setPixel] = useState(true)
  const [fit, setFit] = useState<{ path: string; enabled: boolean; hudSize?: number; hideControls?: boolean }>()
  const [heroSettings, setHeroSettings] = useState<{ asset: string; settings: CharacterSettings }>()
  const { plays } = useSkills(gameId)
  const { data: arms } = useWorkbenchQuery((wb) => wb.weaponArms(gameId), [gameId], { gameId, scopes: ['characterSettings'] })
  const countsShots = Object.values(arms?.weapons ?? {}).some(({ magazine }) => magazine !== undefined)
  const frame = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const draft = useRef<GameScreen | null>(null)
  const writing = useRef(false)
  const own: Point = map?.screen ?? [480, 270]
  const previewRoom = view === 'start' ? map?.start?.room ?? roomId : roomId
  const room = map?.rooms.find(room => room.name === previewRoom)
  const current = live ?? layout
  const start = current?.start ?? { title: gameTitle, disabled: true as const }
  const shown = current?.hidden ? { ...current } : current
  if (shown?.hidden) {
    for (const key of AUTO_COUNTERS) if (key !== 'collection' && shown.hidden[key]) delete shown[key]
  }
  const danger = shown?.hidden?.health ? map?.rooms.filter(({ layout }) => layout?.hasEnemies || layout?.pass.some(row => row.includes('!'))) : undefined
  const look = new ScreenLook(shown && fontsReady ? shown : { ...shown, version: 1, font: undefined }, choices)
  const smoothUi = uiSlots.some(slot => look.used(slot)?.set.display === 'smooth')
  const uiFit = uiSlots.some(slot => { const used = look.used(slot); return used && needsUiFit(used.set.parts, used.part) })
  const usedSets = Object.values(layout?.ui ?? {}).map(use => use.set)
  const uiSet = choices.sets.find(({ key, aixel }) => typeof setKey === 'string' ? key === setKey
    : setKey && aixel?.assetId === setKey.assetId && aixel.exportVersion === setKey.exportVersion)
    ?? choices.sets.find(set => usedSets.includes(setName(set))) ?? choices.sets[0]
  // As world_ui_units in pixel_screen.gd. Menus and the end screen have their own scale.
  const normal = Math.max(1, Math.round(own[1] / 270))
  const size = fit?.hudSize ?? (fit?.enabled ? 2 : 1)
  const units = view === 'play' || view === 'talk'
    ? pixel ? (size === 1 ? 1 : normal + Number(size === 3)) : hudUnits(own, pixel)
    : 1
  const screen: Point = [own[0] / units, own[1] / units]
  const asset = room?.layout?.heroes[0]?.asset ?? map?.rooms.find(entry => entry.name === map.start?.room)?.layout?.heroes[0]?.asset
  const settings = heroSettings?.asset === asset ? heroSettings?.settings : undefined
  const maxHp = settings?.hp ?? FIGHTER_DEFAULTS.hp.player
  const ownSkills = plays?.skills.flatMap(({ skill }) =>
    skill?.version === 2 && skill.character === asset && skill.combat ? [skill] : []) ?? []
  const controls = [
    !asset ? '' : room?.view === 'side' ? '← → 이동 · Space 점프' : '↑ ↓ ← → 이동',
    ...(settings?.keys ? SKILL_KEYS.flatMap(key => {
      const skill = ownSkills.find(entry => entry.id === settings.keys?.[key])
      return skill ? [`${key} ${skill.name}`] : []
    }) : ownSkills.some(skill => skill.combat?.delivery?.kind !== 'dash' || skill.hitboxes?.length) ? ['Z 공격'] : []),
    room?.layout?.doors.some(door => door.opens === 'switch') ? '스위치 앞에서 ↑ 또는 Z' : '',
    fit?.hideControls && asset ? 'F1 도움' : ''
  ].filter(Boolean).join(' · ')
  const tooBig = !!look.font && look.font.id !== SMALL_FONT &&
    misfits(look, screen, controls, pixel, maxHp) > misfits(new ScreenLook({ ...look.layout, font: { id: SMALL_FONT } }, choices), screen, controls, pixel, maxHp)

  useEffect(() => {
    let active = true
    const load = () => { void window.wb.getSettings(gameId).then(settings => {
      if (!active) return
      setFit(settings.pixelScreen === 'enabled' ? { path: settings.path, enabled: !!settings.smoothScreen, hudSize: settings.hudSize, hideControls: settings.hideControls } : undefined)
      setPixel(settings.pixelScreen === 'available' || settings.pixelScreen === 'enabled')
    }, () => {}) }
    load()
    const off = window.wb.onChanged(event => { if (event.gameId === gameId && event.scope === 'settings') load() })
    return () => { active = false; off() }
  }, [gameId])

  useEffect(() => {
    if (!asset) return
    let active = true
    const load = () => { void window.wb.getCharacterGame(gameId, asset).then(({ settings }) => {
      if (active) setHeroSettings({ asset, settings })
    }, () => {}) }
    load()
    const off = window.wb.onChanged(event => { if (event.gameId === gameId && event.scope === 'characterSettings') load() })
    return () => { active = false; off() }
  }, [gameId, asset])

  const play = useRoomsPlay({
    gameId, start: view === 'start', blocked: view === 'start' && start.disabled ? '시작 화면 꺼짐' : undefined,
    available: !!map?.rooms.some(({ layout, inGame }) => layout || inGame), settled: savedNow,
    onRoomsChanged: () => { void window.wb.makerMap(gameId).then(setMap, reason => setProblem(errorText(reason))) },
    onOpen: name => onOpen((overview && roomsOf(overview).find(row => row.name === name)) ??
      { name, registered: !!map?.rooms.find(room => room.name === name)?.inGame }),
    onNotice: setNotice
  })
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 6000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    let active = true
    void Promise.all([window.wb.makerMap(gameId), window.wb.gameScreenLayout(gameId), window.wb.getState()]).then(([nextMap, nextLayout, state]) => {
      if (!active) return
      const game = state.games.find(item => item.id === gameId)
      const name = game?.name?.trim().replace(/[\n\r]/g, ' ')
      if (name && Array.from(name).length <= 20) setGameTitle(name)
      setMap(nextMap)
      setLayout(nextLayout)
      setRoomId(nextMap.rooms.find(room => room.name === nextMap.start?.room && room.picture)?.name ??
        nextMap.rooms.find(room => room.picture)?.name ?? nextMap.start?.room ?? nextMap.rooms[0]?.name ?? '')
    }, error => { if (active) setProblem(errorText(error)) })
    return () => { active = false }
  }, [gameId])

  useEffect(() => { reloadChoices().catch(error => setProblem(errorText(error))) }, [reloadChoices])

  useEffect(() => {
    setPicture(null)
    if (!previewRoom) return
    let active = true
    void window.wb.makerMapPicture(gameId, previewRoom).then(next => { if (active) setPicture(next) }, error => { if (active) setProblem(errorText(error)) })
    return () => { active = false }
  }, [gameId, previewRoom])

  useEffect(() => {
    const element = stage.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      const margin = view === 'start' ? 12 : 28
      setScale(Math.max(0.1, Math.min((width - 32) / screen[0], (height - margin) / screen[1], view === 'start' ? 2 : 3)))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [screen[0], screen[1], view])

  useEffect(() => {
    const timer = window.setInterval(() => setTick(tick => (tick + 1) % 12), 1100)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const sources = [layout?.start?.background, layout?.start?.logo, layout?.health?.image, layout?.coin?.image, layout?.key?.image, layout?.ammo?.image, ...icons.map(icon => icon.path)]
    const paths = [...new Set(sources)].filter((path): path is string => !!path && !Object.hasOwn(images, path))
    if (!paths.length) return
    let active = true
    void Promise.all(paths.map(async (path) => {
      const url = await window.wb.gameScreenIcon(gameId, path).catch(() => null)
      return [path, url] as const
    })).then(loaded => {
      if (active) setImages(previous => ({ ...previous, ...Object.fromEntries(loaded) }))
    })
    return () => { active = false }
  }, [gameId, layout, icons, images])

  /** `prepare` copies what the new layout uses into the game first and says the layout to keep. */
  function save(next: GameScreen, step?: 'past' | 'future', prepare?: () => Promise<GameScreen>, backgroundHash?: string): void {
    if (!layout || writing.current || JSON.stringify(next) === JSON.stringify(layout)) return
    writing.current = true
    setSaving(true)
    setLive(next)
    const write = async (): Promise<GameScreen> => {
      const kept = prepare ? await prepare() : next
      await window.wb.gameScreenSave(gameId, kept, backgroundHash)
      return kept
    }
    saveTask.current = write().then((kept) => {
      setLayout(kept)
      if (step && kept.ui !== layout.ui) setSetKey(undefined)
      setProblem('')
      setHistory(({ past, future }) => {
        if (step === 'past') return { past: past.slice(0, -1), future: [...future, layout] }
        if (step === 'future') return { past: [...past, layout], future: future.slice(0, -1) }
        return { past: [...past.slice(-59), layout], future: [] }
      })
      if (selected && !next[selected]) { setSelected(null); setIconPicker(false) }
      return true
    }, error => {
      setProblem(errorText(error))
      pressedStep.current = null
      return false
    })
      .finally(() => { setSaving(false); setLive(null) })
  }

  /** Saves a layout that uses a UI set or a font, which is copied into the game when it is not there yet. */
  function dress(change: (set: string) => GameScreen, set?: UiSet, font?: string): void {
    save(change(set ? setName(set) : ''), undefined, async () => {
      const name = set ? await window.wb.gameScreenUiInstall(gameId, set.key) : ''
      if (font) await window.wb.gameScreenFontInstall(gameId, font)
      const next = change(name)
      if (set && set.folder === null) {
        await reloadChoices()
        setSetKey(`game:${name}`)
        setLive(next)
      }
      return next
    })
  }

  async function enableFit(): Promise<void> {
    if (!fit || saving) return
    setSaving(true)
    try {
      await window.wb.setSmoothScreen(gameId, fit.path, true)
      setFit({ ...fit, enabled: true })
      if (view !== 'talk') show('play')
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  /** Every place that takes a part of the set gets it. With a font, the health is placed as a bar when nothing was. */
  function dressAll(set: UiSet, font?: string): void {
    if (!layout) return
    dress(name => {
      const next = uiSlots.reduce((made, slot) => {
        // Enemies follow a smooth bar by themselves; a dot bar stays on for them.
        if (slot === 'enemy') return made.ui?.enemy && set.parts.bar ? withUi(made, slot, set.display ? undefined : { set: name, part: 'bar' }) : made
        if (slot === 'heart' && !set.parts.heart && made.ui?.heart) return withUi(made, slot, undefined)
        const used = made.ui?.[slot]?.part
        const part = used && set.parts[used] ? used : UI_SLOTS[slot].find(entry => set.parts[entry])
        return part ? withUi(made, slot, { set: name, part }) : made
      }, layout)
      if (!font) return next
      const health = next.health ?? (!next.hidden?.health && set.parts.bar && !set.parts.heart ? { at: { left: 8, top: 8 }, style: 'bar' as const, width: 80 } : undefined)
      return { ...next, ...(health && { health }), font: { id: font } }
    }, set, font)
  }

  /** A pressed card goes to its usual places. */
  function usePart(part: UiPart): void {
    if (!layout || !uiSet) return
    dress(set => uiSlots.filter(slot => slot !== 'enemy' && UI_SLOTS[slot][0] === part).reduce((made, slot) =>
      slot === 'health' || slot === 'heart' ? putPart(made, slot, { set, part }, screen) : withUi(made, slot, { set, part }), layout), uiSet)
    const inMenu = view === 'pause' || view === 'start'
    if (inMenu && (part === 'pointer' || uiSlots.some(slot => viewOf(slot) === 'end' && UI_SLOTS[slot][0] === part))) return
    if (part === 'pointer') return show('pause')
    show(part === 'bar' || part === 'heart' || (part === 'window' && layout.minimap) ? 'play' : part === 'dialog' || part === 'bubble' ? 'talk' : 'end')
  }

  function useFont(id: string | undefined): void {
    if (!layout) return
    const { font, ...rest } = layout
    if (id === font?.id) return
    if (id) dress(() => ({ ...rest, font: { id } }), undefined, id)
    else save(rest)
  }

  function show(next: View): void {
    setView(next)
    setMenuSettings(false)
    setRoomPicker(false)
    setSelected(null)
    setTextRole(null)
    setIconPicker(false)
  }

  function zonesOf(part: UiPart, view: View): Zone[] {
    if (!layout || !uiSet) return []
    if (view === 'pause' || view === 'start') {
      const boxes = menuPlace(screen, menuSettings, !start.disabled, view === 'start' ? start : undefined)
      if (part === 'pointer') return [{ slot: 'pointer', box: boxes.pointer }]
      return uiSlots.filter(slot => viewOf(slot) === 'end' && slotTakes(slot, part) && (view === 'pause' || menuSettings || slot === 'again'))
        .map(slot => ({ slot, box: slot === 'end' ? boxes.end : boxes.again }))
    }
    return uiSlots.filter((slot): slot is Exclude<UiSlot, 'pointer' | 'enemy'> => slot !== 'pointer' && slot !== 'enemy' && viewOf(slot) === view && slotTakes(slot, part)).map(slot => {
      const after = new ScreenLook(putPart(look.layout, slot, { set: setName(uiSet), part }, screen), choices)
      if (slot === 'bubble') return { slot, box: bubblePlace(after, screen, pixel, '안녕하세요!').box }
      if (slot === 'talk') return { slot, box: talkPlace(after, screen, pixel).box }
      if (slot === 'end' || slot === 'again') return { slot, box: endPlace(after, layout.end?.text ?? DEFAULT_END_TEXT, screen, pixel)[slot === 'end' ? 'box' : 'again'] }
      const key = slot === 'heart' ? 'health' : slot
      const [width, height] = pieceSize(after, key, screen, maxHp)
      const [left, top] = screenPosition(after.layout[key]!.at, screen, [width, height])
      return { slot, box: { left, top, width, height } }
    })
  }

  function movePart(event: PointerEvent<HTMLButtonElement>): void {
    const gesture = partDrag.current
    const rect = frame.current?.getBoundingClientRect()
    if (!gesture || !rect || !layout || !uiSet) return
    const { part, start } = gesture
    if (!gesture.zones) {
      if (Math.hypot(event.clientX - start[0], event.clientY - start[1]) < 4) return
      const here = zonesOf(part, view)
      const next = here.length ? view : viewOf(uiSlots.find(slot => UI_SLOTS[slot][0] === part)!)
      if (next !== view) show(next)
      gesture.zones = here.length ? here : zonesOf(part, next)
    }
    const at: Point = [(event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale]
    const near = 12
    gesture.slot = gesture.zones.find(({ box }) => at[0] >= box.left - near && at[0] <= box.left + box.width + near &&
      at[1] >= box.top - near && at[1] <= box.top + box.height + near)?.slot
    setDropping({ part, zones: gesture.zones, slot: gesture.slot, at: [event.clientX, event.clientY] })
    setLive(gesture.slot ? putPart(layout, gesture.slot, { set: setName(uiSet), part }, screen) : null)
  }

  function finishPart(cancel = false): void {
    const gesture = partDrag.current
    partDrag.current = null
    setDropping(null)
    if (!gesture) return
    setLive(null)
    const { part, slot, zones } = gesture
    if (cancel || !layout || !uiSet) return
    if (slot) dress(set => putPart(layout, slot, { set, part }, screen), uiSet)
    else if (!zones) usePart(part)
  }

  function partPointer(part: UiPart) {
    return {
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0 || !layout || saving) return
        partDrag.current = { part, start: [event.clientX, event.clientY] }
        event.currentTarget.setPointerCapture(event.pointerId)
      },
      onPointerMove: movePart, onPointerUp: () => finishPart(), onPointerCancel: () => finishPart(true),
      onLostPointerCapture: () => { if (partDrag.current) finishPart(true) },
    }
  }

  /** A button pressed right after typing starts the save itself: it stays on and its work waits here. A failure stops one press. */
  async function savedNow(): Promise<boolean> {
    const task = saveTask.current
    saveTask.current = null
    return await task ?? true
  }

  function pressStep(step: 'past' | 'future'): void {
    if (writing.current) pressedStep.current = step
    else walkHistory(step)
  }

  function walkHistory(step: 'past' | 'future'): void {
    const next = history[step].at(-1)
    if (next && !drag.current && !partDrag.current) save(next, step)
  }

  // Open again only once the saved layout and its history are on screen: a key pressed before that would step from the old ones.
  useLayoutEffect(() => {
    writing.current = saving
    const step = pressedStep.current
    if (saving || !step) return
    pressedStep.current = null
    walkHistory(step)
  })
  useLayoutEffect(() => {
    function shortcut(event: KeyboardEvent): void {
      if (!(event.metaKey || event.ctrlKey) || event.code !== 'KeyZ' || event.defaultPrevented) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      pressStep(event.shiftKey ? 'future' : 'past')
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })

  function select(key: ScreenPiece): void {
    if (!layout || saving) return
    setSelected(key)
    setIconPicker(false)
    save(addPiece(layout, key, screen))
  }

  function begin(event: PointerEvent<HTMLButtonElement>, key: ScreenPiece, mode: Drag['mode']): void {
    if (event.button !== 0 || !layout || saving) return
    const base = addPiece(layout, key, screen)
    const origin = key === 'damageNumbers' ? [0, 0] as Point : screenPosition(base[key]!.at, screen, pieceSize(new ScreenLook({ ...base, font: look.layout.font }, choices), key, screen, maxHp))
    drag.current = { key, mode, start: [event.clientX, event.clientY], origin, changed: false }
    setIconPicker(false)
    if (mode !== 'place') setSelected(key)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  // From the saved layout: while the bar is pulled, the one on screen already has the new height.
  const barHeight = (key: 'health' | 'boss'): number => new ScreenLook(layout ?? look.layout, choices).barHeight(key, key === 'health' ? 14 : 10)
  function withHeight(next: GameScreen, key: 'health' | 'boss', wanted: number): GameScreen {
    const height = Math.round(Math.max(look.smallestBar(key), Math.min(Math.floor(screen[1] / 4), wanted)))
    return { ...next, [key]: { ...next[key], height } }
  }

  function move(event: PointerEvent<HTMLButtonElement>): void {
    const gesture = drag.current
    const rect = frame.current?.getBoundingClientRect()
    if (!gesture || !rect || !layout) return
    const dx = (event.clientX - gesture.start[0]) / scale
    const dy = (event.clientY - gesture.start[1]) / scale
    if (!gesture.changed && Math.hypot(dx, dy) * scale < 4) return
    gesture.changed = true
    const { key, mode, origin } = gesture
    let next = addPiece(layout, key, screen)
    const pointer: Point = [(event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale]
    if (mode === 'place' && pointer.some((value, axis) => value < 0 || value > screen[axis])) {
      draft.current = null
      setLive(null)
      setMoving(null)
      return
    }
    setSelected(key)
    setMoving(key)
    if (key !== 'damageNumbers') {
      const piece = next[key]!
      if (mode === 'width') {
        const minimum = Math.min(20, screen[0])
        const width = ('width' in piece ? piece.width ?? 80 : 80) + dx * (piece.at.center === undefined ? 1 : 2)
        next = { ...next, [key]: { ...piece, width: Math.round(Math.max(minimum, Math.min(screen[0], width))) } }
      } else if (mode === 'height') {
        if (key === 'health' || key === 'boss') next = withHeight(next, key, barHeight(key) + dy)
      } else {
        const size = pieceSize(new ScreenLook({ ...next, font: look.layout.font }, choices), key, screen, maxHp)
        const position: Point = mode === 'place' ? [pointer[0] - size[0] / 2, pointer[1] - size[1] / 2] : [origin[0] + dx, origin[1] + dy]
        const snap = Math.abs((position[0] + size[0] / 2 - screen[0] / 2) * scale) <= 10
        setSnapped(snap)
        next = { ...next, [key]: { ...piece, at: screenAnchor(position, screen, size, snap) } }
      }
    }
    draft.current = next
    setLive(next)
  }

  function finish(cancel = false): void {
    const gesture = drag.current
    const next = draft.current
    drag.current = null
    draft.current = null
    setMoving(null)
    setSnapped(false)
    setLive(null)
    if (!gesture || cancel) return
    if (next) save(next)
    else if (!gesture.changed && gesture.mode === 'place') select(gesture.key)
  }

  function pointer(key: ScreenPiece, mode: Drag['mode']) {
    return {
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => begin(event, key, mode),
      onPointerMove: move, onPointerUp: () => finish(), onPointerCancel: () => finish(true),
      onLostPointerCapture: () => { if (drag.current) finish(true) },
    }
  }

  function remove(key: ScreenPiece): void {
    if (!layout) return
    const next = { ...layout }
    delete next[key]
    setSelected(null)
    setIconPicker(false)
    save(next)
  }

  function setIcon(key: 'health' | 'key' | 'coin' | 'ammo', path?: string): void {
    const piece = layout?.[key]
    if (!piece || !layout) return
    const next = { ...piece }
    if (path) next.image = path
    else delete next.image
    setIconPicker(false)
    save({ ...layout, [key]: next })
  }

  function drawPiece(key: Positional, size: Point) {
    const imagePath = isIconPiece(key) ? shown?.[key]?.image : undefined
    const url = imagePath && images[imagePath]
    const icon = url ? <img src={url} alt="" draggable={false} /> : ICONS[key]
    const small = look.text(look.px('text', 11))
    if (key === 'boss') {
      const used = look.used('boss'), height = look.barHeight('boss', 10), share = (88 - tick * 5) / 100
      return <span className="gs-boss" style={{ gridTemplateRows: `${look.bossTitle}px ${height}px` }}><span style={small}>보스</span>
        {used ? <UiPiece used={used} art={look.art} size={[size[0], height]} share={share} /> : <i><b style={{ width: `${share * 100}%` }} /><em /></i>}</span>
    }
    if (key === 'minimap' && map) {
      const used = look.used('minimap')
      return <>{used && <UiPiece used={used} art={look.art} size={size} />}<MiniMap map={map} current={roomId} size={size} edge={look.edge('minimap')} /></>
    }
    if (key === 'health') {
      const style = shown?.health?.style ?? 'hearts'
      const total = maxHp
      const hp = !shown?.health ? total : Math.max(1, Math.round(total * (3 - Math.floor(tick / 4)) / 3))
      const used = look.used('health')
      if (style === 'bar' && used) return <span className="gs-hp-bar drawn"><UiPiece used={used} art={look.art} size={size} share={hp / total} />{url && icon}</span>
      if (style === 'bar') return <span className="gs-hp-bar" style={{ height: size[1] }}><b style={{ width: `${hp * 100 / total}%` }} />{url && icon}</span>
      const heart = style === 'hearts' && !url && look.used('heart')
      if (heart) {
        const hearts = Array.from({ length: total > 12 ? 1 : total }, (_, index) =>
          <UiPiece key={index} used={heart} art={look.art} size={[14, 14]} share={index < hp ? 1 : 0} />)
        return total > 12 ? <span className="gs-counter" style={small}>{hearts}{hp}/{total}</span> : <span className="gs-hearts">{hearts}</span>
      }
      if (style === 'number' || total > 12) return <span className="gs-counter" style={small}>{(url || style === 'hearts') && icon}{hp}/{total}</span>
      return <span className="gs-hearts">{Array.from({ length: total }, (_, index) => index).map(index => <i key={index} className={index >= hp ? 'empty' : ''}>{icon}</i>)}</span>
    }
    return <span className={`gs-counter ${key}`} style={small}><i>{icon}</i>{key === 'coin' ? 7 + Math.floor(tick / 3) : key === 'ammo' ? AMMO_WORDS : 1}</span>
  }

  function sizeButtons(role: TextRole) {
    const { font } = look
    const kept = layout?.font
    if (!font || !kept) return null
    return <span className="gs-sizes" role="group" aria-label={`${ROLE_LABELS[role]} 크기`}>{ROLE_LABELS[role]}
      {Array.from({ length: MAX_FONT_TIMES }, (_, index) => index + 1).map(times => <Button key={times} variant="segment" disabled={saving}
        aria-pressed={fontTimes(kept, font.px, role) === times} onClick={() => save({ ...layout, font: { ...kept, sizes: { ...kept.sizes, [role]: times } } })}>{font.px * times}px</Button>)}</span>
  }
  const plainButton = (slot: UiSlot, label: string) => layout?.ui?.[slot] &&
    <Button key={slot} variant="segment" disabled={saving} onClick={() => save(withUi(layout, slot, undefined))}>{label}</Button>
  const pieceRole: TextRole | null = selected === 'damageNumbers' ? 'damage' : selected === 'minimap' || (selected === 'health' && layout?.health?.style === 'bar') ? null : selected && 'text'
  const viewTools = view === 'play' ? null : [textRole && sizeButtons(textRole),
    ...(view === 'talk' ? [plainButton('talk', '상자 빼기'), plainButton('bubble', '말풍선 빼기')] : [plainButton('end', '창 빼기'), plainButton('again', '단추 빼기'), view === 'pause' && plainButton('pointer', '표시 빼기')])].filter(Boolean)
  const hasViewTools = !!viewTools?.length
  const talkBox = view === 'talk' && shown?.hideHealthInTalk ? talkPlace(look, screen, pixel).box : null
  const heartsWidth = maxHp <= 12 ? maxHp * 18 - 4 : 18 + look.width(`${maxHp}/${maxHp}`, look.px('text', 11))
  function covered(left: number, top: number, [width, height]: Point) {
    return talkBox && left < talkBox.left + talkBox.width && left + width > talkBox.left &&
      top < talkBox.top + talkBox.height && top + height > talkBox.top
  }
  const bubble = view === 'talk' && shown && look.used('bubble') && bubblePlace(look, screen, pixel, '안녕하세요!')

  return <section className="gs-editor" aria-label="게임 화면">
    <ScreenHeader title="게임 화면" back={{ label: '게임 지도', onClick: onBack }}
      meta={map ? `${own[0]}×${own[1]}` : undefined}
      actions={<>
        <div className="gs-views" role="group" aria-label="화면 고르기">
          {(['start', 'play', 'pause', 'talk', 'end'] as const).map(key => <Button key={key} variant="segment" aria-pressed={view === key}
            disabled={!layout} onClick={() => show(key)}>{{ start: '시작 화면', play: '플레이', pause: '일시정지 메뉴', talk: '대사', end: '끝 화면' }[key]}</Button>)}
        </div>
        {map && view !== 'start' && <div className="gs-room-picker">
          <Button variant="segment" aria-expanded={roomPicker} onClick={() => setRoomPicker(!roomPicker)}>{room?.title ?? '방 고르기'}</Button>
          {roomPicker && <div className="gs-room-options" aria-label="미리 볼 방">{map.rooms.map(room =>
            <Button key={room.name} variant="segment" onClick={() => { setRoomId(room.name); setRoomPicker(false) }}>{room.title}</Button>)}</div>}
        </div>}
      </>} primary={play.button} />
    {play.dialog}
    {layout && (layout.start || layout.pause || layout.hideHealthInTalk || layout.hidden || layout.ui?.pointer || layout.ui?.bubble || layout.ui?.heart || layout.ui?.enemy || smoothUi || uiFit) && <PlayAddonUpdate gameId={gameId}
      features={[...(layout.start ? ['start' as const] : []), ...(layout.pause ? ['pause' as const] : []), ...(layout.hidden ? ['hiddenCounters' as const] : []),
        ...(layout.hideHealthInTalk ? ['talkHealth' as const] : []),
        ...(layout.ui?.pointer || layout.ui?.bubble ? ['uiExtras' as const] : []),
        ...(layout.ui?.heart || layout.ui?.enemy ? ['extraSlots' as const] : smoothUi ? ['smoothUi' as const] : []), ...(uiFit ? ['uiFit' as const] : [])]} />}
    {danger && danger.length > 0 && <p className="gs-problem" role="status">
      「{danger[0].title}」{danger.length > 1 && ` 외 ${danger.length - 1}곳`}에 적이나 위험 칸이 있습니다. 체력을 숨겨도 피해를 입습니다.
    </p>}
    {notice && <p className="gs-notice" role="status">{notice}</p>}
    {problem && <p className="gs-problem" role="alert">{problem}</p>}
    <div className={view === 'pause' ? 'gs-stage menu' : 'gs-stage'} ref={stage}>
      {view === 'pause' && <div className="gs-menu-tabs" role="group" aria-label="메뉴 미리 보기">
        {[false, true].map(page => <div key={String(page)}>
          <div className="gs-menu-thumb" inert aria-hidden="true" style={{ backgroundImage: picture ? `url("${picture}")` : undefined }}>
            <div style={{ width: 480, height: 270, transform: 'scale(.24)' }}><ScreenMenu look={look} screen={[480, 270]} settings={page} /></div>
          </div>
          <Button variant="segment" aria-pressed={menuSettings === page} onClick={() => setMenuSettings(page)}>{page ? '설정' : '일시정지'}</Button>
        </div>)}
      </div>}
      <div className="gs-frame" ref={frame} style={{ width: screen[0] * scale, height: screen[1] * scale }}
        onPointerDown={event => { if (!(event.target as HTMLElement).closest('button')) { setSelected(null); setIconPicker(false); setTextRole(null) } }}>
        <div className="gs-pixels" style={{ width: screen[0], height: screen[1], transform: `scale(${scale})` }}>
          {picture && room?.picture ? <img className="gs-room" src={picture} alt="" draggable={false} style={roomPicture(room, own, pixel, units)} />
            : <p className="gs-no-room">{map ? '방 그림이 없습니다' : '게임 화면을 읽는 중입니다'}</p>}
          {view !== 'start' && shown && !shown.hidden?.health && !shown.health && !covered(screen[0] - 8 - heartsWidth, 8, [heartsWidth, 14]) && <span className="gs-old-hearts" aria-label="기본 하트">{drawPiece('health', [50, 14])}</span>}
          {view !== 'start' && shown && !shown.hidden?.ammo && !shown.ammo && countsShots && <span className="gs-old-hearts gs-old-ammo" aria-label="기본 탄약">{drawPiece('ammo', [0, 14])}</span>}
          {view !== 'start' && shown && controls && <span className="gs-controls" style={{ top: controlsTop(look, screen, controls, pixel, maxHp, !!fit?.hudSize || !!fit?.hideControls), fontSize: pixel ? 11 : 16, ...look.text(controlsPx(look, screen, pixel), '#f4f3f2', hudUnits(screen, pixel)), whiteSpace: 'normal' }}>{look.shown(controls)}</span>}
          {moving && moving !== 'damageNumbers' && <span className={`gs-guide${snapped ? ' snapped' : ''}`} />}
          {view !== 'start' && shown && SCREEN_PIECES.map(key => {
            if (!shown[key]) return null
            if (key === 'damageNumbers') return <button key={key} type="button" className="gs-number gs-piece" style={{ display: 'flex', width: 'auto', gap: 6 }}
              aria-pressed={selected === key} aria-label={LABELS[key]} onClick={() => { setSelected(key); setIconPicker(false) }} title="주인공은 분홍색, 적은 노란색">
              <span style={look.text(look.px('damage', 16), '#ff869a', 1, true)}>{look.shown('−1')}</span>
              <span style={look.text(look.px('damage', 16), '#ffe7a5', 1, true)}>{look.shown('−3')}</span></button>
            const size = pieceSize(look, key, screen, maxHp)
            const [left, top] = screenPosition(shown[key].at, screen, size)
            if ((key === 'health' || key === 'boss') && covered(left, top, size)) return null
            const piece = shown[key]
            const resizable = key === 'boss' || key === 'minimap' || (key === 'health' && shown.health?.style === 'bar')
            const image = isIconPiece(key) ? shown[key]?.image : undefined
            return <div key={key} className="gs-location" style={{ left, top, width: size[0], height: size[1] }}>
              <button type="button" className="gs-piece" aria-label={LABELS[key]} aria-pressed={selected === key}
                {...pointer(key, 'move')} onClick={() => { setSelected(key); setIconPicker(false) }}
                onKeyDown={event => {
                  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove(key); return }
                  if (!layout || !event.key.startsWith('Arrow')) return
                  event.preventDefault()
                  const delta = event.shiftKey ? 8 : 1
                  const at = screenAnchor([left + (event.key === 'ArrowRight' ? delta : event.key === 'ArrowLeft' ? -delta : 0),
                    top + (event.key === 'ArrowDown' ? delta : event.key === 'ArrowUp' ? -delta : 0)], screen, size,
                  piece.at.center === 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp'))
                  save({ ...layout, [key]: { ...piece, at } })
                }}>{drawPiece(key, size)}{image && images[image] === null && <span className="gs-missing" title="등록 그림을 찾을 수 없습니다">!</span>}</button>
              {resizable && selected === key && <button className="gs-handle" type="button" aria-label={`${LABELS[key]} 길이`} {...pointer(key, 'width')}
                onKeyDown={event => {
                  if (!layout || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
                  event.preventDefault()
                  const width = Math.max(1, Math.min(screen[0], ('width' in piece ? piece.width ?? 80 : 80) + (event.key === 'ArrowLeft' ? -4 : 4)))
                  save({ ...layout, [key]: { ...piece, width } })
                }} />}
              {(key === 'boss' || key === 'health') && resizable && selected === key && <button className="gs-handle down" type="button" aria-label={`${LABELS[key]} 높이`} {...pointer(key, 'height')}
                onKeyDown={event => {
                  if (!layout || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
                  event.preventDefault()
                  save(withHeight(layout, key, barHeight(key) + (event.key === 'ArrowUp' ? -1 : 1)))
                }} />}
            </div>
          })}
          {(view === 'pause' || view === 'start') && shown && <ScreenMenu key={view + menuSettings} start={view === 'start' ? start : undefined} images={images}
            onStart={next => { if (layout) save({ ...layout, start: next }) }} screen={screen} look={look} settings={menuSettings} onPage={setMenuSettings} />}
          {bubble && <Bubble look={look} place={bubble} more={bubble.limit === 1 && bubble.lines.length > 1}>
            {bubble.limit === 1 ? bubble.lines[0] : '안녕하세요!'}
          </Bubble>}
          {view === 'talk' && shown && <TalkScreen look={look} screen={screen} pixel={pixel} selected={textRole === 'talk'} onText={() => setTextRole('talk')} />}
          {view === 'end' && shown && <EndScreen key={shown.end?.text ?? ''} look={look} text={shown.end?.text ?? DEFAULT_END_TEXT} screen={screen} pixel={pixel} disabled={saving}
            onText={() => setTextRole('end')} onChange={(text) => { if (layout) save(withEndText(layout, text)) }} />}
          {dropping?.zones.map(({ slot, box }) => <span key={slot} className={`gs-zone${dropping.slot === slot ? ' over' : ''}`} style={box} />)}
        </div>
      </div>
    </div>
    {dropping && uiSet && !dropping.slot && <span className="gs-ghost" style={{ left: dropping.at[0], top: dropping.at[1] }}>
      <UiPiece used={{ set: uiSet, part: dropping.part }} art={choices.art} size={dropping.part === 'bar' ? [80, 14] : dropping.part === 'heart' ? [14, 14] : dropping.part === 'pointer' ? [12, 12] : [60, 30]} zoom={Math.max(1, Math.round(scale))} share={0.7} /></span>}
    <div className="gs-bottom">
      {view === 'play' && <div className="gs-tray" aria-label="화면에 놓을 조각">
        {SCREEN_PIECES.map(key => <button key={key} type="button" className={`gs-card ${key}`} aria-label={`${LABELS[key]} 놓기`}
          aria-pressed={!!shown?.[key]} disabled={!layout || saving} {...pointer(key, 'place')}
          onClick={event => { if (event.detail === 0) select(key) }}><i aria-hidden="true">{ICONS[key]}</i><b>{LABELS[key]}</b></button>)}
      </div>}
      {layout && view === 'play' && <div className="gs-counters" role="group" aria-label="게임에 표시">
        게임에 표시
        {AUTO_COUNTERS.map(key => {
          const label = key === 'collection' ? '모을 것' : LABELS[key]
          const hidden = !!layout.hidden?.[key]
          const state = hidden ? '숨김' : key !== 'collection' && layout[key] ? '배치함' : '기본'
          return <label key={key}>
            <input type="checkbox" checked={!hidden} disabled={saving} aria-label={`${label} ${hidden ? '보이기' : '숨기기'}`}
              onChange={() => save(withCounterHidden(layout, key, !hidden))} />
            {label} <span>{state}</span>
          </label>
        })}
      </div>}
      <div className="gs-foot">
        {view === 'start' && layout ? <StartTools gameId={gameId} start={start} saving={saving} onError={setProblem}
          onChange={(next, hash) => save({ ...layout, start: next }, undefined, undefined, hash)}>
          {menuSettings && plainButton('end', '창 빼기')}{plainButton('again', '단추 빼기')}{plainButton('pointer', '표시 빼기')}
        </StartTools> : view === 'pause' && layout ? <div className="gs-counters">
          <label><input type="checkbox" checked={!!layout.pause} disabled={saving} onChange={() => {
            const next = { ...layout }
            if (next.pause) delete next.pause
            else next.pause = true
            save(next)
          }} />Esc로 일시정지 메뉴 열기</label>
          {viewTools}
          <span>{menuSettings ? '미리 보기 · ←→ 조절 · Esc 뒤로' : '미리 보기 · ↑↓ 고르기 · Enter 결정'}</span>
        </div> : view === 'talk' && layout ? <div className="gs-counters">
          <label><input type="checkbox" checked={!!layout.hideHealthInTalk} disabled={saving} onChange={() => {
            const next = { ...layout }
            if (next.hideHealthInTalk) delete next.hideHealthInTalk
            else next.hideHealthInTalk = true
            save(next)
          }} />대화 상자와 겹치는 하트·체력 막대 숨기기</label>
          {hasViewTools ? viewTools : <span>말풍선은 그대로 보입니다. 대사는 방에서 적습니다.</span>}
        </div> : hasViewTools ? <div className="gs-tools">{viewTools}</div>
          : view === 'end' ? <p className="gs-hint">게임이 끝나면 나오는 화면입니다. 글을 누르면 고칠 수 있고, 비우면 「{DEFAULT_END_TEXT}」로 돌아갑니다.</p> : selected && shown?.[selected] ? <div className="gs-tools" aria-label={`${LABELS[selected]} 편집`}>
          {selected === 'health' && layout?.health && Object.entries(STYLES).map(([style, label]) =>
            <Button key={style} variant="segment" disabled={saving} aria-pressed={layout.health?.style === style} onClick={() => {
              if (!layout.health) return
              const health = { ...layout.health, style: style as keyof typeof STYLES }
              if (style === 'bar') health.width ??= 80
              else { delete health.width; delete health.height }
              save({ ...layout, health })
            }}>{label}</Button>)}
          {isIconPiece(selected) && <div className="gs-icon-picker">
            <Button variant="segment" disabled={saving} aria-expanded={iconPicker} onClick={() => {
              setIconPicker(!iconPicker)
              if (!iconPicker) void window.wb.gameScreenIcons(gameId).then(setIcons, error => setProblem(errorText(error)))
            }}>그림 고르기</Button>
            {iconPicker && <div className="gs-icon-options" aria-label="등록 그림">
              <Button variant="segment" onClick={() => setIcon(selected)}>기본 그림</Button>
              {icons.map(({ path, title }) => <Button key={path} variant="segment" aria-pressed={layout?.[selected]?.image === path} onClick={() => setIcon(selected, path)}>
                {images[path] && <img src={images[path]!} alt="" />}{title}
              </Button>)}
            </div>}
          </div>}
          {pieceRole && sizeButtons(pieceRole)}
          {selected === 'health' && plainButton('heart', '하트 빼기')}
          {(selected === 'health' || selected === 'boss' || selected === 'minimap') && plainButton(selected, '그림 빼기')}
          <Button variant="segment" disabled={saving} onClick={() => remove(selected)}>치우기</Button>
        </div>
          : <p className="gs-hint">조각을 화면에 끌어 놓으세요. 돈과 탄약은 미리 보기 값입니다.</p>}
      </div>
      <div className="gs-common">
        {layout && <ScreenLookTray layout={layout} choices={choices} set={uiSet} disabled={saving} tooBig={tooBig} pointer={partPointer}
          onSet={setSetKey} onOpenSets={() => { reloadChoices().catch(error => setProblem(errorText(error))) }} onEnemy={set => dress(name => withUi(layout, 'enemy', set && { set: name, part: 'bar' }), set)}
          onAll={dressAll} onPart={usePart} onFont={useFont} />}
        {layout && fit?.enabled && !smoothUi && (!layout.health || layout.health.style === 'hearts') && !layout.hidden?.health && <p className="gs-too-big" role="note">
          {choices.sets.some(set => set.display === 'smooth') ? '매끈한 UI를 골라 「한 벌 입히기」를 누르면 하트도 바뀝니다.' : 'aixel Paint에서 UI 한 벌을 만들어 가져오면 하트도 그림체에 맞출 수 있어요.'}
        </p>}
        {uiSet?.display === 'smooth' && own[1] >= 720 && fit && !fit.enabled && <p className="gs-too-big" role="note">
          화면 맞춤을 켜면 작은 창에도 화면 전체가 보입니다. <Button variant="segment" disabled={saving} onClick={() => void enableFit()}>화면 맞춤 켜기</Button>
        </p>}
        <div className="gs-history" role="group" aria-label="편집 기록">
          <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!history.past.length} onClick={() => pressStep('past')} />
          <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!history.future.length} onClick={() => pressStep('future')} />
        </div>
      </div>
    </div>
  </section>
}
