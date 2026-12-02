import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { isAnimationMarkupBasis, isMarkupHash, isTouchMarkupBasis, markupIndex, validMarkupMarks, type MarkupMark, type MarkupPicture, type MarkupRecord, type MarkupRef, type MarkupSource } from '../../shared/markup'
import { isRecord } from '../../shared/validators'
import { sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

const MAX_PIXELS = 2048 * 2048
const BROKEN = '저장한 표시 파일을 읽을 수 없습니다. 원본을 확인하고 표시를 다시 저장하세요.'

export function markupPicture(bytes: Buffer): MarkupPicture {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(png) || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('PNG 그림을 열 수 없습니다.')
  }
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  if (!width || !height || width * height > MAX_PIXELS) throw new Error('표시할 수 있는 그림 크기를 넘었습니다.')
  try {
    PNG.sync.read(bytes)
  } catch {
    throw new Error('PNG 그림의 픽셀을 읽을 수 없습니다.')
  }
  return { src: `data:image/png;base64,${bytes.toString('base64')}`, width, height }
}

export function readMarkupPng(root: string, file: string): Buffer {
  const path = resolveInside(root, file, { mustBeFile: true, label: '그림' })
  if (statSync(path).size > 32 * 1024 * 1024) throw new Error('표시할 수 있는 그림 크기를 넘었습니다.')
  return readFileSync(path)
}

export function rasterMark(mark: MarkupMark, width: number, height: number): Uint8Array {
  const selected = new Uint8Array(width * height)
  const points = mark.points
  if (mark.tool === 'brush') {
    let previous = points[0]
    for (const next of points) {
      let { x, y } = previous
      const dx = Math.abs(next.x - x), dy = -Math.abs(next.y - y)
      const sx = x < next.x ? 1 : -1, sy = y < next.y ? 1 : -1
      let error = dx + dy
      while (true) {
        selected[y * width + x] = 1
        if (x === next.x && y === next.y) break
        const twice = 2 * error
        if (twice >= dy) { error += dy; x += sx }
        if (twice <= dx) { error += dx; y += sy }
      }
      previous = next
    }
    return mark.brushSize && mark.brushSize > 1
      ? widenBrush(selected, width, height, (mark.brushSize - 1) / 2)
      : selected
  }
  // Intersect scanlines at pixel centers. Including the lower endpoint only avoids toggling twice at a vertex.
  const hits = new Map<number, number[]>()
  let previous = points[points.length - 1]
  for (const next of points) {
    const top = Math.min(previous.y, next.y), bottom = Math.max(previous.y, next.y)
    for (let y = top; y < bottom; y++) {
      const x = previous.x + (y + 0.5 - previous.y) * (next.x - previous.x) / (next.y - previous.y)
      const row = hits.get(y) ?? []
      row.push(x)
      hits.set(y, row)
    }
    previous = next
  }
  for (const [y, row] of hits) {
    row.sort((a, b) => a - b)
    for (let i = 0; i + 1 < row.length; i += 2) {
      selected.fill(1, y * width + Math.ceil(row[i] - 0.5), y * width + Math.ceil(row[i + 1] - 0.5))
    }
  }
  return selected
}

/** Expand the centerline by a square footprint in two passes, independent of the stroke width. */
function widenBrush(centerline: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const rows = new Uint8Array(centerline.length)
  for (let y = 0; y < height; y++) {
    const offset = y * width
    let filled = 0
    for (let x = 0; x < width; x++) {
      if (!centerline[offset + x]) continue
      const end = Math.min(width, x + radius + 1)
      rows.fill(1, offset + Math.max(filled, x - radius), offset + end)
      filled = end
    }
  }
  const result = new Uint8Array(centerline.length)
  const through = new Int32Array(width).fill(-1)
  for (let y = -radius; y < height; y++) {
    const ahead = y + radius
    for (let x = 0; x < width; x++) {
      if (ahead < height && rows[ahead * width + x]) through[x] = ahead + radius
      if (y >= 0 && through[x] >= y) result[y * width + x] = 1
    }
  }
  return result
}

function encodeMask(width: number, height: number, selected: Uint8Array): Buffer {
  const data = Buffer.alloc(selected.length)
  for (let i = 0; i < selected.length; i++) data[i] = selected[i] * 255
  const mask = new PNG({ width, height })
  mask.data = data
  return PNG.sync.write(mask, { colorType: 0, inputColorType: 0, inputHasAlpha: false })
}

export function markupDraftPath(id: string, revision: number): string {
  if (!isMarkupHash(id) || !markupIndex(revision)) throw new Error(BROKEN)
  return `drafts/${id}/rev-${revision}`
}

function underMarkup(root: string, relative: string): string {
  return resolveInside(dirname(root), join(basename(root), relative))
}

export function latestMarkupRevision(root: string, id: string): number {
  const dir = underMarkup(root, dirname(markupDraftPath(id, 1)))
  if (!existsSync(dir)) return 0
  let latest = 0
  for (const name of readdirSync(dir)) {
    const revision = Number(/^rev-(\d+)$/.exec(name)?.[1])
    if (markupIndex(revision)) latest = Math.max(latest, revision)
  }
  return latest
}

