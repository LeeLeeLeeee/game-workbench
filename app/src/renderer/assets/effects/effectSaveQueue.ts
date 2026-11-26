import type { AssetEffect } from '../../../shared/assetEffects'
import type { ActionResult } from '../../../shared/types'

/** What the screen says about saving: in progress, and which targets did not save (with why). */
export interface SaveProgress { saving: boolean; failures: ReadonlyMap<string, string>; saved: number }

/**
 * Effect saves for one asset (F1 review P2-1): a change waits `delayMs` (a dragged slider saves once it rests), then
 * every waiting target is sent one after another, each tried even when one before it failed. A target that failed keeps
 * its list and reason and is sent again with the next save, until it goes through or is changed again.
 */
export class EffectSaveQueue {
  private readonly waiting = new Map<string, AssetEffect[]>()
  private readonly failed = new Map<string, { list: AssetEffect[]; reason: string }>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private chain: Promise<void> = Promise.resolve()
  private running = 0
  private saved = 0

  constructor(
    private readonly send: (target: string, list: AssetEffect[]) => Promise<ActionResult>,
    private readonly report: (progress: SaveProgress) => void,
    private readonly delayMs = 250
  ) {}

  get busy(): boolean { return this.waiting.size > 0 || this.running > 0 }
  /** Some target's last save failed: the screen's list for it is not what the file has. */
  get hasFailures(): boolean { return this.failed.size > 0 }
  failedTarget(target: string): boolean { return this.failed.has(target) }

  private tell(): void {
    this.report({ saving: this.busy, failures: new Map([...this.failed].map(([target, f]) => [target, f.reason])), saved: this.saved })
  }

  change(target: string, list: AssetEffect[]): void {
    this.waiting.set(target, list)
    this.failed.delete(target)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), this.delayMs)
    this.tell()
  }

  /** Sends what waits (and what failed before) now; resolves when those saves are done. */
  flush(): Promise<void> {
    clearTimeout(this.timer)
    const batch = new Map([...[...this.failed].map(([target, f]) => [target, f.list] as const), ...this.waiting])
    this.waiting.clear()
    this.failed.clear()
    if (batch.size === 0) return this.chain
    this.running += 1
    this.tell()
    this.chain = this.chain.then(async () => {
      for (const [target, list] of batch) {
        // A newer change of the same target waits for its own turn; this older list is not sent over it.
        if (this.waiting.has(target)) continue
        try {
          const result = await this.send(target, list)
          if (!result.ok) throw new Error(result.message)
          this.saved += 1
        } catch (error) {
          if (!this.waiting.has(target)) this.failed.set(target, { list, reason: error instanceof Error ? error.message : String(error) })
        }
      }
      this.running -= 1
      this.tell()
    })
    return this.chain
  }

  /** Every save done: true when none failed. */
  async whenDone(): Promise<boolean> {
    await this.flush()
    while (this.busy) await this.flush()
    return this.failed.size === 0
  }
}
