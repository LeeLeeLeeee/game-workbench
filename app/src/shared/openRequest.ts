export type OpenDelivery =
  | { gameId: string; assetId: string; exportVersion: number }
  | { problem: string }

/** Both closing the app and opening an external request wait this long for outstanding saves. */
export const FLUSH_SAVES_MS = 3000
