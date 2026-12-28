// 게임 지도: the rooms of a game, joined by dragging from door to door.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { arrangeRooms, freePlace, lostEnds, returnsTo, screenStops, type GameMap, type GameMapDoor, type GameMapEdit, type GameMapEnd, type GameMapRoom } from '../../../shared/maker/gameMap'
import { ROOM_FIRST_PUBLISH_NOTICE } from '../../../shared/contracts/maker'
import type { Point } from '../../../shared/maker/projection'
import { isEditorExitName } from '../../../shared/maker/room'
import { endRemoves } from '../maker/RoomPlacementPanel'
import { PlayAddonUpdate, usePlayAddon } from '../../gym/PlayAddonUpdate'
import { errorText } from '../../input'
import { Button, Icon, ScreenHeader, Spinner, useScreenHelp, type ScreenHelp } from '../../ui'
import { useSessionSlot } from '../../wb/SessionMemoryContext'
import { GameCodeHandoff } from '../GameCodeHandoff'
import { useRoomsPlay } from '../maker/useRoomsPlay'
import { useThumb } from '../useThumb'
import { useAssetOverview } from './AssetsHome'
import { labelForRoom, ROOM_FILTERS, roomsOf, viewName, type RoomFilter, type RoomRow } from './RoomList'
import './game-map.css'

const HELP: ScreenHelp = { topic: 'room', items: [
  '문을 끌어 다른 방의 문에 놓으면 두 방이 이어집니다. 문에서 화살표 키로 이을 문을 고르고 Enter로 잇습니다.',
  '「모닥불」을 방에 놓으면 쓰러졌을 때 그 자리에서 다시 시작합니다. 초록 깃발은 게임이 시작하는 자리입니다.',
  '「Godot에서 해 보기」를 누르면 바뀐 방이 모두 게임에 들어가고 시작 방부터 열립니다.',
  '방을 두 번 누르면 방 편집기가 열립니다. 화살표 키로 고른 방이나 깃발을 옮깁니다.'
] }
const OPENS = { 'enemy-clear': '적을 다 잡으면', task: '방 목표를 이루면', key: '열쇠', switch: '스위치' } as const
/** How far from a door, on the screen, a line still takes it. */
const REACH = 22
const arrowOf = (key: string): Point | null => ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Point>)[key] ?? null
const noteOf = ({ note }: RoomRow): string => note === ROOM_FIRST_PUBLISH_NOTICE ? '해 보기를 누르면 게임에 들어감' : note
const doorName = (door?: GameMapDoor): string => !door ? '문' : isEditorExitName(door.id) ? door.name : `문 「${door.name}」`
/** Which way a line leaves a door: out over the nearest edge, and only sideways in a room seen from the side. */
function wayOut({ at: [x, y] }: GameMapDoor, { size: [width, height], view }: GameMapRoom): Point {
  const side: Point = x < width / 2 ? [-1, 0] : [1, 0]
  if (view === 'side' || Math.min(x, width - x) <= Math.min(y, height - y)) return side
  return y < height / 2 ? [0, -1] : [0, 1]
}

/** Follows one press: `move` once it left its spot, then `end`; `click` when it never did. */
function press(event: PointerEvent, { move, end, click }: { move?: (event: globalThis.PointerEvent, dx: number, dy: number) => void; end?: (event: globalThis.PointerEvent | null) => void; click?: () => void }) {
  if (event.button) return
  event.stopPropagation()
  const { clientX, clientY, pointerId } = event
  let moved = false
  const onMove = (next: globalThis.PointerEvent) => {
    if (next.pointerId !== pointerId) return
    if (!moved && Math.hypot(next.clientX - clientX, next.clientY - clientY) < 4) return
    moved = true
    move?.(next, next.clientX - clientX, next.clientY - clientY)
  }
  const stop = () => {
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', onUp)
    removeEventListener('pointercancel', onCancel)
    removeEventListener('keydown', onKey, true)
  }
  const onUp = (next: globalThis.PointerEvent) => {
    if (next.pointerId !== pointerId) return
    stop()
    if (moved) end?.(next)
    else click?.()
  }
  const onCancel = () => { stop(); if (moved) end?.(null) }
  const onKey = (next: globalThis.KeyboardEvent) => { if (next.key === 'Escape') { next.stopPropagation(); onCancel() } }
  addEventListener('pointermove', onMove)
  addEventListener('pointerup', onUp)
  addEventListener('pointercancel', onCancel)
  addEventListener('keydown', onKey, true)
}

function wire(a: Point, b: Point, aWay: Point, bWay: Point): string {
  // A line that turns back past its own room bows below the doors, or it would lie flat on itself.
  const back = aWay[0] * (b[0] - a[0]) < 0 || bWay[0] * (a[0] - b[0]) < 0
  const bow = back && aWay[0] && bWay[0] ? Math.max(0, 90 - Math.abs(b[1] - a[1])) : 0
  const pulled = (at: Point, way: Point): Point => {
    const pull = Math.max(40, Math.abs(way[0] ? b[0] - a[0] : b[1] - a[1]) / 2)
    return [at[0] + way[0] * pull, at[1] + way[1] * pull + bow]
  }
  return `M${a}C${pulled(a, aWay)} ${pulled(b, bWay)} ${b}`
}

function CampfireIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2c1 3 4 4.500 4 8a4 4 0 0 1-8 0c0-1.500.8-2.500 1.600-3.200C8 8 8.500 8.500 9 8.500 9.800 7 9 4.500 10 2Z" fill="#ffaf62" /><path d="m3 14 14 4M17 14 3 18" stroke="#b98a5e" strokeWidth="2" strokeLinecap="round" /></svg>
}
function FlagIcon() {
  return <svg viewBox="0 0 20 24" aria-hidden="true"><path d="M4 23V2" stroke="#fff" strokeWidth="2" strokeLinecap="round" /><path d="M5 2.500h12l-3 4 3 4H5Z" fill="#58c478" /></svg>
}

function ItemPicture({ gameId, name, title }: { gameId: string; name: string; title: string }) {
  const thumb = useThumb(gameId, 'registered', name, '')
  return thumb ? <img src={thumb.image} alt={title} style={{ imageRendering: thumb.display ? 'auto' : undefined }} /> : <span>{title}</span>
}

