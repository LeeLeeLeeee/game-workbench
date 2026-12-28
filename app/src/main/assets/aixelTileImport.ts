import { TERRAIN_DETAIL_PNG } from '../../shared/maker/terrainDetail'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { aixelRoomImportApproval } from '../maker/roomEditor'
import { tileMotionKeepNotice, type AixelFileCompare, type AixelImportApply, type AixelImportChoice, type AixelImportPlan } from '../../shared/aixelImport'
import { isTilesetMotionPath, readTilesetMotion } from '../../shared/maker/tileset'
import { readBoxWallOutput, readQuarterBoxWallOutput, wallFormat } from '../../shared/maker/wall'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { aixelAssetName, type AixelBundle } from './aixelBundle'
import { comparison, comparePixels, existingPaths, picture, picturePath, type AixelInstallResult } from './aixelFiles'
import { aixelMaker, readInstalledAixel } from './aixelInstalled'
import { fileHash, readAixelLayout } from './aixelMerge'
import { type AixelTileKind, tileBundleDetailPng, checkTileFiles, readAixelMaterials, tileMetadata, tilePicture } from './aixelTileBundle'
import { registeredDirectoryForWrite } from './registeredDirectory'
import { hasTilesetVariants, OUTPUT_CONTRACT_VERSION, registrationBytes, registrationPath, TILESET_VARIANTS } from './registrationOutput'
import { REGISTRATION_MARKER, registrationRecordPath, type RegistrationV2 } from './registrationState'
import { executeRegistration, registrationJsonBytes, type RegistrationCheckpoint, type RegistrationWrite } from './registrationTransaction'

type TileBundle = Extract<AixelBundle, { kind: AixelTileKind }>
const settingsPath = '.workbench/settings.json'
const lowWall = 'walls-low.png'
const highWall = 'walls.png'
const wallSpec = 'wall.json'
const wallShade = 'shade.png'
const choiceId = (path: string) => 'file:' + path
const agedEditors = new Set(['tiles.aseprite', 'walls.aseprite'])

