import { detailRects, fitsDetailImage, readTerrainDetail, TERRAIN_DETAIL_PNG } from '../../shared/maker/terrainDetail'
import { PNG } from 'pngjs'
import { CAMERA_VIEWS } from '../../shared/maker/kinds'
import { isMaterialSettings, readMaterialOutput, REPEAT_DIRECTIONS } from '../../shared/maker/material'
import { isTilesetMotionPath, isTilesetSettings, readTilesetMotion, readTilesetOutput } from '../../shared/maker/tileset'
import { quarterBoxWallPictureSizes, readQuarterBoxWallOutput, boxWallPictureSizes, readBoxWallOutput, readQuarterWallOutput, readTopWallOutput, topWallPictureSize, wallFormat } from '../../shared/maker/wall'
import { isRecord } from '../workbench'
import { aixelUuid } from './aixelIdentity'
import { parseProductionPalette } from './layout'
import { hasTilesetVariants, readImage, TILESET_VARIANTS, validateTilesetVariants } from './registrationOutput'

export type AixelTileKind = 'material' | 'tileset' | 'wall'
export const isAixelTileKind = (kind: unknown): kind is AixelTileKind =>
  kind === 'material' || kind === 'tileset' || kind === 'wall'

type MaterialRef = { source: 'asset'; assetId: string; name: string } | { source: 'words'; description: string }
type LowerMaterialRef = MaterialRef | { source: 'empty' }
export type AixelMaterials = { upper: MaterialRef; lower: LowerMaterialRef }

function materialRef(raw: unknown): MaterialRef | null {
  if (!isRecord(raw)) return null
  if (raw.source === 'asset' && aixelUuid(raw.assetId) && typeof raw.name === 'string' && raw.name.trim()) {
    return { source: 'asset', assetId: raw.assetId, name: raw.name.trim() }
  }
  if (raw.source === 'words' && typeof raw.description === 'string' && raw.description.trim()) {
    return { source: 'words', description: raw.description.trim() }
  }
  return null
}

export function readAixelMaterials(raw: unknown): AixelMaterials | null {
  if (!isRecord(raw)) return null
  const upper = materialRef(raw.upper)
  const lower = isRecord(raw.lower) && raw.lower.source === 'empty' ? { source: 'empty' } as const : materialRef(raw.lower)
  return upper && lower ? { upper, lower } : null
}

export function readRegisteredTileMaterials(marker: unknown) {
  if (!isRecord(marker) || marker.version !== 1 || marker.kind !== 'tileset' || !isRecord(marker.source) ||
      marker.source.type !== 'asset-tool' || typeof marker.source.libraryId !== 'string' || !marker.source.libraryId.trim()) return null
  const materials = readAixelMaterials(marker.materials)
  return materials ? { libraryId: marker.source.libraryId, materials } : null
}

export const EMPTY_LOWER_MATERIAL = 'empty:lower'

export function aixelMaterialId(libraryId: string, ref: LowerMaterialRef): string {
  if (ref.source === 'asset') return 'aixel:' + libraryId + '/' + ref.assetId
  return ref.source === 'empty' ? EMPTY_LOWER_MATERIAL : 'words:' + ref.description
}

export function materialLabel(ref: LowerMaterialRef): string {
  if (ref.source === 'asset') return ref.name
  return ref.source === 'empty' ? '빈 곳' : ref.description
}

export const transparentLower = (image: { data: Uint8Array }) =>
  image.data.every((value, index) => index % 4 !== 3 || value === 0)

export function transparentAtlasLower(atlas: PNG, width: number, height: number, cuts: number): boolean {
  const cutHeight = atlas.height / cuts
  for (let cut = 0; cut < cuts; cut++) {
    for (let y = cut * cutHeight; y < cut * cutHeight + height; y++) {
      const start = 4 * y * atlas.width
      if (!transparentLower({ data: atlas.data.subarray(start, start + 4 * width) })) return false
    }
  }
  return true
}

const emptyMaterial = { source: 'words', description: '' } as const

