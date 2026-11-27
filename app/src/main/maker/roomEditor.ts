import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { PNG } from 'pngjs'
import type { ActionResult } from '../../shared/contracts/shell'
import type { ManifestFile, StatusFile } from '../../shared/maker/files'
import { isMapSettings, readMapOutput, writeMapOutput, type MapOutput, type MapSettings } from '../../shared/maker/map'
import type { Point } from '../../shared/maker/projection'
import { emptyRoom, roomFootprints, roomPreview, roomSprites, type RoomPlacement, type RoomSave, type RoomSnapshot } from '../../shared/maker/room'
import { renderRoomGround, type RoomImage } from '../../shared/maker/roomGround'
import { newSpec } from '../../shared/maker/spec'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { registeredDirectory, registerMake } from '../assets/transfer'
import { readJsonOptional, sha256, sha256File, writeJsonAtomic } from '../infra/jsonStore'
import { assertSafeSegment, resolveInside } from '../infra/pathGuard'
import { roomResources } from './roomResources'
import { createMakeStore } from './store'

const step = '05-map'
const outputFiles = ['map.json', 'map-ground.png', 'map-preview.png']
const draftsFolder = '.workbench/room-drafts'
const conflict = '다른 창이나 파일에서 방이 바뀌었습니다. 최신 방을 다시 읽으세요.'
const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

function roomFiles(game: string, name: string) {
  assertSafeSegment(name, ASSET_NAME, '방 이름은 영문 소문자로 시작하는 2–32자여야 합니다. 소문자·숫자·밑줄을 쓸 수 있습니다.')
  const maker = join('art', 'make', name)
  const registered = relative(game, registeredDirectory(game, name))
  const inGame = (file: string) => resolveInside(game, join(registered, file))
  const inMaker = (file: string) => resolveInside(game, join(maker, file))
  const placement = inMaker(join(step, 'placement.json'))
  const revision = (): string => sha256(JSON.stringify([
    registered,
    ...[placement, inMaker('spec.json'), inMaker('requests/manifest.json'), inMaker('status.json'),
      inMaker('decisions.json'), inMaker('02-pixel/terrain.json'),
      ...outputFiles.map(inMaker), ...outputFiles.map(inGame)].map((file) => {
      if (!existsSync(file)) return null
      const info = statSync(file, { bigint: true })
      return [String(info.ino), String(info.mtimeNs), String(info.ctimeNs), String(info.size), file.endsWith('.json') ? sha256File(file) : null]
    })
  ]))
  return { maker, registered, inGame, inMaker, placement, revision }
}
type RoomFiles = ReturnType<typeof roomFiles>

function inRoom<T>(game: string, files: RoomFiles, action: () => T): T {
  return withRegistrationLock(game, files.maker, files.registered, action)
}

function openDrafts(game: string, name: string): string[] {
  const folder = resolveInside(game, draftsFolder)
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith(`${name}--`) && entry.name.endsWith('.json'))
    .map((entry) => join(draftsFolder, entry.name))
}

function statusRecord(dir: string, name: string, now: string, exported: boolean): StatusFile {
  return {
    version: 1, char: name, updatedAt: now, manifestSha256: sha256File(join(dir, 'requests', 'manifest.json')),
    steps: { [step]: { state: 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [], checks: [], message: null,
      outputs: exported ? outputFiles.map((file, i) => ({ file, label: ['맵 데이터', '바닥 그림', '배치 미리보기'][i] })) : [] } }
  }
}

