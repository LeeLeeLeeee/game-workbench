import { GameCodeHandoff } from '../GameCodeHandoff'
import { type CSSProperties, createContext, useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FocusEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { assetId, suggestId } from '../home/NewAsset'
import { roomMaterialNotice, roomMaterialSummary, type MakerRegistrationBackup, type MaterialRecoveryChoice, type DoorReturns, type PlayerChange, type RoomPublishApproval, type RoomPublishResult, type RoomsPlay } from '../../../shared/contracts/maker'
import { mapCompatibilityWarning, type RoomLoaderFeature } from '../../../shared/maker/mapCompatibility'
import { actorEndsGame, DESIGN_BACKGROUND_ID, endsGame, exitLinks, duplicateExitCells, mapCanvas, mapCellAt, mapCellKey, mapCellPosition, mapRegistrationVersionProblem, mapLine, MAP_TERRAIN_LABEL_MAX, mapTerrainName, mapTileHeight, baseWalkTerrain, wallView, trimMapTerrainLabel, roomDimensionLabel, roomPictureOrder, sameHiddenTerrains, writeMapOutput, type MapExit, type MapPass, type MapPicture, type MapSettings } from '../../../shared/maker/map'
import { exitHeightRepair, heightGrid, heightStrokeCells, heightTileSurfaces, hitRoomHeight, projectHeight, roomExitHeightBlocks, stairChoices, unprojectHeight, unreachableWalkCells } from '../../../shared/maker/heightGeometry'
import heightRules from '../../../shared/maker/heightRules.json'
import type { Point } from '../../../shared/maker/projection'
import { addTilesetTerrains, tilesetLinkDefaults, tilesetPaintsCells, type TilesetTerrainAdd } from '../../../shared/maker/tilesetTerrains'
import { initialTerrainOrder, moveTerrainInOrder, overlayNotice, syncTerrainOrder, withSyncedTerrainOrder } from '../../../shared/maker/terrainOrder'
import { keepRoomOrder, paintRoomTerrain, roomCellFoot, isEditorExitName, nextRoomExitId, roomExitArrivalGone, roomExitDestination, roomExitNames, roomExitNameReserved, roomExitRoomMissing, roomExitMention, roomExitPicture, samePreviewProps, roomFloorFrame, roomFootprints, roomFrameSprites, roomMapMaterials, roomNextOrder, roomPropFoot, roomRenderPlacement, roomSprites, roomWallAddonMissing, roomWallSprites, snapSideRoomFoot, sameRoomPlacementIgnoringTerrainLabels, type RoomItem, type RoomConflict, type RoomLayoutChoice, type RoomOpen, type RoomPictureImage, RoomPictureFrom, type RoomPlacement, type RoomExitPreview, type RoomExitRename, type RoomRecoveryChoice, type RoomSnapshot } from '../../../shared/maker/room'
import { cleanRoomDoodleApplied, quarterDoodleNotice, roomDoodleApplied, roomDoodleCoordinateProblem, roomDoodleImportCells } from '../../../shared/maker/roomDoodleImport'
import { bakeGroundMotion, hasDesignBackground, registeredRoomGround, renderRoomGround, roomImage, type Layer47Stop, type RoomImage, type RoomTiles } from '../../../shared/maker/roomGround'
import { heightFacesWhy, heightLevel, isLoweringHeight, mapHeight, roomHeightProblem, withMapHeight, withoutMapHeight, type MapStair } from '../../../shared/maker/roomHeight'
import { quarterMapCell, quarterViewCell, type QuarterTurn } from '../../../shared/maker/quarterBoxWalls'
import { addTurn, canTurnRoom, turnedGround, turnedRoom, unturnPropFoot, unturnRoomPixel, type TurnedGround } from '../../../shared/maker/roomTurn'
import { exitFrameSet, exitFramePick, isQuarterBoxSet, paintRoomWalls, pickClosedFrame, quarterBoxNames, quarterExitFrameNote, reframeExits, refreshBoxWalls, registeredExitFrameProps, resolveRoomWalls, roomWallMaterials, roomWallStatus, surroundRoom, usedWallNames, wallReloadProblem, withoutWallSet } from '../../../shared/maker/roomWalls'
import { lightRoomImage, mixRoomLight, roomBackdrop, roomLights, roomLit, roomOutsideFloor, roomSpriteSample, scaleRoomSprite, type RoomLight } from '../../../shared/maker/roomLight'
import { newPropChange, propLightSummary } from '../../../shared/maker/prop'
import { ASSET_NAME, isRecord } from '../../../shared/validators'
import { errorText, isEditableTarget } from '../../input'
import { registerPendingSave } from '../../wb/pendingSaves'
import { Button, Icon, ReadBar, ScreenHeader, Spinner, useScreenHelp, ViewBar, type ScreenHelp } from '../../ui'
import { StageMark, StageTag, type StageBox } from '../../ui/StageOverlay'
import { RoomExitConditionFields, RoomExitEnd, RoomExitFields, RoomExitLinkFields, RoomItemFields, RoomPalette, roomActorHeight, roomActorTagName, roomAssetDrag } from './RoomPlacementPanel'
import { roomAssetName, RoomThumb, type RoomAsset } from './RoomThumb'
import { RoomPlayerAttack } from './RoomPlayerAttack'
import { RoomCompare } from './RoomCompare'
import { RoomGroundMotion } from './RoomGroundMotion'
import { RoomLayeredProp, roomLayeredPropBounds } from './RoomLayeredProp'
import { useEffectClock } from '../effects/effectClock'
import { RoomGodotRow, RoomImportNotices, RoomSavedPanel, roomCheckSummary, roomVersionDate } from './RoomVersionsPanel'
import { roomChangeCount, roomChangeSummary, roomLayerChange, sameRoomVersion, type RoomCheckMark, type RoomStartState, type RoomVersions } from '../../../shared/maker/roomVersions'
import { CAMERA_VIEWS } from '../../../shared/maker/kinds'
import { defaultRoomLayers, isRoomLayerLocked, RoomLayers } from './RoomLayers'
import { RoomDoodleImportOverlay, RoomDoodleImportPanel } from './RoomDoodleImportPanel'
import { atStageEnd, edgeBox, keptCells, pulledCells, pullRoom, RoomEdgePullNote, RoomEdges, type EdgePull } from './RoomEdgePull'
import { RoomResizeDialog, RoomResizeHistory, RoomResizeNotice } from './RoomResizeDialog'
import { RoomPictureBitmap, roomPictureRect } from './RoomPictures'
import { RoomPictureControls, RoomPictureDock, useRoomPictureCards, type RoomPictureCard } from './RoomPictureControls'
import { dropPicture } from './pictureEdit'
import { NO_DOOR, RoomDoorDock } from './RoomDoorDock'
import { RoomTerrainBar, RoomTerrainDock } from './RoomTerrainDock'
import { ledgePasses, withTerrainPass } from './terrainPaint'
import { RoomPicks } from './RoomPicks'
import { RoomSun } from './RoomSun'
import { joinSpawn } from './spawnEdit'
import { putInto } from './propChangeEdit'
import { FIGHTER_SPACE, isFighter, RoomFighterControls, useFighterPlain } from './RoomFighterControls'
import { RoomTileDetailPopup, useRoomTileDetail } from './RoomTileDetail'
import { afterTerrainPaint } from '../../../shared/maker/roomTerrainDetail'
import { RoomPopup, RoomViewMenu, StageValue } from './RoomStageParts'
import { RegistrationFileChoiceForm, RegistrationFinder } from './progress/RegistrationControls'
import { RegistrationBackups } from './progress/RegistrationBackups'
import { PlayAddonUpdate, usePlayAddon } from '../../gym/PlayAddonUpdate'
import { PlayStops } from './PlayStops'
import './room.css'
import './room-stage-tools.css'
import './room-editor.css'

const passLabels = { walk: '다닐 수 있음', block: '막힘', platform: '발판', hazard: '위험' } as const
const passMarks = { '.': '다닐 수 있음', '#': '막힘', '=': '발판', '!': '위험' } as const
const ROOM_HELP: ScreenHelp = {
  topic: 'room',
  items: ['게임에서 이 방 열기 · 전체 가이드 「방 연결 안내」']
}
const startRoomNotice = '게임 시작 방으로 정함 · Godot ▶와 내보낸 게임이 이 방에서 시작'
const idHint = '영어 소문자로 시작 · 소문자·숫자·_ · 2–32자'
const zoomLevels = [0.5, 1, 2, 3, 4]
const compositionModes = [['off', '끔'], ['thirds', '삼등분'], ['golden', '황금비']] as const
type Composition = typeof compositionModes[number][0]
const compositionKey = 'wb.room.composition'
const zoomKey = 'wb.room.zoom'
type ZoomChoice = 'fit' | typeof zoomLevels[number]
/** The space around the room on the stage, in CSS pixels. */
const STAGE_PAD = 24
/** The largest size that shows the whole room, with what rises above it. */
function fittingZoom([width, height]: Point, rise: number, stage: Point): number {
  const fit = Math.min((stage[0] - 2 * STAGE_PAD) / width, (stage[1] - 2 * STAGE_PAD) / height, (stage[1] - STAGE_PAD) / (height + rise))
  if (!(fit > 0)) return 1
  // Doubled pixels and up stay even; under that the room's size comes first.
  return fit >= 2 ? Math.min(4, Math.floor(fit * 2) / 2) : Math.max(0.25, Math.floor(fit * 50) / 50)
}
const noEdges: [Point, Point][] = []
const noCells: Point[] = []
const noLights: readonly RoomLight[] = []
type CellScope = 'cell' | 'terrain'
type RoomTool = 'terrain' | 'pass' | 'place' | 'exit' | 'wall' | 'height' | 'picture'
const roomOrigin: Point = [0, 0]
const cellLabel = (cell: Point) => `(${cell.join(', ')})`
const sameItem = (a: RoomItem | null, b: RoomItem | null) => a?.kind === b?.kind && a?.index === b?.index

function placementBox(sprite: ReturnType<typeof roomSprites>[number], layers?: ReadonlyMap<number, StageBox>): StageBox {
  const bounds = sprite.kind === 'prop' ? layers?.get(sprite.index) : undefined
  return bounds ? { ...bounds, x: sprite.x + bounds.x, y: sprite.y + bounds.y } : sprite
}

/** Moves the names over the characters apart: up from the character, past other names and past the other characters' pictures. */
function spaceActorLabels(overlay: HTMLDivElement) {
  const labels = [...overlay.querySelectorAll<HTMLElement>('[data-actor-label]')]
  for (const label of labels) label.style.translate = ''
  const bounds = overlay.getBoundingClientRect()
  const entries = labels.map((label) => ({ label, rect: label.getBoundingClientRect() })).sort((a, b) => b.rect.top - a.rect.top)
  const bodies = [...overlay.querySelectorAll('[data-actor-body]')].map((body) => body.getBoundingClientRect())
  type Box = { left: number; right: number; top: number; bottom: number }
  const placed: Box[] = []
  const gap = 2
  const free = ({ rect }: typeof entries[number], start: number, step: 1 | -1, others: readonly Box[]): number | null => {
    const near = others.filter((other) => rect.left < other.right && rect.right > other.left)
    let top = start
    for (let moved = true; moved;) {
      moved = false
      for (const other of near) {
        if (top >= other.bottom + gap || top + rect.height + gap <= other.top) continue
        top = step < 0 ? other.top - rect.height - gap : other.bottom + gap
        moved = true
      }
    }
    return top >= bounds.top && top + rect.height <= bounds.bottom ? top : null
  }
  for (const entry of entries) {
    const { label, rect } = entry
    const start = Math.max(bounds.top, Math.min(rect.top, bounds.bottom - rect.height))
    // A name goes past a neighbor's picture only while it stays near its own character: a giant's would push it far off.
    const past = free(entry, start, -1, [...placed, ...bodies])
    const top = past !== null && start - past <= 3 * (rect.height + gap) ? past
      : free(entry, start, -1, placed) ?? free(entry, start, 1, placed) ?? start
    placed.push({ left: rect.left, right: rect.right, top, bottom: top + rect.height })
    if (top !== rect.top) label.style.translate = `0 ${top - rect.top}px`
  }
}

function placementName(room: RoomSnapshot, map: RoomPlacement, item: RoomItem) {
  const name = item.kind === 'prop' ? map.props[item.index]?.name
    : (item.kind === 'actor' ? map.actors : map.items)?.[item.index]?.asset
  return name ? roomAssetName(room, { kind: item.kind, name }) : ''
}

function withCellPass(current: RoomPlacement, cells: Point[], pass: MapPass | 'default'): RoomPlacement {
  const editedCells = new Set(cells.map((cell) => cell.join()))
  const applied = current.doodleApplied
  const oldSources = applied?.pass.filter((cell) => !editedCells.has(mapCellKey(cell)))
  const edits = new Map(current.passEdits.map((entry) => [mapCellKey(entry), entry]))
  let changed = false
  for (const [x, y] of cells) {
    const key = `${x},${y}`
    if (pass === 'default') changed = edits.delete(key) || changed
    else if (edits.get(key)?.pass !== pass) {
      edits.set(key, { x, y, pass })
      changed = true
    }
  }
  if (!changed && oldSources?.length === applied?.pass.length) return current
  return { ...current, passEdits: [...edits.values()],
    ...(applied && oldSources && { doodleApplied: { ...applied, pass: oldSources } }) }
}

function heightCellRise(map: RoomPlacement, cell: Point): number {
  if (map.version !== 3) return 0
  const level = heightLevel(map, ...cell)
  const stair = map.stairs.some(({ cell: at }) => at.join() === cell.join())
  return level * map.heightStep + (stair ? Math.floor(map.heightStep * (heightRules.treads / 2 + 1) / heightRules.treads + 0.5) : 0)
}

function roomGroundPixel(map: RoomPlacement, cell: Point, ground: Point): Point {
  const rounded: Point = [Math.round(ground[0]), Math.round(ground[1])]
  if (mapCellAt(map, ...rounded)?.join() === cell.join()) return rounded
  // A visible face ends on the next cell's ground boundary. Round just inside its own cell.
  const [u, v] = unprojectHeight(map, ground)
  const inset = 2 / map.tileSize
  const inside: Point = [Math.max(cell[0] + inset, Math.min(cell[0] + 1 - inset, u)),
    Math.max(cell[1] + inset, Math.min(cell[1] + 1 - inset, v))]
  const [x, y] = projectHeight(map, inside)
  return [Math.round(x), Math.round(y)]
}
type EditTask = { placement: RoomPlacement; confirm: boolean; boundary: boolean; restorePass?: RoomPlacement['passEdits']; renames?: RoomExitRename[]; claims: string[] }
/** `playerChange`: the step that also changed the hero in other rooms and its values. `doorReturns`: the one that took ways
 * back off doors of other rooms. */
type HistoryEntry = { placement: RoomPlacement; keptPropCount: number; playerChange?: string; doorReturns?: string }
type SaveFailure = { message: string; draft: string }

function playerChangeNote({ rooms, skipped, lost, copied }: PlayerChange, back = false): string {
  const named = (entries: { name: string; why: string }[]) => entries.map(({ name, why }) => `${name}(${why})`).join(', ')
  return [rooms && `다른 방 ${rooms}개도 함께 ${back ? '되돌렸습니다' : '바꿨습니다'}.`,
    skipped.length && `${back ? '되돌리지' : '바꾸지'} 못한 방: ${named(skipped.map(({ title, why }) => ({ name: `「${title}」`, why })))}`,
    lost.length && `못 옮긴 스킬: ${named(lost)}`,
    copied.length && `옮긴 스킬: ${copied.join(', ')} · 새 주인공의 키에 맞췄습니다.`].filter(Boolean).join(' ')
}

function doorReturnsNote({ rooms, skipped }: DoorReturns, back = false): string {
  return [rooms && `다른 방 ${rooms}개의 돌아오는 길도 ${back ? '되돌렸습니다' : '뗐습니다'}.`,
    skipped.length && `돌아오는 길을 ${back ? '되돌리지' : '떼지'} 못한 방: ${skipped.map((title) => `「${title}」`).join(', ')}`].filter(Boolean).join(' ')
}

const roomSaves = new Set<Promise<void>>()
async function flushRoomSaves(): Promise<void> {
  // A door's new name is checked first and starts its save only then.
  while (roomSaves.size) await Promise.allSettled(roomSaves)
}
registerPendingSave(flushRoomSaves)

/**
 * The room's turn as the board shows it. `editing`: the tool that shows a turned room at 0° for now (방 그림,
 * 높이, 낙서), and `kept` the turn it goes back to there.
 */
export function roomTurnLabel(shown: QuarterTurn, kept: QuarterTurn, editing: string | null): string {
  return editing && kept && !shown ? `방향 0° · ${editing} 편집 중 · 다른 도구에서 ${kept * 90}°` : `방향 ${shown * 90}°`
}

/** Wall cells on the room's edge, which 「둘레 벽도 이어받기」 copies. */
export function perimeterWallCount({ size: [width, height], walls }: Pick<RoomPlacement, 'size' | 'walls'>): number {
  return walls.reduce((count, row, y) => count + row.filter((key, x) =>
    key !== null && (x === 0 || y === 0 || x === width - 1 || y === height - 1)).length, 0)
}

export function NewRoomForm({ gameId, source, sourceSize, floorName, perimeterWalls, waitForSource, onCreated, onCancel }: {
  gameId: string; source: string; sourceSize: RoomPlacement['size']; floorName?: string; perimeterWalls: number; waitForSource: () => Promise<void>
  onCreated: (name: string) => void; onCancel: () => void
}) {
  const [typedName, setName] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [invalidId, setInvalidId] = useState(false)
  const [usedIds, setUsedIds] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let alive = true
    void window.wb.makerDefaults(gameId).then(({ assetIds }) => {
      if (alive) setUsedIds(new Set([...(assetIds?.drafts ?? []), ...(assetIds?.registered.map((asset) => asset.name) ?? [])].map((item) => item.toLowerCase())))
    }).catch(() => undefined)
    return () => { alive = false }
  }, [gameId])
  // The file name follows the screen name (or the source room's, numbered) unless typed under 「파일 이름 고치기」.
  const autoName = assetId(displayName) || source
  const name = typedName ?? (usedIds.has(autoName.toLowerCase()) ? suggestId(autoName, usedIds) : autoName)
  const id = useId()
  const [size, setSize] = useState<[string, string]>(() => [String(sourceSize[0]), String(sourceSize[1])])
  const [busy, setBusy] = useState<'waiting' | 'creating' | null>(null)
  const cancelled = useRef(false)
  useEffect(() => {
    cancelled.current = false
    return () => { cancelled.current = true }
  }, [])
  const [copyPerimeter, setCopyPerimeter] = useState(false)
  const [problem, setProblem] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!ASSET_NAME.test(name)) {
      setInvalidId(true)
      if (typedName === null) setName(name)
      requestAnimationFrame(() => document.getElementById(`${id}-file`)?.focus())
      return
    }
    setBusy('waiting')
    setProblem('')
    try {
      await waitForSource()
      if (cancelled.current) return
      setBusy('creating')
      const result = await window.wb.makerRoomCreate(gameId, source, name, [Number(size[0]), Number(size[1])], displayName, copyPerimeter && perimeterWalls > 0)
      if (result.ok) onCreated(name)
      else setProblem(result.message ?? '방 만들기 실패')
    } catch (error) { setProblem(errorText(error)) }
    finally { setBusy(null) }
  }
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const cancel = (): void => { cancelled.current = true; onCancel() }
  return <dialog className="room-create-screen" aria-label="새 방" ref={dialog} onCancel={(event) => {
    event.preventDefault()
    if (busy !== 'creating') cancel()
  }} onKeyDown={(event) => event.stopPropagation()}>
    <form className="room-create" aria-label="이 방으로 새 방" onSubmit={submit}>
      <h2>새 방</h2>
      <p>원본 방 · {source}</p>
      <p className="caption">{floorName ? `새 바닥 · 「${floorName}」 한 가지 지형으로 채움` : '새 바닥 · 걸을 수 있는 지형 필요'}</p>
      <p className="caption">이어받음 지형 종류·재료 · 배치 비움(캐릭터·소품·아이템·출입구)</p>
      <label><input type="checkbox" checked={copyPerimeter && perimeterWalls > 0} disabled={perimeterWalls === 0}
        onChange={(event) => setCopyPerimeter(event.target.checked)} />둘레 벽도 이어받기{perimeterWalls === 0 && <small> · 둘레 벽 없음</small>}</label>
      <div className="room-create-title">
        <label>화면 이름 <input value={displayName} maxLength={80} aria-describedby={`${id}-title`}
          onChange={(event) => setDisplayName(event.target.value)} /></label>
        <small id={`${id}-title`}>비우면 원래 이름 뒤에 빈 번호</small>
      </div>
      <div className="room-create-id">
        {typedName === null
          ? <span className="caption">자동 파일 이름 {name} <Button variant="text" onClick={() => { setName(name); requestAnimationFrame(() => document.getElementById(`${id}-file`)?.focus()) }}>파일 이름 고치기</Button></span>
          : <><label>파일 이름 <input id={`${id}-file`} name="room-id" value={typedName} aria-invalid={invalidId} aria-describedby={`${id}-hint`}
            onChange={(event) => { setName(event.target.value); setInvalidId(false) }} /></label>
          <small id={`${id}-hint`} role={invalidId ? 'alert' : undefined}>{idHint}</small></>}
      </div>
      <label>가로 칸 수 <input required type="number" min={8} max={128} value={size[0]} onChange={(event) => setSize([event.target.value, size[1]])} /></label>
      <label>세로 칸 수 <input required type="number" min={8} max={128} value={size[1]} onChange={(event) => setSize([size[0], event.target.value])} /></label>
      <Button type="submit" variant="primary" disabled={!!busy}>새 방 만들기</Button>
      <Button onClick={cancel} disabled={busy === 'creating'}>취소</Button>
      {problem && <span role="alert">{problem}</span>}
    </form>
  </dialog>
}

export type RoomAssetRequest = { room: string } & ({ tool: 'exit'; tileSize: number } | { tool: 'wall' })

interface EditorProps {
  gameId: string; name: string; title?: string; tabs?: ReactNode; actions?: ReactNode
  form?: (sourceSize: RoomPlacement['size'], perimeterWalls: number, waitForSource: () => Promise<void>, floorName?: string) => ReactNode
  onBack: () => void
  onNewRoomAsset?: (request: RoomAssetRequest) => void
  backLabel?: string
  initialTool?: RoomAssetRequest['tool'] | 'place'
  /** `tool`: open that room's editor on this tool (「그 방 열기」 from an exit opens it on 출구). */
  onOpenMaterial?: (name: string, registered?: boolean, tool?: RoomAssetRequest['tool']) => void
  onRoomCreated?: (name: string) => void
}

function editableLayout({ wallPieceOverrides: _overrides, ...map }: RoomPlacement): string {
  return JSON.stringify(map)
}

/** Renames of saves merged into one: a→b then b→c is a→c. */
function joinRenames(earlier: RoomExitRename[], later: RoomExitRename[]): RoomExitRename[] {
  const joined = [...earlier]
  for (const { from, to } of later) {
    const chained = joined.findIndex((rename) => rename.to === from)
    if (chained >= 0) joined[chained] = { from: joined[chained].from, to }
    else joined.push({ from, to })
  }
  return joined
}

/** Screen pixels of horizontal drag per 90° turn of the view (W96 「돌려 보기」). */
const TURN_STEP = 48

// A room behind the export route must reopen from disk, including the current start room.
export const RoomEditorActive = createContext(true)

export function RoomEditor(props: EditorProps) {
  return useContext(RoomEditorActive) ? <OpenRoomEditor {...props} /> : null
}

function OpenRoomEditor(props: EditorProps) {
  const { gameId, name, title, onBack, backLabel = '에셋', tabs, actions } = props
  const [{ attempt, edit }, setRequest] = useState({ attempt: 0, edit: false })
  const [loaded, setLoaded] = useState<{ attempt: number; room: RoomOpen } | null>(null)
  const [problem, setProblem] = useState<{ attempt: number; message: string } | null>(null)
  const [reloadNotice, setReloadNotice] = useState('')
  const [migrating, setMigrating] = useState(false)
  const [registrationMigrated, setRegistrationMigrated] = useState(false)
  const room = loaded?.attempt === attempt ? loaded.room : null
  const editable = room && 'placement' in room ? room : null
  const migration = editable?.registrationMigration
  const migrationMaterials = migration ? editable?.changedMaterials : undefined
  async function migrateRegistration(approval: string, openEditor: boolean) {
    setMigrating(true)
    setProblem(null)
    try {
      const result = await window.wb.makerRegister(gameId, name, approval)
      if (!result.ok) throw new Error(result.message)
      if (openEditor) reload('등록 기록을 옮겼습니다. 방을 고쳐 다시 넣을 수 있습니다.', true)
      else setRegistrationMigrated(true)
    } catch (error) {
      setProblem({ attempt, message: errorText(error) })
    } finally {
      setMigrating(false)
    }
  }
  const reload = (notice = '', startEditing = edit) => {
    setReloadNotice(notice)
    setRegistrationMigrated(false)
    setRequest((request) => ({ attempt: request.attempt + 1, edit: startEditing }))
  }
  useEffect(() => {
    let current = true
    void window.wb.makerRoomOpen(gameId, name, undefined, undefined, undefined, edit).then(
      (room) => { if (current) setLoaded({ attempt, room }) },
      (error: unknown) => { if (current) setProblem({ attempt, message: errorText(error) }) }
    )
    return () => { current = false }
  }, [attempt, edit, gameId, name])
  const [restored, setRestored] = useState<{ attempt: number; room: RoomSnapshot; generation: number } | null>(null)
  async function recover(draft: string, choice?: RoomRecoveryChoice) {
    const room = await window.wb.makerRoomOpen(gameId, name, draft, choice)
    if (!('placement' in room)) {
      setLoaded({ attempt, room })
      return
    }
    setRestored((previous) => ({ attempt, room, generation: (previous?.generation ?? 0) + 1 }))
  }
  const recovery = restored?.attempt === attempt ? restored : null
  if (room && 'layoutChoice' in room) {
    const { revision, madeVersion, installedVersion, madeSize, installedSize, installedProblem } = room.layoutChoice
    const openLayout = async (source: RoomLayoutChoice['source']) => {
      setMigrating(true)
      try {
        const selected = await window.wb.makerRoomOpen(gameId, name, undefined, undefined, { revision, source })
        setLoaded({ attempt, room: selected })
      } catch (error) {
        setProblem({ attempt, message: errorText(error) })
      } finally {
        setMigrating(false)
      }
    }
    return <div className="review-screen" role="region" aria-label="방 편집">
      <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title ?? name} />
      {tabs && <ViewBar>{tabs}</ViewBar>}
      <div className="room-message">
        <p>제작본과 게임에 넣은 배치의 맵 형식이 다름</p>
        <Button disabled={migrating} onClick={() => void openLayout('made')}>제작본 열기 · 맵 {madeVersion}판{madeSize && ` · ${madeSize.join('×')}`}</Button>
        <Button disabled={migrating || !!installedProblem} onClick={() => void openLayout('installed')}>설치본 열기 · 맵 {installedVersion}판{installedSize && ` · ${installedSize.join('×')}`}</Button>
        {installedProblem && <p>{installedProblem}</p>}
        {problem?.attempt === attempt && <p role="alert">{problem.message} <Button onClick={() => reload()}>다시 읽기</Button></p>}
      </div>
    </div>
  }
  if (room && 'readOnly' in room) return <div className="review-screen" role="region" aria-label="방 편집">
    <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title ?? name} />
    {tabs && <ViewBar>{tabs}</ViewBar>}
    <div className="room-message">
      <p role="status">{room.readOnly} <Button onClick={() => reload()}>다시 읽기</Button></p>
      {room.originalPreview
        ? <img className="room-saved-preview" src={room.originalPreview} alt="저장된 방 미리보기" />
        : <p>저장된 미리보기 없음</p>}
    </div>
  </div>
  const chooseEdit = registrationMigrated || (room && 'editRequired' in room)
  if (chooseEdit || migration) {
    const approval = migration?.approval
    return <div className="review-screen" role="region" aria-label="방 편집">
      <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title ?? name}
        status={migrationMaterials?.length ? { word: roomMaterialNotice(migrationMaterials), wrap: true } : undefined}
        actions={approval && !chooseEdit && <Button disabled={migrating}
          onClick={() => void migrateRegistration(approval, false)}>등록 기록 이전만</Button>}
        primary={chooseEdit
          ? <Button variant="primary" onClick={() => reload('', true)}>방 편집 열기</Button>
          : approval && <Button variant="primary" disabled={migrating}
            onClick={() => void migrateRegistration(approval, true)}>등록 기록 옮기고 편집하기</Button>} />
      {tabs && <ViewBar>{tabs}</ViewBar>}
      <div className="room-message">
        {chooseEdit ? <p role="status">등록 기록 옮김 · 열면 작업 배치를 새 형식으로 바꿈</p> : migration && <>
          <p>등록 기록이 옛 형식 · 게임 파일은 그대로</p>
          <p className="caption">{migration.dir}</p>
          <ul>{migration.files.map(({ path, detail }) => <li key={path}><code>{path}</code> · {detail}</li>)}</ul>
          {problem?.attempt === attempt && <p role="alert">{problem.message} <Button onClick={() => reload()}>다시 읽기</Button></p>}
        </>}
      </div>
    </div>
  }
  if (editable) return <RoomWork key={`${attempt}:${recovery?.generation ?? 0}`} {...props}
    loaded={recovery?.room ?? editable} reloadNotice={reloadNotice} onReload={reload} onRecover={recover} />
  return <div className="review-screen" role="region" aria-label="방 편집">
    <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title ?? name} actions={actions} />
    {tabs && <ViewBar>{tabs}</ViewBar>}
    {problem?.attempt === attempt
      ? <p className="room-message" role="alert">{problem.message} <Button onClick={() => reload()}>다시 읽기</Button></p>
      : <p className="room-message" role="status"><Spinner /> 방을 불러오는 중…</p>}
  </div>
}

