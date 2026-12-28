import { STANDIN_ENEMY, STANDIN_HERO, STANDIN_ITEM, isStandin, standin, standinItem } from '../../shared/maker/standin'
import { getGameMake, productionSettings } from '../productionFiles'
import { TEMPLATE_HUMAN_HEIGHT, gameReferenceHeight } from '../../shared/maker/kinds'
import { detailRects, fitsDetailImage, readTerrainDetail, TERRAIN_DETAIL_PNG } from '../../shared/maker/terrainDetail'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { PNG } from 'pngjs'
import { installedAixel } from '../aixel/library'
import { standingShadow } from '../../shared/maker/roomFootShadow'
import { readLifts } from '../../shared/stride'
import { isDirectionId } from '../../shared/animation'
import { readAssetLayout, readDirections } from '../assets/layout'
import { readPropAnimation } from '../assets/propAnimation'
import { characterMotionsForPlay } from '../characterMotions'
import { characterSettingsOf } from '../characterSettings'
import { gameConnection, idleMotion } from '../../shared/motionUse'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { isMaterialSettings } from '../../shared/maker/material'
import { mapTileHeight, roomActorNames, roomItemNames, wallView, type MapAssets, type MapSettings, type MapV2 } from '../../shared/maker/map'
import { isCollisionBox, isPropFootprint, isPropLight, PROP_LAYER_API, PROP_STATE_NAMES, propPoint, propStateFile, readExitFrameFields, readPropStates } from '../../shared/maker/prop'
import { mirroredRoomImage, type RoomSnapshot, type RoomTilesMotion } from '../../shared/maker/room'
import { usedWallNames, type RoomWallSet } from '../../shared/maker/roomWalls'
import { readExitLayer } from '../../shared/maker/topWalls'
import { boxWallPictureSizes, quarterBoxWallPictureSizes, readBoxWallOutput, readRoomQuarterBoxWallOutput, readTopWallOutput, topWallPictureSize, wallFormat } from '../../shared/maker/wall'
import { readTilesetMotion, readTilesetOutput, type TileEntry, type TilesetMaterial } from '../../shared/maker/tileset'
import { readInstalledDoorCell, withdrawnDoorCells } from '../assets/aixelDoorSet'
import { aixelMaterialId, materialLabel, readRegisteredTileMaterials, transparentAtlasLower, transparentLower } from '../assets/aixelTileBundle'
import { REGISTRATION_MARKER, registrationJson } from '../assets/registrationOutput'
import { hasMotionPicture, isGroundY, readAssetInfo } from '../assets/layout'
import { latestEffectBake } from '../assets/effectBake'
import { listEffects } from '../assets/playAssets'
import { effectLayers } from '../../shared/playAssets'
import { stillPropLayers } from '../../shared/maker/propLayers'
import { readPropLayers } from '../assets/propLayers'
import { itemAnimationFits } from '../assets/aixelKindBundle'
import { isItemAnimation } from '../../shared/maker/itemAnimation'
import { registeredAsset, registeredAssets } from '../assets/scan'
import { registeredDirectory } from '../assets/transfer'
import { readJsonOptional } from '../infra/jsonStore'
import { pngThumbnail } from '../infra/pngThumb'
import { resolveInside } from '../infra/pathGuard'
import { listMapAssets } from './mapAssetSources'
import type { RegisteredMapMaterialReader } from './ports'
import { hashRoomMaterial, legacyWallHashPictures, readTilesetMotionPictures, roomMaterialDisplayName, roomPropNames, roomPropSource, roomTerrainMaterialNames, roomTilesetSource, type RoomMaterialRevisions } from './roomMaterialRevisions'
import { createMakeStore } from './store'

const materialId = (m: TilesetMaterial): string => m.source === 'asset' ? `asset:${m.name}` : `words:${m.description.trim()}`
const unknownMaterial = { source: 'words', description: '' } as const

function roomMaterialSettings(raw: unknown) {
  if (!isRecord(raw) || raw.version !== 1 || !isMaterialSettings(raw)) return null
  return { tileSize: raw.tileSize, variants: raw.variants }
}

/**
 * What a new room may use: maker resources and registered ones, aixel tilesets, wall sets and props included. The map tool
 * reads registered tilesets, walls and props from their registered folders (tools/map/map.py resources).
 */
export function roomMaterialChoices(game: string): MapAssets {
  const make = createMakeStore(game)
  const assets = listMapAssets(make)
  const named = <T extends { name: string; displayName: string }>(choices: T[], kind: 'tileset' | 'wall' | 'prop'): T[] =>
    choices.map((choice) => {
      if (choice.displayName !== choice.name) return choice
      const asset = registeredAsset(game, choice.name)
      if (asset?.kind !== kind) return choice
      const displayName = readAssetInfo(asset.dir).displayName
      return displayName ? { ...choice, displayName } : choice
    })
  return {
    tilesets: named(assets.tilesets, 'tileset'),
    wallSets: named(assets.wallSets ?? [], 'wall'),
    props: named(assets.props, 'prop'),
    materials: listRegisteredRoomMaterials(game, make),
  }
}

export function listRegisteredRoomMaterials(game: string, store: RegisteredMapMaterialReader): NonNullable<MapAssets['materials']> {
  return registeredAssets(game).assets.flatMap(({ name, title, kind }) => {
    if (kind !== 'material' || !ASSET_NAME.test(name)) return []
    try {
      const bytes = store.readRegisteredMapMaterial(name, 'material.json')
      const settings = bytes && roomMaterialSettings(JSON.parse(bytes.toString('utf8')))
      if (!settings) return []
      const { tileSize } = settings, picture = store.readRegisteredMapMaterial(name, 'tiles.png')
      return [{ name, displayName: title, tileSize, ...(picture ? { image: pngThumbnail(PNG.sync.read(picture), tileSize, tileSize).image } : {}) }]
    } catch {
      return []
    }
  })
}

