import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { aixelRoomImportApproval } from '../maker/roomEditor'
import { aixelBundleLabel, propLayerKeepNotice, type AixelFileCompare, type AixelImportApply, type AixelImportChoice, type AixelImportPlan } from '../../shared/aixelImport'
import { isPropAnimation, isPropPartPath, isPropStatePath, PROP_LAYER_MANIFEST } from '../../shared/maker/prop'
import { newEffectLayer, parseEffect, type SheetSpec } from '../../shared/playAssets'
import { isItemHold, type ItemHold } from '../../shared/weapon'
import { isItemAnimation } from '../../shared/maker/itemAnimation'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { aixelAssetName, aixelEffectName, type AixelBundle } from './aixelBundle'
import { comparison, comparePixels, existingPaths, picture, picturePath, samePixels, type AixelInstallResult } from './aixelFiles'
import { readDoorSetPublication, readInstalledDoorCell } from './aixelDoorSet'
import { aixelMaker, installedPoseCharacter, readInstalledAixel } from './aixelInstalled'
import { animationFits, itemFits, itemProduction, propFits, sheetFits } from './aixelKindBundle'
import { fileHash, readAixelLayout } from './aixelMerge'
import { prepareImportedEffectBake } from './effectBake'
import { registeredDirectory, registeredDirectoryForWrite } from './registeredDirectory'
import { OUTPUT_CONTRACT_VERSION, registrationBytes, registrationPath, safeRegistrationPath } from './registrationOutput'
import { REGISTRATION_MARKER, registrationRecordPath, validHash, type RegistrationV2 } from './registrationState'
import { executeRegistration, registrationJsonBytes, type RegistrationCheckpoint, type RegistrationWrite } from './registrationTransaction'

type KindBundle = Exclude<Extract<AixelBundle, { kind: 'item' | 'prop' | 'effect' }>, { mode: 'values' | 'layers' }>
const settingsPath = '.workbench/settings.json'
const poseChoice = 'item-poses'
const targetChoice = 'item-made-for'
const effectChoice = 'effect-sheet'
const artChoice = 'kind-art'
const fileChoice = (path: string) => 'file:' + path

/** A prop.json without its cuts, which are compared apart with their sheet. */
const propProduction = (raw: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'animation'))

function object(bytes: Buffer | null, path: string) {
  const raw: unknown = bytes && JSON.parse(bytes.toString('utf8'))
  if (!isRecord(raw)) throw new Error(path + '의 내용을 확인하세요.')
  return raw
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
}

export const jsonHash = (value: unknown) => value === null ? null : sha256(JSON.stringify(canonical(value)))
const takesBundle = (row: AixelFileCompare) => row.state === 'bundle-added' || row.state === 'bundle-changed' || row.state === 'both-changed'
const sameFrames = (a: SheetSpec, b: SheetSpec) =>
  a.frameWidth === b.frameWidth && a.frameHeight === b.frameHeight && a.frameCount === b.frameCount
const frames = (sheet: SheetSpec) => `${sheet.frameWidth}×${sheet.frameHeight} ${sheet.frameCount}컷`

function mergeItemHold(base: unknown, local: unknown, bundle: ItemHold | undefined, grip: unknown) {
  const game = isItemHold(local) ? local : undefined
  // Older registrations can have a kept edit without a saved copy of the bundle's hold.
  if (base !== null && !isItemHold(base)) return { conflict: jsonHash(game ?? null) !== jsonHash(bundle ?? null), hold: bundle }
  const conflict = (['hand', 'layer'] as const).some(key =>
    game?.[key] !== base?.[key] && bundle?.[key] !== base?.[key] && game?.[key] !== bundle?.[key])
  const hand = bundle?.hand === base?.hand ? game?.hand : bundle?.hand
  const layer = bundle?.layer === base?.layer ? game?.layer : bundle?.layer
  const hold = hand || layer ? { ...(hand && { hand }), ...(layer && { layer }) } : undefined
  return { conflict: conflict || !!hold && grip === null, hold }
}

/**
 * Whether a name read aloud ends in a final consonant: a Hangul syllable with one, a digit 영 일 삼 육 칠 팔, or l, m, n
 * (lava_shaman → 샤먼을). Other endings read as a vowel.
 */
const finalConsonant = (name: string) => {
  const last = name.trim().slice(-1).toLowerCase()
  const code = last.codePointAt(0) ?? 0
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0
  return /[013678lmn]/.test(last)
}
const objectParticle = (name: string) => finalConsonant(name) ? '을' : '를'
const topicParticle = (name: string) => finalConsonant(name) ? '은' : '는'

export function effectLayers(raw: Record<string, unknown>, asset: string) {
  if (raw.version === 1) throw new Error('옛 형식 이펙트라 바꿀 수 없습니다.')
  const parsed = parseEffect(raw)
  if (!parsed.ok) throw new Error('게임 effect.json을 확인하세요. ' + parsed.problems.join(' · '))
  const effect = parsed.value
  if (effect.version !== 2 || effect.id !== asset) throw new Error('게임 이펙트의 형식과 ID를 확인하세요.')
  const sheets = effect.layers.filter(layer => layer.style === 'sheet')
  const main = sheets.find(layer => layer.id === 'aixel') ?? (sheets.length === 1 ? sheets[0] : undefined)
  if (!main) throw new Error('가져올 시트 레이어를 찾을 수 없습니다. 가져올 시트 레이어의 ID를 aixel로 바꾸면 다른 레이어는 그대로 둡니다. 시트 레이어가 하나뿐이어도 됩니다.')
  return { main, others: sheets.filter(layer => layer !== main), layers: effect.layers }
}

