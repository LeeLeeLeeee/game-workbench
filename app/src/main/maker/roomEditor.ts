import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { PNG } from 'pngjs'
import { ROOM_OUTPUT_OLD } from '../../shared/contracts/maker'
import type { MakerRegistrationBackup, MaterialRegistrationPreview, RoomPublishApproval, RoomPublishResult } from '../../shared/contracts/maker'
import { stillPropLayers } from '../../shared/maker/propLayers'
import { PROP_LAYER_API } from '../../shared/maker/prop'
import { readPropLayers } from '../assets/propLayers'
import type { AixelImportResult, AixelRoomFormatConflict, AixelRoomMaterial, AixelRoomTarget } from '../../shared/aixelImport'
import { isGameScale } from '../../shared/contracts/assets'
import type { ActionResult, GameEntry } from '../../shared/contracts/shell'
import { GAME_GENRES } from '../../shared/gameGenre'
import type { ManifestFile, StatusFile } from '../../shared/maker/files'
import { TEMPLATE_HUMAN_HEIGHT, gameReferenceHeight } from '../../shared/maker/kinds'
import { readTerrainDetailEdits, type DetailSite, type PinnedDetail } from '../../shared/maker/terrainDetail'
import { DESIGN_BACKGROUND_ID, duplicateExitCells, exitLinks, roomActorNames, roomItemNames, isMapFix, isMapPictureFile, isMapSettings, isRoomSize, MAP_GROUND_MOTION, mapCanvas, mapCellKey, mapFixProblem, mapPictureFile, mapRegistrationVersionProblem, mapSizeProblem, mapTerrainsWithoutLabels, readMapOutput, readRoomMapOutput, roomMapSettings, readMapPictures, readTerrainReviewSettings, sameHiddenTerrains, unsupportedMapVersion, withV1MapDefaults, writeMapOutput, type MapExit, type MapOutput, type RoomExitLink, type MapPicture, type MapProp, type MapSettings, type MapV2 } from '../../shared/maker/map'
import { cleanRoomDoodleApplied, roomDoodleSourceID } from '../../shared/maker/roomDoodleImport'
import type { RoomResizeReceipt } from '../../shared/maker/roomResize'
import type { Point } from '../../shared/maker/projection'
import { DISPLAY_EDGE, MAX_RESOLUTION } from '../../shared/display'
import { addonApi, PICTURE_API, supportsOutsideFloor, supportsRoomPictures, wallAddonApis } from '../gym/playAddon'
import { OUTSIDE_API, ROOM_LIGHT_API, roomLitPreview } from '../../shared/maker/roomLight'
import { emptyRoom, keepRoomOrder, roomFootprints, roomMapMaterials, roomExitNames, roomNextOrder, roomFrame, roomRenderPlacement, roomSceneLayout, roomSprites, roomWallAddonMissing, roomWallSprites, samePreviewProps, sameRoomPlacementIgnoringTerrainLabels, type MapMaterialBlocker, type RoomConflict, type RoomCreated, type RoomDraft, type RoomEditRequired, type RoomLayoutChoice, type RoomLinkHere, type RoomLinkRoom, type RoomOpen, type RoomPictureImage, type RoomPictureImport, type RoomPlacement, type RoomRecoveryChoice, type RoomExitRename, type RoomRegistrationMigration, type RoomRenamedLink, type RoomSave, type RoomScene, type RoomSceneResult, type RoomSnapshot, numberedRoomName, roomExitMention } from '../../shared/maker/room'
import { blankRoom } from '../../shared/maker/blankRoom'
import { copyRoomPerimeter, refreshBoxWalls, refreshRoomWalls, resolveRoomWalls, roomWallOverrides, usedWallNames } from '../../shared/maker/roomWalls'
import { roomExitHeightBlocks } from '../../shared/maker/heightGeometry'
import { isLoweringHeight, mapHeight, paletteHeightFaceColors, roomHeightProblem, withMapHeight, withoutMapHeight } from '../../shared/maker/roomHeight'
import { hasDesignBackground, quarterFloor, registeredRoomGround, renderRoomGround, type RoomImage } from '../../shared/maker/roomGround'
import { newSpec } from '../../shared/maker/spec'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { readAssetInfo } from '../assets/layout'
import { registeredAssets } from '../assets/scan'
import { checkRoomPictureLoader, pictureLoaderOldMessage, readRoomPicture, roomPictureAddonOutdated, roomPictureLoader, roomValuesProblem, valuesLoaderOldMessage } from '../assets/mapPictures'
import { registrationBytes, registrationHash, registrationPath } from '../assets/registrationOutput'
import { readRegistration, registrationRecordPath } from '../assets/registrationState'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { hasRoomRegistration, registeredDirectory, registerMake, registrationPreview, requireShadowFreeRoomAddon, RoomShadowAddonError } from '../assets/transfer'
import { readJsonOptional, sha256, sha256File, writeJsonAtomic } from '../infra/jsonStore'
import { assertSafeSegment, resolveInside } from '../infra/pathGuard'
import { readSettings } from '../workbench'
import { readPaletteFile } from './palette'
import { mapMaterialBlockers } from './mapAssetSources'
import { readMapCompatibility } from './mapCompatibility'
import { captureRoomMaterialRevisions, installedRoomMaterialChanges, roomMaterialsChangedMessage, roomPropNames, roomTerrainMaterialNames, usedRoomMaterialRevisions, type RoomMaterialRevisions } from './roomMaterialRevisions'
import { checkedMakeDisplayName, makeDisplayName } from './management'
import { checkRoomDoodleApplication, readRoomDoodleImport } from './roomDoodleImport'
import { readRoomWalls, roomResources } from './roomResources'
import { previewScripts, refreshInstalledRoomRuntime, restorePublishedRoomRuntime, runtimeForRoomPublication, writeGeneratedFile, writeInstalledRoomRuntime } from './roomRuntime'
import { groundMotionPng, roomGroundMotion } from './roomGroundMotion'
import { addRoomVersion, markRoomCheck, markRoomInGame, nextRoomVersion, readRoomVersion, roomVersionsView, sceneVersions, versionPicturePath } from './roomVersionStore'
import { sameRoomVersion, type RoomCheckMark, type RoomVersionRecord, type RoomVersions, type RoomVersionSave, type RoomVersionTry } from '../../shared/maker/roomVersions'
import { createMakeStore } from './store'
import { getGameMake, productionSettings } from '../productionFiles'
import { aixelRoomFormatDifferences, readAixelRoomFormat, type AixelRoomFormat } from '../aixel/roomFormat'
import { getMake } from './usecases'

const step = '05-map'
const outputFiles = ['map.json', 'map-ground.png', 'map-preview.png']
const outputLabels = ['맵 데이터', '바닥 그림', '배치 미리보기']
const draftsFolder = '.workbench/room-drafts'
const conflict = '다른 창이나 파일에서 방이 바뀌었습니다. 최신 방을 다시 읽으세요.'
const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

function roomFiles(game: string, name: string) {
  assertSafeSegment(name, ASSET_NAME, '방 이름은 영문 소문자로 시작하는 2–32자여야 합니다. 소문자·숫자·밑줄을 쓸 수 있습니다.')
  const maker = join('art', 'make', name)
  const registered = relative(game, registeredDirectory(game, name))
  const inGame = (file: string) => resolveInside(game, join(registered, file))
  const inMaker = (file: string) => resolveInside(game, join(maker, file))
  const placementPath = join(step, 'placement.json')
  const checkWorkFolder = () => {
    const options = { label: '방 작업 폴더' }
    resolveInside(game, maker, options)
    resolveInside(game, join(maker, step), options)
  }
  checkWorkFolder()
  const placement = inMaker(placementPath)
  const sourcePicture = (file: string) => `${maker}/${step}/${file}`
  const installedPicture = (file: string) => `${registered}/${file}`
  const revision = (): string => {
    checkWorkFolder()
    const picturePaths = new Set<string>()
    for (const [json, locate] of [[placement, sourcePicture], [inMaker('map.json'), sourcePicture], [inGame('map.json'), installedPicture]] as const) {
      let map: unknown
      try { map = readJsonOptional(json) } catch { continue }
      if (!isRecord(map) || (map.version !== 2 && map.version !== 3)) continue
      for (const picture of readMapPictures(map.pictures) ?? []) picturePaths.add(locate(picture.file))
    }
    return sha256(JSON.stringify([
      registered,
      ...[inMaker(placementPath), inMaker('spec.json'), inMaker('requests/manifest.json'), inMaker('status.json'),
        inMaker('decisions.json'), inMaker('02-pixel/terrain.json'), inMaker('02-pixel/pixel.png'),
        ...[...outputFiles, MAP_GROUND_MOTION].map(inMaker), ...[...outputFiles, MAP_GROUND_MOTION].map(inGame)].map((file) => {
        if (!existsSync(file)) return null
        const info = statSync(file, { bigint: true })
        return [String(info.ino), String(info.mtimeNs), String(info.ctimeNs), String(info.size), file.endsWith('.json') ? sha256File(file) : null]
      }),
      ...[...picturePaths].sort().map((path) => {
        try { return [path, registrationHash(game, path)] }
        catch (error) { return [path, errorMessage(error)] }
      })
    ]))
  }
  const resizeHistory = () => resolveInside(game, roomResizeHistoryPath(name))
  return { name, maker, registered, inGame, inMaker, placement, revision, sourcePicture, installedPicture, resizeHistory }
}
type RoomFiles = ReturnType<typeof roomFiles>
type ReadLegacyPaint = (maker: string) => unknown

function roomPictures(game: string, map: RoomPlacement, locate: RoomFiles['sourcePicture'], warnings: string[]) {
  const pictures: [string, RoomPictureImage][] = []
  for (const picture of map.pictures ?? []) {
    const path = locate(picture.file)
    try {
      const source = readRoomPicture(registrationBytes(game, path), path)
      const [x, y, w, h] = picture.crop ?? [0, 0, 0, 0]
      if (x + w > source.image.width || y + h > source.image.height) throw new Error(`방 그림의 잘라 쓸 자리가 그림 밖으로 나갑니다: ${path}`)
      pictures.push([picture.id, source])
    }
    catch (error) { warnings.push(errorMessage(error)) }
  }
  return pictures.length ? Object.fromEntries(pictures) : undefined
}

/** The pictures only the newest saved version still has, for 「N판과 견주기」. One that no longer reads is told there. */
function withVersionPictures(game: string, files: RoomFiles, map: RoomPlacement, pictures: ReturnType<typeof roomPictures>, latest: RoomPlacement | undefined) {
  const gone = latest?.pictures?.filter(({ id }) => !map.pictures?.some((picture) => picture.id === id))
  if (!latest || !gone?.length) return pictures
  return { ...roomPictures(game, { ...latest, pictures: gone }, files.sourcePicture, []), ...pictures }
}

/** Copy originals when an installed room is opened for editing for the first time. */
function installedPictureSources(game: string, files: RoomFiles, map: RoomPlacement) {
  return (map.pictures ?? []).flatMap(({ file }) => {
    const source = registrationBytes(game, files.sourcePicture(file))
    const installed = registrationBytes(game, files.installedPicture(file))
    if (source && installed && !source.equals(installed)) throw new Error(`작업 그림과 게임 그림이 다릅니다: ${file}`)
    return source || !installed ? [] : [{ file, bytes: installed }]
  })
}

function writePictureCopies(folder: string, pictures: { file: string; bytes: Buffer }[]) {
  if (pictures.length) mkdirSync(join(folder, 'pictures'), { recursive: true })
  for (const { file, bytes } of pictures) writeFileSync(join(folder, file), bytes, { flag: 'wx' })
}

function readRoomData(files: RoomFiles) {
  const errors: unknown[] = []
  const read = (file: string) => {
    try { return readJsonOptional(file) } catch (error) { errors.push(error) }
  }
  const inGame = read(files.inGame('map.json'))
  const made = read(files.inMaker('map.json'))
  const work = read(files.placement)
  return { work, made, inGame, errors }
}

function roomVersionProblem({ work, made, inGame }: ReturnType<typeof readRoomData>): string | undefined {
  return unsupportedMapVersion(work) ?? unsupportedMapVersion(made) ?? unsupportedMapVersion(inGame)
}

function requireConnectedExitHeights(placement: RoomPlacement): void {
  const [blocked] = roomExitHeightBlocks(placement)
  if (blocked) throw new Error(blocked.message)
}

function requireRegistrableRoom(game: string, placement: RoomPlacement): void {
  requireConnectedExitHeights(placement)
  const problem = mapRegistrationVersionProblem(placement, readMapCompatibility(game))
  if (problem) throw new Error(problem)
}

function requireSupportedRoom(data: ReturnType<typeof readRoomData>): void {
  const problem = roomVersionProblem(data)
  if (problem) throw new Error(problem)
}

export function roomReadOnlyReason(game: string, name: string): string | undefined {
  return roomVersionProblem(readRoomData(roomFiles(game, name)))
}

function inRoom<T>(game: string, files: RoomFiles, action: () => T): T {
  return withRegistrationLock(game, files.maker, files.registered, action)
}

/** Whether the game has scripts of its own, which may hold cells of its rooms. The app's add-ons and scenes keep none. */
function hasOwnCode(folder: string, top = true): boolean {
  return readdirSync(folder, { withFileTypes: true }).some((entry) => entry.isFile() ? /\.(?:gd|cs)$/.test(entry.name)
    : entry.isDirectory() && !entry.name.startsWith('.') && !(top && ['addons', 'generated', 'art'].includes(entry.name)) && hasOwnCode(join(folder, entry.name), false))
}

function roomResizeHistoryPath(name: string): string {
  return join('.workbench/room-resizes', `${name}.json`)
}

function roomResizeHistorySnapshot(file: () => string, name: string) {
  try {
    return { resizeHistory: readRoomResizeHistory(file()) }
  } catch {
    return { resizeHistoryProblem: `방의 좌표 이동 기록을 읽을 수 없습니다. ${roomResizeHistoryPath(name)}` }
  }
}

function readRoomResizeHistory(file: string): RoomResizeReceipt[] {
  const data = readJsonOptional(file)
  if (data === undefined) return []
  if (!Array.isArray(data) || !data.every((entry: unknown) =>
    isRecord(entry) && typeof entry.id === 'string' && isRoomSize(entry.size) &&
    Array.isArray(entry.changes) && entry.changes.length > 0 &&
    (entry.acknowledged === undefined || entry.acknowledged === true))) {
    throw new Error('등록한 방의 크기 변경 기록을 읽을 수 없습니다.')
  }
  for (const { changes } of data) checkResizeChanges(changes)
  return data as RoomResizeReceipt[]
}

export function acknowledgeRoomResize(game: string, name: string, id: string): RoomResizeReceipt[] {
  const files = roomFiles(game, name)
  return inRoom(game, files, () => {
    const { resizeHistory: history, resizeHistoryProblem } = roomResizeHistorySnapshot(files.resizeHistory, name)
    if (!history) throw new Error(resizeHistoryProblem)
    const receipt = history.find((entry) => entry.id === id)
    if (receipt && !receipt.acknowledged) {
      receipt.acknowledged = true
      writeJsonAtomic(files.resizeHistory(), history)
    }
    return history
  })
}

function openDrafts(game: string, name: string): string[] {
  const folder = resolveInside(game, draftsFolder)
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith(`${name}--`) && entry.name.endsWith('.json'))
    .filter((entry) => {
      try {
        const draft = readJsonOptional(join(folder, entry.name))
        return !stagedDraft(draft) || !equal(draft.base, draft.placement)
      } catch {
        return true
      }
    })
    .map((entry) => join(draftsFolder, entry.name))
}

function statusRecord(dir: string, name: string, now: string): StatusFile {
  return {
    version: 1, char: name, updatedAt: now, manifestSha256: sha256File(join(dir, 'requests', 'manifest.json')),
    steps: { [step]: { state: 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [], checks: [], message: null,
      outputs: [] } }
  }
}

// Legacy projection data stays on disk for old readers, outside the editable layout.
function keepLegacyShadowFields<T>(value: T, source: unknown): T {
  if (!isRecord(source)) return value
  return { ...value,
    ...(Object.hasOwn(source, 'shadowPalette') && { shadowPalette: source.shadowPalette }),
    ...(Object.hasOwn(source, 'wallShades') && { wallShades: source.wallShades }) }
}

