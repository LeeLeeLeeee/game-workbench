import { readExitLayer } from '../../shared/maker/topWalls'
import { validTileSize } from '../../shared/maker/kinds'
import { isCollisionBox, isPropAnimation, isPropFootprint, isPropLight, propPoint, propSizeLabel, propStateFile, readExitFrameFields, readPropStates } from '../../shared/maker/prop'
import { parseEffect, readSheet } from '../../shared/playAssets'
import { isItemHold, isWeaponPoseSet } from '../../shared/weapon'
import { isItemAnimation } from '../../shared/maker/itemAnimation'
import { isRecord } from '../workbench'
import { aixelUuid } from './aixelIdentity'
import { parseProductionPalette } from './layout'
import { readPropLayers } from './propLayers'
import { readImage } from './registrationOutput'

const fields = (raw: Record<string, unknown>, keys: string[]) => Object.keys(raw).every(key => keys.includes(key))

/** What aixel and the game merge by field. `animation` is compared apart, with its sheet (aixelKindImport.ts). */
export function itemProduction(raw: Record<string, unknown>) {
  const { size, grip, poseSet, hold } = raw
  return { size, grip, ...(raw.display !== undefined && { display: raw.display }), ...(isItemHold(hold) && { hold }), ...(isRecord(poseSet) ? { poseSet: {
    version: poseSet.version, sheet: 'item.poses.png', poses: poseSet.poses
  } } : {}) }
}

export function itemFits(raw: Record<string, unknown>, width: number, height: number, poses?: Buffer | null) {
  const { size, grip, poseSet } = raw
  if (size !== width || size !== height || (grip !== null && (!propPoint(grip) || grip.some(n => n < 0 || n >= width)))) return false
  if (raw.display !== undefined && raw.display !== 'smooth' && raw.display !== 'pixel') return false
  if (raw.hold !== undefined && (grip === null || !isItemHold(raw.hold))) return false
  if (poseSet === undefined) return true
  if (!isRecord(poseSet) || !poses || !isWeaponPoseSet({ ...poseSet, madeFor: 'aixel' }, width)) return false
  const png = readImage(poses, 'item.poses.png')
  return png.width === width * 4 && png.height === height
}

export function animationFits(animation: unknown, cellWidth: number, cellHeight: number, sheet: Buffer | null | undefined) {
  if (!isItemAnimation(animation) || !sheet) return false
  const { width, height } = readImage(sheet, animation.sheet)
  return width <= 16384 && width === cellWidth * animation.frameCount && height === cellHeight
}

export const itemAnimationFits = (animation: unknown, size: number, sheet: Buffer | null | undefined) =>
  animationFits(animation, size, size, sheet)