export function visibleBounds({ width, data }: PNG) {
  let top = -1, bottom = -1, left = width, right = 0
  for (let pixel = 0; pixel * 4 < data.length; pixel++) {
    if (data[pixel * 4 + 3] === 0) continue
    const x = pixel % width, y = Math.floor(pixel / width)
    if (top === -1) top = y
    bottom = y
    left = Math.min(left, x)
    right = Math.max(right, x + 1)
  }
  return top === -1 ? null : { top, left, right, height: bottom - top + 1 }
}

/** Cuts every tile, lower tile and variant out of the motion/ strips. Cut k is the k-th band from the top. */
function tilesetMotionCuts(durations: number[], [tiles, lower, variants]: PNG[], still: RoomSnapshot['tiles'][string],
  entries: readonly TileEntry[], w: number, h: number): RoomTilesMotion {
  const atlasHeight = tiles.height / durations.length
  const counts = { upper: still.variants?.upper.images.length ?? 0, lower: still.variants?.lower.images.length ?? 0 }
  if (!Number.isInteger(atlasHeight) || tiles.width !== 8 * w || lower.width !== w || lower.height !== h * durations.length ||
      (variants ? variants.width !== (counts.upper + counts.lower) * w || variants.height !== h * durations.length : still.variants)) {
    throw new Error('motion strip size')
  }
  const crop = (strip: PNG, x: number, y: number) => {
    const image = new PNG({ width: w, height: h })
    PNG.bitblt(strip, image, x, y, w, h, 0, 0)
    return { width: w, height: h, data: new Uint8Array(image.data) }
  }
  return {
    durations,
    cuts: durations.map((_, k) => {
      const cutTiles = Object.fromEntries(entries.map(({ bitmask, atlas: [x, y] }) => [bitmask, crop(tiles, x * w, k * atlasHeight + y * h)]))
      const side = (start: number, count: number) => Array.from({ length: count }, (_, index) => crop(variants, (start + index) * w, k * h))
      return {
        tiles: cutTiles,
        lowerImage: still.layout === 47 ? crop(lower, 0, k * h) : cutTiles[0],
        ...(still.variants ? { variants: {
          upper: { images: side(0, counts.upper), weights: still.variants.upper.weights },
          lower: { images: side(counts.upper, counts.lower), weights: still.variants.lower.weights }
        } } : {})
      }
    })
  }
}

function registeredNames(game: string) {
  const registeredRoot = dirname(registeredDirectory(game, 'room'))
  return existsSync(registeredRoot)
    ? readdirSync(resolveInside(game, relative(game, registeredRoot), { allowSymlink: true }), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && ASSET_NAME.test(entry.name)).map((entry) => entry.name)
    : []
}

function resourceFiles(game: string) {
  const registeredSource = (name: string, metadata: string): string | null => {
    const dir = registeredDirectory(game, name)
    return existsSync(join(dir, metadata)) ? relative(game, dir) : null
  }
  const file = (from: string, name: string): string => resolveInside(game, join(from, name), { mustBeFile: true })
  const png = (from: string, name: string): PNG => PNG.sync.read(readFileSync(file(from, name)))
  // Strip PNG instances before IPC structured cloning.
  const pixels = ({ width, height, data }: PNG) => ({ width, height, data: new Uint8Array(data) })
  return { registeredSource, file, png, pixels }
}

export function roomGameSettings(game: string) {
  try {
    const make = getGameMake(productionSettings(game))
    return { characterReferenceHeight: gameReferenceHeight(make), floorThickness: make.view === 'quarter' ? make.floorThickness : 0 }
  } catch {
    return { characterReferenceHeight: TEMPLATE_HUMAN_HEIGHT, floorThickness: 0 }
  }
}

