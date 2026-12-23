import { buildSetPlan, persistSet } from './aixelEffectSetImport'
import { buildValueEffectPlan, persistValueEffect } from './aixelValueImport'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type {
  AixelFileCompare, AixelGameValues, AixelImportAnswer, AixelImportApply,
  AixelImportChoice, AixelImportPlan, AixelImportResult, AixelMotionPair
} from '../../shared/aixelImport'
import { CHARACTER_SETTINGS_FILE } from '../../shared/characterSettings'
import { characterMotionsForPlay } from '../characterMotions'
import { renamedCharacterMotions } from '../characterSettings'
import { findMotionFor, gameConnection } from '../../shared/motionUse'
import { areBodyBoxes, bodyBoxes, fitBodyBoxes, moveBodyBoxes, standBodyBoxes, type BodySheet } from '../../shared/bodyBox'
import { readPalette, registeredAssets } from './scan'
import { isDirectionId } from '../../shared/animation'
import { isAssetRole, isGameScale, type DirectionId } from '../../shared/contracts/assets'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { directoryExists } from '../infra/pathGuard'
import { identityBelongsHere, readGameIdentity } from '../gameIdentity'
import { isRecord, readSettings } from '../workbench'
import { aixelAssetName, aixelBundleHeader, aixelEffectName, interruptedBundles, listedBundle, readAixelBundle, type AixelBundle } from './aixelBundle'
import { comparison, comparePixels, existingPaths, opaqueHeight, opaqueLongSide, picture, picturePath, samePixels, type AixelInstallResult } from './aixelFiles'
import { getGameMake, productionSettings } from '../productionFiles'
import { CAMERA_VIEWS, gameReferenceHeight } from '../../shared/maker/kinds'
import { migrationHandEditNote } from '../../shared/migration'
import { buildKindPlan, persistKind } from './aixelKindImport'
import { buildTilePlan, persistTileKind } from './aixelTileImport'
import { aixelMaker, aixelMakerAsset, readInstalledAixel, readMigratedAixel } from './aixelInstalled'
import {
  checkLocalHand, editHurtboxes, fileHash, frameMapping, handFitsMotion, lostHandFrames, lostHurtboxes, mergeProductionMotion, moveHand, productionMotion,
  readAixelLayout, renameReactionMotions, sameHand, widenHand
} from './aixelMerge'
import { isGroundY, readDirections } from './layout'
import { lostSkillFrames, readAixelSkills } from './aixelSkills'
import { registeredDirectoryForWrite } from './registeredDirectory'
import {
  OUTPUT_CONTRACT_VERSION, readImage, registrationBytes, registrationJson, registrationPath, safeRegistrationPath
} from './registrationOutput'
import {
  pendingRegistration, REGISTRATION_MARKER, registrationId, registrationJournalPaths, registrationRecordPath, type RegistrationV2
} from './registrationState'
import {
  executeRegistration, recoverRegistration, registrationJsonBytes, withRegistrationLock,
  type RegistrationCheckpoint, type RegistrationWrite
} from './registrationTransaction'

