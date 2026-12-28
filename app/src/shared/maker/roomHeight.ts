import { placedFootprint } from './propFootprint'
import { ASSET_NAME, isRecord } from '../validators'
import rules from './heightRules.json'
import boxRules from './boxWallRules.json'
import { quarterBoxWallPieces } from './quarterBoxWalls'
import { readQuarterBoxWallOutput, readQuarterWallOutput, wallFormat } from './wall'
import type { TopBoxWallSet } from './topWalls'
import type { EditableMap, MapSettings, MapV3 } from './map'
import type { Point } from './projection'

export interface MapStair { cell: Point; up: 'N' | 'W' }
/** Dark and light paint for raised-floor rims and faces without a wall texture. */
export type HeightFaceColors = [dark: string, light: string]
export interface MapHeight { heightStep: number; heights: string[]; stairs: MapStair[]; heightFaces: string; heightFaceColors?: HeightFaceColors; autoHeightColors?: true }

const faceColor = (value: unknown): value is string => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value)
export function readHeightFaceColors(value: unknown): HeightFaceColors | undefined {
  return Array.isArray(value) && value.length === 2 && value.every(faceColor) ? [value[0], value[1]] : undefined
}

export function paletteHeightFaceColors(palette: readonly unknown[]): HeightFaceColors | undefined {
  const colors = palette.filter(faceColor)
  if (!colors.length) return
  const luma = (color: string) => 2126 * parseInt(color.slice(1, 3), 16) +
    7152 * parseInt(color.slice(3, 5), 16) + 722 * parseInt(color.slice(5, 7), 16)
  const dark = colors.reduce((a, b) => luma(b) < luma(a) ? b : a)
  const light = colors.reduce((a, b) => luma(b) > luma(a) ? b : a)
  return [dark.toLowerCase(), light.toLowerCase()]
}

export function readMapHeight(value: { heightStep?: unknown; heights?: unknown; stairs?: unknown; heightFaces?: unknown; heightFaceColors?: unknown; autoHeightColors?: unknown }, map: Pick<MapSettings, 'size' | 'view' | 'tileSize'>): MapHeight | null {
  const { heightStep, heights, stairs, heightFaces } = value
  const [cols, rows] = map.size
  // One level fits a cell, with at least one pixel per stair tread.
  if (map.view !== 'quarter' || typeof heightStep !== 'number' || !Number.isInteger(heightStep) || heightStep < rules.treads || heightStep > map.tileSize ||
      typeof heightFaces !== 'string' || (heightFaces !== '' && !ASSET_NAME.test(heightFaces)) || !Array.isArray(heights) || heights.length !== rows ||
      !heights.every((row: unknown) => typeof row === 'string' && row.length === cols && [...row].every((level) => level >= '0' && level <= String(rules.maxLevel))) ||
      !Array.isArray(stairs) || stairs.length > cols * rows) return null
  const seen = new Set<string>()
  for (const stair of stairs) {
    if (!isRecord(stair) || !(typeof stair.up === 'string' && rules.stairDirections.includes(stair.up)) || !Array.isArray(stair.cell) || stair.cell.length !== 2) return null
    const [x, y] = stair.cell
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= cols || y >= rows || seen.has(stair.cell.join())) return null
    seen.add(stair.cell.join())
  }
  const colors = readHeightFaceColors(value.heightFaceColors)
  return { heightStep, heights, stairs, heightFaces, ...(colors && { heightFaceColors: colors }),
    ...(value.autoHeightColors === true && { autoHeightColors: true as const }) }
}

export function mapHeight(map: EditableMap): MapHeight | null {
  if (map.version !== 3) return null
  const { heightStep, heights, stairs, heightFaces, heightFaceColors, autoHeightColors } = map
  return { heightStep, heights, stairs, heightFaces, ...(heightFaceColors && { heightFaceColors }), ...(autoHeightColors && { autoHeightColors }) }
}

export function withoutMapHeight<T extends EditableMap>(map: T) {
  const { heightStep, heights, stairs, heightFaces, heightFaceColors, autoHeightColors, ...flat } = map as T & Partial<MapHeight>
  return { ...flat, version: 2 as const }
}

