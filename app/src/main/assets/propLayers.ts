import { isPropLayerPath, PROP_LAYER_API, PROP_LAYER_MANIFEST } from '../../shared/maker/prop'
import type { RoomPropLayer } from '../../shared/maker/propLayers'
import { isRecord } from '../workbench'
import { readImage } from './registrationOutput'

const fields = (raw: Record<string, unknown>, keys: string[]) => Object.keys(raw).every(key => keys.includes(key))

const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

export function readPropLayers(width: number, height: number, read: (path: string) => Buffer, inputs?: Map<string, Buffer>): RoomPropLayer[] {
  const layers: RoomPropLayer[] = []
  const bytes = read(PROP_LAYER_MANIFEST)
  const manifest: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(manifest) || !fields(manifest, ['version', 'canvas', 'layers']) || manifest.version !== PROP_LAYER_API ||
      !isRecord(manifest.canvas) || !fields(manifest.canvas, ['width', 'height']) ||
      manifest.canvas.width !== width || manifest.canvas.height !== height ||
      !integer(width, 1, 512) || !integer(height, 1, 512) ||
      !Array.isArray(manifest.layers) || manifest.layers.length < 1 || manifest.layers.length > 12) {
    throw new Error(PROP_LAYER_MANIFEST + '의 버전, 캔버스 크기와 층 수를 확인하세요.')
  }
  inputs?.set(PROP_LAYER_MANIFEST, bytes)
  const files = new Set<string>()
  const orders = new Set<number>()
  for (const row of manifest.layers as unknown[]) {
    if (!isRecord(row) || !fields(row, ['id', 'name', 'file', 'cellWidth', 'cellHeight', 'columns', 'frameCount', 'durations', 'x', 'y', 'blend', 'order']) ||
        typeof row.id !== 'string' || typeof row.name !== 'string' || !integer([...row.name].length, 1, 40) ||
        typeof row.file !== 'string' || row.file !== 'layers/' + row.id + '.png' || !isPropLayerPath(row.file) || files.has(row.file) ||
        !integer(row.cellWidth, 1, 1024) || !integer(row.cellHeight, 1, 1024) ||
        !integer(row.frameCount, 1, 64) || !integer(row.columns, 1, row.frameCount) ||
        !Array.isArray(row.durations) || row.durations.length !== row.frameCount || !row.durations.every((ms: unknown): ms is number => integer(ms, 20, 60_000)) ||
        !integer(row.x, -1024, 2048) || !integer(row.y, -1024, 2048) || row.blend !== 'normal' && row.blend !== 'add' ||
        !integer(row.order, 0, manifest.layers.length - 1) || orders.has(row.order)) {
      throw new Error(PROP_LAYER_MANIFEST + '의 층 정보와 순서를 확인하세요.')
    }
    orders.add(row.order)
    files.add(row.file)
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
    if (inputs) inputs.set(row.file, sheet)
    else layers[row.order] = {
      sheet: { width: sheetWidth, height: sheetHeight, data: new Uint8Array(data) },
      cellWidth: row.cellWidth, cellHeight: row.cellHeight, columns: row.columns,
      durations: row.durations, x: row.x, y: row.y, blend: row.blend
    }
  }
  return layers
}