const settingsPath = '.workbench/settings.json'
const basePng = '기준그림.png'
const directionName = (direction: DirectionId) => '기준그림-' + direction
function cutTimes(value: unknown, count: number | null): number[] | undefined {
  return Array.isArray(value) && value.length === count && value.every((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms > 0) ? value : undefined
}

const frameCount = (motion: Record<string, unknown> | undefined) =>
  typeof motion?.frameCount === 'number' && Number.isSafeInteger(motion.frameCount) && motion.frameCount > 0 ? motion.frameCount : null
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
const failed = (why: string): AixelImportResult => ({ status: 'failed', why, unchanged: true })
const handFrameId = (motionId: string, frame: number) => 'hand-frame:' + motionId + ':' + frame

/** The 사람 기준 키 aixel saved with the character's request: it stays when the game profile moves to a later edition. */
function recordedCreationHeight(library: string, bundle: Extract<AixelBundle, { kind: 'character' }>): number | null {
  const configuration = bundle.rigConfiguration ?? 1
  const folder = `assets/${bundle.source.assetId}` + (configuration === 1 ? '' : `/rig-configurations/${configuration}`)
  try {
    const request = registrationJson(library, folder + '/character-request.json')
    if (!isRecord(request) || !isRecord(request.profile)) return null
    const { gameId, version, referenceHeight } = request.profile
    return gameId === bundle.profile?.gameId && version === bundle.profile?.version && isGameScale(referenceHeight) ? referenceHeight : null
  } catch { return null }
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

// A versioned room stores the path in map.json. A published scene embeds the same map.
function pinnedRoomPictures(game: string, asset: string, read: (path: string) => Buffer | null) {
  const uses = new Map<string, { file: string; label: string }[]>()
  const folders = (path: string) => {
    const folder = registrationPath(game, path)
    if (!folder.stat?.isDirectory()) return []
    return readdirSync(folder.path, { withFileTypes: true }).filter(entry => entry.isDirectory() && safeRegistrationPath(entry.name))
      .map(entry => entry.name.normalize('NFC'))
  }
  const collect = (file: string, label: string) => {
    const source = read(file)?.toString('utf8')
    if (!source) return
    let map: unknown
    try {
      const embedded = file.endsWith('.tscn') ? source.match(/^map_json = (.+)$/m)?.[1] : undefined
      map = JSON.parse(embedded ? JSON.parse(embedded) : source)
    } catch { return }
    if (!isRecord(map) || !isRecord(map.actorAssets)) return
    const actor = map.actorAssets[asset]
    if (!isRecord(actor) || typeof actor.file !== 'string') return
    const entries = uses.get(actor.file) ?? []
    entries.push({ file, label })
    uses.set(actor.file, entries)
  }
  for (const room of folders('generated/rooms')) {
    const dir = 'generated/rooms/' + room
    collect(dir + '/published.tscn', '방 · ' + room + ' (게시본)')
    for (const version of folders(dir).filter(name => /^\d+$/.test(name))) {
      collect(dir + '/' + version + '/map.json', '방 · ' + room + ' (' + version + '판)')
    }
  }
  return uses
}

const SHADOW_KEEP_REASON = '발밑 그림자가 있는 그림과 없는 그림을 섞을 수 없습니다.'

function checkShadowReplacement(remaining: AixelFileCompare[], motions: AixelMotionPair[]) {
  if (!remaining.length) return
  const gameOnly = new Set(motions.filter(pair => pair.state === 'game-only').map(pair => pair.gameName + '.png'))
  const resend = remaining.filter(row => !gameOnly.has(row.path)).map(row => row.path)
  const local = remaining.filter(row => gameOnly.has(row.path)).map(row => row.path)
  const reasons = [SHADOW_KEEP_REASON]
  if (resend.length) reasons.push('aixel에서 다음 방향 그림과 동작도 함께 보내세요. ' + resend.join(', '))
  if (local.length) reasons.push('게임에서만 관리하는 다음 동작은 묶음으로 교체할 수 없습니다. ' + local.join(', '))
  throw new Error(reasons.join(' '))
}

function buildCharacterPlan(folder: string, game: string, bundle: Extract<AixelBundle, { kind: 'character' }>) {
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
  const shadowChanged = current !== undefined && (current.bakedShadow === true) !== bundle.bakedShadow
  const shadowKeep = shadowChanged ? { keepGameDisabledReason: SHADOW_KEEP_REASON } : {}
  if (prior) readAsset(REGISTRATION_MARKER)
  const baseFiles = previous?.installed ?? migrated?.gameFiles ?? new Map<string, string>()
  const oldBundle = previous?.oldBundle ?? migrated?.bundleFiles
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
      if (managed && samePixels(gamePicture, nextPicture)) state = 'unchanged'
      if (state === 'both-changed' && samePixels(basePicture, gamePicture)) state = 'bundle-changed'
      if (state === 'both-changed' && samePixels(basePicture, nextPicture)) state = 'game-changed'
      images = { base: basePicture?.ref ?? null, game: gamePicture?.ref ?? null, bundle: nextPicture?.ref ?? null }
      pixels = comparePixels(basePicture, gamePicture, nextPicture)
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
      const gameDurations = cutTimes(local?.durations, count)
      // The single basis picture keeps its game references even if its document was recreated.
      const singleBasis = name === '기준그림' && count === 1 && after === 1
      const oldCutIds = oldName && !singleBasis ? previous?.oldCutIds?.get(oldName) : undefined
      const mapping = frameMapping(count, after, oldCutIds, next.cutIds)
      const before = oldName ? oldLayout?.[oldName] : undefined
      const row = file(next.path, oldPath, oldName ?? name, count, after, frameCount(isRecord(before) ? before : undefined) ?? count)
      motions.push({
        motionId: next.id, gameName: oldName ?? null, bundleName: name, gameFrames: count, bundleFrames: after,
        ...(gameDurations && { gameDurations }),
        state: oldName === undefined ? 'new' : oldName !== name ? 'renamed' :
          row.state === 'unchanged' && JSON.stringify(local?.durations) === JSON.stringify(next.motion.durations) &&
            local?.loop === next.motion.loop ? 'same' : 'changed',
        frameMap: count === null ? null : Array.from({ length: count }, (_, index) => mapping.at(index))
      })
      if (!oldName) continue
      const layoutChanged = baseFiles.get('asset.json') !== fileHash(readAsset('asset.json'))
      const oldHand = previousHand(oldName)
      const localHandChanged = oldHand ? !sameHand(local?.hand, oldHand.value) : layoutChanged
      const hurtboxes = areBodyBoxes(local?.hurtboxes) ? [] : lostHurtboxes(local, mapping.at)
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
          bundleFrames: after, lostFrames, values, gameEditedSheet: row.game !== row.base && (row.pixels?.game ?? 1) > 0, ...shadowKeep })
      }
      // A hand kept from the game follows its cuts like the other frame values.
      const widened = widenHand(local?.hand, local?.frameWidth, next.motion.frameWidth)
      const movedHand = mapping.byId ? moveHand(widened, mapping.at, after) : widened
      const canKeepHand = handFitsMotion(next.motion, movedHand)
      const bundleHandChanged = !oldHand || !sameHand(oldHand.value, next.motion.hand)
      if (localHandChanged && !sameHand(movedHand, next.motion.hand) && (bundleHandChanged || !canKeepHand)) {
        choices.push({ kind: 'hand', id: 'hand:' + next.id, motionId: next.id, gameName: oldName,
          gameChange: '게임에서 손 위치를 바꿨습니다.',
          ...(!canKeepHand ? { keepGameDisabledReason: '게임의 손 위치가 aixel 묶음의 컷 수나 그림 크기에 맞지 않습니다.' } : {}) })
      }
    }
    let pinned: ReturnType<typeof pinnedRoomPictures> | undefined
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
      pinned ??= pinnedRoomPictures(game, gameAsset, read)
      uses.push(...(pinned.get('res://' + dir + '/' + name + '.png') ?? []))
      choices.push({ kind: 'removed-motion', id: 'removed:' + id, motionId: id, gameName: name, uses })
    }
    const oldDirections = readDirections(previous?.oldLayout?.directions)
    for (const direction of oldDirections?.drawn ?? []) {
      const gameName = directionName(direction)
      const path = gameName + '.png'
      if (direction === oldDirections?.base || oldMotions.has(gameName) || bundle.inputs.has(path) ||
          !(oldBundle ?? baseFiles).has(path)) continue
      file(path, path, null, 1, null)
      choices.push({ kind: 'removed-direction', id: 'removed-direction:' + path, gameName, direction, path })
    }
    for (const [name, motion] of Object.entries(current?.motions ?? {})) {
      if (oldMotions.has(name) || motion.of === '기준그림') continue
      motions.push({ motionId: null, state: 'game-only', gameName: name, bundleName: null,
        gameFrames: frameCount(motion), bundleFrames: null, frameMap: null })
    }
    for (const path of bundle.inputs.keys()) {
      if (!matched.has(path)) file(path, path, null, null, null)
    }
    if (prior) {
      for (const path of existingPaths(registrationPath(game, dir).path)) {
        if (!matched.has(path) && path !== 'asset.json') file(path, path, null, null, null, null, false)
      }
    }
    const incomingSheets = new Set([...bundle.directionPictures.keys(), ...Array.from(bundle.motions.values(), motion => motion.path)])
    if (shadowChanged) {
      // A sheet kept on a previous update is now game-owned, but still indexed in the game layout.
      const names = [...Object.keys(current.motions), ...oldMotions.keys(), ...(oldDirections?.drawn ?? []).map(directionName)]
      const installedSheets = new Set(names.map(name => name + '.png'))
      const remaining = files.filter(row => row.game && installedSheets.has(row.path) && !incomingSheets.has(row.path))
      checkShadowReplacement(remaining, motions)
    }
    files.unshift({ path: 'asset.json', state: comparison(baseFiles.get('asset.json') ?? null, fileHash(readAsset('asset.json')),
      bundle.hashes['asset.json'], oldBundle?.get('asset.json')), base: baseFiles.get('asset.json') ?? null,
      game: fileHash(readAsset('asset.json')), bundle: bundle.hashes['asset.json'], motion: null, images: null, pixels: null })
    for (const row of files) {
      const shadowChoice = shadowChanged && incomingSheets.has(row.path)
      if (row.path !== 'asset.json' && (row.state === 'both-changed' || (shadowChoice && row.state === 'game-changed')) &&
          !choices.some(choice => choice.kind === 'lost-frames' && choice.gameName === row.motion)) {
        choices.push({ kind: 'file', id: 'file:' + row.path, path: row.path, motion: row.motion, pixels: row.pixels,
          ...(shadowChoice ? shadowKeep : {}) })
      }
    }
  }
  const settings = readSettings(game)
  const basePicture = picture(bundle.inputs.get(basePng), join(folder, basePng), 1)
  const heightGroundY = bundle.bakedShadow ? bundle.groundY : undefined
  const height = opaqueHeight(basePicture, heightGroundY) ?? (heightGroundY === undefined
    ? bundle.motions.get('기준그림')!.motion.frameHeight : heightGroundY + 1)
  const library = bundle.targetProfile ? dirname(dirname(dirname(folder)))
    : 'aixelLibrary' in settings && typeof settings.aixelLibrary === 'string' && settings.aixelLibrary ? settings.aixelLibrary : dirname(dirname(folder))
  const origin = bundle.profile
  let referenceHeight: unknown
  let creationHeight = bundle.bodyPersonHeight ?? bundle.creationHeight ?? null
  let profileHash: string | null = null
  if (origin && safeRegistrationPath(origin.gameId) && !origin.gameId.includes('/') && (!bundle.targetProfile || creationHeight === null)) {
    try {
      const bytes = registrationBytes(library, 'profiles/' + origin.gameId + '.json')
      const profile: unknown = bytes === null ? null : JSON.parse(bytes.toString('utf8'))
      if (isRecord(profile) && profile.gameId === origin.gameId) {
        referenceHeight = profile.referenceHeight
        if (creationHeight === null && profile.version === origin.version && isGameScale(referenceHeight)) creationHeight = referenceHeight
      }
      profileHash = fileHash(bytes)
    } catch { /* A missing creation profile leaves only the measured picture. */ }
    creationHeight ??= recordedCreationHeight(library, bundle)
  }
  const bodyHeightRatio = bundle.rig.body === 'quadruped' ? 0.5 : 1
  // W75 fallback: scale to the body's requested multiple of the reference height, using its height or length.
  const sized = 'bodySize' in bundle ? bundle.bodySize : undefined
  const measured = sized?.measure === 'length' ? opaqueLongSide(basePicture) ?? height : height
  const firstScale = (reference: number) => sized ? reference * sized.times / measured : reference / height * bodyHeightRatio
  const gameMake = () => getGameMake(productionSettings(game))
  const gameHeight = () => gameReferenceHeight(gameMake())
  let camera: ReturnType<typeof gameMake>['view'] | undefined
  try { camera = gameMake().view } catch { /* Older games may not have usable room settings. */ }
  let suggestedScale = 1
  let scaleWhy: string | undefined
  const changedHeight = (target: number, made: number) => `만들 때 기준 키 ${made}px → 이 게임 ${target}px`
  const fitted = (reference: number) => sized
    ? `${sized.measure === 'length' ? '몸길이' : '키'} ${measured}px를 기준 키 ${reference}px의 ${sized.times}배로 맞춤`
    : `만들 때 기준 키 기록 없음 · 그림 키 ${height}px를 기준 키 ${reference}px${bodyHeightRatio === 1 ? '로' : '의 절반으로'} 맞춤`
  if (bundle.targetProfile) {
    // A tall boss or short animal must keep its proportion to a person in the new game.
    const targetHeight = gameHeight()
    suggestedScale = creationHeight === null ? firstScale(targetHeight) : targetHeight / creationHeight
    scaleWhy = creationHeight === null ? fitted(targetHeight) : changedHeight(targetHeight, creationHeight)
  } else {
    // Older bundles keep their profile-based sizing rules.
    if (sized && !isGameScale(referenceHeight)) referenceHeight = gameHeight()
    let currentHeight: number | null = null
    if (!prior && creationHeight !== null) {
      try { currentHeight = gameHeight() } catch { /* Keep the profile-based suggestion. */ }
    }
    if (creationHeight !== null && currentHeight !== null && (!sized || creationHeight === currentHeight)) {
      // The drawn size was chosen against this height, so only a changed height scales it (a 264px boss stays 264px).
      suggestedScale = currentHeight / creationHeight
      scaleWhy = changedHeight(currentHeight, creationHeight)
    } else if (isGameScale(referenceHeight)) {
      suggestedScale = firstScale(referenceHeight)
      scaleWhy = fitted(referenceHeight)
    }
  }
  // Assigning a new sheet to an existing name keeps its insertion position in persist().
  const previewOrder = new Set([...Object.keys(current?.motions ?? {}), ...bundle.motions.keys()])
  const gameMotions = [...bundle.motions].map(([name, { motion }]) => ({ name, of: motion.of, dir: motion.dir }))
  for (const { direction } of bundle.directionPictures.values()) {
    gameMotions.push({ name: directionName(direction), of: '기준그림', dir: direction })
  }
  const motionNames = characterMotionsForPlay(game)
  const walks = !!findMotionFor(gameMotions, 'walk')
  const role = bundle.goal === 'move' && walks ? 'player' : 'enemy'
  // The hero is a person of this game: whole steps keep the pixels even. Others keep their proportion to a person.
  const other = { gameScale: suggestedScale, ...(scaleWhy && suggestedScale !== 1 ? { why: scaleWhy } : {}) }
  let hero: typeof other = other
  if (!prior && bodyHeightRatio === 1 && sized?.measure !== 'length') {
    try {
      const reference = gameHeight()
      const gameScale = Math.max(1, Math.round(reference / height))
      hero = { gameScale, why: `그림 키 ${height}px · 이 게임 기준 키 ${reference}px에 가장 가까운 ${gameScale}배` }
    } catch { /* Older games may not have usable room settings: keep the suggestion above. */ }
  }
  const size = role === 'player' ? hero : other
  const long = bundle.rig.body === 'quadruped' || sized?.measure === 'length'
  const bodySheet = (name: string): BodySheet | null => {
    const { path, motion } = bundle.motions.get(name)!, drawn = picture(bundle.inputs.get(path), path, motion.frameCount)
    const row = (motion.partRig as { groundY?: number } | undefined)?.groundY ?? (name === '기준그림' ? bundle.baseDirectionGroundY : motion.directionGroundY)
    return drawn && { data: drawn.png.data, frameWidth: motion.frameWidth, frameHeight: motion.frameHeight, frameCount: motion.frameCount,
      feet: isGroundY(row, motion.frameHeight) ? row : motion.frameHeight }
  }
  // Later only for a new motion of a character whose boxes were made this way.
  const standing = camera && (!prior || areBodyBoxes(current?.motions['기준그림']?.hurtboxes)) ? bodySheet('기준그림') : null
  const hurt = standing && bodyBoxes(standing, new Map([...bundle.motions.keys()].flatMap(name => {
    const sheet = bodySheet(name)
    return sheet ? [[name, sheet] as const] : []
  })), long)
  const registered = prior ? null : registeredAssets(game)
  const players = registered?.assets.filter(({ kind, name }) => {
    if (kind !== 'character' || registered.characterDir === null) return false
    const bytes = read(relative(game, resolve(game, registered.characterDir, name, 'asset.json')).split(sep).join('/'))
    try { return bytes !== null && JSON.parse(bytes.toString('utf8'))?.role === 'player' } catch { return false }
  }).length ?? 0
  const goalWhy = bundle.goal === 'move' ? `움직임까지 · 걷기 ${walks ? '있음' : '없음'}` :
    bundle.goal === 'stand' ? '서 있기만' : '모름'
  const notes = previous?.handEditFiles.length ? [migrationHandEditNote] : []
  const viewLabel = (id: string) => CAMERA_VIEWS.find((view) => view.id === id)?.label ?? id
  if (camera && bundle.sourceCamera && bundle.sourceCamera !== camera) {
    notes.push(`캐릭터와 현재 게임의 시점이 다릅니다 (${viewLabel(bundle.sourceCamera)} → ${viewLabel(camera)}).`)
  }
  if (camera && bundle.targetCamera && bundle.targetCamera !== camera) {
    notes.push(`보낸 뒤 게임의 시점이 바뀌었습니다 (${viewLabel(bundle.targetCamera)} → ${viewLabel(camera)}).`)
  }
  if (bundle.targetProfile && !prior && !Number.isInteger(size.gameScale)) notes.push('표시 배율이 정수배가 아니어서 픽셀이 고르지 않게 보일 수 있습니다.')
  if (motions.some(pair => pair.gameName && pair.bundleName && pair.gameName !== pair.bundleName)) read(CHARACTER_SETTINGS_FILE)
  const plan = {
    status: previous?.same ? 'same' : prior ? 'update' : 'first-install',
    why: null, source, name: bundle.name, kind: 'character', bundle: folder, exportedAt: bundle.exportedAt,
    installed: prior ? { asset: gameAsset, dir, exportVersion: prior.version, displayName: keptValues.displayName,
      importedAt: previous?.record.updatedAt ?? migrated?.migratedAt ?? '', base: previous ? 'import' : 'migrate' } : null,
    bundleSummary: { base: basePicture?.ref ?? null,
      motions: [...previewOrder].filter(name => bundle.motions.has(name)).map(name => {
        const { path, motion } = bundle.motions.get(name)!
        return { name, frames: motion.frameCount, ...(motion.of ? { of: motion.of } : {}),
          sheet: { path: join(folder, path), frameWidth: motion.frameWidth, frameHeight: motion.frameHeight, frameCount: motion.frameCount },
          ...(motion.durations ? { durations: motion.durations } : {}) }
      }),
      gameConnection: gameConnection(gameMotions, bundle.directions, motionNames, camera === 'side'),
      ...(!prior && heightGroundY !== undefined ? { bodyHeight: height } : {}),
      colors: bundle.palette?.colors.length ?? 0, ...(sized?.measure === 'length' ? { measure: 'length' as const } : {}) },
    files, motions, choices, gameKeeps: prior ? { ...keptValues, rooms } : null,
    ...(shadowChanged && !previous?.same ? { shadowChange: bundle.bakedShadow
      ? '이번 묶음에만 발밑 그림자가 있습니다. 가져오면 그림자가 있는 그림으로 교체하고 발 줄도 함께 바꿉니다.'
      : '게임 쪽에만 발밑 그림자가 있습니다. 가져오면 그림자가 없는 그림으로 교체하고 발 줄도 함께 바꿉니다.' } : {}),
    ...(notes.length ? { notes } : {}),
    ...(!prior ? { ...(size.why && { scaleWhy: size.why }), roleScales: { player: hero, other } } : {}),
    ...(hurt ? { bodyBoxes: hurt, bodyView: camera === 'side' ? 'side' : 'top' } : {}),
    ...(!prior ? { roleWhy: `aixel 목표 ${goalWhy}${players ? ` · 게임에 주인공 ${players}명 있음` : ''}` } : {}),
    suggested: prior ? null : { displayName: bundle.name, role, gameScale: size.gameScale }
  } satisfies Omit<AixelImportPlan, 'planHash'>
  const checks = [...(previous?.checks ?? []), ...(migrated ? [migrated.check] : []),
    ...[...reads].map(([path, bytes]) => ({ path, hash: fileHash(bytes) }))].sort((a, b) => a.path.localeCompare(b.path))
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, manifest: fileHash(registrationBytes(folder, 'export.json')),
    profileHash, motionNames, checks, plan }))
  return { plan: { ...plan, planHash }, previous, migrated, current, previousHand, dir, maker, asset, gameAsset, bundle,
    checks, settingsHash, read, readAsset, basis, frameMoves, skills, camera, motionNames, shadowChanged }
}