function RoomWork({ gameId, name, title, tabs, actions, form, loaded, reloadNotice, onBack, backLabel = '에셋', initialTool, onNewRoomAsset, onOpenMaterial, onRoomCreated, onReload, onRecover }: EditorProps & {
  loaded: RoomSnapshot
  reloadNotice: string
  onReload: (notice?: string) => void; onRecover: (draft: string, choice?: RoomRecoveryChoice) => Promise<void>
}) {
  const [initial, setSnapshot] = useState(loaded)
  const [compatibility, setCompatibility] = useState(() => loaded.mapCompatibility ?? { maps: [] })
  const [compatibilityError, setCompatibilityError] = useState('')
  const [compatibilityAttempt, setCompatibilityAttempt] = useState(0)
  useEffect(() => {
    let latest = 0
    function refresh() {
      const request = ++latest
      void window.wb.makerMapCompatibility(gameId).then((next) => {
        if (request !== latest) return
        setCompatibility(next)
        setCompatibilityError('')
      }, error => {
        if (request === latest) setCompatibilityError(errorText(error))
      })
    }
    if (compatibilityAttempt) refresh()
    window.addEventListener('focus', refresh)
    return () => {
      latest++
      window.removeEventListener('focus', refresh)
    }
  }, [gameId, compatibilityAttempt])
  const [map, setMap] = useState(initial.placement)
  const [tool, setTool] = useState<RoomTool>(initialTool ?? 'place')
  const [showDoodle, setShowDoodle] = useState(false)
  const [doodleCell, setDoodleCell] = useState<Point | null>(null)
  const doodlePanelId = useId()
  const [excludedDoodleCells, setExcludedDoodleCells] = useState<ReadonlySet<string>>(() => new Set())
  const [doodleExit, setDoodleExit] = useState<Point | null>(null)
  const [doodlePass, setDoodlePass] = useState<Point | null>(null)
  const doodleImport = initial.doodleImport
  const doodleSource = doodleImport && 'snapshot' in doodleImport ? doodleImport : undefined
  const doodleSnapshot = doodleSource?.snapshot
  const footprints = useMemo(() => roomFootprints(initial.props), [initial.props])
  const doodleProblem = doodleSnapshot ? roomDoodleCoordinateProblem(map, doodleSnapshot)
    : doodleImport && 'reason' in doodleImport ? doodleImport.reason : undefined
  const inspectingDoodle = showDoodle && !!doodleSnapshot && !doodleProblem
  const doodleCells = useMemo(() => inspectingDoodle && doodleSource
    ? roomDoodleImportCells(map, doodleSource.snapshot, footprints, doodleSource) : [], [inspectingDoodle, doodleSource, map, footprints])
  const [activePicture, setActivePicture] = useState<string | null>(null)
  const [pictureSources, setPictureSources] = useState<Record<string, RoomPictureImage>>(() => initial.pictures ?? {})
  const [pictureError, setPictureError] = useState('')
  const [pictureImporting, setPictureImporting] = useState(false)
  const [cameraPreview, setCameraPreview] = useState(false)
  const [showMotion, setShowMotion] = useState(true)
  const motionClock = useEffectClock()
  const [paintingGround, setPaintingGround] = useState(false)
  const [pictureCamera, setPictureCamera] = useState<Point>(roomOrigin)
  const [pictureMove, setPictureMove] = useState<MapPicture | null>(null)
  const [pictureSpeeding, setPictureSpeeding] = useState(false)
  const [pictureCard, setPictureCard] = useState<RoomPictureCard | null>(null)
  const [pictureDrop, setPictureDrop] = useState<Point | null>(null)
  const cameraDrag = useRef<{ client: Point; at: Point } | null>(null)
  const pictureDrag = useRef<{ id: string; pointer: number; client: Point; at: Point; previous: string | null } | null>(null)
  const selectedPicture = map.pictures?.find(({ id }) => id === activePicture)
  const shownPicture = pictureMove?.id === activePicture ? pictureMove : selectedPicture
  const stagePictures = useMemo(() => roomPictureOrder(map.pictures ?? [])
    .map((picture) => pictureMove?.id === picture.id ? pictureMove : picture), [map.pictures, pictureMove])
  const pictureCards = useRoomPictureCards(gameId, initial, map, tool === 'picture')
  const [choosePlayer, setChoosePlayer] = useState(false)
  const [terrain, setTerrain] = useState(initial.placement.terrains[0].id)
  // W84 층 순서 끌기: the terrain being dragged and the row and side it would land on. Nothing moves until it lands.
  const [layerDrag, setLayerDrag] = useState<{ id: string; over: string | null; above: boolean } | null>(null)
  const layerFocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    // Reordering rows moves the moved handle in the page and drops its focus: give it back for the next arrow key.
    const id = layerFocus.current
    layerFocus.current = null
    if (id) [...document.querySelectorAll<HTMLElement>('.room-order-handle[data-layer]')].find((node) => node.dataset.layer === id)?.focus()
  }, [map.terrainOrder])
  const [pass, setPass] = useState<MapPass | 'default'>('block')
  const wallNames = useMemo(() => Object.keys(initial.wallSets).sort(), [initial.wallSets])
  const [wall, setWall] = useState(() => initial.settings.wallSets?.find((name) => Object.hasOwn(initial.wallSets, name)) ?? wallNames[0] ?? '')
  const [wallBrush, setWallBrush] = useState<'high' | 'low' | 'erase'>(wall ? 'high' : 'erase')
  const [heightBrush, setHeightBrush] = useState<number | 'stair'>(1)
  /** One level is the side-face set's low piece (`wall.json` lowHeight), not a fixed share of the cell. */
  const facesWhy = (id: string): string | null => heightFacesWhy(Object.hasOwn(initial.wallSets, id) ? initial.wallSets[id] : undefined, map.tileSize)
  const [heightFaces, setHeightFaces] = useState(() => wallNames.find((id) => !facesWhy(id)) ?? '')
  const [flatView, setFlatView] = useState(false)
  /** W96 「돌려 보기」: clockwise 90° turns of the view, never saved; only W96 rooms, and not while pictures, heights or a
   * doodle are edited (they have no turned form). */
  const [turn, setTurn] = useState<QuarterTurn>(0)
  const turning = useRef<{ pointer: number; x: number; from: QuarterTurn } | null>(null)
  const turnable = useMemo(() => canTurnRoom(map, initial.wallSets), [map, initial.wallSets])
  const turnTool = tool !== 'picture' && tool !== 'height' && !showDoodle && !cameraPreview
  /** Review 3: a stroke keeps the turn it started with; whether the room still turns is decided when it ends. */
  const [strokeTurn, setStrokeTurn] = useState<QuarterTurn | null>(null)
  const r: QuarterTurn = strokeTurn ?? (turnable && turnTool ? turn : 0)
  useEffect(() => {
    if (!turnable && strokeTurn === null) setTurn(0)
  }, [turnable, strokeTurn])
  /** Exit names this room had since it opened; a new exit takes none of them. */
  const givenExitIds = useRef(new Set(initial.placement.exits.map(({ id }) => id)))
  /** The names each exit (by its name now) held since the room opened; it may take one of them back. */
  const heldExitIds = useRef(new Map(initial.placement.exits.map(({ id }) => [id, new Set([id])])))
  /** Review 8: grids and wall pieces are turned again only when they change, not while a placement moves. */
  const turnedGrounds = useRef<{ from: unknown[]; ground: TurnedGround } | null>(null)
  /** The board's look of a room, turned by `r` (a turned room is drawn without heights). */
  const turnView = useCallback((room: RoomPlacement): RoomPlacement => {
    if (!r) return room
    const flat = room.version === 3 ? withoutMapHeight(room) : room
    const from = [r, initial.wallSets, room.size, room.walls, room.terrain, room.pass, room.passEdits, room.wallSets]
    const cached = turnedGrounds.current
    const ground = cached && cached.from.every((value, i) => value === from[i]) ? cached.ground : turnedGround(flat, r, initial.wallSets)
    turnedGrounds.current = { from, ground }
    return turnedRoom(flat, r, initial.wallSets, initial.props, ground)
  }, [r, initial.wallSets, initial.props])
  /** A saved cell where the turned board shows it. */
  const viewCell = useCallback((cell: Point): Point => r ? quarterViewCell(cell, map.size, r) : cell, [r, map.size])
  const [directionCell, setDirectionCell] = useState<Point | null>(null)
  const faceName = map.version === 3 ? map.heightFaces : heightFaces
  const validFaces = !!faceName && !facesWhy(faceName)
  /** The side-face set's low piece when it differs from the room's level; the person picks which to keep. */
  const otherStep = map.version === 3 && validFaces && initial.wallSets[faceName].lowHeight !== map.heightStep ? initial.wallSets[faceName].lowHeight : null
  const stageMap = useMemo(() => r ? turnView(map) : flatView && map.version === 3 ? withoutMapHeight(map) : map, [r, turnView, flatView, map])
  const above = stageMap.version === 3 ? stageMap.heightStep * heightRules.maxLevel : 0
  const passage = useMemo(() => map.version === 3 ? heightGrid(map) : null, [map])
  const reachability = useMemo(() => {
    if (map.view === 'side') return null
    const players = map.actors.filter(({ tag }) => tag === 'player')
    const starts = players.flatMap(({ at }) => {
      const cell = mapCellAt(map, ...at)
      return cell ? [cell] : []
    })
    const sources = players.length ? starts : map.exits.map(({ cell }) => cell)
    const cells = sources.length ? unreachableWalkCells(map, sources, passage?.edge, map.view === 'quarter' && !passage) : []
    const start = players.length ? '주인공 시작' : '출입구'
    const warning = cells.length ? `${start}에서 갈 수 없는 칸 ${cells.length}칸 · ${cells.slice(0, 8).map(cellLabel).join(', ')}${cells.length > 8 ? ' 외' : ''}` : ''
    const message = !sources.length ? '주인공 시작과 출입구 없음'
      : warning || `${start}에서 모든 칸에 갈 수 있음`
    return { cells, warning, message, start }
  }, [map, passage])
  const heightBlockedEntrances = useMemo(() => roomExitHeightBlocks(map), [map])
  const blockedEntrances = useMemo(() => {
    if (map.view !== 'quarter') return []
    const [width, height] = map.size
    const walk = ([x, y]: Point) => map.pass[y]?.[x] === '.' || map.pass[y]?.[x] === '!'
    const heightBlocks = new Map(heightBlockedEntrances.map(blocked => [blocked.index, blocked]))
    return map.exits.flatMap(({ id, cell }, index) => {
      const heightBlock = heightBlocks.get(index)
      if (heightBlock) return [{ ...heightBlock, canOpen: false, heightBlocked: true }]
      const [x, y] = cell
      const dx = x === 0 ? 1 : x === width - 1 ? -1 : 0
      const dy = y === 0 ? 1 : y === height - 1 ? -1 : 0
      if (Math.abs(dx) + Math.abs(dy) !== 1) return []
      const inner: Point = [x + dx, y + dy]
      const neighbors: Point[] = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
      if (!passage) neighbors.push([x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1])
      if (neighbors.some(neighbor => walk(neighbor) && (!passage || passage.edge(cell, neighbor)))) return []
      let canOpen = map.pass[inner[1]]?.[inner[0]] === '#' && !map.walls[inner[1]]?.[inner[0]]
      if (canOpen && map.version === 3) {
        const pass = map.pass.map((row, rowIndex) => rowIndex === inner[1]
          ? row.slice(0, inner[0]) + '.' + row.slice(inner[0] + 1) : row)
        canOpen = heightGrid({ ...map, pass }).edge(cell, inner)
      }
      return [{ id, cell, inner, index, canOpen, heightBlocked: false }]
    })
  }, [map, passage, heightBlockedEntrances])
  const closedEdges = useMemo(() => passage?.closedEdges() ?? noEdges, [passage])
  const stair = map.version === 3 && directionCell ? map.stairs.find(({ cell }) => cell.join() === directionCell.join()) : undefined
  const directionChoices = stair && map.version === 3 ? stairChoices(map, stair.cell) : []
  const [wallSkipped, setWallSkipped] = useState<string[]>([])
  const [item, setItem] = useState<RoomItem | null>(null)
  const [hoverItem, setHoverItem] = useState<RoomItem | null>(null)
  const [selectedCell, setSelectedCell] = useState<Point | null>(null)
  const [cellScope, setCellScope] = useState<CellScope>('cell')
  const [asset, setAsset] = useState<RoomAsset | null>(null)
  const [target, setTarget] = useState<Point | null>(null)
  const [exitMode, setExitMode] = useState<'select' | 'move' | 'new'>('new')
  const [exitIndex, setExitIndex] = useState<number | null>(null)
  const [exitDraft, setExitDraft] = useState({ id: '', frame: '', openFrame: '' })
  /** The rest of the terrain tool: layers, tilesets, what could not be drawn. */
  const [terrainDetail, setTerrainDetail] = useState(false)
  /** The brightness shown while the sun is pulled (I3). */
  const [sunPull, setSunPull] = useState<number | null>(null)
  const [exitDrag, setExitDrag] = useState<{ index: number; cell: Point } | null>(null)
  const [exitPreview, setExitPreview] = useState<RoomExitPreview>()
  const [moreOpen, setMoreOpen] = useState(false)
  const [grid, setGrid] = useState(true)
  const [sizeView, setSizeView] = useState(false)
  const [nameTags, setNameTags] = useState(false)
  const [composition, setComposition] = useState<Composition>(() => {
    try {
      const saved = window.localStorage.getItem(compositionKey)
      if (saved === 'thirds' || saved === 'golden') return saved
    } catch { /* A view preference can fall back to the default without storage. */ }
    return 'off'
  })
  function chooseComposition(next: Composition) {
    setComposition(next)
    try { window.localStorage.setItem(compositionKey, next) } catch { /* Keep the choice for the open room. */ }
  }
  const importNoticeKey = 'wb.room.import-notices:' + JSON.stringify([gameId, name])
  const [acknowledgedImports, setAcknowledgedImports] = useState<Record<string, string>>(() => {
    try { return JSON.parse(window.localStorage.getItem(importNoticeKey) ?? '{}') ?? {} } catch { return {} }
  })
  function acknowledgeImport(asset: string, importedAt: string) {
    const next = { ...acknowledgedImports, [asset]: importedAt }
    setAcknowledgedImports(next)
    try { window.localStorage.setItem(importNoticeKey, JSON.stringify(next)) } catch { /* Keep the choice for the open room. */ }
  }
  const [comparing, setComparing] = useState(false)
  const [versions, setVersions] = useState<RoomVersions>(() => initial.versions ?? { versions: [], next: 1 })
  /** The room of the version in the game, read when the 넣기 window opens, to say what changes there. */
  const [publishBase, setPublishBase] = useState<RoomPlacement | null>(null)
  const [showWallFallbacks, setShowWallFallbacks] = useState(false)
  const [layers, setLayers] = useState(() => defaultRoomLayers(!!initial.placement.passCheck && !initial.registered))
  const passToggled = useRef(false)
  function showPass(visible: boolean) {
    passToggled.current = true
    setLayers((current) => ({ ...current, pass: { visible, opacity: visible ? current.pass.opacity || 100 : current.pass.opacity } }))
  }
  const layerOpacity = (id: keyof typeof layers | 'item') => {
    const layer = layers[id === 'item' ? 'actor' : id]
    return layer.visible ? layer.opacity / 100 : 0
  }
  const passOpacity = layerOpacity('pass')
  const groundOpacity = layerOpacity('ground'), outsideOpacity = layerOpacity('outside')
  const lighting = layerOpacity('light'), hatchOpacity = layerOpacity('hatch')
  const [scene, setScene] = useState(initial.scene)
  /** False when the newest scene was made from other materials or another add-on than the room has now. */
  const [sceneFresh, setSceneFresh] = useState(initial.sceneCurrent)
  const addon = usePlayAddon(gameId)
  const ownRoomLoader = compatibility.ownRoomLoader
  const ownSupportsRoom = !!ownRoomLoader && compatibility.maps.includes(map.version)
  const missingLoaderFeature = (feature: RoomLoaderFeature) => ownRoomLoader
    ? !ownSupportsRoom || !ownRoomLoader.features.includes(feature)
    : addon[0] !== null && !addon[0][feature === 'pictures' ? 'roomPictures' : feature]
  const needsPropLayerAddon = missingLoaderFeature('propLayers') && map.props.some(prop => initial.props[prop.name]?.animated)
  const [outsideFloor, setOutsideFloor] = useState(initial.outsideFloor)
  /** The outside floor changed with the add-on after the room went into the game: its registered preview is old. */
  const [outsideSincePublish, setOutsideSincePublish] = useState(false)
  const [sceneOpening, setSceneOpening] = useState('')
  const [sceneOpenError, setSceneOpenError] = useState('')
  const [makingScene, setMakingScene] = useState(false)
  useEffect(() => {
    if (!addon[0]) return
    const next = map.view === 'quarter' && addon[0].outsideFloor
    if (next === outsideFloor) return
    setOutsideFloor(next)
    setSceneFresh(false)
    setOutsideSincePublish(true)
  }, [addon[0], map.view, outsideFloor])
  const draggingItem = useRef<{
    pointer: number; item: RoomItem; start: Point; offset: Point; previousItem: RoomItem | null; previousCell: Point | null
  } | null>(null)
  const stagePointer = useRef<{ clientX: number; clientY: number; canvas: HTMLCanvasElement } | null>(null)
  const [hover, setHover] = useState<Point | null>(null)
  const [keyboardCell, setKeyboardCell] = useState<Point | null>(null)
  const [snap, setSnap] = useState(true)
  const [zoomChoice, setZoomChoice] = useState<ZoomChoice>(() => {
    const saved = Number(localStorage.getItem(zoomKey))
    return zoomLevels.includes(saved) ? saved : 'fit'
  })
  const [stageSize, setStageSize] = useState<Point>([0, 0])
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [acknowledgingResize, setAcknowledgingResize] = useState(false)
  const publishDialog = useRef<HTMLDialogElement>(null)
  const [published, setPublished] = useState(initial.inGame)
  const publishedPlacement = useRef<RoomPlacement | null>(initial.inGame ? initial.placement : null)
  const [justPublished, setJustPublished] = useState<'new' | 'again' | null>(null)
  const [addonNote, setAddonNote] = useState('')
  const [registered, setRegistered] = useState(initial.registered)
  const [startRoom, setStartRoom] = useState<RoomStartState | null>(null)
  const [startRead, setStartRead] = useState(0)
  /** Start-room news is said beside the start-room button, not among the urgent notes. */
  const [startNotice, setStartNotice] = useState('')
  const [playStops, setPlayStops] = useState<Extract<RoomsPlay, { ok: false }> | null>(null)
  useEffect(() => {
    let alive = true
    window.wb.makerRoomStart(gameId, name).then((state) => { if (alive) setStartRoom(state) }, () => { if (alive) setStartRoom(null) })
    return () => { alive = false }
  }, [gameId, name, startRead])
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [resizingRoom, setResizingRoom] = useState(false)
  /** Pictures that ended at the edge the room was just widened past, and where they end now. */
  const [shortPictures, setShortPictures] = useState<{ map: RoomPlacement; ids: string[]; box: StageBox } | null>(null)
  const [edgePull, setEdgePull] = useState<EdgePull | null>(null)
  const [keptPropCount, setKeptPropCount] = useState(0)
  const [focusFooting, setFocusFooting] = useState(false)
  const footingPassSelect = useRef<HTMLButtonElement>(null)
  const footingBrushButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!focusFooting) return
    const target = footingPassSelect.current ?? footingBrushButton.current
    target?.focus()
    setFocusFooting(false)
  }, [focusFooting])
  const [registrationReview, setRegistrationReview] = useState<Extract<RoomPublishResult, { ok: false }> | null>(null)
  /** 「연결하기」 from the unlinked-tileset alert: the tileset the link fields should show (count re-shows the same one). */
  const [linkFocus, setLinkFocus] = useState<{ name: string; count: number }>()
  const [registrationBackups, setRegistrationBackups] = useState<MakerRegistrationBackup[]>([])
  const [notice, setNotice] = useState<string | Extract<TilesetTerrainAdd, { problem: string }>>(reloadNotice)
  const noticeText = typeof notice === 'string' ? notice : notice.problem
  const tilesetReplacement = typeof notice === 'string' ? undefined : notice.replacement
  // A character or item placed just now, told once how to place another of it.
  /** The actor that just stopped ending the game. */
  const [lostEnd, setLostEnd] = useState<number | null>(null)
  const [justPlaced, setJustPlaced] = useState<RoomItem | null>(null)
  useEffect(() => {
    if (justPlaced && (item?.kind !== justPlaced.kind || item.index !== justPlaced.index)) setJustPlaced(null)
  }, [item, justPlaced])
  const [exitLinkNotice, setExitLinkNotice] = useState('')
  /** A link warning from a save, kept in 「알림」 until dismissed. */
  const [linkWarning, setLinkWarning] = useState('')
  const [changingPlayer, setChangingPlayer] = useState(false)
  /** What changing the hero did outside this room. */
  const [playerNote, setPlayerNote] = useState('')
  /** The exit rename the next edit makes, sent with its save. */
  const nextRename = useRef<RoomExitRename | null>(null)
  const [heightNotice, setHeightNotice] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [unreadableDraft, setUnreadableDraft] = useState('')
  const [session] = useState(() => crypto.randomUUID())
  const history = useRef<{ undo: HistoryEntry[]; redo: HistoryEntry[] }>({ undo: [], redo: [] })
  const confirmedPass = useRef(initial.placement.passCheck ? null : initial.placement.pass)
  const stroke = useRef<{
    pointer: number; point: Point | null; screen: Point; placement: RoomPlacement; padTop: number
    wallSkipped: string[]; directionCell: Point | null; heightNotice: string
  } | null>(null)
  const latest = useRef(initial.placement)
  const save = useRef({ revision: initial.revision, wallRevision: initial.wallRevision, base: initial.placement, pending: [] as EditTask[], task: null as Promise<void> | null, running: false, blocked: null as SaveFailure | null, draft: '' })
  const settings = useMemo(() => ({ ...initial.settings, size: map.size }), [initial.settings, map.size])
  const setData = useMemo(() => map.tilesets.flatMap(({ name, upper, lower }) =>
    initial.tiles[name] ? [{ ...initial.tiles[name], name, upper, lower }] : []), [initial.tiles, map.tilesets])
  const tileDetail = useRoomTileDetail()
  const stageHeights = stageMap.version === 3 ? stageMap.heights : undefined
  const stageStairs = stageMap.version === 3 ? stageMap.stairs : undefined
  const stageSettings = useMemo(() => r ? { ...settings, size: stageMap.size } : settings, [r, settings, stageMap.size])
  const ground = useMemo(() => renderRoomGround(stageSettings, { terrain: stageMap.terrain, terrains: map.terrains, seed: map.seed, pictures: stageMap.pictures,
    heights: stageHeights, stairs: stageStairs, terrainOrder: map.terrainOrder, exits: stageMap.exits, terrainDetailEdits: stageMap.terrainDetailEdits }, setData, undefined, initial.materials),
    [stageSettings, stageMap.terrain, map.terrains, map.terrainOrder, map.seed, stageMap.pictures, stageHeights, stageStairs, stageMap.exits, stageMap.terrainDetailEdits, setData, initial.materials])
  const detailPieces = ground.detailPieces ?? []
  const blockedNotices = useMemo(() => ground.blockedTilesets.map(({ reason, name }) => ({
    key: `${reason},${name}`,
    text: blockedNotice(reason, name, initial.tiles, map, initial.materials,
      ground.stops47.find((stop) => stop.name === name)?.reasons, { settings, sets: setData })
  })), [ground, initial.tiles, initial.materials, map, settings, setData])
  // Overlay tilesets draw only in layer mode, so without it their terrains stay color blocks (counted for the notice).
  const overlayOnlyCells = useMemo(() => overlayBlockCells(map, initial.tiles, initial.materials),
    [map, initial.tiles, initial.materials])
  const layerOffer = map.terrainOrder ? '' : overlayOnlyCells > 0
    ? `덮개 타일셋은 층으로 겹쳐 그릴 때만 쓰임 · 덮개 지형 ${overlayOnlyCells}칸 색 블록${ground.junctions > 0 ? ` · 세 지형 이상이 만나는 곳 ${ground.junctions}칸` : ''}`
    : ground.junctions > 0 ? `세 지형 이상이 만나는 곳 ${ground.junctions}칸 · 색 블록` : ''
  /** The order 층 끄기 dropped, so turning layers on again in this editor brings it back. */
  const lastLayerOrder = useRef<string[]>(undefined)
  /** Links undone here (연결 해제, 쓰지 않음), so picking the tileset again starts from its old terrains. */
  const unlinked = useRef(new Map<string, TileLink>())
  function turnLayersOn() {
    const current = latest.current
    const kept = lastLayerOrder.current
    edit({ ...current, terrainOrder: kept ? syncTerrainOrder(kept, current.terrains) : initialTerrainOrder(current) }, false, remember)
  }
  const canShuffleGround = setData.some(({ variants }) => variants && [variants.upper, variants.lower]
    .some(({ weights }) => weights.filter((weight) => weight > 0).length > 1))
  const useOriginalGround = map.tilesets.length === 0 && !map.terrains.some(({ material }) => material) && map.terrain === initial.placement.terrain
  const originalGround = useMemo(() => !r && (useOriginalGround || initial.originalGround?.side && !setData.some(({ detail }) => detail))
    ? registeredRoomGround(settings, { terrain: map.terrain, terrains: map.terrains, tilesets: map.tilesets, resizeChanges: map.resizeChanges, pictures: map.pictures },
      initial.originalGround, ground.image) : null,
    [r, settings, useOriginalGround, setData, map.terrain, map.terrains, map.tilesets, map.resizeChanges, map.pictures, initial.originalGround, ground.image])
  const colorBlockFloor = map.view === 'quarter' && !originalGround && map.tilesets.length === 0 && !map.terrains.some(({ material }) => material && initial.materials?.[material])
  const background = originalGround ?? ground.image
  const heightTiles = useMemo(() => stageMap.version === 3 ? heightTileSurfaces(stageMap, background.floor) : [], [stageMap, background.floor])
  const motionTerrains = useMemo(() => new Set(setData.filter(({ motion }) => motion).flatMap(({ upper, lower }) => [upper, lower])), [setData])
  const designGround = map.view === 'side' && hasDesignBackground(map.pictures)
  const heights = map.version === 3 ? map.heights : undefined
  const stairs = map.version === 3 ? map.stairs : undefined
  const motionRequest = useMemo(() => ({
    settings, map: { terrain: map.terrain, terrains: map.terrains, seed: map.seed, pictures: map.pictures, heights, stairs, terrainOrder: map.terrainOrder, exits: map.exits, terrainDetailEdits: map.terrainDetailEdits },
    sets: setData, materials: initial.materials, base: background
  }), [settings, map.terrain, map.terrains, map.terrainOrder, map.seed, map.pictures, heights, stairs, map.exits, map.terrainDetailEdits, setData, initial.materials, background])
  const [bakedMotion, setBakedMotion] = useState<({ request: typeof motionRequest } & ReturnType<typeof bakeGroundMotion>) | null>(null)
  const hasMotionTiles = motionTerrains.size > 0 && !designGround && !r
  const motionReady = hasMotionTiles && !paintingGround && bakedMotion?.request === motionRequest
  const motionPending = hasMotionTiles && !paintingGround && !motionReady
  const groundMotion = motionReady ? bakedMotion.value : null
  const motionWarning = motionReady && bakedMotion.count ? bakedMotion : null
  useEffect(() => {
    if (!motionPending) return
    let timer: number | undefined
    const frame = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        const { settings, map, sets, materials, base } = motionRequest
        setBakedMotion({ request: motionRequest, ...bakeGroundMotion(settings, map, sets, materials, base) })
      }, 0)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [motionPending, motionRequest])
  const needsGroundMotionAddon = hasMotionTiles && !!bakedMotion?.value && missingLoaderFeature('groundMotion')
  const needsQuarterFloorAddon = !!background.floor && missingLoaderFeature('quarterFloor')
  const wallReasons = addon[0] ? roomWallAddonMissing(addon[0].wallApis, map, initial.wallSets, initial.props) : []
  /** B4: the game runs older code than the app, whatever this room uses. */
  const oldAddon = !!addon[0]?.installed && addon[0].old.length > 0
  const addonFeatures = [
    ...(tool === 'picture' ? ['pictures' as const] : []),
    ...(needsPropLayerAddon ? ['propLayers' as const] : []),
    ...(needsGroundMotionAddon ? ['groundMotion' as const] : []),
    ...(needsQuarterFloorAddon ? ['quarterFloor' as const] : [])
  ]
  const registrationAddonFeatures = addon[0]?.installed && !addon[0].shadowFreeRoom
    ? [...addonFeatures, 'shadowFreeRoom' as const] : addonFeatures
  const addonWarnings = [
    !!ownRoomLoader && tool === 'picture' && missingLoaderFeature('pictures') && '게임의 방 로더가 방 그림을 지원하는지 확인할 수 없습니다.',
    needsPropLayerAddon && 'Godot에서는 지금 정지 그림',
    needsGroundMotionAddon && '게임에서는 지금 멈춘 물(Godot에서 해 보기에서는 움직임)',
    needsQuarterFloorAddon && '현재 방 로더에서는 높은 바닥의 옆면과 벽 밑단이 편집 화면과 다르게 보여요.'
  ].filter((warning) => typeof warning === 'string')
  const newRoomFloor = form || creatingRoom ? baseWalkTerrain(map.terrain, map.terrains) : undefined
  const newRoomFloorName = newRoomFloor && mapTerrainName(newRoomFloor, map.terrains.indexOf(newRoomFloor))
  const showAddonUpdate = !!addon[0]?.interrupted ||
    (!ownRoomLoader && !registrationReview?.addonOutdated && (oldAddon || map.view === 'quarter' || addonFeatures.length > 0 || wallReasons.length > 0))
  const tileNames = [...new Set([...Object.keys(initial.tiles), ...map.tilesets.map((link) => link.name), ...(map.unusedTilesets ?? [])])]
  const editablePlacements = tool === 'place' || tool === 'exit' || tool === 'picture'
  const showOriginal = !r && !editablePlacements && tool !== 'wall' && !map.pictures?.length && map.version !== 3 && useOriginalGround && !!initial.originalPreview &&
    sameHiddenTerrains(initial.placement.terrains, map.terrains) &&
    initial.originalPreviewMatchesPlacement && map.walls === initial.placement.walls && map.wallPieces === initial.placement.wallPieces &&
    map.props === initial.placement.props && map.actors.length === 0 && !map.items?.length && map.exits.length === 0 &&
    // The registered picture is baked, so lighting and layered props need the live stage.
    (map.brightness ?? 100) === 100 && !map.props.some(({ name }) => initial.props[name]?.light || initial.props[name]?.layers)
  const wallSprites = useMemo(() => roomWallSprites({ ...stageSettings, version: stageMap.version, walls: stageMap.walls, wallPieces: stageMap.wallPieces,
    terrains: map.terrains, terrain: stageMap.terrain, lowFrontWalls: map.lowFrontWalls }, initial.wallSets, background.floor),
    [stageSettings, initial.wallSets, stageMap.version, stageMap.walls, stageMap.wallPieces, stageMap.terrain, map.terrains, map.lowFrontWalls, background.floor])
  const { fallbacks: wallFallbacks, unfit, unclosed, mixed: mixedWalls } = useMemo(() => roomWallStatus({ view: map.view, size: map.size, walls: map.walls,
    wallPieces: map.wallPieces, exits: map.exits, wallSets: map.wallSets }, initial.wallSets, r), [initial.wallSets, map.view, map.size, map.walls, map.wallPieces, map.exits, map.wallSets, r])
  const registeredFrames = useMemo(() => registeredExitFrameProps(initial.props), [initial.props])
  const frameSetCount = useMemo(() => new Set(Object.values(registeredFrames).map(({ exitSet }) => exitSet)).size, [registeredFrames])
  const wallCount = useMemo(() => map.walls.reduce((count, row) => count + row.filter(Boolean).length, 0), [map.walls])
  const doodleBlockCount = map.doodleApplied?.pass.length ?? 0
  const registeredPlayer = useMemo(() => {
    const players = Object.keys(initial.actors).filter((asset) => initial.actors[asset].role === 'player')
    return players.length === 1 ? players[0] : undefined
  }, [initial.actors])
  const previousPlayers = registeredPlayer ? [...new Set(map.actors
    .filter(({ asset, tag }) => tag === 'player' && asset !== registeredPlayer)
    .map(({ asset }) => asset))] : []
  const tallestWall = Math.max(0, ...Object.values(initial.wallSets).map((set) => set.height))
  /** A quarter room that uses or lists a quarter box set has 「앞벽 낮게」 and can be turned. */
  const quarterBoxRoom = useMemo(() => {
    const names = quarterBoxNames(map, initial.wallSets)
    return !!map.lowFrontWalls || map.walls.some((row) => row.some((key) => key !== null && names.has(key)))
  }, [map, initial.wallSets])
  const exit = exitIndex === null ? undefined : map.exits[exitIndex]
  const preview = tool === 'exit' && exit && exit.id === exitPreview?.id ? exitPreview : undefined
  const sprites = useMemo(() => roomSprites(stageMap, initial.props, initial.actors, preview, wallSprites, initial.items),
    [initial.props, initial.actors, initial.items, stageMap, preview, wallSprites])
  // Read while rendering (holderAt), so both stand above it.
  const boardRef = useRef<HTMLDivElement>(null)
  const layeredBounds = useMemo(() => new Map(sprites.flatMap(({ kind, prop, index, width, height }) => kind === 'prop' && prop.layers
    ? [[index, roomLayeredPropBounds(prop.layers, width, height, prop.image)] as const] : [])), [sprites])
  const passOptions: MapPass[] = settings.view === 'side' ? ['walk', 'block', 'platform'] : ['walk', 'block']
  /** Cells (the brush and one picked cell) can also be hazards; a whole terrain cannot. */
  const cellPassOptions: MapPass[] = [...passOptions, 'hazard']
  const duplicateExits = useMemo(() => duplicateExitCells(map.exits), [map.exits])
  const [exitsToKeep, setExitsToKeep] = useState<Record<string, string>>({})
  const hasDuplicateExits = duplicateExits.length > 0
  const operationLocked = failure !== null || changingPlayer || publishing || makingScene || recovering || !!initial.recovery
  const locked = operationLocked || hasDuplicateExits
  const detailPick = tool === 'terrain' && !locked ? tileDetail.selected(detailPieces) : null
  const detailMapPiece = detailPick && r ? { ...detailPick, at: quarterMapCell(detailPick.at, map.size, r) } : detailPick

  function resolveDuplicateExits() {
    if (operationLocked || !hasDuplicateExits) return
    if (!duplicateExits.every((group) => group.some(({ id, cell }) => exitsToKeep[cell.join()] === id))) return
    const remove = new Set(duplicateExits.flatMap((group) =>
      group.filter(({ id, cell }) => exitsToKeep[cell.join()] !== id).map(({ id }) => id)))
    const current = latest.current
    const next = { ...current, exits: current.exits.filter(({ id }) => !remove.has(id)) }
    // A repaired room cannot undo back to a placement that the normal save would reject.
    edit(resolveRoomWalls(next, initial.wallSets, current))
  }

  async function flush() {
    const queue = save.current
    if (queue.running || queue.blocked) return
    queue.running = true
    setSaving(true)
    try {
      while (queue.pending.length > 0) {
        const task = queue.pending.shift()!
        const result = await window.wb.makerRoomSave(gameId, name, session, queue.revision, task.placement, task.confirm, task.restorePass, task.renames, task.claims, queue.wallRevision)
        if (!result.ok) throw result
        queue.revision = result.revision
        queue.base = task.placement
        const otherExits = (room: string): [string[], string[]] => {
          const other = initial.linkRooms?.find(({ name }) => name === room)
          return [other?.exits ?? [], other?.exitNames ?? []]
        }
        const returned = result.returnLinks?.map(({ room, exit }) => {
          const title = initial.linkRooms?.find(({ name }) => name === room)?.title ?? room
          return `「${title}」 ${roomExitMention(exit, ...otherExits(room))}도 이 방으로 이어짐`
        })
        const paired = result.pairedLinks ?? []
        if (paired.length) {
          // Another room was waiting for an exit here: put its link on the new exit too.
          const current = latest.current
          edit({ ...current, exits: current.exits.map((entry) => {
            const match = paired.find(({ exit }) => exit === entry.id)
            return match && !entry.link ? { ...entry, link: match.link } : entry
          }) })
        }
        const mine = latest.current.exits.map(({ id }) => id)
        const pairedNotes = paired.map(({ exit, link }) => `두 출입구 이어짐: 이 방 ${roomExitMention(exit, mine, roomExitNames(latest.current))} · ` +
          `「${link.roomTitle ?? link.room}」 ${roomExitMention(link.exit ?? '', ...otherExits(link.room))}`)
        // Other rooms' links followed an exit renamed here; a room already in the game needs putting in again.
        const renamed = result.renamedLinks ?? []
        const renamedNotes = renamed.map(({ room, exit }) => {
          const title = initial.linkRooms?.find(({ name }) => name === room)?.title ?? room
          return `「${title}」 ${roomExitMention(exit, ...otherExits(room))}도 바뀐 이름으로 이어짐`
        })
        // What needs doing (a room to put in again, a link not fixed) goes to 「알림」, which stays whatever tool is open.
        const inGameRooms = [...new Set(renamed.filter(({ inGame }) => inGame).map(({ room }) =>
          initial.linkRooms?.find(({ name }) => name === room)?.title ?? room))]
        const disconnected = result.disconnected?.map(title => `「${title}」`).join(', ')
        const warnings = [disconnected && `${disconnected}에서 오던 길 끊김 · 그 방에서 다시 고르기`,
          inGameRooms.length > 0 &&
          `${inGameRooms.map((title) => `「${title}」`).join(', ')} 연결도 고침 · 두 방 모두 게임에 다시 넣어야 문이 이어짐`,
          result.returnLinkProblem].filter((line): line is string => !!line)
        if (warnings.length) setLinkWarning(warnings.join(' '))
        if (returned?.length || pairedNotes.length || renamedNotes.length) {
          setExitLinkNotice([...(returned ?? []), ...pairedNotes, ...renamedNotes].join(' '))
        }
      }
      window.wb.makerRoomDraft(gameId, name, session, null, queue.base)
    } catch (error) {
      queue.blocked = { message: isRecord(error) && typeof error.message === 'string' ? error.message : errorText(error), draft: queue.draft }
      setFailure(queue.blocked)
    } finally {
      queue.running = false
      setSaving(false)
    }
  }

  function checkedEdit(current: RoomPlacement, placement: RoomPlacement) {
    if (save.current.blocked || duplicateExitCells(placement.exits).length) return null
    // Adding, hiding or removing a terrain keeps the layer order (new ids on top, hidden ids at the bottom).
    const next = keepRoomOrder(current, withSyncedTerrainOrder(writeMapOutput(placement, footprints)))
    if (next.doodleApplied) next.doodleApplied = cleanRoomDoodleApplied(next, next.doodleApplied)
    const problem = roomHeightProblem(next, footprints, initial.wallSets, !isLoweringHeight(current, next))
    if (!problem) return next
    setHeightNotice(problem)
    return null
  }

  function edit(placement: RoomPlacement, confirm = false, onAccept?: () => void, propsKept = 0,
    restorePass?: RoomPlacement['passEdits']): boolean {
    const queue = save.current
    const current = latest.current
    const rename = nextRename.current
    nextRename.current = null
    const next = checkedEdit(current, placement)
    if (!next) return false
    const boundary = confirm || JSON.stringify(current.doodleApplied) !== JSON.stringify(next.doodleApplied)
    try {
      const staged = window.wb.makerRoomDraft(gameId, name, session, next, queue.base)
      if (!staged.ok) throw new Error(staged.message)
      queue.draft = staged.path
    } catch (error) {
      queue.blocked = { message: errorText(error), draft: queue.running ? queue.draft : '' }
      setFailure(queue.blocked)
      return false
    }
    onAccept?.()
    latest.current = next
    setMap(next)
    if (exitPreview && !next.exits.some((exit) => exit.id === exitPreview.id)) setExitPreview(undefined)
    const installed = publishedPlacement.current
    setPublished(installed !== null && sameRoomPlacementIgnoringTerrainLabels(installed, next, 'game'))
    setJustPublished(null)
    setAddonNote('')
    setRegistrationReview(null)
    setHeightNotice('')
    setNotice('')
    setKeptPropCount(propsKept)
    const { pending } = queue
    // Keep confirmations and changes to doodle attribution as separate writes.
    let renames = rename ? [rename] : []
    const claims = next.exits.map(({ id }) => id).filter(id => !givenExitIds.current.has(id))
    for (const id of claims) givenExitIds.current.add(id)
    if (!boundary && pending.length > 0 && !pending.at(-1)?.boundary) {
      const prior = pending.pop()!
      renames = joinRenames(prior.renames ?? [], renames)
      claims.push(...prior.claims)
    }
    pending.push({ placement: next, confirm, boundary, restorePass, claims, ...(renames.length ? { renames } : {}) })
    if (!queue.running) {
      const running = flush()
      queue.task = running
      roomSaves.add(running)
      void running.finally(() => roomSaves.delete(running))
    }
    return true
  }

  useEffect(() => {
    const current = latest.current
    const refreshed = refreshBoxWalls(current, initial.wallSets)
    if (refreshed !== current) edit(refreshed)
  }, [initial.placement])

  const [wallChange, setWallChange] = useState('')
  const wallRequest = useRef(0)
  async function checkWalls(apply: boolean) {
    const request = ++wallRequest.current
    try {
      const result = await window.wb.makerRoomWalls(gameId, name, initial.wallRevision)
      if (request !== wallRequest.current) return
      if (!result) return setWallChange('')
      if (!apply) return setWallChange('벽 세트가 바뀌었습니다. 배치와 되돌리기 기록은 그대로 둡니다.')
      const { wallRevision, wallSetProblems } = result
      const wallSets = { ...result.wallSets }
      for (const id of Object.keys(wallRevision?.hashes ?? {})) wallSets[id] ??= initial.wallSets[id]
      const placements = [
        { label: '현재 배치', placement: latest.current },
        ...(stroke.current ? [{ label: '그리는 중', placement: stroke.current.placement }] : []),
        ...history.current.undo.map(({ placement }) => ({ label: '되돌리기', placement })),
        ...history.current.redo.map(({ placement }) => ({ label: '다시 하기', placement }))
      ]
      for (const { label, placement } of placements) {
        const problem = wallReloadProblem(placement, initial.wallSets, wallSets)
        if (problem) return setWallChange(`${label} · ${problem} · 기존 그림 유지 · 벽 세트나 배치를 고친 뒤 다시 읽으세요.`)
      }
      // Pending saves can use this revision only after every retained placement passed the check.
      save.current.wallRevision = wallRevision
      setSnapshot(current => ({ ...current, wallSets, wallRevision, wallSetProblems }))
      if (!Object.hasOwn(wallSets, wall)) setWall(Object.keys(wallSets).sort()[0] ?? '')
      const room = latest.current
      const used = usedWallNames(room.walls, room.version === 3 ? room.heightFaces : undefined)
      if ([...used].some(id => initial.wallRevision?.hashes[id] !== wallRevision?.hashes[id])) {
        setSceneFresh(false)
        setOutsideSincePublish(true)
      }
      setWallChange('')
    } catch (error) {
      if (request === wallRequest.current) setWallChange(errorText(error))
    }
  }
  useEffect(() => {
    if (!wallView(initial.settings.view)) return
    const refresh = () => void checkWalls(false)
    const remove = window.wb.onChanged(event => {
      if (event.gameId === gameId && (event.scope === 'assets' || event.scope === 'maker')) refresh()
    })
    window.addEventListener('focus', refresh)
    return () => {
      wallRequest.current++
      window.removeEventListener('focus', refresh)
      remove()
    }
  }, [gameId, name, initial.wallRevision])

  async function recover(draft: string, choice?: RoomRecoveryChoice) {
    if (hasDuplicateExits) return
    setRecovering(true)
    setNotice('')
    try { await onRecover(draft, choice) }
    catch (error) {
      setNotice(errorText(error))
      if (!choice) setUnreadableDraft(draft)
    } finally { setRecovering(false) }
  }

  function remember() {
    history.current.undo = [...history.current.undo.slice(-39), { placement: latest.current, keptPropCount }]
    history.current.redo = []
  }
  async function undoOrRedo(direction: 'undo' | 'redo') {
    const next = history.current[direction].at(-1)
    if (!next) return
    const { playerChange, doorReturns } = next
    if (doorReturns) {
      // What is still being saved may join the doors again.
      await flushRoomSaves()
      const step = (way: 'undo' | 'redo') => window.wb.makerDoorReturnsStep(gameId, doorReturns, way)
      const result = await whileChangingRooms(() => step(direction))
      if (!result) return
      if (!stepRoom(direction, next)) return void step(direction === 'undo' ? 'redo' : 'undo')
      setPlayerNote(doorReturnsNote(result, direction === 'undo'))
      return
    }
    if (!playerChange) return void stepRoom(direction, next)
    const step = (way: 'undo' | 'redo') => window.wb.makerPlayerChangeStep(gameId, playerChange, way)
    const result = await whileChangingRooms(() => step(direction))
    if (!result) return
    if (!stepRoom(direction, next)) return void step(direction === 'undo' ? 'redo' : 'undo')
    setPlayerNote(playerChangeNote(result, direction === 'undo'))
  }
  async function whileChangingRooms<T extends { ok: true }>(run: () => Promise<T | { ok: false; message: string }>): Promise<T | null> {
    cancelPointerEdit()
    setChangingPlayer(true)
    setPlayerNote('')
    try {
      const result = await run()
      if (result.ok) return result
      setPlayerNote(result.message)
    } catch (error) { setPlayerNote(errorText(error)) }
    finally { setChangingPlayer(false) }
    return null
  }
  function stepRoom(direction: 'undo' | 'redo', next: HistoryEntry): boolean {
    const { passCheck: _passCheck, ...previous } = next.placement
    const current = latest.current
    const savedPass = new Map(current.passEdits.map((cell) => [mapCellKey(cell), cell.pass]))
    const resized = current.size.join() !== previous.size.join() ||
      JSON.stringify(current.resizeChanges) !== JSON.stringify(previous.resizeChanges)
    const doodleBlocks = previous.doodleApplied?.pass ?? []
    const addsDoodleBlock = !resized && doodleBlocks.some((cell) => savedPass.get(mapCellKey(cell)) !== 'block')
    const restorePass = resized ? [] : doodleBlocks.flatMap((cell) => {
      const pass = savedPass.get(mapCellKey(cell))
      return pass && pass !== 'block' ? [{ ...cell, pass }] : []
    })
    const checksPass = !!current.passCheck || resized || addsDoodleBlock
    const confirmed = confirmedPass.current
    const restore = checksPass && !addsDoodleBlock && !!confirmed && previous.pass.length === confirmed.length &&
      previous.pass.every((row, index) => row === confirmed[index])
    return edit(checksPass && !restore ? { ...previous, passCheck: 'needed' } : previous, restore, () => {
      setDoodleExit(null)
      setDoodlePass(null)
      history.current[direction].pop()
      history.current[direction === 'undo' ? 'redo' : 'undo'].push({ placement: current, keptPropCount, playerChange: next.playerChange, doorReturns: next.doorReturns })
      setItem(null)
      setSelectedCell(null)
      setHoverItem(null)
      setExitIndex(null)
      setExitMode('select')
      setDirectionCell(null)
      setKeyboardCell(null)
      setHover(null)
    }, next.keptPropCount, restorePass)
  }

  function changeRoomSize(placement: RoomPlacement, propsKept: number) {
    const before = latest.current
    const changed = edit(placement, false, () => {
      if (!latest.current.passCheck) confirmedPass.current = latest.current.pass
      remember()
      setItem(null)
      setSelectedCell(null)
      setHoverItem(null)
      setExitIndex(null)
      setExitMode('select')
      setDirectionCell(null)
      setKeyboardCell(null)
      setHover(null)
      setTarget(null)
      setActivePicture(null)
    }, propsKept)
    if (changed) setShortPictures(endingPictures(before, latest.current))
    return changed
  }
  function endingPictures(before: RoomPlacement, after: RoomPlacement): typeof shortPictures {
    const ends = (map: RoomPlacement, id: string) => {
      const picture = map.pictures?.find((entry) => entry.id === id), image = pictureSources[id]?.image
      if (!picture || !image || picture.repeat) return null
      const { x, width } = roomPictureRect(picture, image, roomOrigin)
      return { left: x, right: x + width - mapCanvas(map)[0] }
    }
    const [width, height] = mapCanvas(after)
    let box: StageBox | null = null
    const ids = (after.pictures ?? []).flatMap(({ id }) => {
      const was = ends(before, id), now = ends(after, id)
      if (!was || !now) return []
      const right = was.right >= 0 && now.right < 0
      if (!right && !(was.left <= 0 && now.left > 0)) return []
      box ??= right ? { x: width + now.right, y: 0, width: -now.right, height } : { x: 0, y: 0, width: now.left, height }
      return [id]
    })
    return box && { map: after, ids, box }
  }

  const exitNames = useMemo(() => roomExitNames(map), [map])
  /** An exit on the stage and in 「고른 것」: 「오른쪽 문」 for a name the editor gave, 「출입구 · 정문」 for a typed one. */
  const exitTitle = (id: string, index: number): string => isEditorExitName(id) ? exitNames[index] : `출입구 · ${id}`
  // A pull is about the room it began on.
  useEffect(() => setEdgePull(null), [map])
  const pulled = useMemo(() => edgePull && pullRoom(map, edgePull, initial.wallSets, footprints), [map, edgePull, initial.wallSets, footprints])
  function dropEdge(side: EdgePull['side'], cells: number) {
    setHeightNotice('')
    if (!cells) return setEdgePull(null)
    const next = pullRoom(latest.current, { side, cells }, initial.wallSets, footprints)
    if (next.asks || !changeRoomSize(next.placement, next.propsKept.length)) setEdgePull({ side, cells, from: cells, start: 0, asking: true, growing: false })
  }
  /** Where a pull starts: the edge may already stand away, waiting for an answer. */
  const pulledFrom = (side: EdgePull['side']) => edgePull?.side === side ? edgePull.from : 0

  function dragEdge(side: EdgePull['side'], dx: number, dy: number) {
    const held = edgePull?.side === side ? edgePull : null
    const from = held?.from ?? 0
    const box = edgeBox(map, side, from), across = side === 'left' || side === 'right'
    const start = held && !held.asking ? held.start : across ? box.x * zoom + stageView.x : box.y * zoom + stageView.y
    setEdgePull({ side, cells: keptCells(map, side, from + pulledCells(map, side, dx, dy, zoom)), from, start, asking: false,
      growing: atStageEnd(map, side, start, dx, dy, stageView) })
  }
  const growing = edgePull?.growing
  useEffect(() => {
    if (!growing) return
    const timer = setInterval(() => setEdgePull((held) => {
      if (!held) return held
      const cells = keptCells(latest.current, held.side, held.cells + 1)
      return cells === held.cells ? held : { ...held, from: held.from + 1, cells }
    }), 120)
    return () => clearInterval(timer)
  }, [growing])
  // The end of the stage follows the edge there.
  useLayoutEffect(() => {
    if (!growing) return
    if (edgePull?.side === 'right') stageRef.current?.scrollTo({ left: stageRef.current.scrollWidth })
    if (edgePull?.side === 'bottom') stageRef.current?.scrollTo({ top: stageRef.current.scrollHeight })
  }, [growing, edgePull?.cells])

  function wallOccupancy(current: RoomPlacement, skipped: Set<string>) {
    return ([x, y]: Point) => {
      let occupied = false
      for (const prop of current.props) {
        const [width, height] = Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : [1, 1]
        if (x < prop.x || y < prop.y || x >= prop.x + width || y >= prop.y + height) continue
        skipped.add(initial.props[prop.name]?.displayName || prop.name)
        occupied = true
      }
      for (const actor of current.actors) {
        const cell = cellAt(actor.at)
        if (cell?.[0] !== x || cell[1] !== y) continue
        skipped.add(initial.actors[actor.asset]?.displayName || actor.asset)
        occupied = true
      }
      return occupied
    }
  }

  function paintHeight(current: RoomPlacement, cells: Point[]): RoomPlacement | null {
    if (!validFaces && (heightBrush === 'stair' || (heightBrush !== 0 && current.version !== 3))) return null
    if (heightBrush === 0 && current.version !== 3) return null
    const prior = mapHeight(current)
    const heights = prior?.heights.slice() ?? current.terrain.map((row) => '0'.repeat(row.length))
    const stairs = new Map(prior?.stairs.map((stair) => [stair.cell.join(), stair]))
    // A room keeps its level; only a room's first raised cell takes it from the side-face set.
    const colors = prior ? prior.heightFaceColors : initial.heightFaceColors
    const height = { heightStep: prior?.heightStep ?? initial.wallSets[faceName].lowHeight, heights,
      stairs: [...stairs.values()], heightFaces: faceName, ...(colors && { heightFaceColors: colors }) }
    let choiceCell: Point | null = null
    let changed = false
    for (const cell of cells) {
      const [x, y] = cell, key = cell.join()
      if (heightBrush === 'stair') {
        const choices = stairChoices({ ...current, ...height, stairs: [...stairs.values()] }, cell)
        if (!choices.length) {
          setHeightNotice(`${cellLabel(cell)}에 계단 못 놓음 · 뒤쪽(북, 서)으로 오르는 계단만, 층 앞 평지 한 칸 필요`)
          return null
        }
        const existing = stairs.get(key)
        if (choices.length > 1) choiceCell = cell
        if (existing) continue
        stairs.set(key, { cell, up: choices[0] })
        changed = true
        continue
      }
      const row = heights[y]
      const level = String(heightBrush)
      if (row[x] === level && !stairs.has(key)) continue
      heights[y] = row.slice(0, x) + level + row.slice(x + 1)
      stairs.delete(key)
      changed = true
    }
    setDirectionCell(choiceCell)
    return changed ? withMapHeight(current, { ...height, stairs: [...stairs.values()] }) : null
  }

  function paint(cells: Point[]) {
    const active = stroke.current
    const current = active?.placement ?? latest.current
    let next: RoomPlacement
    if (tool === 'height') {
      const height = paintHeight(current, cells)
      if (!height) return
      next = height
    } else if (tool === 'terrain') {
      next = paintRoomTerrain(current, cells, terrain)
      if (next === current) return
    } else if (tool === 'wall') {
      // A top-down room has one wall brush; its keys never carry `:low`.
      const key = wallBrush === 'erase' ? null
        : wallBrush === 'low' && current.view === 'quarter' && !isQuarterBoxSet(initial.wallSets[wall]) ? `${wall}:low` : wall
      const skipped = new Set<string>()
      next = paintRoomWalls(current, cells, key, initial.wallSets, wallOccupancy(current, skipped))
      if (!stroke.current) setWallSkipped([...skipped])
      else if (skipped.size) setWallSkipped((names) => [...new Set([...names, ...skipped])])
      if (next === current) return
      next = resolveWalls(next, current)
    } else {
      next = withCellPass(current, cells, pass)
      if (next === current) return
    }
    if (!active) {
      if (tool === 'terrain') editGround(next)
      else edit(next, false, remember)
      return
    }
    const preview = checkedEdit(current, next)
    if (!preview) return
    active.placement = preview
    setMap(preview)
    setHeightNotice('')
  }

  /** Floors left in the air become ledges to jump onto from below (E2). */
  function editGround(after: RoomPlacement): boolean {
    const { platform, block } = ledgePasses(latest.current, after)
    const ground = afterTerrainPaint(latest.current, after)
    if (!edit(withCellPass(withCellPass(ground, platform, 'platform'), block, 'default'), false, remember)) return false
    if (platform.length) setHeightNotice(`떠 있는 바닥 ${platform.length}칸 · 아래에서 뛰어오르는 발판`)
    return true
  }

  function changeTerrainPass(id: string, value: MapPass) {
    const current = latest.current
    if (current.terrains.find((entry) => entry.id === id)?.pass === value) return
    edit(withTerrainPass(current, id, value), false, remember)
  }

  /** Asks once whether the cells that just got a top-down wall should take the room's base floor. */
  function withBaseFloorUnderWalls(current: RoomPlacement, next: RoomPlacement): RoomPlacement {
    const base = baseWalkTerrain(current.terrain, current.terrains)
    if (!base) return next
    const cells: Point[] = []
    next.walls.forEach((row, y) => row.forEach((key, x) => {
      if (key !== null && current.walls[y][x] === null && current.terrain[y][x] !== base.id) cells.push([x, y])
    }))
    if (!cells.length) return next
    const label = mapTerrainName(base, current.terrains.indexOf(base))
    if (!window.confirm(`새 벽 ${cells.length}칸 아래 지형을 기본 바닥(${label})으로 바꿀까요?`)) return next
    return paintRoomTerrain(next, cells, base.id)
  }

  function updatePlacement(next: RoomPlacement): boolean {
    cancelPointerEdit()
    setLostEnd(null)
    const current = latest.current
    if (next === current) return false
    return edit(next.walls !== current.walls || next.exits !== current.exits ? resolveWalls(next, current) : next,
      false, remember)
  }

  /** Walls and pieces after an edit, with the door frames of exits whose wall side changed. */
  function resolveWalls(next: RoomPlacement, current: RoomPlacement): RoomPlacement {
    const resolved = resolveRoomWalls(next, initial.wallSets, current)
    const framed = reframeExits(resolved, current, registeredFrames, initial.wallSets)
    return framed === resolved ? resolved : resolveRoomWalls(framed, initial.wallSets, current)
  }

  async function replaceRoomPlayer(from: string[], to: string, everyRoom: boolean) {
    if (locked) return
    const result = await whileChangingRooms(() => window.wb.makerPlayerChange(gameId, { room: name, from, to, everyRoom }))
    if (!result) return
    const current = latest.current
    const replaced = edit({ ...current, actors: current.actors.map((actor) => actor.tag === 'player' && from.includes(actor.asset)
      ? { ...actor, asset: to, scale: initial.actors[to]?.gameScale ?? actor.scale } : actor) }, false, () => {
      history.current.undo = [...history.current.undo.slice(-39), { placement: current, keptPropCount, playerChange: result.id }]
      history.current.redo = []
    })
    if (!replaced) return void window.wb.makerPlayerChangeStep(gameId, result.id, 'undo')
    setPlayerNote(playerChangeNote(result))
  }

  /** 「여기서 게임 끝」: the door's ways, the ways back to it and its reward go, and one step brings them all back. */
  async function endAtExit(id: string, end: boolean) {
    if (locked) return
    const ended = (current: RoomPlacement): RoomPlacement => ({ ...current, exits: current.exits.map((entry) => {
      if (entry.id !== id) return entry
      const { end: _end, link: _link, moreLinks: _more, reward: _reward, ...rest } = entry
      return end ? { ...rest, end: true as const } : rest
    }) })
    const links = end ? exitLinks(latest.current.exits.find((entry) => entry.id === id) ?? {}) : []
    if (!links.length) return void updatePlacement(ended(latest.current))
    setExitLinkNotice('')
    // A link still being saved would put its way back after this took it off.
    await flushRoomSaves()
    const result = await whileChangingRooms(() => window.wb.makerDoorReturns(gameId, { room: name, exit: id }, links))
    if (!result) return
    const current = latest.current
    const changed = edit(ended(current), false, () => {
      history.current.undo = [...history.current.undo.slice(-39), { placement: current, keptPropCount, doorReturns: result.id }]
      history.current.redo = []
    })
    if (!changed) return void window.wb.makerDoorReturnsStep(gameId, result.id, 'undo')
    setPlayerNote(doorReturnsNote(result))
  }

  /** An enemy put in a line or given another role no longer ends the game: said beside it. */
  function updateActors(next: RoomPlacement): void {
    const index = item?.kind === 'actor' ? item.index : -1
    const lost = !!latest.current.actors[index]?.end && next.actors[index]?.tag !== latest.current.actors[index].tag && !next.actors[index]?.end
    if (updatePlacement(next) && lost) setLostEnd(index)
  }

  function changePicture(picture: MapPicture) {
    const current = latest.current
    updatePlacement({ ...current, pictures: current.pictures?.map((entry) => entry.id === picture.id ? picture : entry) })
  }

  function removePicture() {
    const { pictures, ...room } = latest.current
    const remaining = pictures?.filter(({ id }) => id !== activePicture) ?? []
    updatePlacement(remaining.length ? { ...room, pictures: remaining } : room)
    setActivePicture(null)
  }

  async function addPicture(from?: RoomPictureFrom, dropped?: Point) {
    setPictureError('')
    setPictureImporting(true)
    try {
      const result = await window.wb.makerRoomImportPicture(gameId, name, from)
      if (!result) return
      if (!result.ok) {
        setPictureError(result.message)
        return
      }
      const current = latest.current
      setPictureSources((sources) => ({ ...sources, [result.picture.id]: result.image }))
      const box = roomPictureRect(result.picture, result.image.image, roomOrigin)
      const picture = dropped ? { ...result.picture, at: dropPicture(dropped, [box.width, box.height], [width, height]) } : result.picture
      if (updatePlacement({ ...current, pictures: [...current.pictures ?? [], picture] })) {
        setActivePicture(result.picture.id)
        setCameraPreview(false)
      }
    } catch (error) {
      setPictureError(errorText(error))
    } finally {
      setPictureImporting(false)
    }
  }

  function picturePointerDown(event: PointerEvent<HTMLDivElement>, picture: MapPicture) {
    if (event.button !== 0 || locked || pictureDrag.current) return
    event.currentTarget.focus({ preventScroll: true })
    setActivePicture(picture.id)
    pictureDrag.current = {
      id: picture.id, pointer: event.pointerId, client: [event.clientX, event.clientY], at: picture.at, previous: activePicture
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function picturePointerMove(event: PointerEvent<HTMLDivElement>, finish = false) {
    const drag = pictureDrag.current
    if (!drag || event.pointerId !== drag.pointer) return
    const at: Point = [
      drag.at[0] + Math.round((event.clientX - drag.client[0]) / zoom),
      drag.at[1] + Math.round((event.clientY - drag.client[1]) / zoom)
    ]
    if (!finish) {
      const picture = latest.current.pictures?.find(({ id }) => id === drag.id)
      if (picture) setPictureMove({ ...picture, at })
      return
    }
    if (event.type !== 'pointerup' || locked) {
      cancelPointerEdit()
      return
    }
    pictureDrag.current = null
    setPictureMove(null)
    if (at[0] === drag.at[0] && at[1] === drag.at[1]) return
    const picture = latest.current.pictures?.find(({ id }) => id === drag.id)
    if (picture) changePicture({ ...picture, at })
  }

  function mapPoint({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    const bounds = boardRef.current!.getBoundingClientRect()
    return [(clientX - bounds.left) / zoom, (clientY - bounds.top) / zoom]
  }
  const cellAt = (at: Point) => mapCellAt(settings, ...at)
  function stageHit(at: Point): { cell: Point; ground: Point } | null {
    const raised = hitRoomHeight(heightTiles, at)
    if (raised) return { cell: raised.cell, ground: roomGroundPixel(map, raised.cell, raised.ground) }
    if (r) {
      const seen = mapCellAt(stageSettings, ...at)
      return seen && { cell: quarterMapCell(seen, map.size, r), ground: unturnRoomPixel(map, at, r) }
    }
    const cell = cellAt(at)
    if (!cell || heightCellRise(stageMap, cell) > 0) return null
    return { cell, ground: at }
  }

  /** The chest or jar an item let go here goes into. */
  function holderAt(at: Point): number | null {
    const hit = placementAt(at, 'prop')
    return hit && initial.props[latest.current.props[hit.index]?.name]?.states?.length ? hit.index : null
  }
  function putInHolder(index: number, held: { asset: string; role?: 'key' }, taken?: number) {
    const current = latest.current
    const next = putInto(current, index, initial.props[current.props[index].name]?.states, held)
    if (!next) return false
    const { items, ...rest } = next
    const left = taken === undefined ? items : items?.filter((_, at) => at !== taken)
    if (!updatePlacement(left?.length ? { ...rest, items: left } : rest)) return false
    setItem({ kind: 'prop', index })
    setSelectedCell(null)
    setTarget(null)
    return true
  }
  /** The 등장 위치 under the pointer, for an enemy brought to it (H2). `asset`: the enemy. */
  function spawnAt(at: Point, asset: string, taken?: number): number | null {
    const { actors } = latest.current
    const tag = taken === undefined ? initial.actors[asset]?.role : actors[taken]?.tag
    if (tag === 'player' || tag === 'spawn') return null
    const hit = placementAt(at, 'actor')
    return hit && hit.index !== taken && actors[hit.index]?.tag === 'spawn' ? hit.index : null
  }
  function putInSpawn(index: number, asset: string, taken?: number) {
    const joined = joinSpawn(latest.current, index, asset, taken)
    const ended = taken !== undefined && !!latest.current.actors[taken]?.end
    if (!joined || !updatePlacement(joined.room)) return false
    setItem({ kind: 'actor', index: joined.index })
    if (ended) setLostEnd(joined.index)
    setSelectedCell(null)
    setTarget(null)
    return true
  }
  function placeInCell(at: Point, cell: Point, shown?: Point) {
    if (!asset || (asset.kind === 'prop' && map.props.length >= 1024)) return
    const holder = asset.kind === 'item' && shown ? holderAt(shown) : null
    if (holder !== null) {
      if (putInHolder(holder, { asset: asset.name })) setAsset(null)
      return
    }
    const line = asset.kind === 'actor' && shown ? spawnAt(shown, asset.name) : null
    if (line !== null) {
      putInSpawn(line, asset.name)
      return
    }
    const { selected, next } = added(latest.current, asset, at, cell)
    if (!updatePlacement(next)) return
    setItem(selected)
    setSelectedCell(null)
    // A room has one hero; everything else is placed again and again until Esc.
    if (selected.kind === 'actor' && next.actors[selected.index].tag === 'player') setAsset(null)
    setJustPlaced(asset.kind === 'prop' ? null : selected)
    setTarget(null)
  }
  function moved(current: RoomPlacement, selected: RoomItem, at: Point, cell: Point | null, snap: boolean) {
    const pixel: Point = [Math.round(at[0]), Math.round(at[1])]
    if (selected.kind === 'actor') {
      const actor = current.actors[selected.index]
      if (!actor || (snap && !cell)) return current
      const nextAt = current.view === 'side'
        ? snapSideRoomFoot(current, snap && cell ? [roomCellFoot(current, cell)[0], pixel[1]] : pixel)
        : snap && cell ? roomCellFoot(current, cell) : pixel
      if (actor.at[0] === nextAt[0] && actor.at[1] === nextAt[1]) return current
      return { ...current, actors: current.actors.map((entry, i) => i === selected.index ? { ...entry, at: nextAt } : entry) }
    }
    if (selected.kind === 'item') {
      const entry = current.items?.[selected.index]
      if (!entry || (snap && !cell)) return current
      const nextAt = snap && cell ? roomCellFoot(current, cell) : pixel
      if (entry.at[0] === nextAt[0] && entry.at[1] === nextAt[1]) return current
      return { ...current, items: current.items?.map((item, i) => i === selected.index ? { ...item, at: nextAt } : item) }
    }
    const prop = current.props[selected.index]
    if (!prop || (snap && !cell)) return current
    const footprint: Point = Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : [1, 1]
    const [fx, fy] = roomPropFoot(current, [0, 0], footprint)
    const [cx, cy] = roomCellFoot(current, [0, 0])
    const [x, y] = cell && (snap || current.version === 3) ? cell : cellAt([pixel[0] - fx + cx, pixel[1] - fy + cy]) ?? cell ?? [prop.x, prop.y]
    const [px, py] = roomPropFoot(current, [x, y], footprint)
    const offset: Point = snap ? [0, 0] : [pixel[0] - px, pixel[1] - py]
    if (x === prop.x && y === prop.y && offset.every((n, i) => n === (prop.offset?.[i] ?? 0))) return current
    return { ...current, props: current.props.map((entry, i) => i === selected.index ? { ...entry, x, y,
      ...(offset.some((n) => n !== 0) || entry.offset ? { offset } : {}) } : entry) }
  }

  function added(current: RoomPlacement, asset: RoomAsset, at: Point, cell: Point) {
    const order = roomNextOrder(current)
    // Only a prop placed from now on opens or breaks by itself; those already in rooms stay as they were.
    const change = asset.kind === 'prop' ? newPropChange(initial.props[asset.name]?.states) : undefined
    if (asset.kind === 'item') {
      const items = current.items ?? []
      const selected = { kind: asset.kind, index: items.length }
      const next = { ...current, items: [...items, { asset: asset.name, at: roomCellFoot(current, cell), order }] }
      return { selected, next: moved(next, selected, at, cell, snap) }
    }
    const selected = { kind: asset.kind, index: asset.kind === 'actor' ? current.actors.length : current.props.length }
    const next: RoomPlacement = asset.kind === 'actor'
      ? { ...current, actors: [...current.actors, { asset: asset.name, at: roomCellFoot(current, cell), scale: initial.actors[asset.name]?.gameScale ?? 1, tag: initial.actors[asset.name]?.role ?? '', order }] }
      : { ...current, props: [...current.props, { name: asset.name, x: cell[0], y: cell[1], order,
        ...(change && { change }) }] }
    if (asset.kind === 'prop' && current.version === 3 && !snap) {
      const footprint: Point = footprints[asset.name] ?? [1, 1]
      const [fx, fy] = roomPropFoot(current, cell, footprint)
      const [cx, cy] = roomCellFoot(current, cell)
      at = [at[0] + fx - cx, at[1] + fy - cy]
    }
    if (asset.kind === 'actor' && current.view === 'side') {
      const [x, y] = roomCellFoot(current, cell)
      const foot = snapSideRoomFoot(current, [snap ? x : Math.round(at[0]), y - current.tileSize], snap ? [x, y] : [Math.round(at[0]), Math.round(at[1])])
      next.actors[selected.index] = { ...next.actors[selected.index], at: foot }
      return { selected, next }
    }
    return { selected, next: moved(next, selected, at, cell, snap) }
  }

  function dropAsset(at: Point) {
    const hit = stageHit(at)
    if (hit) placeInCell(hit.ground, hit.cell, at)
  }

  function placementAt(at: Point, only?: RoomItem['kind']): RoomItem | null {
    // Asked for one kind (a chest, a 등장 위치) while something is over the room: as saved, without what is being dragged.
    const ordered = stageMap.version === 3 && !only ? frame.sprites : sprites
    for (let i = ordered.length - 1; i >= 0; i--) {
      const sprite = ordered[i]
      const { kind } = sprite
      const movable = kind === 'actor' || kind === 'prop' || kind === 'item'
      if (!layerOpacity(kind) || (!movable && stageMap.version !== 3) || (only && kind !== only)) continue
      const layered = showMotion && kind === 'prop' && !!sprite.prop.layers
      const box = placementBox(sprite, layered ? layeredBounds : undefined)
      const dx = Math.floor(at[0] - box.x), dy = Math.floor(at[1] - box.y)
      if (dx < 0 || dy < 0 || dx >= box.width || dy >= box.height) continue
      if (layered) {
        const canvas = boardRef.current?.querySelector<HTMLCanvasElement>(`[data-room-prop="${sprite.index}"]`)
        if (canvas?.getContext('2d')?.getImageData(dx, dy, 1, 1).data[3]) return { kind, index: sprite.index }
        continue
      }
      const { image } = sprite.prop
      const x = roomSpriteSample(dx, image.width, sprite.width)
      const y = roomSpriteSample(dy, image.height, sprite.height)
      if (image.data[(y * image.width + x) * 4 + 3]) {
        return movable ? { kind, index: sprite.index } : null
      }
    }
    return null
  }

  function applyDoodlePass() {
    if (!doodleSource || locked) return
    const current = latest.current
    const cells = roomDoodleImportCells(current, doodleSource.snapshot, footprints, doodleSource)
      .filter((cell) => cell.status === 'available' && !excludedDoodleCells.has(mapCellKey(cell)))
      .map(({ x, y }) => ({ x, y }))
    if (!cells.length) return
    const previous = roomDoodleApplied(doodleSource, current.doodleApplied)
    const next: RoomPlacement = {
      ...current, passCheck: 'needed',
      passEdits: [...current.passEdits, ...cells.map((cell) => ({ ...cell, pass: 'block' as const }))],
      doodleApplied: { ...previous, pass: [...previous.pass, ...cells] }
    }
    if (edit(next, false, () => {
      if (!current.passCheck) confirmedPass.current = current.pass
      remember()
    })) {
      chooseTool('pass')
      setLayers((layers) => ({ ...layers, pass: { visible: true, opacity: layers.pass.opacity || 100 } }))
      setNotice(`통행 초안 ${cells.length}칸 적용`)
    }
  }

  // A new exit takes no name this room had since it opened or another room's link still names, so removing an
  // exit never hands its links to the next one.
  async function reservedExitIds() {
    const linked = await window.wb.makerRoomLinkedIds(gameId, name)
    if (latest.current !== map) {
      setNotice('확인 중 배치가 바뀌었습니다. 출입구를 다시 선택하세요.')
      return null
    }
    if (linked.ok) return new Set([...givenExitIds.current, ...linked.ids])
    setNotice(linked.message)
    return null
  }

  async function chooseDoodleAction(action: 'exit' | 'side-pass', cell: Point) {
    chooseTool(action === 'exit' ? 'exit' : 'pass')
    if (action === 'side-pass') {
      setLayers((layers) => ({ ...layers, pass: { visible: true, opacity: layers.pass.opacity || 100 } }))
      setDoodlePass(cell)
      return
    }
    setExitIndex(null)
    setExitMode('new')
    const reserved = await reservedExitIds()
    if (!reserved) return
    setExitDraft({ id: nextRoomExitId(reserved), frame: '', openFrame: '' })
    setDoodleExit(cell)
  }

  /** W93 #9: what the person still decides about the frames of the exit just placed or moved (`resolveWalls` picks them). */
  function exitFrameNote(index: number): string {
    const room = latest.current
    const exit = room.exits[index]
    if (!exit) return ''
    const box = quarterExitFrameNote(room, exit, registeredFrames, initial.wallSets)
    if (box !== null) return box
    const set = exitFrameSet(registeredFrames, exit.frame)
    if (!set) return ''
    if (!exitFramePick(room, exit.cell, registeredFrames, set)) return '문틀 방향 모름 · 직접 고르기'
    return exit.openFrame ? '' : '열린 그림 없음'
  }

  function roomAddonNotice(summary?: string, details?: ReactNode, action?: ReactNode) {
    const updated = !justPublished && addonNote
    if (!summary && !addonWarnings.length && !updated) return null
    const count = addonWarnings.length + Number(!!summary)
    const label = summary ?? (updated ? '애드온을 앱 것으로 바꿈' : `안내 ${count}`)
    return <>
      <details className="room-addon-details">
        <summary className="caption">{label}{summary && count > 1 && ` · 안내 ${count}`} · 자세히</summary>
        <div className="room-addon-panel">
          {addonWarnings.map((warning) => <p className="caption" key={warning}>{warning}</p>)}
          {details}
          {updated && <p className="caption" role="status">{updated}</p>}
        </div>
      </details>
      {action}
    </>
  }

  /** A placed door follows the pointer to another cell. */
  function dragExit(event: PointerEvent<HTMLElement>, index: number) {
    setExitIndex(index)
    setExitMode('select')
    const { pointerId } = event
    const from = latest.current.exits[index].cell
    let to: Point | null = null
    const free = (cell: Point) => !latest.current.exits.some((entry, at) => at !== index && entry.cell.join() === cell.join())
    const move = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return
      const cell = stageHit(mapPoint(next))?.cell
      to = cell && cell.join() !== from.join() && free(cell) ? cell : null
      setExitDrag(to && { index, cell: to })
    }
    const stop = (next: Event) => {
      if (next instanceof globalThis.PointerEvent && next.pointerId !== pointerId) return
      if (next instanceof KeyboardEvent && next.key !== 'Escape') return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', stop, true)
      setExitDrag(null)
      if (next.type !== 'pointerup' || !to) return
      const cell = to, current = latest.current
      if (!updatePlacement({ ...current, exits: current.exits.map((entry, at) => at === index ? { ...entry, cell } : entry) })) return
      const note = exitFrameNote(index)
      if (note) setNotice(note)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', stop, true)
  }

  async function putExit(cell: Point, fromDoodle = false) {
    if (doodleExit && !fromDoodle) return
    const current = latest.current
    const existing = current.exits.findIndex(({ cell: [x, y] }) => x === cell[0] && y === cell[1])
    if (exitMode === 'move') {
      if (existing >= 0) {
        if (existing !== exitIndex) setNotice('이미 출입구가 있는 칸')
        return
      }
      if (updatePlacement({ ...current, exits: current.exits.map((entry, i) => i === exitIndex ? { ...entry, cell } : entry) })) {
        setExitMode('select')
        const note = exitFrameNote(exitIndex ?? -1)
        if (note) setNotice(note)
      }
      return
    }
    if (existing >= 0 || exitMode === 'select') {
      setExitIndex(existing >= 0 ? existing : null)
      setExitMode('select')
      return
    }
    const { id, frame, openFrame } = exitDraft
    const reserved = await reservedExitIds()
    if (!reserved) return
    const exitID = id || nextRoomExitId(reserved)
    if (id && current.exits.some((exit) => exit.id === id)) {
      setNotice('같은 이름의 출입구 있음')
      return
    }
    if (reserved.has(exitID)) {
      setNotice(`「${exitID}」 · 지운 출입구나 다른 방 연결이 쓰는 이름 · 다른 이름 쓰기`)
      return
    }
    const door: MapExit = { id: exitID, cell, ...(frame ? { frame } : {}), ...(openFrame ? { openFrame } : {}),
      ...(current.view === 'top-down' ? { framePosition: 'cell' } : {}), ...(current.view === 'side' ? { tall: true } : {}) }
    // The closed door picked under the room brings the open and locked pictures of its set.
    const next: RoomPlacement = { ...current, exits: [...current.exits, frame && !fromDoodle ? pickClosedFrame(current, door, initial.props) : door] }
    if (fromDoodle && doodleSource) {
      if (!id) {
        setNotice('출입구 이름 없음')
        return
      }
      const [x, y] = cell
      if (!roomDoodleImportCells(current, doodleSource.snapshot, footprints, doodleSource)
        .some((mark) => mark.x === x && mark.y === y && mark.action === 'exit')) {
        setNotice('낙서 출입구 칸이 바뀜 · 방 다시 열기')
        return
      }
      const applied = roomDoodleApplied(doodleSource, current.doodleApplied)
      next.doodleApplied = { ...applied, exits: [...applied.exits, { id: exitID, cell }] }
    }
    if (updatePlacement(next)) {
      setDoodleExit(null)
      setExitIndex(current.exits.length)
      setExitMode('select')
      const note = exitFrameNote(current.exits.length)
      if (note) setNotice(note)
    }
  }

  function selectAt(hit: RoomItem | null, cell: Point | null) {
    setItem(hit)
    if (hit || item) setSelectedCell(null)
    else {
      setSelectedCell(cell)
      setCellScope('cell')
    }
  }

  /** W96 「돌려 보기」: a drag with the right button (or Alt and the left one) turns the view 90° per step. */
  function startTurning(event: PointerEvent<HTMLCanvasElement>): boolean {
    if (!turnable || !turnTool || stroke.current || draggingItem.current || !(event.button === 2 || (event.button === 0 && event.altKey))) return false
    turning.current = { pointer: event.pointerId, x: event.clientX, from: turn }
    event.currentTarget.setPointerCapture(event.pointerId)
    return true
  }
  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (startTurning(event)) return
    if (event.button === 1) {
      startPanning(event)
      return
    }
    if (event.button !== 0 || locked || stroke.current || draggingItem.current) return
    event.currentTarget.focus({ preventScroll: true })
    setKeyboardCell(null)
    if (inspectingDoodle) {
      setDoodleCell(stageHit(mapPoint(event))?.cell ?? null)
      return
    }
    if (tool === 'picture') {
      startPanning(event, () => setActivePicture(null))
      return
    }
    const at = mapPoint(event)
    const cell = stageHit(at)?.cell
    if (tool === 'terrain' && tileDetail.begin(event, detailPieces, at, {
      fromView: (cell) => r ? quarterMapCell(cell, map.size, r) : cell,
      point: (pointer) => mapPoint(pointer),
      cell: (point) => stageHit(point)?.cell,
      rise: (cell) => heightCellRise(stageMap, cell),
      anchor: (cell) => {
        const [x, y] = mapCellPosition(stageMap, ...cell)
        return [x + stageMap.tileSize / 2, y + mapTileHeight(stageMap) / 2 - heightCellRise(stageMap, cell)]
      },
      current: () => latest.current,
      valid: (placement, piece, target) => {
        const next = r ? turnView(placement) : flatView && placement.version === 3 ? withoutMapHeight(placement) : placement
        return renderRoomGround(stageSettings, next, setData, undefined, initial.materials).detailPieces?.some(entry =>
          entry.pinned && entry.id === piece.id && entry.tileset === piece.tileset && entry.terrain === piece.terrain &&
          entry.at.join() === viewCell(target).join()) ?? false
      },
      save: updatePlacement
    })) return
    if (tool === 'exit') {
      const placed = cell && !doodleExit && exitMode !== 'move' ? map.exits.findIndex((entry) => entry.cell.join() === cell.join()) : -1
      if (placed >= 0) dragExit(event, placed)
      else if (cell) putExit(cell)
      return
    }
    if (tool === 'place') {
      if (asset) {
        dropAsset(at)
        return
      }
      const hit = placementAt(at)
      if (!hit) startPanning(event, () => selectAt(null, cell ?? null))
      else {
        selectAt(hit, cell ?? null)
        const sprite = sprites.find((entry) => entry.kind === hit.kind && entry.index === hit.index)!
        draggingItem.current = {
          pointer: event.pointerId, item: hit, start: at,
          offset: [sprite.screenAt[0] - at[0], sprite.screenAt[1] - at[1]], previousItem: item, previousCell: selectedCell
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      return
    }
    if (!cell) return
    event.currentTarget.setPointerCapture(event.pointerId)
    if (tool === 'wall') setWallSkipped([])
    if (tool === 'terrain' || tool === 'height') setPaintingGround(true)
    stroke.current = { pointer: event.pointerId, point: cell, screen: at, placement: latest.current,
      padTop, wallSkipped, directionCell, heightNotice }
    if (r) setStrokeTurn(r)
    paint([cell])
  }
  /** The room pulled aside to see the rest of it: from an empty place, or anywhere with the middle button. */
  function startPanning(event: PointerEvent<HTMLElement>, press?: () => void) {
    const stage = stageRef.current
    if (!stage) return
    event.preventDefault()
    const { clientX, clientY, pointerId } = event
    const from = [stage.scrollLeft, stage.scrollTop]
    let moved = false
    const move = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return
      const dx = next.clientX - clientX, dy = next.clientY - clientY
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      stage.dataset.panning = ''
      stage.scrollTo(from[0] - dx, from[1] - dy)
    }
    const stop = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      delete stage.dataset.panning
      if (!moved && next.type === 'pointerup') press?.()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }
  function rememberStagePointer({ clientX, clientY, currentTarget }: PointerEvent<HTMLCanvasElement>) {
    stagePointer.current = { clientX, clientY, canvas: currentTarget }
  }

  function updatePointerHover(at: Point | null) {
    const point = at ? stageHit(at)?.cell ?? null : null
    setHover((current) => current?.[0] === point?.[0] && current?.[1] === point?.[1] ? current : point)
    const hit = at && canInspectPlacement && !draggingItem.current ? placementAt(at) : null
    setHoverItem((current) => sameItem(current, hit) ? current : hit)
    return point
  }

  function refreshPlacementHover() {
    const pointer = stagePointer.current
    if (!pointer || !canInspectPlacement || draggingItem.current) return
    const onCanvas = document.elementFromPoint(pointer.clientX, pointer.clientY) === pointer.canvas
    updatePointerHover(onCanvas ? mapPoint(pointer) : null)
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const turnDrag = turning.current
    if (turnDrag?.pointer === event.pointerId) {
      setTurn(addTurn(turnDrag.from, Math.trunc((event.clientX - turnDrag.x) / TURN_STEP)))
      return
    }
    rememberStagePointer(event)
    const at = mapPoint(event)
    const point = updatePointerHover(at)
    if (tool === 'place' && (asset || draggingItem.current)) {
      setTarget(point || (draggingItem.current && stageMap.version === 3) ? at : null)
    }
    const active = stroke.current
    if (!active || active.pointer !== event.pointerId || editablePlacements || locked) return
    if (stageMap.version === 3) {
      const cells = heightStrokeCells(stageMap, heightTiles, active.screen, at)
        .filter(([x, y]) => x !== active.point?.[0] || y !== active.point?.[1])
      if (cells.length) paint(cells)
    } else if (point && (point[0] !== active.point?.[0] || point[1] !== active.point?.[1])) {
      paint(active.point ? mapLine(active.point, point) : [point])
    }
    active.point = point
    active.screen = at
  }
  function dragged(current: RoomPlacement, at: Point, drag: NonNullable<typeof draggingItem.current>) {
    const [dx, dy] = drag.offset
    const foot: Point = [at[0] + dx, at[1] + dy]
    let shift: Point = [0, 0]
    if (drag.item.kind === 'prop') {
      const prop = current.props[drag.item.index]
      if (!prop) return current
      const [fx, fy] = roomPropFoot(current, [0, 0], footprints[prop.name] ?? [1, 1])
      const [cx, cy] = roomCellFoot(current, [0, 0])
      shift = [fx - cx, fy - cy]
    }
    if (r && drag.item.kind === 'prop') {
      const prop = current.props[drag.item.index]
      if (!prop) return current
      const hit = unturnPropFoot(current, foot, r, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : [1, 1])
      return moved(current, drag.item, hit?.foot ?? unturnRoomPixel(current, foot, r), hit?.cell ?? null, snap)
    }
    if (r) {
      const saved = unturnRoomPixel(current, foot, r)
      return moved(current, drag.item, saved, cellAt(saved), snap)
    }
    const anchor: Point = [foot[0] - shift[0], foot[1] - shift[1] - (current.view === 'side' ? 0.5 : 0)]
    const hit = stageHit(anchor)
    if (stageMap.version !== 3) return moved(current, drag.item, foot, hit?.cell ?? null, snap)
    if (!hit) return current
    return moved(current, drag.item, [hit.ground[0] + shift[0], hit.ground[1] + shift[1]], hit.cell, snap)
  }

  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (turning.current?.pointer === event.pointerId) {
      turning.current = null
      return
    }
    const active = stroke.current
    const drag = draggingItem.current
    const ownsStroke = active?.pointer === event.pointerId
    const ownsDrag = drag?.pointer === event.pointerId
    if (event.type !== 'pointerup' || locked) {
      if (ownsStroke || ownsDrag) cancelPointerEdit()
      return
    }
    if (ownsStroke) {
      stroke.current = null
      setStrokeTurn(null)
      setPaintingGround(false)
      const { placement } = active
      if (placement !== latest.current && !(tool === 'terrain' ? editGround(placement) : edit(placement, false, remember))) setMap(latest.current)
      return
    }
    if (!ownsDrag && (drag || event.button !== 0)) return
    rememberStagePointer(event)
    if (ownsDrag) {
      draggingItem.current = null
      setTarget(null)
      const at = mapPoint(event)
      const movedEnough = Math.hypot(at[0] - drag.start[0], at[1] - drag.start[1]) * zoom >= 3
      const pickup = movedEnough && drag.item.kind === 'item' ? latest.current.items?.[drag.item.index] : undefined
      const holder = pickup ? holderAt(at) : null
      if (pickup && holder !== null && putInHolder(holder, pickup, drag.item.index)) return
      const comer = movedEnough && drag.item.kind === 'actor' ? latest.current.actors[drag.item.index] : undefined
      const line = comer ? spawnAt(at, comer.asset, drag.item.index) : null
      if (comer && line !== null && putInSpawn(line, comer.asset, drag.item.index)) return
      if (movedEnough && (stageMap.version === 3 || stageHit(at)) && updatePlacement(dragged(latest.current, at, drag))) return
    }
    refreshPlacementHover()
  }
  function cancelPointerEdit() {
    const active = stroke.current
    const picture = pictureDrag.current
    const drag = draggingItem.current
    stroke.current = null
    setStrokeTurn(null)
    pictureDrag.current = null
    draggingItem.current = null
    setTarget(null)
    if (active) {
      setPaintingGround(false)
      setMap(latest.current)
      setWallSkipped(active.wallSkipped)
      setDirectionCell(active.directionCell)
      setHeightNotice(active.heightNotice)
    }
    if (picture) {
      setActivePicture(picture.previous)
      setPictureMove(null)
    }
    if (drag) {
      setItem(drag.previousItem)
      setSelectedCell(drag.previousCell)
    }
    const detail = tileDetail.cancel()
    setEdgePull(null)
    setShortPictures(null)
    return !!(active || picture || drag || detail || edgePull || shortPictures?.map === map)
  }
  function chooseTool(next: RoomTool) {
    cancelPointerEdit()
    setSelectedCell(null)
    setHoverItem(null)
    setShowDoodle(false)
    setDoodleCell(null)
    setDoodleExit(null)
    setDoodlePass(null)
    setWallSkipped([])
    setHeightNotice('')
    setDirectionCell(null)
    setTool(next)
    if (next !== 'picture') setCameraPreview(false)
    if (next === 'exit' && next !== tool) setExitMode(exitIndex === null ? 'new' : 'select')
    setAsset(null)
    setTarget(null)
    if (next === 'pass' && !passToggled.current) setLayers((current) =>
      current.pass.visible ? current : { ...current, pass: { ...current.pass, visible: true } })
  }
  function selectItem(next: RoomItem) {
    chooseTool('place')
    setItem(next)
  }
  function changeFront(front: boolean) {
    if (locked || item?.kind !== 'prop' || map.view !== 'side') return
    updatePlacement({ ...map, props: map.props.map((prop, index) => index === item.index ? { ...prop, front } : prop) })
  }
  function duplicate() {
    if (!item || (item.kind === 'prop' && map.props.length >= 1024)) return
    const order = roomNextOrder(map)
    if (item.kind === 'actor') {
      const { end: _, ...actor } = map.actors[item.index]
      if (updatePlacement({ ...map, actors: [...map.actors, { ...actor, order }] })) {
        setItem({ ...item, index: map.actors.length })
      }
    } else if (item.kind === 'item') {
      const items = map.items ?? []
      if (updatePlacement({ ...map, items: [...items, { ...items[item.index], order }] })) {
        setItem({ ...item, index: items.length })
      }
    } else {
      if (updatePlacement({ ...map, props: [...map.props, { ...map.props[item.index], order }] })) {
        setItem({ ...item, index: map.props.length })
      }
    }
  }
  function remove() {
    if (!item) return
    const next = item.kind === 'actor' ? { ...map, actors: map.actors.filter((_, i) => i !== item.index) }
      : item.kind === 'item' ? { ...map, items: map.items?.filter((_, i) => i !== item.index) }
      : { ...map, props: map.props.map((prop, i) => prop.order === undefined ? { ...prop, order: i } : prop).filter((_, i) => i !== item.index) }
    if (updatePlacement(next)) {
      setItem(null)
      setHoverItem(null)
    }
  }
  function removeExit() {
    if (exitIndex === null) return
    if (!updatePlacement({ ...map, exits: map.exits.filter((_, index) => index !== exitIndex) })) return
    setExitIndex(null)
    setExitMode('select')
  }

  function shortcutsDisabled(event: ReactKeyboardEvent<HTMLElement>) {
    return locked || !!form || event.defaultPrevented || event.altKey || event.nativeEvent.isComposing ||
      isEditableTarget(event.target) || !!document.querySelector('section.help, dialog[open]')
  }

  function shortcuts(event: ReactKeyboardEvent<HTMLElement>) {
    if (shortcutsDisabled(event)) return
    if (event.metaKey || event.ctrlKey) {
      if (event.key.toLowerCase() !== 'z') return
      event.preventDefault()
      event.currentTarget.focus({ preventScroll: true })
      cancelPointerEdit()
      void undoOrRedo(event.shiftKey ? 'redo' : 'undo')
    } else if (event.key === 'Escape') {
      if (cancelPointerEdit()) {
        event.preventDefault()
        return
      }
      setDoodleExit(null)
      setDoodlePass(null)
      if (tool === 'exit') {
        if (exitMode !== 'move') setExitIndex(null)
        setExitMode('select')
        setExitDraft({ id: '', ...NO_DOOR })
      }
      if (tool === 'picture') setActivePicture(null)
      if (tool === 'place' && asset) {
        // The last one placed stays picked, to be adjusted.
        setAsset(null)
        setTarget(null)
      } else if (tool === 'place') {
        setItem(null)
        setSelectedCell(null)
      }
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (tool === 'place' && item) remove()
      else if (tool === 'exit' && exitIndex !== null) removeExit()
      else if (tool === 'picture' && selectedPicture) removePicture()
      else if (!tileDetail.remove(detailMapPiece, latest.current, updatePlacement)) return
      event.preventDefault()
      event.currentTarget.focus({ preventScroll: true })
    }
  }

  function stageKeys(event: ReactKeyboardEvent<HTMLCanvasElement>) {
    if (inspectingDoodle && event.key === 'Escape') {
      setShowDoodle(false)
      setDoodleCell(null)
      return
    }
    if (!inspectingDoodle) shortcuts(event)
    if ((!inspectingDoodle && tool === 'picture') || shortcutsDisabled(event) || event.metaKey || event.ctrlKey || stroke.current || draggingItem.current) return
    const [x, y] = keyboardCell ?? hover ?? [0, 0]
    const maxX = map.size[0] - 1
    const maxY = map.size[1] - 1
    let next: Point
    switch (event.key) {
      case 'ArrowLeft': next = [Math.max(0, x - 1), y]; break
      case 'ArrowRight': next = [Math.min(maxX, x + 1), y]; break
      case 'ArrowUp': next = [x, Math.max(0, y - 1)]; break
      case 'ArrowDown': next = [x, Math.min(maxY, y + 1)]; break
      case ' ':
      case 'Enter': {
        event.preventDefault()
        if (event.repeat) return
        if (inspectingDoodle) setDoodleCell([x, y])
        else if (tool === 'exit') putExit([x, y])
        else if (tool === 'place') {
          const [left, top] = mapCellPosition(settings, x, y)
          const at: Point = [left + settings.tileSize / 2, top + mapTileHeight(settings) / 2]
          // Review 4: the sprites are on the (maybe turned) board, so look where the board shows the cell.
          const [vx, vy] = viewCell([x, y])
          const [viewLeft, viewTop] = mapCellPosition(stageSettings, vx, vy)
          const shown: Point = [viewLeft + stageSettings.tileSize / 2, viewTop + mapTileHeight(stageSettings) / 2 - heightCellRise(stageMap, [vx, vy])]
          if (asset) placeInCell(at, [x, y])
          else selectAt(placementAt(shown), [x, y])
        } else paint([[x, y]])
        return
      }
      default: return
    }
    event.preventDefault()
    setKeyboardCell(next)
  }

  function confirmPass() {
    const { passCheck, ...confirmed } = latest.current
    if (passCheck) edit(confirmed, true, () => { confirmedPass.current = confirmed.pass })
  }

  function updateRoomAddon(note: string, supportsOutside: boolean) {
    setAddonNote(note)
    const next = map.view === 'quarter' && supportsOutside
    if (next === outsideFloor) return
    setOutsideFloor(next)
    setSceneFresh(false)
    setOutsideSincePublish(true)
  }

  async function acknowledgeResize(id: string) {
    setAcknowledgingResize(true)
    try {
      const resizeHistory = await window.wb.makerRoomAcknowledgeResize(gameId, name, id)
      setSnapshot((current) => ({ ...current, resizeHistory }))
    } catch (error) { setNotice(errorText(error)) }
    finally { setAcknowledgingResize(false) }
  }

  /** Wait for the working file to hold the newest edit. False when saving is stuck. */
  async function settled(): Promise<boolean> {
    await flushRoomSaves()
    return !save.current.running && !save.current.blocked && !save.current.pending.length
  }
  async function waitForSource() {
    const queue = save.current
    while (queue.running) await queue.task
    if (queue.blocked || queue.pending.length) throw new Error(queue.blocked?.message ?? '방 저장 중 · 저장을 마친 뒤 다시 시도하세요.')
  }
  async function saveVersion(): Promise<RoomVersions | null> {
    setNotice('')
    if (!await settled()) return null
    try {
      const result = await window.wb.makerRoomVersionSave(gameId, name, save.current.revision)
      if (!result.ok) throw new Error(result.message)
      setVersions(result.versions)
      return result.versions
    } catch (error) {
      setNotice(errorText(error))
      return null
    }
  }
  /** K1: every changed room goes into the game first, then this room starts. `skip`: rooms left out after the question. */
  async function tryInGodot(skip?: string[]) {
    if (makingScene || sceneOpening) return
    setPlayStops(null)
    setMakingScene(true)
    setHeightNotice('')
    setNotice('')
    setSceneOpenError('')
    try {
      if (!await settled()) return
      const result = await window.wb.makerRoomVersionTry(gameId, name, save.current.revision)
      if (!result.ok) throw new Error(result.message)
      setScene(result.scene)
      setSceneFresh(true)
      setVersions(result.versions)
      const play = await window.wb.makerRoomsPlay(gameId, { room: name, scene: `res://${result.scene.path}` }, skip)
      if (!play.ok) {
        if (play.stopped.length) setPlayStops(play)
        else setNotice(play.message)
        return
      }
      if (play.opened) showPublished(play.opened)
      if (play.notes.length) setNotice(play.notes.join(' '))
      setMakingScene(false)
      setSceneOpening('Godot을 여는 중…')
      const opened = await window.wb.playGodotScene(gameId, play.scene)
      if (!opened.ok) {
        setSceneOpenError(opened.message ?? 'Godot 장면 열기 실패')
        return
      }
      setVersions(await window.wb.makerRoomCheck(gameId, name, result.version, { opened: true }))
      setStartRead((count) => count + 1)
      if (result.mainSceneSet) setStartNotice('게임에 시작 장면이 없어 이 방을 시작 장면으로 정함')
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setMakingScene(false)
      setSceneOpening('')
    }
  }
  async function chooseStartRoom(replaceChosen = false): Promise<void> {
    setMoreOpen(false)
    setNotice('')
    setStartNotice('')
    try {
      const result = await window.wb.makerRoomSetStart(gameId, name, replaceChosen)
      if (result.ok) {
        setStartRoom(result.state)
        setStartNotice(startRoomNotice)
        return
      }
      if (result.chosen === undefined || replaceChosen) {
        setNotice(result.message)
        return
      }
      if (window.confirm(`게임 시작 장면이 따로 있음(${result.chosen}) · 이 방으로 바꿀까요?`)) await chooseStartRoom(true)
    } catch (error) { setNotice(errorText(error)) }
  }
  async function markTried(version: number, mark: RoomCheckMark) {
    try { setVersions(await window.wb.makerRoomCheck(gameId, name, version, mark)) }
    catch (error) { setNotice(errorText(error)) }
  }
  /** The version is saved when the room goes in, not when the dialog opens (취소 leaves no new version). */
  async function publishSaved(): Promise<void> {
    const version = currentVersion?.version ?? (await saveVersion())?.versions.at(0)?.version
    if (version !== undefined) await publish(undefined, false, version)
  }
  const installedTerrain = versions.inGame === undefined ? initial.unnumberedInstalledTerrain : publishBase
  const installedLayerChange = installedTerrain && roomLayerChange(installedTerrain, map)
  const installedTilesets = installedTerrain?.tilesets
  const newCovers = installedTilesets ? map.tilesets.flatMap(({ name, lower }) => {
    const cover = initial.tiles[name]
    if (cover?.layout !== 16 || (lower !== null && !cover.lowerEmpty)) return []
    if (installedTilesets.some((link) => link.name === name)) return []
    return [cover.displayName ?? name]
  }) : []
  function askPublish() {
    // The game holds only the layout draft 배치 초안 put in and this version was tried without a problem, so
    // putting the placed room in asks nothing again. Anything the dialog would warn about still opens it.
    // Props moved or removed since the draft went in still open it.
    if (initial.inGameDraft && samePreviewProps(initial.inGameDraft.props, map.props) && versions.inGame === undefined &&
      currentVersion?.check?.tried?.result === 'ok' && !installedLayerChange && !newCovers.length &&
      !hasCodeHandoff && !materialChanges.length && !footingWarning && !map.resizeChanges?.length) {
      void publishSaved()
      return
    }
    setPublishBase(null)
    const inGame = versions.inGame
    if (inGame !== undefined && inGame !== currentVersion?.version) {
      void window.wb.makerRoomVersionRead(gameId, name, inGame).then(setPublishBase, () => setPublishBase(null))
    }
    publishDialog.current?.showModal()
  }
  /** The press waits for the save it may have started, then asks about the room as it is by then. */
  const askPublishNow = useRef(askPublish)
  askPublishNow.current = askPublish
  async function publish(approval?: RoomPublishApproval, afterAddonUpdate = false, version = currentVersion?.version) {
    if (save.current.running || save.current.blocked) return
    setPublishing(true)
    setNotice('')
    try {
      const result = await window.wb.makerRoomPublish(gameId, name, save.current.revision, approval, afterAddonUpdate, version)
      if (!result.ok) {
        if (result.revision) save.current.revision = result.revision
        setRegistrationReview(result)
        return
      }
      showPublished(result)
    } catch (error) { setNotice(errorText(error)) }
    finally { setPublishing(false) }
  }

  function showPublished(result: Extract<RoomPublishResult, { ok: true }>) {
    setRegistrationReview(null)
    if ('room' in result) {
      setRegistrationBackups(result.backups ?? [])
      const room = result.room
      const next = room.placement
      if (editableLayout(latest.current) !== editableLayout(next)) {
        history.current = { undo: [], redo: [] }
        chooseTool('place')
        setItem(null)
        setExitIndex(null)
        setExitMode('new')
        setKeyboardCell(null)
        setHover(null)
        setTerrain(next.terrains[0].id)
      }
      if (!Object.hasOwn(room.wallSets, wall)) {
        const available = Object.keys(room.wallSets).sort()[0] ?? ''
        setWall(available)
        setWallBrush(available ? 'high' : 'erase')
      }
      latest.current = next
      save.current.base = next
      save.current.revision = room.revision
      setMap(next)
      save.current.wallRevision = room.wallRevision
      setSnapshot(room)
      setScene(room.scene)
      setSceneFresh(room.sceneCurrent)
      setOutsideFloor(room.outsideFloor)
      if (room.versions) setVersions(room.versions)
      publishedPlacement.current = room.inGame ? next : null
      setPublished(room.inGame)
      setOutsideSincePublish(false)
      setRegistered(room.registered)
      setJustPublished(registered ? 'again' : 'new')
      setStartRead((count) => count + 1)
      if (result.startRoomProblem) setNotice(result.startRoomProblem)
      else if (result.startRoomSet) setStartNotice(startRoomNotice)
    } else {
      save.current.blocked = { message: result.reopenProblem, draft: '' }
      setRegistered(true)
      setFailure(save.current.blocked)
    }
  }

  async function recoverRegistration(choice?: MaterialRecoveryChoice) {
    setPublishing(true)
    try {
      const result = await window.wb.makerRestoreRegistration(gameId, name, choice)
      const registration = (await window.wb.makerGet(gameId, name))?.registration
      if (result.ok && registration?.state !== 'recovery-needed') {
        onReload(result.message ?? '중단된 등록 복구함')
      } else {
        setRegistrationReview({ ok: false, registration,
          message: result.message ?? registration?.reason ?? '등록 복구 실패' })
      }
    } catch (error) { setNotice(errorText(error)) }
    finally { setPublishing(false) }
  }

  const gameState = published ? '게임에 넣음' : registered ? '게임에 넣은 것과 다름' : '게임에 넣기 전'
  const cursor = keyboardCell ?? hover
  const hoverTerrain = cursor && map.terrains.findIndex((entry) => entry.id === map.terrain[cursor[1]][cursor[0]])
  const hoverPass = cursor && map.pass[cursor[1]][cursor[0]] as keyof typeof passMarks | null
  const drafts = [...new Set([...(failure?.draft ? [failure.draft] : []), ...initial.drafts])]
  const recovery = initial.recovery
  const [width, height] = ground.image.width > 0 ? [ground.image.width, ground.image.height] : mapCanvas(settings)
  const zoom = zoomChoice === 'fit' ? fittingZoom([width, height], Math.max(above, tallestWall), stageSize) : zoomChoice
  const chooseZoom = (choice: ZoomChoice) => {
    setZoomChoice(choice)
    localStorage.setItem(zoomKey, String(choice))
  }
  const showComposition = composition !== 'off'
  const viewportWidth = showComposition ? Math.min(width, initial.viewport[0]) : initial.viewport[0]
  const viewportHeight = showComposition ? Math.min(height, initial.viewport[1]) : initial.viewport[1]
  const division = composition === 'golden' ? (3 - Math.sqrt(5)) / 2 : 1 / 3

  const newestVersion = versions.versions.at(0)
  /** The saved version the working room still is: saving, Godot and the game all speak of this number. */
  /** Pictures of the room whose file was written over since that version. */
  const newPictureFiles = (map.pictures ?? []).filter(({ id }) => {
    const hash = newestVersion?.pictures?.[id]
    return hash && pictureSources[id]?.hash !== hash
  }).length
  const currentVersion = useMemo(() => versions.latest && !newPictureFiles && sameRoomVersion(versions.latest, map) ? newestVersion : undefined,
    [versions.latest, newestVersion, newPictureFiles, map])
  const changesSinceVersion = useMemo(() => versions.latest && !currentVersion ? roomChangeCount(versions.latest, map) + newPictureFiles : 0,
    [versions.latest, currentVersion, newPictureFiles, map])
  /** That version's own pictures. The files were still its own when it was read, but for `oldPictures`. */
  const versionPictures = useMemo(() => ({ ...pictureSources, ...versions.oldPictures }), [versions.latest])
  const frameChoices = useMemo(() => {
    const frames: string[] = []
    const props: string[] = []
    const title = (name: string) => initial.props[name].displayName || name
    // By the name the list shows, since internal ids are no longer shown.
    for (const name of Object.keys(initial.props).sort((a, b) => title(a).localeCompare(title(b), 'ko'))) {
      const prop = initial.props[name]
      if (!prop.folder || !prop.footprint.every((size) => size === 1)) continue
      if (prop.exitFrame) frames.push(name)
      else props.push(name)
    }
    return { frames, props }
  }, [initial.props])
  function stageInstruction(): string {
    switch (tool) {
      case 'place':
        if (asset) return '칸을 누를 때마다 하나씩 놓임 · Esc 그만'
        return '놓은 것이나 칸 고르기 · 끌어 옮기기 · Esc 고름 풀기'
      case 'wall':
        return wallBrush === 'erase' ? '벽 지우기 · 칸을 누르거나 끌기' : '벽 칠하기 · 칸을 누르거나 끌기'
      case 'exit':
        if (exitMode === 'move') return '출입구 옮기기 · 빈 칸 고르기 · Esc 취소'
        if (exitMode === 'new') return '벽이나 길의 칸을 누르면 문이 놓임'
        if (map.view === 'top-down' && frameSetCount > 1 && exit && !exit.frame && !exit.openFrame && !exit.lockedFrame)
          return '문틀 벌 직접 고르기'
        if (exit) return frameChoices.frames.length || frameChoices.props.length || exit.frame || exit.openFrame || exit.lockedFrame
          ? '문틀 고르기 · 「출입구 옮기기」' : '「출입구 옮기기」'
        return '출입구 고르기 · 「새 출입구」'
      case 'height': return heightBrush === 'stair' ? '계단 · 층 앞쪽 칸 고르기' : '높이 칠하기 · 칸을 누르거나 끌기'
      case 'picture': return cameraPreview ? '화면 끌어 옮기기 · 방향키' : selectedPicture ? '끌어 옮기기 · 가장자리로 자르거나 잇기 · 보라색 화살표로 빠르기' : '아래 그림을 방에 끌어 놓기'
      case 'terrain': return '지형 칠하기'
      case 'pass': return '통행 칠하기'
    }
  }
  const selectedSprite = item && sprites.find((entry) => entry.kind === item.kind && entry.index === item.index)
  const drag = draggingItem.current
  const moving = !!drag && !!target && Math.hypot(target[0] - drag.start[0], target[1] - drag.start[1]) * zoom >= 3
  const ghost = useMemo(() => {
    if (!asset || !target || (asset.kind === 'prop' && map.props.length >= 1024)) return null
    const hit = stageHit(target)
    return hit ? added(map, asset, hit.ground, hit.cell) : null
  }, [asset, target, map, stageMap, heightTiles, settings, footprints, initial.actors, snap])
  const doorCell = tool === 'exit' && exitMode === 'new' && exitDraft.frame && !doodleExit && hover && !map.exits.some(({ cell }) => cell.join() === hover.join()) ? hover : null
  const doorKey = exitDrag ? `${exitDrag.index}:${exitDrag.cell.join()}` : doorCell ? `new:${doorCell.join()}:${exitDraft.frame}` : ''
  const withDoor = useMemo(() => {
    if (exitDrag) return { ...map, exits: map.exits.map((entry, index) => index === exitDrag.index ? { ...entry, cell: exitDrag.cell } : entry) }
    return doorCell && { ...map, exits: [...map.exits, { id: 'door', cell: doorCell, frame: exitDraft.frame, ...(map.view === 'top-down' && { framePosition: 'cell' as const }) }] }
  }, [doorKey, map])
  const transient = useMemo(() => tileDetail.preview || withDoor || (ghost?.next ?? (drag && moving && target ? dragged(map, target, drag) : map)),
    [tileDetail.preview, withDoor, ghost, drag, moving, target, map, stageMap, heightTiles, settings, footprints, snap])
  const draggedItem = moving ? drag?.item : undefined
  const heldOver = target && (asset?.kind === 'item' || draggedItem?.kind === 'item') ? holderAt(target) : null
  const comer = asset?.kind === 'actor' ? asset.name : draggedItem?.kind === 'actor' ? map.actors[draggedItem.index]?.asset : undefined
  const joining = target && comer ? spawnAt(target, comer, draggedItem?.index) : null
  const draggedProp = draggedItem?.kind === 'prop' ? transient.props[draggedItem.index] : undefined
  const draggedActor = draggedItem?.kind === 'actor' ? transient.actors[draggedItem.index] : undefined
  const draggedPickup = draggedItem?.kind === 'item' ? transient.items?.[draggedItem.index] : undefined
  const dragPosition = draggedProp ? [draggedProp.x, draggedProp.y] : draggedActor?.at ?? draggedPickup?.at ?? pictureMove?.at
  const visual = useMemo(() => transient === map ? stageMap : r ? turnView(transient)
    : flatView && transient.version === 3 ? withoutMapHeight(transient) : transient, [transient, map, stageMap, flatView, r, turnView])
  const displayed = useMemo(() => visual === stageMap ? sprites : roomSprites(visual, initial.props, initial.actors, preview, wallSprites, initial.items),
    [visual, stageMap, sprites, initial.props, initial.actors, initial.items, preview, wallSprites])
  const unreachable = useMemo((): Point[] | undefined => r ? reachability?.cells.map(viewCell) : reachability?.cells, [r, reachability, viewCell])
  const animateGround = !tileDetail.preview && showMotion && groundOpacity > 0 && !!groundMotion
  // Keep lighting at the saved positions while dragging over animated water.
  const holdFloor = moving && animateGround
  const floorMap = holdFloor ? stageMap : visual
  const floorSprites = holdFloor ? sprites : displayed
  const floorGround = useMemo(() => tileDetail.preview ? renderRoomGround(stageSettings, floorMap, setData, undefined, initial.materials).image : background,
    [tileDetail.preview, floorMap, stageSettings, setData, initial.materials, background])
  const floor = useMemo(() => roomFloorFrame(floorGround, roomRenderPlacement(floorMap, initial.heightFaceColors),
    initial.wallSets, unreachable, hatchOpacity), [floorGround, floorMap, initial.heightFaceColors, initial.wallSets, unreachable, hatchOpacity])
  const frameSprites = useMemo(() => roomFrameSprites(displayed, floor.raised), [displayed, floor.raised])
  const frame = { ground: floor.ground, sprites: frameSprites }
  // The room's light reaches the empty space from the first time its brightness is set.
  const ownBackdrop = { backdrop: map.backdrop ?? initial.clearColor }
  const lit = roomLit(map) || sunPull !== null
  const savedBrightness = roomLit(map) ? map.brightness ?? 100 : 100
  const brightness = sunPull ?? savedBrightness
  const stageLights = useMemo(() => lit ? roomLights(floorSprites, map.view) : noLights, [lit, map.view, floorSprites])
  const [emptyLeft, emptyTop] = cameraPreview ? pictureCamera : roomOrigin
  const [emptyWidth, emptyHeight] = cameraPreview ? initial.viewport : [width, height]
  const emptySpace = useMemo(() => {
    const plain = roomBackdrop({ backdrop: map.backdrop }, 0, 0, emptyWidth, emptyHeight, noLights)
    return plain && mixRoomLight(plain, lightRoomImage(plain, emptyLeft, emptyTop, stageLights, brightness), lighting)
  }, [map.backdrop, emptyLeft, emptyTop, emptyWidth, emptyHeight, stageLights, brightness, lighting])
  const animatePictures = showMotion && stagePictures.some(({ prop, layer }) => layerOpacity(layer) > 0 && prop &&
    initial.props[prop]?.layers?.some(({ durations }) => durations.length > 1))
  const animateProps = showMotion && layerOpacity('prop') > 0 &&
    frame.sprites.some(({ kind, prop }) => kind === 'prop' && prop.layers?.some(({ durations }) => durations.length > 1))
  useEffect(() => { motionClock.play(animateProps || animateGround || animatePictures) }, [motionClock, animateProps, animateGround, animatePictures])
  const hasBackPictures = stagePictures.some((picture) => picture.layer === 'back')
  const outsideMap = useMemo(() => ({
    view: map.view, size: stageMap.size, tileSize: map.tileSize, terrain: stageMap.terrain, terrains: map.terrains, heights: r ? undefined : heights
  }), [map.view, stageMap.size, map.tileSize, stageMap.terrain, map.terrains, heights, r])
  // With a faded floor, draw the outside separately so the base and its moving pixels fade together.
  const combinedOutside = map.view === 'quarter' && !hasBackPictures && !outsideFloor &&
    (!hasMotionTiles || groundOpacity === 1)
  const outsideGround = useMemo(() => {
    if (!combinedOutside) return frame.ground
    // The old renderer combines the ground and the copies in this rectangle. Fade only its ground contribution.
    const ground = frame.ground
    const stage = groundOpacity === 1 ? ground : { ...ground, data: ground.data.slice() }
    if (stage !== ground) {
      for (let i = 3; i < stage.data.length; i += 4) stage.data[i] = Math.round(stage.data[i] * groundOpacity)
    }
    return roomOutsideFloor(stage, outsideMap, background, 0, 0, ground.width, ground.height, false, outsideOpacity, groundOpacity)
  }, [combinedOutside, frame.ground, outsideMap, background, groundOpacity, outsideOpacity])
  const litGround = useMemo(() => lightRoomImage(outsideGround, 0, 0, stageLights, brightness),
    [outsideGround, stageLights, brightness])
  const stageGround = useMemo(() => mixRoomLight(outsideGround, litGround, lighting), [outsideGround, litGround, lighting])
  const stageImages = useMemo(() => frame.sprites.map(({ prop, width, height }) => scaleRoomSprite(prop.image, width, height)), [frame.sprites])
  const litImages = useMemo(() => frame.sprites.map(({ x, y }, index) => lightRoomImage(stageImages[index], x, y, stageLights, brightness)),
    [frame.sprites, stageImages, stageLights, brightness])
  const spriteImages = useMemo(() => stageImages.map((image, index) => mixRoomLight(image, litImages[index], lighting)),
    [stageImages, litImages, lighting])
  const highlight = ghost?.selected ?? (moving ? drag?.item : item)
  const referenceHeight = tool === 'place' ? initial.characterReferenceHeight : undefined
  // The pad around the board shows the outside floor too, as Godot does around the room (STAGE_PAD of CSS padding, more above).
  const padTop = stroke.current?.padTop ??
    Math.ceil(Math.max(STAGE_PAD / zoom, above, tallestWall, referenceHeight ?? 0, -Math.min(0, ...sprites.map((sprite) => sprite.y))))
  const padSide = Math.ceil(STAGE_PAD / zoom)
  const margin = useMemo(() => map.view === 'quarter'
    ? roomOutsideFloor(roomImage(1, 1), outsideMap, background, -padSide, -padTop, background.width + 2 * padSide,
      background.height + padTop + padSide, outsideFloor, outsideOpacity, groundOpacity, combinedOutside ? background : undefined)
    : null, [map.view, outsideMap, background, padTop, padSide, outsideFloor, outsideOpacity, groundOpacity, combinedOutside])
  const stageSpan = useMemo((): Point => [0, width], [width])
  const cameraSpan = useMemo((): Point => [0, initial.viewport[0]], [initial.viewport])
  const litMargin = useMemo(() => margin && lightRoomImage(margin, -padSide, -padTop, stageLights, brightness),
    [margin, padSide, padTop, stageLights, brightness])
  const stageMargin = useMemo(() => margin && litMargin && mixRoomLight(margin, litMargin, lighting), [margin, litMargin, lighting])
  const cameraFloor = useMemo(() => cameraPreview && map.view === 'quarter'
    ? roomOutsideFloor(roomImage(1, 1), outsideMap, background, ...pictureCamera, ...initial.viewport, outsideFloor, outsideOpacity, groundOpacity, combinedOutside ? background : undefined)
    : null, [cameraPreview, map.view, outsideMap, background, pictureCamera, initial.viewport, outsideFloor, outsideOpacity, groundOpacity, combinedOutside])
  const litCamera = useMemo(() => cameraFloor && lightRoomImage(cameraFloor, ...pictureCamera, stageLights, brightness),
    [cameraFloor, pictureCamera, stageLights, brightness])
  const cameraMargin = useMemo(() => cameraFloor && litCamera && mixRoomLight(cameraFloor, litCamera, lighting), [cameraFloor, litCamera, lighting])
  const picturePadLeft = Math.max(STAGE_PAD, ...(map.pictures ?? []).map(({ at }) => Math.min(-at[0], initial.viewport[0]) * zoom))
  const picturePadTop = Math.max(padTop * zoom, ...(map.pictures ?? []).map(({ at }) => Math.min(-at[1], initial.viewport[1]) * zoom))
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageView, setStageView] = useState({ x: 0, y: 0, width: 0, height: 0 })
  useLayoutEffect(() => {
    const stage = stageRef.current
    const board = boardRef.current
    if (!stage || !board) return
    const read = () => {
      const view = stage.getBoundingClientRect()
      const origin = board.getBoundingClientRect()
      const next = { x: origin.left - view.left, y: origin.top - view.top, width: stage.clientWidth, height: stage.clientHeight }
      setStageView((current) => current.x === next.x && current.y === next.y &&
        current.width === next.width && current.height === next.height ? current : next)
      setStageSize((current) => current[0] === stage.offsetWidth && current[1] === stage.offsetHeight ? current
        : [stage.offsetWidth, stage.offsetHeight])
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(stage)
    observer.observe(board)
    stage.addEventListener('scroll', read)
    return () => {
      observer.disconnect()
      stage.removeEventListener('scroll', read)
    }
  }, [cameraPreview, picturePadLeft, picturePadTop])
  // The pads around the room can be larger than what is left beside a fitted room: the room is shown, not the pads.
  useLayoutEffect(() => {
    const stage = stageRef.current, board = boardRef.current
    if (zoomChoice !== 'fit' || !stage) return
    stage.scrollTop = stage.scrollHeight
    if (!board) return
    const [seen, room] = [stage.getBoundingClientRect(), board.getBoundingClientRect()]
    stage.scrollLeft += room.left - seen.left - (stage.clientWidth - room.width) / 2
  }, [zoomChoice, zoom, cameraPreview, picturePadTop, picturePadLeft])

  const canInspectPlacement = tool === 'place' && !asset && !inspectingDoodle && !showOriginal
  const syncPlacementHover = useEffectEvent(refreshPlacementHover)
  useLayoutEffect(() => { syncPlacementHover() }, [stageView, map, showMotion])
  const hoverSprite = canInspectPlacement && !drag && hoverItem && !sameItem(hoverItem, item)
    ? sprites.find((sprite) => sprite.kind === hoverItem.kind && sprite.index === hoverItem.index) : undefined
  const pickedSprite = canInspectPlacement && !moving && selectedSprite && layerOpacity(selectedSprite.kind) > 0 ? selectedSprite : null
  const stageBox = (x: number, y: number, width: number, height: number): StageBox => ({
    x: x * zoom + stageView.x, y: y * zoom + stageView.y, width: width * zoom, height: height * zoom
  })
  const visibleBox = (box: StageBox) => box.x < stageView.width && box.x + box.width > 0 &&
    box.y < stageView.height && box.y + box.height > 0
  const placementStageBox = (sprite: typeof sprites[number]) => {
    const { x, y, width, height } = placementBox(sprite, showMotion ? layeredBounds : undefined)
    return stageBox(x, y, width, height)
  }
  const itemBox = pickedSprite && placementStageBox(pickedSprite)
  const hoverBox = hoverSprite && layerOpacity(hoverSprite.kind) > 0 && placementStageBox(hoverSprite)
  const hitPadding = useMemo(() => {
    const boxes = sprites.map((sprite) => placementBox(sprite, layeredBounds))
    return {
      top: Math.max(0, ...boxes.map((box) => -box.y - above)),
      left: Math.ceil(Math.max(0, ...boxes.map((box) => -box.x))),
      right: Math.ceil(Math.max(0, ...boxes.map((box) => box.x + box.width - width))),
      bottom: Math.ceil(Math.max(0, ...boxes.map((box) => box.y + box.height - height)))
    }
  }, [sprites, layeredBounds, above, width, height])

  function cellInfo(cell: Point | null) {
    if (!canInspectPlacement || !cell) return null
    const [x, y] = cell
    const id = map.terrain[y]?.[x]
    const index = map.terrains.findIndex((entry) => entry.id === id)
    const pass = map.pass[y]?.[x]
    if (index < 0 || (pass !== '.' && pass !== '#' && pass !== '=' && pass !== '!')) return null
    const terrain = map.terrains[index]
    const seen = viewCell(cell)
    const [left, top] = mapCellPosition(stageMap, ...seen)
    return { cell, seen, terrain, name: mapTerrainName(terrain, index), pass,
      box: stageBox(left, top - heightCellRise(stageMap, seen), map.tileSize, mapTileHeight(stageMap)) } as const
  }
  const pickedCell = cellInfo(selectedCell)
  const hoveredCell = !drag && !hoverItem && cursor?.join() !== selectedCell?.join() ? cellInfo(cursor) : null
  const hoveredExit = hoveredCell ? map.exits.findIndex(({ cell }) => cell.join() === hoveredCell.cell.join()) : -1
  const terrainCellCount = pickedCell ? map.terrain.reduce((count, row) =>
    count + row.filter((id) => id === pickedCell.terrain.id).length, 0) : 0
  const cellPass = pickedCell && cellScope === 'cell'
    ? map.passEdits.find((entry) => mapCellKey(entry) === pickedCell.cell.join())?.pass ?? 'default'
    : pickedCell?.terrain.pass ?? 'walk'
  function changeCellPass(cell: Point, value: MapPass | 'default') {
    if (locked) return
    const current = latest.current
    const next = withCellPass(current, [cell], value)
    if (next !== current) edit(next, false, remember)
  }

  // The picture being dragged in shows where it would land, over the back pictures of the first order as it will be.
  const droppingPicture = pictureCard?.sheet && pictureDrop && (() => {
    const { sheetWidth, sheetHeight, image } = pictureCard.sheet
    const shrink = Math.max(1, Math.ceil(Math.max(sheetWidth / width, sheetHeight / height) * 10) / 10)
    const size: Point = [sheetWidth / shrink, sheetHeight / shrink]
    const [x, y] = dropPicture(pictureDrop, size, [width, height])
    return <img className="room-picture-ghost" alt="" src={image} style={{ left: x * zoom, top: y * zoom, width: size[0] * zoom, height: size[1] * zoom }} />
  })()
  const restCell = stageMap.rest && mapCellAt(stageSettings, ...stageMap.rest)
  const restRise = restCell ? heightCellRise(stageMap, restCell) : 0
  function roomArt(camera: Point, margin: RoomImage | null, marginAt: Point, span: Point) {
    const shift = (x: number, y: number): Point => [x - camera[0], y - camera[1]]
    const pictures = (layer: MapPicture['layer'], above = -1, upTo = 3) => stagePictures
      .filter((picture) => picture.layer === layer && picture.order > above && picture.order <= upTo)
      .map((picture) => {
        const source = pictureSources[picture.id]
        if (!source?.image) return null
        const drift = pictureSpeeding && picture.id === pictureMove?.id ? (1 - (picture.parallax ?? 1)) * 2 * map.tileSize : 0
        const bitmap = <RoomPictureBitmap key={picture.id} picture={picture} source={source} span={drift ? [span[0] - Math.abs(drift), span[1] + Math.abs(drift)] : span}
          flow={picture.prop ? initial.props[picture.prop] : undefined} clock={motionClock} playing={showMotion}
          lights={stageLights} brightness={brightness} lighting={lighting} opacity={layerOpacity(layer)} zoom={zoom} camera={camera} />
        // While its speed is pulled, the picture drifts against the room as it would when the screen goes two cells aside.
        return drift ? <div key={picture.id} className="room-picture-drift"><div style={{ '--drift': `${drift * zoom}px` } as CSSProperties}>{bitmap}</div></div> : bitmap
      })
    return <>
      {emptySpace && <RoomBitmap image={emptySpace} zoom={zoom} at={roomOrigin} />}
      {margin && <RoomBitmap image={margin} zoom={zoom} at={marginAt} />}
      {pictures('back', -1, 0)}
      {droppingPicture}
      {pictures('back', 0)}
      <div className="room-floor" style={{ opacity: combinedOutside ? 1 : groundOpacity }}>
        <RoomBitmap image={stageGround} zoom={zoom} at={shift(0, 0)} />
        {animateGround && groundMotion && <RoomGroundMotion {...groundMotion} base={background} frame={frame.ground}
          clock={motionClock} at={shift(0, 0)} zoom={zoom} lights={stageLights} brightness={brightness} lighting={lighting} />}
      </div>
      {frame.sprites.map(({ kind, index, x, y, prop, width, height }, i) => {
        const key = `${kind}:${index}`, at = shift(x, y), opacity = layerOpacity(kind)
        return kind === 'prop' && prop.layers
          ? <RoomLayeredProp key={key} index={index} layers={prop.layers} fallback={spriteImages[i]} sourceWidth={prop.image.width}
              sourceHeight={prop.image.height} clock={motionClock} playing={showMotion} x={x} y={y} at={at} zoom={zoom}
              opacity={opacity} lights={stageLights} brightness={brightness} lighting={lighting} />
          : <RoomBitmap key={key} image={spriteImages[i]} zoom={zoom} opacity={opacity} at={at} size={[width, height]} />
      })}
      {stageMap.rest && <RoomCampfire at={shift(stageMap.rest[0], stageMap.rest[1] - restRise)} tileSize={map.tileSize} zoom={zoom} />}
      {pictures('front')}
    </>
  }
  const guideActor = referenceHeight !== undefined && highlight?.kind === 'actor' ? transient.actors[highlight.index] : undefined
  const guideSprite = guideActor && displayed.find((sprite) => sprite.kind === 'actor' && sprite.index === highlight?.index)
  const guideBounds = guideActor && initial.actors[guideActor.asset]?.visibleBounds
  const guideCell = keyboardCell ?? hover
  let guideAt = referenceHeight !== undefined && guideCell ? roomCellFoot(stageMap, viewCell(guideCell)) : null
  if (guideAt && guideCell) guideAt = [guideAt[0], guideAt[1] - heightCellRise(stageMap, viewCell(guideCell))]
  if (guideSprite && guideBounds) {
    const right = guideSprite.x + guideBounds.right * guideSprite.scale + 4
    const left = guideSprite.x + guideBounds.left * guideSprite.scale - 12
    guideAt = [right + 8 <= width ? right : left, guideSprite.screenAt[1]]
  }
  const guideImage = guideActor && initial.actors[guideActor.asset]
  // An enemy or a boss is meant to be big; its height stays in 「크기」 without advice to shrink it.
  const tallOnPurpose = guideImage?.role === 'enemy' || guideImage?.role === 'boss'
  const placedHeight = guideActor && guideBounds && !ghost ? guideBounds.height * guideActor.scale : 0
  const liveProp = highlight?.kind === 'prop' && transient.props[highlight.index]
  const footprint: Point = liveProp && Object.hasOwn(footprints, liveProp.name) ? footprints[liveProp.name] : [1, 1]
  const highlightCell = keyboardCell ?? (liveProp ? [liveProp.x, liveProp.y] as Point : hover)
  const cells: Point[] = highlightCell
    ? Array.from({ length: keyboardCell ? 1 : footprint[0] * footprint[1] }, (_, i) => [
      highlightCell[0] + i % footprint[0], highlightCell[1] + Math.floor(i / footprint[0])
    ]) : []
  const allItems = useMemo(() => [
    ...map.props.map((prop, index) => ({ kind: 'prop' as const, index, order: prop.order ?? index })),
    ...map.actors.map((actor, index) => ({ kind: 'actor' as const, index, order: actor.order })),
    ...(map.items ?? []).map((item, index) => ({ kind: 'item' as const, index, order: item.order }))
  ].sort((a, b) => a.order - b.order), [map.props, map.actors, map.items])
  const changeExit = async (patch: Partial<RoomPlacement['exits'][number]>) => {
    const held = exit ? heldExitIds.current.get(exit.id) ?? new Set([exit.id]) : new Set([exitDraft.id])
    // A name a removed exit had or another room's link names would quietly take over those links.
    const reserved = patch.id ? await reservedExitIds() : null
    if (patch.id && !reserved) return
    if (patch.id && reserved && roomExitNameReserved(patch.id, reserved, held)) {
      setNotice(`「${patch.id}」 · 지운 출입구나 다른 방 연결이 쓰는 이름 · 다른 이름 쓰기`)
      return
    }
    if (!exit) {
      setExitDraft({ ...exitDraft, ...patch })
      return
    }
    if (patch.id !== undefined && (!patch.id || map.exits.some((other) => other !== exit && other.id === patch.id))) {
      setNotice('다른 출입구와 이름 겹침')
      return
    }
    let next = { ...exit, ...patch }
    if (!next.frame) delete next.frame
    if (!next.openFrame) delete next.openFrame
    if (!next.lockedFrame) delete next.lockedFrame
    if (!next.frameFlip) delete next.frameFlip
    // A closed frame picked by hand brings its own set's other frames.
    if ('frame' in patch) next = pickClosedFrame(map, next, initial.props)
    if (!next.framePosition) delete next.framePosition
    if (!next.link) delete next.link
    else delete next.end
    if (!next.opens) delete next.opens
    if (next.opens !== 'switch' || next.switch === undefined) delete next.switch
    if ('link' in patch) setExitLinkNotice('')
    if (patch.id !== undefined && patch.id !== exit.id) {
      nextRename.current = { from: exit.id, to: patch.id }
      heldExitIds.current.delete(exit.id)
      heldExitIds.current.set(patch.id, new Set([...held, patch.id]))
    }
    const doodleApplied = patch.id !== undefined && map.doodleApplied ? {
      ...map.doodleApplied, exits: map.doodleApplied.exits.map((entry) => entry.id === exit.id ? { ...entry, id: next.id } : entry)
    } : map.doodleApplied
    updatePlacement({ ...map, exits: map.exits.map((entry) => entry === exit ? next : entry), doodleApplied })
  }

  const updateExit = (patch: Partial<RoomPlacement['exits'][number]>) => {
    const running = changeExit(patch)
    if (!patch.id) return
    roomSaves.add(running)
    void running.finally(() => roomSaves.delete(running))
  }

  const switchChoices = map.props.map((prop, index) => ({ order: prop.order ?? index,
    label: `${initial.props[prop.name]?.displayName ?? '소품'} · 칸 (${prop.x}, ${prop.y})` }))

  const needsPassCheck = !!map.passCheck
  const needsFooting = map.view === 'side' && !map.pass.some((row) => /[#=]/u.test(row))
  const footing = useMemo(() => {
    if (!needsFooting) return null
    const visible = new Set(map.terrains.filter(({ draw }) => draw !== false).map(({ id }) => id))
    const y = map.terrain.findLastIndex((row) => row.some((id) => visible.has(id)))
    if (y < 0) return null
    const row = map.terrain[y]
    const candidates = new Set(row.filter((id) => visible.has(id)))
    if (candidates.size !== 1) return null
    const index = map.terrains.findIndex(({ id }) => candidates.has(id))
    const entry = map.terrains[index]
    const overridden = new Set(map.passEdits.filter((cell) => cell.y === y).map(({ x }) => x))
    for (const { cell: [x, row] } of map.exits) if (row === y) overridden.add(x)
    for (const prop of map.props) {
      if (prop.pass !== 'walk') continue
      const [width, height] = Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : [1, 1]
      if (prop.y > y || prop.y + height <= y) continue
      for (let x = prop.x; x < prop.x + width; x++) overridden.add(x)
    }
    const pass = entry.pass ?? 'walk'
    const useDefault = pass === 'walk' && row.some((id, x) => id === entry.id && !overridden.has(x))
    return { id: entry.id, name: mapTerrainName(entry, index), pass: passLabels[pass], useDefault }
  }, [needsFooting, map, footprints])
  const footingWarning = !needsFooting ? ''
    : footing?.useDefault ? `발 디딜 곳 없음 · 바닥 지형 「${footing.name}」 기본 통행을 「막힘」이나 「발판」으로`
    : '발 디딜 곳 없음 · 통행에서 바닥 칸을 「막힘」이나 「발판」으로'
  const passNotice = footingWarning || reachability?.warning || (needsPassCheck ? '통행 확인 전' : '')
  const passHintId = useId()
  const stageHintId = useId()
  const saveReasonId = useId()
  const compareReasonId = useId()
  const publishTitleId = useId()
  const publishCopyId = useId()
  const publishCompatibilityId = useId()
  const publishPassId = useId()
  const reloadHintId = useId()
  const reloadHint = '다른 창에서 저장했거나 방 파일을 고친 뒤'
  const compatibilityId = useId()
  const heightRegistrationProblem = mapRegistrationVersionProblem(map, compatibility)
  const compatibilityWarning = heightRegistrationProblem
    ? [heightRegistrationProblem, compatibility.problem].filter(Boolean).join(' ')
    : mapCompatibilityWarning(map.version, compatibility)
  const compatibilityNotice = compatibilityWarning && !compatibilityWarning.endsWith('.')
    ? `${compatibilityWarning}.`
    : compatibilityWarning
  /** Beside the code handoff: the height problem, or why workbench-map.json could not be read. */
  const compatibilityLine = heightRegistrationProblem ? compatibilityNotice : compatibility.problem
  // The app's add-on opens rooms, facing included, so a game with it needs no code handoff for facing.
  const hasCodeHandoff = !!compatibilityNotice || (!compatibility.roomLoader && map.actors.some(actor => actor.facing === 'left'))
  useScreenHelp(ROOM_HELP)
  const materialsId = useId()
  const requiredMaterials = roomMapMaterials(initial.settings, map)
  const requiredNames = new Set([...requiredMaterials.tilesets, ...(requiredMaterials.wallSets ?? [])])
  const materialBlockers = new Map([
    ...(initial.materialBlockers ?? []), ...(registrationReview?.materialBlockers ?? [])
  ].filter(({ name }) => requiredNames.has(name)).map((entry) => [entry.name, entry]))
  const materialIssues = [...materialBlockers.values()]
  // A tileset of the room's materials that is neither linked nor set aside stops 게임에 넣기 on the main side, after
  // the registration checks that come first there; the Godot row names it beforehand with 쓰지 않음 beside it.
  const unlinkedTilesets = [...new Set([...initial.unlinked, ...settings.tilesets])].filter((tile) => initial.tiles[tile] &&
    !map.tilesets.some((link) => link.name === tile) && !map.unusedTilesets?.includes(tile))
  const unlinkedNames = unlinkedTilesets.map((tile) => `「${initial.tiles[tile].displayName || tile}」`).join(', ')
  function setAsideUnlinked() {
    remember()
    const current = latest.current
    const unused = current.unusedTilesets ?? []
    edit({ ...current, unusedTilesets: [...unused, ...unlinkedTilesets.filter((tile) => !unused.includes(tile))] })
  }
  function openTileLink(tile: string) {
    chooseTool('terrain')
    setTerrainDetail(true)
    setLinkFocus((focus) => ({ name: tile, count: (focus?.count ?? 0) + 1 }))
  }
  const materialChanges = initial.changedMaterials ?? []
  const needsMaterialCheck = materialChanges.some(({ needsCheck }) => needsCheck)
  const registration = registrationReview?.registration
  const registrationConflict = registration?.conflict
  const moreId = useId()
  const urgentCard = useRef<HTMLElement>(null)
  const [stagePanel, setStagePanel] = useState<'placed' | 'saved' | 'info' | null>(null)
  const [itemDetail, setItemDetail] = useState(false)
  const terrainName = hoverTerrain !== null && hoverTerrain >= 0 ? mapTerrainName(map.terrains[hoverTerrain], hoverTerrain) : ''
  const terrainShortName = hoverTerrain !== null && hoverTerrain >= 0 && map.terrains[hoverTerrain].label !== undefined ? terrainName : terrainName.split(':')[0]
  const hasAnyPlacement = allItems.length > 0 || map.exits.length > 0
  const gameDifference = registered && !published ? initial.legacyGameDifference : undefined
  const placementKind = asset?.kind ?? item?.kind
  const activeLayer = tool === 'place'
    ? placementKind === 'actor' || placementKind === 'item' ? ['actor', '캐릭터·아이템'] as const : ['prop', '소품'] as const
    : tool === 'picture' ? selectedPicture?.layer === 'front' ? ['front', '방 그림 앞'] as const : ['back', '방 그림 뒤'] as const
    : tool === 'terrain' ? ['ground', '지형 바닥'] as const
      : tool === 'height' ? ['height', '높은 바닥·계단'] as const
        : tool === 'exit' ? ['exit', '출입구'] as const
          : tool === 'wall' ? ['wall', '벽'] as const : ['pass', '통행 기호와 닫힌 경계'] as const
  const hiddenTool = !isRoomLayerLocked(activeLayer[0], showOriginal) && layerOpacity(activeLayer[0]) === 0 ? activeLayer[1] : ''
  const wallSkipNotice = wallSkipped.map((name) => {
    const last = name.charCodeAt(name.length - 1)
    const particle = last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 !== 0 ? '이' : '가'
    return `${name}${particle} 있는 칸 건너뜀`
  }).join(' · ')
  const viewName = CAMERA_VIEWS.find(({ id }) => id === map.view)?.label ?? map.view
  const playerCount = map.actors.filter(({ tag }) => tag === 'player').length
  const versionLine = currentVersion ? `저장한 방 ${currentVersion.version}판`
    : newestVersion ? `저장한 방 ${newestVersion.version}판 뒤로 ${changesSinceVersion}건 고침` : '아직 판으로 저장하지 않음'
  const gameLine = versions.inGame !== undefined ? `게임에는 ${versions.inGame}판` : gameState
  const exitHeightProblem = heightBlockedEntrances[0]?.message
  const publishBlocked = exitHeightProblem ?? (needsPassCheck ? '통행 확인 전' : materialIssues.length ? '재료 확정 전'
    : heightRegistrationProblem ? '게임이 높이 있는 방을 못 읽음' : acknowledgingResize ? '크기 변경 기록 중' : '')
  const otherLock = failure ? '' : initial.recovery ? '작업 초안 충돌 · 고르기 전'
    : hasDuplicateExits ? '같은 칸에 출입구 둘 이상' : recovering ? '작업 초안 복구 중'
      : publishing ? '게임에 넣는 중' : makingScene ? '장면 만드는 중' : ''
  const lockReason = failure ? '저장 실패로 멈춤' : otherLock
  const saveBlock = locked ? lockReason : exitHeightProblem
  const saveReason = !saveBlock && currentVersion ? '저장할 변경 없음' : undefined
  const compareReason = comparing ? undefined : !newestVersion ? '저장한 판 없음'
    : !versions.latest ? `${newestVersion.version}판 읽기 실패` : currentVersion ? `${currentVersion.version}판과 같음` : undefined
  const nothingToPublish = published && !materialChanges.length && !outsideSincePublish
  const publishTarget = currentVersion?.version ?? versions.next
  const publishAction = nothingToPublish ? undefined : {
    label: currentVersion ? `저장한 방 ${currentVersion.version}판을 게임에 넣기` : `${versions.next}판으로 저장하고 게임에 넣기`,
    disabled: locked || acknowledgingResize || !!publishBlocked, reason: publishBlocked || undefined,
    describedBy: [heightRegistrationProblem && compatibilityId, passNotice && passHintId,
      materialIssues.length > 0 && materialsId, !heightRegistrationProblem && compatibilityNotice && compatibilityId].filter(Boolean).join(' ') || undefined,
    onClick: () => void settled().then((ok) => { if (ok) askPublishNow.current() })
  }
  const publishTried = currentVersion?.check?.tried
  const approvalPending = !!(registrationReview?.approval || registration?.fileChoices)
  const publishFirst = publishTried?.result === 'ok' && publishAction && !publishAction.disabled
  const publishCaution = publishTried?.result === 'problem'
    ? `${publishTarget}판은 「문제 있음」으로 남긴 판(${publishTried.note}) · 그래도 넣을까요?`
    : !publishTried ? `${publishTarget}판은 직접 해 본 기록 없음 · 그래도 넣을까요?` : ''
  // One line under the title, 「게임 2판 → 저장한 3판 · 장면만 열었음」.
  const publishFrom = !registered ? '게임에 처음 넣음' : versions.inGame === undefined ? '게임에 든 방' : `게임 ${versions.inGame}판`
  const publishTo = currentVersion ? `저장한 ${publishTarget}판` : `지금 방(넣을 때 ${publishTarget}판으로 저장)`
  const publishCheck = publishTried ? `직접 해 봄 · ${publishTried.result === 'ok' ? '문제 없음' : '문제 있음'}`
    : currentVersion?.check?.sceneOpenedAt ? '장면만 열었음' : '확인 전'
  const publishLine = `${publishFrom} → ${publishTo} · ${publishCheck}`
  const roleCounts = [...map.actors.reduce((counts, { tag }) => counts.set(tag, (counts.get(tag) ?? 0) + 1), new Map<string, number>())]
    .map(([tag, count]) => `${roomActorTagName(tag)} ${count}`).join(', ')
  const passCounts = useMemo(() => {
    const all = map.pass.join('')
    return { walk: all.split('.').length - 1, block: all.split('#').length - 1, platform: all.split('=').length - 1, hazard: all.split('!').length - 1 }
  }, [map.pass])
  const problemCells = reachability?.cells ?? noCells
  const stageProblemCells = unreachable ?? noCells
  const problemKeys = useMemo(() => new Set(problemCells.map((cell) => cell.join())), [problemCells])
  function showProblemCell(cell = problemCells[0] ?? null, problemTool: RoomTool = 'place') {
    chooseTool(problemTool)
    setItem(null)
    showPass(true)
    setSelectedCell(cell)
    setCellScope('cell')
  }
  function itemCell(current: RoomPlacement, entry: RoomItem): Point | null {
    if (entry.kind === 'prop') {
      const prop = current.props[entry.index]
      return prop ? [prop.x, prop.y] : null
    }
    const at = (entry.kind === 'actor' ? current.actors : current.items)?.[entry.index]?.at
    return at ? cellAt([at[0], at[1] - (current.view === 'side' ? 0.5 : 0)]) : null
  }
  function nudge(dx: number, dy: number) {
    if (!item || locked) return
    const current = latest.current
    const from = itemCell(current, item)
    if (!from) return
    const cell: Point = [from[0] + dx, from[1] + dy]
    if (cell[0] < 0 || cell[1] < 0 || cell[0] >= current.size[0] || cell[1] >= current.size[1]) return
    updatePlacement(moved(current, item, roomCellFoot(current, cell), cell, true))
  }
  const pickedItemCell = item ? itemCell(map, item) : null
  const pickedOffCentre = useMemo((): Point | null => {
    if (!item || !pickedItemCell) return null
    if (item.kind === 'prop') {
      const offset = map.props[item.index]?.offset
      return offset?.some((n) => n !== 0) ? offset : null
    }
    if (map.view === 'side') return null
    const at = (item.kind === 'actor' ? map.actors : map.items)?.[item.index]?.at
    const centre = roomCellFoot(map, pickedItemCell)
    return at && (at[0] !== centre[0] || at[1] !== centre[1]) ? [at[0] - centre[0], at[1] - centre[1]] : null
  }, [item, pickedItemCell, map])
  const draggedCell = draggedProp ? [draggedProp.x, draggedProp.y] as Point
    : draggedActor || draggedPickup ? cellAt((draggedActor ?? draggedPickup)!.at) : null
  const stageOffer = (colorBlockFloor || !!layerOffer) && !showOriginal && !comparing
  const stageNote = moving && draggedItem
    ? `「${placementName(initial, transient, draggedItem)}」 끄는 중 · ${draggedCell ? `칸 ${cellLabel(draggedCell)}` : '방 밖'} · ${snap ? '칸 맞춤 켬' : '칸 맞춤 끔'}`
    : asset ? `「${roomAssetName(initial, asset)}」 놓는 중 · 칸 고르기 · Esc 그만`
      : tool === 'terrain' ? `지형 칠하기 · 「${terrainNameById(map, terrain)}」`
        : tool === 'exit' && exitMode === 'move' ? '출입구 옮기기 · 빈 칸 고르기 · Esc 그만' : ''
  const marksShown = !showOriginal && !comparing && !inspectingDoodle && !(cameraPreview && !!map.pictures?.length)
  const reference = initial.characterReferenceHeight
  const actorLayerVisible = layerOpacity('actor') > 0
  const actorOverlays = useRef<HTMLDivElement>(null)
  // Measure both sets of labels even when a view hides one, so toggling it keeps the other labels in place.
  const actorMarks = marksShown && actorLayerVisible ? displayed.flatMap((sprite) => {
    if (sprite.kind !== 'actor') return []
    const actor = visual.actors[sprite.index]
    if (!actor) return []
    return [{ sprite, actor, box: stageBox(sprite.x, sprite.y, sprite.width, sprite.height),
      foot: stageBox(sprite.screenAt[0], sprite.screenAt[1], 0, 0), size: roomActorHeight(initial, actor.asset, actor.scale) }]
  }).sort((a, b) => a.sprite.index - b.sprite.index) : []
  useLayoutEffect(() => {
    if (marksShown && actorOverlays.current) spaceActorLabels(actorOverlays.current)
  }, [marksShown, actorLayerVisible, nameTags, displayed, visual, stageView, zoom, initial])
  const pickedExit = tool === 'exit' ? exit : undefined
  const pickedActor = tool === 'place' && item?.kind === 'actor' ? visual.actors[item.index] : undefined
  const fighterPlain = useFighterPlain(gameId, pickedActor && isFighter(pickedActor.tag) ? pickedActor.asset : undefined, pickedActor?.tag ?? '', map.tileSize)
  const pickAnchor = ((): StageBox | null => {
    if (moving || asset || comparing || inspectingDoodle || showOriginal || (tool === 'exit' && exitMode === 'move')) return null
    // A pick whose picture is not on the stage (a hidden layer, a place outside the room) keeps its bar at the top.
    const nowhere = { x: stageView.width / 2, y: 0, width: 0, height: 0 }
    if (tool === 'place' && item) {
      const box = selectedSprite && layerOpacity(selectedSprite.kind) > 0 && placementStageBox(selectedSprite)
      if (!box) return nowhere
      // The name over a character stays readable, and so do an enemy's handles and what a chest holds.
      const above = fighterPlain ? FIGHTER_SPACE.above : item.kind === 'prop' && map.props[item.index]?.change?.drop ? 30 : item.kind === 'actor' && nameTags ? 22 : 0
      return { ...box, y: box.y - above, height: box.height + above + (fighterPlain ? FIGHTER_SPACE.below : 0) }
    }
    if (pickedExit) {
      const cell = viewCell(pickedExit.cell)
      const [left, top] = mapCellPosition(stageMap, ...cell)
      return stageBox(left, top - heightCellRise(stageMap, cell), map.tileSize, mapTileHeight(stageMap))
    }
    return pickedCell?.box ?? null
  })()
  // Everything is done on the room itself or in the line under it; only layers, tileset links and the doodle sit beside it.
  const toolPanel = (tool === 'exit' && !!doodleExit) || (tool === 'terrain' && terrainDetail) || (showDoodle && !!doodleImport)
  // Urgent notes sit under the fixed cards, so a new one never moves them; the Godot row points to it.
  const hasUrgent = !!recovery || !!notice || !!failure || !!linkWarning || !!playerNote || drafts.length > 0 || !!unreadableDraft || !!compatibilityError || materialIssues.length > 0
  const showUrgent = <Button onClick={() => {
    urgentCard.current?.scrollIntoView({ block: 'nearest' })
    urgentCard.current?.focus()
  }}>알림 보기</Button>
  const noPlayer = map.view !== 'side' && playerCount === 0
  // A room another room's door leads to gets its hero from there; only a try of this room alone needs a start.
  const entered = !!initial.linksHere?.length
  // 「콘셉트 배경」 for the design background, 「그림 1」 by order for imported ones, never the file id.
  const pictureName = (id: string): string => id === DESIGN_BACKGROUND_ID ? '콘셉트 배경'
    : `그림 ${(map.pictures ?? []).filter((entry) => entry.id !== DESIGN_BACKGROUND_ID).findIndex((entry) => entry.id === id) + 1}`
  // What a room still needs after its layout is confirmed (a top-down room's missing player start has its own line).
  const placeFirst = [map.actors.length === 0 && !noPlayer && !entered && '주인공 없음', map.exits.length === 0 && '출입구 없음']
    .filter((line): line is string => !!line)
  const awaitingResult = !!currentVersion?.check?.sceneOpenedAt && !currentVersion.check.tried
  const playerStart = map.actors.filter(({ asset, tag }) => tag === 'player' && initial.actors[asset])
    .sort((a, b) => a.order - b.order)[0]
  const playerStartAlert = noPlayer ? <div className="room-godot-line room-player-start">
    {!entered && <span className="room-chip">알림</span>}
    <span>{entered ? '다른 방에서 들어오는 방' : '주인공 시작 없음'} · 통행은 출입구에서 셈</span>
    {map.actors.length === 0 ? <Button disabled={locked} onClick={() => chooseTool('place')}>캐릭터 놓기</Button>
      : choosePlayer ? <RoomPicks label="주인공 시작 캐릭터" value="" disabled={locked}
        picks={map.actors.map((actor, index) => {
          const cell = cellAt(actor.at)
          return { value: String(index), label: `${roomAssetName(initial, { kind: 'actor', name: actor.asset })}${cell ? ` · 칸 ${cellLabel(cell)}` : ''}` }
        })} onPick={(value) => {
          const index = Number(value)
          const current = latest.current
          if (!current.actors[index] || current.actors.some(({ tag }) => tag === 'player')) return
          if (updatePlacement({ ...current, actors: current.actors.map((actor, i) => i === index ? { ...actor, tag: 'player' } : actor) })) {
            setChoosePlayer(false)
            selectItem({ kind: 'actor', index })
          }
        }} />
        : <Button disabled={locked} onClick={() => setChoosePlayer(true)}>이 방의 주인공 시작 정하기</Button>}
  </div> : playerStart && <RoomPlayerAttack key={JSON.stringify([gameId, playerStart.asset])}
    gameId={gameId} character={playerStart.asset} view={map.view === 'side' ? 'side' : 'top'} disabled={locked} />
  const nothingToCheck = !blockedEntrances.length && !passNotice && !unlinkedTilesets.length && !hasUrgent && playerCount <= 1 && !placeFirst.length
  const alerts = <>
    <RoomImportNotices actors={initial.actors} placed={map.actors.map(({ asset }) => asset)} savedAt={newestVersion?.savedAt}
      acknowledged={acknowledgedImports} onAcknowledge={acknowledgeImport} />
    {/* While a tried version waits for its result, the line beside this says so; 「알림 없음」 would contradict it. */}
    {nothingToCheck && (!noPlayer || entered) && !awaitingResult && <span className="room-reason">알림 없음</span>}
  </>
  // Over the room rather than in the line under it, where more than one would not fit.
  const checks = (!nothingToCheck || hasCodeHandoff) && <section className="room-checks" aria-label="확인할 것">
    {hasCodeHandoff && <div id={compatibilityId}>
      {compatibilityLine && <p className="caption">{compatibilityLine}</p>}
      <GameCodeHandoff gameId={gameId} room={name} draft={map} />
    </div>}
    {blockedEntrances.map(({ id, inner, index, canOpen, heightBlocked }) => <div key={id} className="room-blocked-entry">
      <span className="room-chip" data-warn>막힌 출입구</span>
      <span>{exitTitle(id, index)} · 안쪽 칸 {cellLabel(inner)}{heightBlocked && ` · ${exitHeightRepair}`}</span>
      <Button disabled={locked} onClick={() => showProblemCell(inner, heightBlocked ? 'height' : 'place')}>안쪽 칸 보기</Button>
      {canOpen && <Button disabled={locked} onClick={() => {
        showProblemCell(inner)
        changeCellPass(inner, 'walk')
      }}>안쪽 한 칸 열기</Button>}
    </div>)}
    <div>{passNotice ? <>
      <span className="room-chip" data-warn>알림</span> <span id={passHintId}>{passNotice}</span>
      {problemCells.length > 0 && <Button disabled={locked} onClick={() => showProblemCell()}>칸 보기</Button>}
      {needsFooting && <Button disabled={locked} onClick={() => {
        chooseTool(footing?.useDefault ? 'terrain' : 'pass')
        if (footing?.useDefault) setTerrain(footing.id)
        else setPass('block')
        setFocusFooting(true)
      }}>{footing?.useDefault ? '기본 통행 바꾸기' : '통행 붓 열기'}</Button>}
      {needsPassCheck && <Button disabled={locked} aria-describedby={passHintId} onClick={() => void settled().then((ok) => { if (ok) confirmPass() })}>통행 확인</Button>}
      {hasUrgent && showUrgent}
    </> : unlinkedTilesets.length ? <>
      <span className="room-chip" data-warn>알림</span>
      <span>타일셋 {unlinkedNames} 연결 안 됨 · 「쓰지 않음」으로 빼거나 위·아래 지형을 연결</span>
      <Button disabled={locked} onClick={setAsideUnlinked}>{unlinkedTilesets.length > 1 ? '모두 쓰지 않음' : '쓰지 않음'}</Button>
      <Button disabled={locked} onClick={() => openTileLink(unlinkedTilesets[0])}>연결하기</Button>
      {hasUrgent && showUrgent}
    </> : hasUrgent ? <>
      <span className="room-chip" data-warn>알림</span> <span>급한 알림 · 방 그림 왼쪽 위 「알림」</span>
      {showUrgent}
    </> : playerCount > 1 ? <>
      <span className="room-chip">알림</span>
      <span>주인공 시작 {playerCount}곳 · 하나만 남기세요 · 통행은 {playerCount}곳 모두에서 셈</span>
    </> : placeFirst.length ? <>
      <span className="room-chip">알림</span> <span>{placeFirst.join(' · ')}</span>
      {map.actors.length === 0 && !noPlayer && <Button disabled={locked} onClick={() => chooseTool('place')}>캐릭터 놓기</Button>}
      {map.exits.length === 0 && <Button disabled={locked} onClick={() => chooseTool('exit')}>출입구 놓기</Button>}
    </> : null}</div>
  </section>
  const motionProblems = map.tilesets.flatMap(({ name }) => {
    const problem = initial.tiles[name]?.motionProblem
    return problem ? [{ name, problem }] : []
  })
  const hasInfo = motionProblems.length > 0 || initial.warnings.length > 0 || !!initial.notices?.length || initial.tilesetReviews.length > 0 || keptPropCount > 0 ||
    !!initial.recoveryArchive || (!showOriginal && !!initial.originalPreview) || materialChanges.length > 0
  const toggle = (label: string, on: boolean, change: (next: boolean) => void, disabled = false) =>
    <Button className="room-toggle" aria-pressed={on} disabled={disabled} onClick={() => change(!on)}>{label} {on ? '켬' : '끔'}</Button>
  // The painting tools without pictures of their own: what they paint with, in the line under the room.
  const wallMaterials = tool === 'wall' ? roomWallMaterials(initial.settings.wallSets ?? [], map) : []
  const brushTools = tool === 'wall' ? <>
            {wallFallbacks.length > 0 && <>
              <Button aria-pressed={showWallFallbacks} onClick={() => setShowWallFallbacks(!showWallFallbacks)}>{map.view === 'top-down' ? '대신 그린 벽 조각' : '블록 조각으로 대신 그린 벽'} {wallFallbacks.length}칸</Button>
            </>}
            {wallNames.length > 0 && <div className="room-pick-line"><span>벽 세트</span>
              <RoomPicks label="벽 세트" value={wall} disabled={locked || !wall} onPick={setWall}
                picks={wallNames.map((name) => ({ value: name, label: initial.wallSets[name].displayName || name }))} />
            </div>}
            {wallMaterials.length > 0 && <div className="room-pick-line"><span>이 방 재료</span>
              <span className="room-picks" role="group" aria-label="이 방 재료인 벽 세트">{wallMaterials.map(({ name, cells, faces }) => {
                const label = initial.wallSets[name]?.displayName || name
                const used = [...(cells ? [`${cells}칸에서 씀`] : []), ...(faces ? ['높이 옆면으로 씀'] : [])].join(' · ')
                return used ? <span key={name} className="room-wall-material" title="벽을 모두 지우면 뺄 수 있습니다">{label} · {used}</span>
                  : <button key={name} type="button" disabled={locked} aria-label={`「${label}」 방 재료에서 빼기`} title="방 재료에서 빼기 · 되돌리기로 돌아옴"
                    onClick={() => updatePlacement(withoutWallSet(latest.current, name))}><span>{label}</span><Icon name="close" size={14} /></button>
              })}</span>
            </div>}
            {map.view === 'top-down'
              ? <Button aria-pressed={wallBrush !== 'erase'} disabled={locked || !wall} onClick={() => setWallBrush('high')}>벽 그리기</Button>
              : <>
                <Button aria-pressed={wallBrush === 'high' || (wallBrush === 'low' && isQuarterBoxSet(initial.wallSets[wall]))} disabled={locked || !wall} onClick={() => setWallBrush('high')}>높은 벽</Button>
                <Button aria-pressed={wallBrush === 'low' && !isQuarterBoxSet(initial.wallSets[wall])} disabled={locked || !wall || isQuarterBoxSet(initial.wallSets[wall])}
                  onClick={() => setWallBrush('low')}>낮은 벽</Button>
              </>}
            <Button aria-pressed={wallBrush === 'erase'} disabled={locked} onClick={() => setWallBrush('erase')}>벽 지우기</Button>
            <Button disabled={locked || !wall}
              onClick={() => {
                const current = latest.current
                const skipped = new Set<string>()
                const next = surroundRoom(current, wall, initial.wallSets, wallOccupancy(current, skipped))
                updatePlacement(current.view === 'top-down' ? withBaseFloorUnderWalls(current, next) : next)
                setWallSkipped([...skipped])
              }}>방 둘레에 벽 두르기</Button>
            {wallNames.some((name) => initial.wallSets[name].box) && <p className="room-tool-hint room-wall-status" role="status" aria-label="벽 상태">
              <span>{unfit.length > 0 && `그릴 수 없는 벽 칸 ${unfit.length}칸 · 소품으로`}</span>
              <span>{unclosed.length > 0 && `닫히지 않은 벽 ${unclosed.length}칸`}</span>
              <span>{mixedWalls.length > 0 && `다른 벽과 맞닿음 ${mixedWalls.length}칸 · 그림 이음 없음`}</span>
            </p>}
            {!wall && <p className="room-tool-hint">벽 세트 없음 · 기존 벽 지우기만</p>}
            {!wall && onNewRoomAsset && <Button variant="text" disabled={locked}
              onClick={() => void flushRoomSaves().then(() => onNewRoomAsset({ room: name, tool: 'wall' }))}>벽 세트 가져오기</Button>}
            {initial.wallSetProblems.map((message) => <p className="room-tool-hint" key={message}>{message}</p>)}
          </> : tool === 'height' ? <>
            <h2>높이 붓</h2>
            <div className="room-pick-line"><span>옆면 벽 세트</span>
              <RoomPicks label="옆면 벽 세트" value={faceName} disabled={locked} onPick={(name) => {
                const current = latest.current
                if (current.version === 3) updatePlacement({ ...current, heightFaces: name })
                setHeightFaces(name)
              }} picks={[...(!faceName ? [{ value: '', label: '쓸 수 있는 벽 세트 없음', disabled: true }] : []),
                ...(faceName && !Object.hasOwn(initial.wallSets, faceName) ? [{ value: faceName, label: `${faceName} · 파일 없음`, disabled: true }] : []),
                ...wallNames.map((id) => {
                  const faces = initial.wallSets[id], why = facesWhy(id)
                  return { value: id, label: `${faces.displayName || id} · ${why ?? `한 단 ${faces.lowHeight}px`}`, disabled: !!why }
                })]} />
            </div>
            {!validFaces && <p className="room-tool-hint">옆면으로 쓸 벽 세트 없음 · 기존 높이 낮추기와 지우기만</p>}
            {map.version === 3 && otherStep !== null && <>
              <p className="room-tool-hint">한 단 {map.heightStep}px · 옆면 「{initial.wallSets[faceName].displayName || faceName}」 낮은 조각 {otherStep}px · 다름</p>
              <Button variant="text" disabled={locked} onClick={() => {
                const current = latest.current
                if (current.version === 3) updatePlacement({ ...current, heightStep: otherStep })
              }}>한 단 {otherStep}px로 바꾸기</Button>
            </>}
            {initial.wallSetProblems.map((message) => <p className="room-tool-hint" key={message}>{message}</p>)}
            {!validFaces && onNewRoomAsset && <Button variant="text" disabled={locked}
              onClick={() => void flushRoomSaves().then(() => onNewRoomAsset({ room: name, tool: 'wall' }))}>벽 세트 가져오기</Button>}
            {Array.from({ length: heightRules.maxLevel + 1 }, (_, level) => <Button key={level}
              aria-pressed={heightBrush === level} disabled={locked || (!validFaces && map.version !== 3 && level > 0)}
              onClick={() => { setDirectionCell(null); setHeightBrush(level) }}>{level === 0 ? '0층 · 높이 지우기' : `${level}층`}</Button>)}
            <Button aria-pressed={heightBrush === 'stair'} disabled={locked || !validFaces}
              onClick={() => setHeightBrush('stair')}>계단</Button>
            <p className="room-tool-hint">두 층 내리기 · 계단 사이 중간 평지 한 칸</p>
            {stair && directionChoices.length > 1 && <div className="room-stair-directions"
              role="group" aria-label={`${cellLabel(stair.cell)} 계단 방향`}>
              {directionChoices.map((up) => <Button key={up} aria-pressed={stair.up === up} disabled={locked}
                onClick={() => {
                  const current = latest.current
                  if (current.version !== 3 || stair.up === up) return
                  updatePlacement({ ...current, stairs: current.stairs.map((entry) => entry.cell.join() === stair.cell.join() ? { ...entry, up } : entry) })
                }}>{up === 'N' ? '↗ 북향' : '↖ 서향'}</Button>)}
            </div>}
            {reachability && <p className="room-tool-hint" role="status">{reachability.message}</p>}
          </> : tool === 'pass' && <>
          <h2>통행 붓</h2>
          {doodlePass && <p className="room-tool-hint">낙서 구멍 {cellLabel(doodlePass)} · 통행 정하기</p>}
          {cellPassOptions.map((option) => <Button key={option} ref={option === 'block' ? footingBrushButton : undefined}
            aria-pressed={pass === option} onClick={() => setPass(option)}>{passLabels[option]}</Button>)}
          <Button aria-pressed={pass === 'default'} onClick={() => setPass('default')}>기본 통행</Button>
          {pass === 'hazard' && <p className="room-tool-hint">위험 · 지나갈 수 있음 · 해 보기에서 닿으면 들어온 자리로</p>}
          {reachability && <p className="room-tool-hint" role="status">{reachability.message}</p>}
        </>
  return <div className="review-screen room-screen" role="region" aria-label="방 편집" onKeyDown={(event) => {
    if (event.key === 'Escape' && moreOpen) setMoreOpen(false)
    // A card keeps the focus after it is picked or dragged; Esc stops placing from there too.
    else if (event.key === 'Escape' && tool === 'place' && asset && !shortcutsDisabled(event)) {
      setAsset(null)
      setTarget(null)
    }
  }}>
    <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title ?? name}
      meta={`${startRoom?.start ? '시작 방 · ' : startRoom?.tried ? `시작 방(${startRoom.tried}판 해 보기 장면) · ` : ''}${viewName} · ${roomDimensionLabel(map).replace(' / ', ' · ')} · 한 칸 ${map.tileSize}px${reference ? ` · 캐릭터 기준 키 ${reference}px` : ''} · 캐릭터 ${map.actors.length} · 출입구 ${map.exits.length} · 소품 ${map.props.length}`}
      status={justPublished ? { word: published ? justPublished === 'again' ? '게임에 다시 넣었습니다' : '게임에 넣었습니다' : '게임에 넣는 동안 바뀐 작업 파일을 엶', rest: addonNote || `${versionLine} · ${gameLine}`, live: true, wrap: true }
        : materialChanges.length ? { word: roomMaterialNotice(materialChanges), rest: versionLine, wrap: true }
          : { word: versionLine, rest: gameDifference ? `${gameLine} · ${gameDifference}` : gameLine, wrap: !!gameDifference }}
      actions={<>{actions}
        {registered && !actions && onRoomCreated &&
          <Button disabled={locked} onClick={() => setCreatingRoom(true)}>이 방으로 새 방 만들기</Button>}
        <Button variant={!approvalPending && !publishFirst ? 'primary' : undefined}
          disabled={locked || makingScene || !!sceneOpening || (!currentVersion && !!exitHeightProblem)}
          aria-description={!currentVersion ? exitHeightProblem : undefined} onClick={() => void tryInGodot()}>Godot에서 해 보기</Button>
        <Button variant="icon" icon={<Icon name="folder" />} aria-label="Godot 장면 폴더 열기"
          title={scene ? 'Godot 장면 폴더 열기' : '장면 없음'} disabled={!scene}
          onClick={() => { if (scene) void window.wb.revealInFinder(gameId, scene.path) }} />
        <div className="room-more">
        <Button aria-expanded={moreOpen} aria-controls={moreId} onClick={() => setMoreOpen(!moreOpen)}>그 밖의 일</Button>
        {moreOpen && <>
          <div className="room-more-shade" onClick={() => setMoreOpen(false)} />
          <div className="room-more-panel" id={moreId} role="group" aria-label="그 밖의 일">
            <Button disabled={locked || saving} onClick={() => { setMoreOpen(false); setHeightNotice(''); setResizingRoom(true) }}>방 크기 바꾸기</Button>
            <Button onClick={() => onReload()}>최신 방 다시 읽기</Button>
            <p className="room-reason">{reloadHint}</p>
            {tabs && <div onClick={() => setMoreOpen(false)}>{tabs}</div>}
            <p className="room-reason">Delete 빼기 · ⌘/Ctrl+Z 되돌리기 · ⇧⌘/Ctrl+Z 다시 하기 · 방향키와 Enter로 칸 고르기</p>
          </div>
        </>}
      </div></>} />
    {wallChange && <p className="room-message" role="status">{wallChange} <Button disabled={locked}
      onClick={() => void checkWalls(true)}>벽 세트 다시 읽기</Button></p>}
    {resizingRoom && <RoomResizeDialog map={map} wallSets={initial.wallSets} footprints={footprints} problem={heightNotice}
      propName={(name) => initial.props[name]?.displayName || name}
      onApply={changeRoomSize} onClose={() => setResizingRoom(false)} />}
    {registered && initial.ownCode && map.resizeChanges?.length ? <RoomResizeNotice folded size={map.size} changes={map.resizeChanges} pending={!initial.resizeHistoryProblem} /> : null}
    {initial.resizeHistoryProblem && <p className="caption" role="status">{initial.resizeHistoryProblem} · 기록 파일 복구 뒤 다시 넣기</p>}
    {initial.ownCode && !!initial.resizeHistory?.length && <RoomResizeHistory entries={initial.resizeHistory}
      busy={publishing || acknowledgingResize} onAcknowledge={(id) => void acknowledgeResize(id)} />}
    {registeredPlayer && previousPlayers.length > 0 && <div className="room-message">
      <span role="status">
        이 방의 시작 캐릭터 {previousPlayers.map((name) => `‘${roomAssetName(initial, { kind: 'actor', name })}’`).join(', ')}에서{' '}
        새로 넣은 ‘{roomAssetName(initial, { kind: 'actor', name: registeredPlayer })}’로 바꾸기 가능
        {initial.actors[registeredPlayer].file.split(/[/\\]/).at(-1) === '기준그림.png' && ' · 새 주인공 동작 없음'}
      </span>{' '}
      <Button disabled={locked} onClick={() => void replaceRoomPlayer(previousPlayers, registeredPlayer, true)}>새 주인공으로 바꾸기</Button>
    </div>}
    <dialog ref={publishDialog} className="mk-manage-dialog room-publish-dialog" aria-labelledby={publishTitleId} aria-describedby={publishCopyId}>
      <form onSubmit={(event) => {
        event.preventDefault()
        if (heightRegistrationProblem) return
        publishDialog.current?.close()
        void publishSaved()
      }}>
        <h2 className="h-card" id={publishTitleId}>{title ?? name}{registered ? ' 방을 게임에 다시 넣을까요?' : ' 방을 게임에 넣을까요?'}</h2>
        <p className="caption" id={publishCopyId}>{publishLine}</p>
        {publishCaution && <p className="room-publish-caution"><span className="room-chip" data-warn>주의</span> <span>{publishCaution}</span></p>}
        {!publishTried && <Button onClick={() => {
          publishDialog.current?.close()
          void tryInGodot()
        }}>이 판을 Godot에서 해 보기</Button>}
        <dl className="room-publish-rows">
          <dt>넣을 것</dt>
          <dd>{title ?? name} · {currentVersion ? `저장한 방 ${publishTarget}판 (${roomVersionDate(currentVersion.savedAt)})` : `지금 방 · 넣을 때 ${publishTarget}판으로 저장`}</dd>
          <dt>게임에서 바뀌는 것</dt>
          <dd>{!registered ? '처음 넣음'
            : versions.inGame === undefined ? '게임에 든 방을 바꿈'
              : versions.inGame === publishTarget ? `게임에 든 ${versions.inGame}판을 다시 넣음`
                : `게임에 든 ${versions.inGame}판을 바꿈${publishBase ? ` · ${versions.inGame}판 뒤로 고친 것: ${roomChangeSummary(publishBase, map)}` : ''}`}
            {registered && versions.inGame === undefined && installedLayerChange && ` · ${installedLayerChange}`}
            {registered && newCovers.length > 0 && ` · 새 덮개 타일셋 ${newCovers.map((name) => `「${name}」`).join(', ')}`}
            {registered && materialChanges.length > 0 && <> · {needsMaterialCheck ? '확인할 재료' : '바뀐 재료'}: {roomMaterialSummary(materialChanges)}</>}</dd>
          <dt>들어가는 것</dt>
          <dd>캐릭터 {map.actors.length}{roleCounts && `(${roleCounts})`} · 소품 {map.props.length}개 · {map.exits.length
            ? `출입구 ${map.exits.length}개` : <strong className="room-publish-warning">출입구 없음</strong>} · 벽 {wallCount}칸 · 그림 {map.pictures?.length ?? 0}장
            {doodleBlockCount > 0 && ` · 낙서로 막은 통행 ${doodleBlockCount}칸`}</dd>
          {/* Without a tried record the caution above already says so; the pass row only when it is asked for. */}
          {publishTried && <><dt>직접 해 봄</dt>
            <dd>{publishTarget}판 · {roomCheckSummary(currentVersion?.check)}</dd></>}
          {needsPassCheck && <><dt>통행 확인</dt>
            <dd>확인 전</dd></>}
        </dl>
        {registered && initial.ownCode && map.resizeChanges?.length ? <RoomResizeNotice size={map.size} changes={map.resizeChanges} pending={!initial.resizeHistoryProblem} /> : null}
        {footingWarning && <p className="caption room-publish-warning" id={publishPassId}>{footingWarning}</p>}
        {hasCodeHandoff && <div className="room-publish-handoff" id={publishCompatibilityId}>
          {compatibilityLine && <p className="caption">{compatibilityLine}</p>}
          <GameCodeHandoff gameId={gameId} room={name} draft={map} />
        </div>}
        <div className="mk-manage-footer">
          <Button autoFocus onClick={() => publishDialog.current?.close()}>취소</Button>
          <Button type="submit" variant="primary" disabled={locked || saving || acknowledgingResize || !!publishBlocked}
            aria-describedby={[footingWarning && publishPassId, hasCodeHandoff && publishCompatibilityId].filter(Boolean).join(' ') || undefined}>
            {registered ? '확인하고 다시 넣기' : '확인하고 넣기'}
          </Button>
        </div>
      </form>
    </dialog>
    {playStops && <PlayStops gameId={gameId} play={playStops} onClose={() => setPlayStops(null)}
      onSkip={() => void tryInGodot(playStops.stopped.map(({ room }) => room))}
      onOpen={(room) => {
        setPlayStops(null)
        if (room === name) askPublish()
        else onOpenMaterial?.(room)
      }} />}
    <RegistrationBackups gameId={gameId} backups={registrationBackups} />
    {form?.(map.size, perimeterWallCount(map), waitForSource, newRoomFloorName)}
    {creatingRoom && onRoomCreated && <NewRoomForm gameId={gameId} source={name}
      sourceSize={map.size} floorName={newRoomFloorName} perimeterWalls={perimeterWallCount(map)} waitForSource={waitForSource} onCancel={() => setCreatingRoom(false)} onCreated={onRoomCreated} />}
    {hasDuplicateExits && <section className="room-exit-repair" aria-label="같은 칸에 있는 출입구">
      <p>같은 칸에 출입구 둘 이상</p>
      {duplicateExits.map((group) => {
        const cell = group[0].cell
        const key = cell.join()
        return <div key={key} className="room-pick-line"><span>칸 {cell.join(', ')}에서 남길 출입구</span>
          <RoomPicks label={`칸 ${cell.join(', ')}에서 남길 출입구`} value={exitsToKeep[key] ?? ''} disabled={operationLocked}
            onPick={(id) => setExitsToKeep({ ...exitsToKeep, [key]: id })} picks={group.map(({ id, frame, openFrame, lockedFrame }) => ({ value: id,
              label: [id, frame && `닫힌 문틀 ${frame}`, openFrame && `열린 문틀 ${openFrame}`, lockedFrame && `잠긴 문틀 ${lockedFrame}`].filter(Boolean).join(' · ') }))} />
        </div>
      })}
      <Button disabled={operationLocked || duplicateExits.some((group) => !exitsToKeep[group[0].cell.join()])}
        onClick={resolveDuplicateExits}>고른 출입구 남기기</Button>
    </section>}
    <ViewBar>
      <span className="room-bar-label">도구</span>
      <div role="group" aria-label="방 편집 도구" className="room-seg">
        <Button variant="segment" aria-pressed={tool === 'place'} onClick={() => chooseTool('place')}>놓기</Button>
        <Button variant="segment" aria-pressed={tool === 'terrain'} onClick={() => chooseTool('terrain')}>지형</Button>
        <Button variant="segment" aria-pressed={tool === 'pass'} onClick={() => chooseTool('pass')}>통행</Button>
        {wallView(map.view) && <Button variant="segment" aria-pressed={tool === 'wall'} onClick={() => chooseTool('wall')}>벽</Button>}
        {map.view === 'quarter' && <Button variant="segment" aria-pressed={tool === 'height'} onClick={() => chooseTool('height')}>높이</Button>}
        <Button variant="segment" aria-pressed={tool === 'exit'} onClick={() => chooseTool('exit')}>출입구</Button>
        <Button variant="segment" aria-pressed={tool === 'picture'} onClick={() => chooseTool('picture')}>방 그림</Button>
      </div>
      {wallView(map.view) && !wallNames.length && <span className="room-reason">벽 세트 없음</span>}
      {toggle('칸 맞춤', snap, setSnap)}
      <div className="room-addon-slot">
        {showAddonUpdate ?
          <PlayAddonUpdate gameId={gameId} addon={addon} outside={map.view === 'quarter'} install anyOld={oldAddon}
            features={addonFeatures} wallReasons={wallReasons} onUpdated={(note, state) => updateRoomAddon(note, state.outsideFloor)}
            renderNotice={roomAddonNotice} /> : ownRoomLoader ?
          roomAddonNotice('게임의 방 로더 사용', ownSupportsRoom ?
            <p className="caption">이 게임은 방 형식 {map.version}을 지원합니다.</p> : undefined) : roomAddonNotice()}
      </div>
      <span className="room-bar-gap" />
      <RoomLayers lighting={<>
        {brightness === 100 && stageLights.length > 0 &&
          <Button disabled={locked} onClick={() => updatePlacement({ ...map, brightness: 50, ...ownBackdrop })}>빛 잘 보이게 · 방 밝기 50%</Button>}
      </>} layers={layers} onChange={(next) => {
        if (next.pass.visible !== layers.pass.visible) passToggled.current = true
        setLayers(next)
      }} view={map.view} hasHeight={map.version === 3} baked={!!showOriginal} forceViewport={showComposition} />
      <RoomViewMenu>
          {map.version === 3 && toggle('평면으로 보기', flatView, (next) => {
            cancelPointerEdit()
            setHover(null)
            setFlatView(next)
          })}
          {quarterBoxRoom && toggle('앞벽 낮게', !!map.lowFrontWalls, (next) => {
            const current = latest.current
            const { lowFrontWalls: _, ...rest } = current
            updatePlacement(reframeExits(next ? { ...rest, lowFrontWalls: true } : rest, current, registeredFrames, initial.wallSets))
          }, locked)}
          {toggle('격자', grid, setGrid)}
          {toggle('통행 보기', passOpacity > 0, showPass)}
          {toggle('크기 보기', sizeView, setSizeView)}
          {toggle('움직임 보기', showMotion, setShowMotion)}
          <span className="room-bar-pair"><span className="room-bar-label">구도</span>
          <div role="group" aria-label="구도" className="room-seg">
            {compositionModes.map(([mode, label]) => <Button key={mode} variant="segment" aria-pressed={composition === mode}
              onClick={() => chooseComposition(mode)}>{label}</Button>)}
          </div></span>
      </RoomViewMenu>
      {toggle('이름표', nameTags, setNameTags)}
      <span className="room-bar-pair">
      <div role="group" aria-label="방 배율" className="room-seg">
        <Button variant="segment" aria-pressed={zoomChoice === 'fit'} onClick={() => chooseZoom('fit')}>맞춤</Button>
        {zoomLevels.map((level) => <Button key={level} variant="segment" aria-pressed={zoomChoice === level} onClick={() => chooseZoom(level)}>{level}배</Button>)}
      </div></span>
    </ViewBar>
    <div className="room-workspace" data-tools={toolPanel || undefined}>
      {toolPanel && <aside className="room-tools" aria-label="도구 설정">
        {showDoodle && doodleImport && <RoomDoodleImportPanel id={doodlePanelId} problem={doodleProblem}
          revision={doodleSnapshot?.ref.revision ?? ('revision' in doodleImport ? doodleImport.revision : undefined)}
          count={doodleSnapshot?.doodle.cells.length} cells={doodleCells} selected={doodleCell}
          appliedRevision={map.doodleApplied?.ref.revision} excluded={excludedDoodleCells} disabled={locked}
          onExclude={(cell, excluded) => setExcludedDoodleCells((previous) => {
            const next = new Set(previous)
            if (excluded) next.add(mapCellKey(cell))
            else next.delete(mapCellKey(cell))
            return next
          })} onApply={applyDoodlePass} onAction={chooseDoodleAction} />}
        {tool === 'exit' ? <>
            <h2>낙서 출입구</h2>
            {/* Only a doodle entrance names its exit before it is placed; a placed exit is edited in 「고른 것」. */}
            {!exit && doodleExit && <RoomExitFields exit={exitDraft} view={map.view} choices={frameChoices} props={initial.props} disabled={locked}
              onId={(id) => updateExit({ id })} onFrame={(key, name) => updateExit({ [key]: name })}
              onNewProp={onNewRoomAsset ? () => void flushRoomSaves().then(() => onNewRoomAsset({ room: name, tool: 'exit', tileSize: map.tileSize })) : undefined} />}
            {doodleExit && <>
              <p className="room-tool-hint">낙서 출입구 {cellLabel(doodleExit)} · 이름 확인</p>
              <Button disabled={locked} onClick={() => putExit(doodleExit, true)}>출입구 놓기</Button>
            </>}
          </> : tool === 'terrain' ? <>
          <h2>지형 자세히</h2>
          {canShuffleGround && <Button disabled={locked} onClick={() => edit({ ...map, seed: (map.seed + 1) >>> 0 })}>바닥 무늬 다시 섞기</Button>}
          {map.tilesets.map(({ name }) => {
            const tiles = initial.tiles[name]
            if (!tiles || tiles.variants) return null
            const title = tiles.displayName ?? name
            return <div key={name}>
              <p className="room-tool-hint">바닥 변형 없음</p>
              {onOpenMaterial && <Button variant="text" onClick={() => void flushRoomSaves().then(() => onOpenMaterial(name, !tiles.hasProduction))}>
                {title} 열기
              </Button>}
            </div>
          })}
          {(() => {
            const order = map.terrainOrder
            const hiddenCount = map.terrains.filter(({ draw }) => draw === false).length
            const terrainRow = (entry: RoomPlacement['terrains'][number], i: number) => {
              const moving = motionTerrains.has(entry.id)
              return <>
                <span className="room-swatch" style={{ backgroundColor: entry.color }} />
                <span className="room-terrain-name" title={mapTerrainName(entry, i)}>{mapTerrainName(entry, i)}</span>
                {moving && <div className="room-terrain-motion">
                  <span className="room-tool-hint">움직임 있음</span>
                  {entry.material && <>
                    <p className="room-tool-hint">반복 재질 · 물결 없음</p>
                    <p className="room-tool-hint">끊으면 칸 {map.terrain.reduce((count, row) => count + row.filter(id => id === entry.id).length, 0)}개를 타일셋으로 다시 그림</p>
                    <Button variant="text" disabled={locked} onClick={() => {
                      const current = latest.current
                      edit({ ...current, terrains: current.terrains.map((item) => {
                        if (item.id !== entry.id) return item
                        const { material: _material, ...terrain } = item
                        return terrain
                      }) }, false, remember)
                    }}>재질 연결 끊기</Button>
                  </>}
                </div>}
              </>
            }
            if (order) {
              const index = new Map(map.terrains.map(({ id }, i) => [id, i]))
              const pointerAbove = (event: DragEvent<HTMLElement>) => {
                const box = event.currentTarget.getBoundingClientRect()
                return event.clientY < box.top + box.height / 2
              }
              // `to` is the place in the bottom → top order once the dragged terrain is taken out.
              const dropAt = (id: string, over: string, above: boolean) => {
                const at = order.filter((entry) => entry !== id).indexOf(over)
                return at === -1 ? null : at + (above ? 1 : 0)
              }
              const moveLayer = (id: string, to: number) => {
                const current = latest.current
                if (!current.terrainOrder) return
                const next = moveTerrainInOrder(current.terrainOrder, current.terrains, id, to)
                if (next.every((entry, k) => entry === current.terrainOrder?.[k])) return
                layerFocus.current = id
                edit({ ...current, terrainOrder: next }, false, remember)
              }
              return <>
                <div className="room-order-head">
                  <span className="room-tool-hint">층으로 겹쳐 그리는 중</span>
                  <Button variant="text" disabled={locked} onClick={() => {
                    const { terrainOrder: order, ...current } = latest.current
                    edit(current, false, () => {
                      remember()
                      lastLayerOrder.current = order
                    })
                  }}>층 끄기</Button>
                </div>
                <p className="room-order-end" aria-hidden>위층</p>
                <div className="room-order-list" role="list" aria-label="층 순서 · 위가 위층">
                  {[...order].reverse().map((id) => {
                    const i = index.get(id)
                    if (i === undefined) return null
                    const entry = map.terrains[i]
                    const name = mapTerrainName(entry, i)
                    const fixed = order.indexOf(id) < hiddenCount
                    const drop = layerDrag?.over === id ? layerDrag.above ? 'above' : 'below' : undefined
                    return <div role="listitem" aria-label={name} key={id} className="room-terrain room-terrain-order" data-drop={drop}
                      onDragOver={(event) => {
                        if (!layerDrag) return
                        const above = pointerAbove(event)
                        const to = layerDrag.id === id ? null : dropAt(layerDrag.id, id, above)
                        if (to === null || to < hiddenCount) {
                          if (layerDrag.over !== null) setLayerDrag({ ...layerDrag, over: null })
                          return
                        }
                        event.preventDefault()
                        event.dataTransfer.dropEffect = 'move'
                        if (layerDrag.over !== id || layerDrag.above !== above) setLayerDrag({ ...layerDrag, over: id, above })
                      }}
                      onDragLeave={(event) => {
                        if (layerDrag?.over === id && !event.currentTarget.contains(event.relatedTarget as Node | null)) setLayerDrag({ ...layerDrag, over: null })
                      }}
                      onDrop={(event) => {
                        event.preventDefault()
                        const to = layerDrag && layerDrag.id !== id ? dropAt(layerDrag.id, id, pointerAbove(event)) : null
                        if (layerDrag && to !== null && to >= hiddenCount) moveLayer(layerDrag.id, to)
                        setLayerDrag(null)
                      }}>
                      {fixed ? <span className="room-order-handle" aria-hidden /> : <button type="button" className="room-order-handle"
                        data-layer={id} draggable={!locked} disabled={locked} aria-label={`${name} 층 옮기기 · 끌기 또는 위아래 화살표`}
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', id)
                          event.dataTransfer.effectAllowed = 'move'
                          setLayerDrag({ id, over: null, above: false })
                        }}
                        onDragEnd={() => setLayerDrag(null)}
                        onKeyDown={(event) => {
                          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                          event.preventDefault()
                          moveLayer(id, order.indexOf(id) + (event.key === 'ArrowUp' ? 1 : -1))
                        }}>⠿</button>}
                      {terrainRow(entry, i)}
                      {fixed && <span className="room-order-end room-order-fixed">{map.view === 'side' ? '그리지 않음 · 맨 아래 고정' : '맨 아래 고정'}</span>}
                    </div>
                  })}
                </div>
                <p className="room-order-end" aria-hidden>아래층</p>
                {ground.missingOverlays.map(({ terrain: upper, under }) => <p className="room-tool-hint room-order-notice" role="status" key={`${upper},${under}`}>
                  {overlayNotice(terrainNameById(map, upper), terrainNameById(map, under))}
                </p>)}
                {ground.missingJunctionOverlays.map(({ terrain, corners }) => <p className="room-tool-hint room-order-notice" role="status" key={terrain}>
                  세 지형 이상이 만나는 모서리 {corners}곳에 {terrainNameById(map, terrain)} 덮개 타일셋이 필요합니다
                </p>)}
                {blockedNotices.map(({ key, text }) => <p className="room-tool-hint room-order-notice" role="status" key={key}>
                  {text}
                </p>)}
              </>
            }
            // The cards under the room are the list; here only what moves is said.
            return <>{map.terrains.map((entry, i) => motionTerrains.has(entry.id) && <div className="room-terrain" key={entry.id}>{terrainRow(entry, i)}</div>)}</>
          })()}
          {tileNames.length > 0 && <TileLinks names={tileNames} tiles={initial.tiles} room={map} disabled={locked} focus={linkFocus} unlinked={unlinked.current} onLink={(name, link) => {
            remember()
            const current = latest.current
            const tilesets = [...current.tilesets]
            const index = tilesets.findIndex((entry) => entry.name === name)
            const old = index === -1 ? undefined : tilesets[index]
            const pair = link === 'unused' ? null : link
            if (index === -1 && pair) tilesets.push(pair)
            if (index !== -1) tilesets.splice(index, 1, ...(pair ? [pair] : []))
            if (old && !pair) unlinked.current.set(name, old)
            const unusedTilesets = (current.unusedTilesets ?? []).filter((tile) => tile !== name)
            // 연결 해제 sets the tileset aside only when no cell is drawn with it. With cells left it stays
            // unlinked, and 게임에 넣기 names it with 「쓰지 않음」 and 「연결하기」 so the person decides.
            if (link === 'unused' || (link === null && !(old && tilesetPaintsCells(current, old)))) unusedTilesets.push(name)
            edit({ ...current, tilesets, unusedTilesets })
          }} />}
          {motionWarning && <details className="room-ground-details">
            <summary>움직임 겹침 {motionWarning.count}픽셀 · 위치 보기</summary>
            <p className="room-tool-hint">겹친 픽셀은 첫 그림에서 멈춥니다. 해당 칸의 지형을 바꾸거나 한쪽 타일셋을 정지 그림으로 바꾸세요. 그대로 저장할 수 있습니다.</p>
            <p className="room-tool-hint">{motionWarning.cells?.map(({ cell, tilesets }) =>
              `칸 ${cellLabel(cell)} · ${tilesets.join(' / ')}`).join(' · ')}</p>
          </details>}
          {map.tilesets.length === 0 ? !originalGround && !showOriginal && (map.view !== 'quarter' || colorBlockFloor) &&
            <p className="room-tool-hint">{colorBlockFloor ? '바닥 전체 · 색 블록' : '타일셋 없음 · 색 블록'}</p>
            : (ground.missingTilesets.length > 0 || (!!map.terrainOrder && ground.blockedCorners + ground.blockedCells > 0)) && <details className="room-ground-details">
              <summary>{ground.missingJunctionOverlays.length > 0 ? '자세히 · 타일셋이 더 필요한 곳' : '자세히 · 색 블록으로 남은 곳'}</summary>
              <p className="room-tool-hint">{[ground.missingTilesets.length > 0 && `연결 타일셋 없는 쌍 ${ground.missingTilesets.length}개`,
                !!map.terrainOrder && ground.blockedCorners > 0 && `층을 모두 그리지 못한 모서리 ${ground.blockedCorners}곳`,
                !!map.terrainOrder && ground.blockedCells > 0 && `층으로 못 그린 칸 ${ground.blockedCells}칸`].filter(Boolean).join(' · ')}</p>
              {ground.missingTilesets.map((pair) => <p className="room-tool-hint" key={`${pair.a},${pair.b}`}>
                이어 줄 타일셋 없음: {terrainNameById(map, pair.a)} / {terrainNameById(map, pair.b)}
              </p>)}
            </details>}
        </> : null}
      </aside>}
      <div className="room-stage-column">
        <div className="room-stage-shell">
          <div className="room-stage" ref={stageRef} onPointerDown={(event) => {
            // The dark margin around the room is empty in every tool.
            if (event.target instanceof HTMLElement && event.target.matches('.room-stage, .room-stage-pad') && event.button < 2) startPanning(event)
          }} onDragOver={(event) => {
            if (!pictureCard || locked || !boardRef.current) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'copy'
            setPictureDrop(mapPoint(event))
          }} onDragLeave={() => setPictureDrop(null)} onDrop={(event) => {
            if (!pictureCard || locked || !boardRef.current) return
            event.preventDefault()
            setPictureDrop(null)
            void addPicture(pictureCard.from, mapPoint(event))
          }}>
            {cameraPreview && map.pictures?.length ? <div className="room-camera-preview" role="img" tabIndex={0}
              aria-label={`게임 화면 · X ${pictureCamera[0]} · Y ${pictureCamera[1]}`} title="끌거나 화살표 키로 화면 옮기기"
              onPointerDown={(event) => {
                if (event.button !== 0) return
                event.currentTarget.setPointerCapture(event.pointerId)
                cameraDrag.current = { client: [event.clientX, event.clientY], at: pictureCamera }
              }} onPointerMove={(event) => {
                const from = cameraDrag.current
                if (from) setPictureCamera([from.at[0] - Math.round((event.clientX - from.client[0]) / zoom), from.at[1] - Math.round((event.clientY - from.client[1]) / zoom)])
              }} onPointerUp={() => { cameraDrag.current = null }} onLostPointerCapture={() => { cameraDrag.current = null }}
              onKeyDown={(event) => {
                const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
                if (!step) return
                event.preventDefault()
                const far = event.shiftKey ? map.tileSize : 1
                setPictureCamera(([x, y]) => [x + step[0] * far, y + step[1] * far])
              }}
              style={{ width: initial.viewport[0] * zoom, height: initial.viewport[1] * zoom, background: initial.clearColor }}>
              {roomArt(pictureCamera, cameraMargin, roomOrigin, cameraSpan)}
            </div> : <div className="room-stage-pad" style={{ paddingTop: picturePadTop, paddingLeft: picturePadLeft }}>
              <div className="room-board" ref={boardRef} style={{ width: width * zoom, height: height * zoom, background: initial.clearColor }}>
                {!showOriginal && roomArt(roomOrigin, stageMargin, [-padSide, -padTop], stageSpan)}
                {(turnable || strokeTurn !== null) && <span className="room-dimensions"><span role="status" aria-label="방향">{roomTurnLabel(r, turn,
                  strokeTurn !== null || turnTool ? null : tool === 'picture' ? '방 그림' : tool === 'height' ? '높이' : '낙서')}</span></span>}
                {!showOriginal && displayed.map(({ prop, screenAt, x, y, scale, kind, index }) => {
                  if (kind === 'wall') return null
                  const selected = ghost?.selected.kind === kind && ghost.selected.index === index || moving && drag?.item.kind === kind && drag.item.index === index
                  return <div className="room-guides" key={`${kind}:${index}`}>
                    {(layers.feet.visible || selected) && <span className="room-foot" style={{ left: screenAt[0] * zoom, top: screenAt[1] * zoom }} />}
                    {layers.collision.visible && prop.collision && <span className="room-collision" style={{
                      left: (x + prop.collision.x * scale) * zoom, top: (y + prop.collision.y * scale) * zoom,
                      width: prop.collision.width * scale * zoom, height: prop.collision.height * scale * zoom
                    }} />}
                  </div>
                })}
                {tool === 'exit' && map.exits.map(({ cell, id }, index) => <CellOutline key={id} map={stageMap} cell={viewCell(cell)} zoom={zoom}
                  className={exitIndex === index ? 'room-cell selected' : 'room-cell exit'} />)}
                {duplicateExits.map(([first]) => <CellOutline key={first.cell.join()} map={stageMap} cell={viewCell(first.cell)}
                  zoom={zoom} className="room-cell exit-conflict" />)}
                {cells.map((cell) => <CellOutline key={cell.join(',')} map={stageMap} cell={viewCell(cell)} zoom={zoom} className="room-cell" />)}
                {showOriginal && <img className="room-original" alt="등록된 방 그림" src={initial.originalPreview ?? undefined}
                  style={{ left: -map.preview.origin[0] * zoom, top: -map.preview.origin[1] * zoom,
                    width: map.preview.size[0] * zoom, height: map.preview.size[1] * zoom }} />}
                {showWallFallbacks && wallFallbacks.map((cell) => <CellOutline key={cell.join(',')} map={stageMap} cell={viewCell(cell)}
                  zoom={zoom} className="room-cell fallback" />)}
                {referenceHeight !== undefined && guideAt && !sizeView && (asset || moving) && <span className="room-height-guide" aria-hidden="true"
                  style={{ left: guideAt[0] * zoom, top: (guideAt[1] - referenceHeight) * zoom, height: referenceHeight * zoom }}>
                  <span className="room-height-guide-label">기준 키 {referenceHeight}px</span>
                </span>}
                {inspectingDoodle ? <RoomDoodleImportOverlay cells={doodleCells} excluded={excludedDoodleCells} selected={doodleCell} tileSize={map.tileSize * zoom} />
                  : map.view !== 'quarter' && ((passOpacity > 0 && !!map.doodleApplied?.pass.length) || doodleExit || doodlePass) &&
                    <RoomDoodleImportOverlay cells={passOpacity > 0
                      ? (map.doodleApplied?.pass ?? []).map((cell) => ({ ...cell, status: 'applied' })) : []}
                      selected={doodleExit ?? doodlePass} tileSize={map.tileSize * zoom} />}
                {pickedCell && <CellOutline cell={pickedCell.seen} map={stageMap} zoom={zoom} className="room-cell room-picked-cell" />}
                <RoomOverlay map={stageMap} zoom={zoom} above={above} grid={grid && !showOriginal}
                  problemCells={passOpacity > 0 ? stageProblemCells : noCells} hitPadding={canInspectPlacement ? hitPadding : undefined}
                  passOpacity={passOpacity} heightLabels={tool === 'height' ? map : null}
                  heightTiles={heightTiles} closedEdges={r ? noEdges : closedEdges} tabIndex={0}
                  aria-describedby={stageHintId} onKeyDown={stageKeys}
                  onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setKeyboardCell(hover ?? [0, 0]) }}
                  onBlur={() => setKeyboardCell(null)}
                  onPointerEnter={rememberStagePointer} onPointerDown={down} onPointerMove={move} onPointerUp={end} onLostPointerCapture={end}
                  onContextMenu={(event) => { if (turnable) event.preventDefault() }}
                  onPointerLeave={() => { stagePointer.current = null; updatePointerHover(null); setTarget(null) }}
                  onDragOver={(event) => {
                    if (locked || inspectingDoodle || !event.dataTransfer.types.includes(roomAssetDrag)) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'copy'
                    const at = mapPoint(event)
                    setHover(stageHit(at)?.cell ?? null)
                    setTarget(at)
                  }} onDragLeave={() => { setHover(null); setTarget(null) }} onDrop={(event) => {
                    if (locked || inspectingDoodle || !event.dataTransfer.types.includes(roomAssetDrag)) return
                    event.preventDefault()
                    event.currentTarget.focus({ preventScroll: true })
                    dropAsset(mapPoint(event))
                  }} />
                {(layers.viewport.visible || showComposition) && <span className="room-viewport" aria-hidden="true" style={{
                  left: (width - viewportWidth) * zoom / 2, top: (height - viewportHeight) * zoom / 2,
                  width: viewportWidth * zoom, height: viewportHeight * zoom
                }}>
                  {showComposition && <svg className="room-composition-guide">
                    {[division, 1 - division].map((fraction) => {
                      const position = `${fraction * 100}%`
                      return <g key={fraction}>
                        <line x1={position} x2={position} y1="0" y2="100%" />
                        <line x1="0" x2="100%" y1={position} y2={position} />
                      </g>
                    })}
                  </svg>}
                </span>}
                {!inspectingDoodle && tool === 'picture' && (['back', 'front'] as const).flatMap((layer) =>
                  stagePictures.filter((picture) => picture.layer === layer && layerOpacity(layer) > 0).map((picture) => {
                    const image = pictureSources[picture.id]?.image
                    if (!image) return null
                    const { x, y, width, height } = roomPictureRect(picture, image, roomOrigin)
                    return <div key={picture.id} className="room-picture-handle" data-active={picture.id === activePicture || undefined}
                      title={pictureName(picture.id)} tabIndex={-1} onKeyDown={shortcuts} style={{ left: x * zoom, top: y * zoom, width: width * zoom, height: height * zoom }}
                      onPointerDown={(event) => picturePointerDown(event, picture)}
                      onPointerMove={(event) => picturePointerMove(event)}
                      onPointerUp={(event) => picturePointerMove(event, true)}
                      onPointerCancel={(event) => picturePointerMove(event, true)}
                      onLostPointerCapture={(event) => picturePointerMove(event, true)} />
                  }))}
                {!inspectingDoodle && !showOriginal && !r && strokeTurn === null && <RoomEdges map={map} zoom={zoom} pull={edgePull} pulled={pulled} disabled={locked}
                  onKeyDown={shortcuts} onDrag={dragEdge}
                  onDrop={(side, dx, dy) => dropEdge(side, keptCells(map, side, pulledFrom(side) + pulledCells(map, side, dx, dy, zoom)))}
                  onCancel={() => setEdgePull(null)}
                  onStep={(side, cells) => dropEdge(side, keptCells(map, side, pulledFrom(side) + cells))} />}
              </div>
            </div>}
          </div>
          <div ref={actorOverlays} className="room-stage-overlays" style={{ width: stageView.width, height: stageView.height }}>
            {canInspectPlacement && hoverItem && hoverBox && visibleBox(hoverBox) && <>
              <StageMark box={hoverBox} />
              {!nameTags && <StageTag box={hoverBox} bounds={stageView}>{placementName(initial, map, hoverItem)}</StageTag>}
            </>}
            {canInspectPlacement && item && itemBox && visibleBox(itemBox) && <StageMark box={itemBox} selected />}
            {canInspectPlacement && hoveredCell && visibleBox(hoveredCell.box) && <StageTag box={hoveredCell.box} bounds={stageView}>
              {hoveredExit >= 0 && layerOpacity('exit') > 0 ? exitTitle(map.exits[hoveredExit].id, hoveredExit)
                : <>{hoveredCell.name} · <RoomPassLabel pass={hoveredCell.pass} /></>}
            </StageTag>}
            {actorMarks.map(({ sprite, box }) => visibleBox(box) && <span key={`body:${sprite.index}`} data-actor-body="" className="room-actor-body"
              style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />)}
            {actorMarks.map(({ sprite, actor, box }) => visibleBox(box) &&
              <span key={`name:${sprite.index}`} className="room-name-tag" data-actor-label=""
                style={{ left: box.x + box.width / 2, top: box.y, visibility: nameTags ? undefined : 'hidden' }}>
                {roomAssetName(initial, { kind: 'actor', name: actor.asset })}{actor.tag && ` · ${roomActorTagName(actor.tag)}`}
              </span>)}
            {marksShown && layerOpacity('exit') > 0 && map.exits.map((entry, index) => {
              if (!nameTags && (!endsGame(entry) || exitIndex === index)) return null
              const cell = viewCell(entry.cell), { id } = entry
              const [left, top] = mapCellPosition(stageMap, ...cell)
              const box = stageBox(left, top - heightCellRise(stageMap, cell), map.tileSize, mapTileHeight(stageMap))
              return visibleBox(box) && <span key={`exit:${id}`} className="room-name-tag" data-actor-label="" style={{ left: box.x + box.width / 2, top: box.y }}>{exitTitle(id, index)}{roomExitPicture(entry, preview) === 'lockedFrame' && ' · 잠김'}{endsGame(entry) && ' · 게임 끝'}</span>
            })}
            {actorMarks.map(({ sprite, box, foot, size }) => {
              if (!size || !visibleBox(box)) return null
              const tall = size.height * zoom
              return <span key={`size:${sprite.index}`} className="room-size-mark" style={{ left: box.x + box.width, top: foot.y - tall, height: tall, visibility: sizeView ? undefined : 'hidden' }}>
                <span className="room-size-label" data-actor-label="">{size.label}</span>
                {reference !== undefined && <span className="room-size-reference" style={{ bottom: reference * zoom, width: box.width + 28 }}>
                  <span data-actor-label="">기준 {reference}px</span>
                </span>}
              </span>
            })}
            {marksShown && blockedEntrances.flatMap(({ id, cell, inner }) => [cell, inner].map((point, index) => {
              const at = viewCell(point)
              const [left, top] = mapCellPosition(stageMap, ...at)
              const box = stageBox(left, top - heightCellRise(stageMap, at), map.tileSize, mapTileHeight(stageMap))
              return visibleBox(box) && <svg key={`blocked:${id}:${index}`} aria-hidden="true" className="room-blocked-entry-mark"
                data-entry={index === 0 ? 'exit' : 'inner'} width={box.width} height={box.height} viewBox="0 0 100 100"
                preserveAspectRatio="none" style={{ left: box.x, top: box.y }}>
                <path d="M50 3 97 50 50 97 3 50Z" vectorEffect="non-scaling-stroke" />
              </svg>
            }))}
            {marksShown && layerOpacity('prop') > 0 && displayed.map((sprite) => {
              if (sprite.kind !== 'prop') return null
              const drop = visual.props[sprite.index]?.change?.drop, held = drop && initial.items?.[drop.asset]?.image
              if (!held && heldOver !== sprite.index) return null
              const box = placementStageBox(sprite)
              return box && visibleBox(box) && <span key={`held:${sprite.index}`} className="room-holder" data-over={heldOver === sprite.index || undefined}
                style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
                {heldOver === sprite.index ? <span className="room-holder-note">안에 넣기</span>
                  : held && <span className="room-held-mark" title={`안에 든 것 · ${roomAssetName(initial, { kind: 'item', name: drop.asset })}`}><RoomThumb image={held} size={20} /></span>}
              </span>
            })}
            {marksShown && layerOpacity('actor') > 0 && displayed.map((sprite) => {
              if (sprite.kind !== 'actor') return null
              const { spawn: line, talk, ...actor } = visual.actors[sprite.index] ?? { tag: '' }
              const ends = actorEndsGame(actor) && !(item?.kind === 'actor' && item.index === sprite.index) // Its button says so.
              if (!line && !talk && !ends && joining !== sprite.index) return null
              const box = placementStageBox(sprite)
              return box && visibleBox(box) && <span key={`spawn:${sprite.index}`} className="room-holder" data-over={joining === sprite.index || undefined}
                style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
                {joining === sprite.index ? <span className="room-holder-note">차례에 넣기</span>
                  : line && <span className="room-held-mark room-spawn-mark" title="차례로 나오는 적">{line.list.length}마리 · {line.gapMs / 1000}초마다</span>}
                {talk && <span className="room-held-mark" title={talk.lines[0]}>💬 {talk.lines.length}</span>}
                {ends && <span className="room-held-mark" title="쓰러뜨리면 게임 끝">🏁 게임 끝</span>}
              </span>
            })}
            {fighterPlain && pickAnchor && pickedActor && item && selectedSprite && (() => {
              const box = placementStageBox(selectedSprite), foot = stageBox(selectedSprite.screenAt[0], selectedSprite.screenAt[1], 0, 0)
              const [zero, across, down] = [[0, 0], [1, 0], [0, 1]].map(([x, y]) => mapCellPosition(stageMap, x, y))
              const axis = ([x, y]: Point): Point => [(x - zero[0]) * zoom, (y - zero[1]) * zoom]
              return box && <RoomFighterControls key={item.index} override={pickedActor.override} plain={fighterPlain} box={box} foot={foot} left={pickedActor.facing === 'left'}
                bounds={stageView} zoom={zoom} axes={[axis(across), axis(down)]} side={map.view === 'side'} disabled={locked} onChange={(override) => {
                  const current = latest.current
                  updatePlacement({ ...current, actors: current.actors.map((actor, index) => {
                    if (index !== item.index) return actor
                    const { override: _, ...rest } = actor
                    return override ? { ...rest, override } : rest
                  }) })
                }} />
            })()}
            {detailPick && !tileDetail.preview && <RoomTileDetailPopup
              box={stageBox(detailPick.bounds[0], detailPick.bounds[1] - heightCellRise(stageMap, detailPick.at), detailPick.bounds[2], detailPick.bounds[3])}
              bounds={stageView} shortcuts={shortcuts} remove={() => { tileDetail.remove(detailMapPiece, latest.current, updatePlacement) }} />}
            {edgePull && pulled && (() => {
              const { x, y, width, height } = edgeBox(map, edgePull.side, edgePull.cells)
              return <RoomEdgePullNote map={map} pull={edgePull} pulled={pulled} box={stageBox(x, y, width, height)} bounds={stageView} problem={heightNotice} onKeyDown={shortcuts}
                nameOf={(kind, id) => kind === '출입구' ? exitTitle(id, map.exits.findIndex((exit) => exit.id === id))
                  : roomAssetName(initial, { kind: kind === '소품' ? 'prop' : kind === '아이템' ? 'item' : 'actor', name: id })}
                onApply={() => { if (changeRoomSize(pulled.placement, pulled.propsKept.length)) setEdgePull(null) }} onCancel={() => setEdgePull(null)} />
            })()}
            {shortPictures?.map === map && !edgePull && !pickAnchor && (() => {
              const { ids, box } = shortPictures
              return <RoomPopup box={stageBox(box.x, box.y, box.width, box.height)} bounds={stageView} label="끝난 그림" onKeyDown={shortcuts}>
                <div className="room-popup-row">
                  <span className="room-edge-note" role="status">{ids.map(pictureName).join(', ')} · 여기서 끝남</span>
                  <Button disabled={locked} onClick={() => updatePlacement({ ...map, pictures: map.pictures?.map((picture) => ids.includes(picture.id) ? { ...picture, repeat: 'x' } : picture) })}>옆으로 잇기</Button>
                  <Button onClick={() => setShortPictures(null)}>그대로 두기</Button>
                </div>
              </RoomPopup>
            })()}
            {pickAnchor && !edgePull && <RoomPopup key={item ? `${item.kind}:${item.index}` : pickedExit?.id ?? pickedCell?.cell.join()} box={pickAnchor} bounds={stageView}
              label="고른 것" onKeyDown={shortcuts}>
              {tool === 'place' && item ? <RoomItemFields key={`${item.kind}:${item.index}`} map={map} room={initial} item={item}
            at={selectedSprite?.at} cell={pickedItemCell} offCentre={pickedOffCentre}
            move={(at) => updatePlacement(moved(map, item, at, cellAt(at), false))} nudge={nudge}
            change={updateActors} front={changeFront} disabled={locked} detail={itemDetail} onDetail={setItemDetail} duplicate={duplicate} remove={remove}
            placedNote={item.kind === 'actor' && lostEnd === item.index ? '「쓰러뜨리면 게임 끝」 지워짐 · 놓은 적이나 보스에만 정할 수 있음' : justPlaced?.kind === item.kind && justPlaced.index === item.index
              ? '방에 놓음' : undefined} flies={fighterPlain?.fly} onPlayer={(from, to, everyRoom) => void replaceRoomPlayer([from], to, everyRoom)} />
                : pickedExit ? <>
              <div className="room-popup-row">
                <strong className="room-picked-name">{exitTitle(pickedExit.id, exitIndex ?? 0)}</strong>
                <RoomExitConditionFields exit={pickedExit} switches={switchChoices} disabled={locked} change={updateExit} />
                <RoomExitEnd key={pickedExit.id} exit={pickedExit} rooms={initial.linkRooms ?? []} items={initial.items} disabled={locked} change={(end) => void endAtExit(pickedExit.id, end)} />
                <Button disabled={locked} onClick={removeExit}>출입구 빼기</Button>
                <Button aria-expanded={itemDetail} onClick={() => setItemDetail(!itemDetail)}>자세히</Button>
              </div>
              {exitLinkNotice && <p className="room-tool-hint" role="status">{exitLinkNotice}</p>}
              {itemDetail && <div className="room-picked-body">
              <p className="room-tool-hint">칸 {cellLabel(pickedExit.cell)}</p>
              <RoomExitFields exit={pickedExit} label={exitNames[exitIndex ?? 0]} view={map.view} choices={frameChoices} props={initial.props} disabled={locked}
                preview={{ picture: roomExitPicture(pickedExit, preview), change: (picture) => setExitPreview({ id: pickedExit.id, picture }) }}
                position={map.view === 'top-down' ? { value: pickedExit.framePosition, change: (framePosition) => updateExit({ framePosition }) } : undefined}
                flip={(map.view === 'top-down' || map.view === 'quarter') && !(pickedExit.frame && initial.props[pickedExit.frame]?.exitWallHeight) ? { value: !!pickedExit.frameFlip, change: (frameFlip) => updateExit({ frameFlip: frameFlip || undefined }) } : undefined}
                onId={(id) => updateExit({ id })} onFrame={(key, name) => updateExit({ [key]: name })}
                onNewProp={onNewRoomAsset ? () => void flushRoomSaves().then(() => onNewRoomAsset({ room: name, tool: 'exit', tileSize: map.tileSize })) : undefined} />
              {/* The line keeps its place so the fields below do not move. */}
              {frameSetCount > 0 && (() => {
                // W96 doors also say 「높이 이음 없는 문」 and 「잠김 그림 없음」, on the same line.
                const boxNote = quarterExitFrameNote(map, pickedExit, initial.props, initial.wallSets)
                const shown = boxNote !== null ? !!boxNote : !pickedExit.openFrame && !!exitFrameSet(initial.props, pickedExit.frame)
                return <p className="room-reason" style={{ visibility: shown ? undefined : 'hidden' }}>{boxNote || '열린 그림 없음'}</p>
              })()}
              <RoomExitLinkFields key={pickedExit.id} exit={pickedExit} rooms={initial.linkRooms ?? []}
                disabled={locked} change={updateExit}
                openRoom={onOpenMaterial ? (room) => void flushRoomSaves().then(() => {
                  // A failed save keeps this room open with its failure shown: its link to that room was not saved.
                  if (save.current.blocked) return
                  onOpenMaterial(room.name, room.registered, 'exit')
                }) : undefined} />
              <div className="room-picked-actions">
                <Button disabled={locked} aria-pressed={exitMode === 'move'}
                  onClick={() => setExitMode(exitMode === 'move' ? 'select' : 'move')}>출입구 옮기기</Button>
              </div>
            </div>}
            </>
                  : pickedCell && <div className="room-picked-body">
                <div className="room-picked-head"><div>
                  <strong className="room-picked-name">칸 {cellLabel(pickedCell.cell)}</strong>
                  <span>놓인 것 없음</span>
                </div></div>
                <dl className="room-picked-rows">
                  <dt>지형</dt>
                  <dd><strong>{pickedCell.name}</strong> · 기본 통행 {passLabels[pickedCell.terrain.pass ?? 'walk']}</dd>
                  <dt>통행</dt>
                  <dd><strong><RoomPassLabel pass={pickedCell.pass} /></strong> · {map.passEdits.some((entry) => mapCellKey(entry) === pickedCell.cell.join()) ? '이 칸만 바꿈' : '지형 따라'}</dd>
                  <dt>결과</dt>
                  <dd>{problemKeys.has(pickedCell.cell.join())
                    ? <><span className="room-chip" data-warn>문제</span> <strong>{reachability?.start}에서 갈 수 없음</strong></>
                    : <strong>{pickedCell.pass === '#' ? '아무도 지나가지 못함' : pickedCell.pass === '=' ? '위에 올라설 수 있음' : pickedCell.pass === '!' ? '닿으면 들어온 자리로 돌아감' : '다닐 수 있음'}</strong>}</dd>
                  <dt>이 칸만</dt>
                  <dd><span className="room-seg" role="group" aria-label="이 칸의 통행">
                    {cellPassOptions.map((value) => <button key={value} type="button" disabled={locked}
                      aria-pressed={cellScope === 'cell' && cellPass === value}
                      onClick={() => { setCellScope('cell'); changeCellPass(pickedCell.cell, value) }}>{passLabels[value]}</button>)}
                    <button type="button" disabled={locked} aria-pressed={cellScope === 'cell' && cellPass === 'default'}
                      onClick={() => { setCellScope('cell'); changeCellPass(pickedCell.cell, 'default') }}>지형 따라</button>
                  </span></dd>
                  <dt>이 지형 모두</dt>
                  <dd><span className="room-seg" role="group" aria-label={`${pickedCell.name} 기본 통행 · ${terrainCellCount}칸`}>
                    {passOptions.map((value) => <button key={value} type="button" disabled={locked}
                      aria-pressed={(pickedCell.terrain.pass ?? 'walk') === value}
                      onClick={() => changeTerrainPass(pickedCell.terrain.id, value)}>{passLabels[value]}</button>)}
                  </span> <span className="room-tool-hint">{terrainCellCount}칸</span></dd>
                </dl>
                <p className="room-tool-hint">{problemKeys.has(pickedCell.cell.join())
                  ? `둘레가 막혀 ${reachability?.start}에서 올 길 없음 · 둘레 칸 하나를 열거나 이 칸 막기`
                  : ''}</p>
              </div>}
            </RoomPopup>}
            {tool === 'picture' && selectedPicture && shownPicture && pictureSources[selectedPicture.id]?.image && !cameraPreview && !inspectingDoodle && (() => {
              const source = pictureSources[selectedPicture.id]
              const box = roomPictureRect(shownPicture, source.image, roomOrigin)
              return <RoomPictureControls key={selectedPicture.id} picture={selectedPicture} shown={shownPicture} source={source} name={pictureName(selectedPicture.id)}
                box={stageBox(box.x, box.y, box.width, box.height)} zoom={zoom} bounds={stageView} disabled={locked}
                onDraft={setPictureMove} onChange={changePicture} onRemove={removePicture} onKeyDown={shortcuts} onSpeed={setPictureSpeeding} />
            })()}
            {passOpacity > 0 && marksShown && problemCells.length > 0 && (() => {
              const cell = viewCell(problemCells[0])
              const [left, top] = mapCellPosition(stageMap, ...cell)
              const box = stageBox(left, top - heightCellRise(stageMap, cell), map.tileSize, mapTileHeight(stageMap))
              return visibleBox(box) && <span className="room-chip room-problem-tag" data-warn style={{ left: box.x + box.width, top: box.y }}>문제 · 갈 수 없는 칸 {problemCells.length}칸</span>
            })()}
          </div>
          {/* The notes over the stage share one row that wraps, so none covers another, and pointers pass
              through all of it but the offer's button. */}
          {tool === 'terrain' && !inspectingDoodle && (() => {
            const index = map.terrains.findIndex((entry) => entry.id === terrain), chosen = map.terrains[index]
            return chosen && <RoomTerrainBar entry={chosen} view={map.view} passes={map.view === 'side' ? passOptions : [...passOptions, 'hazard']} disabled={locked}
              detail={terrainDetail} onDetail={setTerrainDetail} footing={footing?.id === chosen.id ? footingPassSelect : undefined} onPass={(value) => changeTerrainPass(chosen.id, value)}
              onDraw={(draw) => {
                remember()
                const current = latest.current
                edit({ ...current, terrains: current.terrains.map((item) => item.id === terrain ? { ...item, draw } : item) })
              }} label={<TerrainLabelField key={`${terrain}:${chosen?.label ?? ''}`} label={chosen?.label}
              placeholder={chosen ? mapTerrainName({ ...chosen, label: undefined }, index) : ''} disabled={locked || !chosen}
              onSave={(label) => {
                remember()
                const current = latest.current
                edit({ ...current, terrains: current.terrains.map((item) => {
                  if (item.id !== terrain) return item
                  const { label: _old, ...rest } = item
                  return label ? { ...rest, label } : rest
                }) })
              }} />} />
          })()}
          {(stageNote || stageOffer || passOpacity > 0) && <div className="room-stage-notes">
            {(stageNote || stageOffer) && <div className="room-stage-notes-left">
              {stageNote && <p className="room-stage-note room-stage-note-left" role="status">{stageNote}</p>}
              {/* Offered over the stage where the color blocks show, in a spot that does not move anything. */}
              {stageOffer && <div className="room-stage-offer">
                <span role="status">{colorBlockFloor ? '바닥 전체 · 색 블록' : layerOffer}</span>
                {!colorBlockFloor && <Button disabled={locked} onClick={turnLayersOn}>층으로 겹쳐 그리기</Button>}
              </div>}
            </div>}
            {passOpacity > 0 && !stageNote && <p className="room-stage-note room-stage-note-right">
              다닐 수 있음 {passCounts.walk}칸 · × 막힘 {passCounts.block}칸
              {(map.view === 'side' || passCounts.platform > 0) && ` · 발판 ${passCounts.platform}칸`}{passCounts.hazard > 0 && ` · 위험 ${passCounts.hazard}칸`}
              {problemCells.length > 0 && ` · 노랑 점선 = 갈 수 없는 칸 ${problemCells.length}칸`}
            </p>}
          </div>}
          {hasUrgent && <section className="room-card room-alerts room-stage-alerts" aria-label="알림" ref={urgentCard} tabIndex={-1}>
          {noticeText && <p role="alert">{noticeText}</p>}
          {tilesetReplacement && <Button className="room-tileset-replace" variant="primary" disabled={locked} onClick={() => {
            const { from, to, placement } = tilesetReplacement
            if (!window.confirm(`「${from}」 대신 「${to}」 타일셋으로 바꿀까요? 칠한 지형은 그대로 두고 바닥 그림을 바꿉니다.`)) return
            edit(placement, false, remember)
          }}>{tilesetReplacement.from} 대신 이걸로 바꾸기</Button>}
          {failure && <p role="alert">{failure.message}</p>}
          {linkWarning && <p role="alert">{linkWarning} <Button variant="text" onClick={() => setLinkWarning('')}>확인</Button></p>}
          {playerNote && <p role="status">{playerNote} <Button variant="text" onClick={() => setPlayerNote('')}>확인</Button></p>}
          {(failure || notice) && <>
            <Button aria-describedby={reloadHintId} onClick={() => onReload()}>최신 방 다시 읽기</Button>
            <p className="caption" id={reloadHintId}>{reloadHint}</p>
          </>}
          {recovery && <section className="room-conflicts" aria-label="작업 초안 충돌">
            <h2>작업 초안 충돌</h2>
            <ul role="list">{recovery.conflicts.map((entry) => {
              const { label, saved, mine } = conflictLabels(entry, map, initial)
              const wholeRoom = entry.kind === 'room'
              const savedLabel = wholeRoom ? '저장된 판' : '저장된 값'
              const mineLabel = wholeRoom ? '내 판' : '내 값'
              return <li key={entry.id}>
                <p>{label}</p>
                {wholeRoom && <p>이어갈 판 고르기 · 다른 판은 방 작업 폴더에 보관</p>}
                <p>{savedLabel} · {saved}</p>
                <p>{mineLabel} · {mine}</p>
                <Button disabled={recovering} onClick={() => void recover(recovery.draft,
                  { revision: initial.revision, id: entry.id, use: 'saved' })}>{wholeRoom ? savedLabel : '저장된 값 유지'}</Button>
                <Button disabled={recovering} onClick={() => void recover(recovery.draft,
                  { revision: initial.revision, id: entry.id, use: 'mine' })}>{wholeRoom ? mineLabel : entry.kind === 'prop' && !entry.saved ? '내 소품 추가' : '내 값 적용'}</Button>
              </li>
            })}</ul>
          </section>}
          {materialIssues.length > 0 && <div id={materialsId}>{materialIssues.map(({ name, message, pending }) =>
            <p key={name}>{message}{pending && onOpenMaterial && <Button variant="text" onClick={() => onOpenMaterial(name)}>{name} 확정 화면 열기</Button>}</p>)}</div>}
          {compatibilityError && <div>
            <p role="alert">방 호환성 읽기 실패 · {compatibilityError}</p>
            <Button variant="text" onClick={() => setCompatibilityAttempt(attempt => attempt + 1)}>호환성 다시 확인</Button>
          </div>}
          {!recovery && drafts.map((draft, i) => <Button key={draft} disabled={recovering || publishing || saving || hasDuplicateExits} onClick={() => void recover(draft)}>
            작업 초안 복구{drafts.length > 1 ? ` ${i + 1}` : ''}
          </Button>)}
          {unreadableDraft && <Button onClick={() => void window.wb.revealInFinder(gameId, unreadableDraft)}>초안 파일 보기</Button>}
        </section>}
          {(tool === 'place' || tool === 'picture') && !comparing && !edgePull && shortPictures?.map !== map && <RoomSun brightness={brightness} saved={savedBrightness} disabled={locked} onPull={setSunPull} onChange={(value) => {
            const { brightness: _, ...rest } = latest.current
            updatePlacement({ ...rest, ...(value !== 100 && { brightness: value }), ...ownBackdrop })
          }} />}
          <div className="room-corner">
            {stagePanel === 'placed' && <section className="room-card room-placed" aria-label="방에 놓은 것">
          <h2>방에 놓은 것</h2>
          <div className="room-props" tabIndex={-1} onKeyDown={shortcuts}>
            {!hasAnyPlacement && <p>놓은 것 없음</p>}
            {allItems.map((entry) => {
              const prop = entry.kind === 'prop' && map.props[entry.index]
              const actor = entry.kind === 'actor' && map.actors[entry.index]
              const cell = itemCell(map, entry)
              const position = cell ? `칸 ${cellLabel(cell)}` : '방 밖'
              const name = placementName(initial, map, entry)
              const light = prop && initial.props[prop.name]?.light
              const isKey = entry.kind === 'item' && map.items?.[entry.index]?.role === 'key'
              const role = actor && actor.tag ? `${roomActorTagName(actor.tag)}${actorEndsGame(actor) ? ' · 게임 끝' : ''}` : light ? propLightSummary(light, map.tileSize) : isKey ? '열쇠' : ''
              return <button type="button" key={`${entry.kind}:${entry.index}`} aria-pressed={tool === 'place' && item?.kind === entry.kind && item.index === entry.index}
                aria-label={[name, role, position].filter(Boolean).join(' · ')} disabled={locked}
                data-stage-hovered={canInspectPlacement && sameItem(hoverItem, entry) || undefined}
                onPointerEnter={() => { if (canInspectPlacement) setHoverItem(entry) }}
                onPointerLeave={() => setHoverItem(null)}
                onClick={() => selectItem(entry)}>
                <strong>{name}</strong>
                <span className="room-placed-role">{role}</span>
                <span className="room-position">{position}</span>
              </button>
            })}
            {map.exits.map((entry, index) => {
              const position = `칸 ${cellLabel(entry.cell)}`
              const destination = roomExitDestination(initial.linkRooms ?? [], entry.link)
              const gone = roomExitArrivalGone(initial.linkRooms ?? [], entry.link)
              // Short enough to stay whole in the row; the panel names the room.
              const role = endsGame(entry) ? '게임 끝' : destination ? `출입구 → ${destination.title}` : gone ? '도착 문 사라짐'
                : roomExitRoomMissing(initial.linkRooms ?? [], entry.link) ? '이을 방 없음' : '출입구'
              return <button type="button" key={entry.id} disabled={locked} aria-pressed={tool === 'exit' && exitIndex === index}
                aria-label={`${exitNames[index]} · ${role} · ${position}`} onClick={() => { chooseTool('exit'); setExitIndex(index); setExitMode('select') }}>
                <strong>{exitNames[index]}</strong>
                <span className="room-placed-role">{role}</span>
                <span className="room-position">{position}</span>
              </button>
            })}
          </div>
        </section>}
            {stagePanel === 'saved' && <RoomSavedPanel versions={versions} />}
            {stagePanel === 'info' && hasInfo && <section className="room-card room-info" aria-label="알아 둘 것">
          <h2>알아 둘 것</h2>
          {keptPropCount > 0 && <p role="status">지운 칸 위 소품 {keptPropCount}개 남음</p>}
          {materialChanges.length > 0 && <p>{needsMaterialCheck ? '재료 확인 필요' : '재료 바뀜'} · 다시 넣기 전</p>}
          {!showOriginal && initial.originalPreview && <img className="room-reference" alt="등록된 방 그림" src={initial.originalPreview} />}
          {initial.recoveryArchive && <p className="room-recovery-archive" role="status">다른 판 보관 위치 · {initial.recoveryArchive}</p>}
          {[...initial.warnings, ...initial.notices ?? []].map((line) => <p key={line}>{line}</p>)}
          {motionProblems.map(({ name, problem }) => <p key={name}>{problem}</p>)}
          {initial.tilesetReviews.map((tile) => <p key={tile}>{tile} · 제작 쪽은 재검수 중</p>)}
        </section>}
            <div className="room-corner-buttons">
              {/* On the left, so the buttons already there stay in place when it appears. */}
              {([...(hasInfo ? [['info', '알아 둘 것'] as const] : []), ['placed', `놓은 것 ${allItems.length + map.exits.length}개`], ['saved', '저장한 방']] as const)
                .map(([id, label]) => <Button key={id} aria-expanded={stagePanel === id} onClick={() => setStagePanel(stagePanel === id ? null : id)}>{label}</Button>)}
            </div>
          </div>
          {comparing && versions.latest && newestVersion &&
            <RoomCompare room={initial} before={versions.latest} after={map} beforePictures={versionPictures} pictures={pictureSources} beforeLabel={`${newestVersion.version}판`} zoom={zoom} />}
          {/* The review covers the bottom of the stage, so the tool bar above stays where it is. */}
          {registrationReview && <section className="room-exit-repair room-stage-panel" aria-label="등록 미리보기">
            <div className="room-stage-panel-head"><h2>등록 미리보기</h2>
              <Button variant="text" onClick={() => setRegistrationReview(null)}>닫기</Button></div>
            <p role="status">{registrationReview.message}</p>
            {registrationReview.addonOutdated && <PlayAddonUpdate gameId={gameId} addon={addon} features={registrationAddonFeatures} wallReasons={wallReasons} outside={map.view === 'quarter'} install onUpdated={(note, addon) => { updateRoomAddon(note, addon.outsideFloor); void publish(undefined, true) }} />}
            {registrationReview.conflict && <>
              <Button aria-describedby={`${reloadHintId}-registration`} onClick={() => onReload()}>최신 방 다시 읽기</Button>
              <p className="caption" id={`${reloadHintId}-registration`}>{reloadHint}</p>
            </>}
            {registration?.dir && <p><code>{registration.dir}</code></p>}
            {registration?.nextAction === 'find-registration' && <RegistrationFinder gameId={gameId} char={name}
              previous={registration.registrationSearchPath} onChanged={() => setRegistrationReview(null)} />}
            {!!registration?.files.length && <ul>{registration.files.map(({ path, detail }) => <li key={path}><code>{path}</code> · {detail}</li>)}</ul>}
            {registration?.fileChoices && <RegistrationFileChoiceForm key={registration.fileChoices.token} review={registration.fileChoices}
              disabled={locked || saving || publishing} onApprove={token => void publish({ phase: 'prepared', token })} />}
            {!registration?.fileChoices && registrationReview.approval && <Button variant="primary" disabled={locked || saving} onClick={() => void publish(registrationReview.approval)}>
              {registration?.state === 'migrate' ? '등록 기록 이전하고 다시 넣기' : registration?.state === 'repair' ? '누락 파일 복구'
                : registration?.replacesPreserved ? '게임 파일을 보관하고 다시 넣기' : '파일 인수하고 다시 넣기'}
            </Button>}
            {registration?.state === 'recovery-needed' && (registrationConflict ? <>
              <details><summary>파일 위치</summary>
                <p>게임 경로 <code>{registrationConflict.target}</code></p>
                <p>편집한 파일 <code>{registrationConflict.current}</code></p>
                {registrationConflict.original && <p>보관한 원본 <code>{registrationConflict.original}</code></p>}
              </details>
              {registrationConflict.cancelRegistration
                ? <Button disabled={publishing} onClick={() => void recoverRegistration({ token: registrationConflict.token, use: 'archive' })}>편집본 보관하고 등록 취소</Button>
                : <Button disabled={publishing} onClick={() => void recoverRegistration({ token: registrationConflict.token, use: 'current' })}>편집한 파일 유지</Button>}
              {registrationConflict.original && <Button disabled={publishing} onClick={() => void recoverRegistration({ token: registrationConflict.token, use: 'original' })}>보관한 원본 복원</Button>}
            </> : <Button disabled={publishing} onClick={() => void recoverRegistration()}>중단된 등록 복구</Button>)}
            {registration?.journal && <details><summary>등록 일지 위치</summary><code>{registration.journal}</code></details>}
            <RegistrationBackups gameId={gameId} backups={registration?.backups ?? []} />
          </section>}
        </div>
        <div className="room-under">
        {tool === 'place' && <div className="room-dock"><RoomPalette room={initial} map={map} savedAt={newestVersion?.savedAt} acknowledged={acknowledgedImports} selected={asset} disabled={locked} onSelect={(next) => {
          setAsset(next)
          setItem(null)
          setSelectedCell(null)
          setHoverItem(null)
          setTarget(null)
        }} onDragEnd={() => setTarget(null)} /></div>}
        {tool === 'terrain' && <div className="room-dock" onKeyDown={shortcuts}>
          <RoomTerrainDock map={map} settings={settings} sets={setData} materials={initial.materials} picked={terrain} disabled={locked} onPick={setTerrain} tiles={initial.tiles} onAdd={(name) => {
            // A side from an aixel material shares the room's terrain of that material (addTilesetTerrains).
            const result = addTilesetTerrains(latest.current, name, initial.tiles)
            if (!result) return
            if ('problem' in result) {
              setNotice(result.replacement ? result : result.problem)
              return
            }
            if (!edit(result.placement, false, remember)) return
            setTerrain(result.brush)
            if (result.status) setNotice(result.status)
          }} />
        </div>}
        {brushTools && <section className="room-dock room-dock-tools" aria-label="붓" onKeyDown={shortcuts}>{brushTools}</section>}
        {tool === 'exit' && <div className="room-dock" onKeyDown={shortcuts}>
          <RoomDoorDock map={map} choices={frameChoices} props={initial.props} placing={exitMode === 'new'} door={exitDraft} picked={exitIndex} disabled={locked}
            onDoor={(door) => { setDoodleExit(null); setExitIndex(null); setExitMode('new'); setExitDraft({ id: '', ...door }) }}
            onPick={(index) => { setExitIndex(index); setExitMode('select') }}>
            {onNewRoomAsset && <Button variant="text" disabled={locked}
              onClick={() => void flushRoomSaves().then(() => onNewRoomAsset({ room: name, tool: 'exit', tileSize: map.tileSize }))}>문틀 소품 가져오기</Button>}
          </RoomDoorDock>
        </div>}
        {tool === 'picture' && <div className="room-dock" onKeyDown={shortcuts}>
          <RoomPictureDock cards={pictureCards} room={initial} pictures={map.pictures ?? []} sources={pictureSources} name={pictureName} active={activePicture}
            disabled={locked} busy={pictureImporting} problem={pictureError} onPick={(id) => { setCameraPreview(false); setActivePicture(id) }}
            onAdd={(from) => void addPicture(from)} onDragCard={setPictureCard}>
            {!!map.pictures?.length && <Button aria-pressed={cameraPreview}
              onClick={() => { cancelPointerEdit(); setCameraPreview(!cameraPreview) }}>게임 화면으로 보기</Button>}
            {cameraPreview && <span className="room-camera-at">{([0, 1] as const).map((axis) => <StageValue key={axis} label={axis === 0 ? '화면 X' : '화면 Y'}
              value={pictureCamera[axis]} text={`${axis === 0 ? 'X' : 'Y'} ${pictureCamera[axis]}`} disabled={false}
              onChange={(value) => setPictureCamera(([x, y]) => axis === 0 ? [Math.round(value), y] : [x, Math.round(value)])} />)}</span>}
            {map.view === 'quarter' ? <p className="room-reason">{quarterDoodleNotice}</p> : doodleImport &&
              <Button aria-pressed={showDoodle} onClick={() => {
                cancelPointerEdit()
                setCameraPreview(false)
                setDoodleCell(null)
                setDoodleExit(null)
                setDoodlePass(null)
                if (!showDoodle) setExcludedDoodleCells(new Set())
                setShowDoodle(!showDoodle)
              }}>낙서에서 가져오기</Button>}
          </RoomPictureDock>
        </div>}
          <div className="room-hints">
            <p>
              <span className="read-shrink room-read-cell">
                {dragPosition ? `X ${dragPosition[0]} · Y ${dragPosition[1]}`
                  : cursor && terrainName ? <>칸 {cellLabel(cursor)} · <span title={terrainName}>{terrainShortName}</span> · {hoverPass && passMarks[hoverPass]}</>
                  : '칸 좌표 · 지형 · 통행'}
              </span>
                {designGround && motionTerrains.size > 0
                  ? <span className="room-motion-status" role="status">손으로 그린 바닥 · 물 멈춤</span>
                  : hasMotionTiles && <span className="room-motion-status" role="status">
                    {motionPending ? '물결 다시 굽는 중' : motionWarning ? `움직임 겹침 ${motionWarning.count}픽셀 · 지형에서 확인`
                      : motionReady && groundMotion ? '물결 준비됨' : ''}
                  </span>}
                <span id={stageHintId}>{inspectingDoodle ? '칸 고르기 · 방향키와 Enter' : stageInstruction()}{turnable && turnTool && ' · 오른쪽 단추로 끌어 돌리기'}</span>
            </p>
            <div className="room-notes">
            {checks}
            {hiddenTool && <span role="status" className="room-height-notice">{hiddenTool} 레이어 숨김</span>}
            {map.version === 3 && !flatView && layerOpacity('height') === 0 && <span className="room-height-notice">높은 바닥은 「평면으로 보기」에서</span>}
            {guideActor && !tallOnPurpose && reference !== undefined && placedHeight > reference * 1.5 &&
              <span role="status" className="room-height-notice">{guideImage?.displayName || guideActor.asset} · {placedHeight}px · 기준 키의 1.5배 넘음{guideImage?.aixel && ' · 게임 배율은 에셋 → 「aixel에서 가져오기」에서 변경'}</span>}
            {heightNotice && <span className="room-height-notice" role="status">{heightNotice}</span>}
            {tool === 'wall' && <span className="room-wall-skipped" role="status" title={wallSkipNotice || undefined}>{wallSkipNotice}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
    <div className="room-bottom-bar">
      <ReadBar>
        <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title={`되돌리기 · ${history.current.undo.length ? `고친 것 ${history.current.undo.length}건` : '고친 것 없음'}`}
          disabled={locked || history.current.undo.length === 0} onClick={() => void undoOrRedo('undo')} />
        <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기" disabled={locked || history.current.redo.length === 0} onClick={() => void undoOrRedo('redo')} />
        <div className="room-version-actions">
          <span role="status">{failure ? '작업 파일 저장 실패' : saving ? '작업 파일 저장 중…' : '작업 파일 저장됨'}</span>
          <div className="room-version-action">
            <Button disabled={locked || !!currentVersion || !!exitHeightProblem} title={saveBlock ?? saveReason}
              aria-description={saveBlock} aria-describedby={saveReason ? saveReasonId : undefined}
              onClick={() => void saveVersion()}>판으로 저장</Button>
            <span className="room-version-reason" id={saveReasonId}>{saveReason}</span>
          </div>
          <div className="room-version-action">
            <Button disabled={!newestVersion || !versions.latest || (!!currentVersion && !comparing)} aria-pressed={comparing}
              title={compareReason} aria-describedby={compareReason ? compareReasonId : undefined} onClick={() => setComparing(!comparing)}>
              {comparing ? '견주기 닫기' : newestVersion ? `${newestVersion.version}판과 견주기` : '판과 견주기'}
            </Button>
            <span className="room-version-reason" id={compareReasonId}>{compareReason}</span>
          </div>
        </div>
      </ReadBar>
      <RoomGodotRow versions={versions} current={currentVersion} changes={changesSinceVersion}
        stale={!!currentVersion && scene?.version === currentVersion.version && !sceneFresh}
        working={makingScene ? '장면 만드는 중…' : sceneOpening} disabled={locked} disabledReason={lockReason}
        problem={sceneOpenError || undefined} alerts={alerts} playerStartAlert={playerStartAlert}
        publish={publishAction} approvalPending={approvalPending}
        publishNote={versions.inGame !== undefined ? `게임에 ${versions.inGame}판 · 최신` : '게임에 든 방과 같음'}
        // Any view can be the start room (side rooms W60d, the others since W62b).
        startRoom={startRoom?.start ? <p className="room-reason" role="status">{startNotice || '게임 시작 방'}</p> : startRoom && <>
          <Button disabled={!!startRoom.blocked || locked} onClick={() => void chooseStartRoom()}>게임 시작 방으로 정하기</Button>
          <p className="room-reason" role="status">{startNotice || startRoom.blocked}</p>
        </>}
        onMark={(mark) => { if (currentVersion) void markTried(currentVersion.version, mark) }} />
    </div>
  </div>
}

