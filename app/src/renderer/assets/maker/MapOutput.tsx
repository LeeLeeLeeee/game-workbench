import { placedFootprint } from '../../../shared/maker/propFootprint'
import { createPortal } from 'react-dom'
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import { isDesignBackground, isMapFix, mapCanvas, mapCellKey, mapCellPosition, mapLine, mergeTerrainCells, mapTerrainName, mapTileHeight, readMapOutput, type MapFix, readTerrainReviewSettings, type TerrainClassification, type TerrainReviewSettings, type MapSettings, type MapOutput as MapData } from '../../../shared/maker/map'
import { reconcileRoomDoodle } from '../../../shared/maker/roomDoodle'
import { compareRoomDoodle } from '../../../shared/maker/roomDoodleComparison'
import { isRecord } from '../../../shared/validators'
import { DISPLAY_EDGE } from '../../../shared/display'
import type { Point } from '../../../shared/maker/projection'
import { useSessionSlot } from '../../wb/SessionMemoryContext'
import { RoomPicks } from './RoomPicks'
import { TerrainReviewFields } from './TerrainReviewFields'
import { ComparisonDivider } from './ComparisonDivider'
import { Button } from '../../ui'
import { errorText } from '../../input'
import type { FixEdits } from '../../../shared/maker/files'
import type { RoomDoodleDraft } from '../../../shared/maker/roomDoodle'
import type { MakerViewOf } from '../../../shared/types'
import { backdropProblem, changedProps, dataUrlSha256, previewWithoutBackground, readPropMetadata, readProps, type PropFiles, type PropMetadata } from './mapBackdrop'
import { quarterReviewCellPath, reviewMapCellAt, RoomDoodleOverlay, RoomDoodleToggles } from './RoomDoodleOverlay'

const MOVES: Readonly<Record<string, Point>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const NO_CELLS: MapFix['terrain'] = []

function Picked({ on }: { on: boolean }) {
  return <span aria-hidden="true" style={{ visibility: on ? undefined : 'hidden', whiteSpace: 'nowrap' }}> · 고름</span>
}

interface MapOutputProps {
  gameId: string
  view: MakerViewOf<'map'>
  version: string | null
  controls: HTMLElement | null
  editable: boolean
  backdrop: 'light' | 'dark'
  edits: FixEdits | null
  onEdits: (edits: FixEdits | null) => void
  roomDoodle?: RoomDoodleDraft
  onSideChoice?: (choice: 'first' | 'reverse' | undefined) => void
  onTerrainRevision?: (revision: string | null) => void
  designBackground?: boolean
  onDesignBackground?: (enabled: boolean) => void
  onTerrainSettings?: (settings: TerrainReviewSettings) => void
  terrainClassification?: AppliedTerrainClassification
  onTerrainClassification?: (applied: AppliedTerrainClassification | undefined) => void
}

export interface AppliedTerrainClassification {
  revision: string
  grid: MapData
  settings: TerrainReviewSettings
  selection: TerrainClassification
}