export function tileSettings(raw: unknown) {
  if (!isRecord(raw)) return null
  const settings = { tileSize: raw.tileSize, view: raw.view, layout: raw.layout, upper: emptyMaterial, lower: emptyMaterial }
  return isTilesetSettings(settings) ? settings : null
}

const primaryPictures = { material: 'tiles.png', tileset: 'tiles.png', wall: 'walls.png' } as const
export const tilePicture = (kind: AixelTileKind) => primaryPictures[kind]

export function tileMetadata(bytes: Buffer | null | undefined, path: string): unknown {
  try {
    return bytes ? JSON.parse(bytes.toString('utf8')) as unknown : null
  } catch {
    throw new Error(path + '의 내용을 확인하세요.')
  }
}

export function wallPictures(raw: unknown): string[] {
  switch (wallFormat(raw)) {
    case 'quarter': return ['walls.png', 'walls-low.png']
    case 'top-front': return ['walls.png']
    case 'quarter-box': {
      const output = readQuarterBoxWallOutput(raw)
      if (!output) throw new Error('wall.json의 쿼터뷰 상자 벽 조각, 높이와 그늘 구성을 확인하세요.')
      return output.shade ? ['walls.png', 'shade.png'] : ['walls.png']
    }
    case 'top-box': {
      const output = readBoxWallOutput(raw)
      if (!output) throw new Error('wall.json의 상자 벽 조각, 변형과 그늘 구성을 확인하세요.')
      return output.shade ? ['walls.png', 'shade.png'] : ['walls.png']
    }
    default: {
      const { version, view, shape } = isRecord(raw) ? raw : {}
      const value = (field: unknown) => JSON.stringify(field) ?? '없음'
      throw new Error(`wall.json에서 지원하지 않는 벽 세트 형식입니다 (version=${value(version)}, view=${value(view)}, shape=${value(shape)}). 앱을 새로 받으세요. 최신 앱에서도 같은 문제가 나면 aixel에서 다시 내보내세요.`)
    }
  }
}

