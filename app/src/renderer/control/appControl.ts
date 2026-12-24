import { useEffect } from 'react'
import type { AppControlCommand, AppControlReply, CaptureMoment, ScreenState, StageState, StageTarget, StageTimeline, TabId } from '../../shared/types'

// Renderer end of Workbench MCP app control. The main process sends one command at a time (matched by id); this module
// routes it to the app's own navigation and to the Gym stage that registered itself (the same StageView people use).
// It never runs arbitrary code: the command kinds below are the whole surface.

export interface PlaybackChange { action: 'play' | 'pause' | null; loop: boolean | null; speed: number | null; timeMs: number | null; animFrame: number | null }

export interface StageHandle {
  target: StageTarget
  /** ready, still loading, or a problem that waiting will not fix (missing character, missing sheet). */
  status: () => { ready: true } | { ready: false; reason: string; hard: boolean }
  state: () => StageState
  timeline: () => StageTimeline
  /** Scrolls the stage into the window (before a window screenshot). */
  reveal: () => void
  /** Seek target for a moment / 1-based frame / ms; a string explains why it is not possible. */
  timeFor: (at: { timeMs: number | null; animFrame: number | null; moment: CaptureMoment | null }) => number | string
  /** Loop/speed go through React state; seek/play/pause through the play clock. */
  apply: (change: PlaybackChange) => void
  applied: (change: PlaybackChange) => boolean
  seek: (timeMs: number) => void
  /** Draws the current time now (no animation frame needed); false when not ready. */
  paint: () => boolean
  png: () => string | null
}

export interface Navigator {
  screen: () => { tab: TabId | null; gameId: string | null }
  open: (target: StageTarget) => void
  /** The guide and the "?" help hold no input, so they may be closed to show an attempt. Other dialogs are never closed from here. */
  closeGuide: () => void
}

/** Where an unsaved edit lives; navigation that unmounts it is refused. */
export interface UnsavedOwner {
  gameId: string
  tab: TabId
  gymMode?: ScreenState['gymMode']
  experimentId?: string
  attemptId?: string
  /** Closed by any navigation (new-experiment form, request composer). */
  transient?: boolean
}

let navigator: Navigator | null = null
let gymMode: ScreenState['gymMode'] = null
const stages: StageHandle[] = []
const unsaved = new Map<string, { label: string; owner: UnsavedOwner }>()

export function registerNavigator(next: Navigator): () => void {
  navigator = next
  return () => { if (navigator === next) navigator = null }
}

export function reportGymMode(mode: ScreenState['gymMode']): void {
  gymMode = mode
}

export function registerStage(handle: StageHandle): () => void {
  stages.push(handle)
  return () => {
    const index = stages.indexOf(handle)
    if (index >= 0) stages.splice(index, 1)
  }
}

/** Registers an unsaved edit while `dirty` (key like `effect:ring-1`, label for people). */
export function useUnsaved(key: string, label: string, dirty: boolean, owner: UnsavedOwner): void {
  const ownerKey = JSON.stringify(owner)
  useEffect(() => {
    if (!dirty) return
    unsaved.set(key, { label, owner: JSON.parse(ownerKey) as UnsavedOwner })
    return () => { unsaved.delete(key) }
  }, [key, label, dirty, ownerKey])
}

const sameTarget = (a: StageTarget, b: StageTarget): boolean => a.gameId === b.gameId && a.experimentId === b.experimentId && a.attemptId === b.attemptId
  && a.show === b.show && (a.compareAttempt ?? null) === (b.compareAttempt ?? null)

const current = (): StageHandle | null => stages[stages.length - 1] ?? null

const isGuide = (dialog: Element): boolean => dialog.classList.contains('guide')

/** The dialog's title as people see it (eyebrow + heading: “게임 설정 Sprite Lab”). */
function titleOf(dialog: Element): string {
  const eyebrow = dialog.querySelector('.eyebrow')?.textContent?.trim()
  const id = dialog.getAttribute('aria-labelledby')?.split(' ')[0]
  const name = (id ? document.getElementById(id)?.textContent?.trim() : '') || dialog.getAttribute('aria-label') || '대화 상자'
  return eyebrow ? `${eyebrow} ${name}` : name
}

/**
 * Open dialogs, read from the page so every dialog counts (settings, asset rename/delete, ones added later), the guide's
 * floating panel, and the "?" help in the side panel (`help`, not a dialog: it only takes the width).
 */
function dialogs(): { guide: boolean; help: boolean; others: string[] } {
  const open = [...document.querySelectorAll('dialog[open], .floating-panel.guide')]
  return { guide: open.some(isGuide), help: document.querySelector('section.help') !== null, others: open.filter((dialog) => !isGuide(dialog)).map(titleOf) }
}

function screen(): ScreenState {
  const base = navigator?.screen() ?? { tab: null, gameId: null }
  const open = dialogs()
  return { ...base, modal: open.others[0] ?? (open.guide ? '사용자 가이드' : null), gymMode: base.tab === 'skills' || base.tab === 'logic' ? gymMode : null,
    stage: current()?.target ?? null, unsaved: [...unsaved].map(([key, item]) => `${key} ${item.label}`) }
}

function lostBy(owner: UnsavedOwner, target: StageTarget): boolean {
  return Boolean(owner.transient) || owner.gameId !== target.gameId || owner.tab !== 'skills' || (owner.gymMode !== undefined && owner.gymMode !== 'experiments')
    || (owner.experimentId !== undefined && owner.experimentId !== target.experimentId) || (owner.attemptId !== undefined && owner.attemptId !== target.attemptId)
}