export function withMapHeight<T extends EditableMap>(map: T, height: MapHeight | null) {
  const flat = withoutMapHeight(map)
  return height ? { ...flat, version: 3 as const, ...height } satisfies MapV3 : flat
}

const stairKey = (cell: Point) => cell.join()
export const heightLevel = (height: Pick<MapHeight, 'heights'>, x: number, y: number) => Number(height.heights[y]?.[x] ?? 0)
export const stairDelta = (up: MapStair['up']): Point => up === 'N' ? [0, -1] : [-1, 0]
const coordinate = (x: number, y: number) => `(${x}, ${y})`

type RoomHeightIssue = { message: string } & (
  { kind: 'height' } | { kind: 'wall'; cell: Point } | { kind: 'prop'; index: number } | { kind: 'exit'; id: string }
)

type HeightWallSet = { height: number; lowHeight: number; shape?: 'box'; box?: object; view?: 'top-down' }

/** Box walls use the tall inside corner. A blank set uses solid paint at the same default height. */
export function heightFaceStep(set: HeightWallSet | undefined, tileSize: number): number {
  return !set || set.box || set.shape === 'box' ? tileSize / 2 : set.lowHeight
}

/**
 * The 가져오기 list's line for a wall set (`wall.json`): whether it can draw the sides of raised floors and
 * stairs in a quarter room, and one level's height; null for a set the height brush never uses (top-down).
 */
export function wallHeightFacesLine(value: unknown): string | null {
  const format = wallFormat(value)
  if (format === 'quarter-box') {
    const box = readQuarterBoxWallOutput(value)
    return box ? `높이 옆면 가능 · 한 단 ${box.tileSize / 2}px` : '높이 옆면 못 씀 · wall.json 규격 아님'
  }
  if (format !== 'quarter') return null
  // The same reader as the import (aixelTileBundle), so the list never offers a set the import refuses.
  const read = readQuarterWallOutput(value)
  if (!read) return '높이 옆면 못 씀 · wall.json 규격 아님'
  const set = { height: read.settings.height * read.settings.tileSize, lowHeight: read.lowHeight }
  const why = heightFacesWhy(set, read.settings.tileSize)
  return why ? `높이 옆면 못 씀 · ${why}` : `높이 옆면 가능 · 한 단 ${set.lowHeight}px`
}

export function heightFacesWhy(set: HeightWallSet | undefined, tileSize: number): string | null {
  if (!set) return '파일 없음'
  if (set.view === 'top-down') return '쿼터뷰 벽 세트 필요'
  if (set.box || set.shape === 'box') return null
  // One px per stair tread at least, or a ground tread sits flat on the floor.
  if (Number.isInteger(set.lowHeight) && set.lowHeight < rules.treads) return `낮은 조각 ${set.lowHeight}px · ${rules.treads}px보다 낮아 계단 못 그림`
  if (!Number.isInteger(set.lowHeight) || set.lowHeight > tileSize) return `낮은 조각 ${set.lowHeight}px · 한 칸보다 높아 못 씀`
  return null
}

export function roomHeightProblem(map: EditableMap, footprints: Readonly<Record<string, Point>>,
  wallSets: Readonly<Record<string, HeightWallSet>>, checkFaces = true): string | undefined {
  return roomHeightIssue(map, footprints, wallSets, checkFaces)?.message
}