type ImportContext = ReturnType<typeof buildCharacterPlan>

function buildPlan(folder: string, game: string, bundle: AixelBundle) {
  if (bundle.kind === 'effect-set') return { kind: 'set' as const, context: buildSetPlan(folder, game, bundle) }
  if (bundle.kind === 'background') throw new Error('배경은 방에서 놓습니다. 방의 「방 그림」에서 고르세요.')
  return bundle.kind === 'character'
    ? { kind: 'character' as const, context: buildCharacterPlan(folder, game, bundle) }
    : 'materials' in bundle ? { kind: 'tile' as const, context: buildTilePlan(folder, game, bundle) }
      : bundle.kind === 'effect' && bundle.mode !== 'sheet'
        ? { kind: 'values' as const, context: buildValueEffectPlan(folder, game, bundle) }
        : { kind: 'other' as const, context: buildKindPlan(folder, game, bundle) }
}

function recoveryAsset(game: string, path: string, id: string) {
  const journal = registrationJson(game, path)
  return isRecord(journal) && journal.kind === 'effect' ? aixelEffectName(id) : aixelAssetName(id)
}

function recover(game: string, id: string) {
  if (migrationReservation(game, { assetId: id })) throw new Error(migrationBusyText)
  const maker = aixelMaker(id)
  const pending = pendingRegistration(game, maker)
  if (pending) recoverRegistration(game, maker, recoveryAsset(game, pending, id), pending)
}

