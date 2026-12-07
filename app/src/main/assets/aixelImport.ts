import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import type {
  AixelFileCompare, AixelFileState, AixelGameValues, AixelImageRef, AixelImportAnswer, AixelImportApply,
  AixelImportChoice, AixelImportPlan, AixelImportResult, AixelMotionPair
} from '../../shared/aixelImport'
import { isAssetRole, isGameScale } from '../../shared/contracts/assets'
import { sha256 } from '../infra/jsonStore'
import { isRecord, readSettings } from '../workbench'
import { aixelAssetName, readAixelBundle } from './aixelBundle'
import { aixelMaker, aixelMakerAsset, readInstalledAixel, readMigratedAixel } from './aixelInstalled'
import {
  checkLocalHand, editHurtboxes, fileHash, frameMapping, handFitsMotion, lostHandFrames, lostHurtboxes, mergeProductionMotion, moveHand,
  readAixelLayout, renameReactionMotions, sameHand
} from './aixelMerge'
import { AIXEL_BASE_PNG as basePng, aixelRigPaths, aixelRigRole, readAixelRigSet } from './aixelRig'
import { lostSkillFrames, readAixelSkills } from './aixelSkills'
import { registeredDirectoryForWrite } from './registeredDirectory'
import {
  CHARACTER_RIG, OUTPUT_CONTRACT_VERSION, readImage, registrationBytes, registrationJson, registrationPath, safeRegistrationPath
} from './registrationOutput'
import {
  pendingRegistration, REGISTRATION_MARKER, registrationId, registrationJournalPaths, registrationRecordPath, type RegistrationV2
} from './registrationState'
import {
  executeRegistration, recoverRegistration, registrationJsonBytes, withRegistrationLock,
  type RegistrationCheckpoint, type RegistrationWrite
} from './registrationTransaction'

const settingsPath = '.workbench/settings.json'
const rigChoiceId = 'file:' + CHARACTER_RIG
const frameCount = (motion: Record<string, unknown> | undefined) =>
  typeof motion?.frameCount === 'number' && Number.isSafeInteger(motion.frameCount) && motion.frameCount > 0 ? motion.frameCount : null
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
const picturePath = (maker: string, hash: string) => maker + '/pictures/' + hash + '.png'
const failed = (why: string): AixelImportResult => ({ status: 'failed', why, unchanged: true })
const handFrameId = (motionId: string, frame: number) => 'hand-frame:' + motionId + ':' + frame

function existingPaths(root: string, prefix = ''): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    if (!safeRegistrationPath(entry.name) || entry.name.startsWith('.')) return []
    const path = prefix + entry.name.normalize('NFC')
    if (entry.isFile()) return [path]
    return entry.isDirectory() ? existingPaths(join(root, entry.name), path + '/') : []
  }).sort()
}

function comparison(base: string | null, game: string | null, bundle: string | null, oldBundle = base): AixelFileState {
  if (bundle === null && (base !== null || oldBundle !== null)) return 'bundle-removed'
  if (game === bundle) return 'unchanged'
  if (bundle === oldBundle) return game === base ? 'unchanged' : 'game-changed'
  if (game !== base) return 'both-changed'
  return game === null && oldBundle === null ? 'bundle-added' : 'bundle-changed'
}

function picture(bytes: Buffer | null | undefined, path: string, count: number | null) {
  if (!bytes) return null
  try {
    const png = readImage(bytes, path)
    const frameCount = count && png.width % count === 0 ? count : 1
    return { png, ref: { path, frameCount, frameWidth: png.width / frameCount, frameHeight: png.height } satisfies AixelImageRef }
  } catch { return null }
}

function comparePixels(base: ReturnType<typeof picture>, game: ReturnType<typeof picture>, next: ReturnType<typeof picture>) {
  if (!base) return null
  const pictures = [base, game, next]
  const width = Math.max(...pictures.map(p => p?.png.width ?? 0))
  const height = Math.max(...pictures.map(p => p?.png.height ?? 0))
  const counts = { game: 0, bundle: 0, overlap: 0 }
  function cell(picture: (typeof pictures)[number], x: number, y: number) {
    const png = picture?.png
    return png && x < png.width && y < png.height ? png.data.readUInt32BE((y * png.width + x) * 4) : -1
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const original = cell(base, x, y)
      const local = original !== cell(game, x, y)
      const incoming = original !== cell(next, x, y)
      if (local) counts.game++
      if (incoming) counts.bundle++
      if (local && incoming) counts.overlap++
    }
  }
  return counts
}

function samePixels(first: ReturnType<typeof picture>, second: ReturnType<typeof picture>) {
  return first && second && first.png.width === second.png.width && first.png.height === second.png.height &&
    first.png.data.equals(second.png.data)
}