export function checkTileFiles(kind: AixelTileKind, files: ReadonlyMap<string, Buffer>, materials: AixelMaterials | null) {
  const metadata = kind + '.json'
  const raw = tileMetadata(files.get(metadata), metadata)
  const motions: Record<string, { frameWidth: number; frameHeight: number; frameCount: 1 }> = {}
  function check(path: string, width: number, height: number) {
    const image = readImage(files.get(path), path)
    if (image.width !== width || image.height !== height) {
      throw new Error(`${path}의 크기가 ${metadata}과 다릅니다. 필요 ${width}×${height}, 실제 ${image.width}×${image.height}`)
    }
    motions[path.slice(0, -4)] = { frameWidth: image.width, frameHeight: image.height, frameCount: 1 }
    return image
  }
  if (kind === 'material') {
    const output = isMaterialSettings(raw) && readMaterialOutput(raw, raw)
    if (!output) throw new Error('material.json의 재질 크기, 반복, 변형과 검사 값을 확인하세요.')
    check('tiles.png', output.tileSize * output.variants, output.tileSize)
    const repeat = REPEAT_DIRECTIONS.find(({ id }) => id === output.repeat)!.label
    return { motions, detail: `재질 ${output.tileSize}px · ${repeat} 반복 · 변형 ${output.variants}` }
  }
  if (kind === 'tileset') {
    const settings = tileSettings(raw)
    const output = settings && readTilesetOutput(raw, settings)
    if (!output || !isRecord(raw) || raw.lower !== (output.layout === 47 ? 'lower.png' : null) || !materials) {
      throw new Error('tileset.json의 타일 구성과 export.json의 위·아래 재질을 확인하세요.')
    }
    const { layout, tileSize, tileWidth, tileHeight, columns, view } = output
    const atlas = check('tiles.png', columns * tileWidth, Math.ceil(layout / columns) * tileHeight)
    const lower = check('lower.png', tileWidth, tileHeight)
    let lowerEmpty = layout === 16 ? transparentAtlasLower(atlas, tileWidth, tileHeight, 1) : transparentLower(lower)
    if (!output.variants && files.has(TILESET_VARIANTS)) throw new Error('variants.png를 지키려면 변형을 적은 tileset.json도 지켜야 합니다.')
    validateTilesetVariants(raw, () => readImage(files.get(TILESET_VARIANTS), TILESET_VARIANTS))
    const motion = readTilesetMotion(raw)
    if (motion === null) throw new Error('tileset.json의 물결 컷 수와 시간을 확인하세요.')
    const strips = motion ? Object.entries(motion.files) : []
    const cuts = motion?.cuts ?? 1
    if ([...files.keys()].some(path => isTilesetMotionPath(path) && !strips.some(([, file]) => file === path))) {
      throw new Error('물결 그림(motion/)을 지키려면 물결을 적은 tileset.json도 지켜야 합니다.')
    }
    for (const [first, path] of strips) {
      // motion/* are cut strips, not game motions: their names would break the asset.json motion name rule.
      const still = readImage(files.get(first + '.png'), first + '.png')
      const strip = readImage(files.get(path), path)
      if (strip.width !== still.width || strip.height !== still.height * cuts) {
        throw new Error(`${path}의 크기가 ${metadata}과 다릅니다. 필요 ${still.width}×${still.height * cuts}, 실제 ${strip.width}×${strip.height}`)
      }
      if (!strip.data.subarray(0, still.data.length).equals(still.data)) throw new Error(`${path}의 첫 컷이 ${first}.png와 다릅니다.`)
      if (first === 'lower') lowerEmpty &&= transparentLower(strip)
      if (first === 'tiles' && layout === 16) lowerEmpty &&= transparentAtlasLower(strip, tileWidth, tileHeight, cuts)
    }
    if (materials.lower.source === 'empty' && (!lowerEmpty || !transparentLower(lower))) {
      throw new Error('아래 재질을 빈 곳으로 표시하려면 아래 그림이 모든 컷에서 투명해야 합니다.')
    }
    const terrainDetail = tileBundleDetail(raw, output, lowerEmpty)
    const rects = terrainDetail ? detailRects(terrainDetail) : []
    if (rects.length && !fitsDetailImage(rects, readImage(files.get(TERRAIN_DETAIL_PNG), TERRAIN_DETAIL_PNG))) {
      throw new Error('detail.png 밖을 가리키는 지형 장식이 있습니다.')
    }
    if (!rects.length && files.has(TERRAIN_DETAIL_PNG)) throw new Error('detail.png를 지키려면 장식을 적은 tileset.json도 지켜야 합니다.')
    const camera = CAMERA_VIEWS.find(({ id }) => id === view)!.label
    const moving = output.display ? ' · 매끈한 바닥' : motion ? ` · 물결 ${motion.cuts}컷` : ''
    return { motions, lowerEmpty, detail: `타일셋 ${layout}장 · ${tileSize}px · ${camera} · 위 ${materialLabel(materials.upper)}, 아래 ${materialLabel(materials.lower)}${moving}` }
  }
  const pictures = wallPictures(raw)
  if (!pictures.includes('shade.png') && files.has('shade.png')) {
    throw new Error('shade.png를 지키려면 그늘을 적은 wall.json도 지켜야 합니다.')
  }
  const format = wallFormat(raw)
  if (format === 'quarter-box') {
    const box = readQuarterBoxWallOutput(raw)!
    const { walls, shade } = quarterBoxWallPictureSizes(box)
    check('walls.png', walls.width, walls.height)
    if (box.shade) check('shade.png', shade.width, shade.height)
    return { motions, detail: `벽 세트 쿼터뷰 · 상자 · 조각 ${box.pieces.length} · 변형 ${box.variants}` }
  }
  if (format === 'top-box') {
    const box = readBoxWallOutput(raw)!
    const { walls, shade } = boxWallPictureSizes(box)
    check('walls.png', walls.width, walls.height)
    if (shade) check('shade.png', shade.width, shade.height)
    return { motions, detail: `벽 세트 위에서 봄 · 상자 · 조각 ${box.pieces.length} · 변형 ${box.variants}` }
  }
  if (format === 'top-front') {
    const top = readTopWallOutput(raw)
    if (!top) throw new Error('wall.json의 위에서 본 조각 구성과 앞면 높이를 확인하세요.')
    const { width, height } = topWallPictureSize(top)
    check('walls.png', width, height)
    return { motions, detail: `벽 세트 위에서 봄 · 앞면 ${top.frontHeight}칸 · 조각 ${top.pieces.length}` }
  }
  const read = readQuarterWallOutput(raw)
  if (!read) throw new Error('wall.json의 조각 구성과 벽 높이를 확인하세요.')
  const { settings, sizes } = read
  for (const [motion, { width, height }] of Object.entries(sizes)) check(motion + '.png', width, height)
  return { motions, detail: `벽 세트 쿼터뷰 · 높이 ${settings.height}칸 · 조각 ${settings.layout}` }
}