/** Create the entire maker folder before exposing it in the asset list. */
function createRoomWork(game: string, files: RoomFiles, name: string, settings: MapSettings, placement: RoomPlacement) {
  const now = new Date().toISOString()
  const spec = newSpec(name, { kind: 'map', map: settings }, now, [])
  if (!spec.ok) throw new Error(spec.problems.map((problem) => problem.message).join(' '))
  const target = resolveInside(game, files.maker)
  const parent = dirname(target)
  if (existsSync(target)) throw new Error('같은 이름으로 만드는 에셋이 있습니다.')
  mkdirSync(parent, { recursive: true })
  const temp = join(parent, `.room-${name}-${randomUUID()}`)
  mkdirSync(temp)
  try {
    writeJsonAtomic(join(temp, 'spec.json'), spec.value)
    const manifest: ManifestFile = {
      version: 1, char: name, createdAt: now, specSha256: sha256File(join(temp, 'spec.json')),
      view: settings.view, tileSize: settings.tileSize,
      steps: [{ id: step, file: 'requests/05-map.md', gate: false, outDir: step }]
    }
    writeJsonAtomic(join(temp, 'requests', 'manifest.json'), manifest)
    writeFileSync(join(temp, manifest.steps[0].file), '앱의 방 편집 화면에서 작업합니다.\n')
    writeJsonAtomic(join(temp, step, 'placement.json'), placement)
    writeJsonAtomic(join(temp, 'status.json'), statusRecord(temp, name, now, false))
    renameSync(temp, target)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function roomSettings(game: string, name: string, raw: unknown): MapSettings {
  const spec = createMakeStore(game).readSpec(name)
  if (spec?.kind === 'map') return spec.map
  if (spec || !isRecord(raw)) throw new Error('방의 맵 설정을 읽을 수 없습니다.')
  const names = (value: unknown): string[] => Array.isArray(value)
    ? [...new Set(value.flatMap((entry: unknown) => isRecord(entry) && typeof entry.name === 'string' ? [entry.name] : []))] : []
  const fallback = { size: raw.size, tileSize: raw.tileSize, view: raw.view, tilesets: names(raw.tilesets), props: names(raw.props), description: '' }
  if (!isMapSettings(fallback)) throw new Error('방의 맵 설정을 읽을 수 없습니다.')
  return fallback
}

function openRoomLocked(game: string, name: string, files: RoomFiles): RoomSnapshot {
  const revision = files.revision()
  const inGame = readJsonOptional(files.inGame('map.json'))
  const made = readJsonOptional(files.inMaker('map.json'))
  const work = readJsonOptional(files.placement)
  const source = work === undefined ? inGame ?? made : work
  const hasSpec = existsSync(files.inMaker('spec.json'))
  const settings = roomSettings(game, name, source)
  // A maker folder can exist even when an imported v1 room has no material associations yet.
  const unlinkedLegacy = isRecord(inGame) && inGame.version === 1 && settings.tilesets.length === 0
  const fallback = readMapOutput(inGame ?? made, settings)
  const oldWork = isRecord(work) && work.version === undefined && fallback?.version === 1
    ? { ...fallback, ...work, version: 1 }
    : source
  const map = readMapOutput(oldWork, settings)
  if (!map) throw new Error('방의 배치 파일을 읽을 수 없습니다.')
  const resources = roomResources(game, settings, { ...map, tilesets: map.version === 2 ? map.tilesets : [] }, unlinkedLegacy)
  const placement = writeMapOutput(map, roomFootprints(resources.props), resources.inferred) as RoomPlacement
  if (map.version === 1 || (isRecord(source) && source.passCheck === 'needed')) placement.passCheck = 'needed'
  const unlinked = (unlinkedLegacy ? Object.keys(resources.tiles) : settings.tilesets)
    .filter((tile) => resources.tiles[tile] && !placement.tilesets.some((pair) => pair.name === tile))
  if (revision !== files.revision()) throw new Error(conflict)
  if (!hasSpec) {
    createRoomWork(game, files, name, settings, placement)
  } else if (work === undefined || map.version === 1) {
    writeJsonAtomic(files.placement, placement)
  }
  const previewFile = files.inGame('map-preview.png')
  const waitingForLinks = placement.tilesets.length === 0 && unlinked.length > 0
  const poses = (props: MapOutput['props']): unknown => props.map(({ name, x, y }) => [name, x, y])
  const originalPreview = waitingForLinks && fallback &&
    JSON.stringify([fallback.terrain, poses(fallback.props)]) === JSON.stringify([placement.terrain, poses(placement.props)]) && existsSync(previewFile)
    ? `data:image/png;base64,${readFileSync(previewFile).toString('base64')}` : null
  return {
    revision: files.revision(), settings, placement, registered: inGame !== undefined,
    inGame: isRecord(inGame) && sameRoom(inGame, placement),
    tiles: resources.tiles, props: resources.props, unlinked, warnings: resources.warnings, originalPreview,
    drafts: openDrafts(game, name)
  }
}

/** Compare editable fields. Derived preview metadata can differ until export. */
function sameRoom(a: Record<string, unknown>, b: RoomPlacement): boolean {
  const editable = ['terrain', 'terrains', 'props', 'tilesets', 'pass', 'passEdits', 'wallSets',
    'walls', 'wallPieces', 'exits', 'actors', 'feet', 'seed'] as const
  return a.version === 2 && !b.passCheck && editable.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))
}

export function openRoom(game: string, name: string): RoomSnapshot {
  const files = roomFiles(game, name)
  return inRoom(game, files, () => openRoomLocked(game, name, files))
}

