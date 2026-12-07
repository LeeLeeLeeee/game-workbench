import { randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { parseAixelRig } from './aixelMetadata'
import { parseMotionLayout, parseProductionPalette } from './layout'
import { registeredDirectoryForWrite } from './registeredDirectory'
import { OUTPUT_CONTRACT_VERSION, readImage, registrationBytes, registrationHash, registrationJson, registrationPath } from './registrationOutput'
import {
  matchingMarker, parseV2, pendingRegistration, REGISTRATION_MARKER, registrationRecordPath, registrationSiblings,
  registrationWorkPath, validHash, type RegistrationV2
} from './registrationState'
import {
  executeRegistration, recoverRegistration, registrationJsonBytes, withRegistrationLock, type RegistrationCheckpoint
} from './registrationTransaction'

const baseMotion = '기준그림'
const basePng = `${baseMotion}.png`
const settingsPath = '.workbench/settings.json'
const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const edition = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

function readBundle(folder: string) {
  const manifest = registrationJson(folder, 'export.json')
  if (!isRecord(manifest) || manifest.version !== 1 || manifest.kind !== 'character' ||
      !nonempty(manifest.libraryId) || !uuid(manifest.assetId) || !edition(manifest.exportVersion) || !nonempty(manifest.name)) {
    throw new Error('export.json에서 v1 캐릭터 묶음의 출처와 이름을 확인하세요.')
  }
  const motion = isRecord(manifest.motions) && Object.keys(manifest.motions).length === 1 && manifest.motions[baseMotion]
  if (!isRecord(motion) || !uuid(motion.motionId)) throw new Error('export.json에 기준 그림의 motionId가 필요합니다.')
  const rig = parseAixelRig(manifest.rig)
  if (!rig) throw new Error('export.json의 리그 요약을 확인하세요.')
  const profile = manifest.profile
  if (profile !== null && (!isRecord(profile) || !nonempty(profile.gameId) || !edition(profile.version))) {
    throw new Error('export.json의 게임 프로필 ID와 판을 확인하세요.')
  }
  const files = manifest.files
  if (!isRecord(files) || Object.keys(files).length !== 2 || !validHash(files['asset.json']) || !validHash(files[basePng])) {
    throw new Error('export.json에 asset.json과 기준그림.png의 SHA-256이 필요합니다.')
  }
  const layout = registrationBytes(folder, 'asset.json')
  const png = registrationBytes(folder, basePng)
  if (!layout || sha256(layout) !== files['asset.json']) throw new Error('asset.json의 SHA-256이 묶음과 다릅니다.')
  if (!png || sha256(png) !== files[basePng]) throw new Error('기준그림.png의 SHA-256이 묶음과 다릅니다.')

  const raw: unknown = JSON.parse(layout.toString('utf8'))
  if (!isRecord(raw) || raw.version !== 1 || raw.kind !== 'character' || !isRecord(raw.motions) ||
      Object.keys(raw.motions).length !== 1 || !Object.hasOwn(raw.motions, baseMotion)) {
    throw new Error('asset.json은 기준 그림 한 동작이 있는 v1 캐릭터여야 합니다.')
  }
  const { frameWidth, frameHeight, frameCount, durations, loop, hand, frameIntents } = parseMotionLayout(baseMotion, raw.motions[baseMotion])
  const { width, height } = readImage(png, basePng)
  if (frameCount !== 1 || frameWidth !== width || frameHeight !== height) {
    throw new Error('asset.json의 기준 그림 프레임 수와 크기가 PNG 한 장과 일치해야 합니다.')
  }
  const palette = parseProductionPalette(raw.palette)
  if (raw.palette !== undefined && !palette) throw new Error('asset.json의 제작 팔레트를 확인하세요.')

  const source = { type: 'asset-tool', libraryId: manifest.libraryId, assetId: manifest.assetId, exportVersion: manifest.exportVersion } as const
  const motions = { [baseMotion]: { motionId: motion.motionId } }
  const profileRef = profile === null ? null : { gameId: profile.gameId, version: profile.version }
  const bundleHash = sha256(JSON.stringify({ source, name: manifest.name, motions, rig, profile: profileRef,
    files: { 'asset.json': files['asset.json'], [basePng]: files[basePng] } }))
  const assetJson = registrationJsonBytes({ version: 1, kind: 'character', displayName: manifest.name.trim(), palette,
    motions: { [baseMotion]: { frameWidth, frameHeight, frameCount, durations, loop, hand, frameIntents } } })
  return { source, motions, rig, profile: profileRef, bundleHash, assetJson, png, pngHash: files[basePng] }
}

export function importAixelBundle(folder: string, gameFolder: string, checkpoint?: (point: RegistrationCheckpoint) => void) {
  const bundle = readBundle(folder)
  const game = realpathSync(gameFolder)
  if (!registrationPath(game, 'project.godot').stat?.isFile()) throw new Error('Godot 게임 폴더를 지정하세요.')
  const { source, bundleHash, rig, motions, profile, assetJson, png, pngHash } = bundle
  // Keep all 128 UUID bits within the 32-character limit for a room's asset names.
  const asset = `aixel_${BigInt(`0x${source.assetId.replaceAll('-', '')}`).toString(32).padStart(26, '0')}`
  const maker = `.workbench/aixel-imports/${source.assetId}`
  const pending = pendingRegistration(game, maker)
  if (pending) recoverRegistration(game, maker, asset, pending)

  return withRegistrationLock(game, undefined, undefined, () => {
    if (pendingRegistration(game, maker)) throw new Error('중단된 가져오기를 복원하려면 명령을 다시 실행하세요.')
    const previous = registrationJson(game, registrationRecordPath(maker))
    if (isRecord(previous)) {
      const record = parseV2(previous, maker, asset)
      const from = previous.source
      if (!isRecord(from) || from.type !== source.type || from.libraryId !== source.libraryId || from.assetId !== source.assetId) {
        throw new Error(`같은 에셋 ID를 다른 출처에서 이미 등록했습니다: ${source.assetId}`)
      }
      if (!edition(from.exportVersion)) throw new Error(`등록 기록의 판을 확인하세요: ${registrationRecordPath(maker)}`)
      if (from.exportVersion > source.exportVersion) throw new Error(`더 새 판(${from.exportVersion})이 이미 들어 있습니다.`)
      if (from.exportVersion === source.exportVersion && previous.bundleHash !== bundleHash) {
        throw new Error('같은 판에 다른 내용이 들어 있습니다.')
      }
      const marker = registrationJson(game, `${record.dir}/${REGISTRATION_MARKER}`)
      const dirs = registrationSiblings(game, record)
      if (matchingMarker(marker, record)) dirs.unshift(record.dir)
      if (dirs.length !== 1) throw new Error(`기존 등록 표식의 위치를 확인하세요: ${record.dir}`)
      const dir = dirs[0]
      if (from.exportVersion === source.exportVersion) return { status: 'already-installed' as const, dir }

      // Fast-forward only: every installed file must still be what the last import wrote, as its completed journal says.
      const lastJournal = `${registrationWorkPath(record.registrationId, record.transactionId)}/journal`
      const journal = registrationJson(game, lastJournal)
      const journalFiles = isRecord(journal) && journal.state === 'complete' && journal.maker === maker &&
        journal.nextHash === registrationHash(game, registrationRecordPath(maker)) && Array.isArray(journal.files)
        ? journal.files : undefined
      const installedHash = (file: string) => {
        const entry = journalFiles?.find(item => isRecord(item) && item.path === file)
        return isRecord(entry) && validHash(entry.after) ? entry.after : null
      }
      const installedFiles = ['asset.json', basePng, REGISTRATION_MARKER] as const
      if (installedFiles.some(file => installedHash(file) === null)) {
        throw new Error(`지난 설치 일지를 찾지 못해 게임에서 고친 파일이 있는지 확인할 수 없습니다: ${lastJournal}. ` +
          '새 판을 넣지 않았습니다. 합치기는 aixel 가져오기 화면(M3)에서 합니다.')
      }
      const current = Object.fromEntries(installedFiles.map(file => [file, registrationHash(game, `${dir}/${file}`)]))
      const changed = installedFiles.filter(file => current[file] !== installedHash(file))
      if (changed.length) {
        throw new Error(`게임에서 고친 파일이 있어 덮지 않습니다: ${changed.map(file => `${dir}/${file}`).join(', ')}. ` +
          '합치기는 aixel 가져오기 화면(M3)에서 합니다.')
      }
      const settingsHash = registrationHash(game, settingsPath)
      const updated = {
        ...record, dir, source, bundleHash, updatedAt: new Date().toISOString(), revision: record.revision + 1,
        transactionId: randomUUID(), files: { [basePng]: { ...record.files[basePng], sha256: pngHash } }
      } satisfies RegistrationV2 & { source: typeof source; bundleHash: string }
      const nextMarker = registrationJsonBytes({ version: 1, sourceId: record.sourceId, registrationId: record.registrationId,
        source, rig, motions, profile, files: { 'asset.json': sha256(assetJson), [basePng]: pngHash } })
      executeRegistration(game, { maker, record: updated, previousHash: registrationHash(game, registrationRecordPath(maker)),
        destination: 'existing', settingsHash, statusHash: null, makerLayoutHash: null,
        checks: [{ path: settingsPath, hash: settingsHash }], writes: [
          { path: 'asset.json', before: current['asset.json'], bytes: assetJson },
          { path: basePng, before: current[basePng], bytes: png },
          { path: REGISTRATION_MARKER, before: current[REGISTRATION_MARKER], bytes: nextMarker }
        ] }, checkpoint)
      return { status: 'updated' as const, dir, from: from.exportVersion, to: source.exportVersion }
    }
    if (previous !== undefined) throw new Error(`등록 기록을 확인하세요: ${registrationRecordPath(maker)}`)

    const settingsHash = registrationHash(game, settingsPath)
    const dir = relative(game, registeredDirectoryForWrite(game, asset)).split(sep).join('/')
    if (registrationPath(game, dir).stat) throw new Error(`같은 ID의 등록 에셋이 이미 있습니다: ${dir}`)
    mkdirSync(registrationPath(game, maker).path, { recursive: true })
    const registrationId = randomUUID()
    const sourceId = source.assetId
    const at = new Date().toISOString()
    const record = {
      version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset, kind: 'character', dir,
      at, updatedAt: at, revision: 1, transactionId: randomUUID(), sourceId, registrationId, source, bundleHash,
      files: { [basePng]: { sha256: pngHash, role: 'output', writer: 'make', source: basePng, origin: 'installed', state: 'active' } },
      assetJsonFields: []
    } satisfies RegistrationV2 & { source: typeof source; bundleHash: string }
    const marker = registrationJsonBytes({ version: 1, sourceId, registrationId, source, rig, motions, profile,
      files: { 'asset.json': sha256(assetJson), [basePng]: pngHash } })
    executeRegistration(game, { maker, record, previousHash: null, destination: 'absent', settingsHash,
      statusHash: null, makerLayoutHash: null, checks: [{ path: settingsPath, hash: settingsHash }], writes: [
        { path: 'asset.json', before: null, bytes: assetJson },
        { path: basePng, before: null, bytes: png },
        { path: REGISTRATION_MARKER, before: null, bytes: marker }
      ] }, checkpoint)
    return { status: 'installed' as const, dir }
  })
}