export function roomResources(game: string, settings: MapSettings,
  map: Pick<MapV2, 'terrains' | 'tilesets' | 'props'> & Partial<Pick<MapV2, 'actors' | 'items' | 'effects' | 'exits' | 'walls' | 'goal' | 'hazard'>>, unusedTilesets: readonly string[], includePropLayers = false) {
  const store = createMakeStore(game)
  const candidates = registeredNames(game)
  const names = new Set([...settings.tilesets, ...map.tilesets.map((pair) => pair.name), ...candidates])
  const declared = new Set([...settings.tilesets, ...map.tilesets.map((pair) => pair.name)])
  const terrainIds = new Set(map.terrains.map((t) => t.id))
  const tiles: RoomSnapshot['tiles'] = {}
  const materials: NonNullable<RoomSnapshot['materials']> = Object.create(null)
  const inferred: MapV2['tilesets'] = []
  const tilesetReviews: string[] = []
  const warnings: string[] = []
  const notices: string[] = []
  const props: RoomSnapshot['props'] = Object.create(null)
  const unusableProps: NonNullable<RoomSnapshot['unusableProps']> = Object.create(null)
  const actors: RoomSnapshot['actors'] = Object.create(null)
  const items: NonNullable<RoomSnapshot['items']> = Object.create(null)
  const materialRevisions: RoomMaterialRevisions = { tilesets: Object.create(null), wallSets: Object.create(null) }
  const [w, h] = [settings.tileSize, mapTileHeight(settings)]

  const { registeredSource, file, png, pixels } = resourceFiles(game)

  for (const name of names) {
    try {
      const registered = registeredSource(name, 'tileset.json')
      if (!registered && !declared.has(name)) continue
      const spec = store.readSpec(name)
      const state = spec?.kind === 'tileset' && store.readStatus(name)?.steps['05-tileset']?.state
      const from = roomTilesetSource(game, name, state === 'done')
      if (!from) throw new Error()
      const metadata = readFileSync(file(from, 'tileset.json'))
      const raw: unknown = JSON.parse(metadata.toString('utf8'))
      if (!isRecord(raw) || (raw.layout !== 16 && raw.layout !== 47)) throw new Error()
      const meta = readTilesetOutput(raw, { tileSize: w, view: settings.view, layout: raw.layout, upper: unknownMaterial, lower: unknownMaterial })
      if (!meta) throw new Error()
      const atlasBytes = readFileSync(file(from, 'tiles.png'))
      const atlas = PNG.sync.read(atlasBytes)
      if (atlas.width !== 8 * w || atlas.height !== Math.ceil(meta.layout / 8) * h) throw new Error()
      const images: Record<number, PNG> = {}
      for (const { bitmask, atlas: [x, y] } of meta.tiles) {
        const image = new PNG({ width: w, height: h })
        PNG.bitblt(atlas, image, x * w, y * h, w, h, 0, 0)
        images[bitmask] = image
      }
      const lowerBytes = meta.layout === 47 ? readFileSync(file(from, 'lower.png')) : null
      const lowerImage = lowerBytes ? PNG.sync.read(lowerBytes) : images[0]
      if (lowerImage.width !== w || lowerImage.height !== h) throw new Error()
      const bytes: Buffer[] = [metadata, atlasBytes]
      if (lowerBytes) bytes.push(lowerBytes)
      const ids = registered ? readRegisteredTileMaterials(registrationJson(game, join(registered, REGISTRATION_MARKER))) : null
      const aixelPair = ids ? {
        upper: aixelMaterialId(ids.libraryId, ids.materials.upper), lower: aixelMaterialId(ids.libraryId, ids.materials.lower)
      } : null
      const legacy = raw.materials ?? (spec?.kind === 'tileset' && (state === 'done' || ids)
        ? { upper: materialId(spec.tileset.upper), lower: materialId(spec.tileset.lower) } : null)
      const legacyPair = isRecord(legacy) && typeof legacy.upper === 'string' && typeof legacy.lower === 'string'
        ? { upper: legacy.upper, lower: legacy.lower } : null
      const savedPair = map.tilesets.find(pair => pair.name === name)
      const oldEmptyPair = ids?.materials.lower.source === 'empty' && aixelPair && aixelPair.upper !== 'words:빈 곳'
        ? { upper: aixelPair.upper, lower: 'words:빈 곳' } : null
      const pairs = [aixelPair, legacyPair, oldEmptyPair]
      const pair = pairs.find(pair => pair && pair.upper === savedPair?.upper && pair.lower === savedPair.lower) ??
        pairs.find(pair => pair && terrainIds.has(pair.upper) && terrainIds.has(pair.lower)) ?? aixelPair ?? legacyPair
      const decoded: (typeof tiles)[string] = {
        displayName: roomMaterialDisplayName(game, name), hasProduction: spec?.kind === 'tileset',
        ...(aixelPair && { aixelMaterials: aixelPair }),
        ...(ids && { materialNames: { upper: materialLabel(ids.materials.upper), lower: materialLabel(ids.materials.lower) } }),
        ...(meta.display && { display: meta.display, light: meta.light }),
        ...(meta.quarterSides && { quarterSides: meta.quarterSides }),
        layout: meta.layout, upper: pair?.upper ?? '', lower: pair?.lower ?? '', lowerImage: pixels(lowerImage),
        tiles: Object.fromEntries(Object.entries(images).map(([mask, image]) => [mask, pixels(image)]))
      }
      if (meta.variants) {
        const { file: stripFile, upper, lower, weights } = meta.variants
        const stripBytes = readFileSync(file(from, stripFile))
        const strip = PNG.sync.read(stripBytes)
        if (strip.width !== (upper + lower) * w || strip.height !== h) throw new Error()
        const slice = (start: number, count: number) => Array.from({ length: count }, (_, index) => {
          const image = new PNG({ width: w, height: h })
          PNG.bitblt(strip, image, (start + index) * w, 0, w, h, 0, 0)
          return pixels(image)
        })
        decoded.variants = {
          upper: { images: slice(0, upper), weights: weights.upper },
          lower: { images: slice(upper, lower), weights: weights.lower }
        }
        bytes.push(stripBytes)
      }
      const motion = readTilesetMotion(raw)
      const strips = motion && readTilesetMotionPictures(motion, (path) => readFileSync(file(from, path)))
      let lowerEmpty = transparentLower(lowerImage)
      if (motion && strips) {
        bytes.push(...strips)
        try {
          const images = strips.map((strip) => PNG.sync.read(strip))
          decoded.motion = tilesetMotionCuts(motion.durations, images, decoded, meta.tiles, w, h)
          lowerEmpty &&= transparentLower(images[1]) && (meta.layout === 47 || transparentAtlasLower(images[0], w, h, motion.cuts))
        } catch {
          // The still pictures remain usable.
        }
      }
      if (motion !== undefined && !decoded.motion) {
        decoded.motionProblem = `『${decoded.displayName ?? name}』 물결 그림을 읽지 못해 멈춘 채로 보입니다.`
      }
      if (lowerEmpty) decoded.lowerEmpty = true
      const detail = readTerrainDetail(raw, [w, h],
        { upper: meta.variants?.upper ?? 0, lower: meta.variants?.lower ?? 0 }, lowerEmpty)
      if (detail === null) throw new Error()
      if (detail) {
        const rects = detailRects(detail)
        decoded.detail = detail
        if (rects.length) {
          const detailBytes = readFileSync(file(from, TERRAIN_DETAIL_PNG))
          const atlas = PNG.sync.read(detailBytes)
          if (!fitsDetailImage(rects, atlas)) throw new Error()
          decoded.detailAtlas = pixels(atlas)
          bytes.push(detailBytes)
        }
      }
      tiles[name] = decoded
      materialRevisions.tilesets[name] = hashRoomMaterial(...bytes)
      if (state === 'needs_review') tilesetReviews.push(name)
      if (!declared.has(name) || unusedTilesets.includes(name)) continue
      if (pair && pair.upper !== pair.lower && terrainIds.has(pair.upper) && terrainIds.has(pair.lower)) {
        inferred.push({ name, ...pair })
      }
    } catch {
      if (declared.has(name) && !unusedTilesets.includes(name)) warnings.push(`${name} 타일셋 그림을 읽을 수 없습니다.`)
    }
  }

  for (const name of roomTerrainMaterialNames(map)) {
    try {
      const from = registeredSource(name, 'material.json')
      if (!from) throw new Error()
      const metadata = readFileSync(file(from, 'material.json'))
      const meta = roomMaterialSettings(JSON.parse(metadata.toString('utf8')))
      if (!meta || meta.tileSize !== w) throw new Error()
      const { tileSize, variants } = meta
      const stripBytes = readFileSync(file(from, 'tiles.png'))
      const strip = PNG.sync.read(stripBytes)
      if (strip.width !== tileSize * variants || strip.height !== tileSize) throw new Error()
      const image = new PNG({ width: tileSize, height: tileSize })
      PNG.bitblt(strip, image, 0, 0, tileSize, tileSize, 0, 0)
      materials[name] = pixels(image)
      const revisions = materialRevisions.materials ??= Object.create(null)
      revisions[name] = hashRoomMaterial(metadata, stripBytes)
    } catch {
      warnings.push(`${name} 재질 그림을 읽을 수 없습니다.`)
    }
  }

  const usedProps = roomPropNames(map)
  const doorCells = new Map<string, NonNullable<ReturnType<typeof readInstalledDoorCell>>>()
  for (const name of new Set([...candidates, ...usedProps])) {
    try {
      const source = roomPropSource(game, name, store, usedProps.has(name))
      if (!source) {
        if (usedProps.has(name)) throw new Error()
        continue
      }
      const { folder: from, installed } = source
      const meta = readJsonOptional(file(from, 'prop.json'))
      if (installed && isRecord(meta) && typeof meta.tileSize === 'number' && meta.tileSize !== w && meta.exitFrame !== true) {
        unusableProps[name] = { displayName: readAssetInfo(dirname(file(from, 'prop.json'))).displayName,
          why: `한 칸 ${meta.tileSize}px 소품 · 이 방은 ${w}px`, image: { ...pixels(png(from, `${name}.png`)), ...(meta.display === 'smooth' && { display: 'smooth' as const }) } }
      }
      if (!isRecord(meta) || (meta.tileSize !== w && !(installed && meta.version === 1 && meta.tileSize === undefined)) || !propPoint(meta.anchor) ||
          !isPropFootprint(meta.footprint)) throw new Error()
      const { width, height, data } = png(from, `${name}.png`)
      props[name] = { image: { width, height, data: new Uint8Array(data) }, footprint: meta.footprint, anchor: meta.anchor,
        ...(meta.display === 'smooth' && { display: 'smooth' as const }),
        ...(meta.platform === true && { platform: true }),
        ...(meta.shadow === true || meta.bakedShadow === true || meta.fly === true ? { skipShadow: true } : {}),
        ...(isCollisionBox(meta.collision) ? { collision: meta.collision } : {}), ...(installed ? { folder: from, displayName: readAssetInfo(dirname(file(from, 'prop.json'))).displayName } : {}),
        ...(meta.exitFrame === true && meta.footprint.every((size) => size === 1) ? { exitFrame: true, ...readExitFrameFields(meta), ...(readExitLayer(meta) === 'floor' && { exitLayer: 'floor' as const }) } : {}),
        ...(meta.layers === PROP_LAYER_API ? { animated: true } : {}),
        ...(isPropLight(meta.light) ? { light: meta.light } : {}) }
      const states = (readPropStates(meta) ?? []).filter((state) => {
        try {
          const picture = png(from, propStateFile(state))
          if (picture.width !== width || picture.height !== height) return false
          if (includePropLayers) (props[name].stateImages ??= {})[state] = pixels(picture)
          return true
        } catch { return false }
      })
      if (states.length) props[name].states = states
      for (const state of new Set(map.props.flatMap(({ name: placed, timedChange, change = timedChange }) => placed === name && change ? [change.to] : []))) {
        if (!states.includes(state)) notices.push(`${props[name].displayName ?? name}에 ${PROP_STATE_NAMES[state]} 그림이 없습니다. 게임에서는 원래 그림으로 보입니다.`)
      }
      if (installed && props[name].exitSet) {
        try {
          const cell = readInstalledDoorCell(registrationJson(game, join(from, REGISTRATION_MARKER)))
          if (cell) doorCells.set(name, cell)
        } catch {
          // Without a readable registration, the picture is still available as an ordinary prop.
        }
      }
      const goalMotion = includePropLayers && installed && readPropAnimation(meta, width, height, (path) => readFileSync(file(from, path)))
      if (goalMotion) props[name].goalMotion = goalMotion
      if (includePropLayers && installed && meta.layers === PROP_LAYER_API && meta.exitFrame === undefined) {
        try {
          props[name].layers = readPropLayers(width, height, (path) => readFileSync(file(from, path)))
        } catch {
          // Keep the baked picture when a layer is missing or invalid.
        }
      }
    } catch {
      if (usedProps.has(name)) warnings.push(`${name} 소품 그림을 읽을 수 없습니다.`)
    }
  }

  for (const name of withdrawnDoorCells(doorCells)) props[name].doorSetLockRemoved = true

  const imports = new Map(installedAixel(game).filter(entry => entry.kind === 'character' && entry.base === 'import')
    .map(entry => [join(game, entry.dir).normalize('NFC'), entry]))
  const motionNames = characterMotionsForPlay(game)
  const settingsOf = characterSettingsOf(game)
  const parts = (name: string) => (Object.hasOwn(settingsOf, name) ? settingsOf[name].parts ?? [] : []).filter(({ character }) => character !== name)
  const usedActors = roomActorNames(map)
  const hands = new Set((map.actors ?? []).flatMap(({ asset, tag, spawn }) => tag === 'player' ? [] : [...spawn?.list ?? [asset]].flatMap(parts)).map(({ character }) => character))
  for (const name of new Set([...candidates, ...usedActors, ...hands])) {
    if (isStandin(name)) continue
    try {
      const from = registeredSource(name, 'asset.json')
      if (!from) throw new Error()
      const meta = readJsonOptional(file(from, 'asset.json'))
      if (!isRecord(meta) || !isRecord(meta.motions)) throw new Error()
      const kind = meta.kind ?? (registeredSource(name, 'prop.json') ? 'prop' : 'character')
      if (kind !== 'character') throw new Error()
      const motions = Object.entries(meta.motions)
        .filter(([id, entry]) => isRecord(entry) && hasMotionPicture(join(game, from), id))
        .flatMap(([name, entry]) => isRecord(entry) ? [{ name, of: typeof entry.of === 'string' ? entry.of : undefined,
          dir: isDirectionId(entry.dir) ? entry.dir : undefined }] : [])
      const directions = settings.view === 'side' ? undefined : readDirections(meta.directions)
      const layout = meta.portrait ? readAssetLayout(join(game, from)) : undefined
      const portrait = layout?.portrait
      const motion = portrait ? '기준그림' : idleMotion(motions, directions, directions?.base)?.name
      if (!motion) throw new Error()
      const frame = meta.motions[motion]
      if (!isRecord(frame)) throw new Error()
      const firstCut = (name: string, entry: Record<string, unknown>) => {
        const { frameWidth: width, frameHeight: height } = entry
        const sheet = png(from, `${name}.png`)
        if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height) ||
            width < 1 || height < 1 || width > sheet.width || height > sheet.height) throw new Error()
        const image = new PNG({ width, height })
        PNG.bitblt(sheet, image, 0, 0, width, height, 0, 0)
        return image
      }
      const image = firstCut(motion, frame)
      const { width, height } = image
      const base = meta.motions.기준그림
      const baseAnchor = actorAnchor(base)
      // The base picture's anchor on a wider idle canvas, as directions.gd picture_anchor works it out.
      const grown = isRecord(base) && typeof base.frameWidth === 'number' ? Math.floor((width - base.frameWidth) / 2) : 0
      const anchor = actorAnchor(frame) ?? (baseAnchor && [baseAnchor[0] + grown, baseAnchor[1]])
      const groundY = actorGround(frame) ?? actorGround(base)
      const imported = imports.get(join(game, from).normalize('NFC'))
      const cx = anchor?.[0] ?? Math.floor(width / 2), cy = groundY ?? anchor?.[1] ?? height
      const shadowShapes: NonNullable<RoomSnapshot['actors'][string]['shadowShapes']> = {}
      if (directions && meta.display === 'smooth' && !meta.bakedShadow) {
        const hop = Object.values(meta.motions).some(m => isRecord(m) && typeof m.frameCount === 'number' && readLifts(m.lifts, m.frameCount))
        const shape = hop || (imported && quadruped(game, from)) ? standingShadow(image, cx, cy, hop) : undefined
        if (shape) shadowShapes.base = shape
        for (const dir of directions.drawn) {
          if (!shape || dir === directions.base) continue
          const choice = motions.find(m => m.dir === dir && m.of === '기준그림') ?? idleMotion(motions, directions, dir)
          if (!choice || choice.dir !== dir) continue
          const entry = meta.motions[choice.name]
          if (!isRecord(entry)) continue
          try {
            const cut = firstCut(choice.name, entry)
            const pivot = actorAnchor(entry)
            const side = standingShadow(cut, pivot?.[0] ?? cx + Math.floor((cut.width - width) / 2), actorGround(entry) ?? pivot?.[1] ?? cy, hop)
            if (side) shadowShapes[dir] = side
          } catch { /* A missing direction keeps the base shadow. */ }
        }
      }
      const expressions = portrait && layout && motions.flatMap(({ name }) => {
        const { frameWidth, frameHeight, frameCount, hold, durations } = layout.motions[name]
        if (!frameWidth || !frameHeight || !frameCount) return []
        const path = name + '.png'
        const bytes = readFileSync(file(from, path))
        const sheetWidth = frameWidth * frameCount
        if (bytes.length < 24 || bytes.readUInt32BE(16) !== sheetWidth || bytes.readUInt32BE(20) !== frameHeight) return []
        return [{ name, file: join(from, path), hold, durations: durations ?? Array<number>(frameCount).fill(100),
          sheet: { ...(meta.display === 'smooth' && { display: 'smooth' as const }), frameWidth, frameHeight, frameCount, sheetWidth, sheetHeight: frameHeight, image: 'data:image/png;base64,' + bytes.toString('base64') } }]
      })
      actors[name] = {
        idleChoices: motions.filter(m => !m.dir && m.name !== '기준그림').map(m => m.name),
        ...(meta.display === 'smooth' && { display: 'smooth' as const }),
        ...(settingsOf[name]?.footpath?.stitch?.enabled && { stitch: settingsOf[name].footpath.stitch }),
        ...(settingsOf[name]?.jump && { jump: settingsOf[name].jump }),
        ...(settingsOf[name]?.speed && { speed: settingsOf[name].speed }),
        ...(settingsOf[name]?.shadow && { shadow: true }),
        ...(settingsOf[name]?.fly || meta.bakedShadow === true ? { skipShadow: true } : {}),
        ...(portrait && { portrait, expressions }),
        ...(imported ? { aixel: { exportVersion: imported.source.exportVersion, importedAt: imported.importedAt,
          gameConnection: gameConnection(motions, directions, motionNames, settings.view === 'side') } } : {}),
        image: { width, height, data: new Uint8Array(image.data) },
        displayName: typeof meta.displayName === 'string' ? meta.displayName.trim() : undefined,
        ...(meta.role === 'player' || meta.role === 'enemy' || meta.role === 'boss' ||
            meta.role === 'portrait' || meta.role === 'prop' || meta.role === 'item' ? { role: meta.role } : {}),
        ...(typeof meta.gameScale === 'number' && Number.isFinite(meta.gameScale) && meta.gameScale > 0 ? { gameScale: meta.gameScale } : {}),
        ...(parts(name).length ? { parts: parts(name) } : {}),
        visibleBounds: visibleBounds(image),
        anchor: [cx, cy],
        ...(shadowShapes.base && { shadowShapes }),
        file: join(from, `${motion}.png`)
      }
    } catch {
      if (map.actors?.some(({ asset, spawn }) => asset === name && !spawn)) warnings.push(`${name} 캐릭터 그림을 읽을 수 없습니다.`)
      else if (map.actors?.some(({ spawn }) => spawn?.list.includes(name))) notices.push(`${name} 캐릭터가 없습니다. 게임에서는 차례로 나오는 적에서 빠집니다.`)
      else if (hands.has(name)) notices.push(`손으로 붙인 ${name} 캐릭터가 없습니다. 게임에서는 그 손이 빠집니다.`)
      else if (usedActors.has(name)) notices.push(`초상으로 쓸 ${name} 캐릭터가 없습니다. 게임에서는 대사만 보입니다.`)
    }
  }
  const empty = !Object.values(actors).some(actor => actor.role !== 'portrait')
  for (const id of [STANDIN_HERO, STANDIN_ENEMY]) {
    if (empty || usedActors.has(id)) actors[id] = standin(id, roomGameSettings(game).characterReferenceHeight)
  }
  const usedItems = roomItemNames(map)
  for (const name of new Set([...candidates, ...usedItems])) {
    if (name === STANDIN_ITEM) continue
    try {
      const from = registeredSource(name, 'item.json')
      if (!from) throw new Error()
      const image = png(from, `${name}.png`)
      items[name] = { image: pixels(image), anchor: [Math.floor(image.width / 2), image.height], file: join(from, `${name}.png`),
        displayName: readAssetInfo(dirname(file(from, 'item.json'))).displayName }
      try {
        const meta = readJsonOptional(file(from, 'item.json'))
        if (!isRecord(meta)) continue
        if (meta.display === 'smooth') items[name].display = 'smooth'
        const { animation } = meta
        if (includePropLayers && isItemAnimation(animation)) {
          const bytes = readFileSync(file(from, animation.sheet))
          if (image.width === image.height && itemAnimationFits(animation, image.width, bytes)) {
            items[name].layers = [{ sheet: pixels(PNG.sync.read(bytes)), cellWidth: image.width, cellHeight: image.height,
              columns: animation.frameCount, durations: animation.durations, x: 0, y: 0, blend: 'normal', ...(!animation.loop && { once: true as const }) }]
          }
        }
      } catch {
        // Keep the icon when the cuts are missing or invalid, as in Godot.
      }
    } catch {
      if (usedItems.has(name)) warnings.push(`${name} 아이템 그림을 읽을 수 없습니다.`)
    }
  }
  if (!Object.keys(items).length || usedItems.has(STANDIN_ITEM)) items[STANDIN_ITEM] = standinItem()
  const walls = readRoomWalls(game, settings, undefined, candidates, usedWallNames(map.walls), warnings)
  materialRevisions.wallSets = walls.wallRevisions
  const effects: NonNullable<RoomSnapshot['effects']> = Object.create(null)
  const usedEffects = new Set(map.effects?.map(({ asset }) => asset))
  if (map.hazard?.effect) usedEffects.add(map.hazard.effect)
  if (map.goal?.effect) usedEffects.add(map.goal.effect)
  for (const exit of map.exits ?? []) {
    if (exit.markerEffect) usedEffects.add(exit.markerEffect)
    if (exit.arrival?.effect) usedEffects.add(exit.arrival.effect)
  }
  for (const { effect, dir, id, baked } of includePropLayers || usedEffects.size ? listEffects(game) : []) {
    if (!effect || !baked || (!includePropLayers && !usedEffects.has(id))) continue
    try {
      const base = join(game, dir)
      const record = latestEffectBake(base)
      if (!record || record.effectId !== id) continue
      let cycle = 0
      const layers = [...effectLayers(effect)].sort((a, b) => a.order - b.order).flatMap(layer => {
        const cells = record.layers.find(entry => entry.id === layer.id)
        if (!cells) return []
        const { cellWidth, cellHeight, durations, columns, anchor, resolution = 1 } = cells
        const sheet = pixels(PNG.sync.read(readFileSync(join(base, cells.png))))
        if (columns * cellWidth > sheet.width || Math.ceil(durations.length / columns) * cellHeight > sheet.height ||
          !durations.length || durations.some(ms => !(ms > 0))) throw new Error('잘못된 컷')
        cycle = Math.max(cycle, layer.delayMs + durations.reduce((a, b) => a + b, 0))
        // Pick a visible cut for the palette and for grabbing a fading effect.
        const coverage = durations.map(() => 0)
        for (let y = 0; y < sheet.height; y++) for (let x = 0; x < sheet.width; x++) {
          const i = Math.floor(y / cellHeight) * columns + Math.floor(x / cellWidth)
          if (i < coverage.length) coverage[i] += sheet.data[(y * sheet.width + x) * 4 + 3]
        }
        return [{ sheet, cellWidth, cellHeight, durations, columns, blend: cells.blend ?? 'normal' as const,
          x: Math.round(layer.offsetX - anchor.x / resolution), y: Math.round(layer.offsetY - anchor.y / resolution),
          effect: { delay: layer.delayMs, cycle, resolution, still: coverage.indexOf(Math.max(...coverage)) } }]
      })
      if (!layers.length) continue
      const left = Math.min(...layers.map(l => l.x)), top = Math.min(...layers.map(l => l.y))
      for (const layer of layers) { layer.x -= left; layer.y -= top; layer.effect.cycle = cycle }
      const width = Math.max(...layers.map(l => l.x + Math.ceil(l.cellWidth / l.effect.resolution)))
      const height = Math.max(...layers.map(l => l.y + Math.ceil(l.cellHeight / l.effect.resolution)))
      if (width * height > 4096 * 4096) continue
      effects[id] = { image: stillPropLayers(layers, width, height), anchor: [-left, -top], displayName: effect.name, layers }
    } catch { /* A broken bake must not prevent opening the room. */ }
  }
  for (const id of usedEffects) if (!effects[id]) warnings.push(`${id} 이펙트의 구운 그림을 읽을 수 없습니다.`)
  return { tiles, materials, props, unusableProps, actors, items, effects, ...walls, materialRevisions, inferred, tilesetReviews, warnings, notices }
}