export function buildKindPlan(folder: string, game: string, bundle: KindBundle) {
  const { source, kind } = bundle
  if (!registrationPath(game, 'project.godot').stat?.isFile()) throw new Error('Godot 게임 폴더를 지정하세요.')
  const asset = kind === 'effect' ? aixelEffectName(source.assetId) : aixelAssetName(source.assetId)
  const maker = aixelMaker(source.assetId)
  const previous = readInstalledAixel(game, asset, bundle)
  const dir = previous?.dir ?? (kind === 'effect' ? 'assets/effects/' + asset
    : relative(game, registeredDirectoryForWrite(game, asset)).split(sep).join('/'))
  if (!previous && registrationPath(game, dir).stat) throw new Error('같은 ID의 등록 에셋이 이미 있습니다. ' + dir)
  const gameAsset = basename(dir)
  const reads = new Map<string, Buffer | null>()
  function read(path: string) {
    if (!reads.has(path)) reads.set(path, registrationBytes(game, path))
    return reads.get(path) ?? null
  }
  const readAsset = (path: string) => read(dir + '/' + path)
  function holderName(holderDir: string, fallback: string) {
    const bytes = read(holderDir + '/asset.json')
    if (!bytes) return fallback
    try {
      const value: unknown = JSON.parse(bytes.toString('utf8'))
      if (isRecord(value) && typeof value.displayName === 'string' && value.displayName.trim()) return value.displayName.trim()
    } catch {
      return fallback
    }
    return fallback
  }
  const settingsHash = fileHash(read(settingsPath))
  const posesPath = gameAsset + '.poses.png'
  const animationPath = gameAsset + '.animation.png'
  const metadataPath = bundle.metadata
  const current = previous && kind !== 'effect' ? readAixelLayout(readAsset('asset.json')) : undefined
  if (current && current.kind !== kind) throw new Error('게임 asset.json과 묶음의 종류가 다릅니다.')
  const raw = previous ? object(readAsset(metadataPath), metadataPath) : null
  if (previous) readAsset(REGISTRATION_MARKER)
  const locals = raw && kind === 'effect' && !previous?.same ? effectLayers(raw, gameAsset) : null
  const imagePath = kind === 'effect' ? locals?.main.sheet.file ?? bundle.image : gameAsset + '.png'
  const files: AixelFileCompare[] = []
  const choices: AixelImportChoice[] = []
  const notes: string[] = []
  let gameTarget: string | null = null
  let bundleTarget: string | null = null
  let gameTargetName: string | null = null
  let bundleTargetName: string | null = null
  let retryPoses = false
  let localMeta = raw
  let incomingMeta: Record<string, unknown> = kind === 'effect' ? { ...bundle.sheet } : bundle.json
  let incomingPoses: Buffer | null = bundle.inputs.get('item.poses.png') ?? null
  const incomingImage = bundle.inputs.get(bundle.image)!
  if (kind === 'effect') localMeta = locals ? { ...locals.main.sheet } : null
  if (kind === 'prop') {
    localMeta = raw && propProduction(raw)
    incomingMeta = propProduction(bundle.json)
  }
  if (kind === 'item') {
    if (isRecord(raw?.poseSet) && typeof raw.poseSet.madeFor === 'string' && raw.poseSet.madeFor.trim()) gameTarget = raw.poseSet.madeFor
    localMeta = raw && itemProduction(raw)
    incomingMeta = itemProduction(bundle.json)
    const target = bundle.madeFor && (!previous?.same || previous.posesSkipped)
      ? installedPoseCharacter(game, source.libraryId, bundle.madeFor.assetId) : null
    if (target) {
      for (const path of target.paths) read(path)
      if (target.dir) bundleTarget = basename(target.dir)
    }
    bundleTargetName = target?.dir && bundle.madeFor ? holderName(target.dir, bundle.madeFor.name) : bundle.madeFor?.name ?? null
    if (gameTarget) {
      gameTargetName = gameTarget
      if (gameTarget === bundleTarget) {
        gameTargetName = bundleTargetName
      } else if (safeRegistrationPath(gameTarget) && !gameTarget.includes('/')) {
        const holderDir = relative(game, registeredDirectory(game, gameTarget)).split(sep).join('/')
        gameTargetName = holderName(holderDir, gameTarget)
      }
    }
    if (bundleTargetName && target) {
      if (!bundleTarget) {
        const name = `「${bundleTargetName}」`
        if (!previous) {
          const first = `자세를 만든 캐릭터 ${name}${objectParticle(bundleTargetName)} 먼저 가져와 주세요.`
          throw new Error(target.missing ? `${first} ${name}${topicParticle(bundleTargetName)} ${target.missing.message}` : first)
        }
        notes.push(gameTarget
          ? `aixel 자세는 ${name}에 맞췄습니다. 게임에 해당 캐릭터가 없어 지금 게임 연결을 유지합니다.`
          : `이 아이템의 자세는 ${name}에 맞췄습니다. 해당 캐릭터를 가져오면 이 묶음에서 자세를 가져올 수 있습니다.`)
        if (!gameTarget) {
          delete incomingMeta.poseSet
          incomingPoses = null
          if (!previous.same) notes.push('지금은 자세 없이 아이콘을 가져옵니다.')
        }
      } else {
        retryPoses = previous?.same === true
        if (gameTarget && gameTargetName && gameTarget !== bundleTarget) {
          if (gameTargetName === bundleTargetName) {
            gameTargetName += ` (${gameTarget})`
            bundleTargetName += ` (${bundleTarget})`
          }
          choices.push({ kind: 'item-made-for', id: targetChoice, gameAsset: gameTarget, bundleAsset: bundleTarget,
            gameName: gameTargetName, bundleName: bundleTargetName })
          notes.push(`게임에서 고른 들 캐릭터는 「${gameTargetName}」입니다. aixel 자세는 「${bundleTargetName}」에 맞췄습니다.`)
        }
      }
    }
  }

  const same = previous?.same && !retryPoses
  const bundleMetaHash = jsonHash(incomingMeta)
  const bundleHold = isItemHold(incomingMeta.hold) ? incomingMeta.hold : undefined

  function pngFile(path: string, name: string, bytes: Buffer | null, count: number, nextCount: number, oldCount: number) {
    const local = readAsset(path)
    const old = previous?.oldBundle?.get(path) ?? null
    // An update that keeps a picture edited in the game installs it, so an edit is told from the last bundle's picture.
    const base = !retryPoses && local && old || (previous?.installed.get(path) ?? null)
    const localHash = fileHash(local)
    const nextHash = fileHash(bytes)
    const before = base ? read(picturePath(maker, base)) : null
    const basePicture = base && fileHash(before) === base ? picture(before, join(game, picturePath(maker, base)), oldCount, localMeta?.display === 'smooth') : null
    const gamePicture = picture(local, join(game, dir, path), count, localMeta?.display === 'smooth')
    const nextPicture = picture(bytes, join(folder, name), nextCount, incomingMeta.display === 'smooth')
    let state = comparison(base, localHash, nextHash, old)
    if (samePixels(gamePicture, nextPicture)) state = 'unchanged'
    if (state === 'both-changed' && samePixels(basePicture, gamePicture)) state = 'bundle-changed'
    if (state === 'both-changed' && base === old && samePixels(basePicture, nextPicture)) state = 'game-changed'
    const row: AixelFileCompare = { path, base, game: localHash, bundle: nextHash, state, motion: null,
      images: { base: basePicture?.ref ?? null, game: gamePicture?.ref ?? null, bundle: nextPicture?.ref ?? null },
      pixels: comparePixels(basePicture, gamePicture, nextPicture) }
    return { row, local, gamePicture, nextPicture, old }
  }

  /** An item's or a prop's cut times and their sheet are one thing, compared and chosen apart from the still picture and its values. */
  function kindAnimation() {
    const next = bundle.kind !== 'effect' && isItemAnimation(bundle.json.animation) ? bundle.json.animation : undefined
    const incoming = bundle.inputs.get(kind + '.animation.png') ?? null
    const local = raw?.animation
    const last = isRecord(previous?.production?.animation) ? previous.production.animation : {}
    const count = typeof last.frameCount === 'number' ? last.frameCount : 1
    const file = pngFile(animationPath, kind + '.animation.png', incoming, isItemAnimation(local) ? local.frameCount : 1, next?.frameCount ?? 1, count)
    const unit = (value: unknown, sheet: Buffer | null) => value === undefined && !sheet ? null
      : jsonHash({ animation: isRecord(value) ? { ...value, sheet: null } : value ?? null, sheet: fileHash(sheet) })
    // Against the last bundle, not the last install: cuts kept from the game stay the game's edit on every later update.
    const base = validHash(last.bundle) ? last.bundle : null
    const game = unit(local, file.local)
    const nextHash = unit(next, incoming)
    const state = game === nextHash ? 'unchanged' : nextHash === base ? 'game-changed'
      : game !== base ? 'both-changed' : nextHash === null ? 'bundle-removed' : game === null ? 'bundle-added' : 'bundle-changed'
    const row: AixelFileCompare = { ...file.row, base, game, bundle: nextHash, state }
    const localFits = (still: ReturnType<typeof picture>) => {
      if (local === undefined) return true
      try {
        return !!still && isItemAnimation(local) && (kind === 'item' || isPropAnimation(local)) && local.sheet === animationPath &&
          animationFits(local, still.png.width, still.png.height, file.local)
      } catch { return false }
    }
    return { row, next, incoming, local, localSheet: file.local, localFits,
      takes: game === nextHash || state === 'bundle-added' || state === 'bundle-changed' || state === 'bundle-removed' }
  }

  const oldCount = previous?.production?.frameCount
  const image = pngFile(imagePath, bundle.image, incomingImage, locals?.main.sheet.frameCount ?? 1,
    kind === 'effect' ? bundle.sheet.frameCount : 1, typeof oldCount === 'number' ? oldCount : 1)
  const poses = kind === 'item' ? pngFile(posesPath, 'item.poses.png', incomingPoses, 4, 4, 4) : null
  const animation = kind === 'effect' ? null : kindAnimation()
  const icon = image.gamePicture?.png
  const restorePosesOnly = retryPoses && !!icon && !!localMeta &&
    itemFits({ ...localMeta, poseSet: incomingMeta.poseSet }, icon.width, icon.height, incomingPoses)
  if (restorePosesOnly) {
    incomingMeta = { ...localMeta, poseSet: incomingMeta.poseSet }
    image.row.state = image.row.game === image.row.base ? 'unchanged' : 'game-changed'
  }

  const installedMeta = previous?.production?.installed
  const lastMeta = previous?.production?.bundle
  const metadata: AixelFileCompare = {
    path: metadataPath, base: validHash(installedMeta) ? installedMeta : null,
    game: jsonHash(localMeta), bundle: jsonHash(incomingMeta), motion: null, images: null, pixels: null, state: 'unchanged'
  }
  const previousMeta = validHash(lastMeta) ? lastMeta : null
  // Values are told from the last bundle's too. A hold edited alone is merged below instead; older records do not say what was edited.
  const lastHold = previous?.production?.bundleHold
  const savedEdit = previous?.production?.gameEdited
  const gameEdited = !!localMeta && (metadata.game === metadata.base && typeof savedEdit === 'boolean' ? savedEdit
    : jsonHash(kind === 'item' ? { ...localMeta, hold: lastHold === undefined ? localMeta.hold : lastHold ?? undefined } : localMeta) !== previousMeta)
  const layerRows: AixelFileCompare[] = kind === 'prop' && !same
    ? [...new Set([...bundle.inputs.keys(), ...Object.keys(previous?.record.files ?? {})])].filter(isPropPartPath).map(path => {
      const base = previous?.installed.get(path) ?? null
      const game = fileHash(readAsset(path))
      const next = bundle.hashes[path] ?? null
      const old = previous?.oldBundle?.get(path) ?? null
      return { path, base, game, bundle: next, state: comparison(base, game, next, old), motion: null, images: null, pixels: null }
    }) : []
  const layeredProp = kind === 'prop' && (incomingMeta.layers === 1 || localMeta?.layers === 1 || layerRows.length > 0)
  const stateProp = layerRows.some(row => isPropStatePath(row.path))
  const firstCutEdited = image.row.game !== image.row.base && (image.row.pixels?.game ?? 1) > 0 ||
    image.old !== null && image.old !== image.row.base && image.row.game !== image.old
  const propEdited = layeredProp && !!previous &&
    (firstCutEdited || gameEdited || metadata.game !== metadata.base || layerRows.some(row => row.game !== row.base))
  // The cuts have the still picture's size, so a new size takes the pictures, the information and the cuts from one side.
  // So does a prop chosen as a whole, and one that gains layers, which cannot stand beside these cuts.
  const resized = kind === 'item' ? localMeta?.size !== incomingMeta.size
    : image.gamePicture?.png.width !== image.nextPicture?.png.width || image.gamePicture?.png.height !== image.nextPicture?.png.height
  const linked = previous && (animation?.row.game || animation?.row.bundle) &&
    (resized || propEdited || kind === 'prop' && (incomingMeta.layers !== undefined || localMeta?.layers !== undefined)) ? animation : null
  const keepLayeredProp = propEdited || layeredProp && !!linked && linked.row.game !== linked.row.base
  metadata.state = restorePosesOnly && !localMeta?.poseSet
    ? 'bundle-changed' : comparison(metadata.base, metadata.game, metadata.bundle, previousMeta)
  if (gameEdited && !retryPoses && metadata.state === 'bundle-changed') metadata.state = 'both-changed'
  const mergedHold = kind === 'item' && !retryPoses && metadata.state === 'bundle-changed' && metadata.base !== previousMeta
    ? mergeItemHold(lastHold, localMeta?.hold, bundleHold, incomingMeta.grip) : null
  if (mergedHold?.conflict) metadata.state = 'both-changed'
  if (mergedHold && !mergedHold.conflict && mergedHold.hold) incomingMeta.hold = mergedHold.hold
  if (mergedHold && !mergedHold.conflict && !mergedHold.hold) delete incomingMeta.hold

  if (poses && poses.local && !poses.row.base && !poses.old && !poses.row.bundle) poses.row.state = 'game-owned'
  const removedPoses = !!poses && !!poses.local && !incomingMeta.poseSet && poses.row.state === 'bundle-removed'
  const gameOnlyPoses = poses?.row.state === 'game-owned' && !!localMeta?.poseSet
  // The pose PNG and its grip points go together. A size change can also couple the icon to the metadata.
  const localPoses = poses?.local ?? null
  function fits(meta: Record<string, unknown> | null, pic: ReturnType<typeof picture>, poseBytes: Buffer | null) {
    if (!meta || !pic) return false
    const { width, height } = pic.png
    if (kind === 'item') {
      try { return itemFits(meta, width, height, poseBytes) }
      catch { return false }
    }
    if (kind === 'prop') return propFits(meta, width, height)
    return typeof meta.frameWidth === 'number' && typeof meta.frameHeight === 'number' && typeof meta.frameCount === 'number' &&
      sheetFits({ frameWidth: meta.frameWidth, frameHeight: meta.frameHeight, frameCount: meta.frameCount }, width, height)
  }

  const rows = [image.row, metadata, ...(poses && !removedPoses ? [poses.row] : []), ...(linked ? [linked.row] : [])]
  const defaults = { image: takesBundle(image.row), metadata: takesBundle(metadata), poses: !!poses && takesBundle(poses.row) }
  const choose = (path: string, row: AixelFileCompare, related?: string[], keepGameDisabledReason?: string) => {
    choices.push({ kind: 'file', id: path, path: row.path, motion: null, pixels: row.pixels, related, keepGameDisabledReason })
  }
  let grouped = false
  let forcedBundle = false
  if (!same) {
    const localFits = fits(localMeta, image.gamePicture, localPoses) && (!linked || linked.localFits(image.gamePicture))
    const takesPoseMeta = jsonHash(localMeta?.poseSet ?? null) !== jsonHash(incomingMeta.poseSet ?? null)
    const metaLinked = !!poses && !removedPoses && takesPoseMeta &&
      (localMeta?.poseSet || incomingMeta.poseSet) && localPoses !== null && incomingPoses !== null
    const mixedFits = fits(defaults.metadata ? incomingMeta : localMeta, defaults.image ? image.nextPicture : image.gamePicture,
      defaults.poses ? incomingPoses : localPoses)
    const conflictingChoice = rows.some(row => row.state === 'both-changed')
    const crossFits = fits(incomingMeta, image.gamePicture, incomingPoses) && fits(localMeta, image.nextPicture, localPoses)
    const effectGridChanged = kind === 'effect' && locals && !sameFrames(locals.main.sheet, bundle.sheet)
    const incompatibleRetry = retryPoses && !restorePosesOnly
    grouped = layeredProp || incompatibleRetry || !!previous && (!mixedFits || !crossFits && conflictingChoice || !!metaLinked || !!effectGridChanged || !!linked)
    if (layeredProp) {
      if (keepLayeredProp) {
        choices.push({ kind: 'file', id: artChoice, path: imagePath, motion: null, pixels: image.row.pixels,
          related: [metadataPath, ...layerRows.map(row => row.path)], propLayers: { firstCutEdited, metadataChanged: metadata.game !== metadata.bundle ||
            layerRows.some(row => row.path === PROP_LAYER_MANIFEST && row.game !== row.bundle),
            deletedLayers: layerRows.filter(row => row.path !== PROP_LAYER_MANIFEST && !isPropStatePath(row.path) && row.game !== null && row.bundle === null).length,
            ...(linked && linked.row.game !== linked.row.bundle && { animation: linked.row.bundle ? 'changed' as const : 'removed' as const }),
            ...(stateProp && { states: true as const }) } })
      } else {
        forcedBundle = true
      }
    } else if (grouped) {
      const gameChanged = image.row.game !== image.row.base || metadata.game !== metadata.base || poses?.row.game !== poses?.row.base ||
        linked?.row.game !== linked?.row.base
      const bundleChanged = image.row.bundle !== image.old || metadata.bundle !== previousMeta || poses?.row.bundle !== poses?.old ||
        linked?.row.bundle !== linked?.row.base
      if (incompatibleRetry || (gameChanged && bundleChanged) || conflictingChoice || !localFits && !bundleChanged) {
        const primary = restorePosesOnly && poses ? poses.row : image.row
        const related = restorePosesOnly ? [metadataPath] : rows.slice(1).map(row => row.path)
        choose(artChoice, primary, related, localFits ? undefined : '지금 게임의 그림과 정보가 서로 맞지 않습니다.')
      } else {
        forcedBundle = bundleChanged || !localFits
      }
    } else {
      for (const row of rows) if (row.state === 'both-changed') choose(fileChoice(row.path), row)
    }
    if (animation && !linked && !animation.takes) {
      const broken = !animation.localFits(image.gamePicture)
      if (broken || animation.row.state === 'both-changed') {
        choices.push({ kind: 'file', id: fileChoice(animationPath), path: animationPath, motion: null, itemAnimation: true,
          pixels: animation.next && animation.row.pixels?.game ? animation.row.pixels : null,
          keepGameDisabledReason: broken ? '지금 게임의 움직임 그림과 정보가 서로 맞지 않습니다.' : undefined })
      }
    }
    if (removedPoses || gameOnlyPoses) {
      const keeping = { ...incomingMeta, poseSet: localMeta?.poseSet }
      const canKeep = fits(keeping, image.nextPicture, localPoses) && fits(localMeta, image.gamePicture, localPoses)
      if (removedPoses || !canKeep) choices.push({ kind: 'item-poses', id: poseChoice, path: posesPath,
        keepGameDisabledReason: canKeep ? undefined : '지금 자세의 크기나 잡는 점이 가져올 아이콘과 맞지 않습니다.' })
    }
  }

  const sheetAnswers = grouped ? [artChoice] : [fileChoice(imagePath), fileChoice(metadataPath)]
  const conditional = sheetAnswers.filter(id => choices.some(choice => choice.id === id))
  const autoSheet = grouped ? forcedBundle : [image.row, metadata].some(row =>
    takesBundle(row) && !conditional.includes(fileChoice(row.path)))
  const mayTakeSheet = autoSheet || conditional.length > 0
  const aliasLayers = kind === 'effect' && locals && mayTakeSheet
    ? locals.others.filter(layer => sameFrames(layer.sheet, locals.main.sheet) && !sameFrames(layer.sheet, bundle.sheet)) : []
  if (locals && aliasLayers.length && kind === 'effect') {
    const label = (layer: typeof locals.main) => `레이어 ${locals.layers.indexOf(layer) + 1}`
    const incompatible = aliasLayers.find(layer => layer.sheet.anchor.x > bundle.sheet.frameWidth || layer.sheet.anchor.y > bundle.sheet.frameHeight)
    const disabledReason = incompatible
      ? `${label(incompatible)}의 기준점이 aixel 묶음 시트를 벗어납니다. 이펙트 화면에서 기준점을 먼저 옮겨 주세요.` : undefined
    if (autoSheet && disabledReason) throw new Error(disabledReason)
    choices.push({ kind: 'effect-sheet', id: effectChoice,
      layers: aliasLayers.map(layer => {
        const changedTimes = bundle.sheet.durations.filter((time, i) => i < layer.sheet.durations.length && time !== layer.sheet.durations[i]).length
        return [`${label(layer)} · 게임 ${frames(layer.sheet)} → aixel 묶음 ${frames(bundle.sheet)}`,
          changedTimes > 0 && `컷 재생 시간 ${changedTimes}개 바뀜`].filter(Boolean).join(' · ')
      }),
      withBundleOnly: autoSheet ? null : conditional, disabledReason })
  }

  if (!same) {
    files.push(image.row, metadata, ...layerRows)
    if (poses && (poses.row.game || poses.row.bundle || poses.row.base)) files.push(poses.row)
    if (animation && (animation.row.game || animation.row.bundle || animation.row.base)) files.push(animation.row)
    if (previous) {
      const managed = new Set([REGISTRATION_MARKER, 'asset.json', ...files.map(file => file.path)])
      for (const path of existingPaths(registrationPath(game, dir).path)) {
        if (managed.has(path) || kind === 'effect' && path.startsWith('baked/')) continue
        files.push({ path, state: 'game-owned', base: null, game: fileHash(readAsset(path)), bundle: null, motion: null, images: null, pixels: null })
      }
    }
  }
  const displayName = typeof raw?.name === 'string' && kind === 'effect' ? raw.name
    : typeof current?.displayName === 'string' ? current.displayName : bundle.name
  const incomingDoorSet = kind === 'prop' ? readDoorSetPublication(folder, source, incomingMeta) : undefined
  const installedDoor = readInstalledDoorCell(previous?.marker)
  const previousDoorSet = installedDoor?.assetId === source.assetId && installedDoor.libraryId === source.libraryId
    ? installedDoor.publication : undefined
  const newerDoorSet = incomingDoorSet && (!previousDoorSet || incomingDoorSet.exportVersion > previousDoorSet.exportVersion)
    ? incomingDoorSet : undefined
  const aixelDoorSet = newerDoorSet ?? previousDoorSet
  const refreshDoorSet = !!(same && newerDoorSet && installedDoor?.assetId === source.assetId &&
    installedDoor.libraryId === source.libraryId && installedDoor.exportVersion === source.exportVersion)
  const itemUpdate = kind === 'item' && previous && source.exportVersion > previous.version
  const sameIcon = itemUpdate && samePixels(image.gamePicture, image.nextPicture)
  // The checks compare the picture with this palette, so a new one changes the item too.
  const paletteHash = (value: unknown) => isRecord(value) ? jsonHash({ ...value, file: null }) : null
  const sameItem = sameIcon && paletteHash(current?.palette) === paletteHash(bundle.palette) && metadata.game === bundleMetaHash && animation?.row.game === animation?.row.bundle &&
    gameTarget === bundleTarget && (!bundle.madeFor || !!bundleTarget) &&
    (poses?.row.game === poses?.row.bundle || (poses && samePixels(poses.gamePicture, poses.nextPicture)))
  const plan = {
    ...(refreshDoorSet && { refreshDoorSet }),
    status: same ? 'same' : previous ? 'update' : 'first-install',
    why: null, source, name: bundle.name, kind, bundle: folder, exportedAt: bundle.exportedAt,
    installed: previous ? { asset: gameAsset, dir, exportVersion: previous.version, displayName, importedAt: previous.record.updatedAt, base: 'import' } : null,
    bundleSummary: { base: image.nextPicture?.ref ?? null,
      ...(itemUpdate && !sameIcon && { itemPictureChanged: true }),
      ...(kind === 'effect' && bundle.sheet.frameCount > 1 && { effectDurations: bundle.sheet.durations }),
      motions: animation?.next && animation.row.images?.bundle ? [{ name: kind === 'prop' ? '성공 연출' : '방에 놓인 모습', frames: animation.next.frameCount,
        sheet: animation.row.images.bundle, durations: animation.next.durations, ...(!animation.next.loop && { once: true as const }) }] : [],
      colors: bundle.palette?.colors.length ?? 0,
      detail: sameItem ? `${aixelBundleLabel(source.exportVersion)} · 그림과 아이템 정보 같음`
        : bundle.detail + (bundle.palette ? '' : ' · 자유 색') },
    files, motions: [], choices, notes,
    gameKeeps: null,
    suggested: null
  } satisfies Omit<AixelImportPlan, 'planHash'>
  const checks = [...(previous?.checks ?? []), ...[...reads].map(([path, bytes]) => ({ path, hash: fileHash(bytes) }))]
    .sort((a, b) => a.path.localeCompare(b.path))
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, manifest: fileHash(registrationBytes(folder, 'export.json')), checks, plan, aixelDoorSet }))
  return { plan: { ...plan, planHash }, previous, bundle, asset, gameAsset, maker, dir, checks, settingsHash, aixelDoorSet,
    read, readAsset, current, displayName, raw, locals, image, metadata, poses, animation, linked: !!linked, grouped, forcedBundle, defaults,
    layeredProp, stateProp, firstCutEdited, layerRows,
    incomingImage, incomingMeta, incomingPoses, localMeta, localPoses, gameTarget, bundleTarget, gameTargetName, bundleTargetName,
    restorePosesOnly, bundleMetaHash, bundleHold, gameEdited, gameOnlyPoses, aliasLayers, fits }
}