export function buildTilePlan(folder: string, game: string, bundle: TileBundle) {
  const { source, kind } = bundle
  if (!registrationPath(game, 'project.godot').stat?.isFile()) throw new Error('Godot 게임 폴더를 지정하세요.')
  const asset = aixelAssetName(source.assetId)
  const maker = aixelMaker(source.assetId)
  const previous = readInstalledAixel(game, asset, bundle)
  const dir = previous?.dir ?? relative(game, registeredDirectoryForWrite(game, asset)).split(sep).join('/')
  if (!previous && registrationPath(game, dir).stat) throw new Error('같은 ID의 등록 에셋이 이미 있습니다. ' + dir)
  const gameAsset = basename(dir)
  const reads = new Map<string, Buffer | null>()
  function read(path: string) {
    if (!reads.has(path)) reads.set(path, registrationBytes(game, path))
    return reads.get(path) ?? null
  }
  const readAsset = (path: string) => read(dir + '/' + path)
  const settingsHash = fileHash(read(settingsPath))
  const current = previous ? readAixelLayout(readAsset('asset.json')) : undefined
  if (current && current.kind !== kind) throw new Error('게임 asset.json과 묶음의 종류가 다릅니다.')
  if (previous) readAsset(REGISTRATION_MARKER)

  const choices: AixelImportChoice[] = []
  const files: AixelFileCompare[] = []
  const paths = new Set([...bundle.inputs.keys(), ...previous?.installed.keys() ?? []])
  paths.delete(REGISTRATION_MARKER)
  paths.delete('asset.json')
  const rows = new Map<string, AixelFileCompare>()
  const metadata = kind + '.json'
  let installedMetadata: unknown
  if (previous) {
    const installedBytes = readAsset(metadata)
    try { installedMetadata = tileMetadata(installedBytes, metadata) }
    catch { /* An update can replace unreadable metadata. */ }
  }
  const incomingMetadata = tileMetadata(bundle.inputs.get(metadata), metadata)
  const smooth = (meta: unknown) => isRecord(meta) && meta.display === 'smooth'
  const format = kind === 'wall' && wallFormat(installedMetadata)
  if (format && format !== wallFormat(incomingMetadata)) {
    throw new Error('기존 벽 세트와 형식이 다릅니다. aixel에서 다른 이름의 새 벽 세트로 만들어 보내세요.')
  }
  const oldMaterials = isRecord(previous?.marker) ? readAixelMaterials(previous.marker.materials) : null
  const installedMaterials = readAixelMaterials(previous?.oldMaterials) ?? oldMaterials
  const previousMaterials = readAixelMaterials(previous?.oldBundleMaterials) ?? installedMaterials
  const materialHash = (hash: string | null, ref: typeof oldMaterials) => hash && JSON.stringify([hash, ref])
  if (!previous?.same) {
    for (const path of paths) {
      const base = previous?.installed.get(path) ?? null
      const local = readAsset(path)
      const gameHash = fileHash(local)
      const bundleHash = bundle.hashes[path] ?? null
      const old = previous?.oldBundle?.get(path) ?? null
      // The registered material IDs are part of the tileset metadata even when the JSON bytes match.
      const state = path === metadata && kind === 'tileset'
        ? comparison(materialHash(base, installedMaterials), materialHash(gameHash, oldMaterials),
          materialHash(bundleHash, bundle.materials), materialHash(old, previousMaterials))
        : comparison(base, gameHash, bundleHash, old)
      const shown = path.endsWith('.png') && !isTilesetMotionPath(path)
      const basis = shown && base ? picturePath(maker, base) : null
      const pictures = shown ? {
        base: basis ? picture(read(basis), join(game, basis), 1, smooth(installedMetadata)) : null,
        game: picture(local, join(game, dir, path), 1, smooth(installedMetadata)),
        bundle: picture(bundle.inputs.get(path), join(folder, path), 1, smooth(incomingMetadata))
      } : null
      const images = pictures && { base: pictures.base?.ref ?? null, game: pictures.game?.ref ?? null, bundle: pictures.bundle?.ref ?? null }
      const pixels = pictures && comparePixels(pictures.base, pictures.game, pictures.bundle)
      rows.set(path, { path, state, base, game: gameHash, bundle: bundleHash, motion: null, images, pixels })
    }
  }
  const variant = rows.get(TILESET_VARIANTS)
  const metaState = rows.get(metadata)?.state
  const previouslyKept = previous?.oldBundle && !previous.oldBundle.has(TILESET_VARIANTS) &&
    (metaState === 'bundle-changed' || metaState === 'both-changed')
  const removedEditedVariant = variant?.state === 'bundle-removed' && variant.game !== null &&
    (variant.game !== variant.base || previouslyKept)
  const decoration = rows.get(TERRAIN_DETAIL_PNG)
  const removedEditedDecoration = decoration?.state === 'bundle-removed' && decoration.game !== null &&
    (decoration.game !== decoration.base || previous?.oldBundle && !previous.oldBundle.has(TERRAIN_DETAIL_PNG) &&
      (metaState === 'bundle-changed' || metaState === 'both-changed'))
  const shade = rows.get(wallShade)
  const removedEditedShade = shade?.state === 'bundle-removed' && shade.game !== null &&
    (shade.game !== shade.base || previous?.oldBundle && !previous.oldBundle.has(wallShade) &&
      (metaState === 'bundle-changed' || metaState === 'both-changed'))
  const changedInGame = (row: AixelFileCompare) => row.state === 'game-changed' || row.state === 'both-changed'
  // First cuts and motion/ strips of a moving tileset are never mixed across versions.
  const motionTileset = kind === 'tileset' && [...rows.keys()].some(isTilesetMotionPath)
  const editedRows = motionTileset && previous ? [...rows.values()].filter(row => row.game !== row.base) : []
  const meta = rows.get(metadata)
  const deleted = [...rows.values()].filter(row => row.game !== null && row.bundle === null)
  const tileMotion = {
    metadataChanged: meta?.game !== meta?.bundle || JSON.stringify(oldMaterials) !== JSON.stringify(bundle.materials),
    deletedMotionFiles: deleted.filter(row => isTilesetMotionPath(row.path)).length,
    deletesVariants: deleted.some(row => row.path === TILESET_VARIANTS),
    picturesEdited: editedRows.some(row => ['tiles.png', 'lower.png', TILESET_VARIANTS].includes(row.path)),
    bundleMoves: !!readTilesetMotion(incomingMetadata) }
  // A changed or unreadable box grid cannot be mixed with the new spec.
  const boxRows = [rows.get(highWall), rows.get(wallSpec), shade].filter(row => row !== undefined)
  const readBox = format === 'quarter-box' ? readQuarterBoxWallOutput : readBoxWallOutput
  const oldBox = readBox(installedMetadata)
  const newBox = readBox(incomingMetadata)
  const wallSet = (format === 'top-box' || format === 'quarter-box') && newBox &&
    (!oldBox || oldBox.tileSize !== newBox.tileSize || oldBox.variants !== newBox.variants) &&
    boxRows.some(row => row.game !== null && row.game !== row.base)
  if (wallSet) {
    const picture = rows.get(highWall)
    let keepGameDisabledReason: string | undefined
    const local = new Map(boxRows.flatMap(row => {
      const bytes = readAsset(row.path)
      return bytes ? [[row.path, bytes] as const] : []
    }))
    try { checkTileFiles('wall', local, null) }
    catch (error) {
      keepGameDisabledReason = error instanceof Error ? error.message : String(error)
    }
    choices.push({ kind: 'file', id: choiceId(highWall), path: highWall, motion: null, pixels: picture?.pixels ?? null,
      related: boxRows.filter(row => row.path !== highWall).map(row => row.path), wallSet: true,
      ...(keepGameDisabledReason && { keepGameDisabledReason }) })
  }
  if (editedRows.length) {
    const first = rows.get('tiles.png')
    choices.push({ kind: 'file', id: choiceId('tiles.png'), path: 'tiles.png', motion: null, pixels: first?.pixels ?? null,
      related: [...rows.keys()].filter(path => path !== 'tiles.png').sort(), tileMotion })
  }
  for (const row of rows.values()) {
    files.push(row)
    if (motionTileset || wallSet || row.path === lowWall) continue
    const pair = row.path === highWall ? rows.get(lowWall) : undefined
    if (!changedInGame(row) && !(pair && changedInGame(pair)) &&
        !(removedEditedDecoration && (row.path === TERRAIN_DETAIL_PNG || row.path === metadata)) &&
        !(removedEditedVariant && (row.path === TILESET_VARIANTS || row.path === metadata)) &&
        !(removedEditedShade && (row.path === wallShade || row.path === metadata))) continue
    const missing = row.game === null || pair?.game === null
    choices.push({ kind: 'file', id: choiceId(row.path), path: row.path, motion: null, pixels: row.pixels,
      ...(pair ? { related: [pair.path] } : {}),
      ...(missing ? { keepGameDisabledReason: '게임에 필요한 파일이 없습니다.' } : {}) })
  }
  const notes: string[] = []
  if (previous) {
    const extra = existingPaths(registrationPath(game, dir).path).filter(path =>
      path !== 'asset.json' && !paths.has(path) && path !== REGISTRATION_MARKER)
    if (extra.some(path => agedEditors.has(path))) notes.push('예전 편집본은 남기고 쓰지 않습니다.')
    if (!previous.same) {
      for (const path of extra) {
        files.push({ path, state: 'game-owned', base: null, game: fileHash(readAsset(path)), bundle: null, motion: null, images: null, pixels: null })
      }
    }
  }
  const displayName = typeof current?.displayName === 'string' && current.displayName.trim() ? current.displayName : bundle.name
  const primary = tilePicture(kind)
  const plan = {
    status: previous?.same ? 'same' : previous ? 'update' : 'first-install',
    why: null, source, name: bundle.name, kind, bundle: folder, exportedAt: bundle.exportedAt,
    installed: previous ? { asset: gameAsset, dir, exportVersion: previous.version, displayName,
      importedAt: previous.record.updatedAt, base: 'import' } : null,
    bundleSummary: { base: picture(bundle.inputs.get(primary), join(folder, primary), 1, smooth(incomingMetadata))?.ref ?? null,
      motions: [], colors: bundle.palette?.colors.length ?? 0, detail: bundle.detail },
    files, motions: [], choices, notes, gameKeeps: null, suggested: null
  } satisfies Omit<AixelImportPlan, 'planHash'>
  const checks = [...(previous?.checks ?? []), ...[...reads].map(([path, bytes]) => ({ path, hash: fileHash(bytes) }))]
    .sort((a, b) => a.path.localeCompare(b.path))
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, manifest: fileHash(registrationBytes(folder, 'export.json')), checks, plan }))
  return { plan: { ...plan, planHash }, previous, bundle, asset, gameAsset, maker, dir, checks, settingsHash,
    read, readAsset, current, displayName, rows, metadata, installedMetadata, oldMaterials, motionTileset, tileMotion, wallSet }
}