function tileBundleDetail(raw: Record<string, unknown>, output: NonNullable<ReturnType<typeof readTilesetOutput>>, lowerEmpty: boolean) {
  const detail = readTerrainDetail(raw, [output.tileWidth, output.tileHeight],
    { upper: output.variants?.upper ?? 0, lower: output.variants?.lower ?? 0 }, lowerEmpty)
  if (detail === null) throw new Error('tileset.json의 지형 장식 크기, 비율과 배치 규칙을 확인하세요.')
  return detail
}

export function tileBundleDetailPng(raw: unknown): boolean {
  const settings = tileSettings(raw)
  const output = settings && readTilesetOutput(raw, settings)
  const detail = output && isRecord(raw) && tileBundleDetail(raw, output, false)
  return !!detail && detailRects(detail).length > 0
}

export function readTileBundle(kind: AixelTileKind, layout: Buffer, rawMaterials: unknown, read: (path: string) => Buffer) {
  const raw = tileMetadata(layout, 'asset.json')
  if (!isRecord(raw) || raw.version !== 1 || raw.kind !== kind ||
      Object.keys(raw).some(key => !['version', 'kind', 'palette'].includes(key))) {
    throw new Error('asset.json의 묶음 종류를 확인하세요.')
  }
  const palette = parseProductionPalette(raw.palette)
  if (raw.palette !== undefined && (!palette || !isRecord(raw.palette) || raw.palette.file !== null ||
      Object.keys(raw.palette).some(key => key !== 'file' && key !== 'colors'))) {
    throw new Error('asset.json의 제작 팔레트를 확인하세요.')
  }
  const materials = readAixelMaterials(rawMaterials)
  if (kind === 'tileset' ? !materials : rawMaterials !== undefined) {
    throw new Error('export.json의 위·아래 재질은 타일셋에만 필요합니다.')
  }
  const metadata = kind + '.json'
  const meta = read(metadata)
  const paths = kind === 'wall' ? wallPictures(tileMetadata(meta, metadata))
    : kind === 'tileset' ? ['tiles.png', 'lower.png'] : ['tiles.png']
  const inputs = new Map([[metadata, meta], ...paths.map(path => [path, read(path)] as const)])
  if (kind === 'tileset' && hasTilesetVariants(tileMetadata(inputs.get(metadata), metadata))) {
    inputs.set(TILESET_VARIANTS, read(TILESET_VARIANTS))
  }
  if (kind === 'tileset' && tileBundleDetailPng(tileMetadata(meta, metadata))) {
    inputs.set(TERRAIN_DETAIL_PNG, read(TERRAIN_DETAIL_PNG))
  }
  const motion = kind === 'tileset' ? readTilesetMotion(tileMetadata(meta, metadata)) : undefined
  if (motion) for (const path of Object.values(motion.files)) inputs.set(path, read(path))
  return { kind, inputs, palette, materials, ...checkTileFiles(kind, inputs, materials) }
}
