import { PNG } from 'pngjs'
import type { ManifestFile, MapSpecFile, StatusFile, DecisionsFile } from '../../shared/maker/files'
import { mapCanvas, mapCellAt, type MapAssets } from '../../shared/maker/map'
import type { Result } from '../../shared/maker/result'
import {
  isRoomDoodleDraft, isRoomDoodleRevision, reconcileRoomDoodle, roomDoodleAttachmentPaths, roomDoodleRevisionPath,
  roomDoodleQuarterReferenceTileSize, roomDoodleTerrains, ROOM_DOODLE_STRUCTURES, type RoomDoodleAttachment, type RoomDoodleDraft, type RoomDoodleRef,
  type RoomDoodleLegend, type RoomDoodleRevision, type RoomDoodleSnapshot, type RoomDoodleSource
} from '../../shared/maker/roomDoodle'
import { sha256 } from '../infra/jsonStore'
import { listMapAssets, type MapAssetSources } from './mapAssetSources'
import type { MakeStore, RoomDoodleFiles } from './ports'

export const ROOM_DOODLE_MAP_SPEC = 'requests/map-spec.json'
export const roomDoodleJson = (data: unknown): Buffer => Buffer.from(JSON.stringify(data, null, 2) + '\n')

type DoodleReader = Pick<MakeStore, 'readSpec' | 'readManifest' | 'readRoomDoodleFile'>
type DoodleWriter = DoodleReader & Pick<MakeStore, 'readStatus' | 'readDecisions' | 'writeSpec' | 'nextRoomDoodleRevision' | 'writeRoomDoodleFile'>

export const roomDoodleProblem = (message: string) => ({ field: 'roomDoodle', message })
export const ROOM_DOODLE_BROKEN = '낙서 첨부를 읽을 수 없거나 파일 내용이 바뀌었습니다.'

function protect<T>(read: () => T): Result<T> {
  try {
    return { ok: true, value: read() }
  } catch (error) {
    return { ok: false, problems: [roomDoodleProblem(error instanceof Error ? error.message : String(error))] }
  }
}

export function canEditRoomDoodle(manifest: ManifestFile | null, status: StatusFile | null, decisions: DecisionsFile): boolean {
  if (status === null) return true
  return manifest?.roomDoodleEditable === true &&
    !decisions.decisions.some((d) => d.step === '01-design' && (
      d.kind === 'pick' || (d.kind === 'redo' && !status.steps['01-design']?.handled.includes(d.id))
    )) &&
    status.steps['01-design']?.state === 'needs_review' &&
    status.steps['02-pixel']?.state === 'pending'
}

function parseSnapshot(bytes: Buffer, ref: RoomDoodleRef): RoomDoodleSnapshot {
  if (sha256(bytes) !== ref.sha256) throw new Error(ROOM_DOODLE_BROKEN)
  const raw: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRoomDoodleRevision(raw) || raw.revision !== ref.revision) throw new Error(ROOM_DOODLE_BROKEN)
  return { ref: { revision: ref.revision, sha256: ref.sha256 }, doodle: raw }
}

export function readRoomDoodleRequestFiles(store: Pick<RoomDoodleFiles, 'readRoomDoodleFile'>, char: string, attachment: RoomDoodleAttachment) {
  const snapshot = parseSnapshot(store.readRoomDoodleFile(char, attachment.path), attachment)
  const image = store.readRoomDoodleFile(char, attachment.layoutPath)
  if (sha256(image) !== attachment.layoutSha256) throw new Error(ROOM_DOODLE_BROKEN)
  return { snapshot, image }
}

export function readRoomDoodle(store: DoodleReader & MapAssetSources, char: string, source: RoomDoodleSource = 'draft'): Result<RoomDoodleSnapshot | null> {
  return protect(() => {
    if (source !== 'draft' && source !== 'request') throw new Error('읽을 낙서 종류를 확인하세요.')
    const spec = store.readSpec(char)
    if (spec?.kind !== 'map') throw new Error('맵을 찾을 수 없습니다.')
    if (source === 'draft') {
      const ref = spec.roomDoodle
      return ref ? parseSnapshot(store.readRoomDoodleFile(char, roomDoodleRevisionPath(ref.revision)), ref) : null
    }
    const ref = store.readManifest(char)?.roomDoodle
    if (!ref) return null
    const { snapshot } = readRoomDoodleRequestFiles(store, char, ref)
    // Map settings and palette are locked once production starts.
    const assets = listMapAssets(store, spec.map.tilesets)
    const { request } = reconcileRoomDoodle(snapshot.doodle, spec.map, terrainsFor(spec, assets))
    return { ...snapshot, design: request }
  })
}

export function saveRoomDoodle(store: DoodleWriter, char: string, draft: RoomDoodleDraft | null, assets: () => MapAssets): Result<RoomDoodleRef | null> {
  return protect(() => {
    const spec = store.readSpec(char)
    if (spec?.kind !== 'map') throw new Error('맵을 찾을 수 없습니다.')
    if (!canEditRoomDoodle(store.readManifest(char), store.readStatus(char), store.readDecisions(char))) {
      throw new Error('디자인 후보를 확정한 뒤에는 낙서를 바꿀 수 없습니다.')
    }
    const { roomDoodle: previous, ...rest } = spec
    if (draft === null) {
      if (previous) store.writeSpec(char, rest)
      return null
    }
    if (!isRoomDoodleDraft(draft)) throw new Error('낙서의 칸, 재질, 색 뜻을 확인하세요.')
    const ref = writeDraftRevision(store, char, spec, draft, assets())
    store.writeSpec(char, { ...rest, roomDoodle: ref })
    return ref
  })
}