export function persistKind(game: string, context: ReturnType<typeof buildKindPlan>, answers: AixelImportApply['answers'],
  checkpoint?: (point: RegistrationCheckpoint) => void, roomApproval?: string): AixelInstallResult {
  const { plan, previous, bundle, asset, gameAsset, maker, dir, current, raw, locals, image, metadata, poses, animation } = context
  const kind = bundle.kind
  const { source } = bundle
  const pick = (id: string, defaultValue: boolean) => answers[id]?.pick === 'take-bundle' ||
    answers[id] === undefined && defaultValue
  const group = pick(artChoice, context.forcedBundle)
  if (context.layeredProp && previous && !group) {
    return { status: 'kept-installed', dir, asset: gameAsset, from: previous.version, to: previous.version,
      received: [], kept: [propLayerKeepNotice(context.firstCutEdited, context.stateProp)] }
  }
  const take = (path: string, defaultValue: boolean) => context.grouped ? group : pick(fileChoice(path), defaultValue)
  const takeImage = !context.restorePosesOnly && take(image.row.path, context.defaults.image)
  const takeMeta = take(metadata.path, context.defaults.metadata)
  const takePoses = poses && take(poses.row.path, context.defaults.poses)
  const takeAnimation = !!animation && (context.linked ? group : pick(fileChoice(animation.row.path), animation.takes))
  const bytes = takeImage ? context.incomingImage : image.local
  const imageInfo = takeImage ? image.nextPicture : image.gamePicture
  const meta = { ...(takeMeta ? context.incomingMeta : context.localMeta) }
  let poseBytes = takePoses ? context.incomingPoses : context.localPoses
  const removed = answers[poseChoice]?.pick
  if (removed === 'keep' || removed === undefined && context.gameOnlyPoses) {
    meta.poseSet = context.localMeta?.poseSet
    poseBytes = context.localPoses
  } else if (removed === 'delete') {
    delete meta.poseSet
    poseBytes = null
  }
  if (!meta.poseSet) poseBytes = null
  if (!bytes || !imageInfo || !context.fits(meta, imageInfo, poseBytes)) {
    throw new Error('고른 그림의 크기와 정보가 서로 맞지 않습니다. 같은 쪽의 그림과 정보를 골라 주세요.')
  }
  if (previous && kind === 'prop') {
    const pending = aixelRoomImportApproval(game, { asset: gameAsset, kind },
      { installed: context.localMeta, incoming: meta }, plan.planHash, roomApproval)
    if (pending) return pending
  }
  const writes = new Map<string, RegistrationWrite>()
  const files: RegistrationV2['files'] = {}
  const received: string[] = []
  const kept = [...(plan.notes ?? [])]
  function add(path: string, data: Buffer | null, gamePath?: true) {
    const before = fileHash(gamePath ? context.read(path) : context.readAsset(path))
    if (data !== null || before !== null) writes.set(gamePath ? path : dir + '/' + path, { path, before, bytes: data, gamePath })
  }
  function install(path: string, data: Buffer, sourcePath: string) {
    add(path, data)
    const hash = sha256(data)
    files[path] = { sha256: hash, role: 'output', writer: 'make', source: sourcePath, origin: 'installed', state: 'active' }
    if (!path.endsWith('.png') || isPropPartPath(path)) return
    savePicture(data)
  }
  function savePicture(data: Buffer) {
    const hash = sha256(data)
    const basis = picturePath(maker, hash)
    const existing = context.read(basis)
    if (existing && fileHash(existing) !== hash) throw new Error('지난 설치 그림의 사본이 바뀌었습니다. ' + basis)
    if (!existing) add(basis, data, true)
  }
  for (const row of context.layerRows) {
    const next = bundle.inputs.get(row.path)
    if (next) {
      install(row.path, next, row.path)
      if (row.game !== row.bundle) received.push(row.path)
    } else if (row.game !== null && Object.hasOwn(previous?.record.files ?? {}, row.path)) {
      add(row.path, null)
      received.push(row.path + ' 지움')
    }
  }
  install(image.row.path, bytes, bundle.image)
  if (takeImage && image.row.game !== image.row.bundle) received.push(image.row.path)
  if (!context.layeredProp && (image.row.state === 'game-changed' || !takeImage && image.row.state === 'both-changed')) kept.push(image.row.path)
  if (kind === 'effect') {
    const sheet = takeMeta ? bundle.sheet : locals?.main.sheet
    if (!sheet) throw new Error('설치할 시트 정보가 없습니다.')
    if (raw && locals && Array.isArray(raw.layers)) {
      const updateAliases = (takeMeta || takeImage) && context.aliasLayers.length > 0
      if (updateAliases && answers[effectChoice]?.pick !== 'update') throw new Error('시트를 공유하는 레이어를 aixel 묶음에 맞춰야 가져올 수 있습니다.')
      const aliases = new Set(context.aliasLayers.map(layer => layer.id))
      const layers = raw.layers.map((layer: unknown) => {
        if (!isRecord(layer)) return layer
        if (layer.id === locals.main.id) return takeMeta ? { ...layer, sheet } : layer
        if (!updateAliases || typeof layer.id !== 'string' || !aliases.has(layer.id) || !isRecord(layer.sheet)) return layer
        return { ...layer, sheet: { ...layer.sheet, frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight,
          frameCount: sheet.frameCount, durations: sheet.durations } }
      })
      const next = { ...raw, layers }
      const valid = parseEffect(next)
      if (!valid.ok) throw new Error(valid.problems.join(' · '))
      install(metadata.path, registrationJsonBytes(next), metadata.path)
      kept.push('게임에서 정한 이펙트 이름, 설명과 레이어 설정')
      if (updateAliases) received.push('시트를 공유하는 레이어의 컷 정보')
    } else {
      const name = [...bundle.name].slice(0, 40).join('')
      install(metadata.path, registrationJsonBytes({ version: 2, id: asset, name, description: '', layers: [{ ...newEffectLayer('aixel', { style: 'sheet', sheet }), ...(sheet.loop && { follow: 'anchor' }) }] }), metadata.path)
    }
  } else {
    const { width, height } = imageInfo.png
    const layout: Record<string, unknown> = { ...current, version: 1, kind, displayName: context.displayName,
      motions: { ...current?.motions, [gameAsset]: { ...current?.motions[gameAsset], frameWidth: width, frameHeight: height, frameCount: 1 } } }
    if (!previous?.same) {
      const paletteFile = isRecord(current?.palette) && typeof current.palette.file === 'string' ? current.palette.file : null
      if (bundle.palette) layout.palette = { ...bundle.palette, file: paletteFile }
      else if (paletteFile === null) delete layout.palette
    }
    add('asset.json', registrationJsonBytes(layout))
    let content = { ...meta }
    if (kind === 'item') {
      const target = answers[targetChoice]?.pick === 'take-bundle' ? context.bundleTarget : context.gameTarget ?? context.bundleTarget
      content = { ...meta, ...(raw && Object.hasOwn(raw, 'combat') ? { combat: raw.combat } : {}) }
      if (poses && isRecord(meta.poseSet) && poseBytes && target) {
        content.poseSet = { ...meta.poseSet, sheet: poses.row.path, madeFor: target }
        if (removed === 'keep' || poses.row.state === 'game-owned') {
          kept.push('게임에 있는 자세')
        } else {
          install(poses.row.path, poseBytes, 'item.poses.png')
          if (takePoses) received.push('아이템 자세')
        }
      } else if (isRecord(meta.poseSet)) {
        throw new Error('아이템을 들 캐릭터를 먼저 가져와 주세요.')
      } else if (poses && removed === 'delete') {
        add(poses.row.path, null)
        received.push('아이템 자세를 지웠습니다.')
      }
      if (previous && raw && Object.hasOwn(raw, 'combat')) kept.push('게임에서 정한 아이템 전투 값')
      if (previous && context.gameTarget && target === context.gameTarget && poseBytes) kept.push(`게임에서 고른 들 캐릭터 「${context.gameTargetName}」`)
      if (answers[targetChoice]?.pick === 'take-bundle' && target && poseBytes) received.push(`들 캐릭터 변경 → 「${context.bundleTargetName}」`)
    }
    if (animation) {
      const label = kind === 'prop' ? '소품의 성공 연출' : '아이템 움직임'
      const { row, incoming, localSheet } = animation
      const moves = takeAnimation ? animation.next && { ...animation.next, sheet: row.path } : animation.local
      const sheet = takeAnimation ? incoming : localSheet
      if (moves !== undefined) {
        if (!sheet || !animationFits(moves, width, height, sheet)) {
          throw new Error(kind === 'prop' ? '고른 성공 연출이 소품 그림의 크기와 맞지 않습니다. 같은 쪽의 그림과 연출을 골라 주세요.'
            : '고른 아이템 움직임이 아이콘 크기와 맞지 않습니다. 같은 쪽의 그림과 움직임을 골라 주세요.')
        }
        content.animation = moves
        install(row.path, sheet, kind + '.animation.png')
        if (takeAnimation && row.game !== row.bundle) received.push(label)
      } else if (takeAnimation && localSheet) {
        add(row.path, null)
        received.push(label + objectParticle(label) + ' 지웠습니다.')
      }
      if (!takeAnimation && (row.state === 'game-changed' || row.state === 'both-changed')) kept.push('게임에서 고친 ' + label)
    }
    install(metadata.path, registrationJsonBytes(content), metadata.path)
  }
  // The next update compares with these, also when the game's pictures were kept.
  for (const data of [context.incomingImage, context.incomingPoses, animation?.incoming]) if (data) savePicture(data)
  if (kind === 'effect') {
    const definition = writes.get(dir + '/' + metadata.path)?.bytes
    if (!definition) throw new Error('설치할 이펙트 값을 읽을 수 없습니다.')
    const effect = parseEffect(JSON.parse(definition.toString('utf8')))
    if (!effect.ok) throw new Error(effect.problems.join(' · '))
    prepareImportedEffectBake(game, { effect: effect.value, bytes: definition, dir, sheet: bytes }, add)
  }
  if (takeMeta && metadata.game !== metadata.bundle) received.push(metadata.path)
  if (!context.layeredProp && (metadata.state === 'game-changed' || !takeMeta && metadata.state === 'both-changed')) kept.push(metadata.path)
  if (plan.files.some(file => file.state === 'game-owned')) kept.push('게임 전용 파일')

  const comparedMoves = animation?.next ?? (takeAnimation ? undefined : animation?.local)
  const installedMeta = jsonHash(meta)
  const at = new Date().toISOString()
  const registrationId = previous?.record.registrationId ?? randomUUID()
  const sourceId = previous?.record.sourceId ?? source.assetId
  const oldBundle = { [image.row.path]: fileHash(context.incomingImage),
    ...Object.fromEntries(context.layerRows.filter(row => row.bundle !== null).map(row => [row.path, row.bundle])),
    ...(poses && context.incomingPoses ? { [poses.row.path]: fileHash(context.incomingPoses) } : {}),
    ...(animation?.incoming ? { [animation.row.path]: fileHash(animation.incoming) } : {}) }
  const record = {
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset, kind, dir, registrationId, sourceId, source,
    at: previous?.record.at ?? at, updatedAt: at, revision: (previous?.record.revision ?? 0) + 1,
    transactionId: randomUUID(), bundleHash: bundle.hash, files, assetJsonFields: [],
    ...(previous?.record.aixelMigration ? { aixelMigration: previous.record.aixelMigration } : {}),
    aixelBundleFiles: oldBundle, aixelProduction: { installed: installedMeta, bundle: context.bundleMetaHash,
      ...(kind === 'item' && { bundleHold: context.bundleHold ?? null }),
      ...(installedMeta !== context.bundleMetaHash && { gameEdited: context.gameEdited && (!takeMeta || context.restorePosesOnly) }),
      ...(animation?.row.bundle || isItemAnimation(comparedMoves) ? { animation: { bundle: animation?.row.bundle ?? null,
        ...(isItemAnimation(comparedMoves) && { frameCount: comparedMoves.frameCount }) } } : {}),
      ...(kind === 'effect' ? { frameCount: bundle.sheet.frameCount } : {}) },
    aixelTransactionFiles: Object.fromEntries([...writes.values()].filter(write => write.gamePath || kind === 'effect' && write.path.startsWith('baked/')).map(write => [write.path, fileHash(write.bytes)])),
    aixelDeletedFiles: Object.fromEntries([...writes.values()].filter(write => !write.gamePath && write.bytes === null).map(write => [write.path, write.before]))
  } satisfies RegistrationV2 & Record<string, unknown>
  const markerFiles = Object.fromEntries([...writes.values()].filter(write => !write.gamePath && write.bytes !== null && !write.path.startsWith('baked/'))
    .map(write => [write.path, fileHash(write.bytes)]))
  add(REGISTRATION_MARKER, registrationJsonBytes({ version: 1, sourceId, registrationId, source, kind,
    profile: bundle.profile, targetProfile: bundle.targetProfile, rig: bundle.rig, files: markerFiles, aixelDoorSet: context.aixelDoorSet }))
  const previousHash = context.checks.find(check => check.path === registrationRecordPath(maker))?.hash ?? null
  mkdirSync(registrationPath(game, maker).path, { recursive: true })
  const { picturesChanged } = executeRegistration(game, { maker, record, previousHash, destination: previous ? 'existing' : 'absent', settingsHash: context.settingsHash,
    statusHash: null, makerLayoutHash: null, checks: context.checks.filter(check => !writes.has(check.path)), writes: [...writes.values()] }, checkpoint)
  return { status: previous ? 'updated' : 'installed', dir, asset: gameAsset, from: previous?.version ?? null,
    to: source.exportVersion, received, kept: [...new Set(kept)], picturesChanged }
}