export function MapOutput({ gameId, view, version, controls, editable, backdrop, edits, onEdits, onTerrainRevision, onSideChoice, designBackground, onDesignBackground, onTerrainSettings, terrainClassification, onTerrainClassification, roomDoodle }: MapOutputProps) {
  const reviewingTerrain = onTerrainRevision !== undefined
  const viewKey = JSON.stringify([gameId, view.char, reviewingTerrain, version])
  const viewStates = useSessionSlot('room-output-view', () => new Map<string, {
    editing: boolean; zoom: number | 'fit' | null; terrain: string
  }>())
  const savedView = viewStates.get(viewKey)
  const reviewDrafts = useSessionSlot('map-terrain-settings', () => new Map<string, TerrainReviewSettings>())
  const [review, setReview] = useState<{ key: string; revision: string; settings: TerrainReviewSettings
    alternative?: MapData; choice?: 'first' | 'reverse'; warning?: string
    decorations: [string, Point[]][]; restored: MapFix['terrain']
  }>()
  const [group, setGroup] = useState('')
  const [showSmall, setShowSmall] = useState(false)
  const [focusCell, setFocusCell] = useState<Point>()
  const [classification, setClassification] = useState<{ session: string; tileset: string }>()
  const [storedData, setData] = useState<MapData | null>(null)
  const applied = terrainClassification?.revision === review?.revision ? terrainClassification : undefined
  const data = applied?.grid ?? (review?.choice === 'reverse' ? review.alternative : storedData)
  const reviewSettings = applied?.settings ?? review?.settings
  const [preview, setPreview] = useState<string | null>(null)
  const [split, setSplit] = useState(50)
  const [designBox, setDesignBox] = useState<number[] | null>(null)
  const [concept, setConcept] = useState<string | null>(null)
  const [selectedMode, setMode] = useState<'preview' | 'concept' | 'terrain'>('preview')
  const [editing, setEditing] = useState(savedView?.editing ?? false)
  const canPaint = editable && editing
  const mode = reviewingTerrain ? 'terrain' : canPaint ? 'preview' : selectedMode
  const [loadProblem, setLoadProblem] = useState<string | null>(null)
  const [recoveryMessage, setRecoveryMessage] = useState('')
  const [zoom, setZoom] = useState<number | 'fit' | null>(savedView?.zoom ?? null)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [area, setArea] = useState<Point>([320, 240])
  const [terrain, setTerrain] = useState(savedView?.terrain ?? '')
  useEffect(() => { viewStates.set(viewKey, { editing, zoom, terrain }) }, [viewStates, viewKey, editing, zoom, terrain])
  const [active, setActive] = useState<Point>([0, 0])
  const [announcement, setAnnouncement] = useState('')
  const [showDoodle, setShowDoodle] = useState(false)
  const [showDifferences, setShowDifferences] = useState(true)
  const [bulkUndo, setBulkUndo] = useState<{ session: string; draft: MapFix | null } | null>(null)
  const [propMetadata, setPropMetadata] = useState<{ gameId: string; data: MapData; props: Map<string, PropMetadata> } | null>(null)
  // 아래 재질 빼기 (G-112): the preview over a grey backdrop without its tilesets' lower tiles, as the game lays it.
  const [clear, setClear] = useState(false)
  const [cleared, setCleared] = useState<{ url: string; count: number } | { problem: string } | null>(null)
  // Off where it cannot show the game's picture, with why; undefined while that is checked.
  const [backdropCheck, setBackdropCheck] = useState<{ reason: string | null; props: Map<string, PropFiles> } | undefined>(undefined)
  const id = useId()
  const settings = view.spec.map
  const draft = isMapFix(edits) ? edits : null
  const session = JSON.stringify([gameId, view.char, version])
  const undoBulk = bulkUndo?.session === session ? bulkUndo : null
  const doodle = useMemo(() => roomDoodle && data
    ? reconcileRoomDoodle(roomDoodle, settings, data.terrains) : null, [roomDoodle, settings, data])
  const needPropMetadata = !reviewingTerrain && (doodle !== null || settings.tilesets.length === 1)
  const metadata = propMetadata?.gameId === gameId && propMetadata.data === data ? propMetadata.props : null
  const positions = useMemo(() => data?.props.map((p, index) => ({ ...p, ...draft?.props.find((move) => move.index === index) })) ?? [],
    [data, draft?.props])
  const comparison = useMemo(() => {
    if (!doodle || !data) return null
    const props = positions.flatMap((p) => {
      const footprint = metadata?.get(p.name)?.footprint
      return footprint ? [{ ...p, footprint: placedFootprint(p, footprint) }] : []
    })
    return compareRoomDoodle(doodle.draft, { ...data, props }, draft?.terrain)
  }, [data, doodle, draft?.terrain, metadata, positions])
  const unreadProps = metadata !== null && positions.some((p) => !metadata.has(p.name))
  const latest = useRef<MapFix | null>(draft)
  const recovered = useRef<string | null>(null)
  const lastCell = useRef<Point | null>(null)
  latest.current = draft
  const [width, height] = data?.preview.size ?? [1, 1]
  const fit = Math.max(0.01, Math.min((area[0] - 24) / width, (area[1] - 24) / height))
  const initial = [4, 2, 1].find((value) => value <= fit) ?? fit
  const scale = zoom === 'fit' ? fit : zoom ?? initial
  const comparing = !canPaint && mode !== 'concept' && concept !== null
  useEffect(() => {
    if (stage === null) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setArea([width, height])
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])
  const design = view.job.steps.find((s) => s.id === '01-design')?.outputs.find((o) => o.file.endsWith('.png'))?.file
  useEffect(() => {
    let alive = true
    setLoadProblem(null)
    onTerrainRevision?.(null)
    void Promise.all([
      reviewingTerrain ? window.wb.makerMapTerrain(gameId, view.char) : window.wb.makerJson(gameId, view.char, 'map.json'),
      reviewingTerrain ? Promise.resolve(null) : window.wb.makerImage(gameId, view.char, 'map-preview.png'),
      design ? window.wb.makerImage(gameId, view.char, design).catch(() => null) : Promise.resolve(null)
    ]).then(([json, image, picture]) => {
      if (!alive) return
      if (reviewingTerrain) {
        if (!isRecord(json) || typeof json.revision !== 'string') throw new Error('칸 색상표를 읽을 수 없습니다.')
        const grid = readMapOutput({ ...settings, ...json, version: 1, props: [], missingTilesets: [], junctions: 0,
          preview: { size: mapCanvas(settings), origin: [0, 0] } }, settings)
        if (!grid) throw new Error('칸 색상표를 읽을 수 없습니다.')
        const key = JSON.stringify([gameId, view.char, json.revision])
        const choices = reviewDrafts.get(key) ?? readTerrainReviewSettings(json.settings, grid.terrains, settings.view) ?? { styles: [], links: [] }
        const alternative = json.sideAmbiguous === true
          ? readMapOutput({ ...grid, terrain: json.sideAlternative }, settings) : undefined
        if (alternative === null) throw new Error('두 번째 땅 그림을 읽을 수 없습니다.')
        const warning = typeof json.sideWarning === 'string' ? json.sideWarning : undefined
        const restored = Array.isArray(json.restored) ? json.restored.filter(isRecord).flatMap(({ x, y, terrain }) =>
          typeof x === 'number' && typeof y === 'number' && grid.terrain[y]?.[x] !== undefined &&
          typeof terrain === 'string' && grid.terrains.some((t) => t.id === terrain) ? [{ x, y, terrain }] : []) : []
        const decorations: [string, Point[]][] = []
        for (const [color, cells] of Object.entries(isRecord(json.decorations) ? json.decorations : {})) {
          if (!Array.isArray(cells) || !/^#[0-9a-f]{6}$/.test(color)) continue
          decorations.push([color, cells.filter((p): p is Point => Array.isArray(p) && p.length === 2
            && p.every(Number.isInteger) && grid.terrain[p[1]]?.[p[0]] !== undefined)])
        }
        setGroup('')
        setShowSmall(false)
        setFocusCell(undefined)
        setReview({ key, revision: json.revision, settings: choices, alternative, warning, decorations, restored })
        setData(grid)
        const box = json.designBox
        setDesignBox(Array.isArray(box) && box.length === 6 && box.every((n) => Number.isInteger(n)) ? box : null)
        onDesignBackground?.(picture !== null && Math.max(...mapCanvas(settings)) <= DISPLAY_EDGE &&
          (typeof json.designBackground === 'boolean' ? json.designBackground : settings.view === 'side'))
        onSideChoice?.(undefined)
        onTerrainRevision?.(alternative ? null : json.revision)
        const recovery = json.recovery
        if (isRecord(recovery) && typeof recovery.id === 'string' && typeof recovery.message === 'string') {
          setRecoveryMessage(recovery.message)
          const fix = { terrain: recovery.cells, props: [] }
          if (recovered.current !== recovery.id && isMapFix(fix)) {
            recovered.current = recovery.id
            const cells = mergeTerrainCells(fix.terrain, latest.current?.terrain ?? [])
            if (cells.length) onEdits({ terrain: cells, props: [] })
          }
        } else {
          recovered.current = null
          setRecoveryMessage('')
        }
      } else {
        setData(readMapOutput(json, settings))
      }
      setPreview(image)
      setConcept(picture)
    }).catch((error: unknown) => {
      if (!alive) return
      setData(null); setPreview(null); setConcept(null)
      if (reviewingTerrain) setLoadProblem(errorText(error))
    })
    return () => { alive = false; onTerrainRevision?.(null) }
  }, [gameId, view.char, settings, version, design, reviewingTerrain, onTerrainRevision, onSideChoice, onDesignBackground, onEdits, reviewDrafts])
  useEffect(() => {
    if (reviewSettings) onTerrainSettings?.(reviewSettings)
  }, [reviewSettings, onTerrainSettings])
  useEffect(() => {
    if (review && terrainClassification && !applied) {
      onTerrainClassification?.(undefined)
      onEdits(null)
    }
  }, [review, terrainClassification, applied, onTerrainClassification, onEdits])
  useEffect(() => {
    if (!needPropMetadata || !data) return
    let alive = true
    void readPropMetadata(gameId, data.props.map((p) => p.name), settings.props).then((props) => {
      if (alive) setPropMetadata({ gameId, data, props })
    })
    return () => { alive = false }
  }, [gameId, data, needPropMetadata, settings.props])
  useEffect(() => {
    setBackdropCheck(undefined)
    if (reviewingTerrain || !data || settings.tilesets.length === 0) return
    const many = backdropProblem(settings, [])
    if (many !== null) { setBackdropCheck({ reason: many, props: new Map() }); return }
    if (metadata === null) return
    let alive = true
    const check = async (): Promise<{ reason: string | null; props: Map<string, PropFiles> }> => {
      const props = await readProps(gameId, data.props.map((p) => p.name), settings.props, metadata)
      const hashes = new Map(await Promise.all([...props].map(async ([name, prop]) => [name, await dataUrlSha256(prop.url)] as const)))
      return { reason: backdropProblem(settings, changedProps(await window.wb.makerJson(gameId, view.char, 'status.json'), hashes)), props }
    }
    check().then((result) => { if (alive) setBackdropCheck(result) },
      (e: unknown) => { if (alive) setBackdropCheck({ reason: e instanceof Error ? e.message : String(e), props: new Map() }) })
    return () => { alive = false }
  }, [gameId, view.char, settings, data, reviewingTerrain, metadata])
  const usable = backdropCheck?.reason === null ? backdropCheck.props : null
  useEffect(() => {
    setCleared(null)
    if (!clear || !data || !preview || usable === null) return
    let alive = true
    previewWithoutBackground(gameId, settings, preview, data.preview.origin, data.props, usable).then(
      ({ url, cleared: count }) => { if (alive) setCleared({ url, count }) },
      (e: unknown) => { if (alive) setCleared({ problem: e instanceof Error ? e.message : String(e) }) })
    return () => { alive = false }
  }, [clear, gameId, settings, preview, data, usable])
  if (!data || (!reviewingTerrain && !preview)) return <div className="mk-empty">{loadProblem ?? (reviewingTerrain ? '칸 색상표 읽는 중' : '배치 초안 없음')}</div>
  const showClear = clear && mode === 'preview' && usable !== null
  const offNote = mode === 'preview' && backdropCheck?.reason ? `아래 재질 빼기 불가 · ${backdropCheck.reason}` : null
  const clearNote = cleared === null ? '아래 재질 빼는 중' : 'problem' in cleared ? cleared.problem
    : `뺀 픽셀 ${cleared.count.toLocaleString()} · 남은 픽셀은 게임 배경에서도 보임`
  const tw = settings.tileSize, th = mapTileHeight(settings)
  const styleById = new Map(reviewSettings?.styles.map((entry) => [entry.id, entry]))
  const terrains = reviewingTerrain ? data.terrains.map((entry) => {
    const style = styleById.get(entry.id)
    return style ? { ...entry, ...style, pass: style.hazard ? 'hazard' as const : style.pass, material: style.material } : entry
  }) : data.terrains
  const usedTerrainIds = new Set(data.terrain.flat())
  const drawnTerrains = data.terrains.filter(({ id, draw }) => draw !== false && usedTerrainIds.has(id))
  const materialNames = new Set(drawnTerrains.flatMap(({ material }) => material ? [material] : []))
  const withoutMaterial = new Set(drawnTerrains.filter(({ material }) => !material).map(({ id }) => id))
  const tilesets = data.version === 1 ? [] : data.tilesets.filter(({ upper, lower }) =>
    lower !== null && (withoutMaterial.has(upper) || withoutMaterial.has(lower)))
  const tilesetCount = data.version === 1 ? settings.tilesets.length : tilesets.length
  const tiledTerrains = new Set(tilesets.flatMap(({ upper, lower }) => [upper, lower]))
  const designBackdrop = data.version !== 1 && data.pictures?.some(({ id, layer }) => isDesignBackground(id) && layer === 'back')
  const missingTransitions = data.missingTilesets.length > 0 || data.junctions > 0
  const colorBlocks = !designBackdrop && withoutMaterial.size > 0 && (tilesetCount === 0 || missingTransitions
    || (data.version !== 1 && [...withoutMaterial].some((terrainId) => !tiledTerrains.has(terrainId))))
  const groundSources = [
    materialNames.size > 0 && `재질 ${materialNames.size}개`,
    tilesetCount > 0 && `타일셋 ${tilesetCount}개`
  ].filter(Boolean).join(' · ')
  const colors = new Map(data.terrains.map((t) => [t.id, t.color]))
  const changed = new Map(draft?.terrain.map((cell) => [mapCellKey(cell), cell.terrain]))
  const candidates = !review || applied ? [] : review.decorations.map(([color, points]) => ({
    color, cells: points.filter((cell) => !changed.has(cell.join(',')))
  })).filter(({ cells }) => cells.length)
    .sort((a, b) => b.cells.length - a.cells.length)
  const small = candidates.filter(({ cells }) => cells.length <= 5).length
  const groups = showSmall ? candidates : candidates.slice(0, candidates.length - small)
  const candidate = groups.find(({ color }) => color === group) ?? groups[0]
  const restored = !review || applied ? [] : review.restored.filter((cell) => !changed.has(mapCellKey(cell)))
  const distance = (color: string) => [1, 3, 5].reduce((sum, start) =>
    sum + (parseInt(color.slice(start, start + 2), 16) - parseInt(candidate.color.slice(start, start + 2), 16)) ** 2, 0)
  const nearest = candidate ? terrains.reduce((a, b) => distance(a.color) <= distance(b.color) ? a : b) : terrains[0]
  const selected = terrains.some((t) => t.id === terrain) ? terrain : nearest.id
  const painted = new Set(applied?.selection.cells.map(mapCellKey))
  const unconfirmed = reviewingTerrain && (applied || changed.size > 0) && storedData ? storedData.terrain.reduce((total, row, y) => total +
    row.filter((saved, x) => {
      const key = mapCellKey({ x, y })
      return painted.has(key) || changed.has(key) || data.terrain[y][x] !== saved
    }).length, 0) : null
  const sideRows = reviewingTerrain && settings.view === 'side'
    ? data.terrain.map((row, y) => row.map((saved, x) => changed.get(`${x},${y}`) ?? saved)) : null
  const mixed = sideRows && sideRows.every((row) => row.every((cell) => cell === sideRows[0][0]))
  const solid = new Set(terrains.filter(({ pass }) => pass === 'block' || pass === 'platform').map(({ id }) => id))
  const footing = sideRows?.some((row, y) => y > 0 && row.some((cell, x) => solid.has(cell) && !solid.has(sideRows[y - 1][x])))
  const [activeX, activeY] = active
  const activeTerrain = changed.get(`${activeX},${activeY}`) ?? data.terrain[activeY]?.[activeX]
  const activeIndex = data.terrains.findIndex((t) => t.id === activeTerrain)
  const cellInfo = reviewingTerrain && activeIndex >= 0
    ? `지형 칸 ${activeX}, ${activeY} · ${mapTerrainName(terrains[activeIndex], activeIndex)}` : null
  const canUndo = editable && (draft !== null || undoBulk !== null || applied !== undefined)
  const undoNote = reviewingTerrain && canUndo
    ? (undoBulk ? '마지막 일괄 칠하기를 되돌립니다. 손으로 칠한 칸은 남습니다.'
      : applied ? '다시 나누기 전의 칸 색상표와 손으로 칠한 칸을 복원합니다.' : '모든 수정을 되돌려 처음 칸 색상표로 돌아갑니다.')
    : null
  const clamp = ([x, y]: Point): Point => [Math.min(settings.size[0] - 1, Math.max(0, x)), Math.min(settings.size[1] - 1, Math.max(0, y))]
  const path = (x: number, y: number): string => {
    if (settings.view === 'quarter') return quarterReviewCellPath(settings, x, y, data.preview.origin)
    const [px, py] = mapCellPosition(settings, x, y)
    const ox = px + data.preview.origin[0], oy = py + data.preview.origin[1]
    return `M${ox} ${oy}h${tw}v${th}h${-tw}z`
  }
  const update = (next: MapFix | null): void => {
    latest.current = next && (next.terrain.length || next.props.length) ? next : null
    onEdits(latest.current)
  }
  const paintTerrain = (current: MapFix | null, cells: MapFix['terrain']): MapFix => {
    const merged = mergeTerrainCells(current?.terrain ?? [], cells)
    const painted = reviewingTerrain ? merged : merged.filter((cell) => data.terrain[cell.y]?.[cell.x] !== cell.terrain)
    return { terrain: painted, props: current?.props ?? [] }
  }
  const paint = ([x, y]: Point, from: Point = [x, y]): void => {
    if (!canPaint) return
    setActive([x, y])
    const cells = mapLine(from, [x, y]).map(([cx, cy]) => ({ x: cx, y: cy, terrain: selected }))
    update(paintTerrain(latest.current, cells))
    if (undoBulk) {
      // A hand stroke still counts when it paints the same color as the bulk action.
      setBulkUndo((undo) => undo?.session === session ? { session, draft: paintTerrain(undo.draft, cells) } : undo)
    }
    if (reviewingTerrain) return
    const index = data.terrains.findIndex((t) => t.id === selected)
    setAnnouncement(`지형 칸 ${x}, ${y} · ${mapTerrainName(data.terrains[index], index)}`)
  }
  const moveProp = (index: number, point: Point): void => {
    if (!canPaint) return
    const [x, y] = clamp(point)
    const current = latest.current ?? { terrain: [], props: [] }
    const props = current.props.filter((p) => p.index !== index)
    if (data.props[index].x !== x || data.props[index].y !== y) props.push({ index, x, y })
    update({ ...current, props })
    setAnnouncement(`${data.props[index].name} 현재 ${x}, ${y}`)
  }
  const pointerCell = (event: PointerEvent<SVGElement>): Point | null => {
    const svg = event.currentTarget instanceof SVGSVGElement ? event.currentTarget : event.currentTarget.ownerSVGElement
    const matrix = svg?.getScreenCTM()
    if (!svg || !matrix) return null
    const point = svg.createSVGPoint()
    point.x = event.clientX; point.y = event.clientY
    const local = point.matrixTransform(matrix.inverse())
    return reviewMapCellAt(settings, local.x - data.preview.origin[0], local.y - data.preview.origin[1])
  }
  if (review?.alternative && !review.choice) {
    if (!concept) return <p role="alert">땅을 고르려면 콘셉트 그림을 다시 불러오세요.</p>
    const alternative = review.alternative
    return <section className="mk-map-output" aria-label="땅 고르기">
      <strong>어느 쪽이 땅인가요?</strong>
      <span className="caption">초록색으로 덧칠한 곳이 땅입니다. 발판과 출입구 아래를 살펴보세요.</span>
      <div className="mk-side-choices">{[false, true].map((reverse) => {
        const rows = reverse ? alternative.terrain : data.terrain
        const overlay = rows.flatMap((row, y) => row.map((cell, x) =>
          solid.has(changed.get(`${x},${y}`) ?? cell) ? path(x, y) : '')).join('')
        return <button key={String(reverse)} type="button" onClick={() => {
          setReview({ ...review, choice: reverse ? 'reverse' : 'first' })
          onSideChoice?.(reverse ? 'reverse' : 'first')
          onTerrainRevision?.(review.revision)
        }}>
          <svg viewBox={`0 0 ${width} ${height}`}>
            <image href={concept} width={width} height={height} preserveAspectRatio="none" />
            <path d={overlay} fill="#3aff91" fillOpacity=".55" />
          </svg>
          이 그림이 맞음
        </button>
      })}</div>
    </section>
  }
  const terrainIndex = terrains.findIndex((t) => t.id === selected)
  const label = mapTerrainName(terrains[terrainIndex], terrainIndex)
  const final = (label.charCodeAt(label.length - 1) - 0xac00) % 28
  const suffix = /[가-힣]$/.test(label) && final !== 0 && final !== 8 ? '으로' : '로'
  const seeNext = (cells: Point[]): void => {
    const i = cells.findIndex((cell) => cell === focusCell)
    const next = cells[(i + 1) % cells.length]
    setFocusCell(next)
    setActive(next)
    setZoom(4)
    requestAnimationFrame(() => stage?.querySelector(`[data-decoration="${next.join(',')}"]`)?.scrollIntoView({ block: 'center', inline: 'center' }))
  }
  return <section aria-label={reviewingTerrain ? "칸 색상표 확인" : "방 배치 초안"} className="mk-map-output">
    {reviewingTerrain && recoveryMessage && <p role="status" className="caption mk-notice">{recoveryMessage}</p>}
    <div className="light-views" style={{ alignItems: 'center', columnGap: 12 }}>
      <div className="light-views mk-room-map-modes" style={{ alignItems: 'center' }} aria-label="그림 확인 방법" role="group">
        <Button variant="segment" style={{ minHeight: 36 }} pressed={!canPaint} onClick={() => {
          setEditing(false)
          if (selectedMode === 'concept' && draft?.props.length) setMode('preview')
        }}>견주기<Picked on={!canPaint} /></Button>
        {editable && <Button variant="segment" style={{ minHeight: 36 }} pressed={canPaint} aria-describedby={unconfirmed !== null ? `${id}-unconfirmed` : undefined} onClick={() => setEditing(true)}>
          {reviewingTerrain ? '칸 편집' : '칸과 소품 편집'}<Picked on={canPaint} />
        </Button>}
        {review?.choice && !applied && <Button disabled={!editable} onClick={() => {
          setReview({ ...review, choice: undefined })
          onSideChoice?.(undefined)
          onTerrainRevision?.(null)
        }}>땅 다시 고르기</Button>}
        {restored.length > 0 && <Button disabled={!editable} onClick={() => {
          setBulkUndo({ session, draft: latest.current })
          setEditing(true)
          update(paintTerrain(latest.current, restored))
        }}>이은 {restored.length}칸 되돌리기</Button>}
        {unconfirmed !== null && <span id={`${id}-unconfirmed`} role="status" className="caption">미확정 칸 {unconfirmed.toLocaleString()}</span>}
      </div>
      {controls && !reviewingTerrain && <div className="light-views" role="group" aria-label="방 보기">
        <Button variant="segment" style={{ minHeight: 36 }} pressed={mode === 'preview'} disabled={canPaint} onClick={() => setMode('preview')}>배치 초안<Picked on={mode === 'preview'} /></Button>
        <Button variant="segment" style={{ minHeight: 36 }} pressed={mode === 'concept'} disabled={canPaint} onClick={() => setMode('concept')}>방 콘셉트<Picked on={mode === 'concept'} /></Button>
        <Button variant="segment" style={{ minHeight: 36 }} pressed={mode === 'terrain'} disabled={canPaint} onClick={() => setMode('terrain')}>칸 색상표<Picked on={mode === 'terrain'} /></Button>
      </div>}
      {controls && settings.tilesets.length > 0 && <div className="light-views" role="group" aria-label="방 바닥">
        <Button variant="segment" style={{ minHeight: 36 }} pressed={mode === 'preview' && !showClear} disabled={mode !== 'preview'} onClick={() => setClear(false)}>그림 그대로<Picked on={mode === 'preview' && !showClear} /></Button>
        <Button variant="segment" style={{ minHeight: 36 }} pressed={showClear} disabled={mode !== 'preview' || usable === null} aria-describedby={offNote ? `${id}-off` : undefined} onClick={() => setClear(true)}>아래 재질 빼기<Picked on={showClear} /></Button>
      </div>}
    </div>
    {controls && createPortal(<div className="light-views" role="group" aria-label="방 배율">
      {[1, 2, 4].map((value) => <Button variant="segment" style={{ minHeight: 36 }} key={value} pressed={scale === value} disabled={mode === 'concept'} onClick={() => setZoom(value)}>{value}배<Picked on={scale === value} /></Button>)}
      <Button variant="segment" style={{ minHeight: 36 }} pressed={zoom === 'fit' || (zoom === null && initial < 1)} disabled={mode === 'concept'} onClick={() => setZoom('fit')}>맞춤<Picked on={zoom === 'fit' || (zoom === null && initial < 1)} /></Button>
    </div>, controls)}
    {candidates.length > 0 && <div className="mk-map-tools">
      <span className="caption" title="재질과 색이 다른 곳입니다. 그림과 견주어 확인하세요.">장식 후보</span>
      {candidate && <>
        <select aria-label="장식 후보 색" value={candidate.color} style={{ borderLeft: `12px solid ${candidate.color}` }}
          onChange={(e) => { setGroup(e.target.value); setTerrain(''); setFocusCell(undefined) }}>
          {groups.map(({ color, cells }, index) => <option key={color} value={color}>색 {index + 1} · {cells.length}칸</option>)}
        </select>
        <Button onClick={() => seeNext(candidate.cells)}>자리 보기</Button>
        {!canPaint && <Button disabled={!editable} onClick={() => setEditing(true)}>지형 고르기</Button>}
        <Button disabled={!editable} onClick={() => {
          setEditing(true)
          setBulkUndo({ session, draft: latest.current })
          update(paintTerrain(latest.current, candidate.cells.map(([x, y]) => ({ x, y, terrain: selected }))))
        }}>{label}{suffix} 모두 칠하기</Button>
      </>}
      {small > 0 && <Button aria-expanded={showSmall} onClick={() => setShowSmall(!showSmall)}>
        5칸 이하 {small}색 {showSmall ? '접기' : '더 보기'}
      </Button>}
    </div>}
    {canPaint && <div className="mk-map-tools">
      <div className="room-pick-line"><span>칠할 지형</span><RoomPicks label="칠할 지형" value={selected} disabled={!editable} onPick={setTerrain}
        picks={terrains.map((t, index) => ({ value: t.id, label: mapTerrainName(t, index), color: colors.get(t.id) }))} /></div>
      {reviewingTerrain && comparison && <Button disabled={!editable || comparison.different === 0} onClick={() => {
        setBulkUndo({ session, draft: latest.current })
        update(paintTerrain(latest.current, comparison.paintCells))
      }}>낙서 재질로 다른 칸 칠하기</Button>}
      {(undoBulk || applied) && <Button aria-describedby={undoNote ? `${id}-undo` : undefined} onClick={() => {
        if (applied && !undoBulk) {
          onTerrainClassification?.(undefined)
          update({ terrain: applied.selection.cells, props: [] })
        } else {
          update(undoBulk?.draft ?? null)
        }
        setBulkUndo(null)
      }}>수정 되돌리기</Button>}
      <Button disabled={!canUndo} aria-describedby={undoNote && !undoBulk && !applied ? `${id}-undo` : undefined} onClick={() => {
        onTerrainClassification?.(undefined)
        setBulkUndo(null)
        update(null)
      }}>모두 되돌리기</Button>
    </div>}
    {reviewingTerrain && review && reviewSettings && <TerrainReviewFields gameId={gameId} map={settings} terrains={terrains} selected={selected}
      onReclassify={onTerrainClassification && !applied ? (tileset) => setClassification({ session, tileset }) : undefined}
      disabled={!editable} draft={reviewSettings} onChange={(choices) => {
        if (applied) onTerrainClassification?.({ ...applied, settings: choices })
        else {
          reviewDrafts.set(review.key, choices)
          setReview({ ...review, settings: choices })
        }
      }} />}
    {review && classification?.session === session && onTerrainClassification && <TerrainComparison
      gameId={gameId} char={view.char} map={settings} revision={review.revision} tileset={classification.tileset} sideChoice={review.choice}
      current={data} terrains={terrains} cells={draft?.terrain ?? NO_CELLS} settings={review.settings} design={concept} path={path} editable={editable}
      onClose={() => setClassification(undefined)} onApply={(result) => {
        setClassification(undefined)
        onTerrainClassification(result)
        update(null)
        setBulkUndo(null)
      }} />}
    {sideRows && !footing && <p role="status" className="caption mk-notice">발 디딜 곳 없음 · 땅의 통행을 막힘 또는 발판으로 설정</p>}
    {review?.warning && <p className="caption mk-notice">{review.warning}</p>}
    {mixed && <p className="caption">땅과 하늘의 색이 같음 · 통행이 다르면 다른 색으로 칠하기</p>}
    {reviewingTerrain && canPaint && <p id={`${id}-undo`} className="caption mk-map-undo-note">{undoNote}</p>}
    {reviewingTerrain && concept && Math.max(...mapCanvas(settings)) > DISPLAY_EDGE &&
      <p className="caption">방 배경 한 변은 {DISPLAY_EDGE}px 이하여야 합니다.</p>}
    {reviewingTerrain && concept && Math.max(...mapCanvas(settings)) <= DISPLAY_EDGE && <label className="caption">
      <input type="checkbox" checked={designBackground ?? settings.view === 'side'} disabled={!editable}
        onChange={(event) => onDesignBackground?.(event.currentTarget.checked)} /> 디자인 그림을 방 배경으로 쓰기
    </label>}
    <figure className="mk-map-picture">
      <figcaption className={reviewingTerrain ? 'caption' : 'sr-only'}>{comparing ? reviewingTerrain ? '방 콘셉트 / 칸 색상표' : '방 콘셉트 / 배치 초안' : reviewingTerrain ? '칸 색상표' : mode === 'concept' ? '방 콘셉트' : mode === 'preview' ? '배치 초안' : '칸 색상표'}</figcaption>
      <div ref={setStage} className="mk-img-stage mk-map-stage" data-backdrop={backdrop} data-clear={showClear || undefined}>
        {mode === 'concept' ? concept ? <img className="mk-map-concept" src={concept} alt="고른 방 콘셉트" /> : <p className="caption">방 콘셉트 없음</p> : <div className="mk-map-comparison-canvas" style={{ width: width * scale }}>
        <svg width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`} aria-label="방 편집 그림" style={{ touchAction: 'none' }}
          onPointerDown={(e) => { if (!canPaint) return; const cell = pointerCell(e); if (!cell) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); lastCell.current = cell; paint(cell) }}
          onPointerMove={(e) => { if (!canPaint || !e.currentTarget.hasPointerCapture(e.pointerId)) return; const cell = pointerCell(e); if (!cell) return; paint(cell, lastCell.current ?? cell); lastCell.current = cell }}
          onPointerUp={(e) => { lastCell.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }}
          onPointerCancel={() => { lastCell.current = null }}>
          {mode === 'preview' && <image href={showClear && cleared !== null && 'url' in cleared ? cleared.url : preview ?? undefined} width={data.preview.size[0]} height={data.preview.size[1]} style={{ imageRendering: 'pixelated' }} />}
          {data.terrain.flatMap((row, y) => row.map((saved, x) => mode === 'terrain' || changed.has(`${x},${y}`) ? <path key={`${x},${y}`} d={path(x, y)} fill={colors.get(changed.get(`${x},${y}`) ?? saved)} stroke={mode === 'terrain' ? '#ffffff30' : '#ffe870'} strokeWidth={0.5} /> : null))}
          {doodle && <RoomDoodleOverlay doodle={doodle.request ?? doodle.draft} showDoodle={showDoodle && doodle.request !== null} comparison={showDifferences ? comparison ?? undefined : undefined}
            cellPath={settings.view === 'quarter' ? ({ x, y }) => path(x, y) : undefined}
            transform={settings.view === 'quarter' ? undefined : `translate(${data.preview.origin.join(' ')}) scale(${tw} ${th})`} />}
          {canPaint && <path d={path(...active)} fill="transparent" stroke="#ffe870" strokeWidth={1.5} role="button" aria-label="지형 칸" aria-description={`현재 ${active.join(', ')}. 방향키로 칸을 고르고 Enter 또는 Space로 칠합니다.`} tabIndex={0}
            onKeyDown={(e) => {
              const move = MOVES[e.key]
              if (move) {
                e.preventDefault()
                const next = clamp([activeX + move[0], activeY + move[1]])
                setActive(next)
                if (!reviewingTerrain) setAnnouncement(`지형 칸 현재 ${next.join(', ')}`)
                return
              }
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); paint(active) }
            }} />}
          {comparing && <g pointerEvents="none" clipPath={`url(#${id}-design)`}>
            <defs><clipPath id={`${id}-design`}><rect width={width * split / 100} height={height} /></clipPath></defs>
            {designBox ? <svg width={width} height={height} viewBox={designBox.slice(0, 4).join(' ')} preserveAspectRatio="none">
              <image href={concept} width={designBox[4]} height={designBox[5]} />
            </svg> : <image href={concept} width={width} height={height} preserveAspectRatio="none" />}
          </g>}
          {restored.map(({ x, y }) => <path key={`joined-${x},${y}`} pointerEvents="none" d={path(x, y)}
            fill="#50eaff" fillOpacity=".32" stroke="#8af5ff" strokeWidth={1.5} />)}
          {candidate && <g pointerEvents="none">
            {candidate.cells.map((cell) => <path key={cell.join(',')} data-decoration={cell.join(',')} d={path(...cell)}
              fill="#ffcb55" fillOpacity=".28" stroke={focusCell === cell ? '#fff' : '#ffc84a'} strokeWidth={focusCell === cell ? 3 : 1} />)}
          </g>}
          {!reviewingTerrain && positions.map((p, index) => {
            const moved = p.x !== data.props[index].x || p.y !== data.props[index].y
            if (!canPaint && !moved) return null
            const [x, y] = mapCellPosition(settings, p.x, p.y)
            const marker = { cx: x + tw / 2 + data.preview.origin[0], cy: y + th / 2 + data.preview.origin[1], r: 6 / scale, stroke: '#fff', strokeWidth: 1 / scale }
            if (!canPaint) return <circle key={index} {...marker} fill="var(--room-accent)" pointerEvents="none"
              role="img" aria-label={`옮긴 소품 ${p.name} · ${p.x}, ${p.y}`} />
            return <circle key={index} {...marker} fill="#ff3b70" fillOpacity={0.7}
              role="button" aria-label={`소품 ${index + 1} ${p.name}`} aria-description={`현재 ${p.x}, ${p.y}. 끌거나 방향키로 옮깁니다.`} tabIndex={0} style={{ cursor: 'move' }}
              onPointerDown={(e) => { if (!canPaint) return; e.stopPropagation(); e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId) }}
              onPointerMove={(e) => { if (!canPaint || !e.currentTarget.hasPointerCapture(e.pointerId)) return; const cell = pointerCell(e); if (cell) moveProp(index, cell) }}
              onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }}
              onKeyDown={(e) => { const move = MOVES[e.key]; if (!canPaint || !move) return; e.preventDefault(); moveProp(index, [p.x + move[0], p.y + move[1]]) }} />
          })}
        </svg>
        {comparing && <ComparisonDivider split={split} setSplit={setSplit} leftLabel="방 콘셉트" />}
      </div>}
      </div>
    </figure>
    {canPaint && <p className="caption">끌어서 칠하기 · 방향키로 칸 이동 · Enter로 칠하기{!reviewingTerrain && ' · 빨간 점은 소품'}</p>}
    <span className="caption" role="status" aria-live="polite">{(reviewingTerrain ? cellInfo : announcement) || [`방 ${settings.size.join('×')}칸`, showClear ? clearNote : null].filter(Boolean).join(' · ')}</span>
    {comparison && mode !== 'concept' && <div className="mk-room-doodle-read">
      <RoomDoodleToggles drawing={showDoodle} onDrawing={() => setShowDoodle((shown) => !shown)}
        differences={{ shown: showDifferences, toggle: () => setShowDifferences((shown) => !shown) }} />
      <p className="caption mk-room-doodle-counts" role="status">
        <span>{comparison.compared ? `비교한 재질 칸 ${comparison.compared.toLocaleString()}개` : '비교할 재질 칸 없음'}</span>
        <span>다른 재질 칸 {comparison.different.toLocaleString()}개</span>
        <span>현재 재질 목록에 없는 칸 {comparison.missing.toLocaleString()}개</span>
        {!reviewingTerrain && <span>소품이 걸친 구조 칸 {metadata === null && positions.length ? '세는 중' : `${comparison.propOverlap.toLocaleString()}개`}{unreadProps && ' (발판을 읽은 소품 기준)'}</span>}
      </p>
    </div>}
    {/* Why 아래 재질 빼기 is off stays on its own line while the cell line changes (T7 final P3-3), read out as a status
        and as the button's description (T7 last P3). */}
    {offNote && <p id={`${id}-off`} className="caption" role="status" aria-live="polite">{offNote}</p>}
    {!reviewingTerrain && <p className="caption">{groundSources
      ? `${groundSources}${colorBlocks ? ' · 일부는 색 블록' : ''}`
      : designBackdrop ? '방 배경 · 방 콘셉트'
        : colorBlocks ? '바닥 전체 · 색 블록' : '표시할 지형 없음'}</p>}
    {!reviewingTerrain && tilesetCount > 0 && colorBlocks && missingTransitions &&
      <details><summary>자세히 · 색 블록으로 남은 곳</summary>{data.missingTilesets.map((pair) => <p className="caption" key={`${pair.a},${pair.b}`}>이어 줄 타일셋 없음: {data.terrains.find((t) => t.id === pair.a)?.name} / {data.terrains.find((t) => t.id === pair.b)?.name}</p>)}{data.junctions > 0 && <p className="caption">세 지형 이상이 만나는 곳 {data.junctions}개는 색 블록으로 표시했습니다.</p>}</details>}
  </section>
}

