import { isRecord } from './validators'

export interface MarkupPoint { x: number; y: number }
export interface MarkupMark {
  tool: 'lasso' | 'brush'
  points: MarkupPoint[]
  text: string
  /** Optional odd brush diameter in source pixels. Omitted for a one-pixel brush. */
  brushSize?: number
}
export interface MarkupRef { attempt: number; id: string; revision: number; sha256: string }
export interface TouchMarkupBasis { clean: string; patches: string; aseprite: string; record: string }
export interface AnimationMarkupBasis { jobId: string; frame: number; sheetSha256: string }
export type MarkupSource = ({ kind: 'design' } | { kind: 'touch'; basis: TouchMarkupBasis } |
  { kind: 'animation'; animation: AnimationMarkupBasis }) & {
  file: string
  attempt: number
  width: number
  height: number
  sha256: string
}
export interface MarkupRecord {
  version: 1
  id: string
  revision: number
  source: MarkupSource
  marks: (MarkupMark & { mask: string; maskSha256: string; bounds: [number, number, number, number] })[]
  maskSha256: string
}
export interface MarkupPicture {
  src: string
  width: number
  height: number
}
export interface MarkupBase { attempt: number; sourceSha256: string; basisSha256?: string }
export interface DesignMarkupView extends MarkupBase {
  picture: MarkupPicture
  ref: MarkupRef | null
  marks: MarkupMark[]
  staleTexts: string[]
  reflectAttempt?: number
}
export interface DesignMarkupComparison {
  original: MarkupPicture
  result: MarkupPicture
  outside?: { count: number; highlight: string }
  marks: MarkupMark[]
}

export const MAX_MARKUP_BRUSH_SIZE = 129

export const isMarkupHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const isTouchMarkupBasis = (value: unknown): value is TouchMarkupBasis => isRecord(value) &&
  isMarkupHash(value.clean) && isMarkupHash(value.patches) && isMarkupHash(value.aseprite) && isMarkupHash(value.record)
export const isAnimationMarkupBasis = (value: unknown): value is AnimationMarkupBasis => isRecord(value) &&
  typeof value.jobId === 'string' && /^[a-f0-9-]{36}$/.test(value.jobId) && markupIndex(value.frame) && isMarkupHash(value.sheetSha256)
export const markupIndex = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
export const isMarkupRef = (value: unknown): value is MarkupRef => isRecord(value) &&
  markupIndex(value.attempt) && isMarkupHash(value.id) && markupIndex(value.revision) && isMarkupHash(value.sha256)

/** Positions use source pixels, with (0, 0) at the top left. */
export function validMarkupMarks(value: unknown, width: number, height: number): value is MarkupMark[] {
  return Array.isArray(value) && value.length <= 16 && value.every(mark => isRecord(mark) &&
    (mark.tool === 'lasso' || mark.tool === 'brush') &&
    (mark.brushSize === undefined || (mark.tool === 'brush' && markupIndex(mark.brushSize) &&
      mark.brushSize <= MAX_MARKUP_BRUSH_SIZE && mark.brushSize % 2 === 1)) &&
    typeof mark.text === 'string' && mark.text.trim().length > 0 && mark.text.length <= 1000 &&
    Array.isArray(mark.points) && mark.points.length >= (mark.tool === 'lasso' ? 3 : 1) && mark.points.length <= 8192 &&
    mark.points.every(point => isRecord(point) &&
      typeof point.x === 'number' && Number.isInteger(point.x) && point.x >= 0 && point.x < width + (mark.tool === 'lasso' ? 1 : 0) &&
      typeof point.y === 'number' && Number.isInteger(point.y) && point.y >= 0 && point.y < height + (mark.tool === 'lasso' ? 1 : 0)))
}

export const supportsDesignMarkup = (kind: string): boolean => kind === 'character' || kind === 'item'