/** Create the entire maker folder before exposing it in the asset list. */
function createRoomWork(game: string, files: RoomFiles, name: string, settings: MapSettings, placement: RoomPlacement, displayName?: string,
  pictures: { file: string; bytes: Buffer }[] = [], preview?: string) {
  const now = new Date().toISOString()
  const spec = newSpec(name, { kind: 'map', map: settings }, now)
  if (!spec.ok) throw new Error(spec.problems.map((problem) => problem.message).join(' '))
  const target = resolveInside(game, files.maker)
  const parent = dirname(target)
  if (existsSync(target)) throw new Error('같은 이름으로 만드는 에셋이 있습니다.')
  mkdirSync(parent, { recursive: true })
  const temp = join(parent, `.room-${name}-${randomUUID()}`)
  mkdirSync(temp)
  try {
    writeJsonAtomic(join(temp, 'spec.json'), spec.value)
    if (displayName) writeJsonAtomic(join(temp, '_display.json'), { name: displayName })
    const manifest: ManifestFile = {
      version: 1, char: name, createdAt: now, specSha256: sha256File(join(temp, 'spec.json')),
      view: settings.view, tileSize: settings.tileSize,
      steps: [{ id: step, file: 'requests/05-map.md', gate: false, outDir: step }]
    }
    writeJsonAtomic(join(temp, 'requests', 'manifest.json'), manifest)
    writeFileSync(join(temp, manifest.steps[0].file), '앱의 방 편집 화면에서 작업합니다.\n')
    writeJsonAtomic(join(temp, step, 'placement.json'), placement)
    writePictureCopies(join(temp, step), pictures)
    if (preview) copyFileSync(preview, join(temp, 'map-preview.png'))
    writeJsonAtomic(join(temp, 'status.json'), statusRecord(temp, name, now))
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
  const fallback = { size: raw.size, tileSize: raw.tileSize, view: raw.view, tilesets: names(raw.tilesets), wallSets: names(raw.wallSets), props: names(raw.props), description: '' }
  if (!isMapSettings(fallback)) throw new Error('방의 맵 설정을 읽을 수 없습니다.')
  return fallback
}

function roomHeightFaceColors(game: string, name: string) {
  const requested = createMakeStore(game).readSpec(name)?.criteria.palette.colors
  return (requested?.length ? paletteHeightFaceColors(requested) : undefined) ?? legacyHeightFaceColors(game)
}

function legacyHeightFaceColors(game: string, map?: unknown) {
  const legacy = isRecord(map) && Array.isArray(map.shadowPalette) ? paletteHeightFaceColors(map.shadowPalette) : undefined
  if (legacy) return legacy
  const palette = readPaletteFile(game, readSettings(game).palette || 'palettes/game.gpl')
  if (palette.ok) return paletteHeightFaceColors(palette.colors)
}

const legacyExitCells = { allowDuplicateExitCells: true }

function checkEmptyLowerLinks(links: MapV2['tilesets'], tiles: RoomSnapshot['tiles']) {
  const invalid = links.find(({ name, lower }) => lower === null && !tiles[name]?.lowerEmpty)
  if (invalid) throw new Error(`「${invalid.name}」의 아래 타일이 빈 곳일 때만 아래 지형 없이 연결할 수 있습니다.`)
}
const duplicateExitMessage = '같은 칸에 있는 출입구 중 남길 출입구를 먼저 고르세요.'

function roomGameSettings(game: string) {
  try {
    const make = getGameMake(productionSettings(game))
    return { characterReferenceHeight: gameReferenceHeight(make), floorThickness: make.view === 'quarter' ? make.floorThickness : 0 }
  } catch {
    return { characterReferenceHeight: TEMPLATE_HUMAN_HEIGHT, floorThickness: 0 }
  }
}

function roomLayoutVersions({ work, made, inGame }: ReturnType<typeof readRoomData>) {
  if (work !== undefined || !isRecord(made) || !isRecord(inGame)) return
  const madeVersion = made.version
  const installedVersion = inGame.version
  if (typeof madeVersion === 'number' && typeof installedVersion === 'number' &&
      madeVersion !== installedVersion && (madeVersion === 3 || installedVersion === 3)) {
    const size = (value: unknown): Point | undefined =>
      Array.isArray(value) && value.length === 2 && value.every(Number.isInteger) ? [value[0], value[1]] : undefined
    const madeSize = size(made.size)
    const installedSize = size(inGame.size)
    const installedProblem = madeSize && installedSize && !equal(madeSize, installedSize)
      ? '설치본 크기가 현재 제작 설정과 달라 방 편집에서 열 수 없습니다. 제작본을 여세요.'
      : undefined
    return { madeVersion, installedVersion, madeSize, installedSize, installedProblem }
  }
}

const chooseLayoutMessage = '제작본과 설치본의 맵 형식이 다릅니다. 방 편집에서 이어서 작업할 배치를 고르세요.'

type OpenedRoom = {
  room: RoomSnapshot; materialRevisions: RoomMaterialRevisions
  installedTerrains: unknown; installedPreviewOutsideApi: unknown; preparedPreviewOutsideApi: unknown
}

function openRoomLocked(game: string, name: string, files: RoomFiles, readLegacyPaint?: ReadLegacyPaint,
  registrationMigration?: RoomRegistrationMigration, expectedRevision?: string, layout?: RoomLayoutChoice): OpenedRoom
function openRoomLocked(game: string, name: string, files: RoomFiles, readLegacyPaint: ReadLegacyPaint | undefined,
  registrationMigration: RoomRegistrationMigration | undefined, expectedRevision: string, layout: RoomLayoutChoice | undefined,
  deferMigratedLayout: boolean, inspect?: 'work' | 'installed'): OpenedRoom | RoomEditRequired
function openRoomLocked(game: string, name: string, files: RoomFiles, readLegacyPaint?: ReadLegacyPaint,
  registrationMigration?: RoomRegistrationMigration, expectedRevision?: string, layout?: RoomLayoutChoice,
  deferMigratedLayout = false, inspect?: 'work' | 'installed'): OpenedRoom | RoomEditRequired {
  const revision = files.revision()
  const data = readRoomData(files)
  requireSupportedRoom(data)
  if (expectedRevision !== undefined && expectedRevision !== revision) throw new Error(conflict)
  if (data.errors.length) throw data.errors[0]
  const { inGame, made } = data
  const work = inspect === 'installed' ? undefined : data.work
  const versions = roomLayoutVersions(data)
  if (versions && !layout && !inspect) throw new Error(chooseLayoutMessage)
  if (layout && (!versions || layout.revision !== revision || (layout.source !== 'made' && layout.source !== 'installed'))) {
    throw new Error(conflict)
  }
  if (layout?.source === 'installed' && versions?.installedProblem) throw new Error(versions.installedProblem)
  const source = inspect === 'installed' ? inGame : inspect === 'work' ? work
    : work === undefined ? (layout?.source === 'made' ? made : inGame ?? made) : work
  const hasSpec = existsSync(files.inMaker('spec.json'))
  const configured = roomSettings(game, name, source)
  const settings = roomMapSettings(configured, source)
  // A maker folder can exist even when an imported v1 room has no material associations yet.
  const unlinkedLegacy = isRecord(inGame) && inGame.version === 1 && settings.tilesets.length === 0
  const fallback = readRoomMapOutput(inGame ?? made, configured)
  const oldWork = work === undefined ? source : withV1MapDefaults(work, fallback)
  const map = readMapOutput(oldWork, settings, legacyExitCells)
  if (isRecord(oldWork)) checkResizeChanges(oldWork.resizeChanges)
  if (!map) throw new Error('방의 배치 파일을 읽을 수 없습니다.')
  const repairPropPassage = map.version !== 1 && isRecord(work) && typeof work.terrainMigratedFrom === 'string' &&
    work.passCheck === 'needed' && work.propPassageMigrated !== true
  // The old receipt remains after a registration-only migration.
  const writesWork = !inspect && !registrationMigration && (!hasSpec || work === undefined || map.version === 1 || repairPropPassage)
  if (writesWork && deferMigratedLayout && existsSync(files.inMaker('registered.json')) &&
      existsSync(resolveInside(game, registrationRecordPath(files.maker)))) return { editRequired: true }
  const unusedTilesets = readUnusedTilesets(oldWork, map.version === 1 ? [] : map.tilesets)
  const resources = roomResources(game, settings, { ...map, tilesets: map.version === 1 ? [] : map.tilesets }, unusedTilesets, !inspect)
  if (map.version !== 1) checkEmptyLowerLinks(map.tilesets, resources.tiles)
  const layoutForPassage = repairPropPassage
    ? { ...map, props: map.props.map(({ pass, ...prop }) => pass === 'walk' ? prop : { ...prop, pass }) }
    : map
  let placement: RoomPlacement = writeMapOutput(layoutForPassage, roomFootprints(resources.props), resources.inferred)
  if (isRecord(oldWork)) {
    const review = readTerrainReviewSettings(oldWork.terrainReviewSettings, placement.terrains, placement.view)
    if (review) placement.terrainReviewSettings = review
  }
  if (isRecord(oldWork) && typeof oldWork.designBackground === 'boolean') placement.designBackground = oldWork.designBackground
  if (placement.doodleApplied !== undefined) {
    const applied = cleanRoomDoodleApplied(placement, placement.doodleApplied)
    if (work !== undefined && applied) placement.doodleApplied = applied
    else delete placement.doodleApplied
  }
  if (readLegacyPaint && hasSpec && placement.terrainEdits === undefined &&
      (existsSync(files.inMaker('02-pixel/terrain.json')) || existsSync(files.inMaker('02-pixel/pixel.png')) ||
       createMakeStore(game).readManifest(name)?.steps.some(({ id }) => id === '02-pixel'))) {
    const fields = readLegacyPaint(resolveInside(game, files.maker))
    if (!isRecord(fields)) throw new Error('옛 방에서 칠한 지형 칸을 읽을 수 없습니다.')
    placement = checkPlacement({ ...placement, ...fields }, settings, legacyExitCells)
  }
  if (map.version === 1 || repairPropPassage) placement.propPassageMigrated = true
  if (map.version === 1 || (isRecord(source) && source.passCheck === 'needed')) placement.passCheck = 'needed'
  const unlinked = (unlinkedLegacy ? Object.keys(resources.tiles) : settings.tilesets)
    .filter((tile) => resources.tiles[tile] && !unusedTilesets.includes(tile) && !placement.tilesets.some((pair) => pair.name === tile))
  if (writesWork && revision !== files.revision()) throw new Error(conflict)
  const fromInstalled = work === undefined && source === inGame
  const copies = writesWork && fromInstalled ? installedPictureSources(game, files, placement) : []
  const faceColors = placement.version === 3 ? placement.heightFaceColors ?? legacyHeightFaceColors(game,
    layout?.source === 'made' ? made : (inGame ?? made))
    : placement.view === 'quarter' ? roomHeightFaceColors(game, name) : undefined
  const migratedDraft = keepLegacyShadowFields(placement, work ?? source)
  if (writesWork && !hasSpec) createRoomWork(game, files, name, settings, migratedDraft, undefined, copies)
  else if (writesWork) {
    writePictureCopies(files.inMaker(step), copies)
    writeJsonAtomic(files.placement, migratedDraft)
  }
  const openedRevision = writesWork ? files.revision() : revision
  if (writesWork && !equal(readJsonOptional(files.placement), migratedDraft)) throw new Error(conflict)
  const previewFile = files.inGame('map-preview.png')
  const groundFile = files.inGame('map-ground.png')
  const waitingForLinks = placement.tilesets.length === 0 && unlinked.length > 0
  const sameTerrain = fallback && equal(fallback.terrain, placement.terrain)
  const sameTerrainDrawing = sameTerrain && sameHiddenTerrains(fallback.terrains, placement.terrains)
  const side = placement.view === 'side' && fallback && inGame !== undefined &&
    (fallback.version === 1 || fallback.tilesets.length === 0)
    ? { size: fallback.size, terrain: fallback.terrain, terrains: fallback.terrains } : undefined
  const canReuseGround = placement.view === 'side' ? !!side : waitingForLinks && sameTerrainDrawing
  const ground = canReuseGround && existsSync(groundFile) ? readInstalledGround(game, groundFile) : null
  const [width, height] = mapCanvas(side ? { ...settings, size: side.size } : settings)
  const originalGround = ground && fallback && (placement.view !== 'side' || (ground.width === width && ground.height === height))
    ? { width: ground.width, height: ground.height, data: new Uint8Array(ground.data),
      designBackground: hasDesignBackground(fallback.version === 1 ? undefined : fallback.pictures),
      ...(fallback.version !== 1 && fallback.ground.floor && { floor: fallback.ground.floor }),
      hiddenTerrains: fallback.terrains.filter(({ draw }) => draw === false).map(({ id }) => id), side }
    : null
  const terrainColors = (map: MapOutput) => map.terrains.map(({ id, color }) => [id, color])
  const sameSidePreview = side && fallback && equal(terrainColors(fallback), terrainColors(placement))
  const originalPreview = waitingForLinks && sameTerrainDrawing && (placement.view !== 'side' || sameSidePreview) &&
    !originalGround && existsSync(previewFile)
    ? `data:image/png;base64,${readFileSync(previewFile).toString('base64')}` : null
  const originalPreviewMatchesPlacement = !!originalPreview && !!fallback && samePreviewProps(fallback.props, placement.props) &&
    (fallback.version === 1
    ? usedWallNames(placement.walls).size === 0
    : equal(fallback.walls, placement.walls) && equal(fallback.wallPieces, placement.wallPieces))
  const store = createMakeStore(game)
  const makerNames = new Set(store.listChars())
  const pictures = roomPictures(game, placement, fromInstalled && !writesWork ? files.installedPicture : files.sourcePicture, resources.warnings)
  const samePictures = sameRegisteredRoomPictures(game, files, placement, pictures)
  const resizedGround = originalGround?.side && !placement.tilesets.length && placement.resizeChanges?.length
  const { characterReferenceHeight, floorThickness } = roomGameSettings(game)
  const renderSettings = settings.view === 'quarter' && floorThickness ? { ...settings, floorThickness } : settings
  const floor = quarterFloor(renderSettings, placement, placement.tilesets.flatMap(({ name, upper, lower }) =>
    resources.tiles[name] ? [{ ...resources.tiles[name], upper, lower }] : []))
  const savedVersions = roomVersions(game, name, settings)
  const installed = inGame === undefined || savedVersions.inGame !== undefined
    ? null : readRoomMapOutput(inGame, configured, legacyExitCells)
  const snapshot: RoomSnapshot = {
    revision: openedRevision, settings: renderSettings, placement, ...(faceColors && { heightFaceColors: faceColors }), registered: hasRoomRegistration(game, name),
    registrationMigration,
    mapCompatibility: readMapCompatibility(game), ...(hasOwnCode(game) && { ownCode: true as const }),
    doodleImport: readRoomDoodleImport(game, store, name, files.maker),
    outsideFloor: placement.view === 'quarter' && installedOutsideFloor(game),
    characterReferenceHeight,
    changedMaterials: installedRoomMaterialChanges(game, name, settings),
    materialBlockers: mapMaterialBlockers(store, roomMapMaterials({
      ...settings,
      tilesets: [...settings.tilesets, ...Object.keys(resources.tiles).filter((name) => makerNames.has(name))],
      wallSets: [...(settings.wallSets ?? []), ...Object.keys(resources.wallSets).filter((name) => makerNames.has(name))]
    }, { ...placement, unusedTilesets: undefined, unusedWallSets: undefined })),
    inGame: isRecord(inGame) && sameRegisteredRoom(inGame, placement) && samePictures && !resizedGround &&
      isDeepStrictEqual(isRecord(inGame.ground) ? inGame.ground.floor : undefined, floor),
    ...(inGameIsDraft(inGame, made) && fallback && fallback.version !== 1 ? { inGameDraft: { props: fallback.props } } : {}),
    ...(installed && { unnumberedInstalledTerrain: installed.version === 1 ? {}
      : { terrainOrder: installed.terrainOrder, tilesets: installed.tilesets } }),
    legacyGameDifference: isRecord(inGame) && inGame.version === 1
      ? Array.isArray(inGame.pass) ? '작업 파일을 새 방 형식으로 열었습니다.' : '옛 방에 없던 통행 정보가 작업 파일에 추가됐습니다.'
      : undefined,
    tiles: resources.tiles, materials: resources.materials, props: resources.props, unusableProps: resources.unusableProps, actors: resources.actors, items: resources.items, wallSets: resources.wallSets,
    pictures: withVersionPictures(game, files, placement, pictures, savedVersions.latest),
    ...(placement.pictures?.length ? { pictureAddonOutdated: roomPictureAddonOutdated(game, placement.version) } : {}),
    scene: latestRoomScene(game, name), sceneCurrent: false, viewport: roomViewport(game), clearColor: gameClearColor(game), unlinked, tilesetReviews: resources.tilesetReviews,
    warnings: resources.warnings, notices: resources.notices, wallRevision: resources.wallRevision, wallSetProblems: resources.wallSetProblems, originalGround, originalPreview,
    originalPreviewMatchesPlacement,
    drafts: openDrafts(game, name), ...roomResizeHistorySnapshot(files.resizeHistory, name),
    versions: savedVersions
  }
  snapshot.sceneCurrent = roomSceneIsCurrent(snapshot)
  if (openedRevision !== files.revision()) throw new Error(conflict)
  return {
    room: snapshot, materialRevisions: resources.materialRevisions,
    installedTerrains: isRecord(inGame) ? inGame.terrains : undefined,
    installedPreviewOutsideApi: isRecord(inGame) ? inGame.previewOutsideApi : undefined,
    preparedPreviewOutsideApi: isRecord(made) ? made.previewOutsideApi : undefined
  }
}

function sameRegisteredRoomPictures(game: string, files: RoomFiles, map: RoomPlacement,
  pictures: Record<string, RoomPictureImage> | undefined): boolean {
  return (map.pictures ?? []).every(({ id, file }) => {
    try { return !!pictures?.[id] && pictures[id].hash === registrationHash(game, files.installedPicture(file)) }
    catch { return false }
  })
}

export function sameWorkingRoomPictures(game: string, name: string, map: RoomPlacement, hasPlacement: boolean): boolean {
  if (!map.pictures?.length) return true
  try {
    const files = roomFiles(game, name)
    const source = (file: string) => {
      const path = files.sourcePicture(file)
      return hasPlacement || registrationPath(game, path).stat ? path : files.installedPicture(file)
    }
    return sameRegisteredRoomPictures(game, files, map, roomPictures(game, map, source, []))
  } catch {
    return false
  }
}

/** Compare editable fields. Derived preview metadata can differ until export. */
/** W60d: the game holds the layout draft 배치 초안 put in (a room format of this app), with nothing placed on it yet. */
function inGameIsDraft(inGame: unknown, made: unknown): boolean {
  const empty = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0)
  return isRecord(inGame) && (inGame.version === 2 || inGame.version === 3) && isDeepStrictEqual(inGame, made) &&
    empty(inGame.actors) && empty(inGame.exits) && empty(inGame.items)
}

export function sameRegisteredRoom(a: Record<string, unknown>, b: RoomPlacement): boolean {
  const editable = ['size', 'tileSize', 'view', 'terrain', 'props', 'tilesets', 'pass', 'passEdits', 'wallSets',
    'walls', 'wallPieces', 'exits', 'actors', 'feet', 'seed'] as const
  const heights = ['heightStep', 'heights', 'stairs', 'heightFaces', 'heightFaceColors'] as const
  return a.version === b.version && !b.passCheck && editable.every((key) => isDeepStrictEqual(a[key], b[key])) &&
    isDeepStrictEqual(a.terrainOrder, b.terrainOrder) &&
    isDeepStrictEqual(mapTerrainsWithoutLabels(a.terrains), mapTerrainsWithoutLabels(b.terrains)) &&
    (b.version !== 3 || heights.every((key) => isDeepStrictEqual(a[key], b[key]))) &&
    isDeepStrictEqual(a.items ?? [], b.items ?? []) &&
    isDeepStrictEqual(a.rest, b.rest) &&
    isDeepStrictEqual(readMapPictures(a.pictures), b.pictures ?? []) &&
    (a.lowFrontWalls ?? false) === (b.lowFrontWalls ?? false) &&
    isDeepStrictEqual(readTerrainDetailEdits(a.terrainDetailEdits, b.size), readTerrainDetailEdits(b.terrainDetailEdits, b.size)) &&
    (a.brightness ?? 100) === (b.brightness ?? 100) && a.backdrop === b.backdrop
}

function usesAixelMaterial(map: MapOutput, { asset, kind }: AixelRoomMaterial): boolean {
  if (kind === 'prop') return roomPropNames(map).has(asset)
  if (kind === 'material') return roomTerrainMaterialNames(map).has(asset)
  if (map.version === 1) return false
  if (kind === 'tileset') return map.tilesets.some(({ name }) => name === asset)
  if (kind === 'wall') return usedWallNames(map.walls, map.version === 3 ? map.heightFaces : undefined).has(asset)
  if (kind === 'character') return roomActorNames(map).has(asset)
  return kind === 'item' && roomItemNames(map).has(asset)
}

function readAixelRoom(game: string, name: string) {
  const files = roomFiles(game, name)
  const { work, made, inGame } = readRoomData(files)
  const settings = roomSettings(game, name, work ?? inGame ?? made)
  return {
    files, settings, work, inGame,
    working: readRoomMapOutput(work ?? made, settings, legacyExitCells),
    installed: readRoomMapOutput(inGame, settings, legacyExitCells)
  }
}

/** Re-read room layouts while applying the plan, after choosing which metadata to keep. */
export function aixelRoomImportApproval(game: string, material: AixelRoomMaterial, metadata: { installed: unknown; incoming: unknown },
  planHash: string, approval?: string): Extract<AixelImportResult, { status: 'needs-room-approval' }> | null {
  const installed = readAixelRoomFormat(material.kind, metadata.installed)
  const incoming = readAixelRoomFormat(material.kind, metadata.incoming)
  if (!installed || !incoming || (installed.tileSize === incoming.tileSize && installed.view === incoming.view)) return null
  const rooms: AixelRoomFormatConflict[] = []
  for (const name of [...sideRoomNames(game, '').keys()].sort()) {
    try {
      const files = roomFiles(game, name)
      const { work, made, inGame } = readRoomData(files)
      const differences = new Set<string>()
      for (const raw of [inGame, work ?? made]) {
        const format = readAixelRoomFormat('tileset', raw)
        if (!format?.view) continue
        const settings = { ...roomSettings(game, name, raw), tileSize: format.tileSize, view: format.view }
        const map = readRoomMapOutput(raw, settings, legacyExitCells)
        if (map && usesAixelMaterial(map, material)) {
          for (const difference of aixelRoomFormatDifferences(incoming, format, '방')) differences.add(difference)
        }
      }
      if (differences.size) rooms.push({ name, title: roomLinkTitle(game, files), differences: [...differences] })
    } catch { /* Unreadable layouts cannot be checked for asset use. */ }
  }
  if (!rooms.length) return null
  const roomApproval = sha256(JSON.stringify({ planHash, rooms }))
  if (approval === roomApproval) return null
  const details = rooms.map(({ title, differences }) => `「${title}」 ${differences.join(' · ')}`).join(', ')
  return { status: 'needs-room-approval', roomApproval, rooms,
    why: `이 에셋을 쓰는 방과 규격이 다릅니다 · ${details}. 가져오기에서 항목을 열어 하나씩 확인하세요.` }
}

function aixelRoomUnchecked(game: string, name: string, data: ReturnType<typeof readAixelRoom>): boolean {
  const versions = roomVersions(game, name, data.settings)
  const checked = versions.versions.find(({ version }) => version === versions.inGame)
  if (checked?.check?.tried?.result !== 'ok' || !isRecord(data.inGame)) return true
  try {
    const placement = checkPlacement(readRoomVersion(game, name, checked.version), data.settings, legacyExitCells)
    return !sameRegisteredRoom(data.inGame, placement)
  } catch { return true }
}

export function findAixelRooms(game: string, materials: AixelRoomMaterial[], actor?: string): AixelRoomTarget[] {
  if (!actor && !materials.some(({ kind }) => kind !== 'effect' && kind !== 'effect-set')) return []
  const registered = registeredAssets(game).assets.filter(({ kind }) => kind === 'map')
  const names = new Map(registered.map(({ name, title }) => [name, title]))
  if (actor) {
    const store = createMakeStore(game)
    for (const name of store.listChars()) {
      if (!names.has(name) && store.readSpec(name)?.kind === 'map') names.set(name, makeDisplayName(game, name))
    }
  }
  const actorCount = (map: MapOutput | null) => !map || map.version === 1 ? 0 : map.actors.filter(({ asset }) => asset === actor).length
  const targets: AixelRoomTarget[] = []
  for (const [name, title] of names) {
    const data = readAixelRoom(game, name)
    const { files, working, installed } = data
    const count = actor ? Math.max(actorCount(working), actorCount(installed)) : 0
    if (!count && !(installed && materials.some((material) => usesAixelMaterial(installed, material)))) continue
    targets.push({ name, title, count, revision: files.revision(), unchecked: aixelRoomUnchecked(game, name, data) })
  }
  return targets
}

const roomDraftProblem = '작업 중인 배치가 있습니다. 방에서 배치를 확인한 뒤 게임에 넣으세요.'

function canRefreshAixelRoom(game: string, name: string, data: ReturnType<typeof readAixelRoom>): boolean {
  const { working, inGame, work } = data
  return !!working && working.version !== 1 && isRecord(inGame) &&
    !(isRecord(work) && (work.passCheck || (Array.isArray(work.resizeChanges) && work.resizeChanges.length))) && !openDrafts(game, name).length &&
    sameRegisteredRoom(inGame, working) && sameWorkingRoomPictures(game, name, working, !!work)
}

export function refreshAixelRoom(game: string, target: AixelRoomTarget, confirmed: boolean, legacy?: ReadLegacyPaint, scripts?: string): RoomPublishResult {
  const { name, revision } = target
  const data = readAixelRoom(game, name)
  if (data.files.revision() !== revision) return { ok: false, message: conflict }
  if (!canRefreshAixelRoom(game, name, data)) return { ok: false, message: roomDraftProblem }
  if (!confirmed && aixelRoomUnchecked(game, name, data)) return { ok: false, message: '해 본 기록을 먼저 확인하세요.' }
  return publishRoom(game, name, revision, legacy, undefined, scripts, true)
}

export function scaleAixelRoomActors(game: string, target: AixelRoomTarget, asset: string, scale: number, legacy?: ReadLegacyPaint, scripts?: string): RoomPublishResult | null {
  if (!isGameScale(scale)) throw new Error('게임 배율을 확인하세요.')
  const { name, revision } = target
  const data = readAixelRoom(game, name)
  const { files } = data
  const publish = canRefreshAixelRoom(game, name, data)
  let placedInGame = false
  const updatedRevision = inRoom(game, files, () => {
    if (files.revision() !== revision) throw new Error(conflict)
    if (openDrafts(game, name).length) throw new Error(roomDraftProblem)
    placedInGame = !!data.installed && data.installed.version !== 1 && data.installed.actors.some((actor) => actor.asset === asset && actor.scale !== scale)
    const work = readJsonOptional(files.placement)
    if (!isRecord(work) || !Array.isArray(work.actors)) {
      if (data.working && data.working.version !== 1 && data.working.actors.some((actor) => actor.asset === asset && actor.scale !== scale)) throw new Error(roomDraftProblem)
      return null
    }
    const actors = work.actors.map((actor: unknown) =>
      isRecord(actor) && actor.asset === asset && actor.scale !== scale ? { ...actor, scale } : actor)
    if (equal(work.actors, actors)) return null
    writeJsonAtomic(files.placement, { ...work, actors })
    return files.revision()
  })
  if (!publish) {
    if (placedInGame) return { ok: false, message: updatedRevision ? '작업 배율을 바꿨습니다. 방에서 확인한 뒤 게임에 넣으세요.' : roomDraftProblem }
    return null
  }
  if (!updatedRevision) return null
  const result = publishRoom(game, name, updatedRevision, legacy, undefined, scripts)
  if (!result.ok) return { ...result, message: `작업 배율을 바꿨습니다. ${result.message}` }
  return result
}