function roomUsage(game: string, asset: string, read: (path: string) => Buffer | null) {
  const root = dirname(registeredDirectoryForWrite(game, 'room'))
  const result = { rooms: 0, placements: 0 }
  const folder = registrationPath(game, relative(game, root).split(sep).join('/'))
  if (!folder.stat?.isDirectory()) return result
  for (const entry of readdirSync(folder.path, { withFileTypes: true })) {
    if (!entry.isDirectory() || !safeRegistrationPath(entry.name)) continue
    const path = relative(game, join(root, entry.name.normalize('NFC'), 'map.json')).split(sep).join('/')
    const bytes = read(path)
    if (!bytes) continue
    let room: unknown
    try { room = JSON.parse(bytes.toString('utf8')) } catch { continue }
    if (!isRecord(room) || !Array.isArray(room.actors)) continue
    const count = room.actors.filter(actor => isRecord(actor) && actor.asset === asset).length
    result.rooms += Number(count > 0)
    result.placements += count
  }
  return result
}

function buildPlan(folder: string, game: string, bundle: ReturnType<typeof readAixelBundle>) {
  const { source } = bundle
  const asset = aixelAssetName(source.assetId)
  const maker = aixelMaker(source.assetId)
  if (!registrationPath(game, 'project.godot').stat?.isFile()) throw new Error('Godot 게임 폴더를 지정하세요.')
  const previous = readInstalledAixel(game, asset, bundle)
  const migrated = previous ? undefined : readMigratedAixel(game, source)
  const prior = previous ?? migrated
  const dir = prior?.dir ?? relative(game, registeredDirectoryForWrite(game, asset)).split(sep).join('/')
  if (!prior && registrationPath(game, dir).stat) throw new Error('같은 ID의 등록 에셋이 이미 있습니다. ' + dir)
  const gameAsset = basename(dir)
  const reads = new Map<string, Buffer | null>()
  const read = (path: string) => {
    if (!reads.has(path)) reads.set(path, registrationBytes(game, path))
    return reads.get(path) ?? null
  }
  const settingsHash = fileHash(read(settingsPath))
  const readAsset = (path: string) => read(dir + '/' + path)
  const current = prior ? readAixelLayout(readAsset('asset.json')) : undefined
  if (prior) readAsset(REGISTRATION_MARKER)
  const baseFiles = previous?.installed ?? migrated?.gameFiles ?? new Map<string, string>()
  const oldBundle = previous?.oldBundle ?? migrated?.bundleFiles
  const rigPaths = new Set<string>(bundle.rigPaths)
  if (oldBundle?.has(CHARACTER_RIG)) {
    for (const path of oldBundle.keys()) if (aixelRigRole(path)) rigPaths.add(path)
  }
  if (previous?.record.files[CHARACTER_RIG]?.role === 'rig') {
    for (const path of Object.keys(previous.record.files)) if (aixelRigRole(path)) rigPaths.add(path)
  }
  let localRigIssue: string | undefined
  let localRigPaths: string[] = []
  if (rigPaths.size && !previous?.same) {
    rigPaths.add(basePng)
    const localRig = readAsset(CHARACTER_RIG)
    try {
      if (localRig) {
        for (const path of aixelRigPaths(localRig)) rigPaths.add(path)
        localRigPaths = readAixelRigSet(readAsset)
      }
      const base = picture(readAsset(basePng), basePng, 1)
      const layout = current?.motions.기준그림
      if (current && (!base || layout?.frameCount !== 1 || layout.frameWidth !== base.png.width || layout.frameHeight !== base.png.height)) {
        throw new Error('게임 기준 그림의 크기와 asset.json의 컷 정보를 확인하세요.')
      }
      if (localRigPaths.length && [...rigPaths].some(path => path !== basePng && !localRigPaths.includes(path) &&
          readAsset(path) && (baseFiles.has(path) || bundle.rigPaths.includes(path)))) {
        throw new Error('게임 리그가 현재 설치된 부위 목록과 맞지 않습니다.')
      }
      if (!localRig && [...rigPaths].some(path => path !== basePng && readAsset(path) && baseFiles.has(path))) {
        throw new Error('게임에 리그의 일부 파일만 남아 있습니다.')
      }
    } catch (error) { localRigIssue = errorText(error) }
  }
  const oldMotions = prior?.motions ?? new Map<string, string>()
  const oldNames = new Map([...oldMotions].map(([name, id]) => [id, name]))
  const oldLayout = isRecord(previous?.oldLayout?.motions) ? previous.oldLayout.motions : undefined
  function previousHand(name: string) {
    if (Object.hasOwn(previous?.oldHands ?? {}, name)) return { value: previous?.oldHands?.[name] }
    const motion = oldLayout?.[name]
    return isRecord(motion) ? { value: motion.hand } : undefined
  }
  const files: AixelFileCompare[] = []
  const motions: AixelMotionPair[] = []
  const choices: AixelImportChoice[] = []
  const basis = new Map<string, Buffer>()
  const matched = new Set<string>()
  const skills = prior && !previous?.same ? readAixelSkills(game, gameAsset, read) : []
  // Per motion ID: where the game's frames land and what that does to the skills on the motion.
  const frameMoves = new Map<string, { mapping: ReturnType<typeof frameMapping>; skills: { path: string; frames: ReturnType<typeof lostSkillFrames> }[] }>()
  const keptValues = {
    displayName: typeof current?.displayName === 'string' ? current.displayName : gameAsset,
    role: isAssetRole(current?.role) ? current.role : null,
    gameScale: isGameScale(current?.gameScale) ? current.gameScale : 1
  }
  const rooms = prior ? roomUsage(game, gameAsset, read) : { rooms: 0, placements: 0 }
  const rigChanges = { differs: false, game: false, bundle: false }
  let keepRig = false

  function file(path: string, oldPath: string, name: string | null, count: number | null, nextCount: number | null,
    oldCount = count, managed = true) {
    matched.add(path)
    matched.add(oldPath)
    const original = baseFiles.get(oldPath) ?? null
    const local = readAsset(oldPath)
    const incoming = bundle.inputs.get(path)
    const localHash = fileHash(local)
    const incomingHash = fileHash(incoming ?? null)
    const exportedBefore = oldBundle ? oldBundle.get(oldPath) ?? null : original
    let state = managed ? comparison(original, localHash, incomingHash, exportedBefore) : 'game-owned'
    let different = localHash !== incomingHash
    let images: AixelFileCompare['images'] = null
    let pixels: AixelFileCompare['pixels'] = null
    if (path.toLowerCase().endsWith('.png')) {
      const gamePicture = picture(local, join(game, dir, oldPath), count)
      const nextPicture = picture(incoming, join(folder, path), nextCount)
      const stored = original && managed ? read(picturePath(maker, original)) : null
      const savedPicture = original && stored && fileHash(stored) === original
        ? picture(stored, join(game, picturePath(maker, original)), oldCount) : null
      const basePicture = savedPicture ?? (original && original === localHash ? picture(local, join(game, dir, oldPath), oldCount) :
        original && original === incomingHash ? picture(incoming, join(folder, path), oldCount) : null)
      if (original && basePicture && !savedPicture && (original === localHash ? local : incoming)) {
        basis.set(original, (original === localHash ? local : incoming)!)
      }
      if (samePixels(gamePicture, nextPicture)) {
        different = false
        if (managed) state = 'unchanged'
      }
      if (state === 'both-changed' && samePixels(basePicture, gamePicture)) state = 'bundle-changed'
      if (state === 'both-changed' && samePixels(basePicture, nextPicture)) state = 'game-changed'
      images = { base: basePicture?.ref ?? null, game: gamePicture?.ref ?? null, bundle: nextPicture?.ref ?? null }
      pixels = comparePixels(basePicture, gamePicture, nextPicture)
    }
    if (different && rigPaths.has(path)) {
      rigChanges.differs = true
      rigChanges.game ||= localHash !== original && (pixels?.game ?? 1) > 0
      rigChanges.bundle ||= incomingHash !== exportedBefore &&
        (exportedBefore !== original || (pixels?.bundle ?? 1) > 0)
    }
    const row = { path, state, base: original, game: localHash, bundle: incomingHash, motion: name, images, pixels }
    files.push(row)
    return row
  }

  if (!previous?.same) {
    for (const [name, next] of bundle.motions) {
      const oldName = oldNames.get(next.id)
      const oldPath = oldName ? oldName + '.png' : next.path
      const local = oldName ? current?.motions[oldName] : undefined
      if (name !== oldName && (Object.hasOwn(current?.motions ?? {}, name) || readAsset(next.path))) {
        throw new Error('새 동작 이름이 게임에 있는 동작이나 그림과 겹칩니다. ' + name)
      }
      const count = frameCount(local)
      const after = next.motion.frameCount
      // The sole rest picture can come from a new stage (04 → 06) without losing the game's reference to it.
      const restPicture = rigPaths.has(next.path) && count === 1 && after === 1
      const oldCuts = oldName && !restPicture ? previous?.oldCutIds?.get(oldName) : undefined
      const mapping = frameMapping(count, after, oldCuts, next.cutIds)
      const before = oldName ? oldLayout?.[oldName] : undefined
      const row = file(next.path, oldPath, oldName ?? name, count, after, frameCount(isRecord(before) ? before : undefined) ?? count)
      motions.push({
        motionId: next.id, gameName: oldName ?? null, bundleName: name, gameFrames: count, bundleFrames: after,
        state: oldName === undefined ? 'new' : oldName !== name ? 'renamed' :
          row.state === 'unchanged' && JSON.stringify(local?.durations) === JSON.stringify(next.motion.durations) &&
            local?.loop === next.motion.loop ? 'same' : 'changed',
        frameMap: count === null ? null : Array.from({ length: count }, (_, index) => mapping.at(index))
      })
      if (!oldName) continue
      const layoutChanged = baseFiles.get('asset.json') !== fileHash(readAsset('asset.json'))
      const oldHand = previousHand(oldName)
      const localHandChanged = oldHand ? !sameHand(local?.hand, oldHand.value) : layoutChanged
      const hurtboxes = lostHurtboxes(local, mapping.at)
      const references = skills.filter(skill => skill.motion === oldName)
        .map(skill => ({ path: skill.path, frames: lostSkillFrames(skill, mapping, after) }))
      frameMoves.set(next.id, { mapping, skills: references })
      // A hand position the game set on a cut that is gone is asked about like the other values.
      const hands = mapping.byId && localHandChanged ? lostHandFrames(local?.hand, mapping.at) : []
      const values = [
        ...hurtboxes.map(({ index, label, from, to }) => ({ id: 'hurtbox:' + next.id + ':' + index, where: 'hurtbox' as const,
          label: '피격 영역 · ' + label, file: dir + '/asset.json', from, to })),
        ...hands.map(frame => ({ id: handFrameId(next.id, frame), where: 'hand' as const, label: '손 위치',
          file: dir + '/asset.json', from: frame, to: frame })),
        ...references.flatMap(reference => reference.frames.values)
      ]
      const lostFrames = count === null ? [] : Array.from({ length: count }, (_, index) => index).filter(index => mapping.at(index) === null)
      // By cut ID a range can come apart with no cut removed, so it is asked about too.
      if (count !== null && (lostFrames.length || mapping.byId) && values.length) {
        choices.push({ kind: 'lost-frames', id: 'frames:' + next.id, motionId: next.id, gameName: oldName, gameFrames: count,
          bundleFrames: after, lostFrames, values, gameEditedSheet: row.game !== row.base && (row.pixels?.game ?? 1) > 0 })
      }
      // A hand kept from the game follows its cuts like the other frame values.
      const movedHand = mapping.byId ? moveHand(local?.hand, mapping.at, after) : local?.hand
      const canKeepHand = handFitsMotion(next.motion, movedHand)
      const bundleHandChanged = !oldHand || !sameHand(oldHand.value, next.motion.hand)
      if (localHandChanged && !sameHand(movedHand, next.motion.hand) && (bundleHandChanged || !canKeepHand)) {
        choices.push({ kind: 'hand', id: 'hand:' + next.id, motionId: next.id, gameName: oldName,
          gameChange: '게임에서 손 위치를 바꿨습니다.',
          ...(!canKeepHand ? { keepGameDisabledReason: '게임의 손 위치가 새 판의 컷 수나 그림 크기에 맞지 않습니다.' } : {}) })
      }
    }
    for (const [name, id] of oldMotions) {
      if (motions.some(pair => pair.motionId === id)) continue
      const count = frameCount(current?.motions[name])
      file(name + '.png', name + '.png', name, count, null)
      motions.push({ motionId: id, state: 'removed', gameName: name, bundleName: null, gameFrames: count, bundleFrames: null, frameMap: null })
      const uses = skills.filter(skill => skill.motion === name).map(skill => ({ file: skill.path, label: '스킬 · ' + skill.name }))
      if (isRecord(current?.reactions)) {
        for (const [key, motion] of Object.entries(current.reactions)) {
          if (motion === name) uses.push({ file: dir + '/asset.json', label: '반응 · ' + key })
        }
      }
      choices.push({ kind: 'removed-motion', id: 'removed:' + id, motionId: id, gameName: name, uses })
    }
    for (const [name, motion] of Object.entries(current?.motions ?? {})) {
      if (oldMotions.has(name)) continue
      motions.push({ motionId: null, state: 'game-only', gameName: name, bundleName: null,
        gameFrames: frameCount(motion), bundleFrames: null, frameMap: null })
    }
    for (const path of bundle.inputs.keys()) {
      if (!matched.has(path)) file(path, path, null, null, null)
    }
    for (const path of rigPaths) {
      if (!matched.has(path)) file(path, path, null, null, null)
    }
    if (prior) {
      for (const path of existingPaths(registrationPath(game, dir).path)) {
        if (!matched.has(path) && path !== 'asset.json') file(path, path, null, null, null, null, false)
      }
    }
    files.unshift({ path: 'asset.json', state: comparison(baseFiles.get('asset.json') ?? null, fileHash(readAsset('asset.json')),
      bundle.hashes['asset.json'], oldBundle?.get('asset.json')), base: baseFiles.get('asset.json') ?? null,
      game: fileHash(readAsset('asset.json')), bundle: bundle.hashes['asset.json'], motion: null, images: null, pixels: null })
    for (const row of files) {
      if (row.path !== 'asset.json' && !rigPaths.has(row.path) && row.state === 'both-changed' &&
          !choices.some(choice => choice.kind === 'lost-frames' && choice.gameName === row.motion)) {
        choices.push({ kind: 'file', id: 'file:' + row.path, path: row.path, motion: row.motion, pixels: row.pixels })
      }
    }
    if (rigChanges.differs) {
      keepRig = !rigChanges.bundle && Boolean(prior) && (rigChanges.game || !migrated)
      if ((rigChanges.game && rigChanges.bundle) || (keepRig && localRigIssue)) {
        choices.push({ kind: 'file', id: rigChoiceId, path: basePng, motion: null, pixels: null,
          rigPaths: [...rigPaths].sort(), ...(localRigIssue ? { keepGameDisabledReason: localRigIssue } : {}) })
      }
    }
  }
  const settings = readSettings(game)
  const height = bundle.motions.get('기준그림')!.motion.frameHeight
  const library = 'aixelLibrary' in settings && typeof settings.aixelLibrary === 'string' ? settings.aixelLibrary : dirname(dirname(folder))
  let referenceHeight: unknown
  let profileHash: string | null = null
  if (bundle.profile && safeRegistrationPath(bundle.profile.gameId) && !bundle.profile.gameId.includes('/')) {
    try {
      const bytes = registrationBytes(library, 'profiles/' + bundle.profile.gameId + '.json')
      const profile: unknown = bytes === null ? null : JSON.parse(bytes.toString('utf8'))
      if (isRecord(profile) && profile.gameId === bundle.profile.gameId) referenceHeight = profile.referenceHeight
      profileHash = fileHash(bytes)
    } catch { /* A missing profile leaves the source picture at its original size. */ }
  }
  const plan = {
    status: previous?.same ? 'same' : prior ? 'update' : 'first-install',
    why: null, source, name: bundle.name, kind: 'character', bundle: folder, exportedAt: bundle.exportedAt,
    installed: prior ? { asset: gameAsset, dir, exportVersion: prior.version, displayName: keptValues.displayName,
      importedAt: previous?.record.updatedAt ?? migrated?.migratedAt ?? '', base: previous ? 'import' : 'migrate' } : null,
    bundleSummary: { base: picture(bundle.inputs.get(basePng), join(folder, basePng), 1)?.ref ?? null,
      motions: [...bundle.motions].map(([name, value]) => ({ name, frames: value.motion.frameCount })),
      colors: bundle.palette?.colors.length ?? 0 },
    files, motions, choices, gameKeeps: prior ? { ...keptValues, rooms } : null,
    suggested: prior ? null : { displayName: bundle.name, role: 'enemy', gameScale: isGameScale(referenceHeight) ? referenceHeight / height : 1 }
  } satisfies Omit<AixelImportPlan, 'planHash'>
  const checks = [...(previous?.checks ?? []), ...(migrated ? [migrated.check] : []),
    ...[...reads].map(([path, bytes]) => ({ path, hash: fileHash(bytes) }))].sort((a, b) => a.path.localeCompare(b.path))
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, manifest: fileHash(registrationBytes(folder, 'export.json')),
    profileHash, checks, plan }))
  return { plan: { ...plan, planHash }, previous, migrated, current, previousHand, dir, maker, asset, gameAsset, bundle,
    checks, settingsHash, read, readAsset, basis, frameMoves, skills, rigPaths, keepRig }
}