export function propFits(raw: Record<string, unknown>, width: number, height: number) {
  const { footprint, tileSize, anchor, collision, light, exitFrame } = raw
  const inBounds = (point: unknown) => propPoint(point) && point[0] >= 0 && point[0] <= width && point[1] >= 0 && point[1] <= height
  return (raw.display === undefined || raw.display === 'pixel' || raw.display === 'smooth') &&
    isPropFootprint(footprint) && validTileSize(tileSize) && inBounds(anchor) &&
    isCollisionBox(collision) && collision.width >= 1 && collision.height >= 1 &&
    inBounds([collision.x, collision.y]) && inBounds([collision.x + collision.width, collision.y + collision.height]) &&
    (light === undefined || isPropLight(light) && inBounds(light.at)) &&
    (exitFrame === undefined || exitFrame === true && footprint.every(n => n === 1))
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
    if (result.value.version !== 2) throw new Error('이펙트 층 문서는 v2여야 합니다.')
    const sheets = result.value.layers.flatMap(layer => layer.style === 'sheet' ? [layer.sheet] : [])
    const inputs = new Map([[metadata, bytes]])
    if (!sheets.length) return { kind, mode: 'values' as const, effect: result.value, inputs, palette,
      detail: '이펙트 값 층 ' + result.value.layers.length + '개' }
    if (sheets.some(sheet => sheet.file === 'sheet.png')) throw new Error('레이어 이펙트의 시트는 layers/<id>.png에만 넣으세요.')
    if (!palette) throw new Error('레이어 이펙트 묶음에는 제작 팔레트가 필요합니다.')
    for (const sheet of sheets) {
      const png = read(sheet.file)
      const { width, height } = readImage(png, sheet.file)
      if (width > 16384 || !sheetFits(sheet, width, height)) throw new Error(`${sheet.file}의 PNG 크기와 프레임 정보를 확인하세요.`)
      inputs.set(sheet.file, png)
    }
    return { kind, mode: 'layers' as const, effect: result.value, inputs, palette,
      detail: '레이어 이펙트 · ' + result.value.layers.length + '층' }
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
    if (!fields(json, ['size', 'grip', 'poseSet', 'hold', 'animation', 'display']) || !itemFits(json, width, height, inputs.get('item.poses.png'))) {
      throw new Error('item.json의 크기, 표시 방식, 잡는 점, 장착 기본값과 자세를 확인하세요.')
    }
    const { animation } = json
    if (animation !== undefined) {
      const sheet = read('item.animation.png')
      if (!isRecord(animation) || !fields(animation, ['sheet', 'frameCount', 'durations', 'loop']) ||
          animation.sheet !== 'item.animation.png' || !itemAnimationFits(animation, width, sheet)) {
        throw new Error('item.json의 움직임 컷 수, 시간, 반복과 item.animation.png의 크기를 확인하세요.')
      }
      inputs.set('item.animation.png', sheet)
    }
    if (!palette && (json.grip !== null || poses !== undefined)) throw new Error('손에 드는 아이템 묶음에는 제작 팔레트가 필요합니다.')
    const detail = '아이템 ' + width + '×' + height + (json.grip === null ? ' · 잡는 점 없음' : ' · 잡는 점 있음') + (json.display === 'smooth' ? ' · 매끄러움' : '') + (target ? ' · 자세 4' : '') +
      (isItemAnimation(animation) ? ` · 움직임 ${animation.frameCount}컷${animation.loop ? '' : ' · 한 번 재생'}` : '')
    return { ...base, kind, json, madeFor: target, detail }
  }
  if (madeFor !== undefined) throw new Error('자세를 맞춘 캐릭터는 아이템에만 적으세요.')
  if (kind === 'prop') {
    if (!fields(json, ['footprint', 'tileSize', 'anchor', 'collision', 'bakedShadow', 'platform', 'light', 'exitFrame', 'exitSide', 'exitState', 'exitSet', 'exitLayer', 'exitWallHeight', 'layers', 'states', 'animation', 'display']) ||
        json.platform !== undefined && (json.platform !== true || json.exitFrame !== undefined) ||
        json.bakedShadow !== undefined && typeof json.bakedShadow !== 'boolean' ||
        !propFits(json, width, height) || readExitFrameFields(json) === null || readExitLayer(json) === null ||
        json.layers !== undefined && (json.layers !== 1 || json.exitFrame !== undefined)) {
      throw new Error('prop.json의 칸 크기, 기준점, 충돌 영역, 빛과 표시 방식을 확인하세요.')
    }
    const states = readPropStates(json)
    if (states === null) throw new Error('prop.json의 상태 그림을 확인하세요. 움직이는 소품과 문틀에는 상태를 둘 수 없습니다.')
    for (const state of states) {
      const file = propStateFile(state)
      const bytes = read(file)
      const size = readImage(bytes, file)
      if (size.width !== width || size.height !== height) throw new Error(`${file}의 크기가 prop.png와 다릅니다.`)
      inputs.set(file, bytes)
    }
    const { animation } = json
    if (animation !== undefined) {
      if (json.layers !== undefined || json.exitFrame !== undefined) throw new Error('늘 움직이는 소품과 문틀에는 성공 연출을 둘 수 없습니다.')
      const sheet = read('prop.animation.png')
      if (!isRecord(animation) || !fields(animation, ['sheet', 'frameCount', 'durations', 'loop']) ||
          animation.sheet !== 'prop.animation.png' || !isPropAnimation(animation) || !animationFits(animation, width, height, sheet)) {
        throw new Error('prop.json의 성공 연출 컷 수, 시간, 반복과 prop.animation.png의 크기를 확인하세요. 성공 연출은 한 번만 재생합니다.')
      }
      inputs.set('prop.animation.png', sheet)
    }
    const layered = json.layers === 1
    if (layered) readPropLayers(width, height, read, inputs)
    const detail = '소품 ' + (propPoint(json.footprint) ? propSizeLabel(json.footprint, [width, height]) : `그림 ${width}×${height}px`) + (json.display === 'smooth' ? ' · 매끄러움' : '') + (json.light ? ' · 빛 냄' : '') + (layered ? ' · 움직임 있음' : '') + (states.length ? ` · 상태 그림 ${states.length}` : '') +
      (isPropAnimation(animation) ? ` · 성공 연출 ${animation.frameCount}컷` : '')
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
  // Only a 2D drawing (free colours, drawn smooth) may leave the palette out of several cuts.
  if (!palette && sheet.frameCount !== 1 && sheet.display !== 'smooth') throw new Error('여러 장으로 된 이펙트 묶음에는 제작 팔레트가 필요합니다.')
  const detail = '이펙트 ' + sheet.frameWidth + '×' + sheet.frameHeight + ' · ' + sheet.frameCount + '장' + (sheet.loop ? ' · 반복' : '')
  return { ...base, kind, mode: 'sheet' as const, sheet, detail }
}
