import { isRecord } from '../validators'

export interface MarkupRef { attempt: number; id: string; revision: number; sha256: string }

export const isMarkupHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const markupIndex = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
export const isMarkupRef = (value: unknown): value is MarkupRef => isRecord(value) &&
  markupIndex(value.attempt) && isMarkupHash(value.id) && markupIndex(value.revision) && isMarkupHash(value.sha256)