function writeDraftRevision(store: Pick<RoomDoodleFiles, 'nextRoomDoodleRevision' | 'writeRoomDoodleFile'>, char: string,
  spec: MapSpecFile, draft: RoomDoodleDraft, assets: MapAssets): RoomDoodleRef {
  const { draft: revised } = reconcileRoomDoodle(draft, spec.map, terrainsFor(spec, assets))
  const revision = store.nextRoomDoodleRevision(char)
  const bytes = roomDoodleJson({ ...revised, version: 1, revision } satisfies RoomDoodleRevision)
  store.writeRoomDoodleFile(char, roomDoodleRevisionPath(revision), bytes)
  return { revision, sha256: sha256(bytes) }
}

export function resizeRoomDoodleForRequest(store: RoomDoodleFiles, char: string, spec: MapSpecFile, assets: MapAssets): MapSpecFile {
  const ref = spec.roomDoodle
  if (!ref) return spec
  const { doodle } = parseSnapshot(store.readRoomDoodleFile(char, roomDoodleRevisionPath(ref.revision)), ref)
  const [width, height] = spec.map.size
  if (doodle.size[0] === width && doodle.size[1] === height && doodle.view === spec.map.view) return spec
  return { ...spec, roomDoodle: writeDraftRevision(store, char, spec, doodle, assets) }
}

const terrainsFor = (spec: MapSpecFile, assets: MapAssets) =>
  roomDoodleTerrains(spec.map.tilesets, assets.tilesets, spec.criteria.palette.colors)

function rgb(color: string): [number, number, number] {
  const n = Number.parseInt(color.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

const brightness = (color: string): number => {
  const [r, g, b] = rgb(color)
  return (299 * r + 587 * g + 114 * b) / 1000
}

/** Annotations use a light or dark group and avoid colours from the output palette. */
function annotationColors(terrains: string[], palette: readonly string[]): string[] {
  const darkest = Math.min(255, ...terrains.map(brightness))
  const bases = darkest < 128 ? ['#ffc6a4', '#ead4ff', '#a9f1eb', '#f0efcf'] : ['#683e28', '#4e2c64', '#1b4f4d', '#494727']
  const taken = new Set([...terrains, ...palette].map((color) => color.toLowerCase()))
  return bases.map((base) => {
    const value = Number.parseInt(base.slice(1), 16)
    for (let offset = 0; offset < 256; offset += 1) {
      const color = '#' + (value ^ offset).toString(16).padStart(6, '0')
      if (!taken.has(color)) {
        taken.add(color)
        return color
      }
    }
    throw new Error('요청 그림의 구조 표시 색을 고를 수 없습니다.')
  })
}

export function roomDoodlePreview(doodle: RoomDoodleDraft, palette: readonly string[]): { image: Buffer; legend: RoomDoodleLegend } {
  const [w, h] = doodle.size
  const tileSize = doodle.view === 'quarter'
    ? roomDoodleQuarterReferenceTileSize(doodle)
    : Math.floor(1024 / Math.max(w, h))
  const projection = { size: doodle.size, view: doodle.view, tileSize }
  const [width, height] = mapCanvas(projection)
  const png = new PNG({ width, height })
  const annotation = annotationColors(doodle.terrains.map(({ color }) => color), palette)
  const structureColors = ROOM_DOODLE_STRUCTURES.map(({ key }, i) => [key, annotation[i]] as const)
  const blank = annotation[ROOM_DOODLE_STRUCTURES.length]
  const colors = new Map<string, string>([...doodle.terrains.map(({ id, color }) => [id, color] as const), ...structureColors])
  const blankRgb = rgb(blank)
  const cells = Array<[number, number, number]>(w * h).fill(blankRgb)
  for (const { x, y, key } of doodle.cells) cells[y * w + x] = rgb(colors.get(key) ?? blank)
  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      const cell = mapCellAt(projection, px + 0.5, py + 0.5)
      if (!cell) continue
      const [x, y] = cell
      const [r, g, b] = cells[y * w + x]
      const offset = (py * width + px) * 4
      png.data[offset] = r
      png.data[offset + 1] = g
      png.data[offset + 2] = b
      png.data[offset + 3] = 255
    }
  }
  return {
    image: PNG.sync.write(png),
    legend: {
      paints: doodle.terrains.map(({ id, name, color }) => ({ name, color, meaning: doodle.meanings[id] })),
      structures: ROOM_DOODLE_STRUCTURES.map(({ key, name }, i) => ({ name, color: annotation[i], meaning: doodle.meanings[key] })),
      blank
    }
  }
}

export function prepareRoomDoodle(store: Pick<RoomDoodleFiles, 'readRoomDoodleFile'>, char: string, spec: MapSpecFile, assets: MapAssets) {
  const ref = spec.roomDoodle
  if (!ref) return null
  const bytes = store.readRoomDoodleFile(char, roomDoodleRevisionPath(ref.revision))
  const { doodle } = parseSnapshot(bytes, ref)
  const { request } = reconcileRoomDoodle(doodle, spec.map, terrainsFor(spec, assets))
  if (!request) return null
  // Review compares the original cells, including paints filtered out of the AI reference.
  const preview = roomDoodlePreview(request, spec.criteria.palette.colors)
  const attachment: RoomDoodleAttachment = { ...ref, ...roomDoodleAttachmentPaths(ref), layoutSha256: sha256(preview.image) }
  return { attachment, bytes, ...preview }
}

export function writeRoomDoodleRequest(store: Pick<RoomDoodleFiles, 'writeRoomDoodleFile'>, char: string, prepared: NonNullable<ReturnType<typeof prepareRoomDoodle>>): void {
  store.writeRoomDoodleFile(char, prepared.attachment.path, prepared.bytes)
  store.writeRoomDoodleFile(char, prepared.attachment.layoutPath, prepared.image)
}
