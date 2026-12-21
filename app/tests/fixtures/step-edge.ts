import { mapTileHeight, type MapSettings, type MapV3 } from '../../src/shared/maker/map'
import { roomImage, type RoomTiles } from '../../src/shared/maker/roomGround'
import { diamondPixel, tilesetMasks } from '../../src/shared/maker/tileset'

// A curved 16-piece cover. Pure pieces stay solid so a different color on a
// disconnected ledge can only have come from the corner mask.
function cover(settings: MapSettings, id: string, rgb: number[]): RoomTiles & { name: string } {
  const w = settings.tileSize, h = mapTileHeight(settings)
  const tiles = Object.fromEntries(tilesetMasks(16).map((mask) => {
    const tile = roomImage(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (settings.view === 'quarter' && !diamondPixel(x, y, w, h)) continue
      const u = (x + 0.5) / w, v = (y + 0.5) / h
      const s = settings.view === 'quarter' ? u + v - 0.5 : u
      const t = settings.view === 'quarter' ? v - u + 0.5 : v
      const coverage = [(1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t]
        .reduce((sum, weight, bit) => sum + ((mask & (1 << bit)) ? weight : 0), 0)
      if (mask !== 15 && coverage <= 0.48 + 0.23 * Math.sin(12 * (s + t))) continue
      tile.data.set([...rgb, 255], (y * w + x) * 4)
    }
    return [mask, tile]
  }))
  return { name: id, upper: id, lower: null, lowerEmpty: true, lowerImage: tiles[0], layout: 16, tiles,
    quarterSides: { left: 70, right: 45, drop: 0 } }
}

export function stepEdge(split = 3, view: MapSettings['view'] = 'quarter', tileSize = 32) {
  const settings: MapSettings = { size: [8, 8], tileSize, view, floorThickness: 8, tilesets: ['sand', 'grass'], props: [], description: '' }
  const sets = [cover(settings, 'sand', [213, 173, 111]), cover(settings, 'grass', [104, 155, 87])]
  const terrain = Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) =>
    (y === 5 && (x === 5 || x === 6)) || (y === 6 && x === 5) ? 'void' : x >= split ? 'grass' : 'sand'))
  const map: MapV3 = {
    version: 3, size: settings.size, view: 'quarter', tileSize, heightStep: 8, heightFaces: 'edge',
    heights: ['00000000', '01111000', '01111000', '01111000', '00000000', '00000000', '00000000', '00000000'],
    stairs: [{ cell: [3, 4], up: 'N' }, { cell: [5, 2], up: 'W' }],
    terrains: [{ id: 'void', name: 'void', color: '#000000', pass: 'block', draw: false },
      { id: 'sand', name: 'sand', color: '#d5ad6f', pass: 'walk' }, { id: 'grass', name: 'grass', color: '#689b57', pass: 'walk' }],
    terrainOrder: ['void', 'sand', 'grass'], terrain, tilesets: [], walls: [], wallPieces: [],
    wallSets: [{ name: 'edge', height: 8, lowHeight: 8 }],
    pass: terrain.map(row => row.map(id => id === 'void' ? '#' : '.').join('')),
    props: [], preview: { size: [256, 136], origin: [0, 0] }, missingTilesets: [], junctions: 0,
    exits: [], actors: [], feet: {}, passEdits: [], seed: 1, ground: { file: 'map-ground.png', size: [256, 136] }
  }
  return { settings, sets, map }
}
