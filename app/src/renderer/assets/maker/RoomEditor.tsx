import { RoomRepaint } from './RoomRepaint'
import { repaintSource, replaceRepaint } from '../../../shared/maker/roomRepaint'
import { RoomPropFlip } from './RoomPropFlip'
import { faceProps } from './propFlip'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import { PropBlockGuide, gapHint, withPropBlocks } from './RoomPropBlocks'
import { RoomFilm } from './RoomFilm'
import { GameCodeHandoff } from '../GameCodeHandoff'
import { faintLedges } from '../../../shared/maker/roomLedges'
import { RoomPaths } from './RoomPathOverlay'
import { flattensShadows, roomFootShadow } from '../../../shared/maker/roomFootShadow'
import { Fragment, type CSSProperties, createContext, useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FocusEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { assetId, suggestId } from '../home/NewAsset'
import { roomMaterialNotice } from '../../../shared/contracts/maker'
import { mapCompatibilityWarning, type RoomLoaderFeature } from '../../../shared/maker/mapCompatibility'
import { actorEndsGame, isDesignBackground, roomItemNames, endsGame, exitLinks, mapCanvas, mapCellAt, mapCellKey, mapCellPosition, mapRegistrationVersionProblem, mapLine, MAP_TERRAIN_LABEL_MAX, mapTerrainName, mapTileHeight, baseWalkTerrain, wallView, trimMapTerrainLabel, roomDimensionLabel, roomPictureOrder, sameHiddenTerrains, type MapExit, type MapPass, type MapPicture, type MapSettings, type RoomGoal } from '../../../shared/maker/map'
import { STANDIN_ITEM } from '../../../shared/maker/standin'
import { exitHeightRepair, heightGrid, heightStrokeCells, heightTileSurfaces, hitRoomHeight, projectHeight, roomExitHeightBlocks, stairChoices } from '../../../shared/maker/heightGeometry'
import heightRules from '../../../shared/maker/heightRules.json'
import type { Point } from '../../../shared/maker/projection'
import { addTilesetTerrains, tilesetLinkDefaults, tilesetPaintsCells, type TilesetTerrainAdd } from '../../../shared/maker/tilesetTerrains'
import { initialTerrainOrder, moveTerrainInOrder, overlayNotice, syncTerrainOrder } from '../../../shared/maker/terrainOrder'
import { doorSpans, stitchGround } from '../../../shared/maker/roomStitch'
import { paintRoomTerrain, pinPropOrders, roomCellFoot, isEditorExitName, nextRoomExitId, roomExitArrivalGone, roomExitDestination, roomExitNames, roomExitNameReserved, roomExitRoomMissing, roomExitPicture, roomFloorFrame, roomFootprints, roomFrameSprites, roomPreview, roomMapMaterials, roomNextOrder, roomRenderPlacement, roomSprites, roomUsesBubble, roomUsesPortrait, roomUsesTalkAfter, roomUsesTalkBodies, roomWallAddonMissing, roomWallSprites, type RoomItem, type RoomConflict, type RoomLayoutChoice, type RoomOpen, type RoomPictureImage, RoomPictureFrom, type RoomPlacement, type RoomExitPreview, type RoomRecoveryChoice, type RoomSnapshot } from '../../../shared/maker/room'
import { areaCorners, canGather, goalArea, goalItemCount, goalPropIndex, withRoomGoal } from '../../../shared/maker/roomGoal'
import type { RoomPlanRect } from '../../../shared/maker/roomPlan'
import { quarterDoodleNotice, roomDoodleApplied, roomDoodleCoordinateProblem, roomDoodleImportCells } from '../../../shared/maker/roomDoodleImport'
import { bakeGroundMotion, hasDesignBackground, registeredRoomGround, renderRoomGround, roomImage, type Layer47Stop, type RoomImage, type RoomTiles } from '../../../shared/maker/roomGround'
import { heightFaceStep, heightFacesWhy, heightLevel, withoutMapHeight, type MapStair } from '../../../shared/maker/roomHeight'
import { quarterMapCell, quarterViewCell, type QuarterTurn } from '../../../shared/maker/quarterBoxWalls'
import { addTurn, canTurnRoom, turnedGround, turnedRoom, unturnRoomPixel, type TurnedGround } from '../../../shared/maker/roomTurn'
import { exitFrameSet, exitFramePick, isQuarterBoxSet, paintRoomWalls, pickClosedFrame, quarterBoxNames, quarterExitFrameNote, reframeExits, registeredExitFrameProps, resolveRoomWalls, roomWallMaterials, roomWallStatus, surroundRoom, withoutWallSet } from '../../../shared/maker/roomWalls'
import { lightRoomImage, mixRoomLight, roomBackdrop, roomEdgeColor, roomLights, roomLit, roomOutsideFloor, roomSpriteSample, scaleRoomSprite, type RoomLight } from '../../../shared/maker/roomLight'
import { propLightSummary } from '../../../shared/maker/prop'
import { ASSET_NAME } from '../../../shared/validators'
import { errorText, isEditableTarget } from '../../input'
import { Button, Icon, ReadBar, ScreenHeader, Spinner, useScreenHelp, ViewBar, type ScreenHelp } from '../../ui'
import { StageMark, StageTag, type StageBox } from '../../ui/StageOverlay'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { PickupEffect } from './PickupEffect'
import { RoomSoundBar, RoomSoundBars, RoomSoundList, newRoomSound, roomSoundDrag, roomSoundRoles, useRoomSounds, type RoomSoundRole } from './RoomMusic'
import { EffectZone, RoomExitConditionFields, RoomExitEnd, RoomExitFields, RoomExitLinkFields, RoomItemFields, RoomItemGroupFields, RoomPalette, roomActorHeight, roomActorTagName, roomAssetDrag } from './RoomPlacementPanel'
import { roomAssetName, RoomThumb, type RoomAsset } from './RoomThumb'
import { RoomPlayerAttack } from './RoomPlayerAttack'
import { RoomCompare } from './RoomCompare'
import { RoomGroundMotion } from './RoomGroundMotion'
import { useRoomIdles } from './roomIdle'
import { pickupCenter, RoomLayeredProp, roomLayeredPropBounds } from './RoomLayeredProp'
import { useEffectClock } from '../effects/effectClock'
import { newImportKeys, RoomGodotRow, RoomImportNotices, RoomSavedPanel } from './RoomVersionsPanel'
import { CAMERA_VIEWS } from '../../../shared/maker/kinds'
import { defaultRoomLayers, isRoomLayerLocked, RoomLayers } from './RoomLayers'
import { RoomDoodleImportOverlay, RoomDoodleImportPanel } from './RoomDoodleImportPanel'
import { atStageEnd, edgeBox, keptCells, pulledCells, pullRoom, RoomEdgePullNote, RoomEdges, type EdgePull } from './RoomEdgePull'
import { RoomSizeGrid } from './RoomSizeGrid'
import { RoomResizeDialog, RoomResizeHistory, RoomResizeNotice } from './RoomResizeDialog'
import { RoomBitmap, RoomPictureBitmap, roomPictureRect } from './RoomPictures'
import { RoomFloorLine } from './RoomFloorLine'
import { floorHeight, floorLabelX, standingLine } from './floorLine'
import { PictureBrightness, RoomPictureControls, RoomPictureDock, useRoomPictureCards, type RoomPictureCard } from './RoomPictureControls'
import { backgroundBrightness, backgroundWarnings, bottomCamera, changeRoomPicture, dropPicture, overviewPicture, placeBackground, replaceSingleBackground, resizePicture, roomFitsScreen } from './pictureEdit'
import { NO_DOOR, RoomDoorDock } from './RoomDoorDock'
import { RoomTerrainOrder } from './RoomTerrainOrder'
import { RoomTerrainBar, RoomTerrainDock } from './RoomTerrainDock'
import { flushRoomSaves, holdRoomSave, useRoomDraft } from './useRoomDraft'
import { useRoomPublish } from './useRoomPublish'
import { RoomPublishDialog } from './RoomPublishDialog'
import { RoomRegistrationPanel } from './RoomRegistrationPanel'
import { ledgePasses, withTerrainPass, withTerrainSlip } from './terrainPaint'
import { blockedCampfire, blockedExits, blockedGoal, highPickups, passLabels, roomReach, sideFooting, unsafeEntries } from './roomReach'
import { added, flatProp, flatRectangle, threatenedItems, timedAreas, timedLabel, cellLabel, dragged, endingPictures, heightCellRise, itemCell, moved, paintHeight, playerStartChoices, roomGroundPixel, shiftGroup, unmarkedExits, wallOccupancy, withCellPass, type ShortPictures } from './roomEdits'
import { RoomPicks } from './RoomPicks'
import { RoomPlanPanel } from './RoomPlanPanel'
import { RoomWaveGrid } from './RoomWaveGrid'
import { validWaves, waveSpots } from './waveEdit'
import { RoomTaskDock, taskTitle, TaskPreview } from './RoomTask'
import { ArrivalFields, ArrivalHero, effectPicks, soundPicks, RoomAreaMark, RoomGoalDock, useRoomGoalShow } from './RoomGoal'
import { ColorInput } from '../../ui/ColorInput'
import { RoomSun } from './RoomSun'
import { joinSpawn, withActorTag } from './spawnEdit'
import { putInto } from './propChangeEdit'
import { RenameDialog } from './MakerActions'
import { fighterBox, isFighter, RoomFighterControls, useFighterPlain } from './RoomFighterControls'
import { RoomTileDetailPopup, useRoomTileDetail } from './RoomTileDetail'
import { afterTerrainPaint } from '../../../shared/maker/roomTerrainDetail'
import { RoomPopup, RoomViewMenu, StageValue } from './RoomStageParts'
import { RegistrationBackups } from './progress/RegistrationBackups'
import { PlayAddonUpdate, usePlayAddon } from '../../gym/PlayAddonUpdate'
import { PlayStops } from './PlayStops'
import './room.css'
import './room-stage-tools.css'
import './room-editor.css'

const passMarks = { '.': '다닐 수 있음', '#': '막힘', '=': '발판', '!': '위험' } as const
const ROOM_HELP: ScreenHelp = {
  topic: 'room',
  items: ['게임에서 이 방 열기 · 전체 가이드 「방 연결 안내」']
}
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
type RoomTool = 'terrain' | 'pass' | 'place' | 'exit' | 'wall' | 'height' | 'picture' | 'goal'
const roomOrigin: Point = [0, 0]
const pickKey = ({ kind, index }: { kind: string; index: number }) => `${kind}:${index}`
const sameItem = (a: RoomItem | null, b: RoomItem | null) => a?.kind === b?.kind && a?.index === b?.index

function placementBox(sprite: ReturnType<typeof roomSprites>[number], layers?: ReadonlyMap<number, StageBox>): StageBox {
  const bounds = sprite.kind === 'prop' ? layers?.get(sprite.index) : undefined
  return bounds ? { ...bounds, x: sprite.x + bounds.x, y: sprite.y + bounds.y } : sprite
}

/** Moves the names over the characters apart: up from the character, past other names and past the other characters' pictures. */
function spaceActorLabels(overlay: HTMLDivElement, fitWidth: boolean) {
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
    const shift = fitWidth ? Math.max(bounds.left - rect.left, Math.min(0, bounds.right - rect.right)) : 0
    if (shift || top !== rect.top) label.style.translate = `${shift}px ${top - rect.top}px`
  }
}

function placementName(room: RoomSnapshot, map: RoomPlacement, item: RoomItem) {
  const name = item.kind === 'prop' ? map.props[item.index]?.name
    : (item.kind === 'actor' ? map.actors : item.kind === 'effect' ? map.effects : map.items)?.[item.index]?.asset
  return name ? roomAssetName(room, { kind: item.kind, name }) : ''
}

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

interface RoomReference {
  title?: string
  room: RoomSnapshot
  map: RoomPlacement
  ground: RoomImage
  sprites: ReturnType<typeof roomSprites>
}

function RoomExtent({ map, viewport, children }: {
  map: Pick<MapSettings, 'size' | 'tileSize' | 'view'>; viewport: Point; children?: ReactNode
}) {
  const [width, height] = mapCanvas(map)
  const [w, h] = viewport
  const x = (width - w) / 2, y = (height - h) / 2
  const pad = Math.max(width, height, w, h) * 0.045
  const box = [Math.min(0, x) - pad, Math.min(0, y) - pad, Math.max(width, w) + 2 * pad, Math.max(height, h) + 2 * pad]
  return <svg className="room-extent" viewBox={box.join(' ')} role="img" aria-label={`방 ${width}×${height}px · 게임 화면 ${w}×${h}px`}>
    <polygon points={areaCorners(map, [0, 0, ...map.size]).join(' ')} fill="#37495c" stroke="#8da1b6" vectorEffect="non-scaling-stroke" />
    {children}
    <rect x={x} y={y} width={w} height={h} fill="none" stroke="#82f3cd" strokeWidth="2" vectorEffect="non-scaling-stroke" />
  </svg>
}