function conflictLabels(entry: RoomConflict, map: RoomPlacement, { props, wallSets }: Pick<RoomSnapshot, 'props' | 'wallSets'>) {
  const wallName = (name: string | null | undefined): string => name ? wallSets[name]?.displayName || name : '벽 없음'
  if (entry.kind === 'placement' || entry.kind === 'room') return { label: entry.name, saved: entry.saved, mine: entry.mine }
  if (entry.kind === 'prop') return { label: `${props[entry.name]?.displayName || entry.name} · ${entry.base.join(', ')}`,
    saved: entry.saved?.join(', ') ?? '같은 소품 없음', mine: entry.mine.join(', ') }
  if (entry.kind === 'pass') return { label: `통행 · ${entry.x}, ${entry.y}`,
    saved: entry.saved ? passLabels[entry.saved] : '기본 통행', mine: entry.mine ? passLabels[entry.mine] : '기본 통행' }
  if (entry.kind === 'wall') return { label: `벽 · ${entry.x}, ${entry.y}`, saved: wallName(entry.saved), mine: wallName(entry.mine) }
  return { label: `지형 · ${entry.x}, ${entry.y}`, saved: terrainNameById(map, entry.saved), mine: terrainNameById(map, entry.mine) }
}

/** The cells of terrains only an overlay tileset draws, color blocks while layers are off. */
export function overlayBlockCells(map: Pick<RoomPlacement, 'terrainOrder' | 'tilesets' | 'terrain' | 'terrains'>,
  tiles: RoomSnapshot['tiles'], materials: RoomSnapshot['materials']): number {
  if (map.terrainOrder) return 0
  const paired = new Set(map.tilesets.flatMap(({ upper, lower }) => lower === null ? [] : [upper, lower]))
  // As the ground draws them, a hidden terrain or one with a repeated material is no color block.
  const drawn = new Set(map.terrains.filter(({ draw, material }) => draw !== false && !(material && materials?.[material]))
    .map(({ id }) => id))
  const overlays = new Set(map.tilesets.filter(({ name, upper, lower }) => (lower === null || tiles[name]?.lowerEmpty) &&
    !paired.has(upper) && drawn.has(upper)).map(({ upper }) => upper))
  return overlays.size ? map.terrain.reduce((sum, row) => sum + row.filter((id) => overlays.has(id)).length, 0) : 0
}

