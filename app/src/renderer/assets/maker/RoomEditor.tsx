import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react'
import { mapCanvas, mapCellAt, mapCellPosition, mapLine, mapTerrainName, mapTileHeight, writeMapOutput, type MapPass } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { paintRoomTerrain, roomFootprints, roomPreview, roomRegistrationBlocked, roomSprites, type RoomConflict, type RoomPlacement, type RoomRecoveryChoice, type RoomSnapshot } from '../../../shared/maker/room'
import { renderRoomGround, type RoomImage } from '../../../shared/maker/roomGround'
import { isRecord } from '../../../shared/validators'
import { errorText } from '../../input'
import { Button, ReadBar, ScreenHeader, Spinner, ViewBar } from '../../ui'
import './room.css'

const passLabels = { walk: '걸음', block: '막힘', platform: '발판' } as const
const passMarks = { '.': '걸음', '#': '막힘', '=': '발판' } as const
const zoomLevels = [0.5, 1, 2, 3, 4]
type RoomTool = 'terrain' | 'pass' | 'prop'
type EditTask = { placement: RoomPlacement; confirm: boolean }
type SaveFailure = { message: string; draft: string }

const roomSaves = new Set<Promise<void>>()
declare global { interface Window { wbFlushRoomSaves?: () => Promise<void> } }
async function flushRoomSaves(): Promise<void> {
  await Promise.allSettled(roomSaves)
}

export function NewRoomForm({ gameId, source, sourceSize, onCreated, onCancel }: {
  gameId: string; source: string; sourceSize: RoomPlacement['size']; onCreated: (name: string) => void; onCancel: () => void
}) {
  const [name, setName] = useState('')
  const [size, setSize] = useState<[string, string]>(() => [String(sourceSize[0]), String(sourceSize[1])])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      const result = await window.wb.makerRoomCreate(gameId, source, name, [Number(size[0]), Number(size[1])])
      if (result.ok) onCreated(name)
      else setProblem(result.message ?? '방을 만들 수 없습니다.')
    } catch (error) { setProblem(errorText(error)) }
    finally { setBusy(false) }
  }
  return <form className="room-create" aria-label="이 방으로 새 방" onSubmit={submit}>
    <label>방 이름 <input required pattern="[a-z][a-z0-9_]{1,31}" value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label>가로 칸 수 <input required type="number" min={8} max={128} value={size[0]} onChange={(event) => setSize([event.target.value, size[1]])} /></label>
    <label>세로 칸 수 <input required type="number" min={8} max={128} value={size[1]} onChange={(event) => setSize([size[0], event.target.value])} /></label>
    <Button type="submit" variant="primary" disabled={busy}>빈 방 만들기</Button>
    <Button onClick={onCancel} disabled={busy}>취소</Button>
    {problem && <span role="alert">{problem}</span>}
  </form>
}

interface EditorProps {
  gameId: string; name: string; title?: string; tabs?: ReactNode; actions?: ReactNode
  form?: (sourceSize: RoomPlacement['size']) => ReactNode
  onBack: () => void; onRegistered?: (name: string) => void
}

