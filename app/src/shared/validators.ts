import playRules from './rules/playRules.json'

export const HEX_COLOR = /^#[0-9a-f]{6}$/
export const PLAY_ID = new RegExp(playRules.idPattern)
export const EVENT_ID = /^[a-z][a-z0-9_]{0,47}$/
export const ASSET_NAME = /^[a-z][a-z0-9_]{1,31}$/

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export class FieldReader {
  readonly source: Record<string, unknown>

  constructor(raw: unknown, readonly problems: string[] = [], private readonly path = '') {
    this.source = isRecord(raw) ? raw : {}
  }

  protected fail(key: string, reason: string): void {
    this.problems.push(`${this.path}${key}: ${reason}`)
  }

  str(key: string, { max, pattern, label }: { max?: number; pattern?: RegExp; label?: string } = {}): string {
    const value = this.source[key]
    if (typeof value === 'string' && (max === undefined || value.length <= max) && (!pattern || pattern.test(value))) return value
    this.fail(key, label ?? (max === undefined ? '올바른 문자열이어야 합니다' : `${max}자 이하여야 합니다`))
    return pattern ? 'invalid' : ''
  }

  int(key: string, min: number, max: number, label = `${min}–${max} 정수여야 합니다`): number {
    const value = this.source[key]
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) return value
    this.fail(key, label)
    return min
  }

  optInt(key: string, min: number, max: number): number | undefined {
    return this.source[key] === undefined ? undefined : this.int(key, min, max)
  }

  num(key: string, min: number, max: number, label = `${min}–${max} 숫자여야 합니다`): number {
    const value = this.source[key]
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) return value
    this.fail(key, label)
    return min
  }

  bool(key: string, fallback?: boolean): boolean {
    const value = this.source[key]
    if (typeof value === 'boolean') return value
    if (value !== undefined || fallback === undefined) this.fail(key, '참/거짓이어야 합니다')
    return fallback ?? false
  }

  oneOf<T extends string>(key: string, values: readonly T[], label = `${values.join(' / ')} 중 하나여야 합니다`): T {
    const found = values.find((option) => option === this.source[key])
    if (found !== undefined) return found
    this.fail(key, label)
    return values[0]
  }
}

export interface DisplaySpec {
  display?: 'pixel' | 'smooth'
  /** Source image pixels per game pixel. */
  resolution?: number
}

export const MAX_RESOLUTION = 16

/** Read optional display fields and omit their defaults from the saved object. */
export function readDisplay(source: Record<string, unknown>, problems: string[], path: string): DisplaySpec {
  const reader = new FieldReader(source, problems, path)
  const display = source.display === undefined ? 'pixel' : reader.oneOf('display', ['pixel', 'smooth'])
  const resolution = source.resolution === undefined ? 1 : reader.num('resolution', 1, display === 'pixel' ? 1 : MAX_RESOLUTION,
    display === 'pixel' ? '픽셀 그림의 해상도는 1이어야 합니다' : undefined)
  return display === 'pixel' ? {} : resolution === 1 ? { display } : { display, resolution }
}

export const SCREEN_SIZE = { min: 64, max: 4096 }
export const validPlannedHeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= SCREEN_SIZE.max