export function recoverAixelImports(game: string): { assetId: string; state: 'complete' | 'restored' }[] {
  const recovered: { assetId: string; state: 'complete' | 'restored' }[] = []
  if (!directoryExists(game)) {
    console.info('게임 폴더가 없어 중단된 aixel 가져오기 복구를 건너뜁니다.', game)
    return recovered
  }
  for (const path of registrationJournalPaths(game)) {
    try {
      const journal = registrationJson(game, path)
      if (!isRecord(journal) || journal.migration || journal.state === 'complete' || journal.state === 'restored' ||
          typeof journal.maker !== 'string') continue
      const assetId = aixelMakerAsset(journal.maker)
      if (!assetId) continue
      const { state } = recoverRegistration(game, journal.maker, recoveryAsset(game, path, assetId), path)
      recovered.push({ assetId, state })
    } catch (error) {
      console.warn('중단된 aixel 가져오기를 복구하지 못했습니다.', join(game, path), errorText(error))
    }
  }
  return recovered
}

function bundleIds(bundle: AixelBundle): string[] {
  return [bundle.source.assetId, ...(bundle.kind === 'effect-set' ? bundle.members.keys() : [])]
}

function comparisonSnapshot(built: ReturnType<typeof buildPlan>, manifestHash: string | null) {
  const { context } = built
  const files = built.kind === 'set'
    ? [built.context.setCheck, ...built.context.members.flatMap(member => member.context.checks)]
    : built.context.checks
  return { bundleHash: context.bundle.hash, manifestHash, files: Array.from(new Map(files.map(file => [file.path, file])).values()) }
}

