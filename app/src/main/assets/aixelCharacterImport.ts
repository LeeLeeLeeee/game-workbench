import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type {
  AixelFileCompare, AixelGameValues, AixelImportApply,
  AixelImportChoice, AixelImportPlan, AixelMotionPair, AixelMotionUse
} from '../../shared/aixelImport'
import { STRIKE_ACTION, trailPartName } from '../../shared/aixelImport'
import { CHARACTER_SETTINGS_FILE, skillKeyLabel, readCharacterSettings, readCharacterSettingsFile } from '../../shared/characterSettings'
import { readWeaponsFile, WEAPONS_FILE } from '../../shared/weapons'
import { frameStart } from '../../shared/skillFeedback'
import { characterMotionsForPlay } from '../characterMotions'
import { renamedCharacterMotions } from '../characterSettings'
import { findMotionFor, gameConnection } from '../../shared/motionUse'
import { areBodyBoxes, bodyBoxes, fitBodyBoxes, moveBodyBoxes, standBodyBoxes, type BodySheet } from '../../shared/bodyBox'
import { registeredAssets } from './scan'
import { isDirectionId } from '../../shared/animation'
import { isAssetRole, isGameScale, type DirectionId } from '../../shared/contracts/assets'
import { sha256 } from '../infra/jsonStore'
import { isRecord, readSettings } from '../workbench'
import { rejoinMotions } from './aixelRejoin'
import { aixelAssetName, type AixelBundle } from './aixelBundle'
import { comparison, comparePixels, existingPaths, opaqueHeight, opaqueLongSide, picture, picturePath, samePixels, type AixelInstallResult } from './aixelFiles'
import { getGameMake, productionSettings } from '../productionFiles'
import { CAMERA_VIEWS, gameReferenceHeight } from '../../shared/maker/kinds'
import { migrationHandEditNote } from '../../shared/migration'
import { soundName } from './assetUses'
import { aixelMaker, readInstalledAixel, readMigratedAixel } from './aixelInstalled'
import {
  checkLocalHand, editHurtboxes, fileHash, frameMapping, handFitsMotion, handOnNewCuts, lostHandFrames, lostHurtboxes, lostSounds, mergeProductionMotion, moveHand, moveSounds, productionMotion,
  readAixelLayout, renameReactionMotions, sameHand, shiftHand
} from './aixelMerge'
import { isGroundY, readDirections } from './layout'
import {
  compareTrailKinds, compareTrailPart, keepTrailPart, keptTrailNumber, setTrailNumber, TRAIL_PARTS, trailKindName, trailNumberText, trailPath, type TrailVersions
} from './aixelTrail'
import { readMovementTrail, type MovementTrail } from '../../shared/snakeTrail'
import { skillKeys, trailWay } from '../../shared/characterStage'
import { usesSmoothHeight } from '../aixel/links'
import { applyStrike, compareStrikes, strikeMismatch } from './aixelStrike'
import { skillEntries, readyEntries } from './playAssets'
import { lostSkillFrames, movedSkillTimes, readAixelSkills } from './aixelSkills'
import { motionReferences } from './aixelRoomMotions'
import { registeredDirectoryForWrite } from './registeredDirectory'
import {
  OUTPUT_CONTRACT_VERSION, readImage, registrationBytes, registrationJson, registrationPath, safeRegistrationPath
} from './registrationOutput'
import {
  REGISTRATION_MARKER, registrationId, registrationRecordPath, type RegistrationV2
} from './registrationState'
import {
  executeRegistration, registrationJsonBytes,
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
const isModel = (motion: Record<string, unknown> | undefined) => motion?.pictureSource === 'model'
const soundCutId = (motionId: string, index: number) => 'sound-cut:' + motionId + ':' + index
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

function roomUsage(game: string, asset: string, read: (path: string) => Buffer | null,
  installed?: Map<string, Record<string, unknown>>) {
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
    installed?.set(entry.name, room)
    const count = room.actors.filter(actor => isRecord(actor) && actor.asset === asset).length
    result.rooms += Number(count > 0)
    result.placements += count
  }
  return result
}

function roomFolders(game: string, path: string) {
  const folder = registrationPath(game, path)
  if (!folder.stat?.isDirectory()) return []
  return readdirSync(folder.path, { withFileTypes: true }).filter(entry => entry.isDirectory() && safeRegistrationPath(entry.name))
    .map(entry => entry.name.normalize('NFC'))
}

// A versioned room stores the path in map.json. A published scene embeds the same map.
function readRoomMap(file: string, read: (path: string) => Buffer | null): unknown {
  const source = read(file)?.toString('utf8')
  if (!source) return undefined
  try {
    const embedded = file.endsWith('.tscn') ? source.match(/^map_json = (.+)$/m)?.[1] : undefined
    return JSON.parse(embedded ? JSON.parse(embedded) : source)
  } catch { return undefined }
}

function pinnedRoomPictures(game: string, asset: string, read: (path: string) => Buffer | null) {
  const uses = new Map<string, { file: string; label: string }[]>()
  const collect = (file: string, label: string) => {
    const map = readRoomMap(file, read)
    if (!isRecord(map) || !isRecord(map.actorAssets)) return
    const actor = map.actorAssets[asset]
    if (!isRecord(actor) || typeof actor.file !== 'string') return
    const entries = uses.get(actor.file) ?? []
    entries.push({ file, label })
    uses.set(actor.file, entries)
  }
  for (const room of roomFolders(game, 'generated/rooms')) {
    const dir = 'generated/rooms/' + room
    collect(dir + '/published.tscn', '방 · ' + room + ' (게시본)')
    for (const version of roomFolders(game, dir).filter(name => /^\d+$/.test(name))) {
      collect(dir + '/' + version + '/map.json', '방 · ' + room + ' (' + version + '판)')
    }
  }
  return uses
}

/** The character's own setting that moves it along its trail. */
function trailUses(bytes: Buffer | null, character: string, trail: MovementTrail): AixelMotionUse[] {
  if (!bytes) return []
  try {
    const all = readCharacterSettingsFile(JSON.parse(bytes.toString('utf8')))
    return Object.hasOwn(all, character) && all[character].trail?.enabled ? [{ file: CHARACTER_SETTINGS_FILE, label: trailWay(trail) }] : []
  } catch { return [] } // The game ignores a file it cannot read.
}

// A skill can be on a hero key and in an enemy's attack list at the same time. As in side_fight.gd, a room can give a boss
// phases of its own, a hand fights for the body it is on, and an enemy without a list picks by itself.
function strikeUsers(game: string, read: (path: string) => Buffer | null, asset: string, role: AixelGameValues['role']) {
  const json = (path: string): unknown => {
    const bytes = read(path)
    if (!bytes) return undefined
    try { return JSON.parse(bytes.toString('utf8')) } catch { return undefined } // The game ignores unreadable settings.
  }
  const all = readCharacterSettingsFile(json(CHARACTER_SETTINGS_FILE)), settings = all[asset]
  const characters = relative(game, dirname(registeredDirectoryForWrite(game, 'room'))).split(sep).join('/')
  const maps = [...roomFolders(game, 'generated/rooms').map(room => 'generated/rooms/' + room + '/published.tscn'),
    ...roomFolders(game, characters).map(room => characters + '/' + room + '/map.json')].map(file => readRoomMap(file, read))
  const foes = maps.flatMap(map => isRecord(map) && Array.isArray(map.actors) ? map.actors.filter(isRecord) : [])
    .filter(actor => actor.asset === asset && (actor.tag === 'enemy' || actor.tag === 'boss'))
  const phases = [settings?.phases, ...foes.filter(foe => foe.tag === 'boss' && isRecord(foe.override)).map(foe => readCharacterSettings(foe.override).phases)]
  const fights = role === 'enemy' || role === 'boss' || foes.length > 0 ||
    Object.values(all).some(body => body.parts?.some(part => part.character === asset))
  const player = new Set([...Object.values(settings?.keys ?? {}), settings?.auto,
    ...Object.values(readWeaponsFile(json(WEAPONS_FILE))).map(weapon => weapon.skill)])
  const enemy = new Set([...(settings?.attacks ?? []), ...phases.flatMap(list => list ?? []).flatMap(phase => phase.attacks)].map(attack => attack.skill))
  return (id: string) => {
    const known = player.has(id) || enemy.has(id)
    return { player: known ? player.has(id) : role === 'player',
      enemy: enemy.has(id) || fights && !settings?.attacks || !known && role !== 'player' }
  }
}

