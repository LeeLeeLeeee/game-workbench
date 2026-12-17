import { MAP_TERRAIN_LABEL_MAX, mapTerrainName, trimMapTerrainLabel, type MapTerrain } from './map'
import type { RoomPlacement, RoomSnapshot } from './room'

type RoomTileSets = RoomSnapshot['tiles']

/** What 「타일셋으로 새 지형」 does to the room: the new terrains and link, the brush to pick and a status line. */
export type TilesetTerrainAdd = { placement: RoomPlacement; brush: string; status: string | null } |
  { problem: string; replacement?: { from: string; to: string; placement: RoomPlacement } }

/**
 * M54: a side made from an aixel material uses the room's terrain of that material when there is one, so grass–lake
 * and grass–stone share one grass and join when painted. That terrain is the one whose id is the material id, or the
 * side of an already linked tileset made from the same material (also when that link keeps an older terrain pair), and
 * only when no link puts that terrain on another material. Other sides get a new terrain as before; a new aixel side
 * takes the material id and the material's name.
 */
export function addTilesetTerrains(current: RoomPlacement, name: string, tiles: RoomTileSets): TilesetTerrainAdd | null {
  const tile = tiles[name]
  if (!tile || current.tilesets.some((link) => link.name === name)) return null
  const title = trimMapTerrainLabel(tile.displayName ?? '') || name
  const terrains = [...current.terrains]
  const shared: MapTerrain[] = []
  const made: string[] = []
  const pick = (side: 'upper' | 'lower'): string => {
    const material = tile[side]
    const aixel = material !== null && material.startsWith('aixel:')
    const found = aixel ? sameMaterialTerrain(current, tiles, material) : undefined
    if (found) {
      if (!shared.includes(found)) shared.push(found)
      return found.id
    }
    const stem = aixel && !terrains.some((entry) => entry.id === material) ? material : `tileset:${name}:${side}`
    let id = stem
    for (let suffix = 2; terrains.some((entry) => entry.id === id); suffix++) id = `${stem}:${suffix}`
    const named = trimMapTerrainLabel(tile.materialNames?.[side] ?? '')
    const suffix = named ? '' : side === 'upper' ? ' · 위 지형' : ' · 아래 지형'
    const base = named || title
    const label = trimMapTerrainLabel([...base].slice(0, MAP_TERRAIN_LABEL_MAX - suffix.length).join('')) + suffix
    const image = side === 'upper' ? tile.tiles[tile.layout === 47 ? 255 : 15] : tile.lowerImage
    const color = image?.data.findIndex((alpha, index) => index % 4 === 3 && alpha === 255) ?? -1
    terrains.push({ id, name: base + suffix, label, pass: 'walk',
      color: color < 0 ? '#7f8a86' : '#' + Array.from(image.data.slice(color - 3, color), (channel) => channel.toString(16).padStart(2, '0')).join('') })
    made.push(id)
    return id
  }
  const upper = pick('upper')
  const hidden = current.view === 'side' ? terrains.find((terrain) => terrain.draw === false && terrain.id !== upper) : undefined
  const lower = tile.lowerEmpty ? hidden?.id ?? null : pick('lower')
  const nameOf = (id: string): string => {
    const index = terrains.findIndex((entry) => entry.id === id)
    return mapTerrainName(terrains[index], index)
  }
  if (upper === lower) return { problem: `위와 아래가 모두 「${nameOf(upper)}」 지형이라 이 타일셋을 연결할 수 없습니다. 「타일셋 연결」에서 지형을 골라 주세요.` }
  const link = { name, upper, lower }
  const unusedTilesets = current.unusedTilesets?.filter((tile) => tile !== name)
  const same = current.tilesets.find((link) => (link.upper === upper && link.lower === lower) || (link.upper === lower && link.lower === upper))
  if (same && lower !== null) {
    const from = tiles[same.name]?.displayName || same.name
    return {
      problem: `「${from}」 타일셋이 이미 「${nameOf(upper)}」, 「${nameOf(lower)}」 두 지형 사이를 칠합니다. 같은 두 지형에는 타일셋 하나만 씁니다.`,
      replacement: {
        from, to: tile.displayName || name,
        placement: {
          ...current,
          tilesets: current.tilesets.map((entry) => entry === same ? link : entry),
          unusedTilesets: [...(unusedTilesets ?? []), same.name]
        }
      }
    }
  }
  const sharedNames = shared.map((entry) => `「${nameOf(entry.id)}」`).join(', ')
  const direct = shared.filter((entry) => entry.material).map((entry) => `「${nameOf(entry.id)}」`)
  const status = shared.length ? `${sharedNames} 지형을 함께 씁니다.${direct.length
    ? ` ${direct.join(', ')} 지형은 반복 재질로 칠해 이 타일셋의 경계가 보이지 않습니다.` : ''}` : null
  return {
    placement: { ...current, terrains, tilesets: [...current.tilesets, link], unusedTilesets,
      ...(current.terrainOrder && { terrainOrder: [...current.terrainOrder, ...made] }) },
    brush: made[0] ?? upper,
    status
  }
}