function staleComparison(before: AixelImportApply['comparison'], after: ReturnType<typeof comparisonSnapshot>): AixelImportResult {
  const retry = '계획을 다시 읽으세요.'
  const changes: string[] = []
  if (!isRecord(before) || !Array.isArray(before.files)) {
    return { status: 'stale', why: '계획을 본 뒤 게임 파일이나 묶음이 바뀌었습니다. ' + retry }
  }
  if (before.manifestHash !== after.manifestHash) changes.push('aixel 묶음의 export.json 변경')
  else if (before.bundleHash !== after.bundleHash) changes.push('aixel 묶음 내용 변경')
  const old = new Map(before.files.filter(file => isRecord(file) && typeof file.path === 'string')
    .map(file => [file.path, file.hash]))
  const current = new Map(after.files.map(file => [file.path, file.hash]))
  const gameChanges = [...new Set([...old.keys(), ...current.keys()])].flatMap(path => {
    const from = old.get(path) ?? null
    const to = current.get(path) ?? null
    return from === to ? [] : [path + (from === null ? ' 추가' : to === null ? ' 삭제' : ' 변경')]
  })
  changes.push(...gameChanges.slice(0, 8))
  if (gameChanges.length > 8) changes.push('그 외 ' + (gameChanges.length - 8) + '개')
  return { status: 'stale', why: changes.length ? changes.join(' · ') + '. ' + retry : '비교 결과가 바뀌었습니다. ' + retry,
    gameChanged: gameChanges.length > 0 }
}

export type ImportReceiver = Pick<import('../../shared/types').GameEntry, 'id' | 'aixelLibrary'>

function checkGameArt(game: string, bundle: Extract<AixelBundle, { kind: 'character' }>) {
  if (!bundle.targetCamera) return
  getGameMake(productionSettings(game))
  const { palette, paletteIssue } = readPalette(game, readSettings(game).palette)
  if (paletteIssue) throw new Error('게임 팔레트를 확인하세요. ' + paletteIssue)
  if (!palette) return
  const allowed = new Set(palette.map(color => Number.parseInt(color.slice(1), 16)))
  for (const [path, bytes] of bundle.inputs) {
    const { data } = readImage(bytes, path)
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue
      const rgb = data[i] << 16 | data[i + 1] << 8 | data[i + 2]
      if (!allowed.has(rgb)) throw new Error(path + '에 현재 게임 팔레트 밖 색이 있습니다. 색을 맞춘 뒤 다시 보내세요.')
    }
  }
}

function checkReceiver(folder: string, game: string, bundle: AixelBundle, receiver?: ImportReceiver): string | undefined {
  const target = 'targetProfile' in bundle ? bundle.targetProfile : undefined
  if (bundle.kind !== 'character' && !target) return
  const identity = receiver ? undefined : readGameIdentity(game)
  const id = receiver?.id ?? (identity && identityBelongsHere(identity.folder, game) ? identity.id : undefined)
  if (target && !id) throw new Error('받는 게임을 확인할 수 없습니다. 먼저 Workbench에 게임을 등록하세요.')
  if (target && target.gameId !== id) throw new Error('다른 게임에 보낸 묶음입니다.')
  if (!target && basename(dirname(dirname(folder))) === 'exports-by-game') throw new Error('받는 게임 표시가 없는 묶음입니다.')
  if (!id && !receiver) {
    if (bundle.profile) return '옛 묶음의 제작 게임(' + bundle.profile.gameId + ')과 현재 게임이 같은지 확인하지 못했습니다. Workbench에 게임을 등록하면 확인할 수 있습니다.'
    return
  }
  if (!target && bundle.profile && bundle.profile.gameId !== id) throw new Error('다른 게임에 보낸 묶음입니다.')
  if (!safeRegistrationPath(id) || id.includes('/') || (receiver && !receiver.aixelLibrary)) throw new Error('받는 게임과 라이브러리를 확인하세요.')
  const library = receiver?.aixelLibrary ? realpathSync(receiver.aixelLibrary) : target ? dirname(dirname(dirname(folder))) : dirname(dirname(folder))
  const dedicated = join(library, 'exports-by-game', id, bundle.source.assetId)
  const previous = () => interruptedBundles(library, id).get(bundle.source.assetId)?.folder
  if (target) {
    if (folder !== dedicated && folder !== previous()) throw new Error('묶음 경로와 받는 게임이 다릅니다.')
    if (bundle.kind === 'character') checkGameArt(game, bundle)
    return
  }
  if (folder.startsWith(join(library, 'exports-by-game') + sep)) throw new Error('받는 게임 표시가 없는 묶음입니다.')
  let latest: unknown
  try { latest = registrationJson(library, 'exports-by-game/' + id + '/' + bundle.source.assetId + '/export.json') }
  catch (error) { if (!(error instanceof SyntaxError)) throw error }
  if (listedBundle(latest, bundle.source.assetId, id) || previous()) {
    throw new Error('이 게임에 새로 보낸 묶음이 있습니다. 목록을 다시 읽어 주세요.')
  }
}

export function planAixelImport(bundle: string, game: string, receiver?: ImportReceiver): AixelImportPlan {
  let origin: ReturnType<typeof readAixelBundle> | undefined
  let header: ReturnType<typeof aixelBundleHeader> = null
  try {
    const folder = realpathSync(bundle)
    const bytes = registrationBytes(folder, 'export.json')
    const manifest: unknown = bytes ? JSON.parse(bytes.toString('utf8')) : null
    header = aixelBundleHeader(folder, manifest)
    origin = readAixelBundle(folder, manifest)
    const warning = checkReceiver(folder, game, origin, receiver)
    for (const id of bundleIds(origin)) recover(game, id)
    const built = buildPlan(folder, realpathSync(game), origin)
    const plan: AixelImportPlan = built.context.plan
    if (warning) plan.notes = [...(plan.notes ?? []), warning]
    return { ...plan, comparison: comparisonSnapshot(built, fileHash(bytes)) }
  } catch (error) {
    return { status: 'blocked', why: errorText(error), planHash: '', bundle, kind: header?.kind ?? 'character',
      source: header?.source ?? { type: 'asset-tool', libraryId: '', assetId: '', exportVersion: 0 },
      name: header?.name ?? basename(bundle), exportedAt: header?.exportedAt ?? null, installed: null,
      ...(!origin && { unreadableBundle: true }),
      bundleSummary: { base: null, motions: [], colors: 0 }, choices: [], motions: [], files: [],
      gameKeeps: null, suggested: null }
  }
}