const trailSetChoice = 'file:trail-kinds'
const trailSetText = (trail: MovementTrail | null) => trail?.kind === 'walk' ? '보행 몸통·윗다리·아랫다리 그림과 연결점' : '뱀의 머리·몸통·꼬리 그림과 연결점'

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

function canvasShift(old: Record<string, unknown> | undefined, base: Record<string, unknown> | undefined,
  bundle: Extract<AixelBundle, { kind: 'character' }>, name: string, keptBase = false) {
  // A direction picture has the base picture's canvas and names only its own row.
  const direction = bundle.directionPictures.get(name + '.png')
  const next: { frameWidth: number; partRig?: unknown; directionGroundY?: number } = direction
    ? { frameWidth: bundle.motions.get('기준그림')!.motion.frameWidth, directionGroundY: direction.groundY } : bundle.motions.get(name)!.motion
  const width = old?.frameWidth
  const half = typeof width === 'number' ? (next.frameWidth - width) / 2 : 0
  if (!bundle.smooth || typeof width !== 'number' || typeof base?.frameWidth !== 'number' || typeof base.frameHeight !== 'number') {
    return { dx: Number.isInteger(half) ? half : 0, dy: 0, original: 0, boxes: false }
  }
  // Match Directions.widened_x, including an odd column on just one side.
  const center = (w: number, basis: number) => Math.floor(basis / 2) + Math.floor((w - basis) / 2)
  // The base picture the game will have: a motion without its own row stands on that one's.
  const basis = keptBase ? { frameWidth: base.frameWidth, frameHeight: base.frameHeight } : bundle.motions.get('기준그림')!.motion
  const dx = center(next.frameWidth, basis.frameWidth) - center(width, base.frameWidth)
  const row = (entry: { partRig?: unknown; directionGroundY?: unknown }) => isRecord(entry.partRig) && typeof entry.partRig.groundY === 'number'
    ? entry.partRig.groundY : typeof entry.directionGroundY === 'number' ? entry.directionGroundY : undefined
  const before = row(old!) ?? row(base) ?? base.frameHeight
  const after = (name === '기준그림' ? undefined : row(next)) ?? (keptBase ? row(base) : bundle.groundY) ?? basis.frameHeight
  const dy = after - before
  // The game reads a box without a row against the base picture's height, which may change too.
  return { dx, dy, original: base.frameHeight, boxes: dy !== 0 || basis.frameHeight !== base.frameHeight }
}

/** Custom boxes store foot-relative coordinates and the row they were drawn against. */
const shiftBoxes = (boxes: unknown, { dy, original }: { dy: number; original: number }): unknown => !Array.isArray(boxes) ? boxes : boxes.map((entry: unknown) => {
  if (!isRecord(entry) || !isRecord(entry.box)) return entry
  const y = typeof entry.box.groundY === 'number' ? entry.box.groundY : original
  return { ...entry, box: { ...entry.box, groundY: y + dy } }
})