/** The room as it was last drawn, or the cells one can walk on while it has no picture yet. */
export function RoomPicture({ gameId, room }: { gameId: string; room: GameMapRoom }) {
  const [image, setImage] = useState<string | null>(null)
  const stamp = room.picture?.stamp
  useEffect(() => {
    let alive = true
    if (stamp === undefined) return
    window.wb.makerMapPicture(gameId, room.name).then((next) => { if (alive) setImage(next) }, () => undefined)
    return () => { alive = false }
  }, [gameId, room.name, stamp])
  const share = (value: number, of: number) => `${value / of * 100}%`
  if (room.picture && image) return <img src={image} alt="" draggable={false} style={{
    imageRendering: room.picture.display ? 'auto' : undefined,
    left: share(room.picture.at[0], room.size[0]), top: share(room.picture.at[1], room.size[1]),
    width: share(room.picture.size[0], room.size[0]), height: share(room.picture.size[1], room.size[1]) }} />
  const pass = room.layout?.pass
  if (!pass || room.view === 'quarter') return null
  return <svg viewBox={`0 0 ${pass[0].length} ${pass.length}`} preserveAspectRatio="none" aria-hidden="true">
    {pass.flatMap((row, y) => [...row.matchAll(/#+|=+/g)].map((run) => <rect key={`${run.index}-${y}`} x={run.index} y={y} width={run[0].length}
      height={run[0][0] === '#' ? 1.02 : 0.4} />))}
  </svg>
}

/** `over`: the top of the thing it belongs to, above which it goes when there is no room under it. */
interface Menu { at: Point; label: string; items: ReactNode; from?: string; over?: number }

/** What can be done with the thing just pressed, beside it. */
function MapMenu({ menu, onClose }: { menu: Menu; onClose: (back: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height, offsetParent: stage } = box.current!
    if (!stage) return
    const inside = (value: number, most: number) => Math.max(8, Math.min(most - 8, value))
    // The tools at the bottom stay in reach.
    const tray = stage.querySelector<HTMLElement>('.gm-tray')
    const lowest = (tray?.offsetTop ?? stage.clientHeight) - height
    const top = menu.over !== undefined && menu.at[1] > lowest - 8 && menu.over - height >= 8 ? menu.over - height : menu.at[1]
    setStyle({ left: inside(menu.at[0] - width / 2, stage.clientWidth - width), top: inside(top, lowest) })
  }, [menu])
  // Once it is placed: a hidden button takes no focus.
  useLayoutEffect(() => {
    if (style.visibility !== 'hidden') box.current!.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [style])
  return <div ref={box} className="gm-menu" role="group" aria-label={menu.label} style={style} onPointerDown={(event) => event.stopPropagation()}
    onKeyDown={(event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(true); return }
      const step = arrowOf(event.key)
      if (!step) return
      event.preventDefault()
      const buttons = [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[(at + step[0] + step[1] + buttons.length) % buttons.length]?.focus()
    }}>{menu.items}</div>
}

type RestFlag = { room: string; at: Point }
type Carried = { kind: 'room' | 'rest'; at: Point }

export function GameMapScreen({ gameId, startAt, onOpen, onCreate, onCharacter, onGameScreen }: {
  gameId: string
  /** Opened at this room, or at a door of it. */
  startAt?: { room: string; door?: string }
  onOpen: (row: Pick<RoomRow, 'name' | 'registered' | 'draft'>) => void
  /** 「AI로 만들기」: the form that asks for a room's concept. */
  onCreate: () => void
  onCharacter: (name: string) => void
  onGameScreen: () => void
}) {
  useScreenHelp(HELP)
  const { overview, error: overviewError } = useAssetOverview(gameId, true)
  const [map, setMap] = useState<GameMap | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [chosen, setChosen] = useState<{ scene: string; edit: Extract<GameMapEdit, { kind: 'start' }> } | null>(null)
  const [pick, setPick] = useState<string | null>(startAt?.room ?? null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [sizing, setSizing] = useState<Point | null>(null)
  const views = useSessionSlot('game-map-view', () => new Map<string, { x: number; y: number; zoom: number } | null>())
  const [view, setViewState] = useState(views.get(gameId) ?? null)
  const setView = (next: typeof view) => { views.set(gameId, next); setViewState(next) }
  const filters = useSessionSlot('room-list-filters', () => new Map<string, RoomFilter | null>())
  const [filter, setFilterState] = useState(filters.get(gameId) ?? null)
  const setFilter = (next: RoomFilter | null) => { filters.set(gameId, next); setFilterState(next) }

  const addon = usePlayAddon(gameId, setNotice)
  const stage = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState<Point>([0, 0])
  useLayoutEffect(() => {
    const element = stage.current!
    const watch = new ResizeObserver(() => setArea([element.clientWidth, element.clientHeight]))
    watch.observe(element)
    return () => watch.disconnect()
  }, [])

  const read = useRef(0)
  const load = useCallback(() => {
    const request = ++read.current
    window.wb.makerMap(gameId).then((next) => { if (request === read.current) { setMap(next); setError('') } },
      (reason: unknown) => { if (request === read.current) setError(errorText(reason)) })
  }, [gameId])
  // The overview is read again on every change of the game, so the map follows it.
  useEffect(() => { if (overview || overviewError) load() }, [load, overview, overviewError])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 6000)
    return () => clearTimeout(timer)
  }, [notice])

  // What is being dragged, drawn in place of what is saved.
  const [moved, setMoved] = useState<{ name: string; at: Point } | null>(null)
  const [flagAt, setFlagAt] = useState<{ id: string; at: Point } | null>(null)
  const [drawn, setDrawn] = useState<{ from: { room: string; exit: string }; to: Point; end: GameMapEnd | null } | null>(null)
  const [aim, setAim] = useState<{ from: string; to: { room: string; exit: string } } | null>(null)
  const [carried, setCarried] = useState<Carried | null>(null)

  const rows = useMemo(() => new Map(overview ? roomsOf(overview).map((row) => [row.name, row]) : []), [overview])
  const placed = useMemo(() => map ? arrangeRooms(map) : {}, [map])
  const at = (name: string): Point => moved?.name === name ? moved.at : placed[name]
  const rooms = map?.rooms ?? []
  const roomOf = (name: string | null | undefined) => rooms.find((room) => room.name === name)

  const bounds = rooms.length ? (() => {
    const corners = rooms.map(({ name, size }) => [...placed[name], placed[name][0] + size[0], placed[name][1] + size[1]])
    const least = (index: number) => Math.min(...corners.map((corner) => corner[index]))
    const most = (index: number) => Math.max(...corners.map((corner) => corner[index]))
    return [least(0), least(1), most(2), most(3)] as const
  })() : [0, 0, 480, 270] as const
  const fitted = (() => {
    const [width, height] = [bounds[2] - bounds[0], bounds[3] - bounds[1]]
    const zoom = Math.min(0.75, Math.max(0.04, Math.min((area[0] - 120) / width, (area[1] - 200) / height)))
    return { zoom, x: (area[0] - width * zoom) / 2 - bounds[0] * zoom, y: (area[1] - 60 - height * zoom) / 2 - bounds[1] * zoom }
  })()
  const { x: left, y: top, zoom } = view ?? fitted
  const px = ([x, y]: Point): Point => [left + x * zoom, top + y * zoom]
  const inRoom = (room: GameMapRoom, [x, y]: Point): Point => { const [rx, ry] = at(room.name); return px([rx + x, ry + y]) }
  const local = (event: { clientX: number; clientY: number }): Point => {
    const box = stage.current!.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top]
  }
  const world = ([x, y]: Point): Point => [(x - left) / zoom, (y - top) / zoom]
  function zoomBy(factor: number, [x, y]: Point = [area[0] / 2, area[1] / 2]): void {
    const next = Math.min(3, Math.max(0.04, zoom * factor))
    setView({ zoom: next, x: x - (x - left) * next / zoom, y: y - (y - top) * next / zoom })
  }
  const wheel = useRef<(event: WheelEvent) => void>(() => undefined)
  useEffect(() => {
    wheel.current = (event) => {
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) zoomBy(Math.exp(-event.deltaY * 0.01), local(event))
      else setView({ zoom, x: left - event.deltaX, y: top - event.deltaY })
    }
  })
  useEffect(() => {
    const element = stage.current!
    const listen = (event: WheelEvent) => wheel.current(event)
    element.addEventListener('wheel', listen, { passive: false })
    return () => element.removeEventListener('wheel', listen)
  }, [])

  const shownAt = useRef(false)
  useEffect(() => {
    const room = startAt && roomOf(startAt.room)
    // The rooms are drawn once their rows are read too.
    if (!room || shownAt.current || !area[0] || !(overview || overviewError)) return
    shownAt.current = true
    const near = Math.min(1, area[0] / 2 / room.size[0], area[1] / 2 / room.size[1])
    const [x, y] = placed[room.name]
    setView({ zoom: near, x: area[0] / 2 - (x + room.size[0] / 2) * near, y: area[1] / 2 - (y + room.size[1] / 2) * near })
    requestAnimationFrame(() => stage.current?.querySelector<HTMLElement>(`[data-map-id="${startAt.door ? `door-${room.name}-${startAt.door}` : `room-${room.name}`}"]`)?.focus())
  }, [map, area, overview, overviewError])
  function closeMenu(back: boolean): void {
    const from = menu?.from
    setMenu(null)
    if (back && from) stage.current?.querySelector<HTMLElement>(`[data-map-id="${from}"]`)?.focus()
  }
  async function change(edit: GameMapEdit, said = ''): Promise<boolean> {
    const picking = edit.kind === 'reward' && edit.reward && !edit.reward.role ? edit : null
    if (!picking) setMenu(null)
    const request = ++read.current
    try {
      const result = await window.wb.makerMapEdit(gameId, edit)
      if (result.ok) {
        if (request === read.current) setMap(result.map)
        else load()
        // Shown even while an older change is still being read again: this is what was saved.
        if (picking) {
          const room = result.map.rooms.find(r => r.name === picking.room)
          const door = room?.layout?.doors.find(d => d.id === picking.exit)
          const next = room && door && doorMenu(room, door)
          setMenu(current => next && current && current.from === next.from ? next : current)
        }
        setNotice(said)
        return true
      }
      if (result.chosen !== undefined && edit.kind === 'start') setChosen({ scene: result.chosen, edit })
      else setNotice(result.message)
    } catch (reason) { setNotice(errorText(reason)) }
    load()
    return false
  }
  /** Moving one room writes where all stand, so the others do not rearrange themselves. */
  function placeRoom(name: string, to: Point): void {
    if (map?.problem) { setMoved(null); setNotice(map.problem); return }
    const target: Point = [Math.round(to[0]), Math.round(to[1])]
    setMoved({ name, at: target })
    void change({ kind: 'place', rooms: { ...placed, [name]: target } }).then(() => setMoved(null))
  }

  const open = (name: string, registered = false) => onOpen(rows.get(name) ?? { name, registered: registered || !!roomOf(name)?.inGame })
  const play = useRoomsPlay({
    gameId, available: rooms.some(({ layout, inGame }) => !!(layout || inGame)), blocked: busy,
    onRoomsChanged: load, onOpen: open, onNotice: setNotice
  })
  async function link(from: { room: string; exit: string }, to: GameMapEnd): Promise<void> {
    const doorOf = (end: GameMapEnd) => 'exit' in end ? roomOf(end.room)?.layout?.doors.find(({ id }) => id === end.exit) : undefined
    const ways = doorOf(from)?.links.length ?? 0
    const ended = doorOf(from)?.end || doorOf(to)?.end
    await change({ kind: 'link', from, to }, ended ? '두 방을 잇고 그 문의 「여기서 게임 끝」을 지웠습니다' : ways ? '판마다 둘 중 하나로 갑니다' : '오가는 길을 이었습니다')
  }
  /** A new room's door faces the door it is made from; the first room's door leads on to the right. */
  async function makeRoom(copy: string | null, where: Point, door?: { room: string; exit: string }): Promise<void> {
    const source = roomOf(door?.room)
    const side = (source ? where[0] < at(source.name)[0] + source.size[0] / 2 : !rooms.length) ? 'right' : 'left'
    setMenu(null)
    setBusy('방 만드는 중')
    try {
      const made = await window.wb.makerRoomNew(gameId, copy === null ? { door: side } : { copy })
      if (!made.ok) { setNotice(made.message); return }
      const next = await window.wb.makerMap(gameId)
      const room = next.rooms.find(({ name }) => name === made.room)
      if (!room) { load(); return }
      const others = next.rooms.filter(({ name }) => name !== made.room && placed[name]).map(({ name, size }) => ({ at: placed[name], size }))
      const place = freePlace([Math.round(where[0]), Math.round(where[1] - room.size[1] / 2)], room.size, others)
      if (!map?.problem) await change({ kind: 'place', rooms: { ...placed, [made.room]: place } }, `「${room.title}」을 만들었습니다`)
      if (door) await change({ kind: 'link', from: door, to: { room: made.room, side } }, '새 방을 만들어 이었습니다')
      setPick(made.room)
    } catch (reason) { setNotice(errorText(reason)) } finally { setBusy('') }
  }
  async function saveScreen(size: Point): Promise<void> {
    setSizing(size)
    try {
      const saved = await window.wb.setGameScreen(gameId, size)
      if (saved.note) setNotice(saved.note)
      const next = await window.wb.makerMap(gameId)
      setMap(next)
      setSizing(next.screen)
    } catch (reason) {
      setNotice(errorText(reason))
      setSizing(map!.screen)
    }
  }

  const roomAt = (point: Point): GameMapRoom | undefined => {
    const [x, y] = world(point)
    return [...rooms].reverse().find(({ name, size }) => {
      const [rx, ry] = at(name)
      return x >= rx && x <= rx + size[0] && y >= ry && y <= ry + size[1]
    })
  }
  const dropAt = (point: Point): RestFlag | null => {
    const room = roomAt(point)
    if (!room?.layout) return null
    const [x, y] = world(point)
    const [rx, ry] = at(room.name)
    return { room: room.name, at: [Math.round(x - rx), Math.round(y - ry)] }
  }

  const act = (label: ReactNode, onClick: () => void, props: { pressed?: boolean; name?: string; picture?: boolean; disabled?: boolean } = {}) =>
    <button type="button" className={props.picture ? 'gm-picture' : undefined} aria-pressed={props.pressed} aria-label={props.name} disabled={props.disabled} onClick={onClick}>{label}</button>

  function askNew(point: Point, from?: { room: string; exit: string }): void {
    const where = world(point)
    const source = roomOf(from?.room) ?? roomOf(pick) ?? rooms.find(({ layout }) => layout)
    setMenu({ at: point, label: '새 방', from: from ? `door-${from.room}-${from.exit}` : 'add-room', items: <>
      {act(<><i className="gm-blank" />빈 방</>, () => void makeRoom(null, where, from), { picture: true })}
      {source?.layout && act(<><i className="gm-copy"><RoomPicture gameId={gameId} room={source} /></i>「{source.title}」 복사</>,
        () => void makeRoom(source.name, where, from), { picture: true })}
      {!from && act(<><i className="gm-blank gm-ai">AI</i>AI로 만들기</>, onCreate, { picture: true })}
    </> })
  }
  function askRoom(room: GameMapRoom): void {
    setPick(room.name)
    const row = rows.get(room.name)
    const [x, y] = inRoom(room, [room.size[0] / 2, room.size[1]])
    const setup = row?.room?.setup
    const start = row?.room?.start
    // Above the room, clear of its name.
    setMenu({ at: [x, y + 10], over: inRoom(room, [0, 0])[1] - 28, label: room.title, from: `room-${room.name}`, items: <>
      {act('방 열기', () => open(room.name))}
      {room.layout && room.layout.characters.map(({ name, title }) => <button key={name} type="button" className="gm-picture gm-square" aria-label={`${title} 열기`} title={title}
        onClick={() => onCharacter(name)}><ItemPicture gameId={gameId} name={name} title={title} /></button>)}
      {room.layout && act('복사', () => void makeRoom(room.name, [at(room.name)[0], at(room.name)[1] + room.size[1] * 1.5 + 200]))}
      <p className="caption">
        {row && <span><b>{row.state}</b> · {row.stage} · {noteOf(row)}</span>}
        <span>{setup ? `${viewName(setup.view)} · ${setup.size.join('×')}칸` : '시점·크기 미기록'}{start?.tried !== undefined && ` · 시작 방(${start.tried}판 해 보기 장면)`}</span>
        {!row?.draft && <span>{labelForRoom(row?.room)}</span>}
        {room.layout && rooms.some(r => r.layout?.rest) && <span>쓰러지면 마지막으로 지난 모닥불에서 다시 시작합니다. 아직 지나지 않았다면 게임을 시작한 자리로 돌아갑니다.</span>}
        {room.problem && <span className="gm-problem">{room.problem}</span>}
      </p>
    </> })
  }
  function doorMenu(room: GameMapRoom, door: GameMapDoor): Menu {
    const [x, y] = inRoom(room, door.at)
    const here = { room: room.name, exit: door.id }
    const spot = { at: [x, y + 20] as Point, label: `${room.title} ${doorName(door)}`, from: `door-${room.name}-${door.id}` }
    const [link, ...moreLinks] = door.links
    const removes = endRemoves({ link, moreLinks: moreLinks as Required<(typeof door.links)[number]>[], reward: door.reward }, (to) => roomOf(to.room)?.title ?? to.room,
      (name) => map!.items.find((item) => item.name === name)?.title ?? name)
    const end = (on: boolean) => void change({ kind: 'end', ...here, end: on }, on ? '이 문으로 나가면 게임이 끝납니다' : '')
    // What goes is said before it is chosen.
    const askEnd = () => setMenu({ ...spot, items: <>
      <p className="caption">지워지는 것: {removes}</p>
      {act('지우고 끝으로 정하기', () => end(true))}
      {act('그대로 두기', () => closeMenu(true))}
    </> })
    const opens = (value: 'enemy-clear' | 'key' | null) => () => void change({ kind: 'opens', ...here, opens: value })
    return { ...spot, items: <>
      {act('늘 열림', opens(null), { pressed: !door.opens })}
      {act(OPENS['enemy-clear'], opens('enemy-clear'), { pressed: door.opens === 'enemy-clear' })}
      {act(OPENS.key, opens('key'), { pressed: door.opens === 'key' })}
      {act(OPENS.switch, () => door.opens === 'switch' ? closeMenu(true) : open(room.name), { pressed: door.opens === 'switch', name: door.opens === 'switch' ? undefined : '스위치. 방에서 고르기' })}
      <hr />
      {act('여기서 게임 끝', () => door.end ? end(false) : removes ? askEnd() : end(true), { pressed: !!door.end })}
      {door.links.length > 0 && <>
        {map!.items.length > 0 && <hr />}
        {map!.items.map(({ name, title }) => {
          const on = door.reward?.asset === name
          return <button key={name} type="button" className="gm-picture gm-square" aria-pressed={on} aria-label={`문 보상 ${title}`} title={`문 보상 ${title}`}
            onClick={() => void change({ kind: 'reward', ...here, reward: on ? null : { asset: name } })}><ItemPicture gameId={gameId} name={name} title={title} /></button>
        })}
        {door.reward && act('열쇠로 쓰기', () => void change({ kind: 'reward', ...here,
          reward: { asset: door.reward!.asset, ...(door.reward!.role !== 'key' && { role: 'key' as const }) } }), { pressed: door.reward.role === 'key' })}
        <hr />
        {door.links.map((to) => act(`${door.links.length > 1 ? `「${roomOf(to.room)?.title ?? to.room}」 ` : ''}선 떼기`, () => void change({ kind: 'unlink', from: here, to })))}
      </>}
    </> }
  }

  const doorsBut = (name: string) => rooms.filter((room) => room.name !== name).flatMap((room) => (room.layout?.doors ?? []).map((door) => ({ room: room.name, exit: door.id })))
  function pullDoor(event: PointerEvent, room: GameMapRoom, door: GameMapDoor): void {
    const from = { room: room.name, exit: door.id }
    const endAt = (point: Point): GameMapEnd | null => {
      let best: { end: GameMapEnd; far: number } | null = null
      for (const other of rooms) {
        if (other.name === room.name) continue
        for (const target of other.layout?.doors ?? []) {
          const [x, y] = inRoom(other, target.at)
          const far = Math.hypot(x - point[0], y - point[1])
          if (far < REACH && (!best || far < best.far)) best = { end: { room: other.name, exit: target.id }, far }
        }
      }
      if (best) return best.end
      const over = roomAt(point)
      return over?.layout && over.name !== room.name ? { room: over.name, side: world(point)[0] < at(over.name)[0] + over.size[0] / 2 ? 'left' : 'right' } : null
    }
    press(event, {
      click: () => setMenu(doorMenu(room, door)),
      move: (next) => { setMenu(null); const point = local(next); setDrawn({ from, to: point, end: endAt(point) }) },
      end: (next) => {
        setDrawn(null)
        if (!next) return
        const point = local(next)
        const end = endAt(point)
        if (end) void link(from, end)
        else if (!roomAt(point)) askNew(point, from)
      }
    })
  }
  function doorKey(event: KeyboardEvent, room: GameMapRoom, door: GameMapDoor): void {
    const step = arrowOf(event.key)
    const id = `${room.name}-${door.id}`
    if (step) {
      event.preventDefault()
      const targets = doorsBut(room.name)
      if (!targets.length) return
      const now = aim?.from === id ? targets.findIndex(({ room: name, exit }) => name === aim.to.room && exit === aim.to.exit) : step[0] + step[1] > 0 ? -1 : 0
      setAim({ from: id, to: targets[(now + step[0] + step[1] + targets.length) % targets.length] })
    } else if (event.key === 'Enter' && aim?.from === id) {
      event.preventDefault()
      setAim(null)
      void link({ room: room.name, exit: door.id }, aim.to)
    } else if (event.key === 'Escape') setAim(null)
  }

  function pullFlag(event: PointerEvent, id: string, spot: Point, drop: (to: RestFlag) => void, click: () => void): void {
    press(event, { click,
      move: (_, dx, dy) => { setMenu(null); setFlagAt({ id, at: [spot[0] + dx, spot[1] + dy] }) },
      end: (next) => {
        setFlagAt(null)
        const to = next && dropAt([spot[0] + next.clientX - event.clientX, spot[1] + next.clientY - event.clientY - 4])
        if (to) drop(to)
      } })
  }
  /** Arrow keys: along the floor of its room, and up or down to the room before or after. */
  function flagKey(event: KeyboardEvent, room: GameMapRoom, feet: Point, put: (to: RestFlag) => void): void {
    const step = arrowOf(event.key)
    if (!step) return
    event.preventDefault()
    if (step[0] || room.view !== 'side' && !event.altKey) {
      const by = event.shiftKey ? 64 : 16
      put({ room: room.name, at: [feet[0] + step[0] * by, room.view === 'side' ? feet[1] - 1 : feet[1] + step[1] * by] })
      return
    }
    const list = rooms.filter(({ layout }) => layout)
    const next = list[(list.indexOf(room) + step[1] + list.length) % list.length]
    put({ room: next.name, at: [next.size[0] / 4, next.size[1] / 2] })
  }
  const putRest = (to: RestFlag, from?: string) => void change({ kind: 'rest', ...to, ...(from !== undefined && { from }) })
  const putStart = (to: RestFlag) => void change({ kind: 'start', ...to })

  function pullPiece(event: PointerEvent, kind: Carried['kind'], drop: (point: Point) => void): void {
    press(event, {
      move: (next) => { setMenu(null); setCarried({ kind, at: local(next) }) },
      end: (next) => { setCarried(null); if (next) drop(local(next)) },
      click: () => kind === 'room' ? askNew([area[0] / 2, area[1] / 2]) : addRest()
    })
  }
  function addRest(): void {
    const room = [roomOf(pick), ...rooms].find((entry) => entry?.layout && !entry.layout.rest)
    if (!room) { setNotice('모닥불을 놓을 방이 없습니다'); return }
    void change({ kind: 'rest', room: room.name, at: [room.size[0] * 0.4, room.size[1] / 2] }, `「${room.title}」에 모닥불을 놓았습니다. 화살표 키로 옮깁니다`)
      .then((ok) => { if (ok) requestAnimationFrame(() => stage.current?.querySelector<HTMLElement>(`[data-map-id="rest-${room.name}"]`)?.focus()) })
  }

  const startRoom = roomOf(map?.start?.room)
  const linkedTo = new Set(rooms.flatMap(({ layout }) => layout?.doors.flatMap(({ links }) => links.map(({ room }) => room)) ?? []))
  const hero = startRoom?.layout?.heroes[0]
  /** A second start only where the hero can also arrive through a door; a room played on its own keeps its hero. */
  const extra = map?.start ? rooms.filter(({ name, layout }) => !!layout && (name === map.start!.room ? layout.heroes.length > 1 : layout.heroes.length > 0 && linkedTo.has(name))) : []
  const lines = rooms.flatMap((room) => (room.layout?.doors ?? []).flatMap((door) => door.links.flatMap((to) => {
    const other = roomOf(to.room)
    const end = other?.layout?.doors.find(({ id }) => id === to.exit)
    if (!other || !end) return []
    const both = end.links.some((back) => back.room === room.name && back.exit === door.id)
    // A line drawn from both doors is one line.
    if (both && `${room.name}\n${door.id}` > `${other.name}\n${end.id}`) return []
    return [{ room, door, other, end, both, many: door.links.length > 1 || end.links.length > 1 }]
  })))
  const lost = map ? lostEnds(map) : []
  const falls = map && pick && roomOf(pick)?.layout ? returnsTo(map, pick) : undefined
  const fallWords = falls === undefined || !map?.start ? null : falls === null ? '시작에서 이어지지 않음' : falls === 'door' ? '쓰러지면 들어온 문에서'
    : falls === 'start' ? '시작 방에서 오면 · 시작 깃발에서' : falls.room === pick ? '시작 방에서 오면 · 이 모닥불에서' : `시작 방에서 오면 · 「${roomOf(falls.room)?.title}」의 모닥불에서`
  const imported = overview ? [...overview.registered, ...overview.makes.filter((row) => row.inGame)] : []

  const sizes = map ? screenStops(map.screen) : []
  const frameRoom = startRoom ?? rooms.find(({ layout }) => layout)
  // Without a room the frame stands where the first one will.
  const frame = sizing && (!frameRoom ? { at: [0, 0] as Point, size: sizing } : (() => {
    const feet = hero?.at ?? [0, frameRoom.size[1]]
    const inside = (value: number, room: number, shown: number) => room <= shown ? (room - shown) / 2 : Math.max(0, Math.min(room - shown, value))
    const y = frameRoom.view === 'side' ? feet[1] + 32 - sizing[1] : feet[1] - sizing[1] / 2
    return { at: [inside(feet[0] - sizing[0] / 2, frameRoom.size[0], sizing[0]), inside(y, frameRoom.size[1], sizing[1])] as Point, size: sizing }
  })())
  function pullScreen(event: PointerEvent): void {
    const from = sizing!
    let last = from
    press(event, {
      move: (_, dx, dy) => {
        const want: Point = [from[0] + dx / zoom * 2, from[1] - dy / zoom * 2]
        last = [...sizes].sort((a, b) => Math.hypot(a[0] - want[0], a[1] - want[1]) - Math.hypot(b[0] - want[0], b[1] - want[1]))[0]
        setSizing(last)
      },
      end: (next) => { if (next && last.join() !== map!.screen.join()) void saveScreen(last); else if (!next) setSizing(from) }
    })
  }

  const states = rooms.flatMap(({ name }) => rows.get(name) ?? [])
  const changed = states.filter((row) => row.room?.pending).length
  const newDoor = drawn?.end && 'side' in drawn.end ? drawn.end.room : null
  const hot = drawn?.end && 'exit' in drawn.end ? drawn.end : aim?.to ?? null

  return <div className="game-map">
    <ScreenHeader title="게임 지도" meta={map && `방 ${rooms.length}개`}
      actions={<>
        <div className="ah-filters gm-filters" role="group" aria-label="상태로 걸러 보기">
          <button type="button" aria-pressed={filter === null} onClick={() => setFilter(null)}>전체 {states.length}</button>
          {ROOM_FILTERS.map((state) => <button type="button" key={state} aria-pressed={filter === state} onClick={() => setFilter(state)}>{state} {states.filter((row) => row.state === state).length}</button>)}
        </div>
        <Button variant="segment" onClick={onGameScreen}>게임 화면</Button>
        <GameCodeHandoff key={gameId} gameId={gameId} /></>}
      primary={<>
        {changed > 0 && <span className="gm-pending">누르면 바뀐 방 {changed}개를 게임에 넣습니다</span>}
        {play.button}
      </>} />
    {map?.ownScene !== undefined && <p className="gm-strip" role="status"><b>이 게임은 코드가 정합니다.</b> 여기서 정한 값은 게임에 나오지 않을 수 있습니다. 위의 「코드 AI에게 보낼 글」을 복사해 코드 AI에게 보내세요.</p>}
    <div className="gm-addon"><PlayAddonUpdate gameId={gameId} features={map && map.screen[0] >= 960 && map.screen[1] >= 540 ? ['ownScreen'] : []} anyOld install={false} addon={addon} /></div>
    {map?.problem && <p className="gm-strip gm-problem" role="alert">{map.problem}</p>}
    {lost.length > 0 && <p className="gm-strip gm-problem" role="alert">{lost.map(({ title }) => `「${title}」`).join(', ')} 방에 게임의 끝이 있지만 시작 방에서 갈 수 없습니다. 문을 이어 주세요.</p>}
    <section ref={stage} className="gm-stage" aria-label="이 게임의 방" onKeyDown={(event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        void change({ kind: event.shiftKey ? 'redo' : 'undo' })
      }
    }} onPointerDown={(event) => {
      setMenu(null)
      press(event, { move: (_, dx, dy) => setView({ zoom, x: left + dx, y: top + dy }), click: () => setPick(null) })
    }} onDoubleClick={(event) => { if (event.target === event.currentTarget) askNew(local(event)) }}>
      {/* Opening a room depends on its row (a request still being written opens its form), so the rooms wait for it. */}
      {area[0] > 0 && map && (overview || overviewError) && <>
        <svg className="gm-wires">
          {lines.map(({ room, door, other, end, both, many }) => {
            const path = wire(inRoom(room, door.at), inRoom(other, end.at), wayOut(door, room), wayOut(end, other))
            return <g key={`${room.name}-${door.id}-${other.name}-${end.id}`}>
              <path d={path} className="gm-wire-hit" onPointerDown={(event) => press(event, { click: () => setMenu({ at: local(event), label: '선', items:
                act('선 떼기', () => void change({ kind: 'unlink', from: { room: room.name, exit: door.id }, to: { room: other.name, exit: end.id } })) }) })} />
              <path d={path} className="gm-wire-edge" />
              <path d={path} className="gm-wire" data-many={many || undefined} data-one-way={!both || undefined} />
            </g>
          })}
        </svg>
        {rooms.map((room) => {
          const row = rows.get(room.name)
          const [x, y] = px(at(room.name))
          const dim = filter !== null && row?.state !== filter
          const makes = !room.layout
          const pending = !makes && row?.room?.pending && row.state === '내 차례'
          return <div key={room.name} className="gm-room" data-room={room.name} data-making={makes || undefined} data-dim={dim || undefined} data-picked={pick === room.name || undefined}
            data-target={(drawn?.end?.room === room.name || newDoor === room.name) || undefined}
            style={{ left: x, top: y, width: room.size[0] * zoom, height: room.size[1] * zoom }}>
            <button type="button" className="gm-card" style={makes ? undefined : { background: room.backdrop ?? map.clearColor }} data-map-id={`room-${room.name}`} aria-label={`${room.title} 방${makes && row ? `, ${row.stage}, ${row.state}` : ''}`}
              onPointerDown={(event) => press(event, {
                click: () => askRoom(room),
                move: (_, dx, dy) => { setMenu(null); setMoved({ name: room.name, at: [placed[room.name][0] + dx / zoom, placed[room.name][1] + dy / zoom] }) },
                end: (next) => next ? placeRoom(room.name, [placed[room.name][0] + (next.clientX - event.clientX) / zoom, placed[room.name][1] + (next.clientY - event.clientY) / zoom]) : setMoved(null)
              })}
              onDoubleClick={() => open(room.name)}
              onKeyDown={(event) => {
                const step = arrowOf(event.key)
                if (event.key === 'Enter') { event.preventDefault(); askRoom(room) }
                if (!step) return
                event.preventDefault()
                const by = (event.shiftKey ? 40 : 8) / zoom
                placeRoom(room.name, [at(room.name)[0] + step[0] * by, at(room.name)[1] + step[1] * by])
              }}>
              <RoomPicture gameId={gameId} room={room} />
            </button>
            <span className="gm-name"><span>{room.title}</span>
              {pending ? <span className="gm-state" data-state={row.state}>{row.note}</span> : null}
            </span>
            {!pending && row && (makes || row.state !== '할 일 없음') && <span className="gm-state" data-state={row.state}>{row.state}{!makes && <small> {noteOf(row)}</small>}</span>}
            {makes && row && <span className="gm-stagename">{row.stage}</span>}
          </div>
        })}
        <svg className="gm-wires gm-front">
          {drawn && (() => {
            const room = roomOf(drawn.from.room)!
            const door = room.layout!.doors.find(({ id }) => id === drawn.from.exit)!
            const other = hot && roomOf(hot.room)
            const end = other?.layout?.doors.find(({ id }) => id === hot!.exit)
            const to = other && end ? inRoom(other, end.at) : drawn.to
            const from = inRoom(room, door.at)
            return <path className="gm-wire" data-drawn d={wire(from, to, wayOut(door, room), other && end ? wayOut(end, other) : [to[0] > from[0] ? -1 : 1, 0])} />
          })()}
        </svg>
        {rooms.flatMap((room) => (room.layout?.doors ?? []).map((door) => {
          const [x, y] = inRoom(room, door.at)
          const words = [door.end && '게임 끝', door.links.length > 1 && (door.links.length === 2 ? '둘 중 하나' : `${door.links.length}곳 중 하나`), door.opens && OPENS[door.opens]].filter(Boolean).join(' · ')
          const reward = door.reward && map.items.find(({ name }) => name === door.reward!.asset)
          const key = door.reward?.role === 'key'
          const use = reward && `보상 ${reward.title} · ${key ? '문을 여는 열쇠' : '일반 아이템'}`
          return <button title={use} key={`${room.name}-${door.id}`} type="button" className="gm-door" data-map-id={`door-${room.name}-${door.id}`} data-linked={door.links.length > 0 || undefined} data-shut={!!door.opens || undefined} data-end={door.end}
            data-small={(!door.end && pick !== room.name && room.size[0] * zoom < 320) || undefined}
            data-hot={(hot?.room === room.name && hot.exit === door.id) || undefined} style={{ left: x, top: y }}
            aria-label={`${room.title} ${doorName(door)}${words ? `, ${words}` : ''}${use ? `, ${use}` : ''}${aim?.from === `${room.name}-${door.id}` ? `, 「${roomOf(aim.to.room)?.title}」 ${doorName(roomOf(aim.to.room)?.layout?.doors.find(({ id }) => id === aim.to.exit))} 고름` : ''}`}
            onPointerDown={(event) => pullDoor(event, room, door)} onClick={(event) => { if (!event.detail) setMenu(doorMenu(room, door)) }}
            onKeyDown={(event) => doorKey(event, room, door)} onBlur={() => { if (aim) setAim(null) }}>
            {words && <span className="gm-words">{words}</span>}
            {reward && <i className="gm-reward"><ItemPicture gameId={gameId} name={reward.name} title={reward.title} />
              {key && <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="5" cy="5" r="3" /><path d="M7 7l7 7m-5-5 2-2m1 5 2-2" />
              </svg>}</i>}
          </button>
        }))}
        {rooms.flatMap((room) => (room.layout?.ends ?? []).map(({ title, at: feet }, index) => {
          const [x, y] = inRoom(room, feet)
          const id = `end-${room.name}-${index}`
          const ask = () => setMenu({ at: [x, y + 8], label: `${title} 게임 끝`, from: id, items: act('방 열기', () => open(room.name)) })
          return <button key={id} type="button" className="gm-end" data-map-id={id} aria-label={`${room.title}, ${title} 쓰러뜨리면 게임 끝`} style={{ left: x, top: y }}
            onPointerDown={(event) => press(event, { click: ask })} onClick={(event) => { if (!event.detail) ask() }}>쓰러뜨리면 게임 끝</button>
        }))}
        {rooms.flatMap((room) => {
          if (!room.layout?.rest) return []
          const id = `rest-${room.name}`
          const spot = inRoom(room, room.layout.rest)
          const [x, y] = flagAt?.id === id ? flagAt.at : spot
          const ask = () => setMenu({ at: [spot[0], spot[1] + 8], label: '모닥불', from: id, items: act('치우기', () => void change({ kind: 'rest', room: room.name, at: null })) })
          return <button key={id} type="button" className="gm-flag" data-map-id={id} aria-label={`${room.title} 모닥불`} style={{ left: x, top: y }}
            onPointerDown={(event) => pullFlag(event, id, spot, (to) => putRest(to, room.name), ask)} onClick={(event) => { if (!event.detail) ask() }}
            onKeyDown={(event) => { if (event.key === 'Delete' || event.key === 'Backspace') void change({ kind: 'rest', room: room.name, at: null }); else flagKey(event, room, room.layout!.rest!, (to) => putRest(to, room.name)) }}><CampfireIcon /></button>
        })}
        {startRoom && (() => {
          const feet = hero?.at ?? [startRoom.size[0] / 4, startRoom.size[1] / 2] as Point
          const spot = inRoom(startRoom, feet)
          const [x, y] = flagAt?.id === 'start' ? flagAt.at : spot
          return <button type="button" className="gm-flag gm-start" data-map-id="start" style={{ left: x, top: y }}
            aria-label={`시작 자리, 「${startRoom.title}」${map.start!.pending ? ', 해 보기를 누르면 여기서 시작' : ''}`}
            onPointerDown={(event) => pullFlag(event, 'start', spot, putStart, () => setPick(startRoom.name))}
            onKeyDown={(event) => flagKey(event, startRoom, feet, putStart)}><FlagIcon />
            {map.start!.pending ? <span className="gm-words">해 보기를 누르면 여기서 시작</span> : !hero && <span className="gm-words">주인공 없음</span>}</button>
        })()}
        {extra.map((room) => {
          const id = `extra-${room.name}`
          const own = room.name === map.start!.room
          const [x, y] = inRoom(room, room.layout!.heroes[own ? 1 : 0].at)
          const ask = () => setMenu({ at: [x, y + 8], label: '시작이 또 있음', from: id, items: own ? act('방에서 하나만 남기기', () => open(room.name)) : <>
            {act('여기를 시작으로', () => void change({ kind: 'start', room: room.name }))}
            {act('치우기', () => void change({ kind: 'remove-hero', room: room.name }))}</> })
          return <button key={id} type="button" className="gm-flag gm-start gm-extra" data-map-id={id} aria-label={`${room.title}에 시작이 또 있음`} style={{ left: x, top: y }}
            onPointerDown={(event) => press(event, { click: ask })} onClick={(event) => { if (!event.detail) ask() }}><FlagIcon /><span className="gm-words">시작이 또 있음</span></button>
        })}
        {fallWords && (() => {
          const room = roomOf(pick)!
          const [x, y] = inRoom(room, room.size)
          return <span className="gm-fall" data-lost={falls === null || undefined} style={{ left: x, top: y + 6 }}>{fallWords}</span>
        })()}
        {frame && (() => {
          const [x, y] = frameRoom ? inRoom(frameRoom, frame.at) : px(frame.at)
          const own = sizes.findIndex((size) => size.join() === frame.size.join())
          return <div className="gm-frame" style={{ left: x, top: y, width: frame.size[0] * zoom, height: frame.size[1] * zoom }}>
            <span>{frame.size.join('×')}</span>
            <button type="button" className="gm-handle" role="slider" aria-label="게임 화면 크기" aria-valuemin={0} aria-valuemax={sizes.length - 1} aria-valuenow={own} aria-valuetext={frame.size.join('×')}
              onPointerDown={pullScreen} onKeyDown={(event) => {
                const step = arrowOf(event.key)
                if (!step) return
                event.preventDefault()
                const next = sizes[own + (step[0] || -step[1])]
                if (next) void saveScreen(next)
              }} />
          </div>
        })()}
        {frame && frameRoom && <figure className="gm-window">
          <div style={{ aspectRatio: `${frame.size[0]} / ${frame.size[1]}` }}>
            <div style={{ background: frameRoom.backdrop ?? map.clearColor, left: `${-frame.at[0] / frame.size[0] * 100}%`, top: `${-frame.at[1] / frame.size[1] * 100}%`,
              width: `${frameRoom.size[0] / frame.size[0] * 100}%`, height: `${frameRoom.size[1] / frame.size[1] * 100}%` }}><RoomPicture gameId={gameId} room={frameRoom} /></div>
          </div>
          <figcaption>게임에서 한 번에 보이는 만큼 · {frame.size.join('×')}</figcaption>
        </figure>}
        {!rooms.length && <p className="gm-empty">아직 방이 없습니다. 「방」을 끌어 놓으세요.</p>}
      </>}
      {(!map || !overview) && !error && !overviewError && <p className="gm-empty" role="status"><Spinner /> 불러오는 중…</p>}
      {(error || overviewError) && <p className="gm-empty" role="alert">{error || overviewError}</p>}
      {menu && <MapMenu menu={menu} onClose={closeMenu} />}
      {carried && <span className="gm-ghost" style={{ left: carried.at[0], top: carried.at[1] }}>{carried.kind === 'rest' ? <CampfireIcon /> : <i className="gm-blank" />}</span>}
      <p className="gm-notice" role="status">{notice}</p>
      <div className="gm-tray" role="toolbar" aria-label="지도 도구" onPointerDown={(event) => event.stopPropagation()}>
        <button type="button" className="gm-piece" data-map-id="add-room" onPointerDown={(event) => pullPiece(event, 'room', (point) => askNew(point))}
          onClick={(event) => { if (!event.detail) askNew([area[0] / 2, area[1] / 2]) }}><Icon name="plus" />방</button>
        <button type="button" className="gm-piece" disabled={!rooms.some(({ layout }) => layout)} onPointerDown={(event) => pullPiece(event, 'rest', (point) => {
          const to = dropAt(point)
          if (to) putRest(to)
          else setNotice('모닥불은 방 안에 놓으세요')
        })} onClick={(event) => { if (!event.detail) addRest() }}><CampfireIcon />모닥불</button>
        <button type="button" aria-pressed={!!sizing} disabled={!map} onClick={() => setSizing(sizing ? null : map!.screen)}>화면 {map?.screen.join('×')}</button>
        <button type="button" data-map-id="imported" onClick={() => setMenu({ at: [area[0] / 4, area[1] - 130], label: '이 게임에 가져온 것', from: 'imported', items: <dl>
          {([['map', '방'], ['tileset', '타일셋'], ['material', '재질'], ['wall', '벽 세트'], ['prop', '소품']] as const).map(([kind, label]) =>
            <div key={kind}><dt>{label}</dt><dd>{imported.filter((asset) => asset.kind === kind).length}개</dd></div>)}</dl> })}>가져온 것</button>
        <span className="gm-rule" aria-hidden="true" />
        <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" disabled={!map?.canUndo} onClick={() => void change({ kind: 'undo' })} />
        <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" disabled={!map?.canRedo} onClick={() => void change({ kind: 'redo' })} />
        <button type="button" aria-label="작게" onClick={() => zoomBy(0.8)}>−</button>
        <button type="button" onClick={() => setView(null)}>맞춤</button>
        <button type="button" aria-label="크게" onClick={() => zoomBy(1.25)}>＋</button>
      </div>
    </section>
    {play.dialog}
    {chosen && <ChosenStart scene={chosen.scene} onClose={() => setChosen(null)} onChange={() => {
      setChosen(null)
      void change({ ...chosen.edit, replaceChosen: true })
    }} />}
  </div>
}

/** The user set the main scene themselves: ask before the flag replaces it. */
function ChosenStart({ scene, onChange, onClose }: { scene: string; onChange: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="mk-manage-dialog" aria-label="시작 장면 바꾸기" onClose={onClose}>
    <h2 className="h-card">게임의 시작 장면을 이 방으로 바꿀까요?</h2>
    <p className="caption">지금 시작 장면은 직접 정한 {scene}입니다. 해 보기를 누를 때 바뀝니다.</p>
    <div className="mk-manage-footer">
      <Button autoFocus onClick={() => dialog.current?.close()}>취소</Button>
      <Button onClick={onChange}>이 방으로 바꾸기</Button>
    </div>
  </dialog>
}