/**
 * W84 써 보기: what keeps a tileset or a repeated material out of the layers, by name, and what to do about it.
 * 「「잔디길」(47장)은 층으로 겹치지 않음 · 풀밭 덮개 타일셋을 연결하면 그 경계는 덮개로 그림」
 * The overlay named is the one of the side that is above in the room's layer order now, as the ground draws a
 * 47-piece edge with it. A side with a repeated material keeps the edge whatever overlay is linked, so that says why.
 * `stops` are the ground's reasons this tileset stays out of the layers. A single reason the user can act on
 * (`reversed`, `several`) gets its own advice; any other set of reasons keeps the overlay advice above.
 */
export function blockedNotice(reason: 'layout47' | 'directMaterial', name: string, tiles: RoomSnapshot['tiles'], map: RoomPlacement,
  materials: RoomSnapshot['materials'], stops?: readonly Layer47Stop[],
  preview?: { settings: MapSettings; sets: readonly RoomTiles[] }): string {
  if (reason === 'layout47') {
    const title = `「${tiles[name]?.displayName || name}」(47장)은 층으로 겹치지 않음`
    const link = map.tilesets.find((entry) => entry.name === name)
    if (!link || link.lower === null) return title
    const only = stops?.length === 1 ? stops[0] : undefined
    if (only === 'reversed' && map.terrainOrder && preview) {
      const order = syncTerrainOrder(map.terrainOrder, map.terrains)
      const lower = link.lower
      for (const [moving, other, side] of [[link.upper, lower, '위'], [lower, link.upper, '아래']] as const) {
        const terrainOrder = moveTerrainInOrder(order, map.terrains, moving, order.indexOf(other))
        const moved = renderRoomGround(preview.settings, { ...map, terrainOrder }, preview.sets, undefined, materials)
        if (moved.layer47 === name) {
          return `${title} · 층 순서에서 「${terrainNameById(map, moving)}」 지형을 「${terrainNameById(map, other)}」 바로 ${side}로 옮기면 겹쳐 그림`
        }
      }
      return `${title} · 두 지형 중 하나를 상대 지형 바로 위나 아래로 옮기는 방법으로는 겹쳐 그리지 않음`
    }
    const sides = [link.upper, link.lower]
    const textured = sides.flatMap((id) => {
      const material = map.terrains.find((entry) => entry.id === id)?.material
      return material && materials?.[material] ? [`「${terrainNameById(map, id)}」`] : []
    })
    if (textured.length) return `${title} · 반복 재질 지형 ${textured.join(', ')} 때문에 덮개로 못 바꿈`
    const order = map.terrainOrder ?? []
    const above = order.indexOf(link.upper) < order.indexOf(link.lower) ? link.lower : link.upper
    const covered = map.tilesets.some((entry) => entry.upper === above && tiles[entry.name]?.layout === 16 &&
      (entry.lower === null || tiles[entry.name]?.lowerEmpty))
    const head = only === 'several' ? `${title} · 47장은 한 방에 하나만 겹침` : title
    return covered ? head : `${head} · ${terrainNameById(map, above)} 덮개 타일셋을 연결하면 그 경계는 덮개로 그림`
  }
  const terrains = map.terrains.flatMap((entry, i) => entry.material === name ? [`「${mapTerrainName(entry, i)}」`] : [])
  return `반복 재질 지형${terrains.length ? ` ${terrains.join(', ')}` : ''}은 층으로 겹치지 않음`
}