export function readRoomWalls(game: string, settings: MapSettings, known?: RoomSnapshot['wallRevision'],
  candidates = registeredNames(game), usedWalls = new Set<string>(), warnings: string[] = []) {
  const { registeredSource, file, pixels } = resourceFiles(game)
  const [w, h] = [settings.tileSize, mapTileHeight(settings)]
  const wallSets: RoomSnapshot['wallSets'] = Object.create(null)
  const wallRevisions: RoomMaterialRevisions['wallSets'] = Object.create(null)
  const stamps: Record<string, string> = Object.create(null)
  const wallSetProblems: string[] = []
  if (wallView(settings.view)) {
    for (const name of new Set([...candidates, ...usedWalls])) {
      try {
        const from = registeredSource(name, 'wall.json')
        if (!from) throw new Error()
        const metadata = readFileSync(file(from, 'wall.json'))
        const meta: unknown = JSON.parse(metadata.toString('utf8'))
        const format = wallFormat(meta)
        if (!isRecord(meta)) throw new Error()
        const top = format === 'top-front' || format === 'top-box'
        // A set this editor does not read (an old side view one) is still named with its reason when its view is
        // not the room's, not dropped as unreadable. Quarter box sets are read below.
        const view = top ? 'top-down' : meta.view
        if (format === null && (typeof view !== 'string' || view === settings.view)) throw new Error()
        const mismatch = view !== settings.view ? '시점이 방과 다릅니다.'
          : meta.tileSize !== w || (!top && (meta.tileWidth !== w || meta.tileHeight !== h)) ? '한 칸 크기가 방과 다릅니다.' : null
        if (mismatch) {
          stamps[name] = mismatch
          wallSetProblems.push(`${name} · ${mismatch}`)
          throw new Error(mismatch)
        }
        if (format === null) throw new Error()
        // Send only the changed banks. Content hashes still guard the actual save.
        const directory = dirname(file(from, 'wall.json'))
        stamps[name] = readdirSync(directory).filter(entry =>
          ['walls.png', 'walls-low.png', 'shade.png', 'wall.json', 'asset.json'].includes(entry))
          .sort().map(entry => {
            const { ino, size, mtimeNs, ctimeNs } = statSync(file(from, entry), { bigint: true })
            return `${entry}:${ino}:${size}:${mtimeNs}:${ctimeNs}`
          }).join('|')
        if (known?.stamps[name] === stamps[name]) {
          if (known.hashes[name]) wallRevisions[name] = known.hashes[name]
          continue
        }
        const crop = (atlas: PNG, x: number, y: number, pieceHeight: number) => {
          const image = new PNG({ width: w, height: pieceHeight })
          PNG.bitblt(atlas, image, x * w, y * pieceHeight, w, pieceHeight, 0, 0)
          return pixels(image)
        }
        if (format === 'quarter-box') {
          // Rows of the high bank, then of the low bank, each piece T × (H + T/2).
          const output = readRoomQuarterBoxWallOutput(meta)
          if (!output) throw new Error()
          const { walls } = quarterBoxWallPictureSizes(output)
          const bytes = readFileSync(file(from, 'walls.png'))
          const atlas = PNG.sync.read(bytes)
          if (atlas.width !== walls.width || atlas.height !== walls.height) throw new Error()
          const pieceHeight = output.highHeight + output.tileHeight
          const variants = Array.from({ length: 2 * output.variants }, (_, y) => Object.fromEntries(
            output.pieces.map(({ index, atlas: [x] }) => [index, crop(atlas, x, y, pieceHeight)])))
          wallSets[name] = { box: { variants }, height: output.highHeight, lowHeight: output.lowHeight,
            fallback: -1, masks: {}, high: variants[0], low: {}, displayName: readAssetInfo(dirname(file(from, 'wall.json'))).displayName }
          wallRevisions[name] = hashRoomMaterial(metadata, bytes, ...legacyWallHashPictures(game, from, meta))
          continue
        }
        if (format === 'top-box') {
          const output = readBoxWallOutput(meta, true)
          if (!output) throw new Error()
          const displayName = readAssetInfo(dirname(file(from, 'wall.json'))).displayName
          const { walls } = boxWallPictureSizes(output)
          const bytes = readFileSync(file(from, 'walls.png'))
          const atlas = PNG.sync.read(bytes)
          if (atlas.width !== walls.width || atlas.height !== walls.height) throw new Error()
          const variants = Array.from({ length: output.variants }, (_, y) => Object.fromEntries(
            output.pieces.map(({ index, atlas: [x] }) => [index, crop(atlas, x, y, w)])))
          wallSets[name] = { view: 'top-down', box: { variants }, height: w, lowHeight: w,
            fallback: -1, masks: {}, high: variants[0], low: {}, displayName }
          wallRevisions[name] = hashRoomMaterial(metadata, bytes, ...legacyWallHashPictures(game, from, meta))
          continue
        }
        if (format === 'top-front') {
          const output = readTopWallOutput(meta)
          if (!output) throw new Error()
          const bytes = readFileSync(file(from, 'walls.png'))
          const atlas = PNG.sync.read(bytes)
          const { width, height } = topWallPictureSize(output)
          if (atlas.width !== width || atlas.height !== height) throw new Error()
          const set: RoomWallSet = { view: 'top-down', height, lowHeight: height, fallback: output.fallback, masks: {}, high: {}, low: {},
            displayName: readAssetInfo(dirname(file(from, 'wall.json'))).displayName }
          for (const { index, atlas: [x], flipX } of output.pieces) {
            const image = new PNG({ width: w, height })
            PNG.bitblt(atlas, image, x * w, 0, w, height, 0, 0)
            set.high[index] = flipX ? mirroredRoomImage(pixels(image)) : pixels(image)
          }
          wallSets[name] = set
          wallRevisions[name] = hashRoomMaterial(metadata, bytes)
          continue
        }
        if (!propPoint([meta.columns, meta.fallback]) ||
            !isRecord(meta.high) || !isRecord(meta.low) || !propPoint([meta.high.height, meta.low.height])) throw new Error()
        const { columns, fallback } = meta as { columns: number; fallback: number }
        const height = Number(meta.high.height), lowHeight = Number(meta.low.height)
        if (columns < 1 || lowHeight < 1 || height < lowHeight || !Array.isArray(meta.pieces) ||
            meta.high.file !== 'walls.png' || meta.low.file !== 'walls-low.png') throw new Error()
        const highBytes = readFileSync(file(from, meta.high.file))
        const lowBytes = readFileSync(file(from, meta.low.file))
        const high = PNG.sync.read(highBytes)
        const low = PNG.sync.read(lowBytes)
        if (high.width !== columns * w || low.width !== columns * w || high.height % (h + height) ||
            low.height % (h + lowHeight)) throw new Error()
        const set: RoomWallSet = { height, lowHeight, fallback, masks: {}, high: {}, low: {}, displayName: readAssetInfo(dirname(file(from, 'wall.json'))).displayName }
        for (const piece of meta.pieces) {
          if (!isRecord(piece) || !propPoint([piece.index, piece.mask]) || !propPoint(piece.atlas)) throw new Error()
          const [x, y] = piece.atlas
          const index = Number(piece.index), mask = Number(piece.mask)
          if (index < 0 || mask < 0 || mask > 85 || x < 0 || x >= columns || y < 0 ||
              (y + 1) * (h + height) > high.height || (y + 1) * (h + lowHeight) > low.height ||
              Object.hasOwn(set.high, index) || Object.hasOwn(set.masks, mask)) throw new Error()
          set.masks[mask] = index
          set.high[index] = crop(high, x, y, h + height)
          set.low[index] = crop(low, x, y, h + lowHeight)
        }
        if (!Object.hasOwn(set.high, fallback) || set.masks[65] !== fallback) throw new Error()
        wallSets[name] = set
        wallRevisions[name] = hashRoomMaterial(metadata, highBytes, lowBytes)
      } catch {
        if (usedWalls.has(name)) warnings.push(`${name} 벽 그림을 읽을 수 없습니다.`)
      }
    }
  }
  wallSetProblems.sort()
  const wallRevision = { hashes: wallRevisions, stamps }
  return { wallSets, wallRevisions, wallSetProblems, wallRevision }
}

function quadruped(game: string, from: string) {
  try {
    const marker = registrationJson(game, join(from, REGISTRATION_MARKER))
    return isRecord(marker) && isRecord(marker.rig) && marker.rig.body === 'quadruped'
  } catch { return false }
}

function actorAnchor(frame: unknown) {
  if (!isRecord(frame)) return
  const point = isRecord(frame.anchor) ? [frame.anchor.x, frame.anchor.y] : frame.anchor
  return propPoint(point) ? point : undefined
}

function actorGround(frame: unknown) {
  if (!isRecord(frame)) return
  const rig = isRecord(frame.partRig) ? frame.partRig.groundY : undefined
  if (typeof rig === 'number' && Number.isInteger(rig)) return rig
  if (typeof frame.frameHeight === 'number' && isGroundY(frame.directionGroundY, frame.frameHeight)) return frame.directionGroundY
}