export function RoomEditor(props: EditorProps) {
  const { gameId, name, title, onBack, tabs, actions } = props
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ attempt: number; room: RoomSnapshot } | null>(null)
  const [problem, setProblem] = useState<{ attempt: number; message: string } | null>(null)
  const reload = () => setAttempt((n) => n + 1)
  useEffect(() => {
    let current = true
    void window.wb.makerRoomOpen(gameId, name).then(
      (room) => { if (current) setLoaded({ attempt, room }) },
      (error: unknown) => { if (current) setProblem({ attempt, message: errorText(error) }) }
    )
    return () => { current = false }
  }, [attempt, gameId, name])
  const [restored, setRestored] = useState<{ attempt: number; room: RoomSnapshot; generation: number } | null>(null)
  async function recover(draft: string, choice?: RoomRecoveryChoice) {
    const room = await window.wb.makerRoomOpen(gameId, name, draft, choice)
    setRestored((previous) => ({ attempt, room, generation: (previous?.generation ?? 0) + 1 }))
  }
  const recovery = restored?.attempt === attempt ? restored : null
  if (loaded?.attempt === attempt) return <RoomWork key={`${attempt}:${recovery?.generation ?? 0}`} {...props}
    initial={recovery?.room ?? loaded.room} onReload={reload} onRecover={recover} />
  return <div className="review-screen" role="region" aria-label="방 편집">
    <ScreenHeader back={{ label: '에셋', onClick: onBack }} title={title ?? name} actions={actions} />
    {tabs && <ViewBar>{tabs}</ViewBar>}
    {problem?.attempt === attempt
      ? <p className="room-message" role="alert">{problem.message} <Button onClick={reload}>다시 읽기</Button></p>
      : <p className="room-message" role="status"><Spinner /> 방을 불러오는 중…</p>}
  </div>
}

