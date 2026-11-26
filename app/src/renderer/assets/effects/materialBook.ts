import type { EffectMaterialView } from '../../../shared/assetEffects'

/** What the screen knows about one target's material. */
export interface MaterialEntry {
  /** The newest state read; null until one is. */
  view: EffectMaterialView | null
  /** Making is under way. */
  making: boolean
  /** Why the newest make failed; cleared once the files read differently or the effects are saved again (F2b P3-7). */
  failure: string | null
  /** The original error behind a plain `failure` (EACCES and the like), for hovering. */
  failureDetail: string | null
}

const EMPTY: MaterialEntry = { view: null, making: false, failure: null, failureDetail: null }

interface Book {
  view: EffectMaterialView | null
  viewSeq: number
  makeSeq: number | null
  /**
   * With the files known when it failed (a read that finds the same files keeps it, as the file watcher's echo does)
   * and the effects it was made from (other effects clear it).
   */
  failure: { message: string; detail: string | null; seq: number; seen: string; effects: string } | null
}


/** The files a state describes (when made, which are there): what a failed make may have left as it was. */
const filesOf = (view: EffectMaterialView | null): string => JSON.stringify(view === null ? null : [view.madeAt, view.files])

/**
 * Material reads and makes per target, each numbered as it is sent (F2b P2-5): an answer older than what a target
 * already has is dropped, and an answer for another target only goes to that target's record.
 */
export class MaterialBook {
  private readonly targets = new Map<string, Book>()
  private seq = 0

  private book(target: string): Book {
    let found = this.targets.get(target)
    if (!found) {
      found = { view: null, viewSeq: 0, makeSeq: null, failure: null }
      this.targets.set(target, found)
    }
    return found
  }

  entry(target: string | null): MaterialEntry {
    const b = target === null ? undefined : this.targets.get(target)
    return b ? { view: b.view, making: b.makeSeq !== null, failure: b.failure?.message ?? null, failureDetail: b.failure?.detail ?? null } : EMPTY
  }

  /** A read is sent: its number. */
  startRead(): number { return ++this.seq }

  /** A read answered: kept when nothing newer is known; files read differently than when a make failed clear it. */
  readDone(target: string, seq: number, view: EffectMaterialView): void {
    const b = this.book(target)
    if (seq < b.viewSeq) return
    b.view = view
    b.viewSeq = seq
    if (b.failure !== null && b.failure.seq < seq && filesOf(view) !== b.failure.seen) b.failure = null
  }

  /** The target's effects are now `effects` (a key of the list): a failure made from other effects is no longer the news (F2b P3-7). */
  effectsNow(target: string, effects: string): void {
    const b = this.targets.get(target)
    if (b?.failure && b.failure.effects !== effects) b.failure = null
  }

  /** A make is sent: its number; the target shows 만드는 중 until it answers. */
  startMake(target: string): number {
    const seq = ++this.seq
    const b = this.book(target)
    b.makeSeq = seq
    b.failure = null
    return seq
  }

  /** A make answered: its state when nothing newer was read; a failure is kept until a later read. */
  makeDone(target: string, seq: number, result: { ok: true; view: EffectMaterialView } | { ok: false; message: string; detail?: string }, effects = ''): void {
    const b = this.book(target)
    if (b.makeSeq === seq) b.makeSeq = null
    if (result.ok) {
      if (seq < b.viewSeq) return
      b.view = result.view
      b.viewSeq = seq
    } else if (b.failure === null || b.failure.seq < seq) {
      b.failure = { message: result.message, detail: result.detail ?? null, seq, seen: filesOf(b.view), effects }
    }
  }
}