/**
 * The terrains 「타일셋 연결」 starts from for a tileset that is not linked (W84): its own two sides when the room has them.
 * A tileset whose lower side is empty starts as an overlay, 「빈 곳 · 덮개」 (the side view's sky when it has one, as
 * 「타일셋으로 새 지형」 does) under the terrain of its upper material.
 */
export function tilesetLinkDefaults(current: RoomPlacement, tiles: RoomTileSets, name: string,
  remembered?: TileSide): { upper?: string; lower: string | null } | undefined {
  const tile = tiles[name]
  if (!tile) return undefined
  const has = (id: string | null): boolean => id !== null && current.terrains.some((entry) => entry.id === id)
  // W84 리뷰: the link this editor undid, while its terrains are still in the room (an overlay may keep its empty lower side).
  if (remembered && has(remembered.upper) && (remembered.lower === null ? tile.lowerEmpty : has(remembered.lower))) {
    return { upper: remembered.upper, lower: remembered.lower }
  }
  if (!tile.lowerEmpty) return tile.upper !== tile.lower && has(tile.upper) && has(tile.lower) ? { upper: tile.upper, lower: tile.lower } : undefined
  const upper = has(tile.upper) ? tile.upper : tile.upper.startsWith('aixel:') ? sameMaterialTerrain(current, tiles, tile.upper)?.id : undefined
  const hidden = current.view === 'side' ? current.terrains.find((entry) => entry.draw === false && entry.id !== upper) : undefined
  return { upper, lower: hidden?.id ?? null }
}

type TileSide = Pick<RoomPlacement['tilesets'][number], 'upper' | 'lower'>

/**
 * W84 리뷰: whether the room still has cells a tileset link draws, the drawn cells of its two terrains. 연결 해제 sets the
 * tileset aside only when there are none; otherwise 게임에 넣기 asks for 쓰지 않음 or a new link by name.
 */
export function tilesetPaintsCells(current: Pick<RoomPlacement, 'terrain' | 'terrains'>, link: TileSide): boolean {
  const hidden = new Set(current.terrains.filter((entry) => entry.draw === false).map(({ id }) => id))
  const sides = new Set([link.upper, link.lower].filter((id): id is string => id !== null && !hidden.has(id)))
  return current.terrain.some((row) => row.some((id) => sides.has(id)))
}

function sameMaterialTerrain(current: RoomPlacement, tiles: RoomTileSets, material: string): MapTerrain | undefined {
  // A terrain is reused only when every aixel material it stands for is this one: 「타일셋 연결」 can put any terrain on a
  // side, so a link that names this material may point at the terrain of another material.
  const only = (entry: MapTerrain | undefined): MapTerrain | undefined => {
    if (!entry) return undefined
    const materials = terrainMaterials(current, tiles, entry.id)
    return materials.size === 1 && materials.has(material) ? entry : undefined
  }
  const byId = only(current.terrains.find((entry) => entry.id === material))
  if (byId) return byId
  for (const link of current.tilesets) {
    const other = tiles[link.name]
    const sides = other ? [other, other.aixelMaterials].filter((pair) => pair !== undefined) : []
    const id = sides.some((pair) => pair.upper === material) ? link.upper : sides.some((pair) => pair.lower === material) ? link.lower : null
    const found = only(id ? current.terrains.find((entry) => entry.id === id) : undefined)
    if (found) return found
  }
  return undefined
}

/** The aixel materials a terrain stands for: its own id when that is a material, and every linked side it paints. */
function terrainMaterials(current: RoomPlacement, tiles: RoomTileSets, id: string): Set<string> {
  const materials = new Set<string>(id.startsWith('aixel:') ? [id] : [])
  for (const link of current.tilesets) {
    const other = tiles[link.name]
    if (!other) continue
    for (const side of ['upper', 'lower'] as const) {
      if (link[side] !== id) continue
      for (const name of [other[side], other.aixelMaterials?.[side]]) if (name?.startsWith('aixel:')) materials.add(name)
    }
  }
  return materials
}