function TerrainComparison({ gameId, char, map, revision, sideChoice, tileset, current, terrains, cells, settings, design, path, editable, onClose, onApply }: {
  gameId: string; char: string; map: MapSettings; revision: string; tileset: string; sideChoice?: 'first' | 'reverse'
  terrains: MapData['terrains']; settings: TerrainReviewSettings; design: string | null
  current: MapData; cells: MapFix['terrain']; path: (x: number, y: number) => string
  editable: boolean; onClose: () => void; onApply: (applied: AppliedTerrainClassification) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [proposal, setProposal] = useState<{ grid: MapData; token: string; kept: number }>()
  const [problem, setProblem] = useState('')
  const [applying, setApplying] = useState(false)
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    setProblem('')
    setProposal(undefined)
    void window.wb.makerMapTerrain(gameId, char, { revision, cells, tileset, sideChoice }).then((result) => {
      if (!active) return
      if (!isRecord(result) || typeof result.token !== 'string' || typeof result.kept !== 'number') {
        throw new Error('다시 나눈 칸 색상표를 읽을 수 없습니다.')
      }
      const grid = readMapOutput({ ...current, terrain: result.terrain, terrains: result.terrains }, map)
      if (!grid) throw new Error('다시 나눈 칸 색상표를 읽을 수 없습니다.')
      setProposal({ grid, token: result.token, kept: result.kept })
    }).catch((error: unknown) => {
      if (active) setProblem(error instanceof Error ? error.message : String(error))
    })
    return () => { active = false }
  }, [gameId, char, current, map, revision, cells, tileset, sideChoice])
  const painted = new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell.terrain]))
  const currentGrid = current.terrain.map((row, y) => row.map((saved, x) => painted.get(`${x},${y}`) ?? saved))
  const shown = new Set([...currentGrid.flat(), ...(proposal?.grid.terrain.flat() ?? [])])
  const legend = new Map<string, string>()
  for (const list of [terrains, proposal?.grid.terrains ?? []]) {
    list.forEach((terrain, index) => {
      if (shown.has(terrain.id) && !legend.has(terrain.id)) legend.set(terrain.id, mapTerrainName(terrain, index))
    })
  }
  const swatches = [...legend].map(([terrain, label], index) => ({
    terrain, label, color: `hsl(${(index * 137.508 + 215) % 360} 68% 56%)`,
  }))
  const colors = new Map(swatches.map(({ terrain, color }) => [terrain, color]))
  const different = proposal ? currentGrid.reduce((total, row, y) =>
    total + row.filter((terrain, x) => terrain !== proposal.grid.terrain[y][x]).length, 0) : 0
  const [width, height] = current.preview.size
  const picture = (label: string, grid: MapData['terrain']) => {
    return <figure>
      <figcaption>{label}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {grid.flatMap((row, y) => row.map((terrain, x) => {
          const key = `${x},${y}`
          return <path key={key} d={path(x, y)} fill={colors.get(terrain)} stroke="#ffffff30" strokeWidth={0.5}
            data-cell={key} data-terrain={terrain} />
        }))}
      </svg>
    </figure>
  }
  const apply = async (): Promise<void> => {
    if (!proposal || applying) return
    const selection = { tileset, cells, token: proposal.token }
    setApplying(true)
    setProblem('')
    try {
      const result = await window.wb.makerMapTerrain(gameId, char, { revision, ...selection, settings, sideChoice })
      if (!dialog.current?.open) return
      if (!isRecord(result) || result.token !== selection.token) throw new Error('다시 나눈 칸 색상표를 읽을 수 없습니다.')
      const grid = readMapOutput({ ...current, terrain: result.terrain, terrains: result.terrains }, map)
      const choices = grid && readTerrainReviewSettings(result.settings, grid.terrains, map.view)
      if (!grid || !choices) throw new Error('다시 나눈 칸 색상표를 읽을 수 없습니다.')
      onApply({ revision, selection, grid, settings: choices })
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setApplying(false)
    }
  }
  return <dialog ref={dialog} className="mk-manage-dialog mk-terrain-dialog" aria-labelledby={title}
    onCancel={(event) => { event.preventDefault(); if (!applying) onClose() }}>
    <h3 id={title}>두 재질로 다시 나눈 결과</h3>
    {problem && <p role="alert">{problem}</p>}
    {proposal ? <>
      <div className="mk-terrain-comparison">
        <figure>
          <figcaption>고른 방 콘셉트</figcaption>
          {design ? <img src={design} alt="고른 방 콘셉트" /> : <p className="caption">방 콘셉트 그림을 읽을 수 없습니다.</p>}
        </figure>
        {picture('현재 칸 색상표', currentGrid)}
        {picture('다시 나눈 칸 색상표', proposal.grid.terrain)}
      </div>
      <ul className="mk-terrain-legend" aria-label="지형 범례">
        {swatches.map(({ terrain, label, color }) => <li key={terrain}><span className="mk-map-swatch" style={{ background: color }} aria-hidden="true" />{label}</li>)}
      </ul>
      <p className="caption">현재와 다른 칸 {different.toLocaleString()}개</p>
      <p className="caption">손으로 칠한 칸 {proposal.kept.toLocaleString()}개 유지</p>
    </> : !problem && <p role="status">칸 색상표 다시 나누는 중</p>}
    <div className="mk-map-tools">
      <Button disabled={applying} onClick={onClose}>취소</Button>
      <Button disabled={!editable || !proposal || applying} onClick={() => { void apply() }}>적용</Button>
    </div>
  </dialog>
}