export function buildCharacterPlan(folder: string, game: string, bundle: Extract<AixelBundle, { kind: 'character' }>, rejoins?: AixelImportApply['rejoins']) {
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
  // Pictures are compared with what aixel last sent, not with what the last import left in the game: an edit kept over any
  // number of updates is still an edit. A character just moved in by migrate has the game's own files as its basis.
  const pictureBasis = (path: string) => previous?.oldBundle?.get(path) ?? baseFiles.get(path) ?? null
  const oldMotions = prior?.motions ?? new Map<string, string>()
  const paths = prior && !previous?.same ? existingPaths(registrationPath(game, dir).path) : []
  const rejoin = rejoinMotions(bundle, folder, join(game, dir), paths, readAsset, previous?.same ? undefined : current, oldMotions, previous, rejoins)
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
  const trails: TrailVersions | null = bundle.trail && { bundle: bundle.trail, game: readMovementTrail(current?.trail),
    sent: previous?.oldTrail ?? null }
  // The moving parts of the game when this bundle leaves them out: what aixel last sent of them, for the record.
  let trailLeft: MovementTrail | null = null
  // The game moves another way than the bundle: all three pictures come from one side.
  let trailKinds: ReturnType<typeof compareTrailKinds> = null
  const sendsModel = [...bundle.motions.values()].some(({ motion }) => isModel(motion))
  const trailChoices = new Map<string, Pick<Extract<AixelImportChoice, { kind: 'file' }>, 'trail' | 'keepGameDisabledReason'>>()
  const mismatches = new Set<string>()
  const skills = prior && !previous?.same ? readAixelSkills(game, gameAsset, read) : []
  // Per motion ID: where the game's frames land and what that does to the skills on the motion.
  const frameMoves = new Map<string, { shift: ReturnType<typeof canvasShift>; mapping: ReturnType<typeof frameMapping>; skills: { path: string; frames: ReturnType<typeof lostSkillFrames> }[] }>()
  const keptValues = {
    displayName: typeof current?.displayName === 'string' ? current.displayName : gameAsset,
    role: isAssetRole(current?.role) ? current.role : null,
    gameScale: isGameScale(current?.gameScale) ? current.gameScale : 1
  }
  let users: ReturnType<typeof strikeUsers> | undefined
  const gameMake = () => getGameMake(productionSettings(game))
  let camera: ReturnType<typeof gameMake>['view'] | undefined
  try { camera = gameMake().view } catch { /* Older games may not have usable room settings. */ }
  const renames = new Map<string, string>()
  if (!previous?.same) for (const [name, { id }] of bundle.motions) {
    const from = oldNames.get(id)
    if (from && from !== name) renames.set(from, name)
  }
  const installed = new Map<string, Record<string, unknown>>()
  const rooms = prior ? roomUsage(game, gameAsset, read, renames.size ? installed : undefined) : { rooms: 0, placements: 0 }

  function file(path: string, oldPath: string, name: string | null, count: number | null, nextCount: number | null,
    oldCount = count, managed = true, original = pictureBasis(oldPath)) {
    matched.add(path)
    matched.add(oldPath)
    const local = readAsset(oldPath)
    const incoming = bundle.inputs.get(path)
    const localHash = fileHash(local)
    const incomingHash = fileHash(incoming ?? null)
    const exportedBefore = oldBundle ? oldBundle.get(oldPath) ?? null : original
    let state = managed ? comparison(original, localHash, incomingHash, exportedBefore) : 'game-owned'
    let images: AixelFileCompare['images'] = null
    let pixels: AixelFileCompare['pixels'] = null
    let gamePicture = null, nextPicture = null
    if (path.toLowerCase().endsWith('.png')) {
      gamePicture = picture(local, join(game, dir, oldPath), count, current?.display === 'smooth')
      nextPicture = picture(incoming, join(folder, rejoin.sourcePaths.get(path) ?? path), nextCount, bundle.smooth)
      const stored = original && managed ? read(picturePath(maker, original)) : null
      const savedPicture = original && stored && fileHash(stored) === original
        ? picture(stored, join(game, picturePath(maker, original)), oldCount, current?.display === 'smooth') : null
      const basePicture = savedPicture ?? (original && original === localHash ? picture(local, join(game, dir, oldPath), oldCount, current?.display === 'smooth') :
        original && original === incomingHash ? picture(incoming, join(folder, rejoin.sourcePaths.get(path) ?? path), oldCount, bundle.smooth) : null)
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
    return { row, gamePicture, nextPicture }
  }

  if (!previous?.same) {
    for (const [name, next] of bundle.motions) {
      const oldName = oldNames.get(next.id)
      const oldPath = oldName ? oldName + '.png' : next.path
      const local = oldName ? current?.motions[oldName] : undefined
      if (name !== oldName && !renames.has(name) && (Object.hasOwn(current?.motions ?? {}, name) || readAsset(next.path))) {
        throw new Error('새 동작 이름이 게임에 있는 동작이나 그림과 겹칩니다. ' + name)
      }
      const count = frameCount(local)
      const after = next.motion.frameCount
      const gameDurations = cutTimes(local?.durations, count)
      // The single basis picture keeps its game references even if its document was recreated.
      const singleBasis = name === '기준그림' && count === 1 && after === 1
      const oldCutIds = oldName && !singleBasis ? previous?.oldCutIds?.get(oldName) : undefined
      const gameModel = isModel(local), bundleModel = isModel(next.motion)
      const mapping = frameMapping(count, after, oldCutIds, next.cutIds, local !== undefined && (gameModel || bundleModel))
      const before = oldName ? oldLayout?.[oldName] : undefined
      const sentCount = oldName && pictureBasis(oldPath) !== baseFiles.get(oldPath) ? previous?.sentCutIds?.get(oldName)?.length : undefined
      const { row, gamePicture, nextPicture } = file(next.path, oldPath, oldName ?? name, count, after, sentCount ?? frameCount(isRecord(before) ? before : undefined) ?? count)
      const pair: AixelMotionPair = {
        motionId: next.id, gameName: oldName ?? null, bundleName: name, gameFrames: count, bundleFrames: after,
        ...(gameDurations && { gameDurations }),
        state: oldName === undefined ? 'new' : oldName !== name ? 'renamed' :
          row.state === 'unchanged' && JSON.stringify(local?.durations) === JSON.stringify(next.motion.durations) &&
            local?.loop === next.motion.loop ? 'same' : 'changed',
        frameMap: count === null ? null : Array.from({ length: count }, (_, index) => mapping.at(index)),
        ...(gameModel && { gameModel }), ...(bundleModel && { bundleModel })
      }
      motions.push(pair)
      if (!oldName) continue
      const layoutChanged = baseFiles.get('asset.json') !== fileHash(readAsset('asset.json'))
      const unrecorded = rejoin.unrecorded.has(next.id)
      const oldHand = unrecorded ? undefined : previousHand(oldName)
      const localHandChanged = unrecorded ? local?.hand != null : oldHand ? !sameHand(local?.hand, oldHand.value) : layoutChanged
      const usedBy = skills.filter(skill => skill.motion === oldName)
      // A locally retouched sheet still receives new timing and intent if the layout fits.
      const retouched = row.state === 'game-changed' && !shadowChanged
      const incoming = retouched ? gamePicture : nextPicture
      if (gamePicture && nextPicture && (row.state === 'bundle-changed' || row.state === 'both-changed')) {
        const direction = next.motion.dir ?? bundle.directions?.base ?? 'e'
        const base = typeof local?.of === 'string' ? local.of : oldName
        for (const skill of skills) {
          if (skill.motion !== base) continue
          if (strikeMismatch(skill.raw, gamePicture, nextPicture, direction, keptValues.gameScale, readSettings(game).view ?? 'side', mapping.byId ? mapping.at : frame => frame)) mismatches.add(skill.name)
        }
      }
      if (usedBy.length && local && gamePicture && incoming && incoming.ref.frameCount === after &&
          incoming.ref.frameWidth === next.motion.frameWidth && incoming.ref.frameHeight === next.motion.frameHeight) {
        const keepsCuts = retouched || row.state === 'unchanged' && row.game !== row.bundle
        users ??= strikeUsers(game, read, gameAsset, keptValues.role)
        const strikes = compareStrikes(usedBy, users,
          { sheet: gamePicture, motion: local, times: gameDurations, smooth: current?.display === 'smooth', base: readDirections(current?.directions)?.base },
          { sheet: incoming, motion: retouched ? { ...local, frameIntents: next.motion.frameIntents } : next.motion,
            times: next.motion.durations, smooth: !!bundle.smooth, base: bundle.directions?.base },
          keptValues.gameScale, readSettings(game).view ?? 'side', keepsCuts || !mapping.byId ? frame => frame : mapping.at)
        if (strikes.length) {
          pair.strikes = strikes
          if (retouched) pair.keepsStrikePicture = true
          if (pair.state === 'same') pair.state = 'changed'
        }
      }
      if (gameModel) {
        if (gameDurations && next.motion.durations) {
          const times = usedBy.flatMap(skill => movedSkillTimes(skill, mapping.at, gameDurations, next.motion.durations!))
          if (times.length) pair.times = times
        }
        const shape = (motion: Record<string, unknown> | undefined) => ({ width: Number(motion?.frameWidth), height: Number(motion?.frameHeight),
          groundY: typeof motion?.directionGroundY === 'number' ? motion.directionGroundY : null })
        const game = shape(local), incoming = shape(next.motion)
        // The same columns added on both sides move the hand and the picture's middle together.
        if ((usedBy.length || localHandChanged) &&
            (game.height !== incoming.height || game.groundY !== incoming.groundY || (incoming.width - game.width) % 2 !== 0)) {
          pair.reshaped = { game, bundle: incoming }
        }
      }
      const hurtboxes = areBodyBoxes(local?.hurtboxes) ? [] : lostHurtboxes(local, mapping.at)
      const references = usedBy
        .map(skill => ({ path: skill.path, frames: lostSkillFrames(skill, mapping, after) }))
      const shift = canvasShift(local, current?.motions.기준그림, bundle, name, files.some(({ path, state }) => path === '기준그림.png' && state === 'game-changed'))
      frameMoves.set(next.id, { mapping, skills: references, shift })
      // A hand position the game set on a cut that is gone is asked about like the other values.
      const hands = mapping.byId && localHandChanged ? lostHandFrames(local?.hand, mapping.at) : []
      const values = [
        ...hurtboxes.map(({ index, label, from, to }) => ({ id: 'hurtbox:' + next.id + ':' + index, where: 'hurtbox' as const,
          label: '피격 영역 · ' + label, file: dir + '/asset.json', from, to })),
        ...hands.map(frame => ({ id: handFrameId(next.id, frame), where: 'hand' as const, label: '손 위치',
          file: dir + '/asset.json', from: frame, to: frame })),
        ...lostSounds(local?.sounds, mapping.at).map(({ index, cut, sound }) => ({ id: soundCutId(next.id, index), where: 'motion-sound' as const,
          label: '컷 소리 · ' + soundName(game, sound), file: dir + '/asset.json', from: cut, to: cut })),
        ...references.flatMap(reference => reference.frames.values)
      ]
      const lostFrames = count === null ? [] : Array.from({ length: count }, (_, index) => index).filter(index => mapping.at(index) === null)
      // By cut ID a range can come apart with no cut removed, so it is asked about too.
      if (count !== null && (lostFrames.length || mapping.byId) && values.length) {
        choices.push({ kind: 'lost-frames', id: 'frames:' + next.id, motionId: next.id, gameName: oldName, gameFrames: count,
          bundleFrames: after, lostFrames, values, gameEditedSheet: row.game !== row.base && (row.pixels?.game ?? 1) > 0, ...shadowKeep })
      }
      // A hand kept from the game follows its cuts like the other frame values.
      const widened = shiftHand(local?.hand, shift.dx, shift.dy)
      const followedHand = mapping.byId ? moveHand(widened, mapping.at, after) : widened
      const movedHand = mapping.byId && isModel(local) ? handOnNewCuts(followedHand, next.motion.hand, mapping.at, count ?? 0) : followedHand
      const canKeepHand = handFitsMotion(next.motion, movedHand)
      const bundleHandChanged = !oldHand || !sameHand(oldHand.value, next.motion.hand)
      if (localHandChanged && !sameHand(movedHand, next.motion.hand) && (bundleHandChanged || !canKeepHand)) {
        choices.push({ kind: 'hand', id: 'hand:' + next.id, motionId: next.id, gameName: oldName,
          gameChange: '게임에서 손 위치를 바꿨습니다.',
          ...(!canKeepHand ? { keepGameDisabledReason: '게임의 손 위치가 aixel 묶음의 컷 수나 그림 크기에 맞지 않습니다.' } : {}) })
      }
    }
    let pinned: ReturnType<typeof pinnedRoomPictures> | undefined
    const base = readDirections(current?.directions)?.base
    const removed = new Map<string, Extract<AixelImportChoice, { kind: 'removed-motion' }>>()
    const parentOf = (name: string) => {
      const motion = current?.motions[name]
      return typeof motion?.of === 'string' && isDirectionId(motion.dir) ? motion.of : name
    }
    let bindings: ReturnType<typeof skillKeys> | undefined
    let nextAttack = false
    // The motion is still there after every 지우기: sent under this name, or a part of it is not aixel's to remove.
    const stays = (name: string) => bundle.motions.has(name) || [...bundle.motions.values()].some(({ motion }) => motion.of === name) ||
      Object.keys(current?.motions ?? {}).some(one => (one === name || parentOf(one) === name) &&
        !(oldMotions.has(one) && (leaving.has(one) || leaving.has(parentOf(one)))))
    const skillUse = (skill: typeof skills[number]): AixelMotionUse => {
      if (!bindings) {
        const bytes = read(CHARACTER_SETTINGS_FILE)
        let raw: unknown
        try { raw = bytes && JSON.parse(bytes.toString('utf8')) } catch { /* Same defaults as the skill list. */ }
        const assigned = readCharacterSettingsFile(raw)[gameAsset]?.keys
        const entries = assigned || keptValues.role !== 'player' ? [] : skillEntries(game)
        const ready = readyEntries(game, gameAsset, entries)
        bindings = skillKeys(ready, gameAsset, assigned)
        // Without keys of its own the hero's Z goes to the next attack that has its motion.
        nextAttack = skillKeys(entries.filter(entry => entry.skill && stays(entry.skill.motion) &&
          (ready.includes(entry) || bundle.motions.has(entry.skill.motion))), gameAsset, undefined).size > 0
      }
      const keys = bindings.get(skill.id)?.map(skillKeyLabel) ?? []
      return { file: skill.path, label: ['스킬', skill.name, ...keys].join(' · '),
        ...(keys.length && !nextAttack && !stays(skill.motion) && { lostKeys: keys }) }
    }
    const drawnAround = new Set(Object.keys(current?.motions ?? {}).filter(name => parentOf(name) !== name).map(parentOf))
    // Motions this bundle leaves out for the first time. Those kept from an earlier one are not asked about again.
    const leaving = new Set([...oldMotions].filter(([, id]) => !rejoin.retained.has(id) && !motions.some(pair => pair.motionId === id)).map(([name]) => name))
    for (const [name, id] of oldMotions) {
      if (motions.some(pair => pair.motionId === id)) continue
      const count = frameCount(current?.motions[name])
      file(name + '.png', name + '.png', name, count, null)
      motions.push({ motionId: id, state: 'removed', gameName: name, bundleName: null, gameFrames: count, bundleFrames: null, frameMap: null,
        ...(isModel(current?.motions[name]) && { gameModel: true }) })
      const local = current?.motions[name]
      const parent = parentOf(name)
      // A direction kept earlier has no motion to belong to once its base picture goes, so it goes or stays with it.
      if (!leaving.has(name) && !leaving.has(parent)) continue
      const facing = isDirectionId(local?.dir) ? local.dir : drawnAround.has(name) ? base : undefined
      const uses = skills.filter(skill => skill.motion === parent || skill.motion === name).map(skillUse)
      if (isRecord(current?.reactions)) {
        for (const [key, motion] of Object.entries(current.reactions)) {
          if (motion === parent || motion === name) uses.push({ file: dir + '/asset.json', label: '반응 · ' + key })
        }
      }
      pinned ??= pinnedRoomPictures(game, gameAsset, read)
      uses.push(...(pinned.get('res://' + dir + '/' + name + '.png') ?? []))
      let choice = removed.get(parent)
      if (!choice) {
        choice = { kind: 'removed-motion', id: 'removed:' + id, motionId: id, gameName: parent, uses: [], ...(isModel(local) && { model: true }) }
        removed.set(parent, choice)
        choices.push(choice)
      }
      if (!isModel(local)) delete choice.model
      if (facing) (choice.directions ??= []).push({ motionId: id, dir: facing })
      for (const use of uses) {
        if (!choice.uses.some(old => old.file === use.file && old.label === use.label)) choice.uses.push(use)
      }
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
    if (trails) {
      const taken = Object.keys(current?.motions ?? {}).find(name => TRAIL_PARTS.some(part => trailPath(part) === name.toLowerCase() + '.png'))
      if (taken) throw new Error('게임에 뱀이나 보행의 부위 그림과 이름이 같은 동작이 있습니다. 동작 이름을 바꾼 뒤 다시 가져오세요. ' + taken)
      const rows = TRAIL_PARTS.map(part => file(trailPath(part), trailPath(part), null, null, null, null, true, oldBundle?.get(trailPath(part)) ?? null).row)
      trailKinds = compareTrailKinds(rows, trails, readAsset)
      if (trailKinds) {
        const { state, kinds, keepGameDisabledReason } = trailKinds
        for (const row of rows) row.state = state
        if (state === 'both-changed') choices.push({ kind: 'file', id: trailSetChoice, path: trailPath('body'), motion: null, pixels: null,
          related: [trailPath('head'), trailPath('tail')], trailKinds: kinds, ...(keepGameDisabledReason && { keepGameDisabledReason }) })
      } else for (const [index, part] of TRAIL_PARTS.entries()) {
        const row = rows[index], { path } = row
        const { state, pointsDiffer, keepGameDisabledReason } = compareTrailPart(row, part, trails, readAsset(path))
        row.state = state
        trailChoices.set(path, { trail: { part, pointsDiffer, kind: trails.bundle.kind }, ...(keepGameDisabledReason && { keepGameDisabledReason }) })
      }
    } else if (previous?.oldTrail) {
      const rows = TRAIL_PARTS.map(part => file(trailPath(part), trailPath(part), null, null, null, null, true, oldBundle?.get(trailPath(part)) ?? null).row)
      if (current?.trail !== undefined || rows.some(row => row.game !== null)) trailLeft = previous.oldTrail
      // aixel never sends the trail with a 모형, so only a bundle of basic motions says that it was taken out.
      if (sendsModel || previous.trailKept) for (const row of rows) row.state = comparison(row.base, row.game, row.base)
      else if (trailLeft) {
        const left = readMovementTrail(current?.trail) ?? trailLeft
        choices.push({ kind: 'removed-trail', id: 'removed-trail', uses: trailUses(read(CHARACTER_SETTINGS_FILE), gameAsset, left),
          ...(left.kind === 'walk' && { walk: true }) })
      }
    }
    for (const path of bundle.inputs.keys()) {
      if (!matched.has(path)) file(path, path, null, null, null)
    }
    if (prior) {
      for (const path of paths) {
        if (!matched.has(path) && path !== 'asset.json') file(path, path, null, null, null, null, false)
      }
    }
    const incomingSheets = new Set([...bundle.directionPictures.keys(), ...Array.from(bundle.motions.values(), motion => motion.path)])
    if (shadowChanged) {
      // A sheet kept on a previous update is now game-owned, but still indexed in the game layout.
      const names = [...Object.keys(current.motions), ...oldMotions.keys(), ...(oldDirections?.drawn ?? []).map(directionName)]
      const installedSheets = new Set(names.map(name => name + '.png'))
      const remaining = files.filter(row => row.game && installedSheets.has(row.path) && !incomingSheets.has(row.path) &&
        // A 모형 is drawn over later; until then it stays without the shadow.
        !(row.motion && isModel(current.motions[row.motion])))
      checkShadowReplacement(remaining, motions)
    }
    files.unshift({ path: 'asset.json', state: comparison(baseFiles.get('asset.json') ?? null, fileHash(readAsset('asset.json')),
      bundle.hashes['asset.json'], oldBundle?.get('asset.json')), base: baseFiles.get('asset.json') ?? null,
      game: fileHash(readAsset('asset.json')), bundle: bundle.hashes['asset.json'], motion: null, images: null, pixels: null })
    for (const row of files) {
      const shadowChoice = shadowChanged && incomingSheets.has(row.path)
      if (row.path !== 'asset.json' && !(trailKinds && TRAIL_PARTS.some(part => trailPath(part) === row.path)) && (row.state === 'both-changed' || (shadowChoice && row.state === 'game-changed')) &&
          !choices.some(choice => choice.kind === 'lost-frames' && choice.gameName === row.motion)) {
        choices.push({ kind: 'file', id: 'file:' + row.path, path: row.path, motion: row.motion, pixels: row.pixels,
          ...(shadowChoice ? shadowKeep : {}), ...trailChoices.get(row.path) })
      }
    }
  }
  const basePicture = picture(bundle.inputs.get(basePng), join(folder, basePng), 1, bundle.smooth)
  const heightGroundY = bundle.bakedShadow ? bundle.groundY : undefined
  const height = opaqueHeight(basePicture, heightGroundY, bundle.smooth ? 64 : 1) ?? (heightGroundY === undefined
    ? bundle.motions.get('기준그림')!.motion.frameHeight : heightGroundY + 1)
  const library = bundle.targetProfile ? dirname(dirname(dirname(folder)))
    : dirname(dirname(folder))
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
  // Scale to the body's requested multiple of the reference height, using its height or length.
  const sized = 'bodySize' in bundle ? bundle.bodySize : undefined
  const measured = sized?.measure === 'length' ? opaqueLongSide(basePicture) ?? height : height
  const firstScale = (reference: number) => sized ? reference * sized.times / measured : reference / height * bodyHeightRatio
  const gameHeight = () => gameReferenceHeight(gameMake(), bundle.smooth === true && usesSmoothHeight(library))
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
  const registered = prior ? null : registeredAssets(game)
  const players = registered?.assets.filter(({ kind, name }) => {
    if (kind !== 'character' || registered.characterDir === null) return false
    const bytes = read(relative(game, resolve(game, registered.characterDir, name, 'asset.json')).split(sep).join('/'))
    try { return bytes !== null && JSON.parse(bytes.toString('utf8'))?.role === 'player' } catch { return false }
  }).length ?? 0
  const suggestPlayer = (!prior && players === 0) || (bundle.goal === 'move' && walks)
  const role = bundle.portrait ? 'portrait' : suggestPlayer ? 'player' : 'enemy'
  // The hero is a person of this game: whole steps keep pixel art even. Others keep their proportion to a person.
  const other = { gameScale: suggestedScale, ...(scaleWhy && suggestedScale !== 1 ? { why: scaleWhy } : {}) }
  let hero: typeof other = other
  if (!prior && bodyHeightRatio === 1 && sized?.measure !== 'length') {
    try {
      const reference = gameHeight()
      const gameScale = bundle.smooth ? reference / height : Math.max(1, Math.round(reference / height))
      hero = { gameScale, why: `그림 키 ${height}px · 이 게임 기준 키 ${reference}px에 가장 가까운 ${Number(gameScale.toPrecision(4))}배` }
    } catch { /* Older games may not have usable room settings: keep the suggestion above. */ }
  }
  const size: typeof other = role === 'portrait' ? { gameScale: 1 } : role === 'player' ? hero : other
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
  const goalWhy = bundle.goal === 'move' ? `움직임까지 · 걷기 ${walks ? '있음' : '없음'}` :
    bundle.goal === 'stand' ? '서 있기만' : '모름'
  const notes = previous?.handEditFiles.length ? [migrationHandEditNote] : []
  for (const name of mismatches) notes.push(name + ' · 그림과 상자가 다릅니다.')
  const viewLabel = (id: string) => CAMERA_VIEWS.find((view) => view.id === id)?.label ?? id
  if (camera && bundle.sourceCamera && bundle.sourceCamera !== camera) {
    notes.push(`캐릭터와 현재 게임의 시점이 다릅니다 (${viewLabel(bundle.sourceCamera)} → ${viewLabel(camera)}).`)
  }
  if (camera && bundle.targetCamera && bundle.targetCamera !== camera) {
    notes.push(`보낸 뒤 게임의 시점이 바뀌었습니다 (${viewLabel(bundle.targetCamera)} → ${viewLabel(camera)}).`)
  }
  if (trailKinds && trails?.game && trailKinds.state !== 'game-changed' && trailUses(read(CHARACTER_SETTINGS_FILE), gameAsset, trails.game).length) {
    notes.push(`게임에서 「${trailWay(trails.game)}」를 켜 두었습니다. aixel 묶음을 가져오면 「${trailWay(trails.bundle)}」로 바뀝니다. 가져온 뒤 캐릭터 화면에서 맞는 범위를 확인하세요.`)
  }
  const displayChanged = current !== undefined && !previous?.same && (current.display === 'smooth') !== bundle.smooth
  if (displayChanged) {
    notes.push(`캐릭터를 ${bundle.smooth ? '도트에서 매끈한 그림으로' : '매끈한 그림에서 도트로'} 바꿔 그립니다. 게임에서 고친 그림과 게임에서 만든 동작에도 함께 적용됩니다.`)
  }
  if (bundle.targetProfile && !prior && !bundle.smooth && !Number.isInteger(size.gameScale)) notes.push('표시 배율이 정수배가 아니어서 픽셀이 고르지 않게 보일 수 있습니다.')
  if (renames.size) read(CHARACTER_SETTINGS_FILE)
  const references = renames.size ? motionReferences(game, dir, gameAsset, renames, read, installed) : null
  if (references?.summary) notes.push(references.summary + '의 동작 이름도 함께 바꿉니다.')
  if (references?.problem) notes.push(references.problem)
  const plan = {
    status: previous?.same ? 'same' : prior ? 'update' : 'first-install',
    why: null, source, name: bundle.name, kind: 'character', bundle: folder, exportedAt: bundle.exportedAt,
    installed: prior ? { asset: gameAsset, dir, exportVersion: prior.version, displayName: keptValues.displayName,
      importedAt: previous?.record.updatedAt ?? migrated?.migratedAt ?? '', base: previous ? 'import' : 'migrate' } : null,
    bundleSummary: { ...(bundle.portrait && { portrait: bundle.portrait }), base: basePicture?.ref ?? null,
      motions: [...previewOrder].filter(name => bundle.motions.has(name)).map(name => {
        const { path, motion } = bundle.motions.get(name)!
        return { name, frames: motion.frameCount, ...(motion.hold !== undefined && { hold: motion.hold }), ...(motion.of ? { of: motion.of } : {}),
          sheet: { path: join(folder, rejoin.sourcePaths.get(path) ?? path), frameWidth: motion.frameWidth, frameHeight: motion.frameHeight, frameCount: motion.frameCount },
          ...(motion.durations ? { durations: motion.durations } : {}), ...(isModel(motion) && { model: true as const }) }
      }),
      gameConnection: gameConnection(gameMotions, bundle.directions, motionNames, camera === 'side'),
      ...((!prior && heightGroundY !== undefined) || bundle.smooth ? { bodyHeight: height } : {}),
      ...(bundle.trail ? { trail: { kind: bundle.trail.kind, count: bundle.trail.count, ...(bundle.trail.kind === 'walk' && { stride: bundle.trail.stride }), parts: TRAIL_PARTS.map(part => ({ part,
        picture: { path: join(folder, trailPath(part)), frameWidth: 0, frameHeight: 0, frameCount: 1 } })) } } : {}),
      colors: bundle.palette?.colors.length ?? 0, ...(sized?.measure === 'length' ? { measure: 'length' as const } : {}) },
    ...(current && Object.values(current.motions).some(m => Array.isArray(m.hurtboxes) && m.hurtboxes.length) && { hasHurtboxes: true }),
    ...(rejoins && { rejoins }),
    files, motions, choices, gameKeeps: prior ? { ...keptValues, rooms } : null,
    ...(shadowChanged && !previous?.same ? { shadowChange: bundle.bakedShadow
      ? '이번 묶음에만 발밑 그림자가 있습니다. 가져오면 그림자가 있는 그림으로 교체하고 발 줄도 함께 바꿉니다.'
      : '게임 쪽에만 발밑 그림자가 있습니다. 가져오면 그림자가 없는 그림으로 교체하고 발 줄도 함께 바꿉니다.' } : {}),
    ...(notes.length ? { notes } : {}),
    ...(!prior ? { ...(size.why && { scaleWhy: size.why }), roleScales: { player: hero, other } } : {}),
    ...(hurt ? { bodyBoxes: hurt, bodyView: camera === 'side' ? 'side' : 'top' } : {}),
    ...(!prior ? { roleWhy: bundle.portrait ? 'aixel 얼굴 그림' : `aixel 목표 ${goalWhy}${players ? ` · 게임에 주인공 ${players}명 있음` : ' · 게임에 주인공 없음'}` } : {}),
    suggested: prior ? null : { displayName: bundle.name, role, gameScale: size.gameScale }
  } satisfies Omit<AixelImportPlan, 'planHash'>
  const checks = [...(previous?.checks ?? []), ...(migrated ? [migrated.check] : []),
    ...[...reads].map(([path, bytes]) => ({ path, hash: fileHash(bytes) }))].sort((a, b) => a.path.localeCompare(b.path))
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, manifest: fileHash(registrationBytes(folder, 'export.json')),
    profileHash, motionNames, checks, plan }))
  return { plan: { ...plan, planHash }, rejoin, previous, migrated, current, previousHand, dir, maker, asset, gameAsset, bundle,
    checks, settingsHash, read, readAsset, renames, references, basis, frameMoves, skills, camera, motionNames, shadowChanged, trails, trailKinds, trailLeft, sendsModel }
}

