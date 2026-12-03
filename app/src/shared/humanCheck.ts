import { isRecord } from './validators'

export const HUMAN_CHECK_FILE = 'human-check.json'
export const MAKER_HUMAN_CHECK_STAGES = ['01-design', '04-touch', '05-joints', '06-parts'] as const
type HumanCheckStage = typeof MAKER_HUMAN_CHECK_STAGES[number] | 'animation'

export type HumanCheckLocation = { image: string; box?: [number, number, number, number] } | { frames: number[] }
export interface HumanCheckItem {
  id: string
  what: string
  why: string
  where: HumanCheckLocation[]
}
export interface HumanCheckView {
  items: HumanCheckItem[]
  stale: boolean
  problem?: string
}
export type HumanCheckChoices = Partial<Record<string, 'ok' | 'odd'>>

type Picture = { sha256: string; width: number; height: number }

function imagePath(value: unknown): value is string {
  return typeof value === 'string' && /\.png$/i.test(value) && !value.includes(':') && !value.includes('\\')
    && ![...value].some(char => char.charCodeAt(0) < 32)
    && value.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

function sizedText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim() !== '' && [...value].length <= max
}

export function readHumanCheck(raw: unknown, stage: HumanCheckStage, picture: (path: string) => Picture | undefined,
  options: { candidates?: string[]; frameCount?: number } = {}): HumanCheckView {
  const invalid = (problem: string): HumanCheckView => ({ items: [], stale: false, problem })
  if (!isRecord(raw) || raw.version !== 1 || raw.stage !== stage) return invalid('version은 1, stage는 현재 단계여야 합니다.')
  if (!Array.isArray(raw.items) || raw.items.length < 3 || raw.items.length > 5) return invalid('items는 3–5개여야 합니다.')
  if (!Array.isArray(raw.subject) || raw.subject.length === 0) return invalid('subject에 확인한 그림 경로와 SHA-256을 적으세요.')
  const subjects = new Map<string, Picture | undefined>()
  let stale = false
  for (const entry of raw.subject) {
    if (!isRecord(entry) || !imagePath(entry.path)) return invalid('subject.path는 에셋 또는 요청 폴더 안의 PNG 상대 경로여야 합니다.')
    if (subjects.has(entry.path) || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256))
      return invalid(`subject의 중복 경로나 SHA-256을 확인하세요. (${entry.path})`)
    const current = picture(entry.path)
    if (current?.sha256 !== entry.sha256.toLowerCase()) stale = true
    // A replaced picture may have another size. Its original location remains readable as text.
    subjects.set(entry.path, current?.sha256 === entry.sha256.toLowerCase() ? current : undefined)
  }
  if (stage === '01-design' && options.candidates?.some(path => !subjects.has(path)))
    return invalid('subject에 남은 디자인 후보를 모두 넣으세요.')

  const items: HumanCheckItem[] = []
  const ids = new Set<string>()
  for (const item of raw.items) {
    if (!isRecord(item) || typeof item.id !== 'string' || !/^[a-z0-9-]{1,32}$/.test(item.id) || ids.has(item.id))
      return invalid('항목의 id가 잘못되었거나 중복됩니다.')
    const { id, what, why } = item
    if (!sizedText(what, 80) || !sizedText(why, 160)) return invalid(`${id}: what은 1–80자, why는 1–160자로 적으세요.`)
    if (!Array.isArray(item.where) || item.where.length === 0) return invalid(`${id}: where에 위치를 하나 이상 적으세요.`)
    const where: HumanCheckLocation[] = []
    for (const location of item.where) {
      if (!isRecord(location)) return invalid(`${id}: where의 위치 형식이 잘못되었습니다.`)
      if (stage === 'animation') {
        const { frames } = location
        if (Object.keys(location).length !== 1 || !Array.isArray(frames) || frames.length === 0 ||
            !frames.every((n): n is number => Number.isSafeInteger(n) && n >= 1 && n <= (options.frameCount ?? Infinity)))
          return invalid(`${id}: where.frames에 범위 안의 프레임 번호를 1부터 적으세요.`)
        where.push({ frames })
        continue
      }
      const { image, box } = location
      if (typeof image !== 'string' || !subjects.has(image) || Object.keys(location).some(key => key !== 'image' && key !== 'box'))
        return invalid(`${id}: where.image는 subject에 있는 그림이어야 합니다.`)
      if (box === undefined) {
        where.push({ image })
        continue
      }
      if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isSafeInteger))
        return invalid(`${id}: where.box는 [x, y, w, h] 정수 네 개여야 합니다.`)
      const [x, y, w, h] = box
      const size = subjects.get(image)
      if (x < 0 || y < 0 || w < 1 || h < 1 || (size && (x + w > size.width || y + h > size.height)))
        return invalid(`${id}: where.box가 그림 크기를 벗어납니다.`)
      where.push({ image, box: [x, y, w, h] })
    }
    ids.add(id)
    items.push({ id, what, why, where })
  }
  return { items, stale }
}

export function humanCheckLocation(location: HumanCheckLocation, { candidates, forReason }: {
  candidates?: readonly string[]; forReason?: boolean
} = {}): string {
  if ('frames' in location) {
    const frames = [...new Set(location.frames)].sort((a, b) => a - b)
    const ranges: string[] = []
    for (let i = 0; i < frames.length; i++) {
      const start = frames[i]
      while (frames[i + 1] === frames[i] + 1) i++
      ranges.push(start === frames[i] ? String(start) : `${start}–${frames[i]}`)
    }
    return `프레임 ${ranges.join(', ')}`
  }
  const { image } = location
  if (!forReason) {
    const candidate = candidates?.indexOf(image) ?? -1
    if (candidate >= 0) return `후보 ${candidate + 1}`
    if (image.startsWith('01-design/')) return '디자인 그림'
    if (image.startsWith('05-joints/')) return '관절 그림'
    if (image === '06-parts/recompose.png') return '다시 합친 그림'
    if (image.startsWith('06-parts/')) return '부위 그림'
    return '픽셀 그림'
  }
  if (!location.box) return image
  const [x, y, w, h] = location.box
  return `${image} · (${x}, ${y})부터 ${w}×${h}`
}

export function withHumanCheckReason(reason: string, items: HumanCheckItem[], limit = Infinity): string {
  if (items.length === 0) return reason
  const lines = items.map(item => `사람이 볼 것 · 이상함: ${item.what} (${item.where.map(location => humanCheckLocation(location, { forReason: true })).join(', ')})`)
  for (let shown = lines.length; shown >= 0; shown--) {
    const omitted = lines.length - shown
    const result = [reason, ...lines.slice(0, shown), omitted ? `외 ${omitted}개` : ''].filter(Boolean).join('\n')
    if (result.length <= limit) return result
  }
  return reason
}