const refuse = (code: string, message: string, hint?: string): AppControlReply => ({ ok: false, code, message, hint })

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Waits until the window shows what was painted, before a window screenshot. A frame callback alone does not say so: with
 * nothing new to draw, the next ones come within milliseconds while the painted frame is still on its way, and the capture
 * got the moment before it. Painting in each callback makes every frame wait for the one ahead of it to go out.
 */
const settle = (paint: () => void): Promise<void> => new Promise((resolve) => {
  // A hidden window gets no frame callbacks.
  const timer = setTimeout(resolve, 1000)
  const next = (left: number): void => {
    if (!left) { clearTimeout(timer); resolve(); return }
    paint()
    requestAnimationFrame(() => next(left - 1))
  }
  next(5)
})

class Hard extends Error {}

/** The registered stage for `target`, once it is ready; a hard problem ends the wait at once. */
async function readyStage(target: StageTarget, timeoutMs: number): Promise<StageHandle | string> {
  const until = Date.now() + timeoutMs
  let reason = '시도 화면 여는 중'
  while (Date.now() < until) {
    const handle = [...stages].reverse().find((item) => sameTarget(item.target, target))
    if (handle) {
      const status = handle.status()
      if (status.ready) return handle
      if (status.hard) throw new Hard(status.reason)
      reason = status.reason
    }
    await sleep(40)
  }
  return reason
}

/**
 * Dialogs before an attempt is shown (open, window capture) or the screen behind them changes. The guide and the "?"
 * help hold no input and close when an attempt is shown. Any other dialog (settings, asset rename …) may hold input the user has not
 * finished, so it is never closed from here, and nothing is shown or navigated under it.
 */
async function uncover(show: boolean, navigate: boolean): Promise<AppControlReply | null> {
  const open = dialogs()
  if (open.others.length && (show || navigate)) {
    return refuse('modal-open', `열린 창 · ${open.others.join(', ')}`,
      '사용자가 창을 닫은 뒤 다시 시도. 현재 무대만 캡처할 수 있습니다.')
  }
  const covering = (): boolean => { const now = dialogs(); return now.guide || now.help }
  if (!show || !covering()) return null
  navigator?.closeGuide()
  const until = Date.now() + 3000
  while (covering() && Date.now() < until) await sleep(20)
  return covering() ? refuse('modal-open', '사용자 가이드 닫기 실패', '다시 시도') : null
}

/** `show`: the user should see it (the guide closes). The same target already on screen is never remounted. */
async function open(target: StageTarget, show: boolean): Promise<StageHandle | AppControlReply> {
  const shown = current()
  const navigate = !(shown && sameTarget(shown.target, target))
  if (navigate) {
    const blocking = [...unsaved.values()].filter((item) => lostBy(item.owner, target)).map((item) => item.label)
    if (blocking.length) return refuse('user-editing', `저장 전 · ${blocking.join(', ')}`, '사용자가 편집을 저장하거나 취소한 뒤 다시 시도')
    if (!navigator) return refuse('not-ready', '앱 화면 준비 중', '다시 시도')
  }
  const covered = await uncover(show, navigate)
  if (covered) return covered
  if (navigate) navigator?.open(target)
  try {
    const handle = await readyStage(target, 20_000)
    if (typeof handle === 'string') return refuse('timeout', `시도 화면 대기 시간 초과 · ${handle}`, '다시 시도')
    return handle
  } catch (error) {
    if (error instanceof Hard) return refuse('stage-problem', `무대 표시 실패 · ${error.message}`, 'list_characters·list_effects_skills로 캐릭터·이펙트 파일 확인')
    throw error
  }
}

const ok = (handle: StageHandle | null, png: string | null = null, withTimeline = false): AppControlReply =>
  ({ ok: true, screen: screen(), stage: handle ? handle.state() : null, timeline: handle && withTimeline ? handle.timeline() : null, png })

async function run(command: AppControlCommand): Promise<AppControlReply> {
  if (command.kind === 'state') return ok(null)
  if (command.kind === 'open') {
    const handle = await open(command.target, true)
    if (!('target' in handle)) return handle
    handle.paint()
    return ok(handle, null, true)
  }
  if (command.kind === 'playback') {
    const handle = current()
    if (!handle) return refuse('no-stage', '열린 실험 무대 없음', 'open_attempt로 시도 열기')
    const status = handle.status()
    if (!status.ready) return refuse('not-ready', `무대가 준비되지 않았습니다: ${status.reason}`)
    if (command.timeMs !== null || command.animFrame !== null) {
      const t = handle.timeFor({ timeMs: command.timeMs, animFrame: command.animFrame, moment: null })
      if (typeof t === 'string') return refuse('bad-time', t)
      handle.seek(t)
    }
    handle.apply(command)
    const until = Date.now() + 3000
    while (!handle.applied(command) && Date.now() < until) await sleep(30)
    if (!handle.applied(command)) return refuse('not-applied', '재생 설정 적용 실패')
    handle.paint()
    return ok(handle)
  }
  const handle = await open(command.target, command.area === 'window')
  if (!('target' in handle)) return handle
  const t = handle.timeFor(command)
  if (typeof t === 'string') return refuse('bad-time', t)
  handle.seek(t)
  if (!handle.paint()) return refuse('not-ready', '무대 표시 실패')
  if (command.area === 'window') {
    handle.reveal()
    await settle(handle.paint)
    return ok(handle, null, true)
  }
  const png = handle.png()
  if (!png) return refuse('capture-failed', '무대 그림 읽기 실패')
  return ok(handle, png, true)
}

/** Subscribes the dispatcher once (App). Every request gets exactly one reply. */
export function installAppControl(): () => void {
  return window.wb.onAppControl(({ id, command }) => {
    void run(command).then(
      (reply) => window.wb.appControlReply(id, reply),
      (error: unknown) => window.wb.appControlReply(id, refuse('internal', error instanceof Error ? error.message : String(error)))
    )
  })
}
