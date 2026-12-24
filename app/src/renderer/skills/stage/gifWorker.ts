import { encodeGif, type GifFrame, type GifResult } from '../../../shared/gif'

// Away from the window: a long scene at 4배 takes many seconds.

export interface GifJob { size: { width: number; height: number }; frames: GifFrame[]; scale: 1 | 2 | 4 }

self.onmessage = ({ data: { size, frames, scale } }: MessageEvent<GifJob>) => {
  const result: GifResult = encodeGif(size, frames, scale)
  self.postMessage(result, { transfer: result.ok ? [result.bytes.buffer as ArrayBuffer] : [] })
}