function terrainNameById(map: RoomPlacement, id: string) {
  const index = map.terrains.findIndex((terrain) => terrain.id === id)
  return index < 0 ? id : mapTerrainName(map.terrains[index], index)
}

type TileLink = RoomPlacement['tilesets'][number]
type TileUse = TileLink | 'unused' | null
/** The value of 「지형 고르기」, a side of 「타일셋 연결」 not picked yet (no terrain id is a control character). */
const PICK_TERRAIN = '\u0000'

function TerrainLabelField({ label, placeholder, disabled, onSave }: {
  label: string | undefined; placeholder: string; disabled: boolean; onSave: (label: string | undefined) => void
}) {
  const [text, setText] = useState(label ?? '')
  const field = useId()
  const commit = () => {
    const next = trimMapTerrainLabel([...trimMapTerrainLabel(text)].slice(0, MAP_TERRAIN_LABEL_MAX).join(''))
    if (next === (label ?? '')) {
      setText(label ?? '')
      return
    }
    onSave(next || undefined)
  }
  return <div className="room-terrain-label">
    <label htmlFor={field}>고른 지형 이름</label>
    <input id={field} value={text} placeholder={placeholder} disabled={disabled}
      onChange={(event) => setText(event.target.value)} onBlur={commit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
          return
        }
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        setText(label ?? '')
      }} />
  </div>
}