function validAnswer(choice: AixelImportChoice, answer: AixelImportAnswer | undefined) {
  if (!answer || answer.kind !== choice.kind) return false
  switch (answer.kind) {
    case 'file': return answer.pick === 'take-bundle' ||
      (answer.pick === 'keep-game' && choice.kind === 'file' && !choice.keepGameDisabledReason)
    case 'item-made-for': return answer.pick === 'keep-game' || answer.pick === 'take-bundle'
    case 'item-poses': return answer.pick === 'delete' ||
      (answer.pick === 'keep' && choice.kind === 'item-poses' && !choice.keepGameDisabledReason)
    case 'effect-sheet': return choice.kind === 'effect-sheet' && !choice.disabledReason && answer.pick === 'update'
    case 'hand': return answer.pick === 'take-bundle' ||
      (answer.pick === 'keep-game' && choice.kind === 'hand' && !choice.keepGameDisabledReason)
    case 'removed-direction':
    case 'removed-motion': return answer.pick === 'keep' || answer.pick === 'delete'
    case 'lost-frames':
      if (answer.pick === 'keep-game') return choice.kind === 'lost-frames' && !choice.keepGameDisabledReason
      if (answer.pick === 'drop') return true
      if (answer.pick !== 'move' || choice.kind !== 'lost-frames' || !isRecord(answer.moves)) return false
      return Object.keys(answer.moves).length === choice.values.length && choice.values.every(({ id }) => {
        const value = answer.moves[id]
        return Object.hasOwn(answer.moves, id) && Number.isSafeInteger(value) && value >= 0 && value < choice.bundleFrames
      })
  }
}

