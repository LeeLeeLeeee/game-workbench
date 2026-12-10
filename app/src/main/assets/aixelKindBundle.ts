import { validTileSize } from '../../shared/maker/kinds'
import { isCollisionBox, isPropLayerPath, isPropLight, PROP_LAYER_MANIFEST, propPoint } from '../../shared/maker/prop'
import { parseEffect, readSheet } from '../../shared/playAssets'
import { isWeaponPoseSet } from '../../shared/weapon'
import { isRecord } from '../workbench'
import { aixelUuid } from './aixelIdentity'
import { parseProductionPalette } from './layout'
import { readImage } from './registrationOutput'

const fields = (raw: Record<string, unknown>, keys: string[]) => Object.keys(raw).every(key => keys.includes(key))

export function itemProduction(raw: Record<string, unknown>) {
  const { size, grip, poseSet } = raw
  return { size, grip, ...(isRecord(poseSet) ? { poseSet: {
    version: poseSet.version, sheet: 'item.poses.png', poses: poseSet.poses
  } } : {}) }
}

export function itemFits(raw: Record<string, unknown>, width: number, height: number, poses?: Buffer | null) {
  const { size, grip, poseSet } = raw
  if (size !== width || size !== height || (grip !== null && (!propPoint(grip) || grip.some(n => n < 0 || n >= width)))) return false
  if (poseSet === undefined) return true
  if (!isRecord(poseSet) || !poses || !isWeaponPoseSet({ ...poseSet, madeFor: 'aixel' }, width)) return false
  const png = readImage(poses, 'item.poses.png')
  return png.width === width * 4 && png.height === height
}

export function propFits(raw: Record<string, unknown>, width: number, height: number) {
  const { footprint, tileSize, anchor, collision, light, exitFrame } = raw
  const inBounds = (point: unknown) => propPoint(point) && point[0] >= 0 && point[0] <= width && point[1] >= 0 && point[1] <= height
  return propPoint(footprint) && footprint.every(n => n >= 1 && n <= 8) && validTileSize(tileSize) && inBounds(anchor) &&
    isCollisionBox(collision) && collision.width >= 1 && collision.height >= 1 &&
    inBounds([collision.x, collision.y]) && inBounds([collision.x + collision.width, collision.y + collision.height]) &&
    (light === undefined || isPropLight(light) && inBounds(light.at)) &&
    (exitFrame === undefined || exitFrame === true && footprint.every(n => n === 1))
}

const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

function readPropLayers(width: number, height: number, read: (path: string) => Buffer, inputs: Map<string, Buffer>) {
  const bytes = read(PROP_LAYER_MANIFEST)
  const manifest: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(manifest) || !fields(manifest, ['version', 'canvas', 'layers']) || manifest.version !== 1 ||
      !isRecord(manifest.canvas) || !fields(manifest.canvas, ['width', 'height']) ||
      manifest.canvas.width !== width || manifest.canvas.height !== height ||
      !integer(width, 1, 512) || !integer(height, 1, 512) ||
      !Array.isArray(manifest.layers) || manifest.layers.length < 1 || manifest.layers.length > 12) {
    throw new Error(PROP_LAYER_MANIFEST + '의 버전, 캔버스 크기와 층 수를 확인하세요.')
  }
  inputs.set(PROP_LAYER_MANIFEST, bytes)
  const orders = new Set<number>()
  for (const row of manifest.layers as unknown[]) {
    if (!isRecord(row) || !fields(row, ['id', 'name', 'file', 'cellWidth', 'cellHeight', 'columns', 'frameCount', 'durations', 'x', 'y', 'blend', 'order']) ||
        typeof row.id !== 'string' || typeof row.name !== 'string' || !integer([...row.name].length, 1, 40) ||
        typeof row.file !== 'string' || row.file !== 'layers/' + row.id + '.png' || !isPropLayerPath(row.file) || inputs.has(row.file) ||
        !integer(row.cellWidth, 1, 1024) || !integer(row.cellHeight, 1, 1024) ||
        !integer(row.frameCount, 1, 64) || !integer(row.columns, 1, row.frameCount) ||
        !Array.isArray(row.durations) || row.durations.length !== row.frameCount || !row.durations.every(ms => integer(ms, 20, 60_000)) ||
        !integer(row.x, -1024, 2048) || !integer(row.y, -1024, 2048) || row.blend !== 'normal' && row.blend !== 'add' ||
        !integer(row.order, 0, manifest.layers.length - 1) || orders.has(row.order)) {
      throw new Error(PROP_LAYER_MANIFEST + '의 층 정보와 순서를 확인하세요.')
    }
    orders.add(row.order)
    const sheetWidth = row.columns * row.cellWidth
    const rows = Math.ceil(row.frameCount / row.columns)
    const sheetHeight = rows * row.cellHeight
    const sheet = read(row.file)
    if (sheetWidth > 1024 || sheetHeight > 1024 || sheet.length < 24 ||
        sheet.readUInt32BE(16) !== sheetWidth || sheet.readUInt32BE(20) !== sheetHeight) {
      throw new Error(row.file + '의 시트 크기가 층 정보와 다릅니다.')
    }
    const { data } = readImage(sheet, row.file)
    for (let cell = row.frameCount; cell < rows * row.columns; cell++) {
      const left = cell % row.columns * row.cellWidth
      const top = Math.floor(cell / row.columns) * row.cellHeight
      for (let y = top; y < top + row.cellHeight; y++) {
        for (let x = left; x < left + row.cellWidth; x++) {
          if (data[(y * sheetWidth + x) * 4 + 3] !== 0) throw new Error(row.file + '의 남는 칸은 투명해야 합니다.')
        }
      }
    }
    inputs.set(row.file, sheet)
  }
}