/** Read the exact map used by replay, including legacy placement, without writing an editor draft. */
export function inspectRoomLayout(game: string, name: string, source: 'work' | 'installed'): RoomSnapshot {
  const files = roomFiles(game, name)
  const opened = openRoomLocked(game, name, files, undefined, undefined, files.revision(), undefined, false, source)
  if ('editRequired' in opened) throw new Error('방의 배치 자료를 열 수 없습니다.')
  return opened.room
}

export function viewRoom(game: string, name: string, draft?: string, readLegacyPaint?: ReadLegacyPaint,
  choice?: RoomRecoveryChoice, layout?: RoomLayoutChoice, edit = false, scripts?: string): RoomOpen {
  const files = roomFiles(game, name)
  const data = readRoomData(files)
  const readOnly = roomVersionProblem(data)
  if (readOnly === undefined) return openSupportedRoom(game, name, files, draft, readLegacyPaint, choice, layout, edit, scripts)
  const makerPreview = files.inMaker('map-preview.png')
  const gamePreview = files.inGame('map-preview.png')
  const paths = unsupportedMapVersion(data.inGame) ? [gamePreview, makerPreview] : [makerPreview, gamePreview]
  const preview = paths.find(existsSync)
  return { readOnly, originalPreview: preview ? `data:image/png;base64,${readFileSync(preview).toString('base64')}` : null }
}

export function openRoom(game: string, name: string, draft?: string, readLegacyPaint?: ReadLegacyPaint,
  choice?: RoomRecoveryChoice): RoomSnapshot {
  const files = roomFiles(game, name)
  requireSupportedRoom(readRoomData(files))
  const opened = openSupportedRoom(game, name, files, draft, readLegacyPaint, choice)
  if (!('placement' in opened)) throw new Error(chooseLayoutMessage)
  return opened
}

function openSupportedRoom(game: string, name: string, files: RoomFiles, draft?: string, readLegacyPaint?: ReadLegacyPaint,
  choice?: RoomRecoveryChoice, layout?: RoomLayoutChoice, edit = true, scripts?: string): RoomOpen {
  // The registration preview checks for an active lock, so read it before taking the room lock.
  const preview = readRegistration(game, files.maker, name, files.registered).state === 'v1'
    ? registrationPreview(game, name) : undefined
  return inRoom(game, files, () => {
    if (scripts) restorePublishedRoomRuntime(game, name, scripts)
    const revision = files.revision()
    const versions = roomLayoutVersions(readRoomData(files))
    if (versions && !layout) return { layoutChoice: { ...versions, revision } }
    const migration = preview && preview.nextAction !== 'preview-height-room' && readRegistration(game, files.maker, name, files.registered).state === 'v1' ? preview : undefined
    if (migration && migration.state !== 'migrate') throw new Error(migration.reason ?? '등록 기록을 먼저 확인하세요.')
    const opened = openRoomLocked(game, name, files, readLegacyPaint, migration && {
      state: 'migrate', dir: migration.dir, files: migration.files, approval: migration.approval
    }, revision, layout, !edit && !draft && !layout)
    if ('editRequired' in opened) return opened
    const room = draft ? recoverRoomDraft(game, files, opened.room, draft, choice) : opened.room
    return { ...room, ...sideRoomLinks(game, name) }
  })
}

/** Each room by name, true when it has no production request: the room list opens those in the registered room's editor. */
function sideRoomNames(game: string, current: string): Map<string, boolean> {
  const store = createMakeStore(game)
  const names = new Map(registeredAssets(game).assets.filter(({ kind }) => kind === 'map').map(({ name }) => [name, true]))
  for (const name of store.listChars()) {
    try { if (store.readSpec(name)?.kind === 'map') names.set(name, false) } catch { /* A broken request cannot be a destination. */ }
  }
  names.delete(current)
  return names
}

/** The room's saved map-preview.png, the game's before the maker's. */
export function mapRoomPicture(game: string, name: string): string | undefined {
  const files = roomFiles(game, name)
  return [files.inGame('map-preview.png'), files.inMaker('map-preview.png')].find(existsSync)
}

/** 게임 지도: the rooms of the game, whether each is in it, and its layout as last worked on. Writes nothing. */
export function mapRooms(game: string) {
  return [...sideRoomNames(game, '').keys()].map((name) => {
    const title = (() => { try { return roomLinkTitle(game, roomFiles(game, name)) } catch { return name } })()
    try {
      const files = roomFiles(game, name)
      const { work, made, inGame } = readRoomData(files)
      const raw = work ?? inGame ?? made
      const settings = roomSettings(game, name, raw)
      const map = raw === undefined ? null : readRoomMapOutput(raw, settings, legacyExitCells)
      const file = mapRoomPicture(game, name)
      // The picture may reach past the room; the map.json saved with it says how far.
      const shown = file === files.inGame('map-preview.png') ? inGame : made
      const box = isRecord(shown) && isRecord(shown.preview) ? shown.preview as Partial<MapV2['preview']> : {}
      const picture = file === undefined ? undefined : { stamp: `${statSync(file).mtimeMs}`, size: box.size ?? mapCanvas(map ?? settings),
        at: box.origin ? [-box.origin[0], -box.origin[1]] as Point : [0, 0] as Point }
      return { name, title, settings, inGame: inGame !== undefined, layout: map?.version === 1 ? null : map, picture,
        ...(raw !== undefined && !map && { problem: '방의 배치 파일을 읽을 수 없습니다.' }) }
    } catch (error) { return { name, title, settings: null, inGame: false, layout: null, picture: undefined, problem: errorMessage(error) } }
  })
}

/** The items some room uses as a key, wherever the room gives them. */
export function roomKeyItems(game: string): string[] {
  const given = mapRooms(game).flatMap(({ layout }) => layout ? [...layout.items ?? [], ...layout.exits.flatMap(({ reward }) => reward ?? []),
    ...(layout.props ?? []).flatMap(({ change }) => change?.drop ?? [])] : [])
  return [...new Set(given.filter(({ role }) => role === 'key').map(({ asset }) => asset))]
}

/** 게임 지도: changes a room's working layout, opening one first for a room that is only in the game. */
export function editMapRoom(game: string, name: string, change: (placement: RoomPlacement) => void): { file: string; before: string; after: string } | null {
  const files = roomFiles(game, name)
  return inRoom(game, files, () => {
    const { work, made, inGame } = readRoomData(files)
    if (work === undefined && made === undefined && inGame === undefined) throw new Error('아직 만드는 중인 방입니다.')
    if (work === undefined) openRoomLocked(game, name, files)
    const before = readFileSync(files.placement, 'utf8')
    const { settings, placement } = workingPlacement(game, name, files)
    const next = structuredClone(placement)
    change(next)
    if (equal(next, placement)) return null
    checkPlacement(next, settings, legacyExitCells)
    writeJsonAtomic(files.placement, keepLegacyShadowFields(next, JSON.parse(before)))
    return { file: files.placement, before, after: readFileSync(files.placement, 'utf8') }
  })
}

/** W93 review 6: the cell size and view of each room of the game, so a wall set that fits one can be placed there. */
export function gameRoomFormats(game: string): AixelRoomFormat[] {
  return [...sideRoomNames(game, '').keys()].flatMap((name) => {
    try {
      const { work, made, inGame } = readRoomData(roomFiles(game, name))
      const { tileSize, view } = roomSettings(game, name, work ?? inGame ?? made)
      return [{ tileSize, view }]
    } catch { return [] }
  })
}

export function changedRoomWalls(game: string, name: string, revision?: RoomSnapshot['wallRevision']) {
  const { work, made, inGame } = readRoomData(roomFiles(game, name))
  const settings = roomSettings(game, name, work ?? inGame ?? made)
  const walls = readRoomWalls(game, settings, revision)
  return equal(walls.wallRevision, revision) ? null : walls
}

/** The room's ground in the game folder; a broken file says which one it is and the two ways out. */
function readInstalledGround(game: string, file: string): PNG {
  try { return PNG.sync.read(readFileSync(file)) } catch {
    throw new Error(`게임 폴더의 바닥 그림(${relative(game, file)})이 깨져 방을 열 수 없습니다. 이 파일을 예전 것으로 되돌리거나 지운 뒤 다시 해 보세요. 지우면 방에서 마지막으로 넣은 그림으로 되살릴 수 있습니다.`)
  }
}

function roomLinkTitle(game: string, files: RoomFiles): string {
  return readAssetInfo(registeredDirectory(game, files.name)).displayName ?? makeDisplayName(game, files.name)
}

/**
 * The rooms an exit here can lead to, and the other rooms' exits that lead here (B22, W99). The second counts every copy of
 * every side room, listed or not (W99 g1 review 4): the game plays its copy until that room goes in again.
 */
function sideRoomLinks(game: string, current: string, incomingOnly = false): { linkRooms: RoomLinkRoom[]; linksHere: RoomLinkHere[] } {
  const linkRooms: RoomLinkRoom[] = []
  const linksHere = new Map<string, RoomLinkHere>()
  for (const [name, registered] of sideRoomNames(game, current)) {
    try {
      const files = roomFiles(game, name)
      const { work, made, inGame, errors } = readRoomData(files)
      if (incomingOnly && errors.length) throw errors[0]
      let title: string | undefined
      const titleOf = (): string => title ??= (() => { try { return roomLinkTitle(game, files) } catch { return name } })()
      for (const copy of [work, inGame, made]) {
        for (const { room, exit, id } of outgoingLinks(copy, incomingOnly)) {
          if (room === current) linksHere.set(`${name}\n${id}\n${exit}`, { room: name, title: titleOf(), exit: id, to: exit })
        }
      }
      if (incomingOnly) continue
      const raw = work ?? inGame ?? made
      if (!isRecord(raw)) continue
      const map = readRoomMapOutput(raw, roomSettings(game, name, raw))
      if (!map || map.version === 1) continue
      linkRooms.push({ name, title: titleOf(), exits: map.exits.map(({ id }) => id), exitNames: roomExitNames(map), registered })
    } catch {
      if (incomingOnly) throw linkReadError(name)
      // Opening a room still offers the destinations we could read.
    }
  }
  return { linkRooms: linkRooms.sort((a, b) => a.title.localeCompare(b.title, 'ko')), linksHere: [...linksHere.values()] }
}

function linkReadError(name: string) {
  return new Error(`${name} 방의 출입구 연결을 확인할 수 없습니다. 그 방의 파일을 확인한 뒤 다시 시도하세요.`)
}

function outgoingLinks(copy: unknown, strict: boolean) {
  if (copy === undefined || (isRecord(copy) && copy.version === 1 && copy.exits === undefined)) return []
  if (!isRecord(copy) || !Array.isArray(copy.exits)) {
    if (strict) throw new Error('출입구 목록 없음')
    return []
  }
  return copy.exits.flatMap((entry: unknown) => {
    if (isRecord(entry) && entry.link === undefined && entry.moreLinks === undefined) return []
    return [...(isRecord(entry) && entry.link === undefined ? [] : [isRecord(entry) ? entry.link : undefined]),
      ...(isRecord(entry) && entry.moreLinks !== undefined ? Array.isArray(entry.moreLinks) ? entry.moreLinks as unknown[] : [undefined] : [])]
      .flatMap((link) => {
        if (!isRecord(entry) || typeof entry.id !== 'string' || !isRecord(link) ||
            typeof link.room !== 'string' || (link.exit !== undefined && typeof link.exit !== 'string')) {
          if (strict) throw new Error('출입구 연결을 읽을 수 없습니다.')
          return []
        }
        return typeof link.exit === 'string' ? [{ id: entry.id, room: link.room, exit: link.exit }] : []
      })
  })
}

// Only index outgoing links, never entire rooms. A save independently rechecks the files at the write boundary.
const linkIndex = new Map<string, { stamp: string; links: ReturnType<typeof outgoingLinks> }>()

export async function incomingExitIds(game: string, current: string) {
  const ids = new Set<string>()
  const maker = resolveInside(game, join('art', 'make'))
  const registered = dirname(registeredDirectory(game, current))
  for (const root of [maker, registered]) {
    const entries = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    await Promise.all(entries.map(async entry => {
      const { name } = entry
      if (!entry.isDirectory() || !ASSET_NAME.test(name) || name === current) return
      const paths = root === maker ? ['map.json', join(step, 'placement.json')] : ['map.json']
      for (const path of paths) {
        const file = join(root, name, path)
        try {
          const stat = await lstat(file, { bigint: true })
          const stamp = `${stat.ino}:${stat.size}:${stat.ctimeNs}:${stat.mtimeNs}`
          let item = linkIndex.get(file)
          if (item?.stamp !== stamp) {
            const safe = resolveInside(game, relative(game, file), { mustBeFile: true })
            item = { stamp, links: outgoingLinks(JSON.parse(await readFile(safe, 'utf8')), true) }
            linkIndex.set(file, item)
          }
          for (const link of item.links) if (link.room === current) ids.add(link.exit)
        } catch (error) {
          if (!isRecord(error) || error.code !== 'ENOENT') throw linkReadError(name)
          linkIndex.delete(file)
        }
      }
    }))
  }
  return [...ids]
}

export function incomingRoomLinks(game: string, name: string) {
  return sideRoomLinks(game, name, true).linksHere
}

function addReturnExit(game: string, source: RoomFiles, exit: MapExit): boolean {
  const link = exit.link
  if (!link?.exit || link.room === source.name) return false
  const target = roomFiles(game, link.room)
  return inRoom(game, target, () => {
    const data = readRoomData(target)
    const raw = data.work ?? data.inGame ?? data.made
    if (!isRecord(raw)) return false
    if (data.work === undefined) openRoomLocked(game, target.name, target)
    const { placement } = workingPlacement(game, target.name, target)
    const destination = placement.exits.find(({ id }) => id === link.exit)
    if (!destination || destination.end || exitLinks(destination).length) return false
    destination.link = { room: source.name, exit: exit.id, roomTitle: roomLinkTitle(game, source) }
    writeJsonAtomic(target.placement, keepLegacyShadowFields(placement, readJsonOptional(target.placement)))
    return true
  })
}

/**
 * W60e: exits just placed in this room take up links other rooms left waiting for it (a room chosen, no exit yet). The
 * other room's exit gets this exit; the returned links are for the editor to put on this room's new exits.
 */
function pairWaitingLinks(game: string, source: RoomFiles, added: MapExit[]): { exit: string; link: RoomExitLink }[] {
  const paired: { exit: string; link: RoomExitLink }[] = []
  const waiting = [...added]
  const waits = (entry: unknown) => isRecord(entry) && isRecord(entry.link) && entry.link.room === source.name && entry.link.exit === undefined
  for (const name of sideRoomNames(game, source.name).keys()) {
    if (!waiting.length) break
    try {
      const target = roomFiles(game, name)
      inRoom(game, target, () => {
        const data = readRoomData(target)
        const raw = data.work ?? data.inGame ?? data.made
        if (!isRecord(raw) || !Array.isArray(raw.exits) || !raw.exits.some(waits)) return
        if (data.work === undefined) openRoomLocked(game, target.name, target)
        const { placement } = workingPlacement(game, target.name, target)
        let changed = false
        for (const exit of placement.exits) {
          if (!waiting.length || !waits(exit) || !exit.link) continue
          const mine = waiting.shift()!
          exit.link = { ...exit.link, exit: mine.id }
          paired.push({ exit: mine.id, link: { room: name, exit: exit.id, roomTitle: roomLinkTitle(game, target) } })
          changed = true
        }
        if (changed) writeJsonAtomic(target.placement, keepLegacyShadowFields(placement, readJsonOptional(target.placement)))
      })
    } catch { /* A room that cannot be read keeps its waiting link. */ }
  }
  return paired
}

/**
 * W65d: an exit renamed in this save (its old name gone, a new name on the same cell) keeps the links other rooms have to
 * it. Each other room's working copy is rewritten to the new name; `inGame` says its copy in the game still has the old one.
 */
function renameLinksTo(game: string, source: RoomFiles, renames: Map<string, string>): { renamed: RoomRenamedLink[]; problems: string[] } {
  const renamed: RoomRenamedLink[] = []
  const problems: string[] = []
  const oldName = (entry: unknown) => outgoingLinks({ exits: [entry] }, false).some(({ room, exit }) => room === source.name && renames.has(exit))
  const ids = (raw: unknown, keep: (entry: unknown) => boolean = () => true) => isRecord(raw) && Array.isArray(raw.exits)
    ? raw.exits.filter(keep).flatMap((entry) => isRecord(entry) && typeof entry.id === 'string' ? [entry.id] : []) : []
  const linked = (raw: unknown) => ids(raw, oldName)
  for (const name of sideRoomNames(game, source.name).keys()) {
    const target = roomFiles(game, name)
    let found: string[] = []
    let all: string[] = []
    let names: string[] = []
    try {
      inRoom(game, target, () => {
        const data = readRoomData(target)
        const raw = data.work ?? data.inGame ?? data.made
        found = linked(raw)
        for (const [kind, copy] of [['등록본', data.inGame], ['제작본', data.made]] as const) {
          if (copy === raw) continue
          const missed = linked(copy).filter(id => !found.includes(id))
          if (missed.length) problems.push(`${name} ${kind}의 ${missed.join(', ')} 연결에 이전 이름이 남았습니다. 작업본의 연결을 확인하고 다시 게임에 넣으세요.`)
        }
        all = ids(raw)
        if (!found.length) return
        if (data.work === undefined) openRoomLocked(game, target.name, target)
        const { placement } = workingPlacement(game, target.name, target)
        names = roomExitNames(placement)
        for (const link of placement.exits.flatMap(exitLinks)) {
          const to = link.room === source.name && link.exit !== undefined ? renames.get(link.exit) : undefined
          if (to) link.exit = to
        }
        writeJsonAtomic(target.placement, keepLegacyShadowFields(placement, readJsonOptional(target.placement)))
        // In the game at all, whatever its copy there links to (review 1): putting in only this room breaks the pair.
        const inGame = data.inGame !== undefined
        renamed.push(...found.map((exit) => ({ room: name, exit, inGame })))
      })
    } catch (error) {
      const title = (() => { try { return roomLinkTitle(game, target) } catch { return name } })()
      const which = found.map((exit) => roomExitMention(exit, all, names)).join(', ') || '출입구'
      problems.push(`「${title}」의 ${which}를 새 출입구 이름으로 고치지 못했습니다. 그 방을 열어 다시 이으세요. ${errorMessage(error)}`)
    }
  }
  return { renamed, problems }
}

function displayNames(game: string, files: RoomFiles): Set<string> {
  const makerRoot = dirname(resolveInside(game, files.maker))
  const registeredRoot = dirname(registeredDirectory(game, files.name))
  const names = new Set<string>()
  const folders = (root: string) => existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()) : []
  for (const { name } of folders(makerRoot)) names.add(makeDisplayName(game, name))
  for (const { name } of folders(registeredRoot)) names.add(readAssetInfo(join(registeredRoot, name)).displayName ?? name)
  return names
}

function nextRoomDisplayName(game: string, source: string, files: RoomFiles): string {
  return numberedRoomName(readAssetInfo(registeredDirectory(game, source)).displayName ?? makeDisplayName(game, source), displayNames(game, files))
}

/** The first folder name from `base` that no asset of the game uses. */
function freeRoomName(game: string, base: string): string {
  const store = createMakeStore(game)
  const taken = new Set([...store.listChars(), ...registeredAssets(game).assets.map(({ name }) => name)].map((name) => name.toLowerCase()))
  const stem = base.replace(/(?:_\d+)+$/, '') || base
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? '' : `_${number}`
    const name = stem.slice(0, 32 - suffix.length) + suffix
    if (!taken.has(name.toLowerCase()) && !existsSync(resolveInside(game, join('art', 'make', name)))) return name
  }
}

