import type { AssetEffect, EffectSaveResult } from '../../../shared/assetEffects'

/** What the screen says about saving: in progress, which targets did not save (with why), and how many saves went through. */
export interface SaveProgress {
  saving: boolean
  failures: ReadonlyMap<string, string>
  saved: number
  /** Edits dropped because the asset folder is no longer the one they were made in, with why. */
  dropped: ReadonlyMap<string, string>
  /** Counts file changes heard while saving, once the saving is done: the screen reads the file again then. */
  rereads: number
}

/** One target: the newest list changed on screen, and how far the file has it. */
interface TargetSave {
  /** The newest change; only this list is ever sent (an older attempt that fails is dropped, F1 re-review P2-1). */
  seq: number
  list: AssetEffect[]
  /** The newest change the file has. */
  savedSeq: number
  /** Why the newest change did not save; null when it did or is still to be sent. */
  failure: string | null
}

/**
 * Effect saves for one asset (F1 review P2-1, re-review P2-1/2): a change waits `delayMs` (a dragged slider saves once
 * it rests), then every target whose newest list is not in the file is sent, one after another, each tried even when
 * one before it failed. Only the newest list of a target is sent, read when its turn comes; an older attempt that fails
 * after a newer list exists is forgotten, and a newer list that saves clears the failure. A failed list is sent again
 * with the next save. The queue outlives the screen (assetEffectQueue): what is still to save goes on after leaving,
 * and opening the asset again shows the lists not yet in the file and why.
 */
export class EffectSaveQueue {
  private readonly targets = new Map<string, TargetSave>()
  private readonly listeners = new Set<(progress: SaveProgress) => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private chain: Promise<void> = Promise.resolve()
  private running = 0
  private seq = 0
  private saved = 0
  private readonly dropped = new Map<string, string>()
  private missed = false
  private rereads = 0

  constructor(private readonly send: (target: string, list: AssetEffect[]) => Promise<EffectSaveResult>, private readonly delayMs = 250) {}

  /**
   * The file changed outside (F1 re-review 2 P2-3): true when the screen can read it now; while saving it is
   * remembered and `rereads` goes up once the saves are done, so the change is never missed.
   */
  heardChange(): boolean {
    if (!this.busy) return true
    this.missed = true
    return false
  }

  /** Tells `listener` the progress now and after every change; returns how to stop. */
  subscribe(listener: (progress: SaveProgress) => void): () => void {
    this.listeners.add(listener)
    listener(this.progress())
    return () => { this.listeners.delete(listener) }
  }

  private readonly waitingFor = (t: TargetSave): boolean => t.seq > t.savedSeq && t.failure === null

  /** A save is waiting or being sent. */
  get busy(): boolean { return this.running > 0 || [...this.targets.values()].some(this.waitingFor) }
  /** Some target's newest list failed to save: the screen's list for it is not what the file has. */
  get hasFailures(): boolean { return [...this.targets.values()].some((t) => t.failure !== null) }
  droppedTarget(target: string): boolean { return this.dropped.has(target) }
  failedTarget(target: string): boolean { return (this.targets.get(target)?.failure ?? null) !== null }

  /** The lists not yet in the file, by target: shown over what the file has when the asset opens again. */
  unsaved(): Map<string, AssetEffect[]> {
    return new Map([...this.targets].filter(([, t]) => t.seq > t.savedSeq).map(([target, t]) => [target, t.list]))
  }

  private progress(): SaveProgress {
    const failures = new Map([...this.targets].flatMap(([target, t]) => (t.failure === null ? [] : [[target, t.failure] as const])))
    return { saving: this.busy, failures, saved: this.saved, dropped: new Map(this.dropped), rereads: this.rereads }
  }

  private tell(): void {
    const progress = this.progress()
    for (const listener of this.listeners) listener(progress)
  }

  change(target: string, list: AssetEffect[]): void {
    const was = this.targets.get(target)
    this.dropped.delete(target)
    this.targets.set(target, { seq: ++this.seq, list, savedSeq: was?.savedSeq ?? 0, failure: null })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), this.delayMs)
    this.tell()
  }

  /** Sends every target whose newest list is not in the file (failed ones again); resolves when those saves are done. */
  flush(): Promise<void> {
    clearTimeout(this.timer)
    const due = [...this.targets].filter(([, t]) => t.seq > t.savedSeq).map(([target]) => target)
    if (due.length === 0) return this.chain
    for (const target of due) this.targets.get(target)!.failure = null
    this.running += 1
    this.tell()
    this.chain = this.chain.then(async () => {
      for (const target of due) {
        // The newest list when its turn comes; nothing when the file already has it.
        const now = this.targets.get(target)
        if (!now || now.seq <= now.savedSeq) continue
        const { seq, list } = now
        let failure: string | null = null
        let folderChanged = false
        try {
          const result = await this.send(target, list)
          if (!result.ok) { failure = result.message; folderChanged = result.folderChanged === true }
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error)
        }
        const after = this.targets.get(target)!
        if (folderChanged) {
          // Made in a folder the asset is no longer in: never sent again, and the screen says so.
          this.targets.delete(target)
          this.dropped.set(target, failure ?? '')
        } else if (failure === null) {
          after.savedSeq = Math.max(after.savedSeq, seq)
          if (after.seq <= after.savedSeq) after.failure = null
          this.saved += 1
        } else if (after.seq === seq) {
          after.failure = failure
        }
      }
      this.running -= 1
      if (!this.busy && this.missed) {
        this.missed = false
        this.rereads += 1
      }
      this.tell()
    })
    return this.chain
  }

  /** Every save done (what waits sent now): true when none failed. */
  async whenDone(): Promise<boolean> {
    do await this.flush()
    while ([...this.targets.values()].some(this.waitingFor) || this.running > 0)
    return !this.hasFailures
  }
}

/**
 * One queue per game, asset and asset folder (its real path) for the whole app session, so saving goes on after the
 * screen closes, and an asset opened from a folder the game moved to never shows or sends another folder's edits.
 */
const queues = new Map<string, EffectSaveQueue>()

export function assetEffectQueue(gameId: string, asset: string, folder: string): EffectSaveQueue {
  const key = JSON.stringify([gameId, asset, folder])
  let queue = queues.get(key)
  if (!queue) {
    queue = new EffectSaveQueue((target, list) => window.wb.assetEffectsSave(gameId, asset, target, list, folder))
    queues.set(key, queue)
  }
  return queue
}

/** Every queue's saves done, for the app closing (F1 re-review 2 P2-2). */
export async function flushAllEffectSaves(): Promise<void> {
  await Promise.all([...queues.values()].map((queue) => queue.whenDone()))
}

declare global {
  interface Window {
    /** The main process runs this before the window closes or the app quits, and waits (a few seconds at most). */
    wbFlushEffectSaves?: () => Promise<void>
  }
}
if (typeof window !== 'undefined') window.wbFlushEffectSaves = flushAllEffectSaves