type ImportContext = ReturnType<typeof buildCharacterPlan>

export function persistCharacter(game: string, context: ImportContext, answers: AixelImportApply['answers'], values: AixelGameValues | null,
  checkpoint?: (point: RegistrationCheckpoint) => void, strikes?: AixelImportApply['strikes']): AixelInstallResult {
  const { plan, current, previousHand, previous, migrated, dir, gameAsset, asset, maker, bundle, read, readAsset } = context
  const { source } = bundle
  const motions: Record<string, Record<string, unknown>> = Object.assign(Object.create(null), current?.motions)
  const layout: ReturnType<typeof readAixelLayout> = { version: 1, kind: 'character', ...current, motions }
  if (values) {
    layout.displayName = values.displayName.trim()
    if (values.role !== null) layout.role = values.role
    layout.gameScale = values.gameScale
  }
  if (bundle.portrait) layout.portrait = bundle.portrait
  else delete layout.portrait
  if (layout.role === 'portrait') layout.gameScale = 1
  const paletteFile = isRecord(current?.palette) && typeof current.palette.file === 'string' ? current.palette.file : null
  delete layout.directions
  if (bundle.palette) layout.palette = { ...bundle.palette, file: paletteFile }
  else if (paletteFile === null) delete layout.palette
  const priorDirections = readDirections(current?.directions)
  const directions = bundle.directions && structuredClone(bundle.directions)
  const removedDirections = plan.choices.filter(choice => choice.kind === 'removed-direction')
  const removalChoices = new Map<string, string>()
  for (const choice of plan.choices) {
    if (choice.kind !== 'removed-motion') continue
    removalChoices.set(choice.motionId, choice.id)
    for (const direction of choice.directions ?? []) removalChoices.set(direction.motionId, choice.id)
  }

  const writes = new Map<string, RegistrationWrite>()
  const files: RegistrationV2['files'] = {}
  const motionRefs: Record<string, { motionId: string }> = Object.create(null)
  // The cut IDs of the sheets the game now has: a kept game sheet keeps the IDs it was installed with.
  const cutIds: Record<string, string[]> = Object.create(null)
  const retained: string[] = []
  // Keep the last sent picture and hand as the comparison basis until the motion returns.
  const modelFiles: Record<string, string> = {}
  const modelHands: Record<string, unknown> = {}
  const retainedCuts: Record<string, string[]> = {}
  const keepCuts = (from: string, to: string) => {
    const ids = previous?.oldCutIds?.get(from)
    if (ids && frameCount(current?.motions[from]) === ids.length) cutIds[to] = ids
  }
  const { renames, references } = context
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

  const baseRow = plan.files.find(({ path }) => path === '기준그림.png')
  const baseId = bundle.motions.get('기준그림')!.id
  const keptBase = answers['file:기준그림.png']?.pick === 'keep-game' || answers['frames:' + baseId]?.pick === 'keep-game' ||
    (!context.shadowChanged && baseRow?.state === 'game-changed')

  for (const [name, motion] of Object.entries(layout.motions)) {
    if (typeof motion.of !== 'string' || !renames.has(motion.of)) continue
    layout.motions[name] = { ...motion, of: renames.get(motion.of) }
  }
  // The game's own normal map and albedo go with their picture.
  const companions = ['_n.png', '_albedo.png'].flatMap(end => [...renames].flatMap(([from, to]) => {
    const bytes = readAsset(from + end)
    return bytes && (renames.has(to) || !readAsset(to + end)) ? [{ from: from + end, to: to + end, bytes }] : []
  }))
  for (const from of [...renames.keys()].map(name => name + '.png').concat(companions.map(({ from }) => from))) add(from, null)
  for (const { to, bytes } of companions) install(to, bytes)
  for (const from of renames.keys()) delete layout.motions[from]
  for (const pair of plan.motions) {
    const { gameName, bundleName, motionId } = pair
    if (!motionId) continue
    const old = gameName ? current?.motions[gameName] : undefined
    if (!bundleName && gameName) {
      const removal = removalChoices.get(motionId)
      if (removal && answers[removal]?.pick === 'delete') {
        delete layout.motions[gameName]
        add(gameName + '.png', null)
        received.push(gameName + ' 동작을 지웠습니다.')
      } else {
        kept.push(gameName + ' 동작을 남겼습니다.')
        keepCuts(gameName, gameName)
        const sentCuts = previous?.sentCutIds?.get(gameName)
        if (!isModel(old)) {
          retained.push(motionId)
          if (sentCuts) retainedCuts[gameName] = sentCuts
        }
        motionRefs[gameName] = { motionId }
        install(gameName + '.png', readAsset(gameName + '.png'))
        const sent = previous?.oldBundle?.get(gameName + '.png')
        if (sent) modelFiles[gameName + '.png'] = sent
        modelHands[gameName] = previousHand(gameName)?.value ?? null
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
    if (keepLayout && typeof updated.of === 'string') updated.of = renames.get(updated.of) ?? updated.of
    // A kept sheet can reuse only a rig recorded for those bytes and that frame layout.
    const rigMotion = useLocal && row.game !== row.bundle ? old : motion
    const rigHash = rigMotion === motion ? row.bundle : old?.partRigSheetSha256
    const bundleGroundY = isBase ? bundle.baseDirectionGroundY : motion.directionGroundY
    // PNG encoding changes can retain the local bytes without retaining the old foot row.
    const sameLayout = updated.frameWidth === motion.frameWidth && updated.frameHeight === motion.frameHeight &&
      updated.frameCount === motion.frameCount
    const keepsPicture = useLocal && (row.state !== 'unchanged' || !sameLayout)
    const groundY = keepsPicture ? old?.directionGroundY : bundleGroundY
    delete updated.directionGroundY
    if (typeof updated.frameHeight === 'number' && isGroundY(groundY, updated.frameHeight)) updated.directionGroundY = groundY
    for (const field of ['strides', 'grounded', 'lifts'] as const) { // As measured on the picture that is installed.
      const value: unknown = (keepsPicture ? old : motion)?.[field]
      delete updated[field]
      if (Array.isArray(value) && value.length === updated.frameCount) updated[field] = value
    }
    delete updated.partRig
    delete updated.partRigSheetSha256
    delete updated.weaponless
    const extra = rigMotion?.weaponless
    if (isRecord(extra) && extra.sheetSha256 === (useLocal ? row.game : row.bundle) &&
        rigMotion?.frameCount === updated.frameCount && rigMotion?.frameWidth === updated.frameWidth &&
        rigMotion?.frameHeight === updated.frameHeight) updated.weaponless = extra
    if (rigMotion?.partRig && rigHash && rigHash === (useLocal ? row.game : row.bundle) &&
        rigMotion.frameCount === updated.frameCount && rigMotion.frameWidth === updated.frameWidth &&
        rigMotion.frameHeight === updated.frameHeight) {
      updated.partRig = rigMotion.partRig
      updated.partRigSheetSha256 = rigHash
    }
    if (keepLayout || useLocal && row.state !== 'unchanged') {
      delete updated.pictureSource
      if (isModel(old)) updated.pictureSource = 'model'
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
    const shift = (bundle.smooth ? keepsPicture : useLocal) || !moves ? undefined
      : bundle.smooth ? canvasShift(old, current?.motions.기준그림, bundle, bundleName, keptBase) : moves.shift
    const oldHand = shift ? shiftHand(old?.hand, shift.dx, shift.dy) : old?.hand
    if (!keepLayout && preserveHand) {
      const kept = follow ? moveHand(oldHand, follow.at, motion.frameCount, picked) : oldHand
      checkLocalHand(updated, follow && isModel(old) ? handOnNewCuts(kept, motion.hand, follow.at, Number(old?.frameCount)) : kept, bundleName)
    } else if (follow && picked && lostHandFrames(old?.hand, follow.at).some(frame => picked(frame) !== null)) {
      checkLocalHand(updated, moveHand(oldHand, follow.at, motion.frameCount, picked, motion.hand ?? null), bundleName)
    } else if (keepLayout && shift && old?.hand) checkLocalHand(updated, oldHand, bundleName)
    if (moves && (takeCut || follow)) {
      const at = moves.mapping.at
      const changes = new Map(takeCut && !areBodyBoxes(old?.hurtboxes) ? lostHurtboxes(old, at).map(({ index }) => [index, cut.pick === 'drop'
        ? { action: 'drop' as const } : { action: 'remap' as const, frame: cut.moves['hurtbox:' + motionId + ':' + index] }]) : [])
      if ((changes.size || follow) && Array.isArray(old?.hurtboxes) && !areBodyBoxes(old.hurtboxes)) updated.hurtboxes = editHurtboxes(old.hurtboxes, changes, follow?.at)
      const sounds = moveSounds(old?.sounds, at, index => takeCut && cut.pick === 'move' ? cut.moves[soundCutId(motionId, index)] ?? null : null)
      if (sounds === undefined) delete updated.sounds
      else updated.sounds = sounds
      for (const { path, frames } of moves.skills) {
        const answer = takeCut && frames.values.length ? cut : undefined
        if (answer || (follow && frames.moved)) frames.apply(skillEdits.get(path)!, answer)
      }
      if (follow && (JSON.stringify(updated.hurtboxes) !== JSON.stringify(old?.hurtboxes) ||
          JSON.stringify(updated.sounds) !== JSON.stringify(old?.sounds) || moves.skills.some(({ frames }) => frames.moved))) {
        received.push(bundleName + ' 동작에 붙인 게임 값을 같은 그림 컷 자리로 옮겼습니다.')
      }
    }
    for (const strike of pair.strikes ?? []) {
      if (keepLayout) continue
      const pick = strikes?.[strike.id] ?? {}
      const path = context.skills.find(skill => skill.id === strike.id)!.path
      const raw = skillEdits.get(path)!
      const before = JSON.stringify(raw)
      const joined = applyStrike(raw, strike, pick, motion.frameCount, motion.durations)
      if (before !== JSON.stringify(raw)) received.push(strike.name + ' 스킬을 새 타격 그림에 맞췄습니다.')
      // The next import does not ask again, so say what is left and where to change it.
      const cut = Number(strike.kind === 'projectile' || strike.kind === 'area' ? raw.activeStart : raw.hitFrame), left = [
        ...(cut !== strike.after.frame ? [`${STRIKE_ACTION[strike.kind]} ${cut + 1}컷(새 그림은 ${strike.after.frame + 1}컷)`] : []),
        ...(strike.warning && pick.warning !== true ? [`공격 예고 끝 ${strike.warning.before}ms`] : []),
        ...(strike.range && pick.range !== true ? [`공격 범위 ${strike.range.before}px(새 그림은 ${strike.range.after}px)`] : [])]
      const start = motion.durations && frameStart(motion.durations, Number(raw.activeStart))
      for (const { label, fromMs } of strike.windows ?? []) if (fromMs !== start) left.push(`${label} 시작 ${fromMs}ms`)
      if (left.length) kept.push(`${strike.name} 스킬의 ${left.join(', ')} · 스킬 화면에서 맞출 수 있습니다.`)
      if (joined) kept.push(`${strike.name} 스킬의 판정 ${joined.count}개가 ${joined.frame + 1}컷에 모였습니다 · 스킬 화면에서 나눌 수 있습니다.`)
    }
    const body = plan.bodyBoxes?.[bundleName]
    const feet = (updated.partRig as { groundY?: number } | undefined)?.groundY ?? (updated.directionGroundY as number | undefined)
    if (layout.role !== 'portrait' && body && !old && !useLocal) updated.hurtboxes = standBodyBoxes(fitBodyBoxes(body, isAssetRole(layout.role) ? layout.role : null, isGameScale(layout.gameScale) ? layout.gameScale : 1, plan.bodyView ?? 'side'), feet)
    else if ((!useLocal || shift?.dy) && areBodyBoxes(old?.hurtboxes)) updated.hurtboxes = standBodyBoxes(moveBodyBoxes(old.hurtboxes, moves?.mapping.at ?? (frame => frame), motion.frameCount), feet)
    else if (shift?.boxes) updated.hurtboxes = shiftBoxes(updated.hurtboxes, shift)
    if (gameName && gameName !== bundleName) {
      received.push(gameName + ' → ' + bundleName)
    }
    if (useLocal && !localBytes && Object.keys(updated).length === 0) delete layout.motions[bundleName]
    else layout.motions[bundleName] = updated
    motionRefs[bundleName] = { motionId }
    if (!useLocal && sheetCuts) cutIds[bundleName] = sheetCuts
    else if (useLocal && gameName) keepCuts(gameName, bundleName)
    install(path, useLocal ? localBytes : incomingBytes)
    if (useLocal && row.state !== 'unchanged') kept.push(bundleName + ' 동작의 게임 그림')
    else if (row.state !== 'unchanged') received.push(bundleName + (isModel(motion) ? ' 동작의 모형' : isModel(old) ? ' 동작의 모형을 그림으로 바꿨습니다.' : ' 동작의 그림'))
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
    if (bundle.smooth && source === 'bundle' && old?.of === '기준그림' && old.frameCount === 1) {
      const shift = canvasShift(old, current?.motions.기준그림, bundle, name)
      if (old.hand) checkLocalHand(updated, shiftHand(old.hand, shift.dx, shift.dy), name)
      if (shift.boxes && Array.isArray(old.hurtboxes)) updated.hurtboxes = shiftBoxes(old.hurtboxes, shift)
    }
    layout.motions[name] = updated
  }
  const { trails, trailKinds, trailLeft } = context
  const keepsTrail = trailKinds !== null && (trailKinds.state === 'game-changed' || answers[trailSetChoice]?.pick === 'keep-game')
  const trail = trails && structuredClone(keepsTrail ? trails.game! : trails.bundle)
  if (trails?.game && trail && !trailKinds) {
    const number = keptTrailNumber(trails), before = trailNumberText(trails.game)
    if (number === null) received.push(trailNumberText(trails.game, trail))
    else {
      if (before !== trailNumberText(trail)) kept.push(before)
      setTrailNumber(trail, number)
    }
  }
  if (trails?.game && trailKinds) {
    if (keepsTrail) kept.push(`게임의 ${trailKindName(trails.game)} 그림과 연결점`)
    else received.push(`${trailKindName(trails.game)} → ${trailKindName(trails.bundle)} (그림 세 장과 연결점)`)
  }
  for (const row of plan.files) {
    if (!bundle.inputs.has(row.path) || row.motion !== null) continue
    const part = trail && TRAIL_PARTS.find(part => trailPath(part) === row.path)
    if (part) {
      if (trailKinds) {
        install(row.path, keepsTrail ? readAsset(row.path) : bundle.inputs.get(row.path)!)
        continue
      }
      const local = row.state === 'unchanged' || row.state === 'game-changed' || answers['file:' + row.path]?.pick === 'keep-game'
      if (local) keepTrailPart(trail, trails!.game!, part)
      install(row.path, local ? readAsset(row.path) : bundle.inputs.get(row.path)!)
      if (row.state !== 'unchanged') (local ? kept : received).push(trailPartName(trail.kind, part) + ' 그림과 연결점')
      continue
    }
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
  if (trail) layout.trail = trail
  if (answers['removed-trail']?.pick === 'delete') {
    delete layout.trail
    for (const part of TRAIL_PARTS) add(trailPath(part), null)
    received.push(trailSetText(readMovementTrail(current?.trail) ?? trailLeft) + '을 지웠습니다.')
  } else if (trailLeft) {
    kept.push(trailSetText(readMovementTrail(current?.trail) ?? trailLeft))
    for (const part of TRAIL_PARTS) {
      const path = trailPath(part), sent = previous?.oldBundle?.get(path)
      install(path, readAsset(path))
      if (sent) modelFiles[path] = sent
    }
  }
  const sentTrail = bundle.trail ?? (answers['removed-trail']?.pick === 'delete' ? null : trailLeft)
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
  if (Object.hasOwn(layout, 'reactions')) layout.reactions = renameReactionMotions(layout.reactions, renames)
  for (const skill of context.skills) {
    const raw = skillEdits.get(skill.path)!
    raw.motion = renames.get(skill.motion) ?? skill.motion
    if (JSON.stringify(raw) !== JSON.stringify(skill.raw)) add(skill.path, registrationJsonBytes(raw), true)
  }
  const settings = renames.size ? renamedCharacterMotions(read(CHARACTER_SETTINGS_FILE), gameAsset, renames) : undefined
  if (settings !== undefined) add(CHARACTER_SETTINGS_FILE, registrationJsonBytes(settings), true)
  if (references?.summary) received.push(references.summary + '의 동작 이름도 함께 바꿨습니다.')
  if (references?.problem) kept.push(references.problem)
  for (const [path, value] of references?.writes ?? []) add(path, registrationJsonBytes(value), true)
  for (const [hash, bytes] of context.basis) {
    const path = picturePath(maker, hash)
    if (!read(path)) add(path, bytes, true)
  }
  // The next update is compared with these, also where the game keeps its own picture.
  for (const [path, bytes] of bundle.inputs) {
    const sent = picturePath(maker, sha256(bytes))
    if (path.toLowerCase().endsWith('.png') && !read(sent)) add(sent, bytes, true)
  }
  if (layout.role === 'portrait') {
    for (const motion of Object.values(layout.motions)) delete motion.hurtboxes
  }
  if (current) kept.push(current.role !== layout.role ? '게임에서 정한 표시 이름과 방 배치' : '게임에서 정한 표시 이름, 역할, 크기와 방 배치')
  if (plan.motions.some(pair => pair.state === 'game-only')) kept.push('게임에서 만든 동작')
  if (plan.files.some(file => file.state === 'game-owned')) kept.push('짝 그림과 게임 전용 파일')

  if (bundle.bakedShadow) layout.bakedShadow = true
  else delete layout.bakedShadow
  if (bundle.smooth) layout.display = 'smooth'
  else delete layout.display
  const layoutBytes = registrationJsonBytes(layout)
  add('asset.json', layoutBytes)
  const marker = previous?.marker ?? migrated?.marker
  const id = previous?.record.registrationId ?? (isRecord(marker) && registrationId(marker.registrationId) ? marker.registrationId : randomUUID())
  const sourceId = previous?.record.sourceId ?? source.assetId
  const at = new Date().toISOString()
  const aliases = Object.values(motionRefs).map(ref => ref.motionId).filter(id => context.rejoin.aliases.has(id))
  const record = {
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset, kind: 'character', dir,
    at: previous?.record.at ?? migrated?.migratedAt ?? at, updatedAt: at, revision: (previous?.record.revision ?? 0) + 1,
    transactionId: randomUUID(), sourceId, registrationId: id, source, bundleHash: bundle.hash,
    files, aixelMotions: motionRefs, aixelLayout: layout, aixelBundleFiles: { ...modelFiles, ...bundle.hashes }, assetJsonFields: [],
    ...(retained.length && { aixelRetained: retained }),
    ...(aliases.length && { aixelAliases: aliases }),
    ...(context.rejoin.skipped.length && { aixelSkipped: context.rejoin.skipped }),
    aixelBundleHands: { ...modelHands, ...Object.fromEntries([...bundle.motions].map(([name, { motion }]) => [name, motion.hand ?? null])) },
    ...(previous?.record.aixelMigration || migrated ? { aixelMigration: true as const } : {}),
    ...(sentTrail ? { aixelBundleTrail: sentTrail } : {}),
    // The person chose to keep it, so another bundle without it does not ask again.
    ...(sentTrail && !bundle.trail && (previous?.trailKept || !context.sendsModel) ? { aixelTrailKept: true } : {}),
    ...(bundle.cutIds || Object.keys(retainedCuts).length ? { aixelBundleCutIds: { ...retainedCuts, ...bundle.cutIds } } : {}),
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
  references?.committed()
  return { status: current ? 'updated' : 'installed', dir, asset: gameAsset, from: plan.installed?.exportVersion ?? null,
    to: source.exportVersion, received, kept, picturesChanged, gameConnection: connection }
}