/** 게임 지도 「빈 방」 (E1): a room of this size made without AI, saved as a working room. */
export function createBlankRoom(game: string, format: Pick<MapSettings, 'view' | 'tileSize' | 'size'>, door: 'left' | 'right'): RoomCreated {
  try {
    const name = freeRoomName(game, 'room')
    const settings: MapSettings = { ...format, tilesets: [], props: [], description: '' }
    const sizeProblem = mapSizeProblem(settings)
    if (sizeProblem) throw new Error(sizeProblem)
    if (!isMapSettings(settings)) throw new Error('방 크기는 가로·세로 각각 8–128칸이어야 합니다.')
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      const { tiles } = roomResources(game, settings, { terrains: [], tilesets: [], props: [] }, [])
      const placement = blankRoom(settings, tiles, door)
      const names = displayNames(game, files)
      createRoomWork(game, files, name, { ...settings, tilesets: placement.tilesets.map((link) => link.name) }, placement,
        names.has('새 방') ? numberedRoomName('새 방', names) : '새 방')
      return { ok: true, room: name }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

const COPIED_GROUND_ID = 'copied-ground'

/**
 * 게임 지도 「복사」 (E1): everything painted and placed, under a new name. The source is only read. The hero, the
 * campfire, where exits lead and what ends the game stay with the source: a game has one of each, and an exit's way back names one room.
 */
export function copyRoom(game: string, source: string): RoomCreated {
  try {
    const from = roomFiles(game, source)
    const { work, inGame, made } = readRoomData(from)
    if (work === undefined && inGame === undefined && made === undefined) throw new Error('방이 완성되면 복사할 수 있습니다.')
    const installed = work === undefined && inGame !== undefined
    const original = inspectRoomLayout(game, source, installed ? 'installed' : 'work')
    const { resizeChanges, doodleApplied, terrainMigratedFrom, terrainMigrationCount, rest, ...kept } = original.placement
    const placement: RoomPlacement = {
      ...kept, actors: kept.actors.filter(({ tag }) => tag !== 'player').map(({ end, ...actor }) => actor),
      exits: kept.exits.map(({ link, end, ...exit }) => exit)
    }
    const settings = {
      ...original.settings,
      tilesets: [...new Set([...original.settings.tilesets, ...placement.tilesets.map((link) => link.name), ...original.unlinked])],
      wallSets: [...new Set([...(original.settings.wallSets ?? []), ...placement.wallSets.map((set) => set.name)])],
      props: [...new Set([...original.settings.props, ...roomPropNames(placement)])]
    }
    const pictures = (placement.pictures ?? []).map(({ file }) => {
      const bytes = registrationBytes(game, installed ? from.installedPicture(file) : from.sourcePicture(file))
      if (!bytes) throw new Error(`방 그림을 읽을 수 없습니다: ${file}`)
      return { file, bytes }
    })
    // A hand-drawn side ground belongs to the installed room, not to its layout: the copy keeps it as a picture.
    const ground = placement.view === 'side' ? registeredRoomGround(original.settings, original.placement, original.originalGround) : null
    if (ground) {
      const file = mapPictureFile(COPIED_GROUND_ID)
      const png = new PNG({ width: ground.width, height: ground.height })
      png.data = Buffer.from(ground.data)
      pictures.push({ file, bytes: PNG.sync.write(png) })
      const highest = Math.max(-1, ...(placement.pictures ?? []).filter(({ layer }) => layer === 'back').map(({ order }) => order))
      placement.pictures = [...(placement.pictures ?? []), { id: COPIED_GROUND_ID, file, at: [0, 0], layer: 'back', order: Math.min(3, highest + 1) }]
      placement.terrains = placement.terrains.map((terrain) => ({ ...terrain, draw: false }))
    }
    const name = freeRoomName(game, source)
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      createRoomWork(game, files, name, settings, placement, nextRoomDisplayName(game, source, files), pictures,
        [from.inGame('map-preview.png'), from.inMaker('map-preview.png')].find(existsSync))
      return { ok: true, room: name }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

export function createRoom(game: string, source: string, name: string, size: Point, displayName = '', copyPerimeter = false): ActionResult {
  try {
    const original = openRoom(game, source)
    const settings = {
      ...original.settings, size,
      tilesets: [...new Set([...original.settings.tilesets, ...original.placement.tilesets.map((t) => t.name), ...original.unlinked])],
      wallSets: [...new Set([...(original.settings.wallSets ?? []), ...original.placement.wallSets.map((set) => set.name)])],
      props: [...new Set([...original.settings.props, ...roomPropNames(original.placement)])]
    }
    if (!original.registered) throw new Error('게임에 넣은 방을 골라 새 방을 만드세요.')
    if (!isMapSettings(settings)) throw new Error('방 크기는 가로·세로 각각 8–128칸이어야 합니다.')
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      if (hasRoomRegistration(game, name)) throw new Error('같은 이름의 방이 이미 게임에 있습니다.')
      const title = displayName.trim() ? checkedMakeDisplayName(displayName) : nextRoomDisplayName(game, source, files)
      const empty = emptyRoom(original.placement, size)
      const placement = copyPerimeter ? writeMapOutput(copyRoomPerimeter(original.placement, empty, original.wallSets), {}) : empty
      createRoomWork(game, files, name, settings, placement, title)
      return { ok: true }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

function readUnusedTilesets(value: unknown, links: RoomPlacement['tilesets']): string[] {
  if (!isRecord(value) || value.unusedTilesets === undefined) return []
  const names: unknown = value.unusedTilesets
  if (!Array.isArray(names) || !names.every((name: unknown): name is string => typeof name === 'string' && ASSET_NAME.test(name)) ||
      new Set(names).size !== names.length || links.some((link) => names.includes(link.name))) {
    throw new Error('쓰지 않는 타일셋 목록을 읽을 수 없습니다.')
  }
  return names
}

function checkResizeChanges(value: unknown): void {
  if (value === undefined) return
  const pair = (entry: unknown, valid: (n: number) => boolean) => Array.isArray(entry) && entry.length === 2 &&
    entry.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && valid(n))
  if (!Array.isArray(value) || !value.every((entry: unknown) =>
    isRecord(entry) && pair(entry.added, (n) => Math.abs(n) <= 120) &&
    (entry.anchor === undefined ? pair(entry.split, (n) => n >= 1 && n <= 127) && (entry.edge === undefined || ['left', 'right', 'top', 'bottom'].some((side) => side === entry.edge))
      : entry.split === undefined && pair(entry.anchor, (n) => n >= 0 && n <= 2)))) {
    throw new Error('방 크기를 바꾼 기록을 읽을 수 없습니다.')
  }
}

function checkPlacement(value: unknown, settings: MapSettings, options?: { allowDuplicateExitCells: boolean }): RoomPlacement {
  const problem = unsupportedMapVersion(value)
  if (problem) throw new Error(problem)
  const output: MapOutput | null = readRoomMapOutput(value, settings, options)
  if (!output || output.version === 1 || !isRecord(value) || (value.passCheck !== undefined && value.passCheck !== 'needed')) {
    throw new Error('고친 방의 배치 파일을 읽을 수 없습니다.')
  }
  if (value.nextOrder !== undefined && (typeof value.nextOrder !== 'number' || !Number.isSafeInteger(value.nextOrder) || value.nextOrder < 0)) {
    throw new Error('방의 배치 순서를 읽을 수 없습니다.')
  }
  if (value.terrainEdits !== undefined && !(Array.isArray(value.terrainEdits) && value.terrainEdits.length === 0)) {
    const fix = { terrain: value.terrainEdits, props: [] }
    if (!isMapFix(fix) || mapFixProblem(roomMapSettings(settings, output), output, fix)) throw new Error('칠한 지형 칸을 읽을 수 없습니다.')
  }
  checkResizeChanges(value.resizeChanges)
  readUnusedTilesets(value, output.tilesets)
  if (value.unusedWallSets !== undefined && !(Array.isArray(value.unusedWallSets) &&
    value.unusedWallSets.every((name: unknown) => typeof name === 'string' && ASSET_NAME.test(name)))) throw new Error('쓰지 않는 벽 세트 목록을 읽을 수 없습니다.')
  const placement: RoomPlacement = output
  const review = readTerrainReviewSettings(value.terrainReviewSettings, placement.terrains, placement.view)
  if (review) placement.terrainReviewSettings = review
  if (typeof value.designBackground === 'boolean') placement.designBackground = value.designBackground
  if (value.doodleApplied !== undefined) {
    const applied = cleanRoomDoodleApplied(placement, value.doodleApplied)
    if (!applied) throw new Error('낙서에서 가져온 칸의 기록을 읽을 수 없습니다.')
    placement.doodleApplied = applied
  }
  return output.version === 3 && !output.stairs.length && output.heights.every((row) => /^0+$/u.test(row)) ? withoutMapHeight(output) : output
}

/** The chosen design picture and the part of it that the room's floor was drawn from, both in its own pixels. */
function roomDesign(game: string, name: string, placement: RoomPlacement) {
  const output = createMakeStore(game).readStatus(name)?.steps['01-design']?.outputs?.find(({ file }) => file.endsWith('.png'))
  if (!output) throw new Error('고른 디자인 그림이 없습니다.')
  const { image } = readRoomPicture(registrationBytes(game, join('art', 'make', name, output.file)), output.file)
  const canvas = mapCanvas(placement)
  if (Math.max(...canvas) > DISPLAY_EDGE) throw new Error(`방 배경 한 변은 ${DISPLAY_EDGE}px 이하여야 합니다.`)
  const terrain = readJsonOptional(roomFiles(game, name).inMaker('02-pixel/terrain.json'))
  const box = isRecord(terrain) && Array.isArray(terrain.designBox) ? terrain.designBox : []
  const [x, y, w, h]: number[] = box.length === 6 && box[4] === image.width && box[5] === image.height &&
    box.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0) &&
    box[2] > 0 && box[3] > 0 && box[0] + box[2] <= image.width && box[1] + box[3] <= image.height
    ? box : [0, 0, image.width, image.height]
  return { image, canvas, box: { x, y, w, h } }
}

function nearestPng(image: RoomImage, { x, y, w, h }: { x: number; y: number; w: number; h: number }, width: number, height: number): Buffer {
  const scaled = new PNG({ width, height })
  for (let py = 0; py < height; py++) {
    const sy = y + Math.floor((py + 0.5) * h / height)
    for (let px = 0; px < width; px++) {
      const sx = x + Math.floor((px + 0.5) * w / width)
      const index = (sy * image.width + sx) * 4
      scaled.data.set(image.data.subarray(index, index + 4), (py * width + px) * 4)
    }
  }
  return PNG.sync.write(scaled)
}

function designRoomPicture(game: string, name: string, placement: RoomPlacement): Buffer {
  const { image, box, canvas } = roomDesign(game, name, placement)
  return nearestPng(image, box, ...canvas)
}

/** The whole design, placed so that the part the floor was drawn from lies on the floor. */
function conceptRoomPicture(game: string, name: string, placement: RoomPlacement) {
  const { image, box, canvas: [width, height] } = roomDesign(game, name, placement)
  const fit = box.w / width
  // A picture is never drawn larger than its file: a small design is enlarged in the copy.
  const grown = fit < 1 ? { width: Math.round(image.width / fit), height: Math.round(image.height / fit) } : image
  if (Math.max(grown.width, grown.height) > DISPLAY_EDGE || fit > MAX_RESOLUTION) throw new Error('디자인 그림과 방의 크기 차이가 너무 커서 전체를 놓을 수 없습니다.')
  const at: Point = [Math.round(-box.x / fit) || 0, Math.round(height / 2 - (box.y + box.h / 2) / fit) || 0]
  return { bytes: nearestPng(image, { x: 0, y: 0, w: image.width, h: image.height }, grown.width, grown.height), at, resolution: Math.max(1, fit) }
}

/** A prop's flowing layers as a room picture, with a still one for when the layers cannot be read. */
function flowRoomPicture(game: string, prop: string, placement: RoomPlacement): Buffer {
  const folder = registeredDirectory(game, prop)
  const read = (path: string) => {
    const bytes = registrationBytes(game, join(relative(game, folder), path))
    if (!bytes) throw new Error(`${prop} 소품의 ${path}을 찾을 수 없습니다.`)
    return bytes
  }
  const meta: unknown = JSON.parse(read('prop.json').toString('utf8'))
  if (!isRecord(meta) || meta.layers !== PROP_LAYER_API) throw new Error('흐르는 그림이 있는 소품을 고르세요.')
  if (meta.tileSize !== placement.tileSize) throw new Error('이 방과 한 칸 크기가 다른 소품입니다.')
  const { image: { width, height } } = readRoomPicture(read(`${prop}.png`), `${prop}.png`)
  const still = stillPropLayers(readPropLayers(width, height, read), width, height)
  const png = new PNG({ width, height })
  png.data.set(still.data)
  return PNG.sync.write(png)
}

/** Drawn dot by dot: few colours and no half-clear edges. A painting has thousands of colours. */
function isPixelDrawing(data: Uint8Array): boolean {
  const colors = new Set<number>()
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]
    if (alpha === 0) continue
    if (alpha < 255) return false
    colors.add(data[i] << 16 | data[i + 1] << 8 | data[i + 2])
    if (colors.size > 256) return false
  }
  return true
}

/** `source`: a PNG path (one drawn dot by dot is placed at 1× too), an aixel background's bytes (`pixel`: drawn at the game's own size, so placed at 1× in any room), a prop with flowing layers, the whole design ('concept'), or null for the design cut to the room. */
export function importRoomPicture(game: string, name: string, source: string | null | { bytes: Buffer; pixel?: true } | { prop: string }): RoomPictureImport {
  try {
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      const data = readRoomData(files)
      requireSupportedRoom(data)
      const placement = checkPlacement(data.work, roomSettings(game, name, data.work), legacyExitCells)
      if (source === null && placement.pictures?.some(({ id }) => id === DESIGN_BACKGROUND_ID)) {
        throw new Error('이 방에 디자인 배경이 있습니다.')
      }
      const concept = source === 'concept' ? conceptRoomPicture(game, name, placement) : null
      const file = typeof source === 'string' && !concept ? source : null
      const flow = source && typeof source !== 'string' && 'prop' in source ? source.prop : null
      const bytes = flow ? flowRoomPicture(game, flow, placement) : concept?.bytes ?? (file ? readFileSync(file) : source && typeof source !== 'string' && 'bytes' in source ? source.bytes : designRoomPicture(game, name, placement))
      const image = readRoomPicture(bytes, file ? basename(file) : concept ? '디자인 전체' : source ? '배경' : '디자인 배경')
      const folder = registrationPath(game, files.sourcePicture('pictures'))
      if (folder.stat && !folder.stat.isDirectory()) throw new Error('방 그림 폴더를 열 수 없습니다.')
      const taken = new Set([
        ...(placement.pictures ?? []).map(({ file }) => basename(file)),
        ...(folder.stat ? readdirSync(folder.path).map((file) => file.toLowerCase()) : [])
      ])
      const slug = source === null ? DESIGN_BACKGROUND_ID : basename(file ?? (concept ? 'concept' : flow ?? 'background'), extname(file ?? '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 40)
      const base = slug || 'picture'
      let id = base
      for (let i = 2; source !== null && (id === DESIGN_BACKGROUND_ID || taken.has(basename(mapPictureFile(id)))); i++) id = `${base}-${i}`
      const copy = mapPictureFile(id)
      const target = registrationPath(game, files.sourcePicture(copy)).path
      mkdirSync(folder.path, { recursive: true })
      writeFileSync(target, bytes, { flag: source === null ? 'w' : 'wx' })
      const [roomWidth, roomHeight] = mapCanvas(placement)
      const fit = Math.max(image.image.width / roomWidth, image.image.height / roomHeight)
      const dots = file ? isPixelDrawing(image.image.data) : source !== null && typeof source !== 'string' && 'bytes' in source && source.pixel
      const resolution = concept?.resolution ?? (dots ? 1 : Math.min(MAX_RESOLUTION, Math.ceil(fit * 10) / 10))
      const picture: MapPicture = { id, file: copy, at: concept?.at ?? [0, 0], layer: 'back', order: 0, lit: true,
        ...(flow ? { prop: flow } : resolution > 1 && { display: 'smooth', resolution }) }
      return { ok: true, picture, image, addonOutdated: roomPictureAddonOutdated(game, placement.version) }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

function roomDraftPath(name: string, session: string): string {
  assertSafeSegment(name, ASSET_NAME, '방 이름을 읽을 수 없습니다.')
  if (!/^[a-f0-9-]{36}$/.test(session)) throw new Error('방 편집 창의 식별자를 읽을 수 없습니다.')
  return join(draftsFolder, `${name}--${session}.json`)
}

const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function stagedDraft(value: unknown): value is { base: unknown; placement: unknown; recovered?: unknown; decisions?: unknown } {
  return isRecord(value) && 'base' in value && 'placement' in value
}

export function keepRoomDraft(game: string, name: string, session: string, placement: RoomPlacement | null, base: RoomPlacement): string {
  const problem = unsupportedMapVersion(placement) ?? unsupportedMapVersion(base)
  if (problem) throw new Error(problem)
  const draft = roomDraftPath(name, session)
  const path = resolveInside(game, draft)
  const previous = readJsonOptional(path)
  if (placement === null) {
    if (stagedDraft(previous) && equal(previous.base, base) && equal(previous.placement, base)) rmSync(path, { force: true })
    return draft
  }
  // A save can advance the stored base before its reply reaches the editor.
  writeJsonAtomic(path, { base: stagedDraft(previous) ? previous.base : base, placement })
  return draft
}

/** Reapply only the entries changed by the draft, leaving other changes on disk intact. */
function reapply<T>(base: T[], draft: T[], current: T[], key: (value: T) => string): T[] {
  const before = new Map(base.map((value) => [key(value), value]))
  const after = new Map(draft.map((value) => [key(value), value]))
  const result = new Map(current.map((value) => [key(value), value]))
  for (const id of before.keys()) if (!after.has(id)) result.delete(id)
  for (const [id, value] of after) if (!equal(before.get(id), value)) result.set(id, value)
  return [...result.values()]
}

type TerrainDetailEntry = { kind: 'hidden'; value: DetailSite } | { kind: 'pinned'; value: PinnedDetail }
function terrainDetails({ terrainDetailEdits: edits }: RoomPlacement): [string, TerrainDetailEntry][] {
  return [
    ...(edits?.hidden ?? []).map((value) => ({ kind: 'hidden' as const, value })),
    ...(edits?.pinned ?? []).map((value) => ({ kind: 'pinned' as const, value }))
  ].map((entry) => [JSON.stringify([entry.kind, entry.value.tileset, entry.value.terrain,
    entry.kind === 'hidden' ? entry.value.place : entry.value.piece, ...entry.value.at]), entry])
}

/** Match unchanged instances first, then use an asset name only when one unmatched pair remains. */
function matchRoomProps(base: MapProp[], current: MapProp[]): Map<number, number> {
  const remaining = new Set(current.keys())
  const matches = new Map<number, number>()
  for (const [index, prop] of base.entries()) {
    const match = [...remaining].find((i) => equal(prop, current[i]))
    if (match === undefined) continue
    matches.set(index, match)
    remaining.delete(match)
  }
  for (const [index, prop] of base.entries()) {
    if (matches.has(index) || prop.order === undefined) continue
    const match = [...remaining].find((i) => current[i].order === prop.order && current[i].name === prop.name)
    if (match === undefined) continue
    matches.set(index, match)
    remaining.delete(match)
  }
  for (const [index, prop] of base.entries()) {
    if (matches.has(index) || prop.order !== undefined || base.some((other, i) => other.name === prop.name && i !== index && !matches.has(i))) continue
    const candidates = [...remaining].filter((i) => current[i].name === prop.name && current[i].order === undefined)
    if (candidates.length !== 1) continue
    matches.set(index, candidates[0])
    remaining.delete(candidates[0])
  }
  return matches
}

/** Compose the edits from both windows without writing the work or draft. */
function mergeRoomDraft(base: RoomPlacement, current: RoomPlacement, placement: RoomPlacement, recoveredIDs: string[],
  decision: (id: string) => RoomRecoveryChoice['use'] | undefined, chosenID?: string) {
  const recovered = new Set(recoveredIDs)
  const conflicts: RoomConflict[] = []
  let chosen = false
  function apply(entry: RoomConflict, changedOnDisk: boolean): boolean {
    if (recovered.has(entry.id)) return false
    const use = decision(entry.id)
    if (use && changedOnDisk) {
      if (chosenID === entry.id) chosen = true
      recovered.add(entry.id)
      return use === 'mine'
    }
    if (changedOnDisk) {
      conflicts.push(entry)
      return false
    }
    recovered.add(entry.id)
    return true
  }

  const cellMap = <T extends { x: number; y: number }>(cells: T[]) => new Map(cells.map((cell) => [mapCellKey(cell), cell]))
  const oldPaint = cellMap(base.terrainEdits ?? [])
  const draftPaint = cellMap(placement.terrainEdits ?? [])
  const paint = cellMap(current.terrainEdits ?? [])
  const terrain = current.terrain.map((row, y) => row.map((saved, x) => {
    const key = mapCellKey({ x, y })
    const before = base.terrain[y][x]
    const edited = placement.terrain[y][x]
    const beforePaint = oldPaint.get(key)?.terrain
    const savedPaint = paint.get(key)?.terrain
    const explicit = draftPaint.get(key)?.terrain
    const paintChanged = beforePaint !== explicit
    if (before === edited && !paintChanged) return saved
    const mine = paintChanged && explicit !== undefined ? explicit : edited
    if (saved === mine && savedPaint === explicit) return saved
    if (!apply({ kind: 'terrain', id: `terrain:${key}`, x, y, saved, mine }, before !== saved || beforePaint !== savedPaint)) return saved
    if (explicit === undefined) paint.delete(key)
    else paint.set(key, { x, y, terrain: explicit })
    return mine
  }))

  const oldDoodle = base.doodleApplied
  const savedDoodle = current.doodleApplied
  const draftDoodle = placement.doodleApplied
  const oldDoodleID = roomDoodleSourceID(oldDoodle)
  const savedDoodleID = roomDoodleSourceID(savedDoodle)
  const draftDoodleID = roomDoodleSourceID(draftDoodle)
  if (savedDoodleID !== draftDoodleID && savedDoodleID !== oldDoodleID && draftDoodleID !== oldDoodleID) {
    throw new Error('저장한 방과 초안이 다른 낙서 판을 사용합니다. 방을 다시 열어 확인하세요.')
  }
  const doodle = savedDoodleID === oldDoodleID ? draftDoodle : savedDoodle
  const doodleID = roomDoodleSourceID(doodle)
  const doodlePass = cellMap(savedDoodleID === doodleID ? savedDoodle?.pass ?? [] : [])
  const doodleExits = new Map(savedDoodleID === doodleID ? savedDoodle?.exits.map((exit) => [exit.id, exit]) : [])
  const savedDoodlePass = cellMap(savedDoodle?.pass ?? [])
  const savedDoodleExits = new Set(savedDoodle?.exits.map(({ id }) => id))
  const oldDoodlePass = cellMap(oldDoodle?.pass ?? [])
  const draftDoodlePass = cellMap(draftDoodle?.pass ?? [])
  const oldDoodleExits = new Map(oldDoodle?.exits.map(({ id }) => [id, oldDoodleID]))
  const draftDoodleExits = new Map(draftDoodle?.exits.map((exit) => [exit.id, exit]))

  const oldPass = cellMap(base.passEdits)
  const draftPass = cellMap(placement.passEdits)
  const passEdits = cellMap(current.passEdits)
  for (const [key, { x, y }] of new Map([...oldPass, ...draftPass])) {
    const before = oldPass.get(key)?.pass ?? null
    const saved = passEdits.get(key)?.pass ?? null
    const mine = draftPass.get(key)?.pass ?? null
    const beforeSource = oldDoodlePass.has(key) ? oldDoodleID : undefined
    const savedSource = savedDoodlePass.has(key) ? savedDoodleID : undefined
    const mineSource = draftDoodlePass.has(key) ? draftDoodleID : undefined
    if ((before === mine && beforeSource === mineSource) || (saved === mine && savedSource === mineSource) ||
        !apply({ kind: 'pass', id: `pass:${key}`, x, y, saved, mine }, before !== saved || beforeSource !== savedSource)) continue
    if (mine === null) passEdits.delete(key)
    else passEdits.set(key, { x, y, pass: mine })
    if (mineSource && mineSource === doodleID) doodlePass.set(key, { x, y })
    else doodlePass.delete(key)
  }

  const props = [...current.props]
  const actors = [...current.actors]
  let order = roomNextOrder(current)
  const added: { originalOrder: number; save: (order: number) => void }[] = []
  function mergeItem<T>(id: string, label: string, before: T | undefined, saved: T | undefined, mine: T | undefined,
    describe: (value: T, other: T | undefined) => string, change: (value: T | undefined) => void) {
    if (equal(before, mine) || equal(saved, mine)) return
    const changedOnDisk = !equal(before, saved)
    const savedText = saved === undefined ? '빠짐' : describe(saved, mine)
    const mineText = mine === undefined ? '빠짐' : describe(mine, saved)
    if (apply({ kind: 'placement', id, name: label, saved: savedText, mine: mineText }, changedOnDisk)) change(mine)
  }
  const matches = matchRoomProps(base.props, props)
  const position = ({ x, y }: MapProp): Point => [x, y]
  const passLabels = { walk: '걸음', block: '막힘', platform: '발판', hazard: '위험' }
  const describeProp = (prop: MapProp, other: MapProp | undefined) => [
    prop.name, `칸 ${position(prop).join(', ')}`,
    !equal(prop.offset, other?.offset) && `칸 안 위치 ${(prop.offset ?? [0, 0]).join(', ')}`,
    prop.scale !== other?.scale && `배율 ${prop.scale ?? 1}`,
    prop.pass !== other?.pass && `통행 ${prop.pass ? passLabels[prop.pass] : '기본값'}`,
    prop.front !== other?.front && (prop.front ? '캐릭터 앞' : '캐릭터 뒤')
  ].filter(Boolean).join(' · ')
  const draftMatches = matchRoomProps(base.props, placement.props)
  const usedDraft = new Set(draftMatches.values())
  const removed = new Set<number>()
  for (const [index, original] of base.props.entries()) {
    const draftIndex = draftMatches.get(index)
    const prop = draftIndex === undefined ? undefined : placement.props[draftIndex]
    const match = matches.get(index)
    const saved = match === undefined ? undefined : props[match]
    const change = (value: MapProp | undefined) => {
      if (match === undefined && value) added.push({ originalOrder: value.order ?? index, save: (order) => props.push({ ...value, order }) })
      if (match === undefined) return
      if (value) props[match] = value
      else removed.add(match)
    }
    if (prop && equal({ ...original, x: prop.x, y: prop.y }, prop) && !equal(position(original), position(prop))) {
      if (apply({ kind: 'prop', id: `prop:${index}`, name: prop.name, base: position(original),
        saved: saved ? position(saved) : null, mine: position(prop) }, !saved || !equal(position(original), position(saved)))) {
        change(saved ? { ...saved, x: prop.x, y: prop.y } : prop)
      }
    } else mergeItem(`prop:${index}`, original.name, original, saved, prop, describeProp, change)
  }
  for (const [index, prop] of placement.props.entries()) {
    const id = `new-prop:${index}`
    if (usedDraft.has(index) || recovered.has(id)) continue
    if (!props.some((saved, i) => ![...matches.values()].includes(i) && equal(saved, prop))) {
      added.push({ originalOrder: prop.order ?? index, save: (order) => props.push({ ...prop, order }) })
    }
    recovered.add(id)
  }
  const actorKey = ({ order, asset }: RoomPlacement['actors'][number]) => `${order}:${asset}`
  const oldActors = new Map(base.actors.map((actor) => [actorKey(actor), actor]))
  const draftActors = new Map(placement.actors.map((actor) => [actorKey(actor), actor]))
  const savedActors = new Map(current.actors.map((actor, index) => [actorKey(actor), index]))
  const describeActor = (actor: RoomPlacement['actors'][number], other: typeof actor | undefined) => [
    actor.asset, actor.at.join(', '),
    actor.scale !== other?.scale && `배율 ${actor.scale}`,
    actor.tag !== other?.tag && `꼬리표 ${actor.tag || '없음'}`,
    actor.end !== other?.end && (actor.end ? '쓰러뜨리면 게임 끝' : '게임 끝 아님')
  ].filter(Boolean).join(' · ')
  const removedActors = new Set<number>()
  for (const [key, before] of oldActors) {
    const index = savedActors.get(key)
    const mine = draftActors.get(key)
    mergeItem(`actor:${before.order}`, before.asset, before, index === undefined ? undefined : actors[index], mine, describeActor, (value) => {
      if (index === undefined && value) added.push({ originalOrder: before.order, save: (order) => actors.push({ ...value, order }) })
      if (index === undefined) return
      if (value) actors[index] = value
      else removedActors.add(index)
    })
  }
  for (const [key, actor] of draftActors) {
    const id = `new-actor:${actor.order}`
    if (oldActors.has(key) || recovered.has(id)) continue
    if (!actors.some((saved) => equal(saved, actor))) added.push({ originalOrder: actor.order, save: (order) => actors.push({ ...actor, order }) })
    recovered.add(id)
  }
  const items = new Map((current.items ?? []).map((item) => [item.order, item]))
  const draftItems = new Map((placement.items ?? []).map((item) => [item.order, item]))
  for (const before of base.items ?? []) {
    const mine = draftItems.get(before.order)
    draftItems.delete(before.order)
    mergeItem(`item:${before.order}`, before.asset, before, items.get(before.order), mine,
      ({ asset, at, role }) => [asset, at.join(', '), role === 'key' && '열쇠'].filter(Boolean).join(' · '), (value) => {
        if (!value) items.delete(before.order)
        else if (items.has(before.order)) items.set(before.order, value)
        else added.push({ originalOrder: before.order, save: (order) => items.set(order, { ...value, order }) })
      })
  }
  for (const item of draftItems.values()) {
    const id = `new-item:${item.order}`
    if (recovered.has(id)) continue
    if (!equal(items.get(item.order), item)) {
      added.push({ originalOrder: item.order, save: (order) => items.set(order, { ...item, order }) })
    }
    recovered.add(id)
  }
  for (const item of added.sort((a, b) => a.originalOrder - b.originalOrder)) item.save(order++)
  const feet = { ...current.feet }
  for (const asset of new Set([...Object.keys(base.feet), ...Object.keys(placement.feet)])) {
    mergeItem(`feet:${asset}`, asset, base.feet[asset], current.feet[asset], placement.feet[asset],
      (at) => `발밑 · ${at.join(', ')}`, (value) => {
        if (value) feet[asset] = value
        else delete feet[asset]
      })
  }
  const oldExits = new Map(base.exits.map((exit) => [exit.id, exit]))
  const draftExits = new Map(placement.exits.map((exit) => [exit.id, exit]))
  const exits = new Map(current.exits.map((exit) => [exit.id, exit]))
  const describeExit = (exit: RoomPlacement['exits'][number], other: typeof exit | undefined) => [
    exit.id, `칸 ${exit.cell.join(', ')}`,
    exit.frame !== other?.frame && `닫힌 문틀 ${exit.frame ?? '없음'}`,
    exit.openFrame !== other?.openFrame && `열린 문틀 ${exit.openFrame ?? '없음'}`,
    exit.lockedFrame !== other?.lockedFrame && `잠긴 문틀 ${exit.lockedFrame ?? '없음'}`,
    exit.opens !== other?.opens && (exit.opens === 'key' ? '열쇠' : exit.opens === 'switch' ? '스위치를 누르면'
      : exit.opens === 'enemy-clear' ? '적을 다 잡으면' : '늘 열림'),
    !equal(exit.moreLinks, other?.moreLinks) && `다른 길 ${exit.moreLinks?.length ?? 0}개`,
    exit.end !== other?.end && (exit.end ? '여기서 게임 끝' : '게임 끝 아님'),
    !equal(exit.reward, other?.reward) && `보상 ${exit.reward?.asset ?? '없음'}`,
    exit.framePosition !== other?.framePosition && `그림 위치 ${exit.framePosition === 'cell' ? '칸에 맞춤' : '예전 자리'}`
  ].filter(Boolean).join(' · ')
  const repairedExits = new Set<string>()
  for (const group of duplicateExitCells(base.exits)) {
    const cell = group[0].cell
    const key = cell.join()
    const savedGroup = group.flatMap(({ id }) => exits.get(id) ?? [])
    const mineGroup = group.flatMap(({ id }) => draftExits.get(id) ?? [])
    if (savedGroup.length !== 1 || mineGroup.length !== 1) continue
    const [saved] = savedGroup
    const [mine] = mineGroup
    if (saved.id === mine.id || saved.cell.join() !== key) continue
    const moved = mine.cell.join() !== key
    const [x, y] = mine.cell
    const blocker = moved ? [...exits.values()].find(({ cell }) => cell[0] === x && cell[1] === y) : undefined
    const wall = current.walls[y][x]
    const changedWall = moved && wall && wall !== base.walls[y][x] ? `벽 ${wall} · 칸 ${x}, ${y}` : null
    // Resolving the same old overlap is one choice, even though each draft removed different IDs.
    if (apply({ kind: 'placement', id: `exit-cell:${key}`, name: `겹친 출입구 · ${cell.join(', ')}`,
      saved: [saved.id, blocker && describeExit(blocker, undefined), changedWall].filter(Boolean).join(' · '),
      mine: moved ? describeExit(mine, saved) : mine.id }, true)) {
      exits.delete(saved.id)
      if (blocker) exits.delete(blocker.id)
      exits.set(mine.id, mine)
    }
    for (const { id } of group) repairedExits.add(id)
  }
  const occupied = new Map([...exits.values()].map((exit) => [exit.cell.join(), exit]))
  const exitEdits = new Map<string, RoomPlacement['exits'][number] | undefined>()
  const exitConflicts = new Map<string, RoomConflict>()
  const displaced = new Map<string, string>()
  for (const id of new Set([...oldExits.keys(), ...draftExits.keys()])) {
    if (repairedExits.has(id)) continue
    const before = oldExits.get(id)
    const mine = draftExits.get(id)
    const saved = exits.get(id)
    const beforeSource = oldDoodleExits.get(id)
    const savedSource = savedDoodleExits.has(id) ? savedDoodleID : undefined
    const mineSource = draftDoodleExits.has(id) ? draftDoodleID : undefined
    if (recovered.has(`exit:${id}`) || (equal(before, mine) && beforeSource === mineSource) ||
        (equal(saved, mine) && savedSource === mineSource)) continue
    const wall = mine && current.walls[mine.cell[1]][mine.cell[0]]
    const changedWall = mine && wall && wall !== base.walls[mine.cell[1]][mine.cell[0]] ? `벽 ${wall}` : null
    if (changedWall || !equal(before, saved) || beforeSource !== savedSource) {
      exitConflicts.set(id, { kind: 'placement', id: `exit:${id}`, name: id,
        saved: [saved && describeExit(saved, mine), changedWall].filter(Boolean).join(' · ') || '빠짐',
        mine: mine ? describeExit(mine, saved) : '빠짐' })
    }
    exitEdits.set(id, mine)
  }
  const acceptsMine = (id: string) => decision(`exit:${id}`) === 'mine'
  const applicable = new Set([...exitEdits.keys()].filter((id) => !exitConflicts.has(id) || acceptsMine(id)))
  // A move can use a cell freed by another accepted move, including swaps.
  let removedExitEdit: boolean
  do {
    removedExitEdit = false
    for (const [id, mine] of exitEdits) {
      if (!mine) continue
      const blocker = occupied.get(mine.cell.join())
      if (!blocker || blocker.id === id || applicable.has(blocker.id) || displaced.has(id)) continue
      const entry = exitConflicts.get(id)
      const blockedBy = describeExit(blocker, undefined)
      exitConflicts.set(id, { kind: 'placement', id: `exit:${id}`, name: id,
        saved: entry && entry.saved !== '빠짐' ? `${entry.saved} · ${blockedBy}` : blockedBy,
        mine: describeExit(mine, exits.get(id)) })
      displaced.set(id, blocker.id)
      if (!acceptsMine(id) && applicable.delete(id)) removedExitEdit = true
    }
  } while (removedExitEdit)
  for (const [id, mine] of exitEdits) {
    const entry = exitConflicts.get(id)
    if (entry && !apply(entry, true)) continue
    recovered.add(`exit:${id}`)
    const blocker = displaced.get(id)
    if (blocker) exits.delete(blocker)
    if (mine) exits.set(id, mine)
    else exits.delete(id)
    const source = draftDoodleExits.get(id)
    if (source && draftDoodleID === doodleID) doodleExits.set(id, source)
    else doodleExits.delete(id)
  }

  const wallPieces = current.wallPieces.map((row) => row.slice())
  const draftExitCells = new Set(placement.exits.map(({ cell: [x, y] }) => mapCellKey({ x, y })))
  const walls = current.walls.map((row, y) => row.map((saved, x) => {
    const before = base.walls[y][x]
    const mine = placement.walls[y][x]
    if (before === mine || saved === mine) return saved
    // Removing a wall for an exit follows the exit's own recovery choice.
    if (mine === null && draftExitCells.has(mapCellKey({ x, y }))) return saved
    const blockingExits = mine === null ? [] : [...exits.values()].filter(({ cell }) => cell[0] === x && cell[1] === y)
    const entry: RoomConflict = blockingExits.length
      ? { kind: 'placement', id: `wall:${x},${y}`, name: `벽 · ${x}, ${y}`, saved: `출입구 ${blockingExits.map(({ id }) => id).join(', ')}`, mine: mine ?? '벽 없음' }
      : { kind: 'wall', id: `wall:${x},${y}`, x, y, saved, mine }
    if (!apply(entry, before !== saved || blockingExits.length > 0)) return saved
    for (const { id } of blockingExits) exits.delete(id)
    wallPieces[y][x] = placement.wallPieces[y][x]
    return mine
  }))

  // Room brightness merges like the other single values; a missing field is 100%.
  const level = (room: RoomPlacement): number => room.brightness ?? 100
  let brightness = level(current)
  if (level(placement) !== level(base)) {
    if (level(placement) === brightness) recovered.add('brightness')
    else if (apply({ kind: 'placement', id: 'brightness', name: '방 밝기', saved: `${brightness}%`, mine: `${level(placement)}%` },
      level(base) !== brightness)) brightness = level(placement)
  }
  let rest = current.rest
  mergeItem('rest', '모닥불', base.rest, current.rest, placement.rest, (at) => at.join(', '), (value) => { rest = value })
  let lowFrontWalls = !!current.lowFrontWalls
  mergeItem('lowFrontWalls', '앞벽', !!base.lowFrontWalls, lowFrontWalls, !!placement.lowFrontWalls,
    (low) => low ? '낮게' : '높게', (value) => { lowFrontWalls = !!value })
  // Each hidden or pinned piece is its own edit. One whose cell another window painted goes with the old terrain, as painting does.
  const details = new Map(terrainDetails(current).filter(([, { value: { at: [x, y] } }]) => terrain[y][x] === current.terrain[y][x]))
  const [oldDetails, draftDetails] = [new Map(terrainDetails(base)), new Map(terrainDetails(placement))]
  for (const [key, entry] of new Map([...oldDetails, ...draftDetails])) {
    const id = `detail:${key}`
    const [x, y] = entry.value.at
    if (oldDetails.has(key) === draftDetails.has(key) || recovered.has(id) ||
        conflicts.some((open) => open.id === `terrain:${mapCellKey({ x, y })}`)) continue
    if (!draftDetails.has(key)) details.delete(key)
    else if (terrain[y][x] === placement.terrain[y][x]) details.set(key, entry)
    recovered.add(id)
  }
  const pictures = new Map((current.pictures ?? []).map((picture) => [picture.id, picture]))
  const draftPictures = new Map((placement.pictures ?? []).map((picture) => [picture.id, picture]))
  const basePictures = new Map((base.pictures ?? []).map((picture) => [picture.id, picture]))
  const describePicture = (picture: MapPicture | undefined) => picture
    ? `${picture.layer === 'back' ? '배경' : '전경'} · (${picture.at.join(', ')}) · ${picture.display === 'smooth' ? '매끄러움' : '픽셀'} · ${picture.resolution ?? 1} · 순서 ${picture.order} · 패럴랙스 ${picture.parallax ?? 1}${picture.lit === undefined ? '' : picture.lit ? ' · 빛 받기' : ' · 빛 안 받기'}${picture.repeat ? ' · 옆으로 이어 그리기' : ''}${picture.crop ? ` · 자르기 (${picture.crop.join(', ')})` : ''}${picture.prop ? ` · 흐르는 그림 ${picture.prop}` : ''}`
    : '그림 없음'
  for (const id of new Set([...basePictures.keys(), ...draftPictures.keys()])) {
    const before = basePictures.get(id)
    const mine = draftPictures.get(id)
    const saved = pictures.get(id)
    if (equal(before, mine) || equal(saved, mine)) continue
    if (!apply({ kind: 'placement', id: `picture:${id}`, name: `방 그림 · ${id}`, saved: describePicture(saved), mine: describePicture(mine) },
      !equal(before, saved))) continue
    if (mine) pictures.set(id, mine)
    else pictures.delete(id)
  }

  const wallSets = new Map(reapply(base.wallSets, placement.wallSets, current.wallSets, ({ name }) => name)
    .map((set) => [set.name, set]))
  const declarations = new Map([...base.wallSets, ...placement.wallSets, ...current.wallSets].map((set) => [set.name, set]))
  for (const name of usedWallNames(walls)) {
    const declaration = declarations.get(name)
    if (declaration && !wallSets.has(name)) wallSets.set(name, declaration)
  }
  const next: RoomPlacement = {
    ...current, terrain, props: props.filter((_, i) => !removed.has(i)), passEdits: [...passEdits.values()],
    actors: actors.filter((_, i) => !removedActors.has(i)), feet, exits: [...exits.values()],
    ...((current.items || items.size) && { items: [...items.values()] }),
    walls, wallPieces, wallSets: [...wallSets.values()],
    ...(current.terrainEdits || paint.size > 0 ? { terrainEdits: [...paint.values()] } : {})
  }
  if (doodle) next.doodleApplied = { ...doodle, pass: [...doodlePass.values()], exits: [...doodleExits.values()] }
  else delete next.doodleApplied
  if (pictures.size) next.pictures = [...pictures.values()]
  else delete next.pictures
  if (brightness !== level(current)) {
    if (brightness === 100) delete next.brightness
    else next.brightness = brightness
  }
  const backdrop = current.backdrop ?? placement.backdrop
  if (backdrop) next.backdrop = backdrop
  if (rest) next.rest = rest
  else delete next.rest
  if (lowFrontWalls !== !!current.lowFrontWalls) {
    if (lowFrontWalls) next.lowFrontWalls = true
    else delete next.lowFrontWalls
  }
  const detailEdits = readTerrainDetailEdits({
    hidden: [...details.values()].flatMap((entry) => entry.kind === 'hidden' ? [entry.value] : []),
    pinned: [...details.values()].flatMap((entry) => entry.kind === 'pinned' ? [entry.value] : [])
  }, next.size)
  if (detailEdits) next.terrainDetailEdits = detailEdits
  else delete next.terrainDetailEdits
  if (!recovered.has('settings')) {
    const before = new Map(base.terrains.map((entry) => [entry.id, entry]))
    const edited = new Map(placement.terrains.map((entry) => [entry.id, entry]))
    next.terrains = current.terrains.map((entry) => {
      const draft = edited.get(entry.id)
      if (!draft) return entry
      const original = before.get(entry.id)
      return {
        ...entry,
        ...(draft.pass !== original?.pass && { pass: draft.pass }),
        ...((draft.draw === false) !== (original?.draw === false) && { draw: draft.draw }),
        ...(draft.label !== original?.label && { label: draft.label })
      }
    })
    const tileUses = (room: RoomPlacement) => [
      ...room.tilesets.map((link) => ({ name: link.name, link })),
      ...(room.unusedTilesets ?? []).map((name) => ({ name, link: null }))
    ]
    const tileChoices = reapply(tileUses(base), tileUses(placement), tileUses(current), ({ name }) => name)
    next.tilesets = tileChoices.flatMap(({ link }) => link ? [link] : [])
    const draftTerrainIDs = new Set([
      ...(placement.terrainOrder ?? []),
      ...next.tilesets.flatMap(({ upper, lower }) => lower === null ? [upper] : [upper, lower])
    ])
    const savedTerrainIDs = new Set(current.terrains.map(({ id }) => id))
    next.terrains.push(...placement.terrains.filter(({ id }) =>
      draftTerrainIDs.has(id) && !savedTerrainIDs.has(id)))
    if (current.unusedTilesets || placement.unusedTilesets) next.unusedTilesets = tileChoices.filter(({ link }) => !link).map(({ name }) => name)
    if (current.unusedWallSets || placement.unusedWallSets) {
      next.unusedWallSets = reapply(base.unusedWallSets ?? [], placement.unusedWallSets ?? [], current.unusedWallSets ?? [], (name) => name)
    }
    if (base.passCheck && !placement.passCheck) delete next.passCheck
    if (base.seed !== placement.seed) next.seed = placement.seed
    recovered.add('settings')
  }
  if (base.terrainOrder || current.terrainOrder || placement.terrainOrder) {
    const terrainNames = new Map(next.terrains.map(({ id, label, name }) => [id, label ?? name]))
    mergeItem('terrainOrder', '지형 순서', base.terrainOrder, current.terrainOrder, placement.terrainOrder,
      (ids) => ids.map((id) => terrainNames.get(id) ?? id).join(' → '), (value) => {
        if (value) next.terrainOrder = value
        else delete next.terrainOrder
      })
  }
  if (next.terrainOrder) {
    const ids = new Set(next.terrainOrder)
    const terrains = new Map(next.terrains.map(({ id, draw }) => [id, draw]))
    const ordered = [...next.terrainOrder.filter((id) => terrains.has(id)), ...[...terrains.keys()].filter((id) => !ids.has(id))]
    next.terrainOrder = [...ordered.filter((id) => terrains.get(id) === false), ...ordered.filter((id) => terrains.get(id) !== false)]
  }
  return { next, recovered, conflicts, chosen }
}

function recoverRoomDraft(game: string, files: RoomFiles, room: RoomSnapshot, draft: string,
  choice?: RoomRecoveryChoice): RoomSnapshot {
  if (choice && (choice.revision !== room.revision || (choice.use !== 'mine' && choice.use !== 'saved'))) throw new Error(conflict)
  if (!room.drafts.includes(draft)) throw new Error('이 방의 작업 초안을 찾을 수 없습니다.')
  const path = resolveInside(game, draft, { mustBeFile: true })
  const data = readJsonOptional(path)
  if (!stagedDraft(data)) throw new Error('이전 버전에서 저장한 초안입니다. 초안 파일을 열어 확인하세요.')
  const { settings, placement: current } = room
  const base = checkPlacement(data.base, settings, legacyExitCells)
  const dataPlacement = data.placement
  const placement = checkPlacement(dataPlacement, settings)
  const recoveredIDs = Array.isArray(data.recovered) ? data.recovered.filter((id): id is string => typeof id === 'string') : []
  function chooseWholeRoom(kind: 'height' | 'size', name: string,
    describe: (layout: RoomPlacement) => string, automatic = false,
    ask = (conflicts: RoomConflict[]): RoomSnapshot => ({ ...room, recovery: { draft, conflicts } })): RoomSnapshot {
    const id = `${kind}-room:${sha256(JSON.stringify(dataPlacement))}`
    if (choice && choice.id !== id && /^(height|size)-room:/.test(choice.id)) throw new Error(conflict)
    const use = choice?.id === id ? choice.use : automatic && !choice ? 'mine' : null
    if (!use) return ask([{ kind: 'room', id, name, saved: describe(current), mine: describe(placement) }])

    const selectedSettings = roomMapSettings(settings, placement)
    const selectedResources = use === 'mine' ? roomResources(game, selectedSettings, placement, placement.unusedTilesets ?? [], true) : null
    const selected = selectedResources
      ? checkPlacement(writeMapOutput(refreshBoxWalls(placement, selectedResources.wallSets), roomFootprints(selectedResources.props)), selectedSettings) : current
    if (selectedResources) {
      checkEmptyLowerLinks(selected.tilesets, selectedResources.tiles)
      const footprints = roomFootprints(selectedResources.props)
      const resized = !equal(current.size, selected.size) || !equal(current.resizeChanges, selected.resizeChanges)
      if (checkRoomDoodleApplication(game, createMakeStore(game), files.name, files.maker, current, selected, () => footprints, resized)) {
        selected.passCheck = 'needed'
      }
      const problem = roomHeightProblem(selected, footprints, selectedResources.wallSets,
        !isLoweringHeight(base, selected))
      if (problem) throw new Error(problem)
    }
    if (room.revision !== files.revision()) throw new Error(conflict)
    const date = new Date().toISOString().replaceAll(':', '-')
    const archive = files.inMaker(join(step, `placement-recovery-${date}-${randomUUID()}.json`))
    if (use === 'mine' && existsSync(files.placement)) {
      writeFileSync(archive, readFileSync(files.placement), { flag: 'wx' })
    } else writeJsonAtomic(archive, use === 'saved' ? dataPlacement : current)
    if (room.revision !== files.revision()) throw new Error(conflict)
    if (selectedResources) writeJsonAtomic(files.placement, keepLegacyShadowFields(selected, readJsonOptional(files.placement)))
    rmSync(path)
    const pictures = selectedResources ? withVersionPictures(game, files, selected, roomPictures(game, selected, files.sourcePicture, selectedResources.warnings), room.versions?.latest) : room.pictures
    const recoveredRoom: RoomSnapshot = {
      ...room, placement: selected, revision: files.revision(), inGame: room.inGame && !selectedResources,
      drafts: room.drafts.filter((file) => file !== draft), recoveryArchive: relative(game, archive),
      ...(selectedResources && { settings: selectedSettings, pictures, pictureAddonOutdated: !!selected.pictures?.length && roomPictureAddonOutdated(game, selected.version),
        props: selectedResources.props, unusableProps: selectedResources.unusableProps, actors: selectedResources.actors, items: selectedResources.items, wallSets: selectedResources.wallSets,
        warnings: selectedResources.warnings, notices: selectedResources.notices, wallRevision: selectedResources.wallRevision, wallSetProblems: selectedResources.wallSetProblems,
        originalGround: room.originalGround?.side || (equal(current.terrain, selected.terrain) && selected.tilesets.length === 0)
          ? room.originalGround : null,
        originalPreview: null, originalPreviewMatchesPlacement: false })
    }
    recoveredRoom.sceneCurrent = roomSceneIsCurrent(recoveredRoom)
    return recoveredRoom
  }

  const resized = [current, placement].some((map) => !equal(base.size, map.size) || !equal(base.resizeChanges, map.resizeChanges))
  if (resized) {
    return chooseWholeRoom('size', '저장한 방과 초안의 좌표가 달라 이어 붙일 수 없습니다.',
      (map) => `${map.size.join('×')}칸 · 출입구 ${map.exits.length}개 · 소품 ${map.props.length}개`, equal(base, current))
  }
  const previous = isRecord(data.decisions) && data.decisions.revision === room.revision && isRecord(data.decisions.values)
    ? data.decisions.values : {}
  const decisions = new Map(Object.entries(previous).flatMap(([id, use]) =>
    use === 'mine' || use === 'saved' ? [[id, use] as const] : []))
  const decision = (id: string) => choice?.id === id ? choice.use : decisions.get(id)
  const { next, recovered, conflicts, chosen } = mergeRoomDraft(base, current, placement, recoveredIDs, decision, choice?.id)
  // Resolve every conflicting choice before recovering height or doodle edits.
  const atomic = [base, current, placement].some(({ version }) => version === 3) ||
    !equal(base.doodleApplied, placement.doodleApplied)
  const pending = (entries: RoomConflict[]): RoomSnapshot => {
    if (atomic && choice && chosen) {
      decisions.set(choice.id, choice.use)
      writeJsonAtomic(path, { ...data, decisions: { revision: room.revision, values: Object.fromEntries(decisions) } })
    }
    return { ...room, recovery: { draft, conflicts: entries } }
  }
  const oldHeight = mapHeight(base)
  const savedHeight = mapHeight(current)
  const draftHeight = mapHeight(placement)
  const draftChangedHeight = !equal(oldHeight, draftHeight)
  const mergedHeight = draftChangedHeight ? draftHeight : savedHeight
  const merged = draftChangedHeight ? withMapHeight(next, draftHeight) : next
  const resources = roomResources(game, settings, merged, merged.unusedTilesets ?? [], true)
  checkEmptyLowerLinks(merged.tilesets, resources.tiles)
  const resolved = resolveRoomWalls(merged, resources.wallSets, current)
  if (!equal(current.wallPieces, resolved.wallPieces) || !equal(current.walls, resolved.walls)) {
    resolved.wallPieceOverrides = roomWallOverrides(resolved, resources.wallSets, current)
  }
  const footprints = roomFootprints(resources.props)
  const validated = checkPlacement(keepRoomOrder(current, writeMapOutput(resolved, footprints)), settings)
  if (checkRoomDoodleApplication(game, createMakeStore(game), files.name, files.maker, current, validated, () => footprints)) {
    validated.passCheck = 'needed'
  }
  const differentHeights = !equal(savedHeight, draftHeight)
  const competingHeights = differentHeights && draftChangedHeight && !equal(oldHeight, savedHeight)
  let heightProblem = roomHeightProblem(validated, footprints, resources.wallSets, !isLoweringHeight(current, validated))
  const hasPlacementQuestions = conflicts.some(({ id }) => /^(prop|exit|exit-cell|wall):/.test(id))
  if (!heightProblem && !competingHeights && mergedHeight && hasPlacementQuestions) {
    // Conflicts default to the saved values. Also test the unresolved draft choices before displaying them.
    const alternative = withMapHeight(mergeRoomDraft(base, current, placement, recoveredIDs, (id) => decision(id) ?? 'mine').next, mergedHeight)
    const alternativeResources = roomResources(game, settings, alternative, alternative.unusedTilesets ?? [])
    const alternativeResolved = resolveRoomWalls(alternative, alternativeResources.wallSets, current)
    heightProblem = roomHeightProblem(alternativeResolved, roomFootprints(alternativeResources.props), alternativeResources.wallSets,
      !isLoweringHeight(current, alternativeResolved))
  }
  if (competingHeights || heightProblem) {
    const describe = (candidate: RoomPlacement) => {
      const height = mapHeight(candidate)
      const raised = height?.heights.join('').replaceAll('0', '').length ?? 0
      return `높인 칸 ${raised} · 계단 ${height?.stairs.length ?? 0}개 · 출입구 ${candidate.exits.length}개 · 소품 ${candidate.props.length}개`
    }
    return chooseWholeRoom('height', heightProblem ?? '두 창에서 방 높이를 다르게 바꿨습니다.', describe, false, pending)
  }
  if (choice && !chosen) throw new Error(conflict)
  if (atomic && conflicts.length) return pending(conflicts)
  const images = resources.props
  if (room.revision !== files.revision()) throw new Error(conflict)
  const changed = !equal(current, validated)
  if (changed) writeJsonAtomic(files.placement, keepLegacyShadowFields(validated, readJsonOptional(files.placement)))
  if (conflicts.length === 0) rmSync(path)
  else if (recovered.size !== new Set(recoveredIDs).size) writeJsonAtomic(path, { ...data, recovered: [...recovered] })
  const sameTerrain = equal(current.terrain, validated.terrain)
  const sameTerrainDrawing = sameTerrain && sameHiddenTerrains(current.terrains, validated.terrains)
  const pictures = withVersionPictures(game, files, validated, roomPictures(game, validated, files.sourcePicture, resources.warnings), room.versions?.latest)
  const recoveredRoom = { ...room, placement: validated, props: images, revision: files.revision(),
    inGame: room.inGame && (!changed || sameRoomPlacementIgnoringTerrainLabels(current, validated)),
    pictures, pictureAddonOutdated: !!validated.pictures?.length && roomPictureAddonOutdated(game, validated.version),
    actors: resources.actors, items: resources.items, wallSets: resources.wallSets, warnings: resources.warnings, notices: resources.notices, wallRevision: resources.wallRevision, wallSetProblems: resources.wallSetProblems,
    originalPreviewMatchesPlacement: room.originalPreviewMatchesPlacement && equal(current.walls, validated.walls) &&
      equal(current.wallPieces, validated.wallPieces) && samePreviewProps(current.props, validated.props),
    ...(conflicts.length ? { recovery: { draft, conflicts } } : { drafts: room.drafts.filter((file) => file !== draft) }),
    originalPreview: sameTerrainDrawing ? room.originalPreview : null,
    originalGround: room.originalGround?.side || (sameTerrain && validated.tilesets.length === 0) ? room.originalGround : null }
  recoveredRoom.sceneCurrent = roomSceneIsCurrent(recoveredRoom)
  return recoveredRoom
}

export function saveRoom(game: string, name: string, session: string, revision: string, placement: RoomPlacement,
  confirm: boolean, restorePass?: RoomPlacement['passEdits'], renames?: RoomExitRename[], claims: string[] = [],
  wallRevision?: RoomSnapshot['wallRevision']): RoomSave {
  const draft = roomDraftPath(name, session)
  const draftFile = resolveInside(game, draft)
  try {
    const files = roomFiles(game, name)
    requireSupportedRoom(readRoomData(files))
    const problem = unsupportedMapVersion(placement)
    if (problem) throw new Error(problem)
    // The editor has already staged its newest input, which can be ahead of this save.
    const staged = readJsonOptional(draftFile)
    if (!stagedDraft(staged)) writeJsonAtomic(draftFile, placement)
    return inRoom(game, files, () => {
      if (revision !== files.revision()) throw new Error(conflict)
      const settings = roomMapSettings(roomSettings(game, name, placement), placement)
      const rawPrevious = readJsonOptional(files.placement)
      const previous = checkPlacement(rawPrevious, settings, legacyExitCells)
      let next = keepRoomOrder(previous, checkPlacement(placement, settings))
      if (next.version === 3 && !next.heightFaceColors) {
        const colors = previous.version === 3 ? previous.heightFaceColors : roomHeightFaceColors(game, name)
        if (colors) next.heightFaceColors = colors
      }
      if (!equal(previous.pictures, next.pictures)) {
        const oldIds = new Set(previous.pictures?.map(({ id }) => id))
        for (const { id, file } of next.pictures ?? []) {
          if (oldIds.has(id)) continue
          const path = files.sourcePicture(file)
          readRoomPicture(registrationBytes(game, path), path)
        }
      }
      const resized = !equal(previous.size, next.size) || !equal(previous.resizeChanges, next.resizeChanges)
      const needsWalls = resized || !equal(previous.wallPieces, next.wallPieces) || !equal(previous.walls, next.walls) ||
        (next.view === 'top-down' && !equal(previous.exits, next.exits))
      const resources = needsWalls || next.version === 3 || next.tilesets.some(({ lower }) => lower === null)
        ? roomResources(game, settings, next, next.unusedTilesets ?? []) : null
      if (wallRevision) {
        const hashes = resources?.wallRevisions ?? captureRoomMaterialRevisions(game, { walls: next.walls, tilesets: [] }).wallSets
        for (const id of usedWallNames(next.walls, next.version === 3 ? next.heightFaces : undefined)) {
          if ((hashes[id] ?? null) !== (wallRevision.hashes[id] ?? null)) {
            throw new Error(`${id} 벽 세트가 바뀌어 저장하지 못했습니다. 초안을 보관했습니다. 벽 세트를 확인한 뒤 초안을 다시 여세요.`)
          }
        }
      }
      if (resources) checkEmptyLowerLinks(next.tilesets, resources.tiles)
      if (needsWalls && resources) {
        next = refreshBoxWalls(next, resources.wallSets)
        next.wallPieceOverrides = !equal(previous.wallPieces, next.wallPieces) || !equal(previous.walls, next.walls) || resized
          ? roomWallOverrides(next, resources.wallSets, resized ? undefined : previous) : previous.wallPieceOverrides
      } else {
        next.wallPieceOverrides = previous.wallPieceOverrides
      }
      if (next.version === 3 && resources) {
        const { props, wallSets } = resources
        const problem = roomHeightProblem(next, roomFootprints(props), wallSets, !isLoweringHeight(previous, next))
        if (problem) throw new Error(problem)
      }
      const addedDoodlePass = checkRoomDoodleApplication(game, createMakeStore(game), name, files.maker, previous, next,
        () => roomFootprints(roomResources(game, settings, previous, previous.unusedTilesets ?? []).props), resized, restorePass)
      const needsPassCheck = addedDoodlePass || ((previous.passCheck === 'needed' || resized) && !confirm)
      if ((addedDoodlePass && confirm) || needsPassCheck !== (next.passCheck === 'needed')) {
        throw new Error('지형 도구의 통행 확인으로 확인 여부를 바꾸세요.')
      }
      const remaining: RoomDraft | null = stagedDraft(staged)
        ? { base: next, placement: equal(staged.placement, placement) ? next : checkPlacement(staged.placement, settings) } : null
      // Only renames the editor said (review 4), and only where the old name is gone and the new one is new in this save.
      const has = (exits: MapExit[], id: string) => exits.some((exit) => exit.id === id)
      const renamesHere = new Map((Array.isArray(renames) ? renames : []).flatMap((rename): [string, string][] =>
        isRecord(rename) && typeof rename.from === 'string' && typeof rename.to === 'string' &&
        has(previous.exits, rename.from) && !has(next.exits, rename.from) && has(next.exits, rename.to) && !has(previous.exits, rename.to)
          ? [[rename.from, rename.to]] : []))
      // An edit may have waited behind another save. Recheck new names and removed destinations at the write boundary.
      const removed = previous.exits.filter(({ id }) => !has(next.exits, id) && !renamesHere.has(id))
      const incoming = claims.length || removed.length || renamesHere.size ? incomingRoomLinks(game, name) : []
      const taken = claims.find(id => has(next.exits, id) && !has(previous.exits, id) && incoming.some(link => link.to === id))
      if (taken) throw new Error(`「${taken}」 · 다른 방 연결이 쓰는 이름 · 초안을 열어 다른 이름을 쓰세요.`)
      const disconnected = [...new Set(incoming.filter(link => has(removed, link.to)).map(link => link.title))]
      for (const exit of next.exits) {
        const old = previous.exits.find(({ id }) => (renamesHere.get(id) ?? id) === exit.id)
        for (const link of exitLinks(exit)) {
          if (old && exitLinks(old).some(({ room, exit: to }) => room === link.room && to === link.exit)) continue
          const data = link.room === name ? { work: next, inGame: undefined, made: undefined, errors: [] }
            : readRoomData(roomFiles(game, link.room))
          if (data.errors.length) throw linkReadError(link.room)
          const target = data.work ?? data.inGame ?? data.made
          if (!isRecord(target) || !Array.isArray(target.exits) ||
              (link.exit && !target.exits.some(entry => isRecord(entry) && entry.id === link.exit))) {
            throw new Error(`${link.room} 방의 ${link.exit ?? ''} 출입구를 찾을 수 없습니다. 초안을 열어 연결을 다시 고르세요.`)
          }
        }
      }
      if (revision !== files.revision()) throw new Error(conflict)
      writeJsonAtomic(files.placement, keepLegacyShadowFields(next, rawPrevious))
      const saved = files.revision()
      if (remaining) writeJsonAtomic(draftFile, remaining)
      else rmSync(draftFile, { force: true })
      const returnLinks: { room: string; exit: string }[] = []
      let returnLinkProblem: string | undefined
      const { renamed, problems } = renamesHere.size ? renameLinksTo(game, files, renamesHere) : { renamed: [], problems: [] }
      if (problems.length) returnLinkProblem = problems.join(' ')
      for (const exit of next.exits) {
        const link = exit.link
        if (!link || equal(link, previous.exits.find(({ id }) => id === exit.id)?.link)) continue
        try {
          if (link.exit && addReturnExit(game, files, exit)) returnLinks.push({ room: link.room, exit: link.exit })
        } catch (error) {
          returnLinkProblem = [returnLinkProblem, `되돌아오는 출입구를 저장하지 못했습니다. ${errorMessage(error)}`].filter(Boolean).join(' ')
        }
      }
      const added = next.exits.filter((exit) => !exitLinks(exit).length && !exit.end && !previous.exits.some((old) => old.id === exit.id))
      const pairedLinks = added.length ? pairWaitingLinks(game, files, added) : []
      return { ok: true, revision: saved, ...(disconnected.length ? { disconnected } : {}), ...(returnLinks.length ? { returnLinks } : {}), ...(returnLinkProblem ? { returnLinkProblem } : {}),
        ...(pairedLinks.length ? { pairedLinks } : {}), ...(renamed.length ? { renamedLinks: renamed } : {}) }
    })
  } catch (error) { return { ok: false, message: errorMessage(error), draft: existsSync(draftFile) ? draft : '' } }
}

function bakedGround({ width, height, floor }: RoomImage) {
  return { file: 'map-ground.png', size: [width, height], ...(floor && { floor }) }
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

function roomRegistrationReview(registration: MaterialRegistrationPreview | undefined, phase: RoomPublishApproval['phase'], revision: string, message?: string): RoomPublishResult {
  if (message === conflict) return { ok: false, message, conflict: true }
  if (message === roomMaterialsChangedMessage || message === outsidePreviewChanged) return { ok: false, message, revision }
  const token = registration?.approval
  return { ok: false, message: message ?? registration?.reason ?? '등록 경로와 파일을 확인하세요.', revision, registration,
    approval: token ? { token, phase } : undefined }
}

const outsidePreviewChanged = '방 밖 바닥을 그리는 애드온이 바뀌었습니다. 다시 넣기를 눌러 미리보기를 새로 만드세요.'

/** What the user did to a file of the room in the game folder, which the next publish would ask about. */
function editedInGame(game: string, files: RoomFiles, recorded: Record<string, { sha256: string; state?: string }>): string | undefined {
  for (const [file, { sha256: hash, state }] of Object.entries(recorded)) {
    if (file === 'asset.json' || state === 'referenced') continue
    const current = registrationHash(game, files.installedPicture(file))
    if (current === hash) continue
    const label = outputLabels[outputFiles.indexOf(file)] ?? '방 그림'
    return current === null
      ? `게임 폴더에 ${label}(${file})이 없습니다. 방을 열어 「게임에 넣기」를 누르면 마지막으로 넣은 것으로 되살릴 수 있습니다.`
      : `게임 폴더의 ${label}(${file})이 앱 밖에서 바뀌었습니다. 방을 열어 「게임에 넣기」를 누르면 바뀐 것과 방에서 만든 것 중 무엇을 쓸지 고를 수 있습니다.`
  }
  return undefined
}

/** `checkOnly`: whether the room would go in without a question. Writes nothing. */
export function publishRoom(game: string, name: string, revision: string, readLegacyPaint?: ReadLegacyPaint, approval?: RoomPublishApproval, scripts?: string, refreshMaterials = false, checkOnly = false): RoomPublishResult {
  try {
    const files = roomFiles(game, name)
    // Tie the receipt to the pending placement write so a retry after a partial cleanup keeps the same id.
    const resizeReceiptId = () => {
      const { ino, mtimeNs, ctimeNs } = statSync(files.placement, { bigint: true })
      return sha256(`${ino}:${mtimeNs}:${ctimeNs}`)
    }
    const { room, materialRevisions, installedTerrains, installedPreviewOutsideApi, preparedPreviewOutsideApi, work, resizeId } = inRoom(game, files, () => {
      requireSupportedRoom(readRoomData(files))
      const opened = openRoomLocked(game, name, files, readLegacyPaint, undefined, revision)
      return { ...opened, work: readJsonOptional(files.placement),
        resizeId: opened.room.placement.resizeChanges?.length ? resizeReceiptId() : undefined }
    })
    if (room.revision !== revision) throw new Error(conflict)
    requireRegistrableRoom(game, room.placement)
    const state = readRegistration(game, files.maker, name, files.registered)
    const existing = registrationPreview(game, name)
    if (duplicateExitCells(room.placement.exits).length) throw new Error(duplicateExitMessage)
    const { passCheck, terrainEdits, terrainMigratedFrom, terrainMigrationCount, unusedTilesets, unusedWallSets, nextOrder, propPassageMigrated, resizeChanges, doodleApplied, terrainReviewSettings, designBackground, ...data } = room.placement
    if (passCheck) throw new Error('지형의 통행을 먼저 확인하세요.')
    if ('reason' in state || existing?.state === 'recovery-needed' || existing?.nextAction === 'find-registration') {
      return roomRegistrationReview(existing, 'existing', revision)
    }
    if (room.registered && state.state === 'none') {
      return roomRegistrationReview({ state: 'blocked', dir: files.registered, files: [] }, 'existing', revision,
        '이 방의 등록 기록이 없습니다. 이 방으로 새 방을 만들면 새 이름으로 게임에 넣을 수 있습니다.')
    }
    if (existing?.nextAction === 'new-asset-name') return roomRegistrationReview(existing, 'existing', revision)
    const store = createMakeStore(game)
    const requiredMaterials = roomMapMaterials(room.settings, room.placement)
    const blocked = (materialBlockers: MapMaterialBlocker[], revision: string): RoomPublishResult => ({
      ok: false, revision, materialBlockers, message: materialBlockers.map(({ message }) => message).join(' ')
    })
    const materials = mapMaterialBlockers(store, requiredMaterials)
    if (materials.length) return blocked(materials, revision)
    if (room.warnings.length) throw new Error(room.warnings.join(' '))
    if (room.unlinked.length > 0) {
      const names = room.unlinked.map((tile) => `「${room.tiles[tile]?.displayName || tile}」`).join(', ')
      throw new Error(`연결 안 된 타일셋 ${names} · 「타일셋 연결」에서 「쓰지 않음」으로 빼거나 위·아래 지형을 연결하세요.`)
    }
    checkRoomLoader(game, room)
    requireShadowFreeRoomAddon(game)
    const previewOutsideApi = room.outsideFloor ? OUTSIDE_API : 0
    let publishedWork = work
    let receiptId = resizeId
    const done = (backups?: MakerRegistrationBackup[]): RoomPublishResult => {
      try {
        if (receiptId && resizeChanges?.length) inRoom(game, files, () => {
          const { resizeHistory: history } = roomResizeHistorySnapshot(files.resizeHistory, name)
          // Keep the pending changes so a later registration can record them once the history is readable.
          if (!history) return
          // Nothing of a room new to the game has a place there to move.
          if (room.registered && !history.some(({ id }) => id === receiptId)) {
            writeJsonAtomic(files.resizeHistory(), [...history, { id: receiptId, size: data.size, changes: resizeChanges }])
          }
          const current = readJsonOptional(files.placement)
          if (!isRecord(current) || !equal(current, publishedWork)) return
          const { resizeChanges: _confirmed, ...confirmed } = current
          writeJsonAtomic(files.placement, confirmed)
        })
        if (scripts) {
          try {
            inRoom(game, files, () => writeInstalledSideScene(game, files, scripts, room.actors))
            prepareInstalledSideRooms(game, name, scripts)
          } catch (error) {
            return { ok: true, reopenProblem: `게임에 넣었지만 출입구로 들어갈 장면을 만들지 못했습니다. ${errorMessage(error)}` }
          }
        }
        return { ok: true, room: openRoom(game, name, undefined, readLegacyPaint), backups }
      }
      catch (error) { return { ok: true, reopenProblem: `게임에 넣었지만 최신 작업 파일을 열 수 없습니다. ${errorMessage(error)}` } }
    }
    const register = (expected: string, token?: string, installing = true) => {
      let blockers: MapMaterialBlocker[] = []
      const result = registerMake(game, name, {
        approval: token,
        beforeWrite: () => {
          if (expected !== files.revision()) throw new Error(conflict)
          if (!installing) return
          checkRoomLoader(game, room)
          if (data.view === 'quarter' && room.outsideFloor !== installedOutsideFloor(game)) throw new Error(outsidePreviewChanged)
          blockers = mapMaterialBlockers(store, requiredMaterials)
          if (blockers.length) throw new Error(blockers.map(({ message }) => message).join(' '))
        }
      })
      if (!result.ok && result.addonOutdated) throw new RoomShadowAddonError(result.message)
      return { result, blockers }
    }
    if (approval?.phase === 'prepared') {
      if (existing?.state !== 'update' || (!existing.fileChoices && existing.approval !== approval.token)) {
        return { ok: false, message: '승인하기 전에 등록 파일이 바뀌었습니다. 다시 넣기를 눌러 확인하세요.' }
      }
      if (preparedPreviewOutsideApi !== previewOutsideApi) return { ok: false, message: outsidePreviewChanged, revision }
      const { result, blockers } = register(revision, approval.token)
      if (blockers.length) return blocked(blockers, revision)
      return result.ok ? done(result.backups) : roomRegistrationReview(registrationPreview(game, name), 'prepared', revision, result.message)
    }
    const edited = checkOnly && state.state === 'v2' && editedInGame(game, files, state.record.files)
    if (edited) throw new Error(edited)
    if (state.state === 'v1' || existing?.state === 'repair') {
      if (!existing?.approval || approval?.phase !== 'existing' || approval.token !== existing.approval) {
        return roomRegistrationReview(existing, 'existing', revision)
      }
      const { result: repaired, blockers } = register(revision, approval.token, false)
      if (blockers.length) return blocked(blockers, revision)
      if (!repaired.ok) return roomRegistrationReview(registrationPreview(game, name), 'existing', revision, repaired.message)
      if (files.revision() !== revision) {
        return roomRegistrationReview(registrationPreview(game, name), 'existing', files.revision(), '등록 파일을 복구했습니다. 다시 넣기를 눌러 지금 배치를 반영하세요.')
      }
    } else if (!refreshMaterials && existing?.state === 'current' && state.state === 'v2' && state.record.roomMaterials &&
      (state.record.roomMaterials.propLights || data.view !== 'quarter' || !roomPropNames(data).size) &&
      room.inGame && !room.changedMaterials?.length &&
      // Explicit republishing also writes terrain labels, even when the layout already matches.
      equal(installedTerrains, data.terrains) && installedPreviewOutsideApi === previewOutsideApi) {
      return done()
    }

    if (checkOnly) {
      requireConnectedExitHeights(room.placement)
      // An output older than the room is made again below, so it is not a question.
      const remakes = existing?.nextAction === 'publish-room-in-editor' || existing?.reason?.startsWith(ROOM_OUTPUT_OLD)
      const asks = existing?.approval || existing?.fileChoices || (existing?.state === 'blocked' && !remakes)
      if (asks) return roomRegistrationReview(existing, 'existing', revision)
      // The registration asks about these two only once the new files are made, which is too late here.
      const recorded = state.state === 'v2' ? state.record.files : {}
      const inGame = (file: string) => registrationHash(game, files.installedPicture(file))
      const used = new Map((data.pictures ?? []).map(({ id, file }) => [file, room.pictures?.[id]?.hash]))
      if (Object.keys(recorded).some((file) => isMapPictureFile(file) && !used.has(file) && inGame(file) !== null)) {
        throw new Error('방에서 뺀 그림이 게임에 남아 있습니다. 지울지 남길지 고르세요.')
      }
      if ([...used].some(([file, hash]) => !Object.hasOwn(recorded, file) && inGame(file) !== null && inGame(file) !== hash)) {
        throw new Error('게임에 있는 방 그림이 다릅니다. 어느 그림을 쓸지 고르세요.')
      }
      return { ok: true, room }
    }

    const prepared = inRoom(game, files, () => {
      if (revision !== files.revision()) throw new Error(conflict)
      const now = new Date().toISOString()
      const view = getMake(store, name, now)
      const status = store.readStatus(name)
      const stage = status?.steps[step]
      if (!view || view.fileProblem || view.stale || view.job.broken || !status || !stage ||
          view.job.steps.some((entry) => entry.state !== 'done' || entry.waiting !== null)) {
        throw new Error('모든 제작 단계와 확인을 마친 뒤 게임에 넣을 수 있습니다.')
      }
      const { wallPieceOverrides, ...refreshed } = refreshRoomWalls(data, room.wallSets)
      const map = writeMapOutput(refreshed, roomFootprints(room.props))
      requireRegistrableRoom(game, map)
      const sets = map.tilesets.flatMap(({ name, upper, lower }) => room.tiles[name] ? [{ ...room.tiles[name], name, upper, lower }] : [])
      const ground = renderRoomGround(room.settings, map, sets, undefined, room.materials)
      const original = map.view === 'side' ? registeredRoomGround(room.settings, room.placement, room.originalGround, ground.image) : null
      const image = original ?? ground.image
      // A hand-drawn side ground is not our bake, so its water stays still (contract 7-5).
      const motion = original ? null : roomGroundMotion(room.settings, map,
        map.tilesets.flatMap(({ name, upper, lower }) => room.tiles[name] ? [{ ...room.tiles[name], upper, lower, name }] : []),
        room.materials, ground.image)
      const stillGround = bakedGround(image)
      const sprites = roomSprites(map, room.props, room.actors, undefined, roomWallSprites(map, room.wallSets, image.floor), room.items)
      const { made, inGame } = readRoomData(files)
      const legacyMap = keepLegacyShadowFields(keepLegacyShadowFields(map, made), inGame)
      const faceColors = map.version === 3 ? map.heightFaceColors ?? legacyHeightFaceColors(game, legacyMap) : undefined
      const frame = roomFrame(image, roomRenderPlacement(map, faceColors), sprites, room.wallSets)
      const preview = roomLitPreview(frame.ground, image, map, frame.sprites, room.pictures, room.outsideFloor)
      const staging = mkdtempSync(files.inMaker('.room-output-'))
      try {
        writePng(join(staging, 'map-ground.png'), image)
        writePng(join(staging, 'map-preview.png'), preview.image)
        if (motion) writeFileSync(join(staging, MAP_GROUND_MOTION), groundMotionPng(motion.image))
        writeJsonAtomic(join(staging, 'map.json'), { ...legacyMap, ground: motion ? { ...stillGround, motion: motion.motion } : stillGround, preview: preview.geometry, previewOutsideApi, missingTilesets: ground.missingTilesets, junctions: ground.junctions,
          materialRevisions: usedRoomMaterialRevisions(map, materialRevisions, room.props) })
        if (revision !== files.revision()) throw new Error(conflict)
        const rawWorking = readJsonOptional(files.placement)
        const working = checkPlacement(rawWorking, room.settings)
        const writeStatus = (outputs: typeof stage.outputs) => writeJsonAtomic(files.inMaker('status.json'), { ...status, updatedAt: now,
          steps: { ...status.steps, [step]: { ...stage, outputs } } })
        // Registration only accepts a published output list. Invalidate it before replacing any files.
        writeStatus([])
        if (!equal(working.pass, map.pass) || !equal(working.wallSets, map.wallSets) || !equal(working.wallPieces, map.wallPieces) ||
          !equal(working.wallPieceOverrides, wallPieceOverrides)) {
          writeJsonAtomic(files.placement, keepLegacyShadowFields(
            { ...working, pass: map.pass, wallSets: map.wallSets, wallPieces: map.wallPieces, wallPieceOverrides }, rawWorking))
        }
        publishedWork = readJsonOptional(files.placement)
        if (receiptId) receiptId = resizeReceiptId()
        for (const file of outputFiles) renameSync(join(staging, file), files.inMaker(file))
        if (motion) renameSync(join(staging, MAP_GROUND_MOTION), files.inMaker(MAP_GROUND_MOTION))
        else rmSync(files.inMaker(MAP_GROUND_MOTION), { force: true })
        writeStatus([
          ...outputFiles.map((file, i) => ({ file, label: outputLabels[i] })),
          ...(motion ? [{ file: MAP_GROUND_MOTION, label: '바닥 물결' }] : []),
          ...(map.pictures ?? []).map(({ file, id }) => ({ file: `${step}/${file}`, label: `방 그림 · ${id}` }))
        ])
      } finally {
        rmSync(staging, { recursive: true, force: true })
      }
      return files.revision()
    })
    const preview = registrationPreview(game, name)
    if (prepared !== files.revision()) throw new Error(conflict)
    if (preview?.approval || preview?.fileChoices || preview?.state === 'blocked' || preview?.state === 'recovery-needed') {
      return roomRegistrationReview(preview, 'prepared', prepared)
    }
    const { result, blockers } = register(prepared)
    if (blockers.length) return blocked(blockers, prepared)
    return result.ok ? done(result.backups) : roomRegistrationReview(registrationPreview(game, name), 'prepared', prepared, result.message)
  } catch (error) {
    const message = errorMessage(error)
    if (error instanceof RoomShadowAddonError || error instanceof RoomWallAddonError || message === roomLoaderOldMessage || message === pictureLoaderOldMessage || message === valuesLoaderOldMessage) return { ok: false, message, addonOutdated: true }
    return message === conflict ? { ok: false, message, conflict: true } : { ok: false, message }
  }
}

/** The game's screen from project.godot; `fallback` (480×270 unless given) where the project does not set it. */
export function roomViewport(game: string, fallback: Point = [480, 270]): Point {
  const file = resolveInside(game, 'project.godot')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const display = text.match(/^\[display\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m)?.[1] ?? ''
  const dimension = (axis: 'width' | 'height', fallback: number) => {
    const value = Number(display.match(new RegExp(`^window/size/viewport_${axis}\\s*=\\s*(\\d+)`, 'm'))?.[1])
    return value > 0 ? value : fallback
  }
  const own: Point = [dimension('width', fallback[0]), dimension('height', fallback[1])]
  // pixel_screen.gd: a size that holds 480×270 twice or more is the window's, and the game still shows 480×270, unless
  // the person chose it on the game map (own_size).
  const pixel = text.match(/^\[workbench_pixel_screen\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m)?.[1] ?? ''
  const on = (key: string) => new RegExp(`^${key}\\s*=\\s*true\\s*$`, 'm').test(pixel)
  return on('enabled') && !on('own_size') && Math.min(own[0] / 480, own[1] / 270) >= 2 ? [480, 270] : own
}

/** What project.godot says the game shows at once, or undefined when it says nothing. */
export function ownScreen(game: string): Point | undefined {
  const own = roomViewport(game, [0, 0])
  return own[0] > 0 && own[1] > 0 ? own : undefined
}

/** The screen a game is made for: project.godot's, else what its genre starts with. */
export function gameScreen({ path, screen, genre }: Pick<GameEntry, 'path' | 'screen' | 'genre'>): Point {
  const preset = screen ?? (genre ? GAME_GENRES[genre].screen : undefined)
  return roomViewport(path, preset && [preset.width, preset.height])
}

/** Godot's own gray as its window shows it (0.3 lands on 76) where project.godot names no color. A named one may differ by 1. */
export function gameClearColor(game: string): string {
  const file = resolveInside(game, 'project.godot')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const rendering = text.match(/^\[rendering\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m)?.[1] ?? ''
  const saved = rendering.match(/^environment\/defaults\/default_clear_color\s*=\s*Color\(([^)]*)\)/m)?.[1].split(',').map(Number) ?? []
  if (saved.length < 3 || !saved.every(Number.isFinite)) return '#4c4c4c'
  return `#${saved.slice(0, 3).map((part) => Math.round(Math.min(1, Math.max(0, part)) * 255).toString(16).padStart(2, '0')).join('')}`
}

const sceneFingerprintFile = '.workbench-generated'

function sceneFingerprint(folder: string): string {
  const entries = readdirSync(folder, { withFileTypes: true, recursive: true })
  const files = new Set(entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)))
  const contents = entries.flatMap((entry) => {
    const path = join(entry.parentPath, entry.name)
    const name = relative(folder, path)
    if (entry.isDirectory()) return [[name, 'directory']]
    if (!entry.isFile()) throw new Error('장면 폴더에 일반 파일이 아닌 항목이 있습니다.')
    if (name === sceneFingerprintFile) return []
    // Godot writes these sidecars when importing the generated scripts and pictures.
    const source = path.replace(/(\.gd)\.uid$|(\.png)\.import$/, '$1$2')
    if (source !== path && files.has(source)) return []
    return [[name, sha256File(path)]]
  })
  contents.sort(([a], [b]) => a.localeCompare(b))
  return sha256(JSON.stringify(contents))
}

function referencedRoomVersions(game: string, name: string): Set<number> | null {
  const generated = join(game, 'generated', 'rooms')
  const pending = [game]
  const versions = new Set<number>()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name)
        if (path === generated) continue
        if (entry.isSymbolicLink()) return null
        if (entry.isDirectory()) {
          pending.push(path)
          continue
        }
        if (!/(^project\.godot$|\.(tscn|tres|gd)$)/i.test(entry.name)) continue
        if (!entry.isFile()) return null
        const source = decoder.decode(readFileSync(path))
        for (const reference of source.split(/res:\/\/generated\/rooms\//i).slice(1)) {
          const match = /^([a-z][a-z0-9_]*)\/([1-9]\d*)\//i.exec(reference)
          if (match) {
            if (match[1].toLowerCase() === name) versions.add(Number(match[2]))
            continue
          }
          if (/^[a-z][a-z0-9_]*\/published\.tscn["']/i.test(reference)) continue
          // A path assembled at runtime may refer to any version.
          return null
        }
      }
    }
  } catch (error) {
    console.warn('게임에서 연결한 방 장면을 확인하지 못했습니다.', error)
    return null
  }
  return versions
}

function pruneRoomScenes(game: string, name: string, folder: string, versions: number[]): void {
  let referenced: Set<number> | null = null
  for (const version of versions) {
    const path = join(folder, String(version))
    const mark = join(path, sceneFingerprintFile)
    try {
      if (!lstatSync(path).isDirectory() || !existsSync(mark) || !lstatSync(mark).isFile()) continue
      if (readFileSync(mark, 'utf8') !== sceneFingerprint(path)) continue
      referenced ??= referencedRoomVersions(game, name)
      if (!referenced) return
      if (!referenced.has(version)) rmSync(path, { recursive: true })
    } catch (error) {
      console.warn('이전 방 장면을 정리하지 못했습니다.', path, error)
    }
  }
}

function roomSceneAt(game: string, name: string, version: number): RoomScene | null {
  const path = join('generated/rooms', name, String(version), 'room.tscn')
  if (!existsSync(resolveInside(game, path))) return null
  let revision = ''
  let content: string | undefined
  try {
    const map = readJsonOptional(resolveInside(game, join(dirname(path), 'map.json')))
    if (isRecord(map)) {
      if (typeof map.sourceRevision === 'string') revision = map.sourceRevision
      if (typeof map.sourceContent === 'string') content = map.sourceContent
    }
  } catch { /* A hand-edited scene can still be opened. */ }
  return { path, version, revision, content }
}

/**
 * A scene folder is reused only as the app wrote it, with the preview scripts this app ships. A scene edited
 * in Godot, or one made before an app update changed room_preview.gd or map.gd, would show another room.
 */
function sceneStillMade(game: string, scene: RoomScene, scripts: string): boolean {
  const folder = resolveInside(game, dirname(scene.path))
  try {
    if (readFileSync(join(folder, sceneFingerprintFile), 'utf8') !== sceneFingerprint(folder)) return false
    return previewScripts.every((file) => readFileSync(join(folder, file)).equals(readFileSync(join(scripts, file))))
  } catch { return false }
}

function latestRoomScene(game: string, name: string): RoomScene | null {
  for (const version of sceneVersions(game, name).versions) {
    const scene = roomSceneAt(game, name, version)
    if (scene) return scene
  }
  return null
}

/** The saved versions of a room. A stored room that no longer reads is shown without its picture. */
function roomVersions(game: string, name: string, settings: MapSettings): RoomVersions {
  const view = roomVersionsView(game, name, (value) => {
    try { return checkPlacement(value, settings, legacyExitCells) } catch { return undefined }
  })
  const oldPictures = view.latest && changedVersionPictures(game, name, view.latest, view.versions[0])
  return oldPictures ? { ...view, oldPictures } : view
}

/** The pictures whose files are no longer the ones this version was saved with, as they were then. */
function changedVersionPictures(game: string, name: string, saved: RoomPlacement, { pictures: hashes }: RoomVersionRecord): RoomVersions['oldPictures'] {
  const files = roomFiles(game, name)
  const changed = (saved.pictures ?? []).filter(({ id, file }) => hashes?.[id] && registrationHash(game, files.sourcePicture(file)) !== hashes[id])
  if (!changed.length) return undefined
  return Object.fromEntries(changed.map(({ id }) => {
    const copy = versionPicturePath(name, hashes![id])
    try { return [id, readRoomPicture(registrationBytes(game, copy), copy)] } catch { return [id, null] }
  }))
}

const sameAsLatest = ({ latest, oldPictures }: RoomVersions, placement: RoomPlacement): boolean =>
  !!latest && !oldPictures && sameRoomVersion(latest, placement)

/** The next version, with the pictures as they are now. */
function addVersion(game: string, name: string, files: RoomFiles, placement: RoomPlacement): RoomVersionRecord {
  return addRoomVersion(game, name, placement, Object.fromEntries((placement.pictures ?? []).flatMap(({ id, file }) => {
    const bytes = registrationBytes(game, files.sourcePicture(file))
    return bytes ? [[id, bytes]] : []
  })))
}

function workingPlacement(game: string, name: string, files: RoomFiles) {
  const data = readRoomData(files)
  requireSupportedRoom(data)
  const settings = roomSettings(game, name, data.work)
  return { settings, placement: checkPlacement(data.work, settings, legacyExitCells) }
}

/** 「판으로 저장」: keep the working room as the next numbered version. */
export function saveRoomVersion(game: string, name: string, revision: string): RoomVersionSave {
  try {
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      if (revision !== files.revision()) throw new Error(conflict)
      const { settings, placement } = workingPlacement(game, name, files)
      if (placement.version === 3 && placement.exits.length) {
        const { props, inferred } = roomResources(game, settings, placement, placement.unusedTilesets ?? [])
        requireConnectedExitHeights(writeMapOutput(placement, roomFootprints(props), inferred))
      }
      const saved = roomVersions(game, name, settings)
      if (sameAsLatest(saved, placement)) throw new Error(`${saved.versions[0].version}판과 같습니다. 저장할 것이 없습니다.`)
      addVersion(game, name, files, placement)
      return { ok: true, versions: roomVersions(game, name, settings) }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

/** The version number of the working room, saving it as the next one when it changed. */
export function currentRoomVersion(game: string, name: string, revision: string): number {
  const files = roomFiles(game, name)
  return inRoom(game, files, () => {
    if (revision !== files.revision()) throw new Error(conflict)
    const { settings, placement } = workingPlacement(game, name, files)
    const saved = roomVersions(game, name, settings)
    return sameAsLatest(saved, placement) ? saved.versions[0].version : addVersion(game, name, files, placement).version
  })
}

/**
 * Whether 「게임에 넣기」 would change the game: null without a finished working room. `noRecord`: an old room in the game
 * without a registration record, which never goes in under its name. Reads only.
 */
export function changedRoom(game: string, name: string): { revision: string; changed: boolean; noRecord: boolean } | null {
  const files = roomFiles(game, name)
  if (!existsSync(files.placement)) return null
  const view = getMake(createMakeStore(game), name, new Date().toISOString())
  if (!view || view.fileProblem || view.stale || view.job.broken || view.job.steps.some((entry) => entry.state !== 'done' || entry.waiting !== null)) return null
  const room = inspectRoomLayout(game, name, 'work')
  return { revision: room.revision, changed: !room.registered || !room.inGame || !!room.changedMaterials?.length,
    noRecord: room.registered && readRegistration(game, files.maker, name, files.registered).state === 'none' }
}

export function readRoomVersionPlacement(game: string, name: string, version: number): RoomPlacement | null {
  const files = roomFiles(game, name)
  const { settings } = workingPlacement(game, name, files)
  try { return checkPlacement(readRoomVersion(game, name, version), settings, legacyExitCells) } catch { return null }
}

export function noteRoomCheck(game: string, name: string, version: number, mark: RoomCheckMark): RoomVersions {
  const files = roomFiles(game, name)
  return inRoom(game, files, () => {
    markRoomCheck(game, name, version, mark)
    return roomVersions(game, name, workingPlacement(game, name, files).settings)
  })
}

/**
 * Why the working room cannot go into the game as this version, or nothing. A room changed elsewhere since the
 * window read it is left to publishRoom, which names the conflict and offers to read the newest room.
 */
export function roomVersionPublishProblem(game: string, name: string, version: number, revision: string): string | undefined {
  const files = roomFiles(game, name)
  if (revision !== files.revision()) return undefined
  const { settings, placement } = workingPlacement(game, name, files)
  let saved: RoomPlacement
  try { saved = checkPlacement(readRoomVersion(game, name, version), settings, legacyExitCells) }
  catch { return `저장한 방 ${version}판을 읽을 수 없습니다. 판으로 다시 저장한 뒤 넣으세요.` }
  const record = roomVersions(game, name, settings).versions.find((entry) => entry.version === version)
  if (!sameRoomVersion(saved, placement) || (record && changedVersionPictures(game, name, saved, record))) return `저장한 방 ${version}판 뒤로 방을 고쳤습니다. 판으로 다시 저장한 뒤 넣으세요.`
}

export function recordRoomInGame(game: string, name: string, version: number): void {
  const files = roomFiles(game, name)
  inRoom(game, files, () => markRoomInGame(game, name, version))
}

function roomSceneContent(room: RoomSnapshot, loaderApi = ROOM_LIGHT_API,
  original = registeredRoomGround(room.settings, room.placement, room.originalGround), outsideFloor = room.outsideFloor): string {
  const map = room.placement
  const imageKey = ({ width, height, data }: RoomImage) => [width, height, sha256(Buffer.from(data.buffer, data.byteOffset, data.byteLength))]
  const imageKeys = (images: Record<number, RoomImage>) => Object.entries(images).map(([index, image]) => [index, imageKey(image)])
  const tiles = original ? [...imageKey(original), ...(original.floor ? [original.floor] : [])] : map.tilesets.map(({ name }) => {
    const set = room.tiles[name]
    const variantKeys = (variants: typeof set.variants) => variants
      ? [map.seed, ...[variants.upper, variants.lower].map(({ images, weights }) => [images.map(imageKey), weights])] : []
    // M41: the water cuts decide map-ground-motion.png, so a changed motion bakes a new scene. Still tilesets keep their old key.
    const motion = set?.motion ? [{ motion: set.motion.durations,
      cuts: set.motion.cuts.map((cut) => [imageKey(cut.lowerImage), imageKeys(cut.tiles), ...variantKeys(cut.variants)]) }] : []
    const sides = room.settings.floorThickness && set?.quarterSides ? [room.settings.floorThickness, set.quarterSides] : []
    return set && [set.layout, imageKey(set.lowerImage), imageKeys(set.tiles), ...variantKeys(set.variants), ...motion, ...sides]
  })
  const walls = [...usedWallNames(map.walls)].map((name) => {
    const set = room.wallSets[name]
    return set && [set.height, set.lowHeight, set.masks, set.fallback, imageKeys(set.high), imageKeys(set.low),
      ...(set.box ? [set.box.variants.map(imageKeys)] : [])]
  })
  const faceSet = map.version === 3 ? room.wallSets[map.heightFaces] : undefined
  const faces = map.version === 3 ? [faceSet && [faceSet.lowHeight, faceSet.masks, imageKeys(faceSet.low)]] : []
  const props = [...roomPropNames(map)].map((name) => {
    const prop = room.props[name]
    return prop && [prop.folder, prop.anchor, prop.footprint, imageKey(prop.image), prop.light, ...(prop.exitLayer ? [prop.exitLayer] : [])]
  })
  const actors = [...roomActorNames(map)].map((name) => {
    const actor = room.actors[name]
    return actor && [actor.file, actor.anchor, imageKey(actor.image)]
  })
  const pictures = map.pictures?.length ? [[PICTURE_API, map.pictures.map(({ id }) => room.pictures?.[id]?.hash)]] : []
  const outside = outsideFloor ? [{ outsideApi: OUTSIDE_API }] : []
  return sha256(JSON.stringify([loaderApi, roomSceneLayout(roomRenderPlacement(map, room.heightFaceColors)), tiles, walls, props, actors, ...faces, ...pictures, ...outside]))
}

const roomLoaderApi = (loader: string): number => addonApi(loader, 'LIGHT_API')

function installedOutsideFloor(game: string): boolean {
  try { return supportsOutsideFloor(registrationBytes(game, roomPictureLoader)?.toString('utf8') ?? '') }
  catch { return false }
}

const roomLoaderOldMessage = '게임의 Godot 애드온이 방 밝기와 빛 내는 소품을 그릴 수 없습니다. 앱의 애드온으로 바꾼 뒤 다시 넣으세요.'

class RoomWallAddonError extends Error {}

function checkWallLoader(room: RoomSnapshot, loader: string): void {
  const reasons = roomWallAddonMissing(wallAddonApis(loader), room.placement, room.wallSets, room.props)
  if (!reasons.length) return
  const names = reasons.map(({ subject }) => subject).join(', ')
  throw new RoomWallAddonError(`${names} · 게임에서 그리려면 새 실행 애드온이 필요합니다.`)
}

function checkRoomLoader(game: string, room: RoomSnapshot): void {
  const map = room.placement
  if (map.pictures?.length) {
    const { problem } = checkRoomPictureLoader(game, map.version)
    if (problem) throw new Error(problem)
  }
  const valuesProblem = roomValuesProblem(game, map)
  if (valuesProblem) throw new Error(valuesProblem)
  const file = join(game, 'addons/workbench_play/map.gd')
  const loader = existsSync(file) ? readFileSync(file, 'utf8') : ''
  checkWallLoader(room, loader)
  const lit = map.view === 'quarter' &&
    ((map.brightness ?? 100) !== 100 || [...roomPropNames(map)].some((name) => room.props[name]?.light))
  if (lit && roomLoaderApi(loader) < ROOM_LIGHT_API) throw new Error(roomLoaderOldMessage)
}

function roomSceneIsCurrent(room: RoomSnapshot): boolean {
  return Boolean(room.scene && sceneShowsRoom(room, room.scene))
}

/**
 * Whether the scene still shows the room. A scene tried before the room first went into the game has no ground of the
 * game in its key; it still shows the room when that ground is the one the app baked.
 */
function sceneShowsRoom(room: RoomSnapshot, scene: RoomScene, loaderApi = ROOM_LIGHT_API,
  original = registeredRoomGround(room.settings, room.placement, room.originalGround), outsideFloor = room.outsideFloor): boolean {
  if (!scene.content) return false
  if (scene.content === roomSceneContent(room, loaderApi, original, outsideFloor)) return true
  if (!original || scene.content !== roomSceneContent(room, loaderApi, null, outsideFloor)) return false
  const baked = renderRoomGround(room.settings, room.placement, [], undefined, room.materials).image
  return baked.width === original.width && baked.height === original.height && Buffer.from(baked.data).equals(Buffer.from(original.data))
}

function roomActorAssets(map: Pick<RoomPlacement, 'actors'>, actors: RoomSnapshot['actors']) {
  return Object.fromEntries([...roomActorNames(map)].flatMap((name) => {
    const actor = actors[name]
    // The game leaves out one that would only come in later or is only a portrait.
    if (!actor && map.actors.every(({ asset, spawn }) => asset !== name || spawn)) return []
    if (!actor) throw new Error(`${name} 캐릭터 그림을 읽을 수 없습니다.`)
    return [[name, { file: `res://${actor.file}`, size: [actor.image.width, actor.image.height], anchor: actor.anchor }]]
  }))
}

/** Item pictures placed from the 아이템 tab, for room_objects.gd: unreadable ones are left out (the editor already warns). */
function roomItemAssets(map: Pick<RoomPlacement, 'items' | 'exits' | 'props'>, items: RoomSnapshot['items']) {
  return Object.fromEntries([...roomItemNames(map)].flatMap((name) => {
    const item = items?.[name]
    return item?.file ? [[name, { file: `res://${item.file}`, size: [item.image.width, item.image.height], anchor: item.anchor }]] : []
  }))
}

function installedSideScene(game: string, name: string): string {
  return resolveInside(game, join('generated/rooms', name, 'published.tscn'))
}

function writeInstalledSideScene(game: string, files: RoomFiles, scripts: string, knownActors?: RoomSnapshot['actors']) {
  const raw = readJsonOptional(files.inGame('map.json'))
  if (!isRecord(raw) || raw.version === 1) return
  const settings = roomMapSettings(roomSettings(game, files.name, raw), raw)
  const map = readMapOutput(raw, settings)
  if (!map || map.version === 1) throw new Error('게임에 넣은 방의 배치를 읽을 수 없습니다.')
  const actors = knownActors && [...roomActorNames(map)].every((asset) => Object.hasOwn(knownActors, asset))
    ? knownActors : roomResources(game, settings, map, []).actors
  const items = roomItemNames(map).size ? roomResources(game, settings, map, []).items : undefined
  const data = { ...map, roomId: files.name, actorAssets: roomActorAssets(map, actors), itemAssets: roomItemAssets(map, items),
    assetRoot: `res://${dirname(files.registered)}` }
  const scene = installedSideScene(game, files.name)
  const runtime = runtimeForRoomPublication(game, files.name, existsSync(scene) ? readFileSync(scene, 'utf8') : undefined)
  writeInstalledRoomRuntime(game, scripts, runtime)
  writeGeneratedFile(scene, `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://${runtime}/room_preview.gd" id="1"]

[node name="Room" type="Node2D"]
; Set Game Content to a separate scene for world nodes inside the game SubViewport.
script = ExtResource("1")
map_folder = ${JSON.stringify(`res://${files.registered}`)}
map_json = ${JSON.stringify(JSON.stringify(data))}
`)
}

/**
 * 확정하고 게임에 넣기 registers a room outside the room editor (walk check G2): its scene for exits is written then too,
 * as 게임에 넣기 does. Returns why it could not be, if it could not.
 */
export function writeRegisteredRoomScene(game: string, name: string, scripts: string): string | undefined {
  try {
    const files = roomFiles(game, name)
    inRoom(game, files, () => writeInstalledSideScene(game, files, scripts))
    prepareInstalledSideRooms(game, name, scripts)
    return undefined
  } catch (error) { return errorMessage(error) }
}

/** Give rooms installed before links were introduced (any view since W60g) a scene from their installed map. */
function prepareInstalledSideRooms(game: string, current: string, scripts: string) {
  for (const { name, kind } of registeredAssets(game).assets) {
    if (kind !== 'map' || name === current) continue
    try {
      const files = roomFiles(game, name)
      inRoom(game, files, () => {
        if (!existsSync(installedSideScene(game, name))) writeInstalledSideScene(game, files, scripts)
      })
    } catch { /* An unreadable destination stays unavailable without blocking the source. */ }
  }
}

export function makeRoomScene(game: string, name: string, revision: string, scripts: string): RoomSceneResult {
  try {
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      const { room } = openRoomLocked(game, name, files, undefined, undefined, revision)
      refreshInstalledRoomRuntime(game, scripts)
      prepareInstalledSideRooms(game, name, scripts)
      return { ok: true, scene: writeRoomScene(game, name, files, room, revision, scripts, () => nextRoomVersion(game, name)) }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

/**
 * 「Godot에서 해 보기」: the scene of a saved version. The working room becomes the next version first
 * unless it is the newest version already and that version's scene still shows it.
 */
export function tryRoomVersion(game: string, name: string, revision: string, scripts: string): RoomVersionTry {
  try {
    const files = roomFiles(game, name)
    return inRoom(game, files, () => {
      const { room } = openRoomLocked(game, name, files, undefined, undefined, revision)
      requireConnectedExitHeights(room.placement)
      const { placement } = workingPlacement(game, name, files)
      const saved = roomVersions(game, name, room.settings)
      const newest = sameAsLatest(saved, placement) ? saved.versions[0].version : undefined
      if (!existsSync(installedSideScene(game, name))) writeInstalledSideScene(game, files, scripts, room.actors)
      else refreshInstalledRoomRuntime(game, scripts)
      prepareInstalledSideRooms(game, name, scripts)
      const existing = newest === undefined ? null : roomSceneAt(game, name, newest)
      let version = newest
      const scene = writeRoomScene(game, name, files, room, revision, scripts, (shows) => {
        if (existing && shows(existing) && sceneStillMade(game, existing, scripts)) return existing
        // A scene made from other materials or another add-on keeps its number: this room gets a new one.
        if (newest === undefined || existing) version = addVersion(game, name, files, placement).version
        return version ?? nextRoomVersion(game, name)
      })
      return { ok: true, scene, version: scene.version, versions: roomVersions(game, name, room.settings) }
    })
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

/** `pick` can ask whether a scene still shows the room, and answers with the folder number to write or a scene to reuse as it is. */
function writeRoomScene(game: string, name: string, files: RoomFiles, room: RoomSnapshot, revision: string, scripts: string,
  pick: (shows: (scene: RoomScene) => boolean) => number | RoomScene): RoomScene {
      if (duplicateExitCells(room.placement.exits).length) throw new Error(duplicateExitMessage)
      const { passCheck, terrainEdits, terrainMigratedFrom, terrainMigrationCount, unusedTilesets, unusedWallSets, nextOrder, propPassageMigrated, resizeChanges, doodleApplied, terrainReviewSettings, designBackground, ...map } = room.placement
      const usedWalls = usedWallNames(map.walls)
      if (map.version === 3) usedWalls.add(map.heightFaces)
      const heightProblem = roomHeightProblem(map, roomFootprints(room.props), room.wallSets)
      if (heightProblem) throw new Error(heightProblem)
      const missingWalls = [...usedWalls].filter((name) => !Object.hasOwn(room.wallSets, name))
      if (missingWalls.length) throw new Error(`벽 세트 ${missingWalls.join(', ')}의 그림을 읽을 수 없습니다.`)
      for (const name of roomPropNames(map)) {
        if (!room.props[name]?.folder) throw new Error(`${name} 소품을 먼저 게임에 넣으세요.`)
      }
      const actorAssets = roomActorAssets(map, room.actors)
      const itemAssets = roomItemAssets(map, room.items)
      const assets = 'res://' + relative(game, dirname(registeredDirectory(game, name)))
      const sets = map.tilesets.flatMap(({ name, upper, lower }) => room.tiles[name] ? [{ ...room.tiles[name], name, upper, lower }] : [])
      const original = registeredRoomGround(room.settings, room.placement, room.originalGround)
      const ground = original ?? renderRoomGround(room.settings, map, sets, undefined, room.materials).image
      const motion = original ? null : roomGroundMotion(room.settings, map,
        map.tilesets.flatMap(({ name, upper, lower }) => room.tiles[name] ? [{ ...room.tiles[name], upper, lower, name }] : []), room.materials, ground)
      const stillGround = bakedGround(ground)
      const loader = readFileSync(join(scripts, 'map.gd'))
      const loaderText = loader.toString('utf8')
      if (map.pictures?.length && !supportsRoomPictures(loaderText)) throw new Error(pictureLoaderOldMessage)
      checkWallLoader(room, loaderText)
      const pictures = (map.pictures ?? []).map(({ file, id }) => {
        const bytes = registrationBytes(game, files.sourcePicture(file))
        if (!bytes || sha256(bytes) !== room.pictures?.[id]?.hash) throw new Error(`방 그림을 읽을 수 없습니다: ${file}`)
        return { file, bytes }
      })
      const outsideSupport = supportsOutsideFloor(loaderText)
      const outsideCopies = map.view === 'quarter' && outsideSupport && !room.outsideFloor
      const shown = [roomLoaderApi(loaderText), original, outsideSupport && room.outsideFloor] as const
      const content = roomSceneContent(room, ...shown)
      const { folder, versions } = sceneVersions(game, name)
      const picked = pick((scene) => sceneShowsRoom(room, scene, ...shown))
      if (typeof picked !== 'number') return picked
      const version = picked
      const path = join('generated/rooms', name, String(version), 'room.tscn')
      const output = resolveInside(game, dirname(path))
      mkdirSync(folder, { recursive: true })
      const temp = join(folder, `.scene-${randomUUID()}`)
      mkdirSync(temp)
      try {
        writePng(join(temp, 'map-ground.png'), ground)
        if (motion) writeFileSync(join(temp, MAP_GROUND_MOTION), groundMotionPng(motion.image))
        writePictureCopies(temp, pictures)
        writeJsonAtomic(join(temp, 'map.json'), { ...map, roomId: name, ground: motion ? { ...stillGround, motion: motion.motion } : stillGround, actorAssets, itemAssets, assetRoot: assets, sourceRevision: revision, sourceContent: content })
        writeFileSync(join(temp, 'map.gd'), loader)
        for (const file of previewScripts) {
          if (file !== 'map.gd') writeFileSync(join(temp, file), readFileSync(join(scripts, file)))
        }
        writeFileSync(join(temp, 'room.tscn'), `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://${dirname(path)}/room_preview.gd" id="1"]

[node name="RoomPreview" type="Node2D"]
; Set Game Content to a separate scene for world nodes inside the game SubViewport.
script = ExtResource("1")
${outsideCopies ? 'outside_floor_copies = true\n' : ''}`)
        writeFileSync(join(temp, sceneFingerprintFile), sceneFingerprint(temp), { flag: 'wx' })
        if (revision !== files.revision() || existsSync(output)) throw new Error(conflict)
        renameSync(temp, output)
      } finally { rmSync(temp, { recursive: true, force: true }) }
      pruneRoomScenes(game, name, folder, versions.filter((entry) => entry !== version))
      return { path, version, revision, content }
}
