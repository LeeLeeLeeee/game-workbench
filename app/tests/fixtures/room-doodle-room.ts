import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { OUTPUT_CONTRACT_VERSION, REGISTRATION_MARKER } from '../../src/main/assets/registrationOutput'
import { registrationRecordPath, type RegistrationV2 } from '../../src/main/assets/registrationState'
import { sha256, sha256File, writeJsonAtomic } from '../../src/main/infra/jsonStore'
import { roomDoodleJson } from '../../src/main/maker/roomDoodle'
import { openRoom } from '../../src/main/maker/roomEditor'
import type { ManifestFile, MapSpecFile, StatusFile } from '../../src/shared/maker/files'
import { mapCanvas, writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import { emptyRoom } from '../../src/shared/maker/room'
import { roomDoodleAttachmentPaths, roomDoodleRevisionPath, type RoomDoodleRevision } from '../../src/shared/maker/roomDoodle'
import { MAP_STEPS } from '../../src/shared/maker/steps'
import { legacyRoom, placementPath, registeredRoomPath } from './rooms'

export const sentDoodleRoom = 'doodle_room'

export function createRoomWithSentDoodle(game: string, view: RoomDoodleRevision['view']) {
  const name = sentDoodleRoom
  const installed = registeredRoomPath(game, name)
  mkdirSync(installed)
  const installedMap = join(installed, 'map.json')
  const source: MapOutput = JSON.parse(readFileSync(join(registeredRoomPath(game, legacyRoom), 'map.json'), 'utf8'))
  const terrain = { id: 'color:#5b7159', name: '풀밭', color: '#5b7159', pass: 'walk' as const }
  const placement = emptyRoom({ ...writeMapOutput(source, {}), view, tileSize: 16, tilesets: [], terrains: [terrain] }, [32, 16])
  writeJsonAtomic(installedMap, placement)
  const [width, height] = mapCanvas(placement)
  const preview = join(installed, 'map-preview.png')
  writeFileSync(preview, PNG.sync.write(new PNG({ width, height })))
  cpSync(preview, join(installed, 'map-ground.png'))
  writeJsonAtomic(join(installed, 'asset.json'), { version: 1, kind: 'map', displayName: name,
    motions: { 'map-preview': { frameWidth: width, frameHeight: height, frameCount: 1 } } })
  openRoom(game, name)
  writeJsonAtomic(placementPath(game, name), { ...placement, terrainEdits: [] })

  const maker = join(game, 'art/make', name)
  const exported = ['map.json', 'map-preview.png', 'map-ground.png']
  for (const file of exported) cpSync(join(installed, file), join(maker, file))
  const specFile = join(maker, 'spec.json')
  const spec: MapSpecFile = JSON.parse(readFileSync(specFile, 'utf8'))
  const onlyInDoodle = { id: 'color:#5b6499', color: '#5b6499', name: '옛 보라색' }
  const doodle: RoomDoodleRevision = {
    version: 1, revision: 1, view, tileSize: 16, size: [32, 16], tilesets: [], terrains: [onlyInDoodle, terrain],
    cells: [{ x: 1, y: 0, key: 'structure:wall' }, { x: 30, y: 15, key: 'structure:hole' },
      { x: 31, y: 0, key: 'structure:entrance' }, { x: 0, y: 15, key: onlyInDoodle.id }, { x: 1, y: 15, key: terrain.id }],
    meanings: { 'structure:wall': '오른쪽으로 못 지나감', [onlyInDoodle.id]: '희미한 빛' }
  }
  const draftFile = join(maker, roomDoodleRevisionPath(2))
  writeJsonAtomic(draftFile, { ...doodle, revision: 2, cells: [{ x: 10, y: 10, key: 'structure:wall' }] })
  writeJsonAtomic(specFile, { ...spec, roomDoodle: { revision: 2, sha256: sha256File(draftFile) } })

  const bytes = roomDoodleJson(doodle)
  const ref = { revision: doodle.revision, sha256: sha256(bytes) }
  const paths = roomDoodleAttachmentPaths(ref)
  const snapshotFile = join(maker, paths.path)
  const layoutFile = join(maker, paths.layoutPath)
  mkdirSync(dirname(snapshotFile), { recursive: true })
  writeFileSync(snapshotFile, bytes)
  cpSync(preview, layoutFile)
  const manifestFile = join(maker, 'requests', 'manifest.json')
  const old: ManifestFile = JSON.parse(readFileSync(manifestFile, 'utf8'))
  writeJsonAtomic(manifestFile, { ...old, specSha256: sha256File(specFile), steps: MAP_STEPS.map(({ id, gate }) =>
    ({ id, gate: gate !== null, file: `requests/${id}.md`, outDir: id })),
    roomDoodle: { ...ref, ...paths, layoutSha256: sha256File(layoutFile) } })
  const statusFile = join(maker, 'status.json')
  const status: StatusFile = JSON.parse(readFileSync(statusFile, 'utf8'))
  writeJsonAtomic(statusFile, { ...status, manifestSha256: sha256File(manifestFile), steps: {
    '01-design': { ...status.steps['05-map'], outputs: [] },
    '02-pixel': { ...status.steps['05-map'], outputs: [] },
    ...status.steps,
    '05-map': { ...status.steps['05-map'], outputs: exported.map((file) => ({ file, label: file })) }
  } })
  const ids = { sourceId: randomUUID(), registrationId: randomUUID() }
  const at = new Date().toISOString()
  writeJsonAtomic(join(installed, REGISTRATION_MARKER), { version: 1, ...ids })
  writeJsonAtomic(registrationRecordPath(maker), {
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, ...ids, asset: name, kind: 'map',
    dir: 'assets/characters/' + name, at, updatedAt: at, revision: 1, transactionId: randomUUID(), assetJsonFields: [],
    files: Object.fromEntries(exported.map(file => [file, { sha256: sha256File(join(installed, file)),
      role: 'output', writer: 'make', source: file, origin: 'installed', state: 'active' } as const]))
  } satisfies RegistrationV2)
  return { maker, doodle, snapshotFile, layoutFile, manifestFile, statusFile, draftFile, installedMap,
    workFile: placementPath(game, name) }
}