export function sheetFits(sheet: Pick<ReturnType<typeof readSheet>, 'frameWidth' | 'frameHeight' | 'frameCount'>, width: number, height: number) {
  return sheet.frameWidth * sheet.frameCount === width && sheet.frameHeight === height
}

export function readKindBundle(kind: 'item' | 'prop' | 'effect', layout: Buffer, madeFor: unknown, read: (path: string) => Buffer) {
  const raw: unknown = JSON.parse(layout.toString('utf8'))
  if (!isRecord(raw) || raw.version !== 1 || raw.kind !== kind || !fields(raw, ['version', 'kind', 'palette'])) {
    throw new Error('asset.json의 종류와 제작 팔레트를 확인하세요.')
  }
  const palette = parseProductionPalette(raw.palette)
  if (raw.palette !== undefined && (!palette || !isRecord(raw.palette) || raw.palette.file !== null ||
      !fields(raw.palette, ['file', 'colors']))) throw new Error('asset.json의 제작 팔레트를 확인하세요.')
  const image = kind === 'effect' ? 'sheet.png' : kind + '.png'
  const metadata = kind + '.json'
  const bytes = read(metadata)
  const json: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(json)) throw new Error(metadata + '의 형식을 확인하세요.')
  if (kind === 'effect' && json.version === 2) {
    if (madeFor !== undefined) throw new Error('자세를 맞춘 캐릭터는 아이템에만 적으세요.')
    const result = parseEffect(json)
    if (!result.ok) throw new Error(result.problems.join(' · '))
    if (result.value.version !== 2 || result.value.layers.some(layer => layer.style === 'sheet')) throw new Error('값 이펙트는 값 층만 담습니다.')
    return { kind, mode: 'values' as const, effect: result.value, inputs: new Map([[metadata, bytes]]), palette, detail: '이펙트 값 층 ' + result.value.layers.length + '개' }
  }
  const png = read(image)
  const { width, height } = readImage(png, image)
  const inputs = new Map([[image, png], [metadata, bytes]])
  const base = { image, metadata, inputs, width, height, palette }
  if (kind === 'item') {
    const poses = json.poseSet
    let target: { assetId: string; name: string } | null = null
    if (poses !== undefined) {
      if (!isRecord(poses) || poses.sheet !== 'item.poses.png' || !fields(poses, ['version', 'sheet', 'poses']) ||
          !isRecord(madeFor) || !aixelUuid(madeFor.assetId) ||
          typeof madeFor.name !== 'string' || !madeFor.name.trim()) {
        throw new Error('아이템 자세와 자세를 맞춘 캐릭터를 확인하세요.')
      }
      target = { assetId: madeFor.assetId, name: madeFor.name }
      inputs.set('item.poses.png', read('item.poses.png'))
    } else if (madeFor !== undefined) {
      throw new Error('자세를 맞춘 캐릭터는 아이템 자세가 있을 때만 적으세요.')
    }
    if (!fields(json, ['size', 'grip', 'poseSet']) || !itemFits(json, width, height, inputs.get('item.poses.png'))) {
      throw new Error('item.json의 크기, 잡는 점과 자세가 PNG에 맞지 않습니다.')
    }
    if (!palette && (json.grip !== null || poses !== undefined)) throw new Error('손에 드는 아이템 묶음에는 제작 팔레트가 필요합니다.')
    const detail = '아이템 ' + width + '×' + height + (json.grip === null ? ' · 잡는 점 없음' : ' · 잡는 점 있음') + (target ? ' · 자세 4' : '')
    return { ...base, kind, json, madeFor: target, detail }
  }
  if (madeFor !== undefined) throw new Error('자세를 맞춘 캐릭터는 아이템에만 적으세요.')
  if (kind === 'prop') {
    if (!fields(json, ['footprint', 'tileSize', 'anchor', 'collision', 'light', 'exitFrame', 'layers']) || !propFits(json, width, height) ||
        json.layers !== undefined && (json.layers !== 1 || json.exitFrame !== undefined)) {
      throw new Error('prop.json의 칸 크기, 기준점, 충돌 영역과 빛을 확인하세요.')
    }
    const layered = json.layers === 1
    if (layered) readPropLayers(width, height, read, inputs)
    const detail = '소품 ' + (propPoint(json.footprint) ? json.footprint.join('×') : '') + '칸' + (json.light ? ' · 빛 냄' : '') + (layered ? ' · 움직임 있음' : '')
    return { ...base, kind, json, detail }
  }
  const problems: string[] = []
  if (!fields(json, ['sheet']) || !isRecord(json.sheet) ||
      !fields(json.sheet, ['file', 'frameWidth', 'frameHeight', 'frameCount', 'durations', 'loop', 'anchor', 'display'])) {
    throw new Error('effect.json에는 시트 정보만 넣으세요.')
  }
  const sheet = readSheet(json.sheet, problems)
  if (problems.length) throw new Error(problems.join(' · '))
  if (!sheetFits(sheet, width, height)) throw new Error('effect.json의 프레임 크기와 수가 sheet.png와 다릅니다.')
  if (!palette && sheet.frameCount !== 1) throw new Error('여러 장으로 된 이펙트 묶음에는 제작 팔레트가 필요합니다.')
  const detail = '이펙트 ' + sheet.frameWidth + '×' + sheet.frameHeight + ' · ' + sheet.frameCount + '장' + (sheet.loop ? ' · 반복' : '')
  return { ...base, kind, mode: 'sheet' as const, sheet, detail }
}
