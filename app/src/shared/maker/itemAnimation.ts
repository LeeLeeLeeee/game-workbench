import { isRecord } from '../validators'

/** An item's cuts while it lies in a room (item.json `animation`): squares of the icon's size in one row. */
export interface ItemAnimation { sheet: string; frameCount: number; durations: number[]; loop: boolean }

/** Only the values; that the sheet beside item.json has these cuts is for the reader to check. */
export function isItemAnimation(value: unknown): value is ItemAnimation {
  return isRecord(value) && typeof value.sheet === 'string' && /^[^/\\:\x00]+\.animation\.png$/i.test(value.sheet) &&
    typeof value.frameCount === 'number' && Number.isSafeInteger(value.frameCount) && value.frameCount >= 2 &&
    Array.isArray(value.durations) && value.durations.length === value.frameCount &&
    value.durations.every((ms: unknown) => typeof ms === 'number' && Number.isSafeInteger(ms) && ms > 0) && typeof value.loop === 'boolean'
}