type ImportContext = ReturnType<typeof buildPlan>

function recover(game: string, id: string) {
  const maker = aixelMaker(id)
  const pending = pendingRegistration(game, maker)
  if (pending) recoverRegistration(game, maker, aixelAssetName(id), pending)
}

export function recoverAixelImports(game: string): { assetId: string; state: 'complete' | 'restored' }[] {
  const recovered: { assetId: string; state: 'complete' | 'restored' }[] = []
  for (const path of registrationJournalPaths(game)) {
    try {
      const journal = registrationJson(game, path)
      if (!isRecord(journal) || journal.state === 'complete' || journal.state === 'restored' ||
          typeof journal.maker !== 'string') continue
      const assetId = aixelMakerAsset(journal.maker)
      if (!assetId) continue
      const { state } = recoverRegistration(game, journal.maker, aixelAssetName(assetId), path)
      recovered.push({ assetId, state })
    } catch (error) {
      console.warn('중단된 aixel 가져오기를 복구하지 못했습니다.', join(game, path), errorText(error))
    }
  }
  return recovered
}

export function planAixelImport(bundle: string, game: string): AixelImportPlan {
  let origin: ReturnType<typeof readAixelBundle> | undefined
  try {
    const folder = realpathSync(bundle)
    origin = readAixelBundle(folder)
    recover(game, origin.source.assetId)
    return buildPlan(folder, realpathSync(game), origin).plan
  } catch (error) {
    return { status: 'blocked', why: errorText(error), planHash: '', bundle, kind: 'character',
      source: origin?.source ?? { type: 'asset-tool', libraryId: '', assetId: '', exportVersion: 0 },
      name: origin?.name ?? basename(bundle), exportedAt: origin?.exportedAt ?? null, installed: null,
      bundleSummary: { base: null, motions: [], colors: 0 }, choices: [], motions: [], files: [],
      gameKeeps: null, suggested: null }
  }
}