function RoomWork({ gameId, name, title, tabs, actions, form, initial, onBack, onReload, onRecover, onRegistered }: EditorProps & {
  initial: RoomSnapshot; onReload: () => void; onRecover: (draft: string, choice?: RoomRecoveryChoice) => Promise<void>
}) {
  const [map, setMap] = useState(initial.placement)
  const [tool, setTool] = useState<RoomTool>('terrain')
  const [terrain, setTerrain] = useState(initial.placement.terrains[0].id)
  const [pass, setPass] = useState<MapPass | 'default'>('block')
  const [propIndex, setPropIndex] = useState(0)
  const [hover, setHover] = useState<Point | null>(null)
  const [grid, setGrid] = useState(false)
  const [showPass, setShowPass] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [published, setPublished] = useState(initial.inGame)
  const [registered, setRegistered] = useState(initial.registered)
  const [notice, setNotice] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [unreadableDraft, setUnreadableDraft] = useState('')
  const [session] = useState(() => crypto.randomUUID())
  const history = useRef<{ undo: RoomPlacement[]; redo: RoomPlacement[] }>({ undo: [], redo: [] })
  const stroke = useRef<{ pointer: number; point: Point | null; remembered: boolean } | null>(null)
  const latest = useRef(initial.placement)
  const save = useRef({ revision: initial.revision, base: initial.placement, pending: [] as EditTask[], running: false, blocked: false, draft: '' })
  const footprints = useMemo(() => roomFootprints(initial.props), [initial.props])
  const settings = initial.settings
  const setData = useMemo(() => map.tilesets.flatMap(({ name, upper, lower }) =>
    initial.tiles[name] ? [{ ...initial.tiles[name], upper, lower }] : []), [initial.tiles, map.tilesets])
  const ground = useMemo(() => renderRoomGround(settings, { terrain: map.terrain, terrains: map.terrains }, setData),
    [settings, map.terrain, map.terrains, setData])
  const sprites = useMemo(() => roomSprites({ ...initial.placement, props: map.props }, initial.props), [initial, map.props])
  const useOriginalGround = map.tilesets.length === 0 && map.terrain === initial.placement.terrain
  const background = (useOriginalGround && initial.originalGround) || ground.image
  const preview = useMemo(() => roomPreview(background, sprites), [background, sprites])
  const tileNames = [...new Set([...Object.keys(initial.tiles), ...map.tilesets.map((link) => link.name), ...(map.unusedTilesets ?? [])])]
  const showOriginal = useOriginalGround && initial.originalPreview
  const passOptions: MapPass[] = settings.view === 'side' ? ['walk', 'block', 'platform'] : ['walk', 'block']
  const locked = failure !== null || publishing || recovering || !!initial.recovery

  async function flush() {
    const queue = save.current
    if (queue.running || queue.blocked) return
    queue.running = true
    setSaving(true)
    try {
      while (queue.pending.length > 0) {
        const task = queue.pending.shift()!
        const result = await window.wb.makerRoomSave(gameId, name, session, queue.revision, task.placement, task.confirm)
        if (!result.ok) throw result
        queue.revision = result.revision
        queue.base = task.placement
      }
      window.wb.makerRoomDraft(gameId, name, session, null, queue.base)
    } catch (error) {
      queue.blocked = true
      setFailure({ message: isRecord(error) && typeof error.message === 'string' ? error.message : errorText(error), draft: queue.draft })
    } finally {
      queue.running = false
      setSaving(false)
    }
  }

  function edit(placement: RoomPlacement, confirm = false) {
    const queue = save.current
    if (queue.blocked) return
    const next = writeMapOutput(placement, footprints)
    try {
      const staged = window.wb.makerRoomDraft(gameId, name, session, next, queue.base)
      if (!staged.ok) throw new Error(staged.message)
      queue.draft = staged.path
    } catch (error) {
      queue.blocked = true
      setFailure({ message: errorText(error), draft: queue.running ? queue.draft : '' })
      return
    }
    latest.current = next
    setMap(next)
    setPublished(false)
    setNotice('')
    const { pending } = queue
    // The newest snapshot includes the preceding brush updates. Keep confirmation as its own write.
    if (!confirm && pending.length > 0 && !pending.at(-1)?.confirm) pending.pop()
    pending.push({ placement: next, confirm })
    if (!queue.running) {
      window.wbFlushRoomSaves ??= flushRoomSaves
      const running = flush()
      roomSaves.add(running)
      void running.finally(() => roomSaves.delete(running))
    }
  }

  async function recover(draft: string, choice?: RoomRecoveryChoice) {
    setRecovering(true)
    setNotice('')
    try { await onRecover(draft, choice) }
    catch (error) {
      setNotice(errorText(error))
      if (!choice) setUnreadableDraft(draft)
    } finally { setRecovering(false) }
  }

  function remember() {
    history.current.undo = [...history.current.undo.slice(-39), latest.current]
    history.current.redo = []
  }
  function undoOrRedo(direction: 'undo' | 'redo') {
    const next = history.current[direction].pop()
    if (!next) return
    history.current[direction === 'undo' ? 'redo' : 'undo'].push(latest.current)
    const { passCheck, ...previous } = next
    edit(latest.current.passCheck ? { ...previous, passCheck: latest.current.passCheck } : previous)
  }

  function paint(cells: Point[]) {
    const current = latest.current
    let next: RoomPlacement
    if (tool === 'terrain') {
      next = paintRoomTerrain(current, cells, terrain)
      if (next === current) return
    } else if (tool === 'pass') {
      const edits = new Map(current.passEdits.map((entry) => [`${entry.x},${entry.y}`, entry]))
      let changed = false
      for (const [x, y] of cells) {
        const key = `${x},${y}`
        if (pass === 'default') changed = edits.delete(key) || changed
        else if (edits.get(key)?.pass !== pass) {
          edits.set(key, { x, y, pass })
          changed = true
        }
      }
      if (!changed) return
      next = { ...current, passEdits: [...edits.values()] }
    } else {
      const prop = current.props[propIndex]
      if (!prop) return
      const [x, y] = cells.at(-1)!
      if (x === prop.x && y === prop.y) return
      next = { ...current, props: current.props.map((entry, i) => i === propIndex ? { ...entry, x, y } : entry) }
    }
    if (stroke.current && !stroke.current.remembered) {
      remember()
      stroke.current.remembered = true
    }
    edit(next)
  }

  function pointAt(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return mapCellAt(settings, (event.clientX - bounds.left) / zoom, (event.clientY - bounds.top) / zoom)
  }
  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || locked || stroke.current) return
    const point = pointAt(event)
    if (!point) return
    event.currentTarget.setPointerCapture(event.pointerId)
    stroke.current = { pointer: event.pointerId, point, remembered: false }
    paint([point])
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const point = pointAt(event)
    setHover((current) => current?.[0] === point?.[0] && current?.[1] === point?.[1] ? current : point)
    const active = stroke.current
    if (!active || active.pointer !== event.pointerId || tool === 'prop' || locked) return
    if (point && (point[0] !== active.point?.[0] || point[1] !== active.point?.[1])) {
      paint(active.point ? mapLine(active.point, point) : [point])
    }
    active.point = point
  }
  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.pointer === event.pointerId) stroke.current = null
  }
  async function publish() {
    if (save.current.running || save.current.blocked) return
    setPublishing(true)
    setNotice('')
    try {
      const result = await window.wb.makerRoomPublish(gameId, name, save.current.revision)
      if (!result.ok) {
        setNotice(result.message ?? '방을 게임에 넣을 수 없습니다.')
        return
      }
      setRegistered(true)
      setPublished(true)
      onRegistered?.(name)
      if (!onRegistered) onReload()
    } catch (error) { setNotice(errorText(error)) }
    finally { setPublishing(false) }
  }

  const gameState = map.passCheck ? '옛 형식에서 온 방 · 지형 통행 확인 필요'
    : published ? '게임에 넣음' : registered ? '게임에 넣은 것과 다름' : '아직 게임에 넣지 않음'
  const hoverTerrain = hover && map.terrains.findIndex((entry) => entry.id === map.terrain[hover[1]][hover[0]])
  const hoverPass = hover && map.pass[hover[1]][hover[0]] as keyof typeof passMarks | null
  const drafts = [...new Set([...(failure?.draft ? [failure.draft] : []), ...initial.drafts])]
  const recovery = initial.recovery
  const [width, height] = ground.image.width > 0 ? [ground.image.width, ground.image.height] : mapCanvas(settings)

  return <div className="review-screen room-screen" role="region" aria-label="방 편집">
    <ScreenHeader back={{ label: '에셋', onClick: onBack }} title={title ?? name} meta={`맵 · ${settings.size.join('×')}칸`}
      status={{ word: 'Godot 장면 없음' }} actions={<>{actions}<Button disabled={locked || saving || !!map.passCheck || registered}
        onClick={() => void publish()}>게임에 넣기</Button></>} primary={<Button variant="primary" disabled>Godot 장면 만들기</Button>} />
    {form?.(map.size)}
    <ViewBar>
      {tabs}
      <div role="group" aria-label="방 편집 도구" className="room-controls">
        <Button aria-pressed={tool === 'terrain'} onClick={() => setTool('terrain')}>지형</Button>
        <Button aria-pressed={tool === 'pass'} onClick={() => { setTool('pass'); setShowPass(true) }}>통행</Button>
      </div>
      <label><input type="checkbox" checked={grid} onChange={(event) => setGrid(event.target.checked)} />칸 맞춤</label>
      <label><input type="checkbox" checked={showPass} onChange={(event) => setShowPass(event.target.checked)} />통행 표시</label>
      <label>배율 <select value={zoom} onChange={(event) => setZoom(Number(event.target.value))}>
        {zoomLevels.map((level) => <option key={level} value={level}>{level * 100}%</option>)}
      </select></label>
    </ViewBar>
    <div className="room-workspace">
      <aside className="room-tools" aria-label="도구 설정">
        {tool !== 'pass' ? <>
          <h2>지형</h2>
          {map.terrains.map((entry, i) => <div className="room-terrain" key={entry.id}>
            <Button aria-pressed={tool === 'terrain' && terrain === entry.id} onClick={() => { setTerrain(entry.id); setTool('terrain') }}>
              <span className="room-swatch" style={{ backgroundColor: entry.color }} />{mapTerrainName(entry, i)}
            </Button>
            <select aria-label={`${mapTerrainName(entry, i)} 기본 통행`} value={entry.pass} disabled={locked}
              onChange={(event) => {
                remember()
                edit({ ...map, terrains: map.terrains.map((item) => item.id === entry.id ? { ...item, pass: event.target.value as MapPass } : item) })
              }}>
              {passOptions.map((option) => <option key={option} value={option}>{passLabels[option]}</option>)}
            </select>
          </div>)}
          {map.passCheck && <Button disabled={locked || saving} onClick={() => {
            const { passCheck, ...confirmed } = latest.current
            edit(confirmed, true)
          }}>통행 확인</Button>}
          {tileNames.length > 0 && <TileLinks names={tileNames} room={map} disabled={locked} onLink={(name, link) => {
            remember()
            const current = latest.current
            const tilesets = [...current.tilesets]
            const index = tilesets.findIndex((entry) => entry.name === name)
            const pair = link === 'unused' ? null : link
            if (index === -1 && pair) tilesets.push(pair)
            if (index !== -1) tilesets.splice(index, 1, ...(pair ? [pair] : []))
            const unusedTilesets = (current.unusedTilesets ?? []).filter((tile) => tile !== name)
            if (link === 'unused') unusedTilesets.push(name)
            edit({ ...current, tilesets, unusedTilesets })
          }} />}
        </> : <>
          <h2>통행 붓</h2>
          {passOptions.map((option) => <Button key={option} aria-pressed={pass === option} onClick={() => setPass(option)}>{passLabels[option]}</Button>)}
          <Button aria-pressed={pass === 'default'} onClick={() => setPass('default')}>기본 통행</Button>
        </>}
      </aside>
      <div className="room-stage">
        <div className="room-stage-pad">
          <div className="room-board" style={{ width: width * zoom, height: height * zoom }}>
            {!showOriginal && <RoomBitmap image={preview.image} zoom={zoom} origin={preview.geometry.origin} />}
            {showOriginal && <img className="room-original" alt="등록된 방 그림" src={initial.originalPreview ?? undefined}
              style={{ left: -map.preview.origin[0] * zoom, top: -map.preview.origin[1] * zoom,
                width: map.preview.size[0] * zoom, height: map.preview.size[1] * zoom }} />}
            <RoomOverlay map={map} initial={initial} zoom={zoom} hover={hover} grid={grid} showPass={showPass}
              propCell={showOriginal && tool === 'prop' ? map.props[propIndex] : undefined}
              onPointerDown={down} onPointerMove={move} onPointerUp={end} onLostPointerCapture={end}
              onPointerLeave={() => setHover(null)} />
          </div>
        </div>
      </div>
      <aside className="room-side" aria-label="방 정보">
        <h2>놓은 프롭</h2>
        <div className="room-props">
          {map.props.length === 0 && <p>놓은 프롭 없음</p>}
          {map.props.map((prop, i) => <Button key={i} aria-pressed={tool === 'prop' && propIndex === i} disabled={locked}
            onClick={() => { setPropIndex(i); setTool('prop') }}>{prop.name} · {prop.x}, {prop.y}</Button>)}
          {tool === 'prop' && <p>옮길 칸을 누르세요.</p>}
        </div>
        {recovery && <section className="room-conflicts" aria-label="작업 초안 충돌">
          <h2>작업 초안 충돌</h2>
          <ul role="list">{recovery.conflicts.map((entry) => {
            const { label, saved, mine } = conflictLabels(entry, map)
            return <li key={entry.id}>
              <p>{label}</p>
              <p>저장된 값 · {saved}</p>
              <p>내 값 · {mine}</p>
              <Button disabled={recovering} onClick={() => void recover(recovery.draft,
                { revision: initial.revision, id: entry.id, use: 'saved' })}>저장된 값 유지</Button>
              <Button disabled={recovering} onClick={() => void recover(recovery.draft,
                { revision: initial.revision, id: entry.id, use: 'mine' })}>{entry.kind === 'prop' && !entry.saved ? '내 프롭 추가' : '내 값 적용'}</Button>
            </li>
          })}</ul>
        </section>}
        <div className="room-game">
          <h2>게임</h2>
          <p>{gameState}</p>
          {registered && <p>{roomRegistrationBlocked}</p>}
          <p>{map.exits.length ? `출구 ${map.exits.length}개` : '출구 없음'}</p>
          {notice && <p role="alert">{notice}</p>}
          {initial.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          {initial.tilesetReviews.map((tile) => <p key={tile}>{tile} · 제작 쪽은 재검수 중</p>)}
          {failure && <p role="alert">{failure.message}</p>}
          {(failure || notice) && <Button onClick={onReload}>최신 방 다시 읽기</Button>}
          {!recovery && drafts.map((draft, i) => <Button key={draft} disabled={recovering || publishing || saving} onClick={() => void recover(draft)}>
            작업 초안 복구{drafts.length > 1 ? ` ${i + 1}` : ''}
          </Button>)}
          {unreadableDraft && <Button onClick={() => void window.wb.revealInFinder(gameId, unreadableDraft)}>초안 파일 보기</Button>}
        </div>
      </aside>
    </div>
    <ReadBar>
      <Button disabled={locked || history.current.undo.length === 0} onClick={() => undoOrRedo('undo')}>되돌리기</Button>
      <Button disabled={locked || history.current.redo.length === 0} onClick={() => undoOrRedo('redo')}>다시 하기</Button>
      <span className="room-read-cell">{hover && hoverTerrain !== null && hoverTerrain >= 0
        ? `${hover.join(', ')} · ${mapTerrainName(map.terrains[hoverTerrain], hoverTerrain)} · ${hoverPass && passMarks[hoverPass]}`
        : '칸 좌표 · 지형 · 통행'}</span>
      <span role="status">{failure ? '저장 실패' : saving ? '저장 중…' : '작업 파일 저장됨'}</span>
      {ground.missingTilesets.length > 0 && <span>연결 타일셋 없음 {ground.missingTilesets.length}쌍</span>}
      {ground.junctions > 0 && <span>세 지형 이상이 만나는 곳 {ground.junctions}칸</span>}
    </ReadBar>
  </div>
}