function persist(game: string, context: ImportContext, answers: AixelImportApply['answers'], values: AixelGameValues | null,
  checkpoint?: (point: RegistrationCheckpoint) => void): AixelInstallResult {
  const { plan, current, previousHand, previous, migrated, dir, gameAsset, asset, maker, bundle, read, readAsset } = context
  const { source } = bundle
  const motions: Record<string, Record<string, unknown>> = Object.assign(Object.create(null), current?.motions)
  const layout: ReturnType<typeof readAixelLayout> = { version: 1, kind: 'character', ...current, motions }
  if (values) {
    layout.displayName = values.displayName.trim()
    if (values.role !== null) layout.role = values.role
    layout.gameScale = values.gameScale
  }
  const paletteFile = isRecord(current?.palette) && typeof current.palette.file === 'string' ? current.palette.file : null
  delete layout.directions
  if (bundle.palette) layout.palette = { ...bundle.palette, file: paletteFile }
  else if (paletteFile === null) delete layout.palette
  const priorDirections = readDirections(current?.directions)
  const directions = bundle.directions && structuredClone(bundle.directions)
  const removedDirections = plan.choices.filter(choice => choice.kind === 'removed-direction')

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
      sha256: hash, role: 'output', writer: 'make', source: path, origin: 'installed', state: 'active'
    } })
    if (path.toLowerCase().endsWith('.png')) {
      const basisPath = picturePath(maker, hash)
      const exists = read(basisPath)
      if (exists && fileHash(exists) !== hash) throw new Error('지난 설치 그림의 사본이 바뀌었습니다. ' + basisPath)
      if (!exists) add(basisPath, bytes, true)
    }
  }
  function keepDirectionPicture(row: AixelFileCompare, oldPath: string) {
    if (row.state === 'game-changed') return true
    if (row.state !== 'unchanged' || row.game === row.bundle) return false
    // Identical pixels can have different PNG bytes. Keep them only if the game edited or previously kept its copy.
    const lastBundle = (previous?.oldBundle ?? migrated?.bundleFiles)?.get(oldPath) ?? row.base
    return row.game !== row.base || row.base !== lastBundle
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
    const isBase = bundleName === '기준그림'
    const keepPicture = isBase && (directions || priorDirections) ? keepDirectionPicture(row, oldPath) :
      row.state === 'game-changed' || row.state === 'unchanged' && row.game !== row.bundle
    const useLocal = keepMotion || (!context.shadowChanged && !takeCut && keepPicture)
    const keepLayout = keepMotion || (useLocal && !fits)
    const updated = keepLayout ? { ...old } : mergeProductionMotion(old, motion)
    // A kept sheet can reuse only a rig recorded for those bytes and that frame layout.
    const rigMotion = useLocal && row.game !== row.bundle ? old : motion
    const rigHash = rigMotion === motion ? row.bundle : old?.partRigSheetSha256
    const bundleGroundY = isBase ? bundle.baseDirectionGroundY : motion.directionGroundY
    // PNG encoding changes can retain the local bytes without retaining the old foot row.
    const sameLayout = updated.frameWidth === motion.frameWidth && updated.frameHeight === motion.frameHeight &&
      updated.frameCount === motion.frameCount
    const groundY = useLocal && (row.state !== 'unchanged' || !sameLayout) ? old?.directionGroundY : bundleGroundY
    delete updated.directionGroundY
    if (typeof updated.frameHeight === 'number' && isGroundY(groundY, updated.frameHeight)) updated.directionGroundY = groundY
    delete updated.partRig
    delete updated.partRigSheetSha256
    if (rigMotion?.partRig && rigHash && rigHash === (useLocal ? row.game : row.bundle) &&
        rigMotion.frameCount === updated.frameCount && rigMotion.frameWidth === updated.frameWidth &&
        rigMotion.frameHeight === updated.frameHeight) {
      updated.partRig = rigMotion.partRig
      updated.partRigSheetSha256 = rigHash
    }
    const before = gameName ? previousHand(gameName) : undefined
    const moves = context.frameMoves.get(motionId)
    // Game values follow their cuts only into the new sheet; a kept game sheet keeps its frames.
    const follow = !useLocal && moves?.mapping.byId ? moves.mapping : undefined
    const preserveHand = hand?.pick === 'keep-game' ||
      (!hand && before && !sameHand(old?.hand, before.value) && sameHand(before.value, motion.hand))
    const picked = takeCut && cut.pick === 'move'
      ? (frame: number) => cut.moves[handFrameId(motionId, frame)] ?? null
      : undefined
    const oldHand = useLocal ? old?.hand : widenHand(old?.hand, old?.frameWidth, motion.frameWidth)
    if (!keepLayout && preserveHand) {
      checkLocalHand(updated, follow ? moveHand(oldHand, follow.at, motion.frameCount, picked) : oldHand, bundleName)
    } else if (follow && picked && lostHandFrames(old?.hand, follow.at).some(frame => picked(frame) !== null)) {
      checkLocalHand(updated, moveHand(oldHand, follow.at, motion.frameCount, picked, motion.hand ?? null), bundleName)
    }
    if (moves && (takeCut || follow)) {
      const at = moves.mapping.at
      const changes = new Map(takeCut && !areBodyBoxes(old?.hurtboxes) ? lostHurtboxes(old, at).map(({ index }) => [index, cut.pick === 'drop'
        ? { action: 'drop' as const } : { action: 'remap' as const, frame: cut.moves['hurtbox:' + motionId + ':' + index] }]) : [])
      if ((changes.size || follow) && Array.isArray(old?.hurtboxes) && !areBodyBoxes(old.hurtboxes)) updated.hurtboxes = editHurtboxes(old.hurtboxes, changes, follow?.at)
      for (const { path, frames } of moves.skills) {
        const answer = takeCut && frames.values.length ? cut : undefined
        if (answer || (follow && frames.moved)) frames.apply(skillEdits.get(path)!, answer)
      }
      if (follow && (JSON.stringify(updated.hurtboxes) !== JSON.stringify(old?.hurtboxes) || moves.skills.some(({ frames }) => frames.moved))) {
        received.push(bundleName + ' 동작에 붙인 게임 값을 같은 그림 컷 자리로 옮겼습니다.')
      }
    }
    const body = plan.bodyBoxes?.[bundleName]
    const feet = (updated.partRig as { groundY?: number } | undefined)?.groundY ?? (updated.directionGroundY as number | undefined)
    if (body && !old && !useLocal) updated.hurtboxes = standBodyBoxes(fitBodyBoxes(body, isAssetRole(layout.role) ? layout.role : null, isGameScale(layout.gameScale) ? layout.gameScale : 1, plan.bodyView ?? 'side'), feet)
    else if (!useLocal && areBodyBoxes(old?.hurtboxes)) updated.hurtboxes = standBodyBoxes(moveBodyBoxes(old.hurtboxes, moves?.mapping.at ?? (frame => frame), motion.frameCount), feet)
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
  const retainedDirections = new Set<DirectionId>()
  function indexDirection(direction: DirectionId, bytes: Buffer | null, source: 'game' | 'bundle', bundleGroundY?: number) {
    const name = directionName(direction)
    if (!bytes) {
      delete layout.motions[name]
      return
    }
    const { width, height } = readImage(bytes, name + '.png')
    const old = layout.motions[name]
    const fields = { frameWidth: width, frameHeight: height, frameCount: 1, of: '기준그림', dir: direction }
    const updated: Record<string, unknown> = old?.of === '기준그림' && old.frameCount === 1
      ? { ...old, ...fields }
      : mergeProductionMotion(old, productionMotion(name, fields))
    const groundY = source === 'game' ? old?.directionGroundY : bundleGroundY
    delete updated.directionGroundY
    if (isGroundY(groundY, height)) updated.directionGroundY = groundY
    layout.motions[name] = updated
  }
  for (const row of plan.files) {
    if (!bundle.inputs.has(row.path) || row.motion !== null) continue
    const picture = bundle.directionPictures.get(row.path)
    const keepPicture = picture ? keepDirectionPicture(row, row.path) :
      row.state === 'game-changed' || row.state === 'unchanged' && row.game !== row.bundle
    const useLocal = (keepPicture && !(picture && context.shadowChanged)) ||
      answers['file:' + row.path]?.pick === 'keep-game'
    const bytes = useLocal ? readAsset(row.path) : bundle.inputs.get(row.path)!
    install(row.path, bytes)
    if (picture) indexDirection(picture.direction, bytes, useLocal && row.state !== 'unchanged' ? 'game' : 'bundle', picture.groundY)
  }
  for (const choice of removedDirections) {
    if (answers[choice.id]?.pick === 'delete') {
      delete layout.motions[choice.gameName]
      add(choice.path, null)
      received.push(choice.gameName + ' 방향 그림을 지웠습니다.')
    } else {
      const bytes = readAsset(choice.path)
      indexDirection(choice.direction, bytes, 'game')
      if (bytes) retainedDirections.add(choice.direction)
      kept.push(choice.gameName + ' 방향 그림을 남겼습니다.')
    }
  }
  // A direction kept on an earlier import is now game-owned and remains available in the same direction set.
  for (const direction of priorDirections?.drawn ?? []) {
    const name = directionName(direction)
    if (direction !== priorDirections?.base && layout.motions[name]?.of === '기준그림' &&
        !bundle.directionPictures.has(name + '.png') && readAsset(name + '.png')) retainedDirections.add(direction)
  }
  const activeDirections = directions ?? (retainedDirections.size > 0 && priorDirections
    ? { ...priorDirections, drawn: [priorDirections.base], flip: { ...priorDirections.flip } } : undefined)
  if (activeDirections) {
    if (activeDirections.set === priorDirections?.set) {
      for (const direction of retainedDirections) {
        if (!activeDirections.drawn.includes(direction)) activeDirections.drawn.push(direction)
        delete activeDirections.flip[direction]
      }
    }
    activeDirections.drawn = activeDirections.drawn.filter(direction =>
      direction === activeDirections.base || Object.hasOwn(layout.motions, directionName(direction)))
    for (const [target, from] of Object.entries(activeDirections.flip)) {
      if (isDirectionId(target) && !activeDirections.drawn.includes(from)) delete activeDirections.flip[target]
    }
    layout.directions = activeDirections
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
  const settings = renames.size ? renamedCharacterMotions(read(CHARACTER_SETTINGS_FILE), gameAsset, renames) : undefined
  if (settings !== undefined) add(CHARACTER_SETTINGS_FILE, registrationJsonBytes(settings), true)
  for (const [hash, bytes] of context.basis) {
    const path = picturePath(maker, hash)
    if (!read(path)) add(path, bytes, true)
  }
  if (current) kept.push('게임에서 정한 표시 이름, 역할, 크기와 방 배치')
  if (plan.motions.some(pair => pair.state === 'game-only')) kept.push('게임에서 만든 동작')
  if (plan.files.some(file => file.state === 'game-owned')) kept.push('짝 그림과 게임 전용 파일')

  if (bundle.bakedShadow) layout.bakedShadow = true
  else delete layout.bakedShadow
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
    ...(previous?.record.aixelMigration || migrated ? { aixelMigration: true as const } : {}),
    ...(bundle.cutIds ? { aixelBundleCutIds: bundle.cutIds } : {}),
    ...(Object.keys(cutIds).length ? { aixelCutIds: cutIds } : {}),
    aixelTransactionFiles: Object.fromEntries([...writes.values()].filter(file => file.gamePath).map(file => [file.path, fileHash(file.bytes)])),
    aixelDeletedFiles: Object.fromEntries([...writes.values()].filter(file => !file.gamePath && file.bytes === null).map(file => [file.path, file.before]))
  } satisfies RegistrationV2 & Record<string, unknown>
  const markerBytes = registrationJsonBytes({
    ...(isRecord(marker) ? marker : {}), version: 1, sourceId, registrationId: id, source,
    rig: bundle.rig, motions: motionRefs, profile: bundle.profile, targetProfile: bundle.targetProfile,
    files: { 'asset.json': fileHash(layoutBytes), ...Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file.sha256])) }
  })
  add(REGISTRATION_MARKER, markerBytes)

  const installedMotions = Object.entries(layout.motions).flatMap(([name, entry]) => {
    const path = name + '.png'
    const bytes = writes.get(dir + '/' + path)?.bytes
    if (bytes === null || (bytes === undefined && !readAsset(path))) return []
    return [{ name, of: typeof entry.of === 'string' ? entry.of : undefined,
      dir: isDirectionId(entry.dir) ? entry.dir : undefined }]
  })
  const connection = gameConnection(installedMotions, activeDirections, context.motionNames, context.camera === 'side')
  const previousHash = context.checks.find(check => check.path === registrationRecordPath(maker))?.hash ?? null
  mkdirSync(registrationPath(game, maker).path, { recursive: true })
  const { picturesChanged } = executeRegistration(game, { maker, record, previousHash, destination: current ? 'existing' : 'absent', settingsHash: context.settingsHash,
    statusHash: null, makerLayoutHash: null, checks: context.checks.filter(check => !writes.has(check.path)), writes: [...writes.values()] }, checkpoint)
  return { status: current ? 'updated' : 'installed', dir, asset: gameAsset, from: plan.installed?.exportVersion ?? null,
    to: source.exportVersion, received, kept, picturesChanged, gameConnection: connection }
}