export function persistTileKind(game: string, context: ReturnType<typeof buildTilePlan>, answers: AixelImportApply['answers'],
  checkpoint?: (point: RegistrationCheckpoint) => void, roomApproval?: string): AixelInstallResult {
  const { plan, previous, bundle, asset, gameAsset, maker, dir, current, displayName, rows, metadata, oldMaterials } = context
  const { source, kind } = bundle
  const changed = (row: AixelFileCompare | undefined) => row?.state === 'bundle-added' || row?.state === 'bundle-changed'
  function take(path: string) {
    const key = path === lowWall ? highWall : path
    const answer = answers[choiceId(key)]?.pick
    if (answer) return answer === 'take-bundle'
    return changed(rows.get(key)) || key === highWall && changed(rows.get(lowWall))
  }
  if (context.motionTileset && previous && answers[choiceId('tiles.png')] && answers[choiceId('tiles.png')].pick !== 'take-bundle') {
    return { status: 'kept-installed', dir, asset: gameAsset, from: previous.version, to: previous.version,
      received: [], kept: [tileMotionKeepNotice(context.tileMotion.picturesEdited, context.tileMotion.bundleMoves)] }
  }
  if (context.wallSet && previous && answers[choiceId(highWall)]?.pick === 'keep-game') {
    return { status: 'kept-installed', dir, asset: gameAsset, from: previous.version, to: previous.version,
      received: [], kept: ['게임의 벽 규격과 손수정 그림을 유지했습니다.'] }
  }
  const takeMeta = context.motionTileset || context.wallSet || take(metadata)
  const materials = takeMeta ? bundle.materials : oldMaterials
  const selected = new Map<string, Buffer>()
  const received: string[] = []
  const kept: string[] = []
  const chosenMeta = takeMeta ? bundle.inputs.get(metadata) : context.readAsset(metadata)
  const wantsVariants = kind === 'tileset' && hasTilesetVariants(tileMetadata(chosenMeta, metadata))
  const wantsDecoration = kind === 'tileset' && tileBundleDetailPng(tileMetadata(chosenMeta, metadata))
  const wallMeta = kind === 'wall' ? tileMetadata(chosenMeta, metadata) : null
  const wantsShade = isRecord(wallMeta) && wallMeta.shade !== undefined
  const removed: string[] = []
  for (const row of rows.values()) {
    const { path } = row
    const answer = answers[choiceId(path)]?.pick
    const optionalRemoved = (path === TILESET_VARIANTS || path === TERRAIN_DETAIL_PNG || path === wallShade || context.motionTileset) && !row.bundle
    const wantsFile = path === wallShade ? wantsShade : path === TERRAIN_DETAIL_PNG ? wantsDecoration : wantsVariants
    const useBundle = context.motionTileset || context.wallSet || (optionalRemoved ? answer === 'take-bundle' || !wantsFile && answer !== 'keep-game' : take(path))
    const bytes = useBundle ? bundle.inputs.get(path) : context.readAsset(path)
    if (bytes) selected.set(path, bytes)
    if (useBundle && row.game !== row.bundle) received.push(path)
    if (useBundle && optionalRemoved && row.game !== null) removed.push(path)
    if (!useBundle && row.game !== row.bundle && row.game !== null) kept.push(path)
  }
  let output: ReturnType<typeof checkTileFiles>
  try {
    output = checkTileFiles(kind, selected, materials)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const incoming = received.filter((path) => selected.has(path))
    throw new Error([
      reason,
      `게임에서 지킨 파일은 ${kept.join(', ') || '없음'}, 새로 받을 파일은 ${incoming.join(', ') || '없음'}입니다.`,
      ...(removed.length ? [`지우기로 한 파일은 ${removed.join(', ')}입니다.`] : []),
      '관련 파일을 같이 지키거나 같이 바꿔 주세요.'
    ].join(' '))
  }

  if (previous) {
    const pending = aixelRoomImportApproval(game, { asset: gameAsset, kind },
      { installed: context.installedMetadata, incoming: tileMetadata(selected.get(metadata), metadata) }, plan.planHash, roomApproval)
    if (pending) return pending
  }

  const writes = new Map<string, RegistrationWrite>()
  const files: RegistrationV2['files'] = {}
  function add(path: string, data: Buffer | null, gamePath?: true) {
    const before = fileHash(gamePath ? context.read(path) : context.readAsset(path))
    writes.set(gamePath ? path : dir + '/' + path, { path, before, bytes: data, gamePath })
  }
  for (const [path, bytes] of selected) {
    add(path, bytes)
    const hash = sha256(bytes)
    files[path] = { sha256: hash, role: 'output', writer: 'make', source: path, origin: 'installed', state: 'active' }
    if (!path.endsWith('.png') || isTilesetMotionPath(path)) continue
    const basis = picturePath(maker, hash)
    const existing = context.read(basis)
    if (existing && fileHash(existing) !== hash) throw new Error('지난 설치 그림의 사본이 바뀌었습니다. ' + basis)
    if (!existing) add(basis, bytes, true)
  }
  for (const path of removed) add(path, null)
  const motions = { ...current?.motions }
  if (rows.has(TILESET_VARIANTS) && !wantsVariants) delete motions.variants
  if (removed.includes(wallShade)) delete motions.shade
  for (const [motion, geometry] of Object.entries(output.motions)) motions[motion] = { ...motions[motion], ...geometry }
  const layout: Record<string, unknown> = { ...current, version: 1, kind, displayName, motions }
  const paletteFile = isRecord(current?.palette) && typeof current.palette.file === 'string' ? current.palette.file : null
  if (bundle.palette) layout.palette = { ...bundle.palette, file: paletteFile }
  else if (paletteFile === null) delete layout.palette
  add('asset.json', registrationJsonBytes(layout))
  if (plan.files.some(file => file.state === 'game-owned')) kept.push('게임 전용 파일')

  const at = new Date().toISOString()
  const registrationId = previous?.record.registrationId ?? randomUUID()
  const sourceId = previous?.record.sourceId ?? source.assetId
  const transactionId = randomUUID()
  const preservedBackups = [...previous?.record.preservedBackups ?? []]
  if (context.wallSet) {
    [...writes.values()].forEach((write, index) => {
      const row = rows.get(write.path)
      if (!write.gamePath && row?.game && row.game !== row.bundle) {
        preservedBackups.push({ path: row.path, transactionId, index })
      }
    })
  }
  const markerFiles = Object.fromEntries([...writes.values()].filter(write => !write.gamePath && write.bytes !== null)
    .map(write => [write.path, fileHash(write.bytes)]))
  const record = {
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset, kind, dir, registrationId, sourceId, source,
    at: previous?.record.at ?? at, updatedAt: at, revision: (previous?.record.revision ?? 0) + 1,
    transactionId, bundleHash: bundle.hash, files, assetJsonFields: [],
    ...(preservedBackups.length && { preservedBackups }),
    ...(materials ? { aixelMaterials: materials, aixelBundleMaterials: bundle.materials } : {}),
    aixelBundleFiles: bundle.hashes,
    aixelTransactionFiles: Object.fromEntries([...writes.values()].filter(write => write.gamePath).map(write => [write.path, fileHash(write.bytes)])),
    aixelDeletedFiles: Object.fromEntries(removed.map(path => [path, rows.get(path)!.game]))
  } satisfies RegistrationV2 & Record<string, unknown>
  add(REGISTRATION_MARKER, registrationJsonBytes({ version: 1, sourceId, registrationId, source, kind,
    profile: bundle.profile, rig: bundle.rig, ...(materials ? { materials } : {}), ...(output.lowerEmpty && { lowerEmpty: true }), files: markerFiles }))
  const previousHash = context.checks.find(check => check.path === registrationRecordPath(maker))?.hash ?? null
  mkdirSync(registrationPath(game, maker).path, { recursive: true })
  const { picturesChanged } = executeRegistration(game, { maker, record, previousHash, destination: previous ? 'existing' : 'absent', settingsHash: context.settingsHash,
    statusHash: null, makerLayoutHash: null, checks: context.checks.filter(check => !writes.has(check.path)), writes: [...writes.values()] }, checkpoint)
  return { status: previous ? 'updated' : 'installed', dir, asset: gameAsset, from: previous?.version ?? null,
    to: source.exportVersion, received, kept: [...new Set([...plan.notes, ...kept])], picturesChanged }
}