export function roomHeightIssue(map: EditableMap, footprints: Readonly<Record<string, Point>>,
  wallSets: Readonly<Record<string, HeightWallSet>>, checkFaces = true): RoomHeightIssue | undefined {
  if (map.version !== 3) return
  const [cols, rows] = map.size
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows
  const stairs = new Map(map.stairs.map((stair) => [stairKey(stair.cell), stair]))
  const exits = new Map(map.exits.map(({ cell, id }) => [stairKey(cell), id]))
  const level = (x: number, y: number) => heightLevel(map, x, y)
  const declared = new Map(map.wallSets.map((set) => [set.name, set]))
  const boxSets: Record<string, TopBoxWallSet> = Object.create(null)
  if (map.lowFrontWalls) {
    for (const [name, set] of Object.entries(wallSets)) {
      if (set.box || set.shape === 'box') boxSets[name] = { shape: 'box' }
    }
    for (const { name, shape } of map.wallSets) {
      if (shape === 'box') boxSets[name] = { shape: 'box' }
    }
  }
  // Height edits can validate a draft before its saved piece indices have been refreshed.
  let boxPieces: number[][] | undefined
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const stair = stairs.get(stairKey([x, y]))
      const k = level(x, y)
      if (!k && !stair) continue
      if (map.walls[y][x]) return { kind: 'wall', cell: [x, y], message: `${coordinate(x, y)}에 벽이 있습니다. 벽을 지우거나 이 칸의 높이와 계단을 지우세요.` }
      const exit = exits.get(stairKey([x, y]))
      if (exit) return { kind: 'exit', id: exit, message: `${coordinate(x, y)}에 출입구가 있습니다. 출입구를 옮기거나 이 칸의 높이와 계단을 지우세요.` }
      if (stair) {
        const [dx, dy] = stairDelta(stair.up)
        const landing = (a: number, b: number, expected: number) =>
          inside(a, b) && level(a, b) === expected && !stairs.has(stairKey([a, b]))
        if (k >= rules.maxLevel || !landing(x + dx, y + dy, k + 1) || !landing(x - dx, y - dy, k)) {
          return { kind: 'height', message: `${coordinate(x, y)}의 계단 위에는 한 단 높은 평지, 아래에는 같은 높이의 평지 한 칸을 두세요.` }
        }
      }
      for (const [a, b] of [[x + 1, y], [x, y + 1]]) {
        const wall = map.walls[b]?.[a]
        if (!wall) continue
        const [name, variant] = wall.split(':')
        const set = (Object.hasOwn(wallSets, name) ? wallSets[name] : undefined) ?? declared.get(name)
        let low = variant === 'low'
        if (boxSets[name]) {
          boxPieces ??= quarterBoxWallPieces({
            size: map.size, wall: (x, y) => map.walls[y][x]?.split(':')[0] ?? null,
            exit: (x, y) => exits.has(stairKey([x, y])) ? 'open' : null
          }, boxSets).pieces
          const role = boxRules.roles[boxPieces[b][a]]
          low = !!role && role.replace(/^(outer|inner)-/, '').split('-').every((side) => boxRules.quarter.front.includes(side))
        }
        const h = (k + (stair ? 1 : 0)) * map.heightStep
        if (!set || (low ? set.lowHeight : set.height) > h) {
          return { kind: 'wall', cell: [a, b], message: `${coordinate(a, b)}의 벽이 ${coordinate(x, y)}의 단·계단보다 높습니다. 앞쪽 벽을 낮추거나 지우세요.` }
        }
      }
    }
  }
  for (const [index, { name, x, y }] of map.props.entries()) {
    const [width, length] = placedFootprint(map.props[index], Object.hasOwn(footprints, name) ? footprints[name] : undefined)
    const k = level(x, y)
    for (let b = y; b < Math.min(rows, y + length); b++) {
      for (let a = x; a < Math.min(cols, x + width); a++) {
        if (stairs.has(stairKey([a, b])) || level(a, b) !== k) {
          return { kind: 'prop', index, message: `${coordinate(a, b)}의 ${name} 소품을 계단이 없는 같은 높이의 칸으로 옮기세요.` }
        }
      }
    }
  }
  if (!checkFaces || !map.heightFaces) return
  const faces = Object.hasOwn(wallSets, map.heightFaces) ? wallSets[map.heightFaces] : undefined
  const facesWhy = faces ? heightFacesWhy(faces, map.tileSize) : null
  if (facesWhy) return { kind: 'height', message: `${map.heightFaces} · ${facesWhy}` }
  if (!faces || heightFaceStep(faces, map.tileSize) !== map.heightStep) return { kind: 'height', message: `한 단이 ${map.heightStep}px인 벽 세트를 단과 계단의 옆면으로 고르세요.` }
}

export function isLoweringHeight(before: EditableMap, next: EditableMap): boolean {
  return next.version === 3 && before.version === 3 && before.heightFaces === next.heightFaces &&
    next.heights.every((row, y) => [...row].every((level, x) => Number(level) <= heightLevel(before, x, y))) &&
    next.stairs.every(({ cell, up }) => before.stairs.some((stair) => stair.up === up && stairKey(stair.cell) === stairKey(cell))) &&
    (next.stairs.length < before.stairs.length || next.heights.some((row, y) => row !== before.heights[y]))
}