function TileLinks({ names, tiles, room, disabled, focus, unlinked, onLink }: {
  names: string[]; tiles: RoomSnapshot['tiles']; room: RoomPlacement; disabled: boolean
  focus?: { name: string; count: number }
  /** Links undone in this editor, by tileset. */
  unlinked: ReadonlyMap<string, TileLink>
  onLink: (name: string, link: TileUse) => void
}) {
  const [selected, setName] = useState(names[0])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focus || !names.includes(focus.name)) return
    setName(focus.name)
    box.current?.scrollIntoView({ block: 'nearest' })
    box.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus()
    // Only a new request moves the fields, not a change of the names.
  }, [focus])
  const name = names.includes(selected) ? selected : names[0]
  const link = room.tilesets.find((entry) => entry.name === name)
  const tile = tiles[name]
  const defaults = tilesetLinkDefaults(room, tiles, name, unlinked.get(name))
  return <div className="room-links" ref={box}>
    <h2>타일셋 연결</h2>
    <div className="room-pick-line"><span>타일셋</span>
      <RoomPicks label="타일셋" value={name} disabled={disabled} onPick={setName} picks={names.map((name) => ({ value: name, label: tiles[name]?.displayName || name }))} />
    </div>
    <TileLinkFields key={JSON.stringify([name, link, defaults])} name={name} link={link} defaults={defaults} lowerEmpty={!!tile?.lowerEmpty}
      room={room} disabled={disabled} onLink={onLink} />
  </div>
}