function conflictLabels(entry: RoomConflict, map: RoomPlacement) {
  if (entry.kind === 'prop') return { label: `${entry.name} · ${entry.base.join(', ')}`,
    saved: entry.saved?.join(', ') ?? '같은 프롭을 찾을 수 없음', mine: entry.mine.join(', ') }
  if (entry.kind === 'pass') return { label: `통행 · ${entry.x}, ${entry.y}`,
    saved: entry.saved ? passLabels[entry.saved] : '기본 통행', mine: entry.mine ? passLabels[entry.mine] : '기본 통행' }
  const name = (id: string) => {
    const index = map.terrains.findIndex((terrain) => terrain.id === id)
    return index < 0 ? id : mapTerrainName(map.terrains[index], index)
  }
  return { label: `지형 · ${entry.x}, ${entry.y}`, saved: name(entry.saved), mine: name(entry.mine) }
}

type TileLink = RoomPlacement['tilesets'][number]
type TileUse = TileLink | 'unused' | null

function TileLinks({ names, room, disabled, onLink }: {
  names: string[]; room: RoomPlacement; disabled: boolean; onLink: (name: string, link: TileUse) => void
}) {
  const id = useId()
  const [selected, setName] = useState(names[0])
  const name = names.includes(selected) ? selected : names[0]
  const link = room.tilesets.find((entry) => entry.name === name)
  return <div className="room-links">
    <h2>타일셋 연결</h2>
    <label htmlFor={`${id}-tile`}>타일셋</label>
    <select id={`${id}-tile`} value={name} disabled={disabled} onChange={(event) => setName(event.target.value)}>
      {names.map((tile) => <option key={tile}>{tile}</option>)}
    </select>
    <TileLinkFields key={JSON.stringify([name, link])} id={id} name={name} link={link} room={room} disabled={disabled} onLink={onLink} />
  </div>
}