function validAnswer(choice: AixelImportChoice, answer: AixelImportAnswer | undefined) {
  if (!answer || answer.kind !== choice.kind) return false
  switch (answer.kind) {
    case 'file': return answer.pick === 'take-bundle' ||
      (answer.pick === 'keep-game' && choice.kind === 'file' && !choice.keepGameDisabledReason)
    case 'hand': return answer.pick === 'take-bundle' ||
      (answer.pick === 'keep-game' && choice.kind === 'hand' && !choice.keepGameDisabledReason)
    case 'removed-motion': return answer.pick === 'keep' || answer.pick === 'delete'
    case 'lost-frames':
      if (answer.pick === 'keep-game' || answer.pick === 'drop') return true
      if (answer.pick !== 'move' || choice.kind !== 'lost-frames' || !isRecord(answer.moves)) return false
      return Object.keys(answer.moves).length === choice.values.length && choice.values.every(({ id }) => {
        const value = answer.moves[id]
        return Object.hasOwn(answer.moves, id) && Number.isSafeInteger(value) && value >= 0 && value < choice.bundleFrames
      })
  }
}

function persist(game: string, context: ImportContext, answers: AixelImportApply['answers'], values: AixelGameValues | null,
  checkpoint?: (point: RegistrationCheckpoint) => void): AixelImportResult {
  const { plan, current, previousHand, previous, migrated, dir, gameAsset, asset, maker, bundle, read, readAsset } = context
  const { source } = bundle
  const keepRig = answers[rigChoiceId] ? answers[rigChoiceId].pick === 'keep-game' : context.keepRig
  const motions: Record<string, Record<string, unknown>> = Object.assign(Object.create(null), current?.motions)
  const layout: ReturnType<typeof readAixelLayout> = { version: 1, kind: 'character', ...current, motions }
  if (values) {
    layout.displayName = values.displayName.trim()
    if (values.role !== null) layout.role = values.role
    layout.gameScale = values.gameScale
  }
  delete layout.palette
  delete layout.directions
  if (bundle.palette) layout.palette = bundle.palette
  if (bundle.directions) layout.directions = bundle.directions

  const writes = new Map<string, RegistrationWrite>()
  const files: RegistrationV2['files'] = {}
  const motionRefs: Record<string, { motionId: string }> = Object.create(null)
  // The cut IDs of the sheets the game now has: a kept game sheet keeps the IDs it was installed with.
  const cutIds: Record<string, string[]> = Object.create(null)
  const keepCuts = (from: string, to: string) => {
    const ids = previous?.oldCutIds?.get(from)
    if (ids && frameCount(current?.motions[from]) === ids.length) cutIds[to] = ids
  }
  const renames = new Map<string, string>()
  const received: string[] = []
  const kept: string[] = []
  const skillEdits = new Map(context.skills.map(skill => [skill.path, structuredClone(skill.raw)]))
  function add(path: string, bytes: Buffer | null, gamePath?: true) {
    const before = fileHash(gamePath ? read(path) : readAsset(path))
    if (bytes === null && before === null) return
    writes.set(gamePath ? path : dir + '/' + path, { path, before, bytes, gamePath })
  }
  function install(path: string, bytes: Buffer | null) {
    add(path, bytes)
    if (!bytes) return
    const hash = sha256(bytes)
    Object.defineProperty(files, path, { enumerable: true, value: {
      sha256: hash, role: (context.rigPaths.has(path) ? aixelRigRole(path) : undefined) ?? 'output', writer: 'make', source: path, origin: 'installed', state: 'active'
    } })
    if (path.toLowerCase().endsWith('.png')) {
      const basisPath = picturePath(maker, hash)
      const exists = read(basisPath)
      if (exists && fileHash(exists) !== hash) throw new Error('지난 설치 그림의 사본이 바뀌었습니다. ' + basisPath)
      if (!exists) add(basisPath, bytes, true)
    }
  }

  for (const pair of plan.motions) {
    const { gameName, bundleName, motionId } = pair
    if (!motionId) continue
    const old = gameName ? current?.motions[gameName] : undefined
    if (!bundleName && gameName) {
      const answer = answers['removed:' + motionId]
      if (answer?.pick === 'delete') {
        delete layout.motions[gameName]
        add(gameName + '.png', null)
        received.push(gameName + ' 동작을 지웠습니다.')
      } else {
        kept.push(gameName + ' 동작을 남겼습니다.')
        keepCuts(gameName, gameName)
      }
      continue
    }
    if (!bundleName) continue
    const { path, motion, cutIds: sheetCuts } = bundle.motions.get(bundleName)!
    const cut = answers['frames:' + motionId]
    const sheet = answers['file:' + path]
    const hand = answers['hand:' + motionId]
    const row = plan.files.find(file => file.path === path)!
    const oldPath = gameName ? gameName + '.png' : path
    const keepMotion = cut?.pick === 'keep-game' || sheet?.pick === 'keep-game'
    const takeCut = cut?.kind === 'lost-frames' && cut.pick !== 'keep-game'
    const localBytes = readAsset(oldPath)
    const incomingBytes = bundle.inputs.get(path)!
    const localShape = row.images?.game
    const fits = (localShape?.frameWidth ?? 0) * (localShape?.frameCount ?? 0) === motion.frameWidth * motion.frameCount &&
      localShape?.frameHeight === motion.frameHeight
    const rigBase = context.rigPaths.has(path)
    const useLocal = rigBase ? keepRig : keepMotion || (!takeCut && (row.state === 'game-changed' || row.state === 'unchanged' && row.game !== row.bundle))
    const keepLayout = rigBase ? keepRig : keepMotion || (useLocal && !fits)
    const updated = keepLayout ? { ...old } : mergeProductionMotion(old, motion)
    const before = gameName ? previousHand(gameName) : undefined
    const moves = context.frameMoves.get(motionId)
    // Game values follow their cuts only into the new sheet; a kept game sheet keeps its frames.
    const follow = !useLocal && moves?.mapping.byId ? moves.mapping : undefined
    const preserveHand = hand?.pick === 'keep-game' ||
      (!hand && before && !sameHand(old?.hand, before.value) && sameHand(before.value, motion.hand))
    if (!keepLayout && preserveHand) {
      const picked = (frame: number) => takeCut && cut.pick === 'move' ? cut.moves[handFrameId(motionId, frame)] ?? null : null
      checkLocalHand(updated, follow ? moveHand(old?.hand, follow.at, motion.frameCount, picked) : old?.hand, bundleName)
    }
    if (moves && (takeCut || follow)) {
      const at = moves.mapping.at
      const changes = new Map(takeCut ? lostHurtboxes(old, at).map(({ index }) => [index, cut.pick === 'drop'
        ? { action: 'drop' as const } : { action: 'remap' as const, frame: cut.moves['hurtbox:' + motionId + ':' + index] }]) : [])
      if ((changes.size || follow) && Array.isArray(old?.hurtboxes)) updated.hurtboxes = editHurtboxes(old.hurtboxes, changes, follow?.at)
      for (const { path, frames } of moves.skills) {
        const answer = takeCut && frames.values.length ? cut : undefined
        if (answer || (follow && frames.moved)) frames.apply(skillEdits.get(path)!, answer)
      }
      if (follow && (JSON.stringify(updated.hurtboxes) !== JSON.stringify(old?.hurtboxes) || moves.skills.some(({ frames }) => frames.moved))) {
        received.push(bundleName + ' 동작에 붙인 게임 값을 같은 그림 컷 자리로 옮겼습니다.')
      }
    }
    if (gameName && gameName !== bundleName) {
      renames.set(gameName, bundleName)
      delete layout.motions[gameName]
      add(oldPath, null)
      received.push(gameName + ' → ' + bundleName)
    }
    if (useLocal && !localBytes && Object.keys(updated).length === 0) delete layout.motions[bundleName]
    else layout.motions[bundleName] = updated
    motionRefs[bundleName] = { motionId }
    if (!useLocal && sheetCuts) cutIds[bundleName] = sheetCuts
    else if (useLocal && gameName) keepCuts(gameName, bundleName)
    install(path, useLocal ? localBytes : incomingBytes)
    if (useLocal && row.state !== 'unchanged') kept.push(bundleName + ' 동작의 게임 그림')
    else if (row.state !== 'unchanged') received.push(bundleName + ' 동작의 그림')
  }
  for (const row of plan.files) {
    if (row.motion === null && context.rigPaths.has(row.path)) {
      install(row.path, keepRig ? readAsset(row.path) : bundle.inputs.get(row.path) ?? null)
      continue
    }
    if (!bundle.inputs.has(row.path) || row.motion !== null) continue
    const useLocal = row.state === 'game-changed' || (row.state === 'unchanged' && row.game !== row.bundle) ||
      answers['file:' + row.path]?.pick === 'keep-game'
    install(row.path, useLocal ? readAsset(row.path) : bundle.inputs.get(row.path)!)
  }
  if (context.rigPaths.size) {
    if (keepRig) kept.push('게임의 기준 그림과 부위 리그를 남겼습니다.')
    else received.push(bundle.rigPaths.length ? '새 기준 그림과 부위 리그를 함께 받았습니다.' : '내보내기에서 지운 부위 리그를 지웠습니다.')
  }
  for (const [name, motion] of Object.entries(layout.motions)) {
    if (typeof motion.of !== 'string' || !renames.has(motion.of)) continue
    layout.motions[name] = { ...motion, of: renames.get(motion.of) }
  }
  if (Object.hasOwn(layout, 'reactions')) layout.reactions = renameReactionMotions(layout.reactions, renames)
  for (const skill of context.skills) {
    const raw = skillEdits.get(skill.path)!
    raw.motion = renames.get(skill.motion) ?? skill.motion
    if (JSON.stringify(raw) !== JSON.stringify(skill.raw)) add(skill.path, registrationJsonBytes(raw), true)
  }
  for (const [hash, bytes] of context.basis) {
    const path = picturePath(maker, hash)
    if (!read(path)) add(path, bytes, true)
  }
  if (current) kept.push('게임에서 정한 표시 이름, 역할, 크기와 방 배치')
  if (plan.motions.some(pair => pair.state === 'game-only')) kept.push('게임에서 만든 동작')
  if (plan.files.some(file => file.state === 'game-owned')) kept.push('짝 그림과 게임 전용 파일')

  const layoutBytes = registrationJsonBytes(layout)
  add('asset.json', layoutBytes)
  const marker = previous?.marker ?? migrated?.marker
  const id = previous?.record.registrationId ?? (isRecord(marker) && registrationId(marker.registrationId) ? marker.registrationId : randomUUID())
  const sourceId = previous?.record.sourceId ?? source.assetId
  const at = new Date().toISOString()
  const record = {
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset, kind: 'character', dir,
    at: previous?.record.at ?? migrated?.migratedAt ?? at, updatedAt: at, revision: (previous?.record.revision ?? 0) + 1,
    transactionId: randomUUID(), sourceId, registrationId: id, source, bundleHash: bundle.hash,
    files, aixelMotions: motionRefs, aixelLayout: layout, aixelBundleFiles: bundle.hashes, assetJsonFields: [],
    aixelBundleHands: Object.fromEntries([...bundle.motions].map(([name, { motion }]) => [name, motion.hand ?? null])),
    ...(bundle.cutIds ? { aixelBundleCutIds: bundle.cutIds } : {}),
    ...(Object.keys(cutIds).length ? { aixelCutIds: cutIds } : {}),
    aixelTransactionFiles: Object.fromEntries([...writes.values()].filter(file => file.gamePath).map(file => [file.path, fileHash(file.bytes)])),
    aixelDeletedFiles: Object.fromEntries([...writes.values()].filter(file => !file.gamePath && file.bytes === null).map(file => [file.path, file.before]))
  } satisfies RegistrationV2 & Record<string, unknown>
  const markerBytes = registrationJsonBytes({
    ...(isRecord(marker) ? marker : {}), version: 1, sourceId, registrationId: id, source,
    rig: keepRig && !files[CHARACTER_RIG] ? { body: null, weaponPart: false, hasPartRig: false } : bundle.rig,
    motions: motionRefs, profile: bundle.profile,
    files: { 'asset.json': fileHash(layoutBytes), ...Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file.sha256])) }
  })
  add(REGISTRATION_MARKER, markerBytes)

  const previousHash = context.checks.find(check => check.path === registrationRecordPath(maker))?.hash ?? null
  mkdirSync(registrationPath(game, maker).path, { recursive: true })
  executeRegistration(game, { maker, record, previousHash, destination: current ? 'existing' : 'absent', settingsHash: context.settingsHash,
    statusHash: null, makerLayoutHash: null, checks: context.checks.filter(check => !writes.has(check.path)), writes: [...writes.values()] }, checkpoint)
  return { status: current ? 'updated' : 'installed', dir, asset: gameAsset, from: plan.installed?.exportVersion ?? null,
    to: source.exportVersion, received, kept }
}