function TileLinkFields({ name, link, defaults, lowerEmpty, room, disabled, onLink }: {
  name: string; link?: TileLink; defaults?: { upper?: string; lower: string | null }
  /** The tileset's lower side is empty, so it can link as an overlay (`lower: null`) whatever the saved link says. */
  lowerEmpty: boolean; room: RoomPlacement; disabled: boolean
  onLink: (name: string, link: TileUse) => void
}) {
  // A side nothing points at starts empty (「지형 고르기」) for the person to pick, not on the room's first terrain.
  const [upper, setUpper] = useState<string | undefined>(link?.upper ?? defaults?.upper)
  // A saved overlay link (`lower: null`) stays null until the person picks a terrain for it.
  const [lower, setLower] = useState<string | null | undefined>(link ? link.lower : defaults?.lower)
  const terrains = room.terrains.map((entry, i) => ({ value: entry.id, label: mapTerrainName(entry, i), color: entry.color }))
  const overlay = lowerEmpty || lower === null || link?.lower === null
  const unused = room.unusedTilesets?.includes(name)
  return <>
    <div className="room-pick-line"><span>{room.view === 'side' ? '땅' : '위 지형'}</span>
      <RoomPicks label={room.view === 'side' ? '땅' : '위 지형'} value={upper ?? PICK_TERRAIN} disabled={disabled} onPick={setUpper} picks={terrains} />
    </div>
    <div className="room-pick-line"><span>{room.view === 'side' ? '하늘(빈 곳)' : '아래 지형'}</span>
      <RoomPicks label={room.view === 'side' ? '하늘(빈 곳)' : '아래 지형'} value={lower === undefined ? PICK_TERRAIN : lower ?? ''} disabled={disabled}
        onPick={(value) => setLower(value || null)} picks={[...(overlay ? [{ value: '', label: '빈 곳 · 덮개' }] : []), ...terrains]} />
    </div>
    <Button disabled={disabled || upper === undefined || lower === undefined || upper === lower || (link?.upper === upper && link.lower === lower)}
      onClick={() => upper !== undefined && lower !== undefined && onLink(name, { name, upper, lower })}>{link ? '연결 저장' : '연결'}</Button>
    {link && <Button disabled={disabled} onClick={() => onLink(name, null)}>연결 해제</Button>}
    {unused ? <p>쓰지 않음</p> : <Button disabled={disabled} onClick={() => onLink(name, 'unused')}>쓰지 않음</Button>}
  </>
}