function RoomReferencePicture({ room, map, ground, sprites }: RoomReference) {
  const { image, geometry: { origin } } = useMemo(() => roomPreview(ground, sprites), [ground, sprites])
  const { goal } = map
  const goalText = goal?.item ? `${roomAssetName(room, { kind: 'item', name: goal.item })} ${goal.count}개 모아 도착` : goal ? '표시한 곳에 도착' : ''
  const names = roomExitNames(map)
  const doors = map.exits.map((exit, i) => {
    const destinations = exitLinks(exit).map(link => roomExitDestination(room.linkRooms ?? [], link)?.title || link.roomTitle || link.room)
    return `${i + 1} ${names[i]} → ${destinations.join(' / ') || (endsGame(exit) ? '게임 끝' : '연결 안 됨')}`
  })
  const radius = Math.max(...mapCanvas(map), ...room.viewport) / 48
  return <div className="room-reference">
    <RoomExtent map={map} viewport={room.viewport}>
      <foreignObject x={-origin[0]} y={-origin[1]} width={image.width} height={image.height}>
        <RoomBitmap image={image} zoom={1} at={[0, 0]} />
      </foreignObject>
      {goal && <polygon points={areaCorners(map, goal.area).join(' ')} transform={`translate(0 ${-heightCellRise(map, [goal.area[0], goal.area[1]])})`}
        fill="#ffd166" fillOpacity=".45" stroke="#ffd166" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      {map.exits.map(({ id, cell }, i) => {
        const [x, y] = mapCellPosition(map, ...cell)
        return <g key={id} transform={`translate(${x + map.tileSize / 2} ${y + mapTileHeight(map) / 2 - heightCellRise(map, cell)})`}>
          <title>{doors[i]}</title>
          <circle r={radius} fill="#afd3ff" stroke="#132637" vectorEffect="non-scaling-stroke" />
          <text textAnchor="middle" dy=".35em" fontSize={radius} fontWeight="bold" fill="#132637">{i + 1}</text>
        </g>
      })}
    </RoomExtent>
    <p className="room-reference-screen">게임 한 화면 {room.viewport.join('×')}px · 방 가운데 기준</p>
    <p title={goalText}>목표 · {[goalText, taskTitle(map.task)].filter(Boolean).join(' / ') || '없음'}</p>
    <p title={doors.join('\n')}>문 · {doors.join('　') || '없음'}</p>
  </div>
}

export function NewRoomForm({ gameId, source, sourceSize, reference, floorName, perimeterWalls, waitForSource, onCreated, onCancel }: {
  gameId: string; source: string; sourceSize: RoomPlacement['size']; reference?: RoomReference; floorName?: string; perimeterWalls: number; waitForSource: () => Promise<void>
  onCreated: (name: string) => void; onCancel: () => void
}) {
  const [description, setDescription] = useState(reference?.room.settings.description ?? '')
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
  const [size, setSize] = useState<Point>([...sourceSize])
  const next = reference && { view: reference.map.view, tileSize: reference.map.tileSize, size }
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
      const result = await window.wb.makerRoomCreate(gameId, source, name, size, displayName, copyPerimeter && perimeterWalls > 0, description)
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
      <section>
        <h2>원본 방 · {reference?.title || source}</h2>
        {reference && <RoomReferencePicture {...reference} />}
        <p className="caption">목표와 문은 새 방에 복사되지 않습니다.</p>
      </section>
      <section>
        <h2>새 방</h2>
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
        <label className="room-create-description">새 방 설명 <span className="caption">{reference?.room.settings.description ? '원본에서 가져옴 · 수정 가능' : '선택'}</span>
          <textarea aria-label="새 방 설명" rows={3} maxLength={2000} value={description} placeholder="설명 없이 만들어도 됩니다."
            onChange={(event) => setDescription(event.target.value)} />
        </label>
        <div className="room-create-size">
          <RoomSizeGrid size={size} onSize={(next) => setSize(next)} />
          {next && reference && <div><RoomExtent map={next} viewport={reference.room.viewport} />
            <p className="caption">새 방 {mapCanvas(next).join('×')}px</p></div>}
        </div>
        <p className="caption">{floorName ? `새 바닥 · 「${floorName}」 한 가지 지형으로 채움` : '새 바닥 · 걸을 수 있는 지형 필요'}</p>
        <p className="caption">이어받음 지형 종류·재료 · 배치 비움(캐릭터·소품·아이템·출입구)</p>
        <label><input type="checkbox" checked={copyPerimeter && perimeterWalls > 0} disabled={perimeterWalls === 0}
          onChange={(event) => setCopyPerimeter(event.target.checked)} />둘레 벽도 이어받기{perimeterWalls === 0 && <small> · 둘레 벽 없음</small>}</label>
        <div className="room-create-actions">
          <Button type="submit" variant="primary" disabled={!!busy}>새 방 만들기</Button>
          <Button onClick={cancel} disabled={busy === 'creating'}>취소</Button>
        </div>
        {problem && <span role="alert">{problem}</span>}
      </section>
    </form>
  </dialog>
}

export type RoomAssetRequest = { room: string } & ({ tool: 'exit'; tileSize: number } | { tool: 'wall' })

export type InitialRoomTool = RoomAssetRequest['tool'] | 'place' | { background: string }

interface EditorProps {
  gameId: string; name: string; title?: string; tabs?: ReactNode; actions?: ReactNode
  form?: { onCreated: (name: string) => void; onCancel: () => void }
  onBack: () => void
  onNewRoomAsset?: (request: RoomAssetRequest) => void
  backLabel?: string
  initialTool?: InitialRoomTool
  /** `tool`: open that room's editor on this tool (「그 방 열기」 from an exit opens it on 출구). */
  onOpenMaterial?: (name: string, registered?: boolean, tool?: RoomAssetRequest['tool']) => void
  onRoomCreated?: (name: string) => void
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
  const footprints = useMemo(() => roomFootprints(initial.props), [initial.props])
  const { map, setMap, latest, save, saving, failure, history, confirmedPass, givenExitIds, heldExitIds, nextRename, keptPropCount,
    duplicateExits, hasDuplicateExits, checkedEdit, edit, remember, undoOrRedo, confirmPass, settled, waitForSource, adopt, stop,
    replaceRoomPlayer, endAtExit, changingPlayer, playerNote, setPlayerNote, exitLinkNotice, setExitLinkNotice, linkWarning, setLinkWarning,
    wallChange, checkWalls, recovering, unreadableDraft, recover } = useRoomDraft({
    gameId, name, initial, footprints, onRecover, cancelPointerEdit, updatePlacement,
    setNotice: (text) => setNotice(text), setHeightNotice: (text) => setHeightNotice(text),
    isLocked: () => locked, drawing: () => stroke.current?.placement,
    onEdited: (next) => {
      if (exitPreview && !next.exits.some((exit) => exit.id === exitPreview.id)) setExitPreview(undefined)
      edited(next)
      setFeedback('')
      setHeightNotice('')
      setNotice('')
    },
    onStepped: () => {
      setDoodleExit(null)
      setDoodlePass(null)
      setItem(null)
      setGroup([])
      setSelectedCell(null)
      setHoverItem(null)
      setExitIndex(null)
      setExitMode('select')
      setDirectionCell(null)
      setKeyboardCell(null)
      setHover(null)
    },
    onWalls: (walls) => {
      setSnapshot(current => ({ ...current, ...walls }))
      if (!Object.hasOwn(walls.wallSets, wall)) setWall(Object.keys(walls.wallSets).sort()[0] ?? '')
    },
    onArtChanged: () => artChanged()
  })
  const [tool, setTool] = useState<RoomTool>(typeof initialTool === 'object' ? 'picture' : initialTool ?? 'place')
  const [showDoodle, setShowDoodle] = useState(false)
  const [doodleCell, setDoodleCell] = useState<Point | null>(null)
  const doodlePanelId = useId()
  const [excludedDoodleCells, setExcludedDoodleCells] = useState<ReadonlySet<string>>(() => new Set())
  const [doodleExit, setDoodleExit] = useState<Point | null>(null)
  const [doodlePass, setDoodlePass] = useState<Point | null>(null)
  const doodleImport = initial.doodleImport
  const doodleSource = doodleImport && 'snapshot' in doodleImport ? doodleImport : undefined
  const doodleSnapshot = doodleSource?.snapshot
  const doodleProblem = doodleSnapshot ? roomDoodleCoordinateProblem(map, doodleSnapshot)
    : doodleImport && 'reason' in doodleImport ? doodleImport.reason : undefined
  const inspectingDoodle = showDoodle && !!doodleSnapshot && !doodleProblem
  const doodleCells = useMemo(() => inspectingDoodle && doodleSource
    ? roomDoodleImportCells(map, doodleSource.snapshot, footprints, doodleSource) : [], [inspectingDoodle, doodleSource, map, footprints])
  const [repaintOpen, setRepaintOpen] = useState(false)
  const repaint = repaintSource(map)
  const [activePicture, setActivePicture] = useState<string | null>(null)
  const [fitTargets, setFitTargets] = useState<Record<string, MapPicture>>({})
  const [pictureSources, setPictureSources] = useState<Record<string, RoomPictureImage>>(() => initial.pictures ?? {})
  const [pictureError, setPictureError] = useState('')
  const [pictureImporting, setPictureImporting] = useState(false)
  const [cameraPreview, setCameraPreview] = useState(false)
  const [showMotion, setShowMotion] = useState(true)
  const motionClock = useEffectClock()
  const idleClock = useEffectClock()
  const [talkOpen, setTalkOpen] = useState(false)
  // Keep the scrollport and its fitted zoom still through a stroke, even if the window resizes.
  const [heldStage, setHeldStage] = useState<Point | null>(null)
  const paintingGround = !!heldStage && (tool === 'terrain' || tool === 'height')
  const [pictureCamera, setPictureCamera] = useState<Point>(roomOrigin)
  const [walking, setWalking] = useState(false)
  const [measuring, setMeasuring] = useState<RoomPlacement>()
  const [singleLayer, setSingleLayer] = useState(false)
  const [pictureMove, setPictureMove] = useState<MapPicture | null>(null)
  const [pictureSpeeding, setPictureSpeeding] = useState(false)
  const [pictureCard, setPictureCard] = useState<RoomPictureCard | null>(null)
  const [pictureDrop, setPictureDrop] = useState<Point | null>(null)
  const cameraDrag = useRef<{ client: Point; at: Point } | null>(null)
  const pictureDrag = useRef<{ id: string; pointer: number; client: Point; at: Point; previous: string | null } | null>(null)
  const selectedPicture = map.pictures?.find(({ id }) => id === activePicture)
  const fit = selectedPicture && fitTargets[selectedPicture.id]
  const shownPicture = pictureMove?.id === activePicture ? pictureMove : selectedPicture
  const stagePictures = useMemo(() => roomPictureOrder(pictureMove
    ? changeRoomPicture(map.pictures ?? [], pictureMove, singleLayer)
    : map.pictures ?? []), [map.pictures, pictureMove, singleLayer])
  const pictureCards = useRoomPictureCards(gameId, initial, map, tool === 'picture')
  const [choosePlayer, setChoosePlayer] = useState(false)
  const [skipStart, setSkipStart] = useState(false)
  const [terrain, setTerrain] = useState(initial.placement.terrains[0].id)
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
  const validFaces = !faceName || !facesWhy(faceName)
  const faceStep = heightFaceStep(initial.wallSets[faceName], map.tileSize)
  const otherStep = map.version === 3 && faceName && validFaces && faceStep !== map.heightStep ? faceStep : null
  const stageMap = useMemo(() => r ? turnView(map) : flatView && map.version === 3 ? withoutMapHeight(map) : map, [r, turnView, flatView, map])
  const above = stageMap.version === 3 ? stageMap.heightStep * heightRules.maxLevel : 0
  const passage = useMemo(() => map.version === 3 ? heightGrid(map) : null, [map])
  const checked = useMemo(() => withPropBlocks(map, initial.props), [map, initial.props])
  const baseReach = useMemo(() => roomReach(map, passage), [map, passage])
  const reachability = useMemo(() => checked === map ? baseReach
    : roomReach(checked, checked.version === 3 ? heightGrid(checked) : null), [checked, map, baseReach])
  const fire = useMemo(() => blockedCampfire(map, baseReach), [map, baseReach])
  const heightBlockedEntrances = useMemo(() => roomExitHeightBlocks(map), [map])
  const goalBlock = useMemo(() => blockedGoal(map, baseReach, footprints), [map, baseReach, footprints])
  const entryWarnings = useMemo(() => unsafeEntries(map), [map])
  const blockedEntrances = useMemo(() => blockedExits(map, passage, heightBlockedEntrances), [map, passage, heightBlockedEntrances])
  const closedEdges = useMemo(() => passage?.closedEdges() ?? noEdges, [passage])
  const stair = map.version === 3 && directionCell ? map.stairs.find(({ cell }) => cell.join() === directionCell.join()) : undefined
  const directionChoices = stair && map.version === 3 ? stairChoices(map, stair.cell) : []
  const [wallSkipped, setWallSkipped] = useState<string[]>([])
  const [item, setItem] = useState<RoomItem | null>(null)
  const [showChange, setShowChange] = useState(false)
  const pickedState = item?.kind === 'prop' ? (map.props[item.index]?.change ?? map.props[item.index]?.timedChange)?.to : undefined
  useEffect(() => setShowChange(false), [item, tool, pickedState])
  const [hoverItem, setHoverItem] = useState<RoomItem | null>(null)
  /** Two or more props or items picked together with Shift; `item` is empty then. */
  const [group, setGroup] = useState<RoomItem[]>([])
  const groupKeys = useMemo(() => new Set(group.map(pickKey)), [group])
  /** A box pulled with Shift over the items to pick, in board pixels. */
  const [flatStart, setFlatStart] = useState<{ pointer: number; from: Point } | null>(null)
  const [marquee, setMarquee] = useState<{ pointer: number; from: Point; to: Point } | null>(null)
  /** What is chosen of a goal that cannot be saved yet: it needs an item and a place. */
  const [goalDraft, setGoalDraft] = useState<Partial<RoomGoal> | null>(null)
  const [wave, setWave] = useState<number | null>(null)
  const [goalMode, setGoalMode] = useState<'arrival' | 'task'>()
  const taskMode = tool === 'goal' && (goalMode ?? (map.goal && !map.task ? 'arrival' : 'task')) === 'task'
  const warnedTaskDoor = useRef(false)
  function warnTaskDoor() {
    if (warnedTaskDoor.current) return
    warnedTaskDoor.current = true
    setFeedback('목표 문이 있는 방은 이전 버전 앱에서 열 수 없어요.')
  }
  const goalDrag = useRef<{ pointer: number; from: Point; start: Point; to: Point; pulled: boolean } | null>(null)
  /** The place being dragged or typed, before it is let go. */
  const [goalPull, setGoalPull] = useState<RoomGoal['area'] | null>(null)
  /** The planned shapes shown over the room while 「방 위에 겹쳐 보기」 is on. */
  const [planSketch, setPlanSketch] = useState<RoomPlanRect[] | null>(null)
  /** The corner put down with the keyboard. */
  const [goalCorner, setGoalCorner] = useState<Point | null>(null)
  const [selectedCell, setSelectedCell] = useState<Point | null>(null)
  const [cellScope, setCellScope] = useState<CellScope>('cell')
  const [asset, setAsset] = useState<RoomAsset | null>(null)
  useEffect(() => { if (item || asset || selectedCell || tool !== 'place') setGroup([]) }, [item, asset, selectedCell, tool])
  const [target, setTarget] = useState<Point | null>(null)
  const [exitMode, setExitMode] = useState<'select' | 'move' | 'new'>('new')
  const [exitIndex, setExitIndex] = useState<number | null>(null)
  const goalShow = useRoomGoalShow(gameId, tool === 'goal' ? 'goal' : tool === 'exit' ? exitIndex : null)
  const [exitDraft, setExitDraft] = useState({ id: '', frame: '', openFrame: '' })
  /** The rest of the terrain tool: layers, tilesets, what could not be drawn. */
  const [terrainDetail, setTerrainDetail] = useState(false)
  /** The brightness shown while the sun is pulled (I3). */
  const [sunPull, setSunPull] = useState<number | null>(null)
  const [exitDrag, setExitDrag] = useState<{ index: number; cell: Point } | null>(null)
  const [exitPreview, setExitPreview] = useState<RoomExitPreview>()
  const [renaming, setRenaming] = useState(false)
  const [renamed, setRenamed] = useState<string>()
  const [filmOpen, setFilmOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [grid, setGrid] = useState(true)
  const [paths, setPaths] = useState(false)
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
  const [showWallFallbacks, setShowWallFallbacks] = useState(false)
  const [layers, setLayers] = useState(() => defaultRoomLayers(!!initial.placement.passCheck && !initial.registered))
  const passToggled = useRef(false)
  function showPass(visible: boolean) {
    passToggled.current = true
    setLayers((current) => ({ ...current, pass: { visible, opacity: visible ? current.pass.opacity || 100 : current.pass.opacity } }))
  }
  const layerOpacity = (id: keyof typeof layers | 'item' | 'effect') => {
    const layer = layers[id === 'item' || id === 'effect' ? 'actor' : id]
    return layer.visible ? layer.opacity / 100 : 0
  }
  const passOpacity = layerOpacity('pass')
  const groundOpacity = layerOpacity('ground'), outsideOpacity = layerOpacity('outside')
  const lighting = layerOpacity('light'), hatchOpacity = layerOpacity('hatch')
  const addon = usePlayAddon(gameId)
  const ownRoomLoader = compatibility.ownRoomLoader
  const ownSupportsRoom = !!ownRoomLoader && compatibility.maps.includes(map.version)
  const missingLoaderFeature = (feature: RoomLoaderFeature) => ownRoomLoader
    ? !ownSupportsRoom || !ownRoomLoader.features.includes(feature)
    : addon[0] !== null && !addon[0][feature === 'pictures' ? 'roomPictures' : feature]
  const needsPropLayerAddon = missingLoaderFeature('propLayers') && map.props.some(prop => initial.props[prop.name]?.animated)
  const draggingItem = useRef<{
    pointer: number; item: RoomItem; group?: RoomItem[]; start: Point; offset: Point; previousItem: RoomItem | null; previousCell: Point | null
  } | null>(null)
  const stagePointer = useRef<{ clientX: number; clientY: number; canvas: HTMLCanvasElement } | null>(null)
  const [hover, setHover] = useState<Point | null>(null)
  const [keyboardCell, setKeyboardCell] = useState<Point | null>(null)
  const [snap, setSnap] = useState(true)
  const [zoomChoice, setZoomChoice] = useState<ZoomChoice>(() => {
    const saved = Number(localStorage.getItem(zoomKey))
    return zoomLevels.includes(saved) ? saved : 'fit'
  })
  const [keepHeightSpace, setKeepHeightSpace] = useState(tool === 'height' || map.version === 3)
  const [stageSize, setStageSize] = useState<Point>([0, 0])
  const [acknowledgingResize, setAcknowledgingResize] = useState(false)
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [soundListed, setSoundListed] = useState(false)
  const [soundRole, setSoundRole] = useState<RoomSoundRole>('music')
  const pickups = useWorkbenchQuery(wb => wb.pickupEffects(gameId), [gameId], { gameId, scopes: ['characterSettings'] })
  const pickupClock = useEffectClock()
  const [flash, setFlash] = useState<{ id: string; start: number; index: number; at: Point } | null>(null)
  const roomSounds = useRoomSounds(gameId, soundListed && tool === 'place' ? soundRole : null, map)
  // Its 멈추기 is only on the stage of 놓기.
  useEffect(() => { if (tool !== 'place') { for (const state of Object.values(roomSounds)) state.stop(); setSoundListed(false) } }, [tool])
  const [resizingRoom, setResizingRoom] = useState(false)
  const [shortPictures, setShortPictures] = useState<ShortPictures | null>(null)
  const [edgePull, setEdgePull] = useState<EdgePull | null>(null)
  const [focusFooting, setFocusFooting] = useState(false)
  const footingPassSelect = useRef<HTMLButtonElement>(null)
  const footingBrushButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!focusFooting) return
    const target = footingPassSelect.current ?? footingBrushButton.current
    target?.focus()
    setFocusFooting(false)
  }, [focusFooting])
  /** 「연결하기」 from the unlinked-tileset alert: the tileset the link fields should show (count re-shows the same one). */
  const [linkFocus, setLinkFocus] = useState<{ name: string; count: number }>()
  const [notice, setNotice] = useState<string | Extract<TilesetTerrainAdd, { problem: string }>>('')
  const noticeText = typeof notice === 'string' ? notice : notice.problem
  const tilesetReplacement = typeof notice === 'string' ? undefined : notice.replacement
  // A character or item placed just now, told once how to place another of it.
  /** The actor that just stopped ending the game. */
  const [lostEnd, setLostEnd] = useState<number | null>(null)
  const [justPlaced, setJustPlaced] = useState<RoomItem | null>(null)
  useEffect(() => {
    if (justPlaced && (item?.kind !== justPlaced.kind || item.index !== justPlaced.index)) setJustPlaced(null)
  }, [item, justPlaced])
  const [heightNotice, setHeightNotice] = useState('')
  const [feedback, setFeedback] = useState(reloadNotice)
  const stroke = useRef<{
    pointer: number; point: Point | null; screen: Point; placement: RoomPlacement; padTop: number
    from: Point; to: Point; hit: typeof stageHit; snapped: boolean
    wallSkipped: string[]; directionCell: Point | null; heightNotice: string
  } | null>(null)
  const game = useRoomPublish({
    historyPictures: () => [...history.current.undo, ...history.current.redo].flatMap(({ placement }) =>
      placement.pictures?.map(row => row.id) ?? []),
    gameId, name, initial, map, pictureSources, addon: addon[0], save, settled, setNotice, setHeightNotice, onReload, adoptRoom,
    mustAsk: () => hasCodeHandoff || materialChanges.length > 0 || !!footingWarning || !!fire, reopenFailed: stop })
  const { versions, newestVersion, currentVersion, changesSinceVersion, versionPictures, saveVersion, markTried,
    scene, sceneFresh, sceneOpening, sceneOpenError, makingScene, tryInGodot, playStops, setPlayStops,
    published, justPublished, registered, publishing, askPublish, askPublishNow, publish, registrationReview, registrationBackups,
    outsideFloor, outsideSincePublish, addonNote, addonUpdated, startRoom, startNotice, chooseStartRoom, edited, artChanged } = game
  const settings = useMemo(() => ({ ...initial.settings, size: map.size }), [initial.settings, map.size])
  const setData = useMemo(() => map.tilesets.flatMap(({ name, upper, lower }) =>
    initial.tiles[name] ? [{ ...initial.tiles[name], name, upper, lower }] : []), [initial.tiles, map.tilesets])
  const tileDetail = useRoomTileDetail()
  const stageHeights = stageMap.version === 3 ? stageMap.heights : undefined
  const stageStairs = stageMap.version === 3 ? stageMap.stairs : undefined
  const stageSettings = useMemo(() => r ? { ...settings, size: stageMap.size } : settings, [r, settings, stageMap.size])
  const ground = useMemo(() => renderRoomGround(stageSettings, { terrain: stageMap.terrain, terrains: map.terrains, seed: map.seed, pictures: stageMap.pictures,
    passEdits: stageMap.passEdits, walls: stageMap.walls,
    heights: stageHeights, stairs: stageStairs, terrainOrder: map.terrainOrder, exits: stageMap.exits, terrainDetailEdits: stageMap.terrainDetailEdits }, setData, undefined, initial.materials),
    [stageSettings, stageMap.terrain, stageMap.passEdits, stageMap.walls, map.terrains, map.terrainOrder, map.seed, stageMap.pictures, stageHeights, stageStairs, stageMap.exits, stageMap.terrainDetailEdits, setData, initial.materials])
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
  function turnLayersOff() {
    const { terrainOrder: order, ...current } = latest.current
    edit(current, false, () => {
      remember()
      lastLayerOrder.current = order
    })
  }
  const canShuffleGround = setData.some(({ variants }) => variants && [variants.upper, variants.lower]
    .some(({ weights }) => weights.filter((weight) => weight > 0).length > 1))
  const useOriginalGround = map.tilesets.length === 0 && !map.terrains.some(({ material }) => material) && map.terrain === initial.placement.terrain
  const originalGround = useMemo(() => !r && (useOriginalGround || initial.originalGround?.side && !setData.some(({ detail }) => detail))
    ? registeredRoomGround(settings, map,
      initial.originalGround, ground.image) : null,
    [r, settings, useOriginalGround, setData, map.terrain, map.terrains, map.tilesets, map.resizeChanges, map.pictures, map.passEdits, map.walls, map.exits, initial.originalGround, ground.image])
  const colorBlockFloor = map.view === 'quarter' && !originalGround && map.tilesets.length === 0 && !map.terrains.some(({ material }) => material && initial.materials?.[material])
  const background = originalGround ?? ground.image
  const savedHeightColors = map.version === 3 && (map.heightFaceColors ?? initial.heightFaceColors)
  const autoCliff = map.version === 3 && background.smoothCliff && (!savedHeightColors || map.autoHeightColors)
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
  const needsTimedPropsAddon = missingLoaderFeature('timedProps') && map.props.some(p => !p.change && p.timedChange)
  const needsPropLightAddon = missingLoaderFeature('propLight') && map.props.some(prop => (prop.change ?? prop.timedChange)?.light)
  const needsRoomEffectsAddon = !!map.effects?.length && missingLoaderFeature('roomEffects')
  const needsArrivalAddon = missingLoaderFeature('roomArrival') && (map.goal?.item === null || map.goal?.state || map.goal?.effect || map.goal?.hide || map.exits.some(exit => exit.arrival || exit.markerEffect))
  const needsRoomGoalAddon = missingLoaderFeature('roomGoal') && (!!map.goal || !!map.items?.some((item) => item.pickup === false || item.still))
  const needsRoomSoundAddon = missingLoaderFeature('roomSound') && !!(map.ambience || map.pickupSound || map.goal?.collectedSound)
  const needsQuarterFloorAddon = !!background.floor && missingLoaderFeature('quarterFloor')
  const wallReasons = addon[0] ? roomWallAddonMissing(addon[0].wallApis, map, initial.wallSets, initial.props) : []
  /** B4: the game runs older code than the app, whatever this room uses. */
  const oldAddon = !!addon[0]?.installed && addon[0].old.length > 0
  const addonFeatures = [
    ...(tool === 'picture' ? ['pictures' as const] : []),
    ...(needsPropLayerAddon ? ['propLayers' as const] : []),
    ...(needsGroundMotionAddon ? ['groundMotion' as const] : []),
    ...(needsTimedPropsAddon ? ['timedProps' as const] : []),
    ...(needsPropLightAddon ? ['propLight' as const] : []),
    ...(needsRoomEffectsAddon ? ['roomEffects' as const] : []),
    ...(map.waveWaitMs && missingLoaderFeature('waves') ? ['waves' as const] : []),
    ...((map.task || map.actors.some(a => a.spawn?.nextWhenLeft !== undefined)) && missingLoaderFeature('task') ? ['task' as const] : []),
    ...(map.goal?.showMs && missingLoaderFeature('goalTime') ? ['goalTime' as const] : []),
    ...(needsArrivalAddon ? ['roomArrival' as const] : []),
    ...(needsRoomGoalAddon ? ['roomGoal' as const] : []),
    ...(addon[0]?.installed && !addon[0].standinItems && roomItemNames(map).has(STANDIN_ITEM) ? ['standinItems' as const] : []),
    ...(map.actors.some(actor => (isFighter(actor.tag) || actor.tag === 'spawn') && (actor.trailCells || actor.lunge?.turnMs)) ? ['follow' as const] : []),
    ...(map.actors.some(actor => actor.noLaunch && isFighter(actor.tag)) ? ['noLaunch' as const] : []),
    ...(map.view !== 'side' && map.terrains.some((item) => (item.pass ?? 'walk') === 'walk' && item.slip) ? ['slip' as const] : []),
    ...(flattensShadows(map, initial.actors) ? ['flatShadows' as const] : []),
    ...(map.props.some(p => p.standLine) ? ['standLine' as const] : []),
    ...(map.view === 'side' && map.touchPickup ? ['touchPickup' as const] : []),
    ...(map.footShadows && map.shadowLift ? ['shadowLift' as const] : []),
    ...(map.actors.some(actor => actor.idleMotion) ? ['idleBodies' as const] : []),
    ...(roomUsesTalkAfter(map) ? ['talkAfter' as const] : []),
    ...(roomUsesTalkBodies(map) ? ['talkBodies' as const] : []),
    ...(roomUsesBubble(map) ? ['bubbles' as const] : []),
    ...(roomUsesPortrait(map, initial.actors) ? ['portraits' as const] : []),
    ...(needsQuarterFloorAddon ? ['quarterFloor' as const] : []),
    ...(map.music ? ['sounds' as const] : []),
    ...(map.pickupSound?.rising && missingLoaderFeature('threadSound') ? ['threadSound' as const] : []),
    ...(needsRoomSoundAddon ? ['roomSound' as const] : [])
  ]
  const registrationAddonFeatures = addon[0]?.installed && !addon[0].shadowFreeRoom
    ? [...addonFeatures, 'shadowFreeRoom' as const] : addonFeatures
  const addonWarnings = [
    !!ownRoomLoader && tool === 'picture' && missingLoaderFeature('pictures') && '게임의 방 로더가 방 그림을 지원하는지 확인할 수 없습니다.',
    needsPropLayerAddon && 'Godot에서는 지금 정지 그림',
    needsGroundMotionAddon && '게임에서는 지금 멈춘 물(Godot에서 해 보기에서는 움직임)',
    needsTimedPropsAddon && (ownRoomLoader ? '게임의 방 로더가 시간에 따른 소품 변화를 지원하는지 확인할 수 없습니다.' : '시간에 따라 소품이 바뀌려면 애드온을 올려 주세요'),
    needsPropLightAddon && (ownRoomLoader ? '게임의 방 로더가 소품의 빛 전환을 지원하는지 확인할 수 없습니다.' : '소품이 바뀔 때 빛을 켜거나 끄려면 애드온을 올려 주세요'),
    needsRoomEffectsAddon && (ownRoomLoader ? '게임의 방 로더가 이펙트를 지원하는지 확인할 수 없습니다.' : '게임에서 방 이펙트가 보이지 않음'),
    needsArrivalAddon && (ownRoomLoader ? '게임의 방 로더가 도착 연출을 지원하는지 확인할 수 없습니다.' : '게임에서 도착 목표와 연출을 쓰려면 애드온을 올려 주세요'),
    needsRoomGoalAddon && (ownRoomLoader ? '게임의 방 로더가 방 목표와 장식 아이템을 지원하는지 확인할 수 없습니다.' : '게임에서는 지금 방 목표가 없고 장식 아이템도 주워짐'),
    map.pickupSound?.rising && missingLoaderFeature('threadSound') && (ownRoomLoader ? '게임의 방 로더가 줍는 소리 음 높이기를 지원하는지 확인할 수 없습니다.' : '게임에서는 지금 줍는 소리의 음이 올라가지 않음'),
    needsRoomSoundAddon && (ownRoomLoader ? '게임의 방 로더가 환경음과 아이템 소리를 지원하는지 확인할 수 없습니다.' : '게임에서는 지금 환경음과 아이템 소리가 나지 않음'),
    needsQuarterFloorAddon && '현재 방 로더에서는 높은 바닥의 옆면과 벽 밑단이 편집 화면과 다르게 보여요.'
  ].filter((warning) => typeof warning === 'string')
  const newRoom = form ?? (creatingRoom && onRoomCreated ? { onCreated: onRoomCreated, onCancel: () => setCreatingRoom(false) } : null)
  const newRoomFloor = newRoom ? baseWalkTerrain(map.terrain, map.terrains) : undefined
  const newRoomFloorName = newRoomFloor && mapTerrainName(newRoomFloor, map.terrains.indexOf(newRoomFloor))
  const showAddonUpdate = !!addon[0]?.interrupted ||
    (!ownRoomLoader && !registrationReview?.addonOutdated && (oldAddon || map.view === 'quarter' || addonFeatures.length > 0 || wallReasons.length > 0))
  const tileNames = [...new Set([...Object.keys(initial.tiles), ...map.tilesets.map((link) => link.name), ...(map.unusedTilesets ?? [])])]
  const editablePlacements = tool === 'place' || tool === 'exit' || tool === 'picture' || tool === 'goal'
  const showOriginal = !r && !editablePlacements && tool !== 'wall' && !map.pictures?.length && map.version !== 3 && useOriginalGround && !!initial.originalPreview &&
    sameHiddenTerrains(initial.placement.terrains, map.terrains) &&
    initial.originalPreviewMatchesPlacement && map.walls === initial.placement.walls && map.wallPieces === initial.placement.wallPieces &&
    map.props === initial.placement.props && map.actors.length === 0 && !map.items?.length && !map.effects?.length && map.exits.length === 0 &&
    // The registered picture is baked, so lighting and layered props need the live stage.
    (map.brightness ?? 100) === 100 && !map.props.some(({ name }) => initial.props[name]?.light || initial.props[name]?.layers)
  const wallSprites = useMemo(() => roomWallSprites({ ...stageSettings, version: stageMap.version, walls: stageMap.walls, wallPieces: stageMap.wallPieces,
    terrains: map.terrains, terrain: stageMap.terrain, lowFrontWalls: map.lowFrontWalls }, initial.wallSets, background.floor),
    [stageSettings, initial.wallSets, stageMap.version, stageMap.walls, stageMap.wallPieces, stageMap.terrain, map.terrains, map.lowFrontWalls, background.floor])
  const { fallbacks: wallFallbacks, unfit, unclosed, mixed: mixedWalls } = useMemo(() => roomWallStatus({ view: map.view, size: map.size, walls: map.walls,
    wallPieces: map.wallPieces, exits: map.exits, wallSets: map.wallSets }, initial.wallSets, r), [initial.wallSets, map.view, map.size, map.walls, map.wallPieces, map.exits, map.wallSets, r])
  const registeredFrames = useMemo(() => registeredExitFrameProps(initial.props), [initial.props])
  const frameSetCount = useMemo(() => new Set(Object.values(registeredFrames).map(({ exitSet }) => exitSet)).size, [registeredFrames])
  const registeredPlayer = useMemo(() => {
    const players = Object.keys(initial.actors).filter((asset) => !initial.actors[asset].standin && initial.actors[asset].role === 'player')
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
  const sprites = useMemo(() => roomSprites(stageMap, initial.props, initial.actors, preview, wallSprites, initial.items, initial.effects),
    [initial.props, initial.actors, initial.items, initial.effects, stageMap, preview, wallSprites])
  // Read while rendering (holderAt), so both stand above it.
  const boardRef = useRef<HTMLDivElement>(null)
  const layeredBounds = useMemo(() => new Map(sprites.flatMap(({ kind, prop, index, width, height }) => kind === 'prop' && prop.layers
    ? [[index, roomLayeredPropBounds(prop.layers, width, height, prop.image)] as const] : [])), [sprites])
  const passOptions: MapPass[] = settings.view === 'side' ? ['walk', 'block', 'platform'] : ['walk', 'block']
  /** Cells (the brush and one picked cell) can also be hazards; a whole terrain cannot. */
  const cellPassOptions: MapPass[] = [...passOptions, 'hazard']
  const [exitsToKeep, setExitsToKeep] = useState<Record<string, string>>({})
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

  // Keep the bottom edge and any hand adjustment. Extra sky is copied from the room, even if aixel has since sent another edition.
  function fitBackground(next: RoomPlacement, apply: (value: RoomPlacement) => void) {
    const before = latest.current
    if (!next.pictures?.some(row => row.background)) return apply(next)
    const oldY = bottomCamera(mapCanvas(before)[1], initial.viewport[1])
    const newY = bottomCamera(mapCanvas(next)[1], initial.viewport[1])
    const skies = new Set<string>()
    const additions: { row: MapPicture; extra: number }[] = []
    const pictures = next.pictures.map((row): MapPicture => {
      const old = before.pictures?.find(p => p.id === row.id)
      if (!row.background || !old) return row
      const shift = Math.round((row.parallax ?? 1) * newY) - Math.round((old.parallax ?? 1) * oldY)
      const at: Point = [row.at[0], old.at[1] + shift]
      const sky = !skies.has(row.background.assetId)
      skies.add(row.background.assetId)
      const fitted = { ...row, at }
      if (sky && newY >= 0 && at[1] > 0 && !row.crop && !row.resolution) additions.push({ row: fitted, extra: at[1] })
      return fitted
    })
    if (!additions.length) return apply({ ...next, pictures })
    setPictureImporting(true)
    void Promise.all(additions.map(async ({ row, extra }) => {
      const result = await window.wb.makerRoomImportPicture(gameId, name, { sky: row.id, extra, origin: row.background! })
      if (!result?.ok) throw new Error(result?.message ?? '하늘을 늘리지 못했습니다.')
      const oldId = row.id
      row.id = result.picture.id
      row.file = result.picture.file
      row.at = [row.at[0], row.at[1] - extra]
      return { oldId, result }
    })).then(changes => {
      if (before !== latest.current) throw new Error('하늘을 늘리는 동안 방이 바뀌었습니다. 변경을 다시 시도하세요.')
      setPictureSources(current => ({ ...current, ...Object.fromEntries(changes.map(({ result }) => [result.picture.id, result.image])) }))
      apply({ ...next, pictures })
      setActivePicture(id => changes.find(change => change.oldId === id)?.result.picture.id ?? id)
    }).catch(error => setNotice(errorText(error))).finally(() => setPictureImporting(false))
  }

  function openRoomResize() {
    setMoreOpen(false)
    setHeightNotice('')
    setResizingRoom(true)
  }

  function changeRoomSize(placement: RoomPlacement, propsKept: number) {
    if (placement.pictures?.some(row => row.background)) {
      fitBackground(placement, fitted => { if (applySize(fitted, propsKept)) setEdgePull(null) })
      return true
    }
    return applySize(placement, propsKept)
  }

  function applySize(placement: RoomPlacement, propsKept: number) {
    const before = latest.current
    const changed = edit(placement, false, () => {
      if (!latest.current.passCheck) confirmedPass.current = latest.current.pass
      remember()
      setItem(null)
      setGroup([])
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
    if (changed) setShortPictures(endingPictures(before, latest.current, pictureSources))
    return changed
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

  function fillFloor() {
    const cells: Point[] = []
    latest.current.terrain.forEach((row, y) => row.forEach((id, x) => {
      if (id !== terrain) cells.push([x, y])
    }))
    if (cells.length) paint(cells)
  }

  function paint(cells: Point[]) {
    const active = stroke.current
    const current = active?.placement ?? latest.current
    let next: RoomPlacement
    if (tool === 'height') {
      const height = paintHeight(current, cells, heightBrush, { faceName, validFaces, wallSets: initial.wallSets, heightFaceColors: initial.heightFaceColors })
      if (!height) return
      if ('problem' in height) return setHeightNotice(height.problem)
      setDirectionCell(height.choiceCell)
      if (!height.next) return
      next = height.next
    } else if (tool === 'terrain') {
      next = paintRoomTerrain(current, cells, terrain)
      if (next === current) return
    } else if (tool === 'wall') {
      // A top-down room has one wall brush; its keys never carry `:low`.
      const key = wallBrush === 'erase' ? null
        : wallBrush === 'low' && current.view === 'quarter' && !isQuarterBoxSet(initial.wallSets[wall]) ? `${wall}:low` : wall
      const skipped = new Set<string>()
      next = paintRoomWalls(current, cells, key, initial.wallSets, wallOccupancy(current, skipped, initial, footprints))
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

  function setRoomSound(role: RoomSoundRole, sound: RoomPlacement[RoomSoundRole]): boolean {
    const next = { ...latest.current }
    if (sound) next[role] = sound
    else delete next[role]
    return updatePlacement(next)
  }
  function putSound(id: string): void {
    const state = roomSounds[soundRole], sound = newRoomSound(soundRole, id, latest.current[soundRole])
    if (!setRoomSound(soundRole, sound)) return
    if (state.playing !== null) state.play(id, sound.volume)
    setFeedback(`이 방의 ${roomSoundRoles[soundRole].to} 정했습니다 · ${state.sounds.find((entry) => entry.id === id)?.sound?.name ?? id}`)
  }

  /** Walls and pieces after an edit, with the door frames of exits whose wall side changed. */
  function resolveWalls(next: RoomPlacement, current: RoomPlacement): RoomPlacement {
    const resolved = resolveRoomWalls(next, initial.wallSets, current)
    const framed = reframeExits(resolved, current, registeredFrames, initial.wallSets)
    return framed === resolved ? resolved : resolveRoomWalls(framed, initial.wallSets, current)
  }

  /** An enemy put in a line or given another role no longer ends the game: said beside it. */
  function updateActors(edited: RoomPlacement): void {
    const next = faceProps(latest.current, edited, initial.props)
    if (!next) {
      setNotice('뒤집으면 소품이 방 밖으로 나갑니다. 안쪽으로 옮긴 뒤 뒤집으세요.')
      return
    }
    const index = item?.kind === 'actor' ? item.index : -1
    const lost = !!latest.current.actors[index]?.end && next.actors[index]?.tag !== latest.current.actors[index].tag && !next.actors[index]?.end
    if (updatePlacement(next) && lost) setLostEnd(index)
  }

  function changePicture(picture: MapPicture) {
    const current = latest.current
    const next = { ...current, pictures: changeRoomPicture(current.pictures ?? [], picture, singleLayer) }
    if (picture.background && picture.parallax !== current.pictures?.find(row => row.id === picture.id)?.parallax) {
      fitBackground(next, updatePlacement)
      return
    }
    updatePlacement(next)
  }

  function removePicture() {
    const { pictures, ...room } = latest.current
    const asset = singleLayer ? undefined : selectedPicture?.background?.assetId
    const remaining = pictures?.filter(row => asset ? row.background?.assetId !== asset : row.id !== activePicture) ?? []
    updatePlacement(remaining.length ? { ...room, pictures: remaining } : room)
    setActivePicture(null)
  }

  async function addPicture(from?: RoomPictureFrom, dropped?: Point, replaceId?: string) {
    setPictureError('')
    setPictureImporting(true)
    try {
      const sky = typeof from === 'object' && 'background' in from
        ? latest.current.pictures?.find(row => row.background?.assetId === from.background) : undefined
      const source = typeof from === 'object' && 'background' in from ? {
        ...from, screenHeight: initial.viewport[1], roomHeight: height,
        skySpeed: sky ? sky.parallax ?? 1 : undefined
      } : from
      const result = await window.wb.makerRoomImportPicture(gameId, name, source)
      if (!result) return
      if (!result.ok) {
        setPictureError(result.message)
        return
      }
      const current = latest.current
      const added = result.layers ?? [result]
      const images = { ...pictureSources, ...Object.fromEntries(added.map(row => [row.picture.id, row.image])) }
      const before = current.pictures ?? []
      let pictures: MapPicture[]
      if (replaceId) {
        const previous = pictureSources[replaceId]
        pictures = replaceSingleBackground(before, replaceId, result.picture, result.image.image, previous?.chooseBackground)
        const replaced = pictures.find(row => row.id === result.picture.id)!
        const oldBox = previous && roomPictureRect(replaced, previous.image, roomOrigin)
        const newBox = roomPictureRect(replaced, result.image.image, roomOrigin)
        if (oldBox && (oldBox.width !== newBox.width || oldBox.height !== newBox.height)) {
          const size = result.image.image
          const target = result.picture.resolution ? result.picture :
            resizePicture(result.picture, size, Math.min(width, size.width * height / size.height))
          setFitTargets(targets => ({ ...targets, [replaced.id]: target }))
        }
      } else if (result.layers) {
        const heights = Object.fromEntries(Object.entries(images).map(([id, source]) => [id, source.image.height]))
        pictures = placeBackground(before, added.map(row => row.picture), heights)
        setSingleLayer(false)
      } else {
        const box = roomPictureRect(result.picture, result.image.image, roomOrigin)
        const picture = dropped ? { ...result.picture, at: dropPicture(dropped, [box.width, box.height], [width, height]) } : result.picture
        pictures = [...before, picture]
      }
      setPictureSources(images)
      if (updatePlacement({ ...current, pictures })) {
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
    setHeldStage(stageSize)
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
    setHeldStage(null)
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
    if (tag === 'player' || tag === 'spawn' || initial.actors[asset]?.standin) return null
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
    const { selected, next } = added(latest.current, asset, at, cell, snap, initial, footprints)
    if (!updatePlacement(next)) return
    setItem(selected)
    setSelectedCell(null)
    // Show the picked bar even when a second copy of a hero was placed as a conversation partner.
    if (asset.kind === 'effect' || asset.kind === 'actor' && initial.actors[asset.name]?.role === 'player') setAsset(null)
    setJustPlaced(asset.kind === 'prop' ? null : selected)
    setTarget(null)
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
      const movable = kind === 'actor' || kind === 'prop' || kind === 'item' || kind === 'effect'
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
      setFeedback(`통행 초안 ${cells.length}칸 적용`)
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
      startPanning(event, aligning ? undefined : () => setActivePicture(null))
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
    if (tool === 'goal') {
      if (!cell || (taskMode && (map.task || goalMode))) return
      if (taskMode) setGoalMode('arrival')
      goalDrag.current = { pointer: event.pointerId, from: cell, start: at, to: cell, pulled: false }
      setGoalCorner(null)
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    if (tool === 'place') {
      if (asset) {
        if (canTile && cell) {
          setFlatStart({ pointer: event.pointerId, from: cell })
          event.currentTarget.setPointerCapture(event.pointerId)
          setTarget(at)
          return
        }
        dropAsset(at)
        return
      }
      const hit = placementAt(at)
      if (event.shiftKey) {
        if (hit) togglePicked(hit)
        else {
          setMarquee({ pointer: event.pointerId, from: at, to: at })
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        return
      }
      if (group.length && !hit) {
        startPanning(event, () => setGroup([]))
        return
      }
      if (!hit) startPanning(event, () => selectAt(null, cell ?? null))
      else {
        const together = groupKeys.has(pickKey(hit))
        if (!together) selectAt(hit, cell ?? null)
        const sprite = sprites.find((entry) => entry.kind === hit.kind && entry.index === hit.index)!
        draggingItem.current = {
          pointer: event.pointerId, item: hit, group: together ? group : undefined, start: at,
          offset: [sprite.screenAt[0] - at[0], sprite.screenAt[1] - at[1]], previousItem: item, previousCell: selectedCell
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      return
    }
    if (!cell) return
    event.currentTarget.setPointerCapture(event.pointerId)
    if (tool === 'wall') setWallSkipped([])
    setHeldStage(stageSize)
    stroke.current = { pointer: event.pointerId, point: cell, screen: at, placement: latest.current,
      from: cell, to: cell, hit: stageHit, snapped: event.shiftKey,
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
    const hit = at && (canInspectPlacement || paths) && !draggingItem.current ? placementAt(at, canInspectPlacement ? undefined : 'actor') : null
    setHoverItem((current) => sameItem(current, hit) ? current : hit)
    return point
  }

  function refreshPlacementHover() {
    const pointer = stagePointer.current
    if (!pointer || !canInspectPlacement || draggingItem.current) return
    const onCanvas = document.elementFromPoint(pointer.clientX, pointer.clientY) === pointer.canvas
    updatePointerHover(onCanvas ? mapPoint(pointer) : null)
  }

  /** Replace the whole preview when the line shortens, changes axis or starts partway through a free stroke. */
  function snapStroke(active: NonNullable<typeof stroke.current>) {
    active.snapped = true
    active.placement = latest.current
    setMap(active.placement)
    if (tool === 'wall') setWallSkipped([])
    if (tool === 'height') {
      setDirectionCell(active.directionCell)
      setHeightNotice(active.heightNotice)
    }
    paint(mapLine(active.from, active.to))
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
    if (marquee?.pointer === event.pointerId) {
      setMarquee({ ...marquee, to: at })
      return
    }
    const pull = goalDrag.current
    if (pull?.pointer === event.pointerId) {
      if (point) pull.to = point
      // A press that slips a little on an item is still a press.
      pull.pulled ||= pull.to.join() !== pull.from.join() || Math.hypot(at[0] - pull.start[0], at[1] - pull.start[1]) * zoom >= 8
      setGoalPull(pull.pulled ? goalArea(pull.from, pull.to) : null)
      return
    }
    if (tool === 'place' && (asset || draggingItem.current)) {
      setTarget(point || (draggingItem.current && stageMap.version === 3) ? at : null)
    }
    const active = stroke.current
    if (!active || active.pointer !== event.pointerId || editablePlacements || locked) return
    // Raising or erasing a step moves its hit surface. Aim on the board as it was at pointer-down.
    const aim = tool === 'height' ? active.hit(at)?.cell : point
    if (aim) {
      const [x, y] = active.from
      const dx = Math.abs(aim[0] - x), dy = Math.abs(aim[1] - y)
      // A horizontal drag in quarter view is a tie. Keep the previous axis.
      const across = dx === dy ? active.to[1] === y : dx > dy
      const to: Point = across ? [aim[0], y] : [x, aim[1]]
      const changed = active.to[0] !== to[0] || active.to[1] !== to[1]
      active.to = to
      if (event.shiftKey && (changed || !active.snapped)) snapStroke(active)
    }
    if (event.shiftKey) {
      active.point = point
      active.screen = at
      return
    }
    active.snapped = false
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
  const dragView = { r, raised: stageMap.version === 3, snap, footprints, art: initial.props, stageHit }

  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (turning.current?.pointer === event.pointerId) {
      turning.current = null
      return
    }
    if (flatStart?.pointer === event.pointerId) {
      setFlatStart(null)
      setTarget(null)
      if (event.type !== 'pointerup' || locked || !asset || !canTile) return
      const at = mapPoint(event), cell = stageHit(at)?.cell
      if (!cell) return
      if (flatStart.from.join() === cell.join()) return dropAsset(at)
      const current = latest.current
      const next = flatRectangle(current, asset.name, initial.props[asset.name], flatStart.from, cell)
      if (!next) return setNotice('방에 놓을 수 있는 소품은 1024개까지입니다. 범위를 줄여 주세요.')
      const placed = next.props.slice(current.props.length).map((_, i) => ({ kind: 'prop' as const, index: current.props.length + i }))
      if (!placed.length || !updatePlacement(next)) return
      setAsset(null)
      pickItems(placed)
      return
    }
    if (marquee?.pointer === event.pointerId) {
      setMarquee(null)
      if (event.type === 'pointerup' && !locked) pickInBox(marquee.from, mapPoint(event))
      return
    }
    const pull = goalDrag.current
    if (pull?.pointer === event.pointerId) {
      goalDrag.current = null
      setGoalPull(null)
      if (event.type !== 'pointerup' || locked) return
      if (pull.pulled) changeGoal({ area: goalArea(pull.from, pull.to) })
      else pickForGoal(placementAt(pull.start))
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
      setHeldStage(null)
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
      if (!movedEnough && drag.group) selectAt(drag.item, null)
      const pickup = movedEnough && !drag.group && drag.item.kind === 'item' ? latest.current.items?.[drag.item.index] : undefined
      const holder = pickup ? holderAt(at) : null
      if (pickup && holder !== null && putInHolder(holder, pickup, drag.item.index)) return
      const comer = movedEnough && drag.item.kind === 'actor' ? latest.current.actors[drag.item.index] : undefined
      const line = comer ? spawnAt(at, comer.asset, drag.item.index) : null
      if (comer && line !== null && putInSpawn(line, comer.asset, drag.item.index)) return
      if (movedEnough && (stageMap.version === 3 || stageHit(at)) && updatePlacement(dragged(latest.current, at, drag, dragView))) return
    }
    refreshPlacementHover()
  }
  function cancelPointerEdit() {
    const active = stroke.current
    const picture = pictureDrag.current
    const drag = draggingItem.current
    setFlatStart(null)
    const pulling = !!flatStart || !!goalDrag.current || !!marquee || !!goalCorner
    goalDrag.current = null
    setGoalPull(null)
    setGoalCorner(null)
    setMarquee(null)
    stroke.current = null
    setStrokeTurn(null)
    pictureDrag.current = null
    draggingItem.current = null
    setTarget(null)
    setHeldStage(null)
    if (active) {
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
    return !!(active || picture || drag || detail || pulling || edgePull || shortPictures?.map === map)
  }
  function chooseTool(next: RoomTool) {
    setWave(null)
    setMeasuring(undefined)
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
    if (next === 'height') setKeepHeightSpace(true)
    if (next !== 'picture') setCameraPreview(false)
    if (next === 'exit' && next !== tool) setExitMode(exitIndex === null ? 'new' : 'select')
    setAsset(null)
    setTarget(null)
    if (next === 'pass' && !passToggled.current) setLayers((current) =>
      current.pass.visible ? current : { ...current, pass: { ...current.pass, visible: true } })
  }
  const picked = group.length ? group : item?.kind === 'item' || item?.kind === 'prop' ? [item] : []
  function togglePicked(hit: RoomItem) {
    if (hit.kind !== 'item' && hit.kind !== 'prop') {
      setNotice('소품과 아이템만 함께 고를 수 있습니다')
      return
    }
    const rest = picked.filter(entry => !sameItem(entry, hit))
    pickItems(rest.length < picked.length ? rest : [...picked, hit])
  }
  function pickItems(entries: RoomItem[]) {
    setSelectedCell(null)
    setItem(entries.length === 1 ? entries[0] : null)
    setGroup(entries.length > 1 ? entries : [])
  }
  function pickInBox(from: Point, to: Point) {
    const [left, top, right, bottom] = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1])]
    const touched = sprites.flatMap(({ kind, index, x, y, width, height }) =>
      (kind === 'item' || kind === 'prop') && layerOpacity(kind) && x < right && x + width > left && y < bottom && y + height > top
        ? [{ kind, index }] : [])
    if (touched.length) pickItems([...new Map([...picked, ...touched].map(entry => [pickKey(entry), entry])).values()])
  }
  function removeGroup() {
    const next = group.some(entry => entry.kind === 'prop') ? pinPropOrders(map) : map
    if (updatePlacement({ ...next, props: next.props.filter((_, index) => !groupKeys.has(`prop:${index}`)),
      items: map.items?.filter((_, index) => !groupKeys.has(`item:${index}`)) })) {
      setGroup([])
      setHoverItem(null)
    }
  }

  function changeGoal(patch: Partial<RoomGoal>) {
    const current = latest.current
    if (goalShow.showing) goalShow.stop()
    const next = { ...(current.goal ?? goalDraft), ...patch }
    // The first item picked asks for all of them there are.
    if (next.item === null) {
      next.count = 0
      delete next.collectedSound
    }
    if (next.item && !next.count) next.count = Math.max(1, goalItemCount(current, next.item))
    const { item, count, area } = next
    if (item === undefined || count === undefined || area === undefined) {
      setGoalDraft(next)
      return
    }
    if (updatePlacement(withRoomGoal(current, { ...next, item, count, area }))) setGoalDraft(null)
  }
  function removeGoal() {
    goalShow.stop()
    setGoalDraft(null)
    const { goal, ...rest } = latest.current
    if (goal) updatePlacement(rest)
  }
  /** An item pressed on the stage is what to gather; a prop is what moves when it is done. */
  function pickForGoal(hit: RoomItem | null) {
    if (hit?.kind === 'item') {
      const picked = latest.current.items?.[hit.index]
      if (!picked) return
      if (picked.role === 'key') setNotice('열쇠는 모을 아이템으로 셀 수 없습니다')
      else if (!canGather(picked)) setNotice('장식으로 놓은 아이템은 주울 수 없습니다')
      else changeGoal({ item: picked.asset })
      return
    }
    if (hit?.kind !== 'prop') return
    const prop = latest.current.props[hit.index]
    if (!prop) return
    const source = initial.props[prop.name]
    if (!source?.goalMotion && !source?.states?.length) {
      setNotice(`「${placementName(initial, latest.current, hit)}」에는 재생할 동작이 없습니다 · 바뀐 그림이나 동작이 있는 소품을 골라 주세요`)
      return
    }
    const order = prop.order ?? hit.index
    changeGoal({ prop: order, state: source.goalMotion ? undefined : source.states?.[0],
      hideMs: source.goalMotion && goal?.prop === order ? goal.hideMs : undefined })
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
      if (actor.tag === 'player') actor.tag = ''
      if (updatePlacement({ ...map, actors: [...map.actors, { ...actor, order }] })) {
        setItem({ ...item, index: map.actors.length })
      }
    } else if (item.kind === 'effect') {
      const effects = map.effects ?? []
      if (updatePlacement({ ...map, effects: [...effects, { ...effects[item.index], order }] })) setItem({ ...item, index: effects.length })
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
      : item.kind === 'effect' ? { ...map, effects: map.effects?.filter((_, i) => i !== item.index) }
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
      if (aligning) setMeasuring(undefined)
      else if (tool === 'picture') setActivePicture(null)
      if (tool === 'place' && asset) {
        // The last one placed stays picked, to be adjusted.
        setAsset(null)
        setTarget(null)
      } else if (tool === 'place') {
        setItem(null)
        setGroup([])
        setSelectedCell(null)
      }
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (tool === 'place' && group.length) removeGroup()
      else if (tool === 'place' && item) remove()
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
    if (event.key === 'Shift' && stroke.current && !stroke.current.snapped && !locked) snapStroke(stroke.current)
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
        else if (tool === 'place' || tool === 'goal') {
          const [left, top] = mapCellPosition(settings, x, y)
          const at: Point = [left + settings.tileSize / 2, top + mapTileHeight(settings) / 2]
          // Review 4: the sprites are on the (maybe turned) board, so look where the board shows the cell.
          const [vx, vy] = viewCell([x, y])
          const [viewLeft, viewTop] = mapCellPosition(stageSettings, vx, vy)
          const shown: Point = [viewLeft + stageSettings.tileSize / 2, viewTop + mapTileHeight(stageSettings) / 2 - heightCellRise(stageMap, [vx, vy])]
          if (tool === 'goal') {
            if (taskMode && (map.task || goalMode)) return
            if (taskMode) setGoalMode('arrival')
            const hit = goalCorner ? null : placementAt(shown)
            if (hit && hit.kind !== 'actor') pickForGoal(hit)
            else if (goalCorner) {
              changeGoal({ area: goalArea(goalCorner, [x, y]) })
              setGoalCorner(null)
            } else setGoalCorner([x, y])
          } else if (asset) placeInCell(at, [x, y])
          else if (event.shiftKey && placementAt(shown)) togglePicked(placementAt(shown)!)
          else selectAt(placementAt(shown), [x, y])
        } else paint([[x, y]])
        return
      }
      default: return
    }
    event.preventDefault()
    setKeyboardCell(next)
  }

  async function acknowledgeResize(id: string) {
    setAcknowledgingResize(true)
    try {
      const resizeHistory = await window.wb.makerRoomAcknowledgeResize(gameId, name, id)
      setSnapshot((current) => ({ ...current, resizeHistory }))
    } catch (error) { setNotice(errorText(error)) }
    finally { setAcknowledgingResize(false) }
  }

  /** The room as it was put into the game, read again: the editor goes on from it. */
  function adoptRoom(room: RoomSnapshot) {
    adopt(room, () => {
      chooseTool('place')
      setItem(null)
      setGroup([])
      setExitIndex(null)
      setExitMode('new')
      setKeyboardCell(null)
      setHover(null)
      setTerrain(room.placement.terrains[0].id)
    })
    if (!Object.hasOwn(room.wallSets, wall)) {
      const available = Object.keys(room.wallSets).sort()[0] ?? ''
      setWall(available)
      setWallBrush(available ? 'high' : 'erase')
    }
    setSnapshot(room)
  }

  const gameState = published ? '게임에 넣음' : registered ? '게임에 넣은 것과 다름' : '게임에 넣기 전'
  const cursor = stroke.current?.snapped ? stroke.current.to : keyboardCell ?? hover
  const hoverTerrain = cursor && map.terrains.findIndex((entry) => entry.id === map.terrain[cursor[1]][cursor[0]])
  const hoverPass = cursor && map.pass[cursor[1]][cursor[0]] as keyof typeof passMarks | null
  const drafts = [...new Set([...(failure?.draft ? [failure.draft] : []), ...initial.drafts])]
  const recovery = initial.recovery
  const [width, height] = ground.image.width > 0 ? [ground.image.width, ground.image.height] : mapCanvas(settings)
  const singleScreen = roomFitsScreen(map, initial.viewport)
  useEffect(() => {
    if (!walking) return
    if (tool !== 'picture' || !cameraPreview) {
      setWalking(false)
      return
    }
    if (singleScreen) {
      setPictureCamera([bottomCamera(width, initial.viewport[0]), bottomCamera(height, initial.viewport[1])])
      setWalking(false)
      return
    }
    const start = performance.now()
    const dx = width - initial.viewport[0], dy = height - initial.viewport[1]
    let frame = requestAnimationFrame(walk)
    function walk(now: number) {
      const progress = Math.min(1, Math.max(0, (now - start) / 5000))
      setPictureCamera([Math.round(dx < 0 ? dx / 2 : dx * progress), Math.round(dy < 0 ? dy / 2 : dy)])
      if (progress === 1) return setWalking(false)
      frame = requestAnimationFrame(walk)
    }
    return () => cancelAnimationFrame(frame)
  }, [walking, tool, cameraPreview, singleScreen, width, height, initial.viewport])
  const grouped = map.pictures?.find(row => row.background && row.background.assetId === selectedPicture?.background?.assetId) ??
    map.pictures?.find(row => row.background)
  const showDepth = tool === 'picture' && !!grouped
  const groupId = grouped?.background?.assetId
  const backs = groupId ? map.pictures?.filter(row => row.background?.assetId === groupId && row.layer === 'back') ?? [] : []
  const floorPicture = singleLayer || (selectedPicture && !selectedPicture.background) || !grouped
    ? selectedPicture : backs.find(row => row.background?.layer === 'land') ?? backs.find(row => (row.parallax ?? 1) === 1)
  const floorY = useMemo(() => tool === 'picture' && map.view === 'side' ? floorHeight(map) : undefined, [map, tool])
  const aligning = measuring === map && floorY !== undefined && !!floorPicture && !cameraPreview && !locked
  const bodyHeight = initial.characterReferenceHeight ?? map.tileSize * 2
  const warnings = useMemo(() => showDepth
    ? backgroundWarnings(map, pictureSources, initial.viewport, bodyHeight)
    : { hidden: [], covered: [] }, [showDepth, map, pictureSources, initial.viewport, bodyHeight])
  // Reserve the full brush range before the first raised cell. At a fixed zoom even switching tools must keep the origin.
  const reserve = map.view === 'quarter' && (keepHeightSpace || zoomChoice !== 'fit')
  // Erasing the last level can switch from the saved step to a different wall set's step.
  const brushStep = useMemo(() => Math.max(map.tileSize / 2, initial.placement.version === 3 ? initial.placement.heightStep : 0,
    ...Object.values(initial.wallSets).map(set => heightFacesWhy(set, map.tileSize) ? 0 : heightFaceStep(set, map.tileSize))),
  [map.tileSize, initial.placement, initial.wallSets])
  const rise = reserve ? brushStep * heightRules.maxLevel : above
  const zoom = cameraPreview && showDepth && zoomChoice === 'fit'
    ? fittingZoom(initial.viewport, 0, stageSize)
    : zoomChoice === 'fit' ? fittingZoom([width, height], Math.max(rise, tallestWall), stageSize) : zoomChoice
  const chooseZoom = (choice: ZoomChoice) => {
    setZoomChoice(choice)
    localStorage.setItem(zoomKey, String(choice))
  }
  const showComposition = composition !== 'off'
  const viewportWidth = showComposition ? Math.min(width, initial.viewport[0]) : initial.viewport[0]
  const viewportHeight = showComposition ? Math.min(height, initial.viewport[1]) : initial.viewport[1]
  const division = composition === 'golden' ? (3 - Math.sqrt(5)) / 2 : 1 / 3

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
        return '놓은 것이나 칸 고르기 · 끌어 옮기기 · Shift 여럿 고르기 · Esc 풀기'
      case 'wall':
        return `${wallBrush === 'erase' ? '벽 지우기' : '벽 칠하기'} · 칸을 누르거나 끌기 · Shift 직선`
      case 'exit':
        if (exitMode === 'move') return '출입구 옮기기 · 빈 칸 고르기 · Esc 취소'
        if (exitMode === 'new') return '벽이나 길의 칸을 누르면 문이 놓임'
        if (map.view === 'top-down' && frameSetCount > 1 && exit && !exit.frame && !exit.openFrame && !exit.lockedFrame)
          return '문틀 벌 직접 고르기'
        if (exit) return frameChoices.frames.length || frameChoices.props.length || exit.frame || exit.openFrame || exit.lockedFrame
          ? '문틀 고르기 · 「출입구 옮기기」' : '「출입구 옮기기」'
        return '출입구 고르기 · 「새 출입구」'
      case 'height': return heightBrush === 'stair' ? '계단 · 층 앞쪽 칸 고르기' : '높이 칠하기 · Shift 직선'
      case 'picture': return cameraPreview ? '화면 끌어 옮기기 · 방향키' : selectedPicture ? '끌어 옮기기 · 가장자리로 자르거나 잇기 · 보라색 화살표로 빠르기' : '아래 그림을 방에 끌어 놓기'
      case 'terrain': return '지형 칠하기 · Shift 직선'
      case 'pass': return '통행 칠하기 · Shift 직선'
      case 'goal': return taskMode ? '쓰러뜨릴 수나 시간을 아래에서 정하기' : goalCorner ? '반대쪽 칸에서 Enter · Esc 취소' : '모을 아이템이나 움직일 소품 누르기 · 도착할 곳은 끌어 표시'
    }
  }
  const selectedSprite = item && sprites.find((entry) => entry.kind === item.kind && entry.index === item.index)
  const drag = draggingItem.current
  const moving = !!drag && !!target && Math.hypot(target[0] - drag.start[0], target[1] - drag.start[1]) * zoom >= 3
  const canTile = useMemo(() => snap && map.view === 'quarter' && asset?.kind === 'prop' &&
    !!initial.props[asset.name] && flatProp(map, initial.props[asset.name]), [asset, initial.props, map, snap])
  const ghost = useMemo(() => {
    if (!asset || !target || (asset.kind === 'prop' && map.props.length >= 1024)) return null
    const hit = stageHit(target)
    if (hit && canTile && flatStart && flatStart.from.join() !== hit.cell.join()) {
      const next = flatRectangle(map, asset.name, initial.props[asset.name], flatStart.from, hit.cell)
      return next && next.props.length > map.props.length ? { selected: { kind: 'prop' as const, index: map.props.length }, next } : null
    }
    return hit ? added(map, asset, hit.ground, hit.cell, snap, initial, footprints) : null
  }, [canTile, flatStart, asset, target, map, stageMap, heightTiles, settings, footprints, initial.actors, snap])
  const doorCell = tool === 'exit' && exitMode === 'new' && exitDraft.frame && !doodleExit && hover && !map.exits.some(({ cell }) => cell.join() === hover.join()) ? hover : null
  const doorKey = exitDrag ? `${exitDrag.index}:${exitDrag.cell.join()}` : doorCell ? `new:${doorCell.join()}:${exitDraft.frame}` : ''
  const withDoor = useMemo(() => {
    if (exitDrag) return { ...map, exits: map.exits.map((entry, index) => index === exitDrag.index ? { ...entry, cell: exitDrag.cell } : entry) }
    return doorCell && { ...map, exits: [...map.exits, { id: 'door', cell: doorCell, frame: exitDraft.frame, ...(map.view === 'top-down' && { framePosition: 'cell' as const }) }] }
  }, [doorKey, map])
  const transient = useMemo(() => tileDetail.preview || withDoor || (ghost?.next ?? (drag && moving && target ? dragged(map, target, drag, dragView) : map)),
    [tileDetail.preview, withDoor, ghost, drag, moving, target, map, stageMap, heightTiles, settings, footprints, snap])
  const draggedItem = moving ? drag?.item : undefined
  const heldOver = target && (asset?.kind === 'item' || (!drag?.group && draggedItem?.kind === 'item')) ? holderAt(target) : null
  const comer = asset?.kind === 'actor' ? asset.name : draggedItem?.kind === 'actor' ? map.actors[draggedItem.index]?.asset : undefined
  const joining = target && comer ? spawnAt(target, comer, draggedItem?.index) : null
  const draggedProp = draggedItem?.kind === 'prop' ? transient.props[draggedItem.index] : undefined
  const draggedActor = draggedItem?.kind === 'actor' ? transient.actors[draggedItem.index] : undefined
  const draggedPickup = draggedItem?.kind === 'item' ? transient.items?.[draggedItem.index] : undefined
  const dragPosition = draggedProp ? [draggedProp.x, draggedProp.y] : draggedActor?.at ?? draggedPickup?.at ?? pictureMove?.at
  const baseVisual = useMemo(() => transient === map ? stageMap : r ? turnView(transient)
    : flatView && transient.version === 3 ? withoutMapHeight(transient) : transient, [transient, map, stageMap, flatView, r, turnView])
  const activeWave = taskMode && wave && validWaves(map) ? Math.min(wave, map.waveWaitMs!.length) : null
  const visual = useMemo(() => !activeWave ? baseVisual : { ...baseVisual, actors: baseVisual.actors.map(actor => {
    const asset = actor.spawn?.list[actor.spawn.waveNos?.indexOf(activeWave) ?? -1]
    return asset ? { ...actor, asset } : actor
  }) }, [activeWave, baseVisual])
  const goal = map.goal ?? goalDraft ?? undefined
  const arrival = tool === 'goal' && !taskMode ? goal : tool === 'exit' ? exit?.arrival : undefined
  const goalProp = goalPropIndex(map.props, arrival?.prop)
  const showingProp = tool === 'place' && item?.kind === 'prop' && showChange
  const showIndex = showingProp ? item.index : goalProp
  const showState = showingProp ? pickedState : goalShow.showing ? arrival?.state : undefined
  const displayed = useMemo(() => visual === stageMap && !showState ? sprites
    : roomSprites(visual, initial.props, initial.actors, preview, wallSprites, initial.items, initial.effects, showState ? { index: showIndex, state: showState } : undefined),
    [visual, stageMap, sprites, initial.props, initial.actors, initial.items, initial.effects, preview, wallSprites, showIndex, showState])
  const routeMap = useMemo(() => paths && transient !== map ? withPropBlocks(transient, initial.props) : checked,
    [paths, transient, map, initial.props, checked])
  const unreachable = useMemo((): Point[] | undefined => r ? reachability?.cells.map(viewCell) : reachability?.cells, [r, reachability, viewCell])
  const animateGround = !tileDetail.preview && showMotion && groundOpacity > 0 && !!groundMotion
  // Keep lighting at the saved positions while dragging over animated water.
  const holdFloor = moving && animateGround
  const floorMap = holdFloor ? stageMap : visual
  const floorSprites = holdFloor ? sprites : displayed
  const floorGround = useMemo(() => tileDetail.preview ? renderRoomGround(stageSettings, floorMap, setData, undefined, initial.materials).image : background,
    [tileDetail.preview, floorMap, stageSettings, setData, initial.materials, background])
  const playerAsset = floorMap.actors.find(actor => actor.tag === 'player')?.asset ?? registeredPlayer
  const stitch = playerAsset ? initial.actors[playerAsset]?.stitch : undefined
  const openExit = preview?.picture === 'openFrame' ? preview.id : undefined
  const guided = useMemo(() => stitchGround(floorGround, floorMap, stitch, openExit), [floorGround, floorMap, stitch, openExit])
  const floor = useMemo(() => roomFloorFrame(guided, roomRenderPlacement(floorMap, initial.heightFaceColors),
    initial.wallSets, unreachable, hatchOpacity, floorGround), [guided, floorGround, floorMap, initial.heightFaceColors, initial.wallSets, unreachable, hatchOpacity])
  const frameSprites = useMemo(() => roomFrameSprites(displayed, floor.raised), [displayed, floor.raised])
  const frame = { ground: floor.ground, sprites: frameSprites }
  // The room's light reaches the empty space from the first time its brightness is set.
  const ownBackdrop = { backdrop: map.backdrop ?? initial.clearColor }
  // A top-down room is dimmed only while it has its own color.
  const plainBackdrop = map.view === 'top-down' && map.backdrop && map.brightness !== undefined ? initial.clearColor : undefined
  const lit = roomLit(map) || sunPull !== null
  const savedBrightness = roomLit(map) ? map.brightness ?? 100 : 100
  const brightness = sunPull ?? savedBrightness
  const stageLights = useMemo(() => roomLights(floorSprites, map.view, lit), [lit, map.view, floorSprites])
  const animatePictures = showMotion && stagePictures.some(({ prop, layer }) => layerOpacity(layer) > 0 && prop &&
    initial.props[prop]?.layers?.some(({ durations }) => durations.length > 1))
  const idles = useRoomIdles(gameId, visual, initial)
  const animateIdles = showMotion && !talkOpen && layerOpacity('actor') > 0 && idles.some(idle => idle && idle.layers[0].durations.length > 1)
  useEffect(() => { idleClock.play(animateIdles) }, [idleClock, animateIdles])
  const animateProps = showMotion && frame.sprites.some(({ kind, prop }) => (kind === 'prop' || kind === 'item' || kind === 'effect' || (kind === 'exit' && prop.layers?.[0]?.effect)) && layerOpacity(kind) > 0 &&
    prop.layers?.some(({ durations, effect }) => effect || durations.length > 1))
  useEffect(() => { motionClock.play(animateProps || animateGround || animatePictures) }, [motionClock, animateProps, animateGround, animatePictures])
  const hasBackPictures = stagePictures.some((picture) => picture.layer === 'back')
  const outsideMap = useMemo(() => ({
    view: map.view, size: stageMap.size, tileSize: map.tileSize, terrain: stageMap.terrain, terrains: map.terrains, brightOutside: map.brightOutside, heights: r ? undefined : heights
  }), [map.view, stageMap.size, map.tileSize, stageMap.terrain, map.terrains, map.brightOutside, heights, r])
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
  const [showLedges, setShowLedges] = useState(false)
  const checkLedges = map.view === 'side' && (tool === 'place' || tool === 'picture') && !comparing && !edgePull && !showOriginal
  const ledgeCamera = cameraPreview ? pictureCamera : roomOrigin
  const ledgeViewport = cameraPreview ? initial.viewport : undefined
  const ledges = useMemo(() => checkLedges
    ? faintLedges(map, stageGround, stagePictures, pictureSources, ledgeCamera, stageLights, brightness, lighting, ledgeViewport)
    : [], [checkLedges, map, stageGround, stagePictures, pictureSources, ledgeCamera, stageLights, brightness, lighting, ledgeViewport])
  const backLayer = stagePictures.findLast(picture => picture.layer === 'back' && pictureSources[picture.id])
  const stageImages = useMemo(() => frame.sprites.map(({ prop, width, height }) => scaleRoomSprite(prop.image, width, height, prop.display)), [frame.sprites])
  const litImages = useMemo(() => frame.sprites.map(({ x, y }, index) => lightRoomImage(stageImages[index], x, y, stageLights, brightness)),
    [frame.sprites, stageImages, stageLights, brightness])
  const spriteImages = useMemo(() => stageImages.map((image, index) => mixRoomLight(image, litImages[index], lighting)),
    [stageImages, litImages, lighting])
  const highlight = ghost?.selected ?? (moving ? drag?.item : item)
  const referenceHeight = tool === 'place' ? initial.characterReferenceHeight : undefined
  // Allow for the topmost sprite at full height, regardless of the level under its feet now.
  const spriteTop = Math.min(0, ...sprites.map(({ kind, y, at, screenAt }) =>
    reserve && kind !== 'wall' ? y + (at[1] - screenAt[1]) - rise : y))
  const guideHeight = reserve ? initial.characterReferenceHeight : referenceHeight
  // The pad around the board shows the outside floor too, as Godot does around the room (STAGE_PAD of CSS padding, more above).
  const padTop = stroke.current?.padTop ??
    Math.ceil(Math.max(STAGE_PAD / zoom, rise, tallestWall, guideHeight ?? 0, -spriteTop))
  const padSide = Math.ceil(STAGE_PAD / zoom)
  const emptySide = map.view === 'quarter' ? Math.max(padSide, map.tileSize) : 0
  const emptyTopPad = map.view === 'quarter' ? Math.max(padTop, map.tileSize) : 0
  const [emptyLeft, emptyTop] = cameraPreview ? pictureCamera : [-emptySide, -emptyTopPad]
  const [emptyWidth, emptyHeight] = cameraPreview ? initial.viewport : [width + 2 * emptySide, height + emptyTopPad + emptySide]
  const emptySpace = useMemo(() => {
    const plain = roomBackdrop({ backdrop: map.backdrop }, 0, 0, emptyWidth, emptyHeight, noLights)
    return plain && mixRoomLight(plain, lightRoomImage(plain, emptyLeft, emptyTop, stageLights, brightness), lighting)
  }, [map.backdrop, emptyLeft, emptyTop, emptyWidth, emptyHeight, stageLights, brightness, lighting])
  const edgeImage = backLayer && pictureSources[backLayer.id]?.image
  const suggestedColor = useMemo(() => roomEdgeColor(edgeImage ?? background), [edgeImage, background])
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
  // At a fixed zoom the pad above a quarter room also changes with what stands at its top: the floor stays where it was seen.
  const floorZoom = useRef<number | null>(null)
  const keepFloor = useEffectEvent(() => {
    const stage = stageRef.current, board = boardRef.current
    const sameZoom = floorZoom.current === zoom
    floorZoom.current = zoom
    if (zoomChoice === 'fit' || map.view !== 'quarter' || !stage || !board) return
    if (sameZoom) stage.scrollTop += board.getBoundingClientRect().top - stage.getBoundingClientRect().top - stageView.y
    // Just opened or zoomed: a room that fits is shown whole, not the pad above it.
    else if (stage.scrollHeight - stage.clientHeight <= picturePadTop - STAGE_PAD) stage.scrollTop = stage.scrollHeight
  })
  useLayoutEffect(() => { keepFloor() }, [picturePadTop, zoom])

  const canInspectPlacement = tool === 'place' && !asset && !inspectingDoodle && !showOriginal
  const syncPlacementHover = useEffectEvent(refreshPlacementHover)
  useLayoutEffect(() => { syncPlacementHover() }, [stageView, map, showMotion])
  const hoverSprite = canInspectPlacement && !drag && hoverItem && !sameItem(hoverItem, item)
    ? sprites.find((sprite) => sprite.kind === hoverItem.kind && sprite.index === hoverItem.index) : undefined
  const selectedEffect = item?.kind === 'effect' ? map.effects?.[item.index] : undefined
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
  const groupBoxes = canInspectPlacement && group.length ? displayed.flatMap(sprite =>
    (sprite.kind === 'item' || sprite.kind === 'prop') && groupKeys.has(pickKey(sprite)) && layerOpacity(sprite.kind)
      ? [placementStageBox(sprite)] : []) : []
  const propGroup = group.length > 0 && group.every(entry => entry.kind === 'prop')
  const hero = propGroup && displayed.find(sprite => sprite.kind === 'actor' && visual.actors[sprite.index]?.tag === 'player')
  const groupAnchor = ((boxes: StageBox[]): StageBox | null => {
    if (!boxes.length) return null
    const x = Math.min(...boxes.map((box) => box.x)), y = Math.min(...boxes.map((box) => box.y))
    return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y }
  })(groupBoxes)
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
  const destination = !goalShow.showing || !arrival ? undefined : tool === 'exit' ? exit?.cell : goal?.area
  const toCell = destination && viewCell([destination[0] + Math.floor((destination[2] ?? 1) / 2), destination[1] + Math.floor((destination[3] ?? 1) / 2)])
  const spot = toCell && roomCellFoot(stageMap, toCell)
  if (spot && toCell) spot[1] -= heightCellRise(stageMap, toCell) + (map.view === 'side' ? map.tileSize / 2 : 0)
  const arrivalProp = !goalShow.showing || goalProp < 0 ? undefined : frame.sprites.find(sprite => sprite.kind === 'prop' && sprite.index === goalProp)
  const pickupAt = item?.kind === 'item' && flash?.index === item.index && selectedSprite && flash.at
  const center: Point | undefined = pickupAt || (arrivalProp ? [arrivalProp.x + arrivalProp.width / 2, arrivalProp.y + arrivalProp.height / 2] : spot)
  const burst = pickupAt && flash ? initial.effects?.[flash.id] : goalShow.showing && arrival?.effect && initial.effects?.[arrival.effect]
  useEffect(() => {
    if (!flash) return
    if (!pickupAt || !burst) return setFlash(null)
    pickupClock.set(0)
    pickupClock.play(true)
    const timer = setTimeout(() => setFlash(null), burst.layers?.[0]?.effect?.cycle ?? 0)
    return () => { clearTimeout(timer); pickupClock.play(false) }
  }, [flash, burst, pickupClock, !!pickupAt])
  const goalShown = goalPull ?? (goalCorner && goalArea(goalCorner, cursor ?? goalCorner)) ?? map.goal?.area ?? goalDraft?.area
  // The board may be turned, and turns the goal's place with it.
  const viewArea = ([x, y, width, height]: RoomGoal['area']) => goalArea(viewCell([x, y]), viewCell([x + width - 1, y + height - 1]))
  const goalStageArea = tool === 'goal' && !taskMode && goalShown ? viewArea(goalShown) : undefined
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
        const bitmap = <RoomPictureBitmap key={picture.id} picture={cameraPreview ? picture : overviewPicture(picture)} source={source} span={drift ? [span[0] - Math.abs(drift), span[1] + Math.abs(drift)] : span}
          flow={picture.prop ? initial.props[picture.prop] : undefined} clock={motionClock} playing={showMotion}
          lights={stageLights} brightness={brightness} lighting={lighting} opacity={layerOpacity(layer)} zoom={zoom} camera={camera} />
        // While its speed is pulled, the picture drifts against the room as it would when the screen goes two cells aside.
        return drift ? <div key={picture.id} className="room-picture-drift"><div style={{ '--drift': `${drift * zoom}px` } as CSSProperties}>{bitmap}</div></div> : bitmap
      })
    return <>
      {emptySpace && <RoomBitmap image={emptySpace} zoom={zoom} at={cameraPreview ? roomOrigin : [-emptySide, -emptyTopPad]} />}
      {margin && <RoomBitmap image={margin} display={background.display} zoom={zoom} at={marginAt} />}
      {pictures('back', -1, 0)}
      {droppingPicture}
      {pictures('back', 0)}
      <div className="room-floor" style={{ opacity: combinedOutside ? 1 : groundOpacity }}>
        <RoomBitmap image={stageGround} display={floorGround.display} zoom={zoom} at={shift(0, 0)} />
        {animateGround && groundMotion && <RoomGroundMotion {...groundMotion} base={background} frame={frame.ground}
          clock={motionClock} at={shift(0, 0)} zoom={zoom} lights={stageLights} brightness={brightness} lighting={lighting} />}
      </div>
      {frame.sprites.map(({ kind, index, x, y, prop, width, height }, i) => {
        const marker = kind === 'exit' && prop.layers?.[0]?.effect
        // The hands of a body share its index and come after it.
        const idle = kind === 'actor' && !frame.sprites.slice(0, i).some(s => s.kind === kind && s.index === index) ? idles[index] : undefined
        const layers = kind === 'prop' || kind === 'item' || kind === 'effect' || marker ? prop.layers : idle?.layers
        const key = `${marker ? 'marker' : kind}:${index}`, at = shift(x, y), opacity = layerOpacity(kind)
        const shadow = roomFootShadow(visual, initial, frame.sprites[i], floor.ground)
        if (goalShow.showing && arrival?.hide && center && kind === 'actor' && map.actors[index]?.tag === 'player') return null
        const animate = goalShow.showing && kind === 'prop' && index === goalProp
        const picture = animate && !arrival?.state && prop.goalMotion ? <RoomLayeredProp display={prop.display} key={`${key}:goal`} layers={[prop.goalMotion]}
          fallback={spriteImages[i]} sourceWidth={prop.image.width} sourceHeight={prop.image.height} clock={goalShow.clock} playing x={x} y={y} at={at} zoom={zoom}
          opacity={opacity} lights={stageLights} brightness={brightness} lighting={lighting} />
        : layers
          ? <RoomLayeredProp display={prop.display} key={key} index={kind === 'prop' ? index : undefined} layers={layers} offsetMs={idle?.offsetMs} fallback={spriteImages[i]} sourceWidth={prop.image.width}
              sourceHeight={prop.image.height} clock={idle ? idleClock : motionClock} playing={showMotion} x={x} y={y} at={at} zoom={zoom}
              opacity={opacity} lights={stageLights} brightness={brightness} lighting={lighting} />
          : <RoomBitmap display={prop.display} key={key} image={spriteImages[i]} zoom={zoom} opacity={opacity} at={at} size={[width, height]} joined={kind === 'height'} />
        return shadow ? <Fragment key={key}>
          <RoomBitmap display={prop.display} image={shadow.image} at={shift(shadow.x, shadow.y)} size={[shadow.width, shadow.height]} zoom={zoom} opacity={opacity} />
          {picture}
        </Fragment> : picture
      })}
      {goalShow.showing && arrival?.hide && center && frame.sprites.map(({ kind, index, width, height }, i) => {
        if (kind !== 'actor' || map.actors[index]?.tag !== 'player') return null
        const from = spot ?? center
        const [left, top] = shift(center[0], center[1])
        return <ArrivalHero key={index} clock={goalShow.clock} duration={arrival.hideMs} left={left * zoom} top={top * zoom}
          dx={(from[0] - center[0]) * zoom} dy={(from[1] - center[1]) * zoom}>
          <RoomBitmap display={frame.sprites[i].prop.display} image={spriteImages[i]} zoom={zoom} at={[-width / 2, -height]} size={[width, height]} />
        </ArrivalHero>
      })}
      {burst && burst.layers && center && <span key={flash?.start} className="room-arrive-effect" style={{ animationDuration: (burst.layers[0]?.effect?.cycle ?? 0) + 'ms' }}>
        <RoomLayeredProp layers={burst.layers} fallback={burst.image} sourceWidth={burst.image.width} sourceHeight={burst.image.height}
          clock={pickupAt ? pickupClock : goalShow.clock} playing display={burst.display} x={center[0] - burst.anchor[0]} y={center[1] - burst.anchor[1]}
          at={shift(center[0] - burst.anchor[0], center[1] - burst.anchor[1])} zoom={zoom}
          opacity={1} lights={stageLights} brightness={brightness} lighting={lighting} />
      </span>}
      {stageMap.rest && <RoomCampfire at={shift(stageMap.rest[0], stageMap.rest[1] - restRise)} tileSize={map.tileSize} zoom={zoom} />}
      {pictures('front')}
      {showLedges && ledges.map(({ x, y }) => <span key={x + ',' + y} aria-hidden className="room-ledge-mark"
        style={{ left: (x - camera[0]) * zoom, top: (y - camera[1]) * zoom, width: map.tileSize * zoom }} />)}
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
  const footprint: Point = liveProp ? placedFootprint(liveProp, Object.hasOwn(footprints, liveProp.name) ? footprints[liveProp.name] : undefined) : [1, 1]
  const highlightCell = stroke.current?.snapped ? null : keyboardCell ?? (liveProp ? [liveProp.x, liveProp.y] as Point : hover)
  const cells: Point[] = highlightCell
    ? Array.from({ length: keyboardCell ? 1 : footprint[0] * footprint[1] }, (_, i) => [
      highlightCell[0] + i % footprint[0], highlightCell[1] + Math.floor(i / footprint[0])
    ]) : []
  const allItems = useMemo(() => [
    ...map.props.map((prop, index) => ({ kind: 'prop' as const, index, order: prop.order ?? index })),
    ...map.actors.map((actor, index) => ({ kind: 'actor' as const, index, order: actor.order })),
    ...(map.effects ?? []).map((effect, index) => ({ kind: 'effect' as const, index, order: effect.order })),
    ...(map.items ?? []).map((item, index) => ({ kind: 'item' as const, index, order: item.order }))
  ].sort((a, b) => a.order - b.order), [map.props, map.actors, map.items, map.effects])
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
    if (!next.arrival) delete next.arrival
    if (!next.markerEffect) delete next.markerEffect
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
    if ('link' in patch) setExitLinkNotice([])
    if (patch.id !== undefined && patch.id !== exit.id) {
      nextRename.current = { from: exit.id, to: patch.id }
      heldExitIds.current.delete(exit.id)
      heldExitIds.current.set(patch.id, new Set([...held, patch.id]))
    }
    const doodleApplied = patch.id !== undefined && map.doodleApplied ? {
      ...map.doodleApplied, exits: map.doodleApplied.exits.map((entry) => entry.id === exit.id ? { ...entry, id: next.id } : entry)
    } : map.doodleApplied
    updatePlacement({ ...(next.arrival?.prop !== undefined ? pinPropOrders(map) : map), exits: map.exits.map((entry) => entry === exit ? next : entry), doodleApplied })
  }

  const updateExit = (patch: Partial<RoomPlacement['exits'][number]>) => {
    const running = changeExit(patch)
    if (patch.opens === 'task') warnTaskDoor()
    if (patch.id) holdRoomSave(running)
  }

  const switchChoices = map.props.map((prop, index) => ({ order: prop.order ?? index,
    label: `${initial.props[prop.name]?.displayName ?? '소품'} · 칸 (${prop.x}, ${prop.y})` }))

  const needsPassCheck = !!map.passCheck
  const needsFooting = map.view === 'side' && !map.pass.some((row) => /[#=]/u.test(row))
  const footing = useMemo(() => needsFooting ? sideFooting(map, footprints) : null, [needsFooting, map, footprints])
  const footingWarning = !needsFooting ? ''
    : footing?.useDefault ? `발 디딜 곳 없음 · 바닥 지형 「${footing.name}」 기본 통행을 「막힘」이나 「발판」으로`
    : '발 디딜 곳 없음 · 통행에서 바닥 칸을 「막힘」이나 「발판」으로'
  const passNotice = footingWarning || reachability?.warning || (needsPassCheck ? '통행 확인 전' : '')
  const passHintId = useId()
  const stageHintId = useId()
  const saveReasonId = useId()
  const compareReasonId = useId()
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
  const moreId = useId()
  const urgentCard = useRef<HTMLElement>(null)
  const [stagePanel, setStagePanel] = useState<'placed' | 'saved' | 'info' | null>(null)
  const [itemDetail, setItemDetail] = useState(false)
  const terrainName = hoverTerrain !== null && hoverTerrain >= 0 ? mapTerrainName(map.terrains[hoverTerrain], hoverTerrain) : ''
  const terrainShortName = hoverTerrain !== null && hoverTerrain >= 0 && map.terrains[hoverTerrain].label !== undefined ? terrainName : terrainName.split(':')[0]
  const sameName = picked[0]?.kind === 'prop' ? map.props[picked[0].index]?.name : undefined
  const matchingProps = stagePanel === 'placed' && sameName && picked.every(p => p.kind === 'prop' && map.props[p.index]?.name === sameName)
    ? map.props.flatMap((p, index) => p.name === sameName ? [{ kind: 'prop' as const, index }] : []) : []
  const hasAnyPlacement = allItems.length > 0 || map.exits.length > 0
  const gameDifference = registered && !published ? initial.legacyGameDifference : undefined
  const placementKind = asset?.kind ?? item?.kind
  const activeLayer = tool === 'place'
    ? placementKind === 'actor' || placementKind === 'item' || placementKind === 'effect' ? ['actor', '캐릭터·아이템·이펙트'] as const : ['prop', '소품'] as const
    : tool === 'picture' ? selectedPicture?.layer === 'front' ? ['front', '방 그림 앞'] as const : ['back', '방 그림 뒤'] as const
    : tool === 'terrain' ? ['ground', '지형 바닥'] as const
    : tool === 'goal' ? ['actor', '캐릭터·아이템·이펙트'] as const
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
  /** The arrows point along the board as it is turned. */
  function turnedStep(dx: number, dy: number): Point {
    const [x, y] = quarterMapCell([dx, dy], map.size, r), [x0, y0] = quarterMapCell([0, 0], map.size, r)
    return [x - x0, y - y0]
  }

  function nudge(dx: number, dy: number) {
    if (!item || locked) return
    const current = latest.current
    const from = itemCell(current, item)
    if (!from) return
    const [x, y] = turnedStep(dx, dy)
    const cell: Point = [from[0] + x, from[1] + y]
    if (cell[0] < 0 || cell[1] < 0 || cell[0] >= current.size[0] || cell[1] >= current.size[1]) return
    updatePlacement(moved(current, item, roomCellFoot(current, cell), cell, true, footprints, initial.props))
  }
  const pickedItemCell = item ? itemCell(map, item) : null
  const pickedOffCentre = useMemo((): Point | null => {
    if (!item || !pickedItemCell) return null
    if (item.kind === 'prop') {
      const offset = map.props[item.index]?.offset
      return offset?.some((n) => n !== 0) ? offset : null
    }
    if (map.view === 'side') return null
    const at = (item.kind === 'actor' ? map.actors : item.kind === 'effect' ? map.effects : map.items)?.[item.index]?.at
    const centre = roomCellFoot(map, pickedItemCell)
    return at && (at[0] !== centre[0] || at[1] !== centre[1]) ? [at[0] - centre[0], at[1] - centre[1]] : null
  }, [item, pickedItemCell, map])
  const draggedCell = draggedProp ? [draggedProp.x, draggedProp.y] as Point
    : draggedActor || draggedPickup ? cellAt((draggedActor ?? draggedPickup)!.at) : null
  const emptyPlatforms = useMemo(() => {
    if (tool !== 'place' || map.view !== 'side' || showOriginal || comparing || cameraPreview) return noCells
    const empty = new Set(map.terrains.filter(t => t.draw === false).map(t => t.id))
    if (!empty.size) return noCells
    const cells: Point[] = []
    map.pass.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '=' && empty.has(map.terrain[y][x])) cells.push([x, y])
      }
    })
    return cells
  }, [tool, map.view, map.terrains, map.terrain, map.pass, showOriginal, comparing, cameraPreview])
  const platformFloor = emptyPlatforms.length
    ? map.terrains.find(t => t.id === terrain && t.draw !== false)
      ?? map.terrains.find(t => t.draw !== false && (t.pass === 'block' || t.pass === 'platform'))
    : undefined
  function paintPlatforms() {
    if (!platformFloor) return
    const current = latest.current
    const painted = paintRoomTerrain(current, emptyPlatforms, platformFloor.id)
    edit(afterTerrainPaint(current, painted), false, remember)
  }
  const stageOffer = (colorBlockFloor || !!layerOffer) && !showOriginal && !comparing
  const stageNote = moving && draggedItem
    ? `「${placementName(initial, transient, draggedItem)}」 끄는 중 · ${draggedCell ? `칸 ${cellLabel(draggedCell)}` : '방 밖'} · ${snap ? '칸 맞춤 켬' : '칸 맞춤 끔'}`
    : asset ? `「${roomAssetName(initial, asset)}」 놓는 중 · ${canTile ? `끌어서 줄이나 네모로 놓기${flatStart && ghost ? ` · ${ghost.next.props.length - map.props.length}개` : ''}` : '칸 고르기'} · Esc 그만`
      : tool === 'terrain' ? `지형 칠하기 · 「${terrainNameById(map, terrain)}」`
        : tool === 'exit' && exitMode === 'move' ? '출입구 옮기기 · 빈 칸 고르기 · Esc 그만' : ''
  const timeMaskId = useId()
  const actorLayerVisible = layerOpacity('actor') > 0
  const hoverTime = hoverSprite?.kind === 'prop' && !visual.props[hoverSprite.index]?.change && visual.props[hoverSprite.index]?.timedChange?.seconds
  const marksShown = !showOriginal && !comparing && !inspectingDoodle && !(cameraPreview && !!map.pictures?.length)
  const showTimes = marksShown && nameTags && layerOpacity('prop') > 0
  const timeAreas = useMemo(() => showTimes ? timedAreas(visual, footprints) : [], [showTimes, visual, footprints])
  const reference = initial.characterReferenceHeight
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
    if (marksShown && actorOverlays.current) spaceActorLabels(actorOverlays.current, !!activeWave)
  }, [marksShown, actorLayerVisible, nameTags, displayed, visual, stageView, zoom, initial])
  // Keep the existing character/exit labels in place. Measure them after spaceActorLabels.
  useLayoutEffect(() => {
    const overlay = actorOverlays.current
    if (!overlay || !timeAreas.length) return
    const bounds = overlay.getBoundingClientRect()
    const avoid = [...overlay.parentElement!.querySelectorAll<HTMLElement>(
      '[data-actor-body], [data-actor-label], .room-held-mark, .room-corner-buttons, .room-sun')]
      .filter(el => el.hasAttribute('data-actor-body') || getComputedStyle(el).visibility === 'visible')
      .map(el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x: x - bounds.x, y: y - bounds.y, width, height }
      })
    const centers = new Map<number, Point>()
    for (const sprite of displayed) {
      if (sprite.kind !== 'prop' || !visual.props[sprite.index]?.timedChange) continue
      const box = placementStageBox(sprite)
      if (visibleBox(box)) centers.set(sprite.index, [box.x + box.width / 2, box.y + box.height / 2])
    }
    const labels = [...overlay.querySelectorAll<HTMLElement>('.room-time-mark')].map(el => ({ el, width: el.offsetWidth, height: el.offsetHeight }))
    labels.forEach(({ el, width, height }, i) => {
      const box = timedLabel(timeAreas[i], centers, avoid, bounds, width, height,
        ([x, y]) => [x * zoom + stageView.x, y * zoom + stageView.y])
      el.style.visibility = box ? 'visible' : 'hidden'
      if (!box) return
      el.style.left = `${box.x}px`
      el.style.top = `${box.y}px`
      avoid.push(box)
    })
  }, [timeAreas, actorLayerVisible, sizeView, displayed, visual, stageView, zoom, showMotion, layeredBounds, initial])
  const pickedExit = tool === 'exit' ? exit : undefined
  const opening = pickedExit && doorSpans(map, pickedExit.id).find(span => span.id === pickedExit.id)?.cells.length
  const pickedActor = tool === 'place' && item?.kind === 'actor' ? visual.actors[item.index] : undefined
  const fighterTag = pickedActor?.tag === 'spawn' ? 'enemy' : pickedActor?.tag ?? ''
  const fighterPlain = useFighterPlain(gameId, pickedActor && !initial.actors[pickedActor.asset]?.standin && isFighter(fighterTag) ? pickedActor.asset : undefined, fighterTag, map.tileSize)
  const pickAnchor = ((): StageBox | null => {
    if (moving || asset || comparing || inspectingDoodle || showOriginal || (tool === 'exit' && exitMode === 'move')) return null
    // A pick whose picture is not on the stage (a hidden layer, a place outside the room) keeps its bar at the top.
    const nowhere = { x: stageView.width / 2, y: 0, width: 0, height: 0 }
    if (tool === 'place' && item) {
      const box = selectedSprite && layerOpacity(selectedSprite.kind) > 0 && placementStageBox(selectedSprite)
      if (!box) return nowhere
      // The name over a character stays readable, and so do an enemy's handles and what a chest holds.
      if (fighterPlain) return fighterBox(box, stageView.width)
      const above = item.kind === 'effect' || (item.kind === 'prop' && (map.props[item.index]?.change ?? map.props[item.index]?.timedChange)?.drop) ? 30 : item.kind === 'actor' && nameTags ? 22 : 0
      return { ...box, y: box.y - above, height: box.height + above }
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
  const playerStatus = playerNote && <span role={playerNote.warning ? 'alert' : 'status'}>{playerNote.text} <Button variant="text" onClick={() => setPlayerNote(null)}>확인</Button></span>
  useEffect(() => { if (playerCount) setSkipStart(false) }, [playerCount])
  // A room entered from another gets its hero there, so it is not asked.
  const starts = skipStart || playerCount || initial.linksHere?.length ? [] : playerStartChoices(map, initial)
  function startLabel(index: number) {
    const actor = map.actors[index]
    const cell = cellAt(actor.at)
    return roomAssetName(initial, { kind: 'actor', name: actor.asset }) + (cell ? ' · 칸 ' + cellLabel(cell) : '')
  }
  function chooseStart(index: number) {
    const current = latest.current
    if (locked || !current.actors[index] || current.actors[index].order !== map.actors[index]?.order ||
        current.actors.some(({ tag }) => tag === 'player')) return
    const actors = current.actors.map((actor, i) => i === index ? withActorTag(actor, 'player') : actor)
    if (!updatePlacement({ ...current, actors })) return
    setChoosePlayer(false)
    selectItem({ kind: 'actor', index })
  }
  const hasUrgent = !!recovery || !!notice || !!failure || !!linkWarning || !!playerNote?.warning || drafts.length > 0 || !!unreadableDraft || !!compatibilityError || materialIssues.length > 0
  const showUrgent = <Button onClick={() => {
    urgentCard.current?.scrollIntoView({ block: 'nearest' })
    urgentCard.current?.focus()
  }}>알림 보기</Button>
  const noPlayer = map.view !== 'side' && playerCount === 0
  // A room another room's door leads to gets its hero from there; only a try of this room alone needs a start.
  const entered = !!initial.linksHere?.length
  const layerName = (group: NonNullable<MapPicture['background']>) => {
    const card = pictureCards.find(entry => entry.key === group.assetId)
    return card?.layers?.find(entry => entry.id === group.layer)?.name ?? group.layer
  }
  // 「콘셉트 배경」 for the design background, 「그림 1」 by order for imported ones, never the file id.
  const pictureName = (id: string): string => {
    const picture = map.pictures?.find(row => row.id === id)
    if (picture?.singleBackground) return `${picture.singleBackground.name} · ${picture.singleBackground.exportVersion}판`
    const group = picture?.background
    if (group && singleLayer) return layerName(group)
    if (group) return pictureCards.find(card => card.key === group.assetId)?.name.split(' · ')[0] ?? '겹 배경'
    return isDesignBackground(id) ? '콘셉트 배경'
    : `그림 ${(map.pictures ?? []).filter((entry) => !isDesignBackground(entry.id)).findIndex((entry) => entry.id === id) + 1}`
  }
  const floorGroup = floorPicture?.background
  const floorCard = floorGroup && pictureCards.find(card => card.key === floorGroup.assetId && card.exportVersion === floorGroup.exportVersion)
  const suggestedY = floorCard?.layers?.find(layer => layer.id === floorGroup?.layer)?.standingY
  const floorButton = map.view === 'side' && <Button disabled={locked || cameraPreview || floorY === undefined || floorPicture?.layer !== 'back' ||
    (floorPicture.parallax ?? 1) !== 1} title={cameraPreview ? '게임 화면으로 보기를 먼저 끄세요' : floorY === undefined ? '먼저 바닥 지형을 놓으세요' : '방과 같은 속도(100%)로 움직이는 뒤 그림에서 맞춥니다'}
    onClick={() => {
      cancelPointerEdit()
      setMeasuring(map)
    }}>서는 선 맞추기</Button>
  // What a room still needs after its layout is confirmed (a top-down room's missing player start has its own line).
  const placeFirst = [map.actors.length === 0 && !noPlayer && !entered && '주인공 없음', map.exits.length === 0 && '출입구 없음']
    .filter((line): line is string => !!line)
  const awaitingResult = !!currentVersion?.check?.sceneOpenedAt && !currentVersion.check.tried
  const playerStart = map.actors.filter(({ asset, tag }) => tag === 'player' && initial.actors[asset])
    .sort((a, b) => a.order - b.order)[0]
  const playerStartAlert = (noPlayer || (skipStart && !playerCount)) && !starts.length ? <div className="room-godot-line room-player-start">
    {!entered && <span className="room-chip">알림</span>}
    <span>{entered ? '다른 방에서 들어오는 방' : '주인공 시작 없음'} · 통행은 출입구에서 셈</span>
    {map.actors.every(actor => initial.actors[actor.asset]?.standin) ? <Button disabled={locked} onClick={() => chooseTool('place')}>캐릭터 놓기</Button>
      : choosePlayer ? <RoomPicks label="주인공 시작 캐릭터" value="" disabled={locked}
        picks={map.actors.flatMap((actor, index) => initial.actors[actor.asset]?.standin ? [] : [{ value: String(index), label: startLabel(index) }])}
        onPick={(value) => chooseStart(Number(value))} />
        : <Button disabled={locked} onClick={() => setChoosePlayer(true)}>이 방의 주인공 시작 정하기</Button>}
  </div> : playerStart && <RoomPlayerAttack key={JSON.stringify([gameId, playerStart.asset])}
    gameId={gameId} character={playerStart.asset} view={map.view === 'side' ? 'side' : 'top'} disabled={locked} />
  const tooHigh = useMemo(() => highPickups(checked, initial.actors, footprints, initial.props), [checked, initial.actors, footprints, initial.props])
  const threatened = useMemo(() => threatenedItems(map, footprints), [map, footprints])
  const unmarked = useMemo(() => unmarkedExits(map, initial), [map, initial])
  const fireWarning = fire && <div className="room-blocked-entry">
    <span className="room-chip" data-warn>모닥불 {cellLabel(fire.cell)} {fire.reason}</span>
    <Button type="button" disabled={locked} onClick={() => {
      game.publishDialog.current?.close()
      if (!fire.near) return showProblemCell(fire.cell, 'pass')
      updatePlacement({ ...map, rest: roomCellFoot(map, fire.near) })
    }}>{fire.near ? `${cellLabel(fire.near)}로 옮기기` : '통행 고치기'}</Button>
  </div>
  const nothingToCheck = !threatened.length && !fire && !entryWarnings.length && !goalBlock && !unmarked.length && !blockedEntrances.length && !passNotice && !unlinkedTilesets.length && !hasUrgent && playerCount <= 1 && !placeFirst.length
  const alerts = <>
    <RoomImportNotices actors={initial.actors} placed={map.actors.map(({ asset }) => asset)} savedAt={newestVersion?.savedAt}
      acknowledged={acknowledgedImports} onAcknowledge={acknowledgeImport} />
    {/* While a tried version waits for its result, the line beside this says so; 「알림 없음」 would contradict it. */}
    {nothingToCheck && (!noPlayer || entered) && !awaitingResult && <span className="room-reason">알림 없음</span>}
  </>
  const alertKeys = [
    ...newImportKeys(initial.actors, map.actors.map(({ asset }) => asset), newestVersion?.savedAt, acknowledgedImports),
    ...((noPlayer || (skipStart && !playerCount)) && !starts.length ? ['player start'] : []),
    ...(sceneOpenError ? [sceneOpenError] : [])
  ]
  // Over the room rather than in the line under it, where more than one would not fit.
  const checks = (!nothingToCheck || hasCodeHandoff) && <section className="room-checks" aria-label="확인할 것">
    {fireWarning}
    {threatened.map(({ index, cell, key, pass, seconds }) => <div key={index} className="room-blocked-entry">
      <span className="room-chip" data-warn>{key ? '열쇠를' : '아이템을'} 못 주울 수 있어요</span>
      <span>{seconds ? `${seconds}초 뒤` : '소품이 바뀌면'} 이 칸이 {pass === 'hazard' ? '위험해져요' : '막혀요'}</span>
      <Button disabled={locked} onClick={() => showProblemCell(cell)}>{cellLabel(cell)} 보기</Button>
    </div>)}
    {unmarked.length > 0 && <div className="room-blocked-entry">
      <span className="room-chip" data-warn>출입구 표시 없음</span>
      <span>{exitNames[unmarked[0]]}{unmarked.length > 1 && ' 외 ' + (unmarked.length - 1) + '곳'} · 파란 칸은 편집기에서만 보여요</span>
      <Button disabled={locked} onClick={() => {
        chooseTool('exit')
        setExitIndex(unmarked[0])
        setExitMode('select')
        setItemDetail(true)
      }}>출입구 표시 고르기</Button>
    </div>}
    {hasCodeHandoff && <div id={compatibilityId}>
      {compatibilityLine && <p className="caption">{compatibilityLine}</p>}
      <GameCodeHandoff gameId={gameId} room={name} draft={map} />
    </div>}
    {goalBlock && <div className="room-blocked-entry">
      <span className="room-chip" data-warn>막힌 도착지</span>
      <span>도착 범위에 갈 수 있는 칸이 없습니다.</span>
      {goalBlock.props && <Button disabled={locked} onClick={() => updatePlacement({ ...map, props: goalBlock.props! })}>
        {placementName(initial, map, { kind: 'prop', index: goalBlock.index })} · 다닐 수 있음으로 바꾸기
      </Button>}
    </div>}
    {entryWarnings.map(({ id, index, cell, reason }) => <div key={id} className="room-blocked-entry">
      <span className="room-chip" data-warn>{exitTitle(id, index)} · 도착 위치</span>
      <Button disabled={locked} onClick={() => showProblemCell(cell, 'pass')}>{cellLabel(cell)} 보기</Button>
      <span>{reason}</span>
    </div>)}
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
  const missingTriggers = (map.effects ?? []).filter(e => e.when === 'prop' && !map.props.some((p, i) => (p.change ?? p.timedChange) && (p.order ?? i) === e.prop))
  const hasInfo = missingTriggers.length > 0 || motionProblems.length > 0 || initial.warnings.length > 0 || !!initial.notices?.length || initial.tilesetReviews.length > 0 || keptPropCount > 0 ||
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
                const next = surroundRoom(current, wall, initial.wallSets, wallOccupancy(current, skipped, initial, footprints))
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
              }} picks={[{ value: '', label: `${autoCliff ? '자동 옆면 · 바닥색' : '임시 옆면 · 색 블록'} · 한 단 ${map.version === 3 ? map.heightStep : map.tileSize / 2}px` },
                ...(faceName && !Object.hasOwn(initial.wallSets, faceName) ? [{ value: faceName, label: `${faceName} · 파일 없음`, disabled: true }] : []),
                ...wallNames.map((id) => {
                  const faces = initial.wallSets[id], why = facesWhy(id)
                  return { value: id, label: `${faces.displayName || id} · ${why ?? `한 단 ${heightFaceStep(faces, map.tileSize)}px`}`, disabled: !!why }
                })]} />
            </div>
            {map.version === 3 && !faceName && background.smoothCliff && savedHeightColors &&
              <Button variant="text" disabled={locked} onClick={() => {
                const current = latest.current
                if (current.version !== 3) return
                const { autoHeightColors, ...manual } = current
                updatePlacement(autoHeightColors ? manual : { ...manual, autoHeightColors: true })
              }}>{map.autoHeightColors ? '저장한 색으로 돌아가기' : '옆면을 자동 색으로'}</Button>}
            {!validFaces && <p className="room-tool-hint">임시 옆면을 고르거나 쿼터뷰 벽 세트를 가져오세요.</p>}
            {map.version === 3 && otherStep !== null && <>
              <p className="room-tool-hint">한 단 {map.heightStep}px · 옆면 「{initial.wallSets[faceName].displayName || faceName}」 {initial.wallSets[faceName].box ? '한 단' : '낮은 조각'} {otherStep}px · 다름</p>
              <Button variant="text" disabled={locked} onClick={() => {
                const current = latest.current
                if (current.version === 3) updatePlacement({ ...current, heightStep: otherStep })
              }}>한 단 {otherStep}px로 바꾸기</Button>
            </>}
            {initial.wallSetProblems.map((message) => <p className="room-tool-hint" key={message}>{message}</p>)}
            {(!validFaces || !faceName) && onNewRoomAsset && <Button variant="text" disabled={locked}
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
          {pass === 'hazard' && <>
            <Button disabled={locked} aria-pressed={!!map.hazard} onClick={() => {
              const { hazard, ...rest } = latest.current
              updatePlacement(hazard ? rest : { ...rest, hazard: { hero: 1, enemy: 'fall' } })
            }}>밀린 적이 빠짐</Button>
            {map.hazard && <>
              <StageValue label="주인공이 잃을 하트" value={map.hazard.hero} text={`주인공 하트 ${map.hazard.hero}개 잃음`} disabled={locked}
                onChange={(value) => updatePlacement({ ...latest.current, hazard: { ...map.hazard!, hero: Math.max(0, Math.round(value)) } })} />
              <RoomPicks label="빠질 때 이펙트" value={map.hazard.effect ?? ''} disabled={locked} picks={effectPicks(initial)}
                onPick={id => updatePlacement({ ...latest.current, hazard: { ...map.hazard!, effect: id || undefined } })} />
              <RoomPicks label="빠질 때 소리" value={map.hazard.sound ?? ''} disabled={locked} picks={soundPicks(goalShow, map.hazard.sound, '없음')}
                onPick={id => updatePlacement({ ...latest.current, hazard: { ...map.hazard!, sound: id || undefined } })} />
            </>}
            <p className="room-tool-hint">이 방의 모든 위험 칸에 적용됩니다. 주인공은 들어온 자리로 돌아옵니다.</p>
          </>}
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
    <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={renamed ?? title ?? name}
      meta={`${startRoom?.start ? '시작 방 · ' : startRoom?.tried ? `시작 방(${startRoom.tried}판 해 보기 장면) · ` : ''}${viewName} · ${roomDimensionLabel(map).replace(' / ', ' · ')} · 한 칸 ${map.tileSize}px${reference ? ` · 캐릭터 기준 키 ${reference}px` : ''} · 캐릭터 ${map.actors.length} · 출입구 ${map.exits.length} · 소품 ${map.props.length}`}
      status={justPublished ? { word: published ? justPublished === 'again' ? '게임에 다시 넣었습니다' : '게임에 넣었습니다' : '게임에 넣는 동안 바뀐 작업 파일을 엶', rest: addonNote || `${versionLine} · ${gameLine}`, live: true, wrap: true }
        : materialChanges.length ? { word: roomMaterialNotice(materialChanges), rest: versionLine, wrap: true }
          : { word: versionLine, rest: gameDifference ? `${gameLine} · ${gameDifference}` : gameLine, wrap: !!gameDifference }}
      actions={<>{actions}
        {registered && !actions && onRoomCreated &&
          <Button disabled={locked} onClick={() => setCreatingRoom(true)}>이 방으로 새 방 만들기</Button>}
        <Button variant={!approvalPending && !publishFirst ? 'primary' : undefined}
          disabled={locked || makingScene || !!sceneOpening || (!currentVersion && !!exitHeightProblem)}
          title="바뀐 방을 모두 게임에 넣고 이 방에서 시작합니다"
          aria-description={!currentVersion ? exitHeightProblem : undefined} onClick={() => void tryInGodot()}>Godot에서 해 보기</Button>
        <Button variant="icon" icon={<Icon name="folder" />} aria-label="Godot 장면 폴더 열기"
          title={scene ? 'Godot 장면 폴더 열기' : '장면 없음'} disabled={!scene}
          onClick={() => { if (scene) void window.wb.revealInFinder(gameId, scene.path) }} />
        <div className="room-more">
        <Button aria-expanded={moreOpen} aria-controls={moreId} onClick={() => setMoreOpen(!moreOpen)}>그 밖의 일</Button>
        {moreOpen && <>
          <div className="room-more-shade" onClick={() => setMoreOpen(false)} />
          <div className="room-more-panel" id={moreId} role="group" aria-label="그 밖의 일">
            <Button disabled={!registered || publishing} disabledReason={!registered ? '먼저 방을 게임에 넣어 주세요.' : undefined}
              onClick={() => { setMoreOpen(false); setFilmOpen(true) }}>영상으로 보내기</Button>
            <Button disabled={locked || saving} onClick={() => { setMoreOpen(false); setRenaming(true) }}>방 이름 바꾸기</Button>
            <Button disabled={locked || saving} onClick={openRoomResize}>방 크기 바꾸기</Button>
            <Button onClick={() => onReload()}>최신 방 다시 읽기</Button>
            <p className="room-reason">{reloadHint}</p>
            {tabs && <div onClick={() => setMoreOpen(false)}>{tabs}</div>}
            <p className="room-reason">Delete 빼기 · ⌘/Ctrl+Z 되돌리기 · ⇧⌘/Ctrl+Z 다시 하기 · 방향키와 Enter로 칸 고르기</p>
          </div>
        </>}
      </div></>} />
    <RoomRepaint gameId={gameId} name={name} initial={initial} map={map} sources={pictureSources}
      suggestedColor={suggestedColor} changeBackdrop={backdrop => updatePlacement({ ...latest.current, backdrop })}
      fresh={!registered && !newestVersion && !needsPassCheck} open={repaintOpen} setOpen={setRepaintOpen}
      disabled={locked || pictureImporting} settle={async () => await settled() ? save.current.revision : null}
      saveVersion={saveVersion} replace={(id, result) => {
        if (map !== latest.current) return null
        if (!updatePlacement(replaceRepaint(map, id, result.picture))) return null
        setPictureSources(prev => ({ ...prev, [result.picture.id]: result.image }))
        setActivePicture(result.picture.id)
        setCameraPreview(false)
        return latest.current
      }} undo={() => void undoOrRedo('undo')} brush={point => { setTurn(0); showProblemCell(point, 'pass') }} />
    <RoomPropFlip map={map} room={initial} disabled={locked} change={updatePlacement} />
    {wallChange && <p className="room-message" role="status">{wallChange} <Button disabled={locked}
      onClick={() => void checkWalls(true)}>벽 세트 다시 읽기</Button></p>}
    {renaming && <RenameDialog asset={{ gameId, name, source: 'make' }} dir={`art/make/${name}`} name={renamed ?? title ?? name}
      onClose={() => setRenaming(false)} save={async (value) => {
        const result = await window.wb.makerRename(gameId, name, value)
        if (result.ok) setRenamed(value.trim())
        return result
      }} />}
    {filmOpen && <RoomFilm gameId={gameId} name={name} changed={!nothingToPublish} close={() => setFilmOpen(false)} />}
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
    <RoomPublishDialog game={game} gameId={gameId} name={name} title={renamed ?? title ?? name} room={initial} map={map}
      disabled={locked || saving || acknowledgingResize || !!publishBlocked} needsPassCheck={needsPassCheck} footingWarning={footingWarning}
      fireWarning={fireWarning} heightProblem={heightRegistrationProblem} hasCodeHandoff={hasCodeHandoff} compatibilityLine={compatibilityLine} />
    {playStops && <PlayStops gameId={gameId} play={playStops} onClose={() => setPlayStops(null)}
      onSkip={() => void tryInGodot(playStops.stopped.map(({ room }) => room))}
      onOpen={(room) => {
        setPlayStops(null)
        if (room === name) askPublish()
        else onOpenMaterial?.(room)
      }} />}
    <RegistrationBackups gameId={gameId} backups={registrationBackups} />
    {newRoom && <NewRoomForm gameId={gameId} source={name} {...newRoom} reference={{ title, room: initial, map: stageMap, ...frame }}
      sourceSize={map.size} floorName={newRoomFloorName} perimeterWalls={perimeterWallCount(map)} waitForSource={waitForSource} />}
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
        <Button variant="segment" aria-pressed={tool === 'goal'} onClick={() => chooseTool('goal')}>목표</Button>
      </div>
      {wallView(map.view) && !wallNames.length && <span className="room-reason">벽 세트 없음</span>}
      {toggle('칸 맞춤', snap, setSnap)}
      <div className="room-addon-slot">
        {showAddonUpdate ?
          <PlayAddonUpdate gameId={gameId} addon={addon} outside={map.view === 'quarter'} install anyOld={oldAddon}
            features={addonFeatures} wallReasons={wallReasons} onUpdated={(note, state) => addonUpdated(note, state.outsideFloor)}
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
          {map.view === 'quarter' && toggle('방 밖 밝게', !!map.brightOutside, (next) => {
            const { brightOutside: _, ...rest } = latest.current
            updatePlacement(next ? { ...rest, brightOutside: true } : rest)
          }, locked)}
          <div className="room-bar-pair">
            <label className="room-bar-pair room-bar-label">방 바깥 색
              <ColorInput disabled={locked} value={map.backdrop ?? initial.clearColor ?? '#000000'}
                change={backdrop => updatePlacement({ ...latest.current, backdrop })} />
            </label>
            {suggestedColor && <Button disabled={locked || map.backdrop === suggestedColor} title={`그림 가장자리에서 가장 많은 색 ${suggestedColor}`}
              onClick={() => updatePlacement({ ...latest.current, backdrop: suggestedColor })}>
              <span className="room-edge-swatch" style={{ background: suggestedColor }} /> 추천
            </Button>}
            <Button disabled={locked || map.backdrop === plainBackdrop} onClick={() => {
              const { backdrop: _, ...rest } = latest.current
              updatePlacement(plainBackdrop ? { ...rest, backdrop: plainBackdrop } : rest)
            }}>기본값</Button>
          </div>
          {map.view === 'side' && toggle('그림이 닿으면 줍기', !!map.touchPickup, (next) => updatePlacement({ ...latest.current, touchPickup: next }), locked)}
          {toggle('발밑 그림자', !!map.footShadows, (next) => updatePlacement({ ...latest.current, footShadows: next }), locked)}
          {map.footShadows && toggle('높이에 따라 줄이기', !!map.shadowLift, (next) => updatePlacement({ ...latest.current, shadowLift: next }), locked)}
          {map.view === 'top-down' && map.footShadows && toggle('매끈한 그림자 납작하게', !!map.flatShadows, (next) => updatePlacement({ ...latest.current, flatShadows: next }), locked)}
          {toggle('격자', grid, setGrid)}
          {toggle('통행 보기', passOpacity > 0, showPass)}
          {toggle('길과 폭', paths, setPaths)}
          {toggle('크기 보기', sizeView, setSizeView)}
          {toggle('움직임 보기', showMotion, (next) => {
            // An item that plays once shows its cuts again.
            if (next && (map.effects?.length || map.items?.some(({ asset }) => initial.items?.[asset]?.layers?.some(({ once }) => once)))) motionClock.set(0)
            setShowMotion(next)
          })}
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
          <RoomTerrainOrder map={map} motionTerrains={motionTerrains} disabled={locked} latest={latest} edit={edit} remember={remember} onLayersOff={turnLayersOff}>
            {ground.missingOverlays.map(({ terrain: upper, under }) => <p className="room-tool-hint room-order-notice" role="status" key={`${upper},${under}`}>
              {overlayNotice(terrainNameById(map, upper), terrainNameById(map, under))}
            </p>)}
            {ground.missingJunctionOverlays.map(({ terrain, corners }) => <p className="room-tool-hint room-order-notice" role="status" key={terrain}>
              세 지형 이상이 만나는 모서리 {corners}곳에 {terrainNameById(map, terrain)} 덮개 타일셋이 필요합니다
            </p>)}
            {(ground.missingOverlays.length > 0 || ground.missingJunctionOverlays.length > 0) && <p className="room-tool-hint">
              aixel에서 덮개마다 새 타일셋을 만들고 위쪽은 해당 재질, 아래쪽 바탕은 「빈 곳」으로 골라 게임에 보내세요.
            </p>}
            {blockedNotices.map(({ key, text }) => <p className="room-tool-hint room-order-notice" role="status" key={key}>
              {text}
            </p>)}
          </RoomTerrainOrder>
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
        {activeWave && <div className="room-wave-title"><b>무리 {activeWave}</b>
          등장 위치 {waveSpots(map).length}곳 중 {waveSpots(map).filter(a => a.spawn.waveNos?.includes(activeWave)).length}곳</div>}
        <div className="room-stage-shell">
          {!aligning && checkLedges && (ledges.length > 0 || showLedges) && <div className="room-ledge-note" title="윗면과 바로 위 배경을 네 줄씩 비교합니다. 밝기 차이가 20 미만인 칸을 표시합니다.">
            <Button aria-pressed={showLedges} onClick={() => setShowLedges(!showLedges)}>
              배경에 묻힌 윗면 {ledges.length}칸 · {showLedges ? '숨기기' : '보기'}
            </Button>
            {showLedges && <>
              <span>{backLayer ? '배경 밝기를 낮추면 땅과 인물은 그대로입니다.' : '해를 내리면 땅도 어두워집니다.'}</span>
              {backLayer && <Button onClick={() => {
                chooseTool('picture')
                setCameraPreview(false)
                setSingleLayer(false)
                setActivePicture(backLayer.id)
              }}>배경 밝기 조절</Button>}
            </>}
          </div>}
          {aligning && boardRef.current && <RoomFloorLine key={floorPicture.id} board={boardRef.current} room={map} floor={floorY} picture={floorPicture}
            name={floorGroup ? layerName(floorGroup) : pictureName(floorPicture.id)} sources={pictureSources} screen={initial.viewport}
            labelX={floorLabelX(Math.max(0, -stageView.x), Math.min(map.size[0] * map.tileSize * zoom, stageView.width - stageView.x),
              displayed.filter(sprite => sprite.kind === 'actor'), zoom)}
            sender={floorCard?.app === 'aixel-paint' ? 'Paint' : 'aixel'}
            initialY={standingLine(floorPicture, pictureSources[floorPicture.id]?.image.height ?? 0, suggestedY)}
            zoom={zoom} walls={initial.wallSets} footprints={footprints} onApply={updatePlacement} onClose={() => setMeasuring(undefined)} />}
          {!aligning && showDepth && grouped?.background && <div className="room-depth-actions">
            <strong>{pictureName(grouped.id)} · 겹 {map.pictures?.filter(row => row.background?.assetId === grouped.background?.assetId).length}장</strong>
            <Button aria-pressed={walking} onClick={() => { setCameraPreview(true); setWalking(!walking) }}>{walking ? '멈추기' : '걸어 보기'}</Button>
            <Button aria-pressed={singleLayer} onClick={() => { setSingleLayer(!singleLayer); setCameraPreview(false) }}>겹 하나씩</Button>
            {floorButton}
            {!singleLayer && groupId && backs.length > 0 && <PictureBrightness value={backs[0].brightness} disabled={locked}
              mixed={backs.some(row => row.brightness !== backs[0].brightness)} onChange={value => updatePlacement({
                ...map, pictures: backgroundBrightness(map.pictures ?? [], groupId, value),
              })} />}
            {selectedPicture?.background && !singleLayer && <Button disabled={locked} onClick={removePicture}>배경 지우기</Button>}
            {singleScreen && <>
              <span role="status">방이 한 화면 크기라 배경이 움직이지 않음</span>
              <Button disabled={locked || saving} onClick={openRoomResize}>방 크기 바꾸기</Button>
            </>}
            {warnings.hidden.length > 0 && <span>{warnings.hidden.map(layerName).join(', ')} · 이 방에서는 안 보임</span>}
            {warnings.covered.some(c => c.lower === null)
              ? <span>내리면 다른 부분이 가려집니다. 겹 하나씩에서 옮기세요.</span>
              : warnings.covered.length > 0 && <Button disabled={locked} onClick={() => updatePlacement({
              ...map, pictures: map.pictures?.map(row => {
                const cover = warnings.covered.find(c => c.id === row.id)
                return cover?.lower ? { ...row, at: [row.at[0], row.at[1] + cover.lower] } : row
              })
            })}>주인공 가림 · 아래로 내리기</Button>}
          </div>}
          <div className="room-stage" style={heldStage ? { flex: 'none', width: heldStage[0], height: heldStage[1] } : undefined}
            ref={stageRef} onPointerDown={(event) => {
            // The dark margin around the room is empty in every tool.
            if (event.target instanceof HTMLElement && event.target.matches('.room-stage, .room-stage-pad') && event.button < 2) startPanning(event)
          }} onDragOver={(event) => {
            if (!locked && event.dataTransfer.types.includes(roomSoundDrag)) {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
              event.currentTarget.dataset.soundOver = ''
            }
            if (!pictureCard || locked || !boardRef.current) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'copy'
            setPictureDrop(mapPoint(event))
          }} onDragLeave={(event) => { delete event.currentTarget.dataset.soundOver; setPictureDrop(null) }} onDrop={(event) => {
            delete event.currentTarget.dataset.soundOver
            const sound = event.dataTransfer.getData(roomSoundDrag)
            if (sound && !locked) { event.preventDefault(); putSound(sound) }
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
              style={{ width: initial.viewport[0] * zoom, height: initial.viewport[1] * zoom, background: initial.clearColor,
                ...(showDepth && { margin: 'auto', marginTop: Math.max(0, (stageSize[1] - initial.viewport[1] * zoom) / 2) }) }}>
              {roomArt(pictureCamera, cameraMargin, roomOrigin, cameraSpan)}
            </div> : <div className="room-stage-pad" style={{ paddingTop: picturePadTop, paddingLeft: picturePadLeft }}>
              <div className="room-board" ref={boardRef} style={{ width: width * zoom, height: height * zoom, background: initial.clearColor }}>
                {!showOriginal && roomArt(roomOrigin, stageMargin, [-padSide, -padTop], stageSpan)}
                {warnings.covered.flatMap(({ id, feet }) => feet.map(([x, y]) => <span key={id + x + ':' + y}
                  className="room-depth-cover" style={{ left: x * zoom, top: (y - bodyHeight) * zoom, width: map.tileSize * zoom, height: bodyHeight * zoom }} />))}
                {(turnable || strokeTurn !== null) && <span className="room-dimensions"><span role="status" aria-label="방향">{roomTurnLabel(r, turn,
                  strokeTurn !== null || turnTool ? null : tool === 'picture' ? '방 그림' : tool === 'height' ? '높이' : '낙서')}</span></span>}
                {!showOriginal && displayed.map(({ prop, screenAt, x, y, scale, kind, index }) => {
                  if (kind === 'wall') return null
                  const selected = ghost?.selected.kind === kind && ghost.selected.index === index || moving && drag?.item.kind === kind && drag.item.index === index
                  return <div className="room-guides" key={`${kind}:${index}`}>
                    {kind === 'prop' && tool === 'place' && (selected || index === (item?.kind === 'prop' ? item.index : -1) || groupKeys.has(pickKey({ kind, index }))) &&
                      <PropBlockGuide map={visual} prop={visual.props[index]} art={initial.props[visual.props[index].name]} zoom={zoom} />}
                    {(layers.feet.visible || selected) && <span className="room-foot" style={{ left: screenAt[0] * zoom, top: screenAt[1] * zoom }} />}
                    {layers.collision.visible && prop.collision && <span className="room-collision" style={{
                      left: (x + prop.collision.x * scale) * zoom, top: (y + prop.collision.y * scale) * zoom,
                      width: prop.collision.width * scale * zoom, height: prop.collision.height * scale * zoom
                    }} />}
                  </div>
                })}
                {tool === 'exit' && map.exits.map(({ cell, id }, index) => <CellOutline key={id} map={stageMap} cell={viewCell(cell)} zoom={zoom}
                  className={exitIndex === index ? 'room-cell selected' : 'room-cell exit'} />)}
                {fire && <CellOutline map={stageMap} cell={viewCell(fire.cell)} zoom={zoom} className="room-cell exit-conflict" />}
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
                {planSketch?.map(({ area, color, label }, index) => <RoomAreaMark key={index} map={stageMap} area={viewArea(area)} zoom={zoom} label={label} color={color} />)}
                {goalStageArea && <RoomAreaMark map={stageMap} area={goalStageArea} zoom={zoom} label="도착 범위" rise={heightCellRise(stageMap, [goalStageArea[0], goalStageArea[1]])} />}
                {marquee && <span className="room-marquee" style={{ left: Math.min(marquee.from[0], marquee.to[0]) * zoom, top: Math.min(marquee.from[1], marquee.to[1]) * zoom,
                  width: Math.abs(marquee.to[0] - marquee.from[0]) * zoom, height: Math.abs(marquee.to[1] - marquee.from[1]) * zoom }} />}
                {pickedCell && <CellOutline cell={pickedCell.seen} map={stageMap} zoom={zoom} className="room-cell room-picked-cell" />}
                <RoomOverlay map={stageMap} zoom={zoom} above={above} grid={grid && !showOriginal}
                  platforms={passOpacity ? noCells : emptyPlatforms}
                  problemCells={passOpacity > 0 ? stageProblemCells : noCells} hitPadding={canInspectPlacement ? hitPadding : undefined}
                  showSlip={tool === 'terrain' && map.view !== 'side' && !inspectingDoodle} passOpacity={passOpacity} hazardCell={guideCell && map.pass[guideCell[1]]?.[guideCell[0]] === '!' ? guideCell.join() : ''} heightLabels={tool === 'height' ? map : null}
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
                {stroke.current && <BrushGuide map={stageMap} zoom={zoom}
                  from={viewCell(stroke.current.from)} to={viewCell(stroke.current.to)} />}
                {paths && !showOriginal && <RoomPaths gameId={gameId} map={routeMap} stage={visual} viewCell={viewCell}
                  actors={initial.actors} props={initial.props} registered={registeredPlayer} zoom={zoom} above={above}
                  enemy={[hoverItem, tool === 'place' ? item : null].find(entry =>
                    entry?.kind === 'actor' && isFighter(transient.actors[entry.index]?.tag))?.index} />}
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
                {!aligning && !inspectingDoodle && tool === 'picture' && (['back', 'front'] as const).flatMap((layer) =>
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
                {!aligning && !inspectingDoodle && !showOriginal && !r && strokeTurn === null && <RoomEdges map={map} zoom={zoom} pull={edgePull} pulled={pulled} disabled={locked}
                  onKeyDown={shortcuts} onDrag={dragEdge}
                  onDrop={(side, dx, dy) => dropEdge(side, keptCells(map, side, pulledFrom(side) + pulledCells(map, side, dx, dy, zoom)))}
                  onCancel={() => setEdgePull(null)}
                  onStep={(side, cells) => dropEdge(side, keptCells(map, side, pulledFrom(side) + cells))} />}
              </div>
            </div>}
          </div>
          <div ref={actorOverlays} className="room-stage-overlays" style={{ width: stageView.width, height: stageView.height }}>
            {timeAreas.length > 0 && <svg aria-hidden="true" className="room-time-areas" width="100%" height="100%">
              <mask id={timeMaskId}>
                <rect width="100%" height="100%" fill="white" />
                {actorMarks.map(({ box }, i) => <rect key={i} {...box} rx={Math.min(box.width, box.height) / 4} fill="black" />)}
              </mask>
              <g mask={`url(#${timeMaskId})`}>
                <g transform={`translate(${stageView.x} ${stageView.y}) scale(${zoom})`}>
                  {timeAreas.map(({ color, fill, outline }, i) => <g key={i}>
                    <path d={fill} fill={color} fillOpacity={0.15} />
                    <path d={outline} stroke={color} strokeWidth={1.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                  </g>)}
                </g>
              </g>
            </svg>}
            {timeAreas.map(({ color, seconds }, i) => <span key={i} className="room-time-mark" style={{ background: color }}>{seconds}초</span>)}
            {canInspectPlacement && hoverItem && hoverBox && visibleBox(hoverBox) && <>
              <StageMark box={hoverBox} />
              {(!nameTags || hoverTime) && <StageTag box={hoverBox} bounds={stageView}>{placementName(initial, map, hoverItem)}{hoverTime && ` · ${hoverTime}초`}</StageTag>}
            </>}
            {pickedSprite && item && selectedEffect?.when === 'near' && <EffectZone
              {...stageBox(pickedSprite.screenAt[0], pickedSprite.screenAt[1], 0, 0)} zoom={zoom} view={map.view} radius={selectedEffect.radius}
              disabled={locked} change={radius => updatePlacement({ ...map, effects: map.effects?.map((e, i) => i === item.index ? { ...selectedEffect, radius } : e) })} />}
            {canInspectPlacement && item && itemBox && visibleBox(itemBox) && <StageMark box={itemBox} selected />}
            {groupBoxes.map((box, index) => visibleBox(box) && <StageMark key={`group:${index}`} box={box} selected />)}
            {!!tooHigh.size && marksShown && !goalShow.showing && layerOpacity('item') > 0 && sprites.map(sprite => {
              if (sprite.kind !== 'item' || !tooHigh.has(sprite.index)) return null
              const box = placementStageBox(sprite)
              return visibleBox(box) && <StageTag key={sprite.index} box={box} bounds={stageView}>
                <span className="room-chip" data-warn>뛰어도 닿기 어려워요</span>
              </StageTag>
            })}
            {tool === 'goal' && !taskMode && marksShown && !goalShow.showing && sprites.map((sprite) => {
              const counted = sprite.kind === 'item' && !!goal?.item && map.items?.[sprite.index]?.asset === goal.item && canGather(map.items[sprite.index])
              const moves = sprite.kind === 'prop' && sprite.index === goalProp
              const box = (counted || moves) && layerOpacity(sprite.kind) > 0 && placementStageBox(sprite)
              return box && visibleBox(box) && <span key={`goal:${sprite.kind}:${sprite.index}`}>
                <StageMark box={box} selected={moves} />
                {moves && <StageTag box={box} bounds={stageView}>{goal?.state ? '도착하면 바뀜' : '성공하면 움직임'}</StageTag>}
              </span>
            })}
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
              return visibleBox(box) && <span key={`exit:${id}`} className="room-name-tag" data-actor-label="" style={{ left: box.x + box.width / 2, top: box.y }}>{exitTitle(id, index)}{entry.opens === 'task' && ' · 목표를 이루면 열림'}{roomExitPicture(entry, preview) === 'lockedFrame' && ' · 잠김'}{endsGame(entry) && ' · 게임 끝'}</span>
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
              const drop = (visual.props[sprite.index]?.change ?? visual.props[sprite.index]?.timedChange)?.drop, held = drop && initial.items?.[drop.asset]
              if (!held && heldOver !== sprite.index) return null
              const box = placementStageBox(sprite)
              return box && visibleBox(box) && <span key={`held:${sprite.index}`} className="room-holder" data-over={heldOver === sprite.index || undefined}
                style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
                {heldOver === sprite.index ? <span className="room-holder-note">안에 넣기</span>
                  : held && <span className="room-held-mark" title={`안에 든 것 · ${roomAssetName(initial, { kind: 'item', name: drop.asset })}`}><RoomThumb image={held.image} display={held.display} size={20} /></span>}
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
                  : line && activeWave ? <span className="room-wave-pin" data-off={!line.waveNos?.includes(activeWave)}>
                    <b>{waveSpots(visual).findIndex(a => a.spawn === line) + 1}</b>
                  </span> : line && map.waveWaitMs ? <span className="room-held-mark room-spawn-mark">{line.list.length}마리 · 무리</span>
                  : line && <span className="room-held-mark room-spawn-mark" title="차례로 나오는 적">{line.list.length}마리 · {line.nextWhenLeft === undefined ? `${line.gapMs / 1000}초마다` : `최소 ${line.gapMs / 1000}초`}</span>}
                {talk && <span className="room-held-mark" title={talk.lines[0]}>💬 {talk.lines.length}</span>}
                {ends && <span className="room-held-mark" title="쓰러뜨리면 게임 끝">🏁 게임 끝</span>}
              </span>
            })}
            {fighterPlain && pickAnchor && pickedActor && item && selectedSprite && (() => {
              const box = placementStageBox(selectedSprite), foot = stageBox(selectedSprite.screenAt[0], selectedSprite.screenAt[1], 0, 0)
              const [zero, across, down] = [[0, 0], [1, 0], [0, 1]].map(([x, y]) => mapCellPosition(stageMap, x, y))
              const axis = ([x, y]: Point): Point => [(x - zero[0]) * zoom, (y - zero[1]) * zoom]
              return box && <RoomFighterControls key={item.index} override={pickedActor.override} plain={fighterPlain} lunge={!!pickedActor.lunge} box={box} foot={foot} left={pickedActor.facing === 'left'}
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
                  : roomAssetName(initial, { kind: kind === '소품' ? 'prop' : kind === '이펙트' ? 'effect' : kind === '아이템' ? 'item' : 'actor', name: id })}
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
            {groupAnchor && !moving && !edgePull && !marquee && <RoomPopup key="group" box={groupAnchor} bounds={stageView} label="함께 고른 것" onKeyDown={shortcuts}
              propGroup={propGroup} avoid={hero ? placementStageBox(hero) : undefined}>
              <RoomItemGroupFields map={map} room={initial} group={group} disabled={locked} change={updateActors} remove={removeGroup}
                nudge={(dx, dy) => updatePlacement(shiftGroup(map, group, turnedStep(dx, dy)))} />
            </RoomPopup>}
            {pickAnchor && !edgePull && <RoomPopup key={item ? `${item.kind}:${item.index}` : pickedExit?.id ?? pickedCell?.cell.join()} box={pickAnchor} bounds={stageView}
              label="고른 것" onKeyDown={shortcuts}>
              {tool === 'place' && item ? <RoomItemFields onWaves={() => { chooseTool('goal'); setGoalMode('task'); setWave(1) }} changePreview={{ showing: showChange, toggle: () => setShowChange(value => !value) }}
                onTalk={setTalkOpen} key={`${item.kind}:${item.index}`} map={map} room={initial} item={item} frame={frame} title={name} gameId={gameId}
            pickupEffect={item.kind === 'item' && <PickupEffect query={pickups} room={initial} gameId={gameId} asset={map.items?.[item.index]?.asset}
              disabled={locked} onNotice={setNotice} preview={id => setFlash(id && selectedSprite ? {
                id, start: performance.now(), index: item.index, at: pickupCenter(selectedSprite, showMotion ? motionClock.time() : undefined)
              } : null)} />}
            at={selectedSprite?.at} cell={pickedItemCell} offCentre={pickedOffCentre}
            move={(at) => updatePlacement(moved(map, item, at, cellAt(at), false, footprints, initial.props))} nudge={nudge}
            change={updateActors} front={changeFront} disabled={locked} detail={itemDetail} onDetail={setItemDetail} duplicate={duplicate} remove={remove}
            placedNote={item.kind === 'actor' && lostEnd === item.index ? '「쓰러뜨리면 게임 끝」 지워짐 · 놓은 적이나 보스에만 정할 수 있음' : justPlaced?.kind === item.kind && justPlaced.index === item.index
              ? '방에 놓음' : undefined} flies={fighterPlain?.fly} noAttack={fighterPlain?.noAttack} onPlayer={(from, to, everyRoom) => void replaceRoomPlayer([from], to, everyRoom)} />
                : pickedExit ? <>
              <div className="room-popup-row">
                <strong className="room-picked-name">{exitTitle(pickedExit.id, exitIndex ?? 0)}</strong>
                <StageValue label="문 너비" value={pickedExit.width ?? 1} text={`문 너비 ${pickedExit.width ?? 1}칸`} disabled={locked}
                  onChange={value => updateExit({ width: Math.round(value) > 1 ? Math.min(Math.round(value), Math.max(...map.size)) : undefined })} />
                {opening && opening !== (pickedExit.width ?? 1) &&
                  <p className="room-tool-hint">뚫린 곳 {opening}칸 · 문으로 쓰는 곳 {Math.min(opening, pickedExit.width ?? 1)}칸</p>}
                <RoomExitConditionFields exit={pickedExit} hasTask={!!map.task} switches={switchChoices} disabled={locked} change={updateExit} />
                <RoomExitEnd key={pickedExit.id} exit={pickedExit} rooms={initial.linkRooms ?? []} items={initial.items} disabled={locked} change={(end) => void endAtExit(pickedExit.id, end)} />
                <Button disabled={locked} onClick={removeExit}>출입구 빼기</Button>
                <Button aria-expanded={itemDetail} onClick={() => setItemDetail(!itemDetail)}>자세히</Button>
              </div>
              {exitLinkNotice.filter(({ ids }) => ids.includes(pickedExit.id)).map(({ text }) =>
                <p key={text} className="room-tool-hint" role="status">{text}</p>)}
              {itemDetail && <div className="room-picked-body">
              <p className="room-tool-hint">칸 {cellLabel(pickedExit.cell)}</p>
              {unmarked.includes(exitIndex ?? -1) && <p className="room-tool-hint" role="status">게임에서도 보이게 하려면 바닥 이펙트나 문 그림을 고르세요</p>}
              <div className="room-pick-line">바닥 이펙트 · 계속 반복
                <RoomPicks label="바닥 이펙트" value={pickedExit.markerEffect ?? ''} disabled={locked}
                  picks={effectPicks(initial)} onPick={id => updateExit({ markerEffect: id || undefined })} />
              </div>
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
              {(pickedExit.link || pickedExit.end || pickedExit.arrival) && <details className="room-arrive-exit">
                <summary>도착 연출{pickedExit.arrival ? ' · 사용 중' : ''}</summary>
                <ArrivalFields map={map} room={initial} value={pickedExit.arrival ?? {}} end={endsGame(pickedExit)} show={goalShow} disabled={locked} onChange={patch => {
                  if (goalShow.showing) goalShow.stop()
                  const next = { ...pickedExit.arrival, ...patch }
                  updateExit({ arrival: Object.values(next).some(value => value !== undefined) ? next : undefined })
                }} />
              </details>}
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
                  <dd>{checked.pass[pickedCell.cell[1]][pickedCell.cell[0]] !== pickedCell.pass ? gapHint : problemKeys.has(pickedCell.cell.join())
                    ? checked !== map ? gapHint : <><span className="room-chip" data-warn>문제</span> <strong>{reachability?.start}에서 갈 수 없음</strong></>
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
                  ? checked !== map ? '' : `둘레가 막혀 ${reachability?.start}에서 올 길 없음 · 둘레 칸 하나를 열거나 이 칸 막기`
                  : ''}</p>
              </div>}
            </RoomPopup>}
            {!aligning && tool === 'picture' && selectedPicture && (!selectedPicture.background || singleLayer) && shownPicture && pictureSources[selectedPicture.id]?.image && !cameraPreview && !inspectingDoodle && (() => {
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
              return visibleBox(box) && <span className="room-chip room-problem-tag" data-warn style={{ left: box.x + box.width, top: box.y }}>{checked !== map ? gapHint : `문제 · 갈 수 없는 칸 ${problemCells.length}칸`}</span>
            })()}
          </div>
          {/* The notes over the stage share one row that wraps, so none covers another, and pointers pass
              through all of it but the offer's button. */}
          {(stageNote || stageOffer || platformFloor || passOpacity > 0) && <div className="room-stage-notes">
            {(stageNote || stageOffer || platformFloor) && <div className="room-stage-notes-left">
              {stageNote && <p className="room-stage-note room-stage-note-left" role="status">{stageNote}</p>}
              {platformFloor && <div className="room-stage-offer">
                <Button disabled={locked} onClick={paintPlatforms}>발판 {emptyPlatforms.length}칸에 「{terrainNameById(map, platformFloor.id)}」 칠하기</Button>
              </div>}
              {/* Offered over the stage where the color blocks show, in a spot that does not move anything. */}
              {stageOffer && <div className="room-stage-offer">
                <span role="status">{colorBlockFloor ? '바닥 전체 · 색 블록' : layerOffer}</span>
                {!colorBlockFloor && <Button disabled={locked} onClick={turnLayersOn}>층으로 겹쳐 그리기</Button>}
              </div>}
            </div>}
            {passOpacity > 0 && !stageNote && <p className="room-stage-note room-stage-note-right">
              다닐 수 있음 {passCounts.walk}칸 · × 막힘 {passCounts.block}칸
              {(map.view === 'side' || passCounts.platform > 0) && ` · 발판 ${passCounts.platform}칸`}{passCounts.hazard > 0 && ` · 위험 ${passCounts.hazard}칸`}
              {problemCells.length > 0 && ` · 노랑 점선 = ${checked !== map ? '확인할 칸' : '갈 수 없는 칸'} ${problemCells.length}칸`}
            </p>}
          </div>}
          {(hasUrgent || starts.length > 0) && <section className="room-card room-alerts room-stage-alerts" aria-label="알림" ref={urgentCard} tabIndex={-1}>
          {starts.length > 0 && <>
            <strong role="status">주인공 시작이 없습니다. 누구로 시작할까요?</strong>
            {starts.map(index => <Button className="room-start-choice" key={index} disabled={locked}
              onClick={() => chooseStart(index)}>{startLabel(index)}{map.actors[index].talk && ' · 대화 삭제'}{map.actors[index].idleMotion && ' · 대기 동작 해제'}</Button>)}
            <Button variant="text" onClick={() => setSkipStart(true)}>나중에 정하기</Button>
          </>}
          {noticeText && <p role="alert">{noticeText}</p>}
          {tilesetReplacement && <Button className="room-tileset-replace" variant="primary" disabled={locked} onClick={() => {
            const { from, to, placement } = tilesetReplacement
            if (!window.confirm(`「${from}」 대신 「${to}」 타일셋으로 바꿀까요? 칠한 지형은 그대로 두고 바닥 그림을 바꿉니다.`)) return
            edit(placement, false, remember)
          }}>{tilesetReplacement.from} 대신 이걸로 바꾸기</Button>}
          {failure && <p role="alert">{failure.message}</p>}
          {linkWarning && <p role="alert">{linkWarning} <Button variant="text" onClick={() => setLinkWarning('')}>확인</Button></p>}
          {playerNote?.warning && playerStatus}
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
          {tool === 'place' && !comparing && !edgePull && <RoomSoundBars states={roomSounds} map={map} disabled={locked} onChange={setRoomSound} />}
          {tool === 'goal' && !taskMode && !comparing && !edgePull && goal?.collectedSound && <div className="room-sounds">
            <RoomSoundBar label="다 모은 소리" here={goal.collectedSound} disabled={locked} onChange={(collectedSound) => changeGoal({ collectedSound })}
              state={{ sounds: goalShow.sounds ?? [], audio: goalShow.audio, playing: null, play: goalShow.hear, setVolume: (volume) => goalShow.audio.setVolume(volume), stop: () => goalShow.audio.stop() }} />
          </div>}
          {(tool === 'place' || tool === 'picture') && !comparing && !edgePull && shortPictures?.map !== map && <RoomSun brightness={brightness} saved={savedBrightness} disabled={locked} onPull={setSunPull} onChange={(value) => {
            const { brightness: _, ...rest } = latest.current
            updatePlacement({ ...rest, ...(value !== 100 && { brightness: value }), ...ownBackdrop })
          }} />}
          <div className="room-corner">
            {stagePanel === 'placed' && <section className="room-card room-placed" aria-label="방에 놓은 것">
          <div className="room-picked-where">
            <h2>방에 놓은 것</h2>
            {canInspectPlacement && matchingProps.length > picked.length
              ? <Button disabled={locked} onClick={() => pickItems(matchingProps)}>같은 소품 모두 고르기 · {matchingProps.length}개</Button>
              : <span className="room-tool-hint">Shift로 여럿 고르기</span>}
          </div>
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
              const isDecor = entry.kind === 'item' && map.items?.[entry.index]?.pickup === false
              const role = actor && actor.tag ? `${roomActorTagName(actor.tag)}${actorEndsGame(actor) ? ' · 게임 끝' : ''}` : light ? propLightSummary(light, map.tileSize) : isKey ? '열쇠' : isDecor ? '장식' : ''
              return <button type="button" key={`${entry.kind}:${entry.index}`} aria-pressed={tool === 'place' && (item?.kind === entry.kind && item.index === entry.index || groupKeys.has(pickKey(entry)))}
                aria-label={[name, role, position].filter(Boolean).join(' · ')} disabled={locked}
                data-stage-hovered={canInspectPlacement && sameItem(hoverItem, entry) || undefined}
                onPointerEnter={() => { if (canInspectPlacement) setHoverItem(entry) }}
                onPointerLeave={() => setHoverItem(null)}
                onClick={(event) => { if (event.shiftKey && tool === 'place' && !asset) togglePicked(entry); else selectItem(entry) }}>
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
          {missingTriggers.map(e => <p key={e.order}>{roomAssetName(initial, { kind: 'effect', name: e.asset })} · 소품 없음 · 바뀌는 소품을 다시 고르세요</p>)}
          {motionProblems.map(({ name, problem }) => <p key={name}>{problem}</p>)}
          {initial.tilesetReviews.map((tile) => <p key={tile}>{tile} · 제작 쪽은 재검수 중</p>)}
        </section>}
            {/* Hidden while the room has nothing from 기획판. */}
            <details open className="room-card room-plan-card" onKeyDown={shortcuts}>
              <summary>기획에서 온 것</summary>
              <RoomPlanPanel gameId={gameId} room={name} map={map} snapshot={initial} disabled={locked} onMap={updatePlacement} onSketch={setPlanSketch}
                onGoal={(draft) => { chooseTool('goal'); setGoalMode('arrival'); changeGoal(draft) }} />
            </details>
            <div className="room-corner-buttons">
              {/* On the left, so the buttons already there stay in place when it appears. */}
              {([...(hasInfo ? [['info', '알아 둘 것'] as const] : []), ['placed', `놓은 것 ${allItems.length + map.exits.length}개`], ['saved', '저장한 방']] as const)
                .map(([id, label]) => <Button key={id} aria-expanded={stagePanel === id} onClick={() => setStagePanel(stagePanel === id ? null : id)}>{label}</Button>)}
            </div>
          </div>
          {comparing && versions.latest && newestVersion &&
            <RoomCompare room={initial} before={versions.latest} after={map} beforePictures={versionPictures} pictures={pictureSources} beforeLabel={`${newestVersion.version}판`} zoom={zoom} />}
          {/* The review covers the bottom of the stage, so the tool bar above stays where it is. */}
          {registrationReview && <RoomRegistrationPanel game={game} review={registrationReview} gameId={gameId} name={name} locked={locked} saving={saving} reloadHint={reloadHint} onReload={onReload}
            addonUpdate={<PlayAddonUpdate gameId={gameId} addon={addon} features={registrationAddonFeatures} wallReasons={wallReasons} outside={map.view === 'quarter'} install onUpdated={(note, addon) => { addonUpdated(note, addon.outsideFloor); void publish(undefined, true) }} />} />}
        </div>
        <div className="room-under">
        {tool === 'place' && <div className="room-dock"><RoomPalette room={initial} map={map} savedAt={newestVersion?.savedAt} acknowledged={acknowledgedImports} selected={asset} disabled={locked}
          sound={{ count: roomSounds.music.sounds.length, onShown: setSoundListed, list: <RoomSoundList
            pickupEffect={<PickupEffect query={pickups} room={initial} gameId={gameId} disabled={locked} onNotice={setNotice} />} gameId={gameId} role={soundRole} states={roomSounds} map={map}
            rooms={initial.linkRooms ?? []} disabled={locked} onRole={setSoundRole} onPut={putSound} onNotice={setNotice}
            onImport={({ collectedSound, ...sounds }) => {
              const next = { ...latest.current, ...sounds }
              if (collectedSound && next.goal?.item) next.goal = { ...next.goal, collectedSound }
              if (updatePlacement(next)) setFeedback('고른 소리를 이 방에 가져왔습니다')
            }} /> }} onSelect={(next) => {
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
            if (result.status) setFeedback(result.status)
          }} />
        </div>}
        {tool === 'terrain' && !inspectingDoodle && (() => {
          const index = map.terrains.findIndex((entry) => entry.id === terrain), chosen = map.terrains[index]
          return chosen && <RoomTerrainBar entry={chosen} tileSize={map.tileSize}
            onSlip={(value, all) => {
              const next = withTerrainSlip(latest.current, terrain, value, all)
              if (next !== latest.current) edit(next, false, remember)
            }} view={map.view} passes={map.view === 'side' ? passOptions : [...passOptions, 'hazard']} disabled={locked}
            onFill={fillFloor} detail={terrainDetail} onDetail={setTerrainDetail} footing={footing?.id === chosen.id ? footingPassSelect : undefined} onPass={(value) => changeTerrainPass(chosen.id, value)}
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
        {brushTools && <section className="room-dock room-dock-tools" aria-label="붓" onKeyDown={shortcuts}>{brushTools}</section>}
        {tool === 'exit' && <div className="room-dock" onKeyDown={shortcuts}>
          <RoomDoorDock map={map} choices={frameChoices} props={initial.props} effects={initial.effects} placing={exitMode === 'new'} door={exitDraft} picked={exitIndex} disabled={locked}
            onDoor={(door) => { setDoodleExit(null); setExitIndex(null); setExitMode('new'); setExitDraft({ id: '', ...door }) }}
            onPick={(index) => { setExitIndex(index); setExitMode('select') }}>
            {onNewRoomAsset && <Button variant="text" disabled={locked}
              onClick={() => void flushRoomSaves().then(() => onNewRoomAsset({ room: name, tool: 'exit', tileSize: map.tileSize }))}>문틀 소품 가져오기</Button>}
          </RoomDoorDock>
        </div>}
        {tool === 'goal' && <div className="room-dock" onKeyDown={shortcuts}>
          {activeWave ? <RoomWaveGrid map={map} room={initial} wave={activeWave} select={setWave} disabled={locked} update={updatePlacement}
            arrival={() => { setWave(null); setGoalMode('arrival'); if (!goal) setGoalDraft({}) }} />
          : taskMode ? <RoomTaskDock openWaves={() => setWave(1)} map={map} exitNames={exitNames} disabled={locked} update={updatePlacement} warnDoor={warnTaskDoor}
            arrival={() => { setGoalMode('arrival'); if (!goal) setGoalDraft({}) }} /> :
          <RoomGoalDock map={map} room={initial} goal={goal} show={goalShow} disabled={locked}
            onStart={() => setGoalDraft({})} onChange={changeGoal} onRemove={removeGoal} />}
        </div>}
        {tool === 'picture' && <div className="room-dock" onKeyDown={shortcuts}>
          <RoomPictureDock preferred={typeof initialTool === 'object' ? initialTool.background : undefined}
            cards={pictureCards} room={initial} pictures={(map.pictures ?? []).filter((row, index, all) =>
            singleLayer || !row.background || all.findIndex(other => other.background?.assetId === row.background?.assetId) === index
          )} sources={pictureSources} name={pictureName} active={activePicture}
            disabled={locked} busy={pictureImporting} problem={pictureError} onPick={(id) => { setMeasuring(undefined); setCameraPreview(false); setActivePicture(id) }}
            onAdd={(from, replaceId) => void addPicture(from, undefined, replaceId)} onDragCard={setPictureCard}>
            {repaint === 'paint' ? <span>여러 겹 배경은 aixel Paint에서 고쳐 다시 보내세요.</span>
              : repaint && pictureSources[repaint.id] && <Button disabled={locked || pictureImporting || aligning}
                onClick={() => setRepaintOpen(true)}>배경 다시 그리기</Button>}
            {!aligning && !grouped && selectedPicture && floorButton}
            {selectedPicture && fit && (selectedPicture.resolution ?? 1) !== (fit.resolution ?? 1) &&
              <Button disabled={locked || pictureImporting} onClick={() => changePicture({
                ...selectedPicture, resolution: fit.resolution, display: fit.display
              })}>방에 맞추기</Button>}
            {!!map.pictures?.length && <Button aria-pressed={cameraPreview}
              onClick={() => { cancelPointerEdit(); setMeasuring(undefined); setCameraPreview(!cameraPreview) }}>게임 화면으로 보기</Button>}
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
            {feedback && <span role="status">{feedback}</span>}
            {taskMode && <TaskPreview map={map} />}
            {tool === 'goal' && !taskMode && <button type="button" className="room-task-switch" onClick={() => {
              setGoalMode('task')
              setGoalCorner(null)
            }}>쓰러뜨리기 · 시간 {taskTitle(map.task)}</button>}
            {ground.smoothStop && <span role="status" className="room-height-notice">
              도트나 단색 칸이 섞여 바닥 명암과 매끈한 표시를 껐어요
            </span>}
            {!playerNote?.warning && playerStatus}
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
        problem={sceneOpenError || undefined} alerts={alerts} alertKeys={alertKeys} playerStartAlert={playerStartAlert}
        publish={publishAction} approvalPending={approvalPending}
        publishNote={versions.inGame !== undefined ? `게임에 ${versions.inGame}판 · 최신` : '게임에 든 방과 같음'}
        // Any view can be the start room (side rooms W60d, the others since W62b).
        startRoom={startRoom?.start ? <p className="room-reason" role="status">{startNotice || '게임 시작 방'}</p> : startRoom && <>
          <Button disabled={!!startRoom.blocked || locked} onClick={() => { setMoreOpen(false); void chooseStartRoom() }}>게임 시작 방으로 정하기</Button>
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

function BrushGuide({ map, zoom, from, to }: { map: RoomPlacement; zoom: number; from: Point; to: Point }) {
  const centers = mapLine(from, to).map((cell) => {
    const [x, y] = mapCellPosition(map, ...cell)
    return [(x + map.tileSize / 2) * zoom, (y + mapTileHeight(map) / 2 - heightCellRise(map, cell)) * zoom]
  })
  const points = centers.map(pair => pair.join(',')).join(' ')
  return <div className="room-brush-guide" aria-hidden="true">
    <svg width="100%" height="100%" overflow="visible" fill="none">
      <polyline points={points} stroke="#102831" strokeWidth={4} />
      <polyline points={points} stroke="currentColor" strokeWidth={2} strokeDasharray="6 3" />
      <circle cx={centers[0][0]} cy={centers[0][1]} r={3} fill="currentColor" />
    </svg>
    <CellOutline map={map} cell={to} zoom={zoom} className="room-cell" />
  </div>
}

function CellOutline({ map, cell, zoom, className }: { map: RoomPlacement; cell: Point; zoom: number; className: string }) {
  const [x, y] = mapCellPosition(map, ...cell)
  return <span className={`${className}${map.view === 'quarter' ? ' diamond' : ''}`}
    style={{ left: x * zoom, top: (y - heightCellRise(map, cell)) * zoom, width: map.tileSize * zoom, height: mapTileHeight(map) * zoom }} />
}

function RoomPassLabel({ pass }: { pass: keyof typeof passMarks }) {
  return <span className={pass === '=' ? 'room-platform-chip' : undefined}>{passMarks[pass]}</span>
}

function RoomOverlay({ map, zoom, above, grid, platforms, problemCells, hitPadding, passOpacity, showSlip, hazardCell, heightLabels, heightTiles, closedEdges, ...handlers }: {
  /** Thin cell lines over the floor. */
  grid: boolean
  platforms: readonly Point[]
  /** Cells nobody can reach: a yellow dashed outline, drawn while 통행 보기 is on. */
  problemCells: readonly Point[]
  map: RoomPlacement; zoom: number; above: number; passOpacity: number; showSlip: boolean; hazardCell: string; heightLabels: RoomPlacement | null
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
    if (!passOpacity && !showSlip && !heightLabels && !grid && !platforms.length) return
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
    const ice = new Set(showSlip ? map.terrains.filter((item) => (item.pass ?? 'walk') === 'walk' && item.slip).map((item) => item.id) : [])
    const markPass = (points: Point[], [x, y]: Point) => {
      const mark = map.pass[y][x]
      if (mark === '.' && ice.has(map.terrain[y][x])) {
        shape(points)
        ctx.globalAlpha = 0.23
        ctx.fillStyle = '#00cbff'
        ctx.fill()
        ctx.globalAlpha = 0.7
        ctx.fillStyle = '#126887'
        const cx = (points[0][0] + points[2][0]) / 2
        const cy = (points[0][1] + points[2][1]) / 2
        ctx.fillText('〃', cx, cy)
        return
      }
      if (!passOpacity) return
      if (mark !== '.' && mark !== '!') return
      shape(points)
      ctx.globalAlpha = passOpacity * (mark === '!' ? 0.46 : 0.24)
      ctx.fillStyle = mark === '!' ? '#e04545' : '#ffffff'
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
      if (!heightLabels && mark === '!' && cell.join() !== hazardCell) return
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
      if (!heightLabels && (passOpacity || ice.size)) markPass(cellShape(cell), cell)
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
        if (!heightLabels && (passOpacity || ice.size) && surface.kind === 'top') markPass(surface.points, cell)
      }
      if (surfaces.some(({ kind }) => kind === 'top')) labelCell(cell)
    }
    if (platforms.length) {
      const size = map.tileSize
      ctx.globalAlpha = 1
      ctx.strokeStyle = '#71dfdf'
      ctx.lineWidth = 2
      for (const [x, y] of platforms) ctx.strokeRect(x * size + 1, y * size + 1, size - 2, Math.ceil(h / 3))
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
  }, [map, width, height, above, grid, platforms, problemCells, passOpacity, showSlip, hazardCell, heightLabels, heightTiles, closedEdges])
  return <canvas ref={canvas} className="room-overlay" aria-label="방 칸 편집" width={width}
    height={height + above} style={{ width: width * zoom, height: (height + above) * zoom,
      top: -(above + (hitPadding?.top ?? 0)) * zoom, left: -(hitPadding?.left ?? 0) * zoom,
      boxSizing: 'content-box', padding: hitPadding &&
        `${hitPadding.top * zoom}px ${hitPadding.right * zoom}px ${hitPadding.bottom * zoom}px ${hitPadding.left * zoom}px` }}
    onPointerCancel={handlers.onLostPointerCapture} {...handlers} />
}