export function createRoom(game: string, source: string, name: string, size: Point): ActionResult {
  try {
    const original = openRoom(game, source)
    const settings = { ...original.settings, size, tilesets: [...new Set([...original.settings.tilesets, ...original.placement.tilesets.map((t) => t.name)])] }
    if (!original.registered) throw new Error('게임에 넣은 방을 골라 새 방을 만드세요.')
    if (!isMapSettings(settings)) throw new Error('방 크기는 가로·세로 각각 8–128칸이어야 합니다.')
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      if (existsSync(resolveInside(game, files.registered))) throw new Error('같은 이름의 방이 이미 게임에 있습니다.')
      createRoomWork(game, files, name, settings, emptyRoom(original.placement, size))
      return { ok: true }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

function checkPlacement(value: unknown, settings: MapSettings): RoomPlacement {
  const output: MapOutput | null = readMapOutput(value, settings)
  if (output?.version !== 2 || !isRecord(value) || (value.passCheck !== undefined && value.passCheck !== 'needed')) {
    throw new Error('고친 방의 배치 파일을 읽을 수 없습니다.')
  }
  return output
}

function roomDraftPath(name: string, session: string): string {
  assertSafeSegment(name, ASSET_NAME, '방 이름을 읽을 수 없습니다.')
  if (!/^[a-f0-9-]{36}$/.test(session)) throw new Error('방 편집 창의 식별자를 읽을 수 없습니다.')
  return join(draftsFolder, `${name}--${session}.json`)
}

export function keepRoomDraft(game: string, name: string, session: string, placement: RoomPlacement): string {
  const draft = roomDraftPath(name, session)
  writeJsonAtomic(resolveInside(game, draft), placement)
  return draft
}

export function saveRoom(game: string, name: string, session: string, revision: string, placement: RoomPlacement, confirm: boolean): RoomSave {
  const files = roomFiles(game, name)
  const draft = roomDraftPath(name, session)
  const draftFile = resolveInside(game, draft)
  try {
    // Keep the proposal before checking ownership or writing placement.json, so a rejected write can be retrieved.
    writeJsonAtomic(draftFile, placement)
    return inRoom(game, files, () => {
      if (revision !== files.revision()) throw new Error(conflict)
      const settings = roomSettings(game, name, placement)
      const previous = checkPlacement(readJsonOptional(files.placement), settings)
      const next = checkPlacement(placement, settings)
      if ((previous.passCheck === 'needed' && !confirm) !== (next.passCheck === 'needed')) {
        throw new Error('지형 도구의 통행 확인으로 확인 여부를 바꾸세요.')
      }
      if (revision !== files.revision()) throw new Error(conflict)
      writeJsonAtomic(files.placement, next)
      const saved = files.revision()
      rmSync(draftFile, { force: true })
      return { ok: true, revision: saved }
    })
  } catch (error) { return { ok: false, message: errorMessage(error), draft: existsSync(draftFile) ? draft : '' } }
}

function writePng(file: string, image: RoomImage): void {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    const png = new PNG({ width: image.width, height: image.height })
    png.data = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength)
    writeFileSync(temp, PNG.sync.write(png))
    renameSync(temp, file)
  } finally { rmSync(temp, { force: true }) }
}

export function publishRoom(game: string, name: string, revision: string): ActionResult {
  try {
    const files = roomFiles(game, name)
    inRoom(game, files, () => {
      if (revision !== files.revision()) throw new Error(conflict)
      const room = openRoomLocked(game, name, files)
      const { passCheck, terrainEdits, ...data } = room.placement
      if (passCheck) throw new Error('지형의 통행을 먼저 확인하세요.')
      if (room.registered) throw new Error('이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다. 작업 파일은 저장되어 있습니다. 새 방을 만들어 넣거나 다음 업데이트를 기다려 주세요.')
      if (room.warnings.length) throw new Error(room.warnings.join(' '))
      if (room.unlinked.length > 0) throw new Error('사용할 타일셋의 위·아래 지형을 먼저 연결하세요.')
      const map = writeMapOutput(data, roomFootprints(room.props))
      const sets = map.tilesets.flatMap(({ name, upper, lower }) => room.tiles[name] ? [{ ...room.tiles[name], upper, lower }] : [])
      const { image, missingTilesets, junctions } = renderRoomGround(room.settings, map, sets)
      const preview = roomPreview(image, roomSprites(map, room.props))
      if (revision !== files.revision()) throw new Error(conflict)
      writePng(files.inMaker('map-ground.png'), image)
      writePng(files.inMaker('map-preview.png'), preview.image)
      writeJsonAtomic(files.inMaker('map.json'), { ...map, preview: preview.geometry, missingTilesets, junctions })
      const now = new Date().toISOString()
      writeJsonAtomic(files.inMaker('status.json'), statusRecord(resolveInside(game, files.maker), name, now, true))
    })
    return registerMake(game, name)
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}