function RoomBitmap({ image, at, zoom, opacity = 1, size = [image.width, image.height] }: { image: RoomImage; at: Point; zoom: number; opacity?: number; size?: Point }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  }, [image])
  return <canvas ref={canvas} aria-hidden="true" width={image.width} height={image.height} className="room-bitmap"
    style={{ opacity, width: size[0] * zoom, height: size[1] * zoom, left: at[0] * zoom, top: at[1] * zoom }} />
}

/** The fire room_links.gd Campfire draws, at its feet. It burns here, so that it is seen before anyone has passed it. */
const CAMPFIRE = [[-7, -5, 14, 5, '#1f1510'], [-6, -2, 12, 2, '#9a6238'], [-4, -4, 8, 2, '#c98a52'], [-8, -3, 2, 3, '#a9adb8'], [6, -3, 2, 3, '#a9adb8'],
  [-3, -8, 6, 4, '#e8653a'], [-2, -11, 4, 3, '#f2a33c'], [-1, -7, 2, 3, '#ffe08a']] as const
function RoomCampfire({ at, tileSize, zoom }: { at: Point; tileSize: number; zoom: number }) {
  const scale = Math.max(1, Math.round(tileSize / 16)) * zoom
  return <svg className="room-campfire" role="img" aria-label="모닥불" viewBox="-8 -11 16 11" shapeRendering="crispEdges"
    style={{ left: at[0] * zoom - 8 * scale, top: at[1] * zoom - 11 * scale, width: 16 * scale, height: 11 * scale }}>
    {CAMPFIRE.map(([x, y, width, height, fill], index) => <rect key={index} x={x} y={y} width={width} height={height} fill={fill} />)}
  </svg>
}

function CellOutline({ map, cell, zoom, className }: { map: RoomPlacement; cell: Point; zoom: number; className: string }) {
  const [x, y] = mapCellPosition(map, ...cell)
  return <span className={`${className}${map.view === 'quarter' ? ' diamond' : ''}`}
    style={{ left: x * zoom, top: (y - heightCellRise(map, cell)) * zoom, width: map.tileSize * zoom, height: mapTileHeight(map) * zoom }} />
}

function RoomPassLabel({ pass }: { pass: keyof typeof passMarks }) {
  return <span className={pass === '=' ? 'room-platform-chip' : undefined}>{passMarks[pass]}</span>
}

function RoomOverlay({ map, zoom, above, grid, problemCells, hitPadding, passOpacity, heightLabels, heightTiles, closedEdges, ...handlers }: {
  /** Thin cell lines over the floor. */
  grid: boolean
  /** Cells nobody can reach: a yellow dashed outline, drawn while 통행 보기 is on. */
  problemCells: readonly Point[]
  map: RoomPlacement; zoom: number; above: number; passOpacity: number; heightLabels: RoomPlacement | null
  heightTiles: ReturnType<typeof heightTileSurfaces>; closedEdges: [Point, Point][]
  hitPadding?: { top: number; left: number; right: number; bottom: number }
  tabIndex: number
  'aria-describedby': string
  onKeyDown: (event: ReactKeyboardEvent<HTMLCanvasElement>) => void
  onFocus: (event: FocusEvent<HTMLCanvasElement>) => void
  onBlur: () => void
  onPointerEnter: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerDown: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerMove: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerUp: (event: PointerEvent<HTMLCanvasElement>) => void
  onLostPointerCapture: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerLeave: () => void
  onContextMenu: (event: MouseEvent<HTMLCanvasElement>) => void
  onDragOver: (event: DragEvent<HTMLCanvasElement>) => void
  onDragLeave: () => void
  onDrop: (event: DragEvent<HTMLCanvasElement>) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, height] = mapCanvas(map)
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, width, height + above)
    if (!passOpacity && !heightLabels && !grid) return
    ctx.save()
    ctx.translate(0, above)
    const h = mapTileHeight(map)
    const raised = new Set(heightTiles.map(({ cell }) => cell.join()))
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `${Math.max(7, Math.floor(h * (heightLabels ? 0.7 : 0.8)))}px monospace`
    const shape = (points: Point[]) => {
      ctx.beginPath()
      ctx.moveTo(...points[0])
      for (const point of points.slice(1)) ctx.lineTo(...point)
      ctx.closePath()
    }
    const markWalkable = (points: Point[]) => {
      shape(points)
      ctx.globalAlpha = passOpacity * 0.24
      ctx.fillStyle = '#ffffff'
      ctx.fill()
    }
    const cellShape = ([x, y]: Point): Point[] => {
      const [left, top] = mapCellPosition(map, x, y)
      const w = map.tileSize
      return map.view === 'quarter'
        ? [[left + w / 2, top], [left + w, top + h / 2], [left + w / 2, top + h], [left, top + h / 2]]
        : [[left, top], [left + w, top], [left + w, top + h], [left, top + h]]
    }
    const arrows = new Map(heightLabels?.version === 3
      ? heightLabels.stairs.map(({ cell, up }) => [cell.join(), up === 'N' ? '↗' : '↖'])
      : [])
    const labelCell = (cell: Point) => {
      const [x, y] = cell
      const mark = map.pass[y][x]
      // Platforms and hazards get a word on a chip; blocked cells a cross.
      const platform = !heightLabels && (mark === '=' || mark === '!')
      const label = heightLabels ? `${heightLabels.version === 3 ? heightLevel(heightLabels, x, y) : 0}${arrows.get(cell.join()) ?? ''}` :
        passOpacity && mark !== '.' ? (mark === '=' ? '발판' : mark === '!' ? '위험' : '×') : ''
      if (!label) return
      const [cx, cy] = roomCellFoot(map, cell)
      const at = cy - heightCellRise(map, cell)
      ctx.globalAlpha = heightLabels ? 1 : passOpacity
      if (platform) {
        const labelWidth = Math.min(map.tileSize, ctx.measureText(label).width + 4)
        const labelHeight = Math.min(h, Math.max(9, h * 0.8))
        ctx.fillStyle = mark === '!' ? '#7a2c2c' : '#32363f'
        ctx.fillRect(cx - labelWidth / 2, at - labelHeight / 2, labelWidth, labelHeight)
      } else if (heightLabels || map.version === 3) {
        ctx.strokeStyle = '#1c1516'
        ctx.lineWidth = 2
        ctx.strokeText(label, cx, at)
      }
      ctx.fillStyle = '#fff'
      if (platform) ctx.fillText(label, cx, at, map.tileSize - 2)
      else ctx.fillText(label, cx, at)
    }
    for (let y = 0; y < map.size[1]; y++) for (let x = 0; x < map.size[0]; x++) {
      const cell: Point = [x, y]
      if (raised.has(cell.join())) continue
      if (!heightLabels && passOpacity && map.pass[y][x] === '.') markWalkable(cellShape(cell))
      if (grid) {
        shape(cellShape(cell))
        ctx.globalAlpha = 0.14
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1
        ctx.stroke()
      }
      labelCell(cell)
    }
    for (const { cell, surfaces } of heightTiles) {
      for (const surface of surfaces) {
        shape(surface.points)
        ctx.save()
        ctx.clip()
        ctx.clearRect(0, -above, width, height + above)
        ctx.restore()
        if (!heightLabels && passOpacity && surface.kind === 'top' && map.pass[cell[1]][cell[0]] === '.') markWalkable(surface.points)
      }
      if (surfaces.some(({ kind }) => kind === 'top')) labelCell(cell)
    }
    if (passOpacity && !heightLabels) {
      ctx.globalAlpha = passOpacity
      ctx.strokeStyle = '#f2c94c'
      ctx.lineWidth = 1
      ctx.setLineDash([3, 2])
      for (const cell of problemCells) {
        if (raised.has(cell.join())) continue
        shape(cellShape(cell))
        ctx.stroke()
      }
      ctx.setLineDash([])
    }
    if (passOpacity && closedEdges.length) {
      ctx.globalAlpha = passOpacity
      const raisedMap = map.version === 3 ? map : null
      const grid = raisedMap && heightGrid(raisedMap)
      const step = raisedMap?.heightStep ?? 0
      ctx.beginPath()
      for (const [a, b] of closedEdges) {
        const east = b[0] > a[0]
        const point = (f: number): Point => east ? [b[0], a[1] + f] : [a[0] + f, b[1]]
        const upA = grid?.stair(a), upB = grid?.stair(b)
        const baseA = (grid?.level(a) ?? 0) * step, baseB = (grid?.level(b) ?? 0) * step
        const alongEdge = east ? 'N' : 'W'
        const parts = upA === alongEdge || upB === alongEdge ? heightRules.treads : 1
        for (let i = 0; i < parts; i++) {
          const tread = (up: MapStair['up'] | undefined, farSide: boolean) =>
            up === alongEdge ? (parts - i) / parts : Number(!!up && farSide)
          const rise = Math.max(baseA + Math.round(tread(upA, false) * step), baseB + Math.round(tread(upB, true) * step))
          ctx.moveTo(...projectHeight(map, point(i / parts), rise))
          ctx.lineTo(...projectHeight(map, point((i + 1) / parts), rise))
        }
      }
      ctx.strokeStyle = '#211a19'
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.strokeStyle = '#ffae75'
      ctx.lineWidth = 2
      ctx.stroke()
    }
    ctx.restore()
  }, [map, width, height, above, grid, problemCells, passOpacity, heightLabels, heightTiles, closedEdges])
  return <canvas ref={canvas} className="room-overlay" aria-label="방 칸 편집" width={width}
    height={height + above} style={{ width: width * zoom, height: (height + above) * zoom,
      top: -(above + (hitPadding?.top ?? 0)) * zoom, left: -(hitPadding?.left ?? 0) * zoom,
      boxSizing: 'content-box', padding: hitPadding &&
        `${hitPadding.top * zoom}px ${hitPadding.right * zoom}px ${hitPadding.bottom * zoom}px ${hitPadding.left * zoom}px` }}
    onPointerCancel={handlers.onLostPointerCapture} {...handlers} />
}