function TileLinkFields({ id, name, link, room, disabled, onLink }: {
  id: string; name: string; link?: TileLink; room: RoomPlacement; disabled: boolean
  onLink: (name: string, link: TileUse) => void
}) {
  const [upper, setUpper] = useState(link?.upper ?? room.terrains[0].id)
  const [lower, setLower] = useState(link?.lower ?? room.terrains[1]?.id ?? upper)
  const terrains = room.terrains.map((entry, i) => <option key={entry.id} value={entry.id}>{mapTerrainName(entry, i)}</option>)
  const unused = room.unusedTilesets?.includes(name)
  return <>
    <label htmlFor={`${id}-upper`}>위 지형</label>
    <select id={`${id}-upper`} value={upper} disabled={disabled} onChange={(event) => setUpper(event.target.value)}>{terrains}</select>
    <label htmlFor={`${id}-lower`}>아래 지형</label>
    <select id={`${id}-lower`} value={lower} disabled={disabled} onChange={(event) => setLower(event.target.value)}>{terrains}</select>
    <Button disabled={disabled || upper === lower || (link?.upper === upper && link.lower === lower)}
      onClick={() => onLink(name, { name, upper, lower })}>{link ? '연결 저장' : '연결'}</Button>
    {link && <Button disabled={disabled} onClick={() => onLink(name, null)}>연결 해제</Button>}
    {unused ? <p>쓰지 않음</p> : <Button disabled={disabled} onClick={() => onLink(name, 'unused')}>쓰지 않음</Button>}
  </>
}

