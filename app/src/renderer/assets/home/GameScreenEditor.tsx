import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { FIGHTER_DEFAULTS, SKILL_KEYS, type CharacterSettings } from '../../../shared/characterSettings'
import { DEFAULT_END_TEXT, END_AGAIN, MAX_END_TEXT, SCREEN_PIECES, screenAnchor, screenPosition, withEndText, type GameScreen, type ScreenPiece } from '../../../shared/gameScreen'
import type { GameMap, GameMapRoom } from '../../../shared/maker/gameMap'
import type { Point } from '../../../shared/maker/projection'
import { errorText } from '../../input'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { ScreenHeader } from '../../ui/ScreenHeader'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { useSkills } from '../character/useCharacterGame'
import { useRoomsPlay } from '../maker/useRoomsPlay'
import { useAssetOverview } from './AssetsHome'
import { roomsOf } from './RoomList'
import './GameScreenEditor.css'

const LABELS = { health: '체력', boss: '보스 막대', coin: '돈', key: '열쇠', ammo: '탄약', minimap: '미니맵', damageNumbers: '피해 숫자' }
const STYLES = { hearts: '하트', bar: '막대', number: '숫자' } as const
const ICONS = { health: '♥', boss: '', coin: '●', key: '⚿', ammo: '▮', minimap: '▪', damageNumbers: '−3' }
// In HUD pixels. Matches MAX_ROOM_SIZE in screen_minimap.gd.
const MAX_ROOM_SIZE: Point = [24, 16]
type Positional = Exclude<ScreenPiece, 'damageNumbers'>
type Drag = { key: ScreenPiece; mode: 'place' | 'move' | 'width'; start: Point; origin: Point; changed: boolean }
type IconOption = { path: string; title: string }
const isIconPiece = (key: ScreenPiece): key is 'health' | 'coin' | 'key' | 'ammo' => key === 'health' || key === 'coin' || key === 'key' || key === 'ammo'
// Where the game shows it until it is placed: DEFAULT_AMMO in screen_hud.gd.
const DEFAULT_AMMO = { at: { right: 8, bottom: 8 } }
const AMMO_WORDS = '4 / 24'