function apply(gameFolder: string, request: AixelImportApply, checkpoint?: (point: RegistrationCheckpoint) => void, receiver?: ImportReceiver): AixelInstallResult {
  let folder: string
  let game: string
  let bundle: ReturnType<typeof readAixelBundle>
  try {
    folder = realpathSync(request.bundle)
    game = realpathSync(gameFolder)
    bundle = readAixelBundle(folder)
    checkReceiver(folder, game, bundle, receiver)
  } catch (error) { return { status: 'stale', why: errorText(error) } }
  try {
    for (const id of bundleIds(bundle)) recover(game, id)
    return withRegistrationLock(game, undefined, undefined, () => {
      for (const id of bundleIds(bundle)) {
        if (migrationReservation(game, { assetId: id })) throw new Error(migrationBusyText)
        if (pendingRegistration(game, aixelMaker(id))) throw new Error('중단된 가져오기를 복원하려면 다시 시도하세요.')
      }
      let built: ReturnType<typeof buildPlan>
      try { built = buildPlan(folder, game, bundle) } catch (error) { return { status: 'stale', why: errorText(error) } }
      const { context } = built
      const { plan } = context
      if (plan.planHash !== request.planHash) {
        return staleComparison(request.comparison, comparisonSnapshot(built, fileHash(registrationBytes(folder, 'export.json'))))
      }
      if (plan.status === 'same') {
        if (built.kind === 'other' && built.context.plan.refreshDoorSet) {
          const { previous, aixelDoorSet, dir } = built.context
          const path = registrationPath(game, dir + '/' + REGISTRATION_MARKER).path
          writeJsonAtomic(path, { ...(isRecord(previous?.marker) ? previous.marker : {}), aixelDoorSet }, false)
        }
        return { status: 'already-installed', dir: context.dir, asset: context.gameAsset, from: bundle.source.exportVersion,
          to: bundle.source.exportVersion, received: [], kept: [] }
      }
      const submitted: AixelImportApply['answers'] = isRecord(request.answers) ? request.answers : {}
      const answers: AixelImportApply['answers'] = {}
      const missing: string[] = []
      for (const choice of plan.choices) {
        if (choice.kind === 'effect-sheet' && choice.withBundleOnly?.every(id => submitted[id]?.pick === 'keep-game')) continue
        if (validAnswer(choice, submitted[choice.id])) answers[choice.id] = submitted[choice.id]
        else if (choice.kind === 'item-made-for' && submitted[choice.id] === undefined) answers[choice.id] = { kind: 'item-made-for', pick: 'keep-game' }
        else if (choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion) && submitted[choice.id] === undefined) answers[choice.id] = { kind: 'file', pick: 'keep-game' }
        else missing.push(choice.id)
      }
      if (missing.length) return { status: 'needs-choices', missing, why: '가져오기에 필요한 선택을 마쳐 주세요.' }
      if (built.kind === 'set') return persistSet(game, built.context, answers, checkpoint)
      if (built.kind === 'tile') return persistTileKind(game, built.context, answers, checkpoint, request.roomApproval)
      if (built.kind === 'values') return persistValueEffect(game, built.context, answers, checkpoint)
      if (built.kind === 'other') return persistKind(game, built.context, answers, checkpoint, request.roomApproval)
      const values = plan.status === 'first-install' ? request.gameValues : null
      if (plan.status === 'first-install' && (!values || typeof values.displayName !== 'string' || !values.displayName.trim() ||
          (values.role !== null && !isAssetRole(values.role)) || !isGameScale(values.gameScale))) {
        return { status: 'needs-choices', missing: ['gameValues'], why: '표시 이름, 역할과 게임 크기를 확인하세요.' }
      }
      return persist(game, built.context, answers, values ?? null, checkpoint)
    })
  } catch (error) {
    if (checkpoint) throw error
    try { for (const id of bundleIds(bundle)) recover(game, id) } catch (recovery) { return failed(errorText(error) + ' ' + errorText(recovery)) }
    return failed(errorText(error))
  }
}

export function applyAixelImport(game: string, request: AixelImportApply, onPicturesChanged?: () => void, receiver?: ImportReceiver): AixelImportResult {
  const { picturesChanged, ...result } = apply(game, request, undefined, receiver)
  if (picturesChanged) onPicturesChanged?.()
  return result
}

export function importAixelBundle(folder: string, game: string, checkpoint?: (point: RegistrationCheckpoint) => void) {
  const plan = planAixelImport(folder, game)
  if (plan.status === 'blocked') throw new Error(plan.why ?? '묶음을 읽을 수 없습니다.')
  for (const note of plan.notes ?? []) console.warn(note)
  if (plan.choices.some(choice => choice.kind !== 'item-made-for' && !(choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion)))) throw new Error('가져오기 화면에서 다음 항목을 골라 주세요.\n' + JSON.stringify(plan.choices, null, 2))
  const result = apply(game, { bundle: plan.bundle, planHash: plan.planHash, comparison: plan.comparison, answers: {}, gameValues: plan.suggested ?? undefined }, checkpoint)
  if ('why' in result) throw new Error(result.why)
  const { status, dir } = result
  return status === 'updated' ? { status, dir, from: result.from, to: result.to } : { status, dir }
}