function RoomBitmap({ image, origin, zoom }: { image: RoomImage; origin: Point; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  }, [image])
  return <canvas ref={canvas} aria-hidden="true" width={image.width} height={image.height} className="room-bitmap"
    style={{ width: image.width * zoom, height: image.height * zoom, left: -origin[0] * zoom, top: -origin[1] * zoom }} />
}

function RoomOverlay({ map, initial, zoom, hover, grid, showPass, propCell, ...handlers }: {
  map: RoomPlacement; initial: RoomSnapshot; zoom: number; hover: Point | null; grid: boolean; showPass: boolean; propCell?: { x: number; y: number }
  onPointerDown: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerMove: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerUp: (event: PointerEvent<HTMLCanvasElement>) => void
  onLostPointerCapture: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerLeave: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { settings } = initial
  const [width, height] = mapCanvas(settings)
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const w = settings.tileSize, h = mapTileHeight(settings)
    ctx.clearRect(0, 0, width, height)
    ctx.lineWidth = 1 / zoom
    const outline = (x: number, y: number) => {
      const [left, top] = mapCellPosition(settings, x, y)
      ctx.beginPath()
      if (settings.view === 'quarter') {
        ctx.moveTo(left + w / 2, top)
        ctx.lineTo(left + w, top + h / 2)
        ctx.lineTo(left + w / 2, top + h)
        ctx.lineTo(left, top + h / 2)
        ctx.closePath()
      } else ctx.rect(left, top, w, h)
      ctx.stroke()
    }
    ctx.strokeStyle = '#d4dfec55'
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `${Math.max(7, Math.floor(h * 0.8))}px monospace`
    if (grid || showPass) {
      for (let y = 0; y < settings.size[1]; y++) for (let x = 0; x < settings.size[0]; x++) {
        if (grid) outline(x, y)
        if (showPass && map.pass[y][x] !== '.') {
          const [left, top] = mapCellPosition(settings, x, y)
          ctx.fillText(map.pass[y][x] === '=' ? '=' : '×', left + w / 2, top + h / 2)
        }
      }
    }
    if (propCell) {
      ctx.strokeStyle = '#93c9ff'
      ctx.lineWidth = 2 / zoom
      outline(propCell.x, propCell.y)
    }
    if (hover) {
      ctx.strokeStyle = '#ffe38b'
      ctx.lineWidth = 2 / zoom
      outline(...hover)
    }
  }, [settings, width, height, zoom, hover, grid, showPass, propCell, map.pass])
  return <canvas ref={canvas} className="room-overlay" aria-label="방 칸 편집" width={width}
    height={height} style={{ width: width * zoom, height: height * zoom }}
    onPointerCancel={handlers.onLostPointerCapture} {...handlers} />
}