function addPiece(layout: GameScreen, key: ScreenPiece, screen: Point): GameScreen {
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

function pieceSize(layout: GameScreen, key: Positional, screen: Point, maxHp: number): Point {
  const piece = layout[key]
  if (!piece) return [0, 0]
  if (key === 'minimap' && layout.minimap) {
    const width = Math.min(layout.minimap.width, screen[0])
    return [width, Math.min(screen[1], Math.round(width * 0.62))]
  }
  if (key === 'boss' && layout.boss) return [Math.min(layout.boss.width, screen[0]), 24]
  if (key === 'health' && layout.health) {
    if (layout.health.style === 'bar') return [Math.min(layout.health.width ?? 80, screen[0]), 14]
    const hp = layout.health
    if (hp.style === 'hearts' && maxHp <= 12) return [maxHp * 18 - 4, 14]
    return [textWidth(`${maxHp}/${maxHp}`, 11) + (hp.image || hp.style === 'hearts' ? 18 : 0), 14]
  }
  if (key === 'ammo') return [18 + textWidth(AMMO_WORDS, 11), 14]
  return [25, 14]
}

function textWidth(words: string, font: number): number {
  const context = document.createElement('canvas').getContext('2d')!
  context.font = `${font}px system-ui, sans-serif`
  return Math.ceil(context.measureText(words).width)
}

function controlsTop(layout: GameScreen, screen: Point, words: string, pixel: boolean, maxHp: number): number {
  const base = pixel ? 26 : 24
  const font = pixel ? 11 : 16
  const width = Math.min(textWidth(words, font), screen[0] - 16)
  const height = Math.ceil(font * 1.25) * Math.ceil(textWidth(words, font) / Math.max(1, width))
  const boxes = SCREEN_PIECES.flatMap(key => {
    if (key === 'damageNumbers' || !layout[key]) return []
    const [w, h] = pieceSize(layout, key, screen, maxHp)
    const [x, y] = screenPosition(layout[key].at, screen, [w, h])
    return [{ x, y, w, h }]
  })
  // Same candidates and clearance as screen_layout.gd.
  const rows = [base, ...boxes.map(({ y, h }) => Math.max(base + 4, y + h + 2)).sort((a, b) => a - b)]
  return rows.find(top => top + height <= screen[1] && boxes.every(({ x, y, w, h }) =>
    8 + width <= x - 2 || 8 >= x + w + 2 || top + height <= y - 2 || top >= y + h + 2)) ?? base
}

function MiniMap({ map, current, size }: { map: GameMap; current?: string; size: Point }) {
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
  const padding = Math.min(4, size[0] / 4, size[1] / 4)
  const scale = Math.min((size[0] - padding * 2) / width, (size[1] - padding * 2) / height,
    MAX_ROOM_SIZE[0] / Math.max(...rooms.map(room => room.size[0])), MAX_ROOM_SIZE[1] / Math.max(...rooms.map(room => room.size[1])))
  const boxes = tiles.map(({ room, at }) => {
    const w = Math.max(1, room.size[0] * scale), h = Math.max(1, room.size[1] * scale)
    const x = (at[0] - left) * scale + (size[0] - width * scale) / 2
    const y = (at[1] - top) * scale + (size[1] - height * scale) / 2
    return { room, x, y, w, h }
  })
  const byName = new Map(boxes.map(box => [box.room.name, box]))
  return <span className="gs-minimap">
    {boxes.flatMap(({ room, x, y, w, h }) => [...new Set(room.layout?.doors.flatMap(door => door.links.map(link => link.room)))].map(name => {
      const target = byName.get(name)
      if (!target || name === room.name) return null
      const dx = target.x + target.w / 2 - (x + w / 2), dy = target.y + target.h / 2 - (y + h / 2)
      return <i key={JSON.stringify([room.name, name])} style={{ left: x + w / 2, top: y + h / 2, width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(dy, dx)}rad)` }} />
    }))}
    {boxes.map(({ room, x, y, w, h }) => <b key={room.name} className={room.name === current ? 'current' : ''} style={{ left: x, top: y, width: w, height: h }} />)}
  </span>
}

function roomPicture(room: GameMapRoom, screen: Point, pixel: boolean) {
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
  return { left: screen[0] / 2 + (at[0] - center[0]) * zoom, top: screen[1] / 2 + (at[1] - center[1]) * zoom, width: size[0] * zoom, height: size[1] * zoom }
}

/** The end screen where room_end.gd draws it. The line is changed by pressing it. */
function EndScreen({ text, screen, pixel, disabled, onChange }: { text: string; screen: Point; pixel: boolean; disabled: boolean; onChange: (text: string) => void }) {
  const [words, setWords] = useState(text)
  // As hud_units in pixel_screen.gd.
  const units = pixel ? 1 : Math.max(1, Math.floor(Math.min(screen[0] / 480, screen[1] / 270)))
  const size = 24 * units
  const long = textWidth(words || DEFAULT_END_TEXT, size)
  const font = Math.floor(size * Math.min(1, (screen[0] - 16 * units) / long))
  const line = (baseline: number, px: number) => ({ top: screen[1] / 2 + baseline * units - px * 0.86, fontSize: px, height: px, WebkitTextStrokeWidth: 4 * units })
  return <div className="gs-end">
    <input aria-label="끝 화면의 글" value={words} placeholder={DEFAULT_END_TEXT} maxLength={MAX_END_TEXT} readOnly={disabled} spellCheck={false}
      style={line(-8, font)} onChange={(event) => setWords(event.target.value)}
      onBlur={() => { setWords(words.trim() || DEFAULT_END_TEXT); onChange(words) }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') event.currentTarget.blur()
        else if (event.key === 'Escape') setWords(text)
        // Typing not saved yet is taken back here, not in the whole screen.
        else if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ' && words !== text) event.stopPropagation()
      }} />
    <span style={line(32, 12 * units)}>▸ {END_AGAIN}</span>
  </div>
}

export function GameScreenEditor({ gameId, onBack, onOpen }: {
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
  const [ending, setEnding] = useState(false)
  const [tick, setTick] = useState(0)
  const [scale, setScale] = useState(1)
  const [pixel, setPixel] = useState(true)
  const [heroSettings, setHeroSettings] = useState<{ asset: string; settings: CharacterSettings }>()
  const { plays } = useSkills(gameId)
  const { data: arms } = useWorkbenchQuery((wb) => wb.weaponArms(gameId), [gameId], { gameId, scopes: ['characterSettings'] })
  const countsShots = Object.values(arms?.weapons ?? {}).some(({ magazine }) => magazine !== undefined)
  const frame = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const draft = useRef<GameScreen | null>(null)
  const writing = useRef(false)
  const screen = map?.screen ?? [480, 270]
  const room = map?.rooms.find(room => room.name === roomId)
  const shown = live ?? layout
  const asset = room?.layout?.heroes[0]?.asset ?? map?.rooms.find(entry => entry.name === map.start?.room)?.layout?.heroes[0]?.asset
  const settings = heroSettings?.asset === asset ? heroSettings?.settings : undefined
  const maxHp = settings?.hp ?? FIGHTER_DEFAULTS.hp.player
  const ownSkills = plays?.skills.flatMap(({ skill }) =>
    skill?.version === 2 && skill.character === asset && skill.combat ? [skill] : []) ?? []
  const controls = [
    room?.view === 'side' && asset ? '← → 이동 · Space 점프' : '',
    ...(settings?.keys ? SKILL_KEYS.flatMap(key => {
      const skill = ownSkills.find(entry => entry.id === settings.keys?.[key])
      return skill ? [`${key} ${skill.name}`] : []
    }) : ownSkills.some(skill => skill.combat?.delivery?.kind !== 'dash' || skill.hitboxes?.length) ? ['Z 공격'] : []),
    room?.layout?.doors.some(door => door.opens === 'switch') ? '스위치 앞에서 ↑ 또는 Z' : ''
  ].filter(Boolean).join(' · ')

  useEffect(() => {
    let active = true
    void window.wb.getSettings(gameId).then(settings => {
      if (active) setPixel(settings.pixelScreen === 'available' || settings.pixelScreen === 'enabled')
    }, () => {})
    return () => { active = false }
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
    gameId, available: !!map?.rooms.some(({ layout, inGame }) => layout || inGame), settled: savedNow,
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
    void Promise.all([window.wb.makerMap(gameId), window.wb.gameScreenLayout(gameId)]).then(([nextMap, nextLayout]) => {
      if (!active) return
      setMap(nextMap)
      setLayout(nextLayout)
      setRoomId(nextMap.rooms.find(room => room.name === nextMap.start?.room && room.picture)?.name ??
        nextMap.rooms.find(room => room.picture)?.name ?? nextMap.start?.room ?? nextMap.rooms[0]?.name ?? '')
    }, error => { if (active) setProblem(errorText(error)) })
    return () => { active = false }
  }, [gameId])

  useEffect(() => {
    setPicture(null)
    if (!roomId) return
    let active = true
    void window.wb.makerMapPicture(gameId, roomId).then(next => { if (active) setPicture(next) }, error => { if (active) setProblem(errorText(error)) })
    return () => { active = false }
  }, [gameId, roomId])

  useEffect(() => {
    const element = stage.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setScale(Math.max(0.1, Math.min((width - 32) / screen[0], (height - 28) / screen[1], 3)))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [screen[0], screen[1]])

  useEffect(() => {
    const timer = window.setInterval(() => setTick(tick => (tick + 1) % 12), 1100)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const sources = [layout?.health?.image, layout?.coin?.image, layout?.key?.image, layout?.ammo?.image, ...icons.map(icon => icon.path)]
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

  function save(next: GameScreen, step?: 'past' | 'future'): void {
    if (!layout || writing.current || JSON.stringify(next) === JSON.stringify(layout)) return
    writing.current = true
    setSaving(true)
    setLive(next)
    saveTask.current = window.wb.gameScreenSave(gameId, next).then(() => {
      setLayout(next)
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
    if (next && !drag.current) save(next, step)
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
      walkHistory(event.shiftKey ? 'future' : 'past')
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
    const origin = key === 'damageNumbers' ? [0, 0] as Point : screenPosition(base[key]!.at, screen, pieceSize(base, key, screen, maxHp))
    drag.current = { key, mode, start: [event.clientX, event.clientY], origin, changed: false }
    setIconPicker(false)
    if (mode !== 'place') setSelected(key)
    event.currentTarget.setPointerCapture(event.pointerId)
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
      } else {
        const size = pieceSize(next, key, screen, maxHp)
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
    if (key === 'boss') return <span className="gs-boss"><span>보스</span><i><b style={{ width: `${88 - tick * 5}%` }} /><em /></i></span>
    if (key === 'minimap' && map) return <MiniMap map={map} current={roomId} size={size} />
    if (key === 'health') {
      const style = shown?.health?.style ?? 'hearts'
      const total = shown?.health ? maxHp : 3
      const hp = Math.max(1, Math.round(total * (3 - Math.floor(tick / 4)) / 3))
      if (style === 'bar') return <span className="gs-hp-bar"><b style={{ width: `${hp * 100 / total}%` }} />{url && icon}</span>
      if (style === 'number' || total > 12) return <span className="gs-counter">{(url || style === 'hearts') && icon}{hp}/{total}</span>
      return <span className="gs-hearts">{Array.from({ length: total }, (_, index) => index).map(index => <i key={index} className={index >= hp ? 'empty' : ''}>{icon}</i>)}</span>
    }
    return <span className={`gs-counter ${key}`}><i>{icon}</i>{key === 'coin' ? 7 + Math.floor(tick / 3) : key === 'ammo' ? AMMO_WORDS : 1}</span>
  }

  return <section className="gs-editor" aria-label="게임 화면">
    <ScreenHeader title="게임 화면" back={{ label: '게임 지도', onClick: onBack }}
      meta={map ? `${screen[0]}×${screen[1]}` : undefined}
      actions={map && <div className="gs-room-picker">
        <Button variant="segment" aria-expanded={roomPicker} onClick={() => setRoomPicker(!roomPicker)}>{room?.title ?? '방 고르기'}</Button>
        {roomPicker && <div className="gs-room-options" aria-label="미리 볼 방">{map.rooms.map(room =>
          <Button key={room.name} variant="segment" onClick={() => { setRoomId(room.name); setRoomPicker(false) }}>{room.title}</Button>)}</div>}
      </div>} primary={play.button} />
    {play.dialog}
    {notice && <p className="gs-notice" role="status">{notice}</p>}
    {problem && <p className="gs-problem" role="alert">{problem}</p>}
    <div className="gs-stage" ref={stage}>
      <div className="gs-frame" ref={frame} style={{ width: screen[0] * scale, height: screen[1] * scale }}
        onPointerDown={event => { if (!(event.target as HTMLElement).closest('button')) { setSelected(null); setIconPicker(false) } }}>
        <div className="gs-pixels" style={{ width: screen[0], height: screen[1], transform: `scale(${scale})` }}>
          {picture && room?.picture ? <img className="gs-room" src={picture} alt="" draggable={false} style={roomPicture(room, screen, pixel)} />
            : <p className="gs-no-room">{map ? '방 그림이 없습니다' : '게임 화면을 읽는 중입니다'}</p>}
          {shown && !shown.health && <span className="gs-old-hearts" aria-label="기본 하트">{drawPiece('health', [50, 14])}</span>}
          {shown && !shown.ammo && countsShots && <span className="gs-old-hearts gs-old-ammo" aria-label="기본 탄약">{drawPiece('ammo', [0, 14])}</span>}
          {shown && controls && <span className="gs-controls" style={{ top: controlsTop(shown, screen, controls, pixel, maxHp), fontSize: pixel ? 11 : 16 }}>{controls}</span>}
          {moving && moving !== 'damageNumbers' && <span className={`gs-guide${snapped ? ' snapped' : ''}`} />}
          {shown && SCREEN_PIECES.map(key => {
            if (!shown[key]) return null
            if (key === 'damageNumbers') return <button key={key} type="button" className="gs-number gs-piece"
              aria-pressed={selected === key} aria-label={LABELS[key]} onClick={() => { setSelected(key); setIconPicker(false) }}><span>−3</span></button>
            const size = pieceSize(shown, key, screen, maxHp)
            const [left, top] = screenPosition(shown[key].at, screen, size)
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
            </div>
          })}
          {ending && shown && <EndScreen key={shown.end?.text ?? ''} text={shown.end?.text ?? DEFAULT_END_TEXT} screen={screen} pixel={pixel} disabled={saving}
            onChange={(text) => { if (layout) save(withEndText(layout, text)) }} />}
        </div>
      </div>
    </div>
    <div className="gs-bottom">
      <div className="gs-tray" aria-label="화면에 놓을 조각">
        {SCREEN_PIECES.map(key => <button key={key} type="button" className={`gs-card ${key}`} aria-label={`${LABELS[key]} 놓기`}
          aria-pressed={!!shown?.[key]} disabled={!layout || saving || ending} {...pointer(key, 'place')}
          onClick={event => { if (event.detail === 0) select(key) }}><i aria-hidden="true">{ICONS[key]}</i><b>{LABELS[key]}</b></button>)}
        <button type="button" className="gs-card end" aria-pressed={ending} disabled={!layout} onClick={() => { setEnding(!ending); setSelected(null); setIconPicker(false) }}><i aria-hidden="true">🏁</i><b>끝 화면</b></button>
        <div className="gs-history" role="group" aria-label="편집 기록">
          <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!history.past.length} onClick={() => pressStep('past')} />
          <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!history.future.length} onClick={() => pressStep('future')} />
        </div>
      </div>
      <div className="gs-foot">
        {ending ? <p className="gs-hint">게임이 끝나면 나오는 화면입니다. 글을 누르면 고칠 수 있고, 비우면 「{DEFAULT_END_TEXT}」로 돌아갑니다.</p> : selected && shown?.[selected] ? <div className="gs-tools" aria-label={`${LABELS[selected]} 편집`}>
          {selected === 'health' && layout?.health && Object.entries(STYLES).map(([style, label]) =>
            <Button key={style} variant="segment" disabled={saving} aria-pressed={layout.health?.style === style} onClick={() => {
              if (!layout.health) return
              const health = { ...layout.health, style: style as keyof typeof STYLES }
              if (style === 'bar') health.width ??= 80
              else delete health.width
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
          <Button variant="segment" disabled={saving} onClick={() => remove(selected)}>치우기</Button>
        </div>
          : <p className="gs-hint">조각을 화면에 끌어 놓으세요. 체력과 돈, 탄약은 미리 보기 값입니다.</p>}
      </div>
    </div>
  </section>
}