function publish(root: string, relative: string, files: ReadonlyMap<string, Buffer>): void {
  const dest = underMarkup(root, relative)
  const parent = join(dest, '..')
  mkdirSync(parent, { recursive: true })
  const temporary = mkdtempSync(join(parent, '.tmp-'))
  try {
    for (const [name, bytes] of files) writeFileSync(join(temporary, name), bytes, { flag: 'wx' })
    renameSync(temporary, dest)
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

export function saveMarkupDraft(root: string, id: string, source: MarkupSource, bytes: Buffer, marks: unknown): MarkupRef {
  const { width, height } = source
  if (!validMarkupMarks(marks, width, height)) throw new Error('영역마다 고칠 곳을 그리고 할 일을 적으세요.')
  const revision = latestMarkupRevision(root, id) + 1
  const union = new Uint8Array(width * height)
  const files = new Map<string, Buffer>([['source.png', bytes]])
  const saved = marks.map(({ tool, points, text, brushSize }, i) => {
    const mark = { tool, points, text, brushSize }
    const selected = rasterMark(mark, width, height)
    let left = width, top = height, right = -1, bottom = -1
    for (let index = 0; index < selected.length; index++) {
      if (!selected[index]) continue
      union[index] = 1
      const x = index % width, y = Math.floor(index / width)
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
    if (right < 0) throw new Error(`표시 ${i + 1}에 칸이 없습니다. 영역을 다시 그리세요.`)
    const mask = `mask-${i + 1}.png`
    const image = encodeMask(width, height, selected)
    files.set(mask, image)
    return { ...mark, mask, maskSha256: sha256(image), bounds: [left, top, right, bottom] as MarkupRecord['marks'][number]['bounds'] }
  })
  const mask = encodeMask(width, height, union)
  const record: MarkupRecord = { version: 1, id, revision, source, marks: saved, maskSha256: sha256(mask) }
  const json = Buffer.from(JSON.stringify(record, null, 2) + '\n')
  files.set('mask.png', mask)
  files.set('markup.json', json)
  publish(root, markupDraftPath(id, revision), files)
  return { attempt: source.attempt, id, revision, sha256: sha256(json) }
}

export function readMarkup(root: string, relative: string, ref?: MarkupRef) {
  const file = (name: string) => readMarkupPng(root, join(relative, name))
  const json = file('markup.json')
  const raw: unknown = JSON.parse(json.toString())
  const source = file('source.png')
  const picture = markupPicture(source)
  if (!isRecord(raw) || raw.version !== 1 || !isMarkupHash(raw.id) || !markupIndex(raw.revision) ||
      !isRecord(raw.source) || (raw.source.kind !== 'design' && raw.source.kind !== 'touch' && raw.source.kind !== 'animation') ||
      (raw.source.kind === 'touch' && !isTouchMarkupBasis(raw.source.basis)) ||
      (raw.source.kind === 'animation' && !isAnimationMarkupBasis(raw.source.animation)) || typeof raw.source.file !== 'string' ||
      !markupIndex(raw.source.attempt) || raw.source.sha256 !== sha256(source) ||
      raw.source.width !== picture.width || raw.source.height !== picture.height ||
      !validMarkupMarks(raw.marks, picture.width, picture.height)) throw new Error(BROKEN)
  const actual = { attempt: raw.source.attempt, id: raw.id, revision: raw.revision, sha256: sha256(json) }
  if (ref && (ref.attempt !== actual.attempt || ref.id !== actual.id || ref.revision !== actual.revision || ref.sha256 !== actual.sha256)) throw new Error(BROKEN)
  const files = new Map([['markup.json', json], ['source.png', source]])
  function verifiedMask(name: string, hash: unknown) {
    const bytes = file(name)
    if (sha256(bytes) !== hash) throw new Error(BROKEN)
    const mask = markupPicture(bytes)
    if (mask.width !== picture.width || mask.height !== picture.height) throw new Error(BROKEN)
    files.set(name, bytes)
  }
  verifiedMask('mask.png', raw.maskSha256)
  raw.marks.forEach((mark, i) => {
    const name = `mask-${i + 1}.png`
    if (!isRecord(mark) || mark.mask !== name) throw new Error(BROKEN)
    verifiedMask(name, mark.maskSha256)
  })
  return { kind: raw.source.kind, animation: isAnimationMarkupBasis(raw.source.animation) ? raw.source.animation : undefined,
    basis: isTouchMarkupBasis(raw.source.basis) ? raw.source.basis : undefined, sourceSha256: raw.source.sha256, sourceFile: raw.source.file, picture, marks: raw.marks, ref: actual, files }
}

export function pinMarkup(root: string, ref: MarkupRef, files: ReadonlyMap<string, Buffer>): void {
  const relative = `sent/${ref.sha256}`
  if (existsSync(underMarkup(root, relative))) readMarkup(root, relative, ref)
  else publish(root, relative, files)
}

export function outsideMarkupMask(sent: ReturnType<typeof readMarkup>, result: PNG) {
  const original = PNG.sync.read(sent.files.get('source.png')!)
  if (original.width !== result.width || original.height !== result.height) return undefined
  const { width, height } = result
  const mask = PNG.sync.read(sent.files.get('mask.png')!)
  if (mask.width !== width || mask.height !== height) throw new Error('보낸 마스크와 그림의 크기가 다릅니다.')
  const changed = new PNG({ width, height })
  const highlightColor = [255, 0, 170, 210]
  changed.data.fill(0)
  let count = 0
  for (let i = 0; i < result.data.length; i += 4) {
    if (mask.data[i] !== 0 || (original.data[i + 3] === 0 && result.data[i + 3] === 0)) continue
    if (original.data.subarray(i, i + 4).equals(result.data.subarray(i, i + 4))) continue
    changed.data.set(highlightColor, i)
    count += 1
  }
  return { count, highlight: markupPicture(PNG.sync.write(changed)).src }
}