function apply(gameFolder: string, request: AixelImportApply, checkpoint?: (point: RegistrationCheckpoint) => void): AixelImportResult {
  let folder: string
  let game: string
  let bundle: ReturnType<typeof readAixelBundle>
  try {
    folder = realpathSync(request.bundle)
    game = realpathSync(gameFolder)
    bundle = readAixelBundle(folder)
  } catch (error) { return { status: 'stale', why: errorText(error) } }
  try {
    recover(game, bundle.source.assetId)
    return withRegistrationLock(game, undefined, undefined, () => {
      if (pendingRegistration(game, aixelMaker(bundle.source.assetId))) throw new Error('중단된 가져오기를 복원하려면 다시 시도하세요.')
      let context: ImportContext
      try { context = buildPlan(folder, game, bundle) } catch (error) { return { status: 'stale', why: errorText(error) } }
      const { plan } = context
      if (plan.planHash !== request.planHash) return { status: 'stale', why: '계획을 본 뒤 게임 파일이나 묶음이 바뀌었습니다. 계획을 다시 읽으세요.' }
      if (plan.status === 'same') {
        return { status: 'already-installed', dir: context.dir, asset: context.gameAsset, from: bundle.source.exportVersion,
          to: bundle.source.exportVersion, received: [], kept: [] }
      }
      const submitted: AixelImportApply['answers'] = isRecord(request.answers) ? request.answers : {}
      const answers: AixelImportApply['answers'] = {}
      const missing: string[] = []
      for (const choice of plan.choices) {
        if (validAnswer(choice, submitted[choice.id])) answers[choice.id] = submitted[choice.id]
        else missing.push(choice.id)
      }
      if (missing.length) return { status: 'needs-choices', missing, why: '가져오기에 필요한 선택을 마쳐 주세요.' }
      const values = plan.status === 'first-install' ? request.gameValues : null
      if (plan.status === 'first-install' && (!values || typeof values.displayName !== 'string' || !values.displayName.trim() ||
          (values.role !== null && !isAssetRole(values.role)) || !isGameScale(values.gameScale))) {
        return { status: 'needs-choices', missing: ['gameValues'], why: '표시 이름, 역할과 게임 크기를 확인하세요.' }
      }
      return persist(game, context, answers, values ?? null, checkpoint)
    })
  } catch (error) {
    if (checkpoint) throw error
    try { recover(game, bundle.source.assetId) } catch (recovery) { return failed(errorText(error) + ' ' + errorText(recovery)) }
    return failed(errorText(error))
  }
}

export function applyAixelImport(game: string, request: AixelImportApply): AixelImportResult {
  return apply(game, request)
}

export function importAixelBundle(folder: string, game: string, checkpoint?: (point: RegistrationCheckpoint) => void) {
  const plan = planAixelImport(folder, game)
  if (plan.status === 'blocked') throw new Error(plan.why ?? '묶음을 읽을 수 없습니다.')
  if (plan.choices.length) throw new Error('가져오기 화면에서 다음 항목을 골라 주세요.\n' + JSON.stringify(plan.choices, null, 2))
  const result = apply(game, { bundle: plan.bundle, planHash: plan.planHash, answers: {}, gameValues: plan.suggested ?? undefined }, checkpoint)
  if ('why' in result) throw new Error(result.why)
  const { status, dir } = result
  return status === 'updated' ? { status, dir, from: result.from, to: result.to } : { status, dir }
}
