import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ANIMATION_PRESETS, type AnimationView } from '../../shared/animation'
import type { SpriteSheet } from '../../shared/contracts/assets'
import type { ReadyAssetKind } from '../../shared/maker/kinds'
import { agentTargetKey, queuePositionLabel } from '../../shared/agents'
import { TODO_GROUPS, nextReview, type TodoItem, type TodoView } from '../../shared/todo'
import type { MakerRegistrationBackup } from '../../shared/contracts/maker'
import type { MakerView } from '../../shared/types'
import { AnimationJobView } from '../assets/AnimationPanel'
import type { AssetLocation, RequestMotion } from '../assets/AssetsTab'
import { FrameCanvas, useSheetBitmap } from '../assets/sprite'
import { useWorkbenchQuery } from '../wb/useWorkbenchQuery'
import { DeleteDialog } from '../assets/maker/MakerActions'
import { Progress } from '../assets/maker/Progress'
import { useMakerView } from '../assets/home/AssetPage'
import { RegistrationBackups } from '../assets/maker/progress/RegistrationBackups'
import type { PlayLocation } from '../gym/EffectsLab'
import { errorText, isEditableTarget } from '../input'
import { ExperimentSheet } from '../skills/ExperimentSheet'
import { Button, Icon, Keycap, ReviewListContext, ScreenHeader, Spinner, useScreenHelp, type ScreenHelp, type ScreenStatus } from '../ui'
import { RunBatchAction, useRunBatch } from '../ui/RunBatch'
import { useAutoContinue } from '../ui/useAutoContinue'
import { useMinutesSince } from '../ui/useAgentRun'
import './todo.css'

/** Changes that can move an item: made assets and animation requests, registered assets, experiments, settings. */
const TODO_SCOPES = new Set(['maker', 'assets', 'gym', 'settings', 'games', 'effects'])

const PRODUCTION_STEPS = [
  ['player', '주인공'], ['tileset', '바닥(타일셋)'], ['room', '방'], ['skill', '스킬']
] as const

/** The game's 할 일, also used for the top-bar count. */
export function useTodo(gameId: string | null, open: boolean) {
  const [todo, setTodo] = useState<TodoView | null>(null)
  const reload = useRef<(() => Promise<void>) | null>(null)
  useEffect(() => {
    setTodo(null)
    if (gameId === null) return
    let alive = true
    let timer: number | undefined
    // One query at a time: changes during it are read once more after it, not once each.
    let loading = false
    let again = false
    const waiters: (() => void)[] = []
    const fetch = (): void => {
      if (loading) { again = true; return }
      loading = true
      // Only a read started after refresh was called can settle that refresh.
      const complete = waiters.splice(0)
      window.wb.todoList(gameId).then((next) => { if (alive) setTodo(next) }, () => undefined).finally(() => {
        loading = false
        complete.forEach((done) => done())
        if (again && alive) { again = false; load() }
      })
    }
    const load = (): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(fetch, 150)
    }
    reload.current = () => new Promise<void>((done) => {
      waiters.push(done)
      load()
    })
    load()
    // A run's activity lines do not change the list; its start, stop and end do.
    const states = new Map<string, string>()
    const offs = [window.wb.onChanged((e) => { if ((e.gameId === gameId || e.gameId === null) && TODO_SCOPES.has(e.scope)) load() }), window.wb.onAgentRun((run) => {
      if (run.target.gameId !== gameId || states.get(run.key) === `${run.state}/${run.stopping}`) return
      states.set(run.key, `${run.state}/${run.stopping}`)
      load()
    })]
    // Coming back to the window reads the list again, as the detail does: a part file saved in Aseprite is not watched (W30-2).
    window.addEventListener('focus', load)
    return () => {
      alive = false
      reload.current = null
      window.clearTimeout(timer)
      waiters.forEach((done) => done())
      offs.forEach((off) => off())
      window.removeEventListener('focus', load)
    }
  }, [gameId])
  // Production images can change without a status.json write, so also read on entry.
  useEffect(() => { if (open) void reload.current?.() }, [open])
  const refresh = useCallback(() => reload.current?.(), [])
  return { todo, refresh }
}


/** The list's own sentence, moved into "?" (Todo-Review.dc.html keeps only ↑↓ 옮기기). */
const HELP: ScreenHelp = { items: ['게임에 넣으면 결과에서 다음 내 차례를 열 수 있습니다. 에셋 제작 항목에서 후보를 고르거나 확정하거나 다시 요청하면 그 항목에 머뭅니다. 새 동작을 다시 요청하면 바로 그 동작의 새 요청을 엽니다. 위아래 화살표로 옮길 수 있습니다.'], topic: 'start' }

/** The state word of a list group, for the 상태 한 줄. */
const GROUP_WORDS: Record<TodoItem['group'], string> = { review: '내 차례', running: '에이전트 작업 중', idle: '실행 기다림', stopped: '멈춤', notice: '알림' }

function taskWithoutCommand(task: string): string {
  // Older run records may still contain the failed or refused command.
  return task.replace(/주의: 명령 실패\(\d+\):[\s\S]*$/, '주의: 명령 하나가 실패했습니다')
    .replace(/(명령을 실행할 수 없습니다\((?:126|127)\)\.) [\s\S]*$/, '$1')
    .replace(/허용되지 않은 도구입니다\. Bash(?::[\s\S]*)?$/, '명령 실행 권한을 받지 못했습니다.')
}

/** 상태 한 줄: an agent stopped for a missing tool or a refused command says 막힘 (U2-3, G-077); its task has the reason and what to do. */
export const itemStatus = (item: TodoItem): ScreenStatus => ({ word: item.queued !== undefined ? '대기' : item.blockedReason ? item.short ?? '막힘' : GROUP_WORDS[item.group], rest: taskWithoutCommand(item.task) })
export function rowStatus(item: TodoItem): string {
  if (item.blockedReason) return '막힘'
  if (item.queued !== undefined) return `대기 · ${queuePositionLabel(item.queued)}`
  return item.group === 'running' ? '작업 중' : GROUP_WORDS[item.group]
}

export function rowTask(item: TodoItem): string {
  const task = taskWithoutCommand(item.blockedReason ? `${item.short ?? '막힘'} · ${item.blockedReason}` : item.short ?? item.task)
  const status = item.queued !== undefined ? '대기' : rowStatus(item)
  if (task === status) return ''
  const rest = task.slice(status.length)
  return task.startsWith(status) && /^[\s·:]/.test(rest) ? rest.replace(/^[\s·:]+/, '') : task
}

function StatusChip({ status }: { status: string }) {
  return <span className="todo-chip" data-status={status.startsWith('대기 ') ? '대기' : status}>{status}</span>
}

/** Items shown as one row: one asset's animation requests in the same group ("slime_lava · 새 동작 15개"). */
interface Bundle { id: string; items: TodoItem[] }

function bundles(rows: readonly TodoItem[]): Bundle[] {
  const out: Bundle[] = []
  const byId = new Map<string, Bundle>()
  for (const item of rows) {
    const id = item.target.kind === 'animation' ? `${item.group}:animation:${item.target.asset}` : item.key
    const found = byId.get(id)
    if (found) { found.items.push(item); continue }
    const bundle = { id, items: [item] }
    byId.set(id, bundle)
    out.push(bundle)
  }
  return out
}

const animationRowTitle = (animation: NonNullable<TodoItem['animation']>): string =>
  animation.targetFrames ? `${animation.motionTitle} · ${animation.targetFrames.join(', ')}번만 고침` : animation.motionTitle

const bundleOf = (items: readonly TodoItem[], item: TodoItem | null): string | null =>
  item === null ? null : bundles(items.filter((i) => i.group === item.group)).find((b) => b.items.includes(item))?.id ?? null

function RowMeta({ item }: { item: TodoItem }) {
  const run = item.run?.state === 'running' ? item.run : null
  const minutes = useMinutesSince(run?.startedAt ?? null, run !== null)
  const task = rowTask(item)
  const duration = minutes < 1 ? '1분 미만' : `${minutes}분째`
  return <span className="todo-row-task">{run && <Spinner />}{task}{run && (task ? ` · ${duration}` : duration)}
    {run?.typicalMinutes ? ` · 보통 ${run.typicalMinutes}분` : ''}</span>
}

function Row({ item, label, current, onSelect, onDelete, child = false }: {
  item: TodoItem; label: string; current: boolean; onSelect: () => void; onDelete: () => void; child?: boolean
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const [menuOpen, setMenuOpen] = useState(false)
  const openMenu = (): void => {
    if (!menu.current || !trigger.current || menu.current.matches(':popover-open')) return
    const anchor = trigger.current.getBoundingClientRect()
    menu.current.style.left = `${Math.max(4, anchor.right - 168)}px`
    menu.current.style.top = `${anchor.bottom + 44 <= window.innerHeight ? anchor.bottom + 4 : anchor.top - 42}px`
    menu.current.showPopover()
    menu.current.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
  }
  const queued = item.queued !== undefined
  const title = <span className="todo-row-title">{label}</span>
  const status = <StatusChip status={rowStatus(item)} />
  const row = <button type="button" data-key={item.key} data-focus-key={item.key} data-group={item.group} data-queued={queued || undefined} className={child ? 'todo-row child' : 'todo-row'}
    title={`${item.title} · ${taskWithoutCommand(item.task)}`} aria-current={current ? 'true' : undefined} data-decision-keys={current ? 'true' : undefined} onClick={onSelect}>
    {queued ? <>{title}{status}</> : <>{status}{title}</>}
    <RowMeta item={item} />
  </button>
  if (item.group === 'notice') return row
  return <div className="todo-row-wrap" onContextMenu={(event) => { event.preventDefault(); openMenu() }}>
    {row}
    <Button ref={trigger} variant="icon" className="todo-more" icon={<Icon name="more" />} aria-label="더 보기" aria-haspopup="menu"
      aria-expanded={menuOpen} aria-controls={menuId} onClick={() => menuOpen ? menu.current?.hidePopover() : openMenu()} />
    <div ref={menu} id={menuId} className="more-menu-list todo-actions-popover" role="menu" popover="auto" aria-label="할 일 메뉴"
      onToggle={(event) => setMenuOpen(event.currentTarget.matches(':popover-open'))} onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key !== 'Escape') return
        event.preventDefault()
        menu.current?.hidePopover()
        trigger.current?.focus()
      }}>
      <button type="button" role="menuitem" onClick={() => { menu.current?.hidePopover(); trigger.current?.focus(); onDelete() }}>삭제</button>
    </div>
  </div>
}

type Receipt = { char: string; title: string } & (
  | { kind: 'migration' }
  | { kind: 'asset'; assetKind: ReadyAssetKind; picture: string; backups: MakerRegistrationBackup[]; notice?: string }
  | { kind: 'animation'; motion: string; motionLabel: string; sheet: SpriteSheet | null }
)

/**
 * 할 일 (Main.dc.html): what I decide, what agents are doing and what stopped, with the selected item's decision screen
 * beside it. Deciding moves to the next item; ↑/↓ move between items when no field has focus. One asset's animation
 * requests fold into one row that opens when chosen.
 */
export function TodoTab({ gameId, todo, refresh, onOpenMake, onOpenAsset, onRequestMotion, onLogic, onPlayAsset, onOpenSettings, go }: {
  gameId: string; todo: TodoView | null; refresh: () => void | Promise<void>; onOpenMake: (char: string) => void
  onOpenAsset: (location: AssetLocation) => void; onRequestMotion: RequestMotion
  onLogic: (scene: string) => void; onPlayAsset: (location: PlayLocation) => void; onOpenSettings: () => void
  /** Where an empty 할 일 points (Todo-Empty.dc.html): 에셋, 스킬·이펙트, 새 에셋. */
  go: { assets: () => void; skills: () => void; newAsset: () => void }
}) {
  const targets = todo?.gameId === gameId ? todo.items.filter((item) => item.enqueueable).map((item) => item.target) : []
  const batch = useRunBatch(gameId, targets, refresh)
  const [retryItem, setRetryItem] = useState<TodoItem | null>(null)
  const [published, setPublished] = useState<TodoItem>()
  const retryOrigin = useRef<string | null>(null)
  const retryListed = todo?.items.some((item) => item.key === retryItem?.key)
  // In the order the list shows them (a folded asset's requests together): deciding and ↑/↓ follow the list.
  const items = useMemo(() => {
    // Hide the published row from the old snapshot while the list reloads. Game-side edits can reuse its timestamp.
    const all = (todo?.items ?? []).filter((item) => item !== published)
    const rows = retryItem?.target.gameId === gameId && !retryListed ? [...all, retryItem] : all
    return TODO_GROUPS.flatMap((group) => bundles(rows.filter((item) => item.group === group.id)).flatMap((bundle) => bundle.items))
  }, [todo, gameId, retryItem, retryListed, published])
  const [completed, setReceipt] = useState<Receipt>()
  const nextAfterPublication = useRef<string | null>(null)
  const [deleteItem, setDeleteItem] = useState<TodoItem | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  // Without a pick the detail stays on the review row it showed last; a newer result arriving does not take over.
  const shown = useRef<string | null>(null)
  const current = items.find((item) => item.key === selected)
    ?? items.find((item) => item.key === shown.current && item.group === 'review')
    ?? items.reduce<TodoItem | null>((latest, item) => {
      if (item.group !== 'review') return latest
      return latest === null || item.updatedAt > latest.updatedAt ? item : latest
    }, null)
  useEffect(() => { shown.current = current?.key ?? null })
  const recordPublication = (item: TodoItem, receipt: Receipt): void => {
    nextAfterPublication.current = nextReview(items, item.key)?.key ?? null
    setPublished(item)
    setSelected(null)
    setReceipt(receipt)
  }
  const select = (key: string): void => {
    retryOrigin.current = null
    setRetryItem(null)
    setReceipt(undefined)
    setSelected(key)
  }
  const startAnimationRetry = (item: TodoItem): ((id: string | null, frames?: number[]) => void) => {
    retryOrigin.current = item.key
    setSelected(item.key)
    setRetryItem(item)
    return (id, frames) => {
      if (retryOrigin.current !== item.key || item.target.kind !== 'animation') return
      retryOrigin.current = null
      if (id === null) { setRetryItem(null); return }
      const target = { ...item.target, id }
      const key = agentTargetKey(target)
      setSelected(key)
      const animation = item.animation && { ...item.animation, targetFrames: frames }
      const title = animation ? `${animation.assetName} · ${animationRowTitle(animation)}` : item.title
      setRetryItem({ key, target, title, animation, group: 'idle', task: '실행 전입니다 · 실행하세요', run: null, updatedAt: item.updatedAt })
    }
  }
  const list = useRef<HTMLElement>(null)
  const focusNext = useRef<string | null>(null)
  const deletionFocus = useRef<{ deleted: string; next: string | undefined } | null>(null)
  const afterDelete = (item: TodoItem): void => {
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>('[data-focus-key]') ?? [])]
    const index = rows.findIndex((row) => row.dataset.focusKey === item.key)
    if (index >= 0) deletionFocus.current = { deleted: item.key, next: (rows[index + 1] ?? rows[index - 1])?.dataset.focusKey }
    if (retryItem?.key === item.key) setRetryItem(null)
    setDeleteItem(null)
  }
  const decided = useCallback(() => {
    shown.current = null
    setSelected((key) => nextReview(items, key ?? current?.key ?? null)?.key ?? null)
  }, [items, current?.key])
  useScreenHelp(HELP)
  const currentBundle = bundleOf(items, current)

  useEffect(() => {
    if (retryListed && retryOrigin.current === null) setRetryItem(null)
  }, [retryListed, retryItem])

  // The row being decided is always visible: its folded group opens.
  useEffect(() => {
    if (currentBundle !== null) setOpen((ids) => ids.has(currentBundle) ? ids : new Set([...ids, currentBundle]))
  }, [currentBundle])

  useEffect(() => {
    const pending = deletionFocus.current
    if (!pending || items.some((item) => item.key === pending.deleted)) return
    const next = pending.next === undefined ? null : list.current?.querySelector<HTMLButtonElement>(`[data-focus-key="${CSS.escape(pending.next)}"]`)
    const fallback = list.current?.querySelector<HTMLButtonElement>('[data-focus-key]')
    const row = next ?? fallback ?? list.current
    row?.focus()
    deletionFocus.current = null
  }, [items])

  useEffect(() => {
    if (focusNext.current === null) return
    list.current?.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(focusNext.current)}"]`)?.focus()
    focusNext.current = null
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return
      if (e.target !== document.body && !list.current?.contains(e.target as Node)) return
      const at = items.findIndex((item) => item.key === current?.key)
      const next = items[at + (e.key === 'ArrowUp' ? -1 : 1)]
      if (!next) return
      e.preventDefault()
      focusNext.current = next.key
      select(next.key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [items, current?.key])

  if (todo === null) return <main className="detail-col placeholder" role="status"><Spinner />할 일을 불러오는 중…</main>

  const toggle = (bundle: Bundle): void => {
    const opening = !open.has(bundle.id)
    setOpen((ids) => {
      const next = new Set(ids)
      if (opening) next.add(bundle.id)
      else next.delete(bundle.id)
      return next
    })
    if (opening && !bundle.items.some((item) => item.key === current?.key)) select(bundle.items[0].key)
  }

  const progress = todo.production
  const finished = progress ? PRODUCTION_STEPS.filter(([key]) => progress[key]).map(([, label]) => label) : []
  const next = progress && PRODUCTION_STEPS.find(([key]) => !progress[key])
  const listColumn = <aside ref={list} aria-label="할 일 목록" tabIndex={-1} className="todo-list workspace-list">
      <section className="todo-production">
        <h2 className="todo-group-head">만드는 순서</h2>
        <p>{PRODUCTION_STEPS.map(([, label]) => label).join(' → ')}</p>
        <p className="caption">{progress ? (finished.length ? `완료 · ${finished.join(', ')}` : '완료 0/4') : '제작 상태를 읽을 수 없습니다.'}
          {next && <> · 다음은 {next[1]}</>}</p>
      </section>
      {TODO_GROUPS.map((group) => {
        const rows = items.filter((item) => item.group === group.id)
        if (rows.length === 0 && (group.id === 'notice' || (group.id === 'idle' && !batch.notice && !batch.sending))) return null
        return <section key={group.id} aria-label={group.label} className="todo-group">
          <h2 className="todo-group-head">{group.label} <span>{rows.length}</span></h2>
          {group.id === 'idle' && <RunBatchAction count={targets.length} {...batch} />}
          {bundles(rows).map((bundle) => {
            const [first] = bundle.items
            if (bundle.items.length === 1) return <Row key={first.key} item={first} label={first.title} current={first.key === current?.key} onSelect={() => select(first.key)} onDelete={() => setDeleteItem(first)} />
            if (first.target.kind !== 'animation') return null
            const asset = first.animation?.assetName ?? first.target.asset
            const expanded = open.has(bundle.id)
            const status = rowStatus(first)
            const sameStatus = bundle.items.every((item) => rowStatus(item) === status)
            const task = rowTask(first)
            const same = bundle.items.every((item) => rowTask(item) === task)
            return <div key={bundle.id} className="todo-bundle">
              <button type="button" className="todo-row todo-bundle-head" data-focus-key={bundle.id} data-group={group.id} aria-expanded={expanded} onClick={() => toggle(bundle)}
                title={`${asset} · 새 동작 ${bundle.items.length}개`}>
                <StatusChip status={sameStatus ? status : '여러 상태'} />
                <span className="todo-row-title">{asset} · 새 동작 {bundle.items.length}개</span>
                <span className="todo-row-task">{same ? task : '펼쳐서 하나씩 보세요'}</span>
              </button>
              {expanded && bundle.items.map((item) => <Row key={item.key} item={item} child current={item.key === current?.key} onSelect={() => select(item.key)} onDelete={() => setDeleteItem(item)}
                label={item.animation ? animationRowTitle(item.animation) : item.title} />)}
            </div>
          })}
        </section>
      })}
      <p className="caption todo-keys"><Keycap>↑↓</Keycap> 옮기기</p>
    </aside>

  return <ReviewListContext.Provider value={listColumn}>
    {completed ? <PublicationReceipt gameId={gameId} receipt={completed} next={items.find((item) => item.key === nextAfterPublication.current && item.group === 'review') ?? nextReview(items, null)}
      onNext={(item) => select(item.key)} onClose={() => { setReceipt(undefined); setSelected(null) }}
      onOpenMake={onOpenMake} onOpenAsset={onOpenAsset} onRequestMotion={onRequestMotion} /> : current === null ? <TodoFrame head={<ScreenHeader title="할 일" status={{ word: '확인할 것 없음', rest: '에이전트가 결과를 올리면 여기에 나타남' }}
        actions={<><Button onClick={go.assets}>에셋 보기</Button><Button onClick={go.skills}>스킬·이펙트 보기</Button></>}
        primary={<Button variant="primary" onClick={go.newAsset}>새 에셋</Button>} />}>
        <div className="todo-empty"><p className="caption">확인할 것 없음</p></div></TodoFrame>
      : current.target.kind === 'make' ? current.group === 'notice'
        ? <TodoFrame head={<ScreenHeader title={current.title} status={{ ...itemStatus(current), wrap: true }}
          actions={<Button onClick={() => current.target.kind === 'make' && onOpenMake(current.target.char)}>제작 화면 열기</Button>} />} />
        : <MakeDecision key={current.key} item={current} gameId={gameId} char={current.target.char} onDecided={decided} onRequested={setSelected}
          onRegistrationReceipt={(view, backups, notice) => recordPublication(current, { char: view.char, title: view.displayName ?? view.char,
            kind: 'asset', assetKind: view.job.kind, picture: receiptPictureFile(view), backups, notice })}
          onRegistrationMigrated={(char) => setReceipt({ char, title: current.title, kind: 'migration' })}
          onOpen={() => current.target.kind === 'make' && onOpenMake(current.target.char)} onOpenMaterial={onOpenMake} onOpenSettings={onOpenSettings} />
      : current.target.kind === 'animation' ? <AnimationDecision key={current.key} item={current} gameId={gameId} asset={current.target.asset} id={current.target.id}
        onPublished={(char, motion, sheet) => recordPublication(current, {
          char, title: current.animation?.assetName ?? char, kind: 'animation', motion, sheet,
          motionLabel: ANIMATION_PRESETS.find((preset) => preset.id === motion)?.label ?? motion
        })} onRetryStarted={() => startAnimationRetry(current)} />
      : <ExperimentDecision key={current.key} item={current} gameId={gameId} experiment={current.target.experiment} attempt={current.target.attempt} onDecided={decided}
        onLogic={onLogic} onOpenSkill={(id) => onPlayAsset({ kind: 'skill', id })} onOpenSettings={onOpenSettings} />}
    {deleteItem && <DeleteDialog target={deleteItem.target} name={deleteItem.title} previousAttempt={deleteItem.previousAttempt}
      dir={deleteItem.target.kind === 'make' ? `art/make/${deleteItem.target.char}` : undefined}
      onClose={() => setDeleteItem(null)} onDeleted={() => afterDelete(deleteItem)} />}
  </ReviewListContext.Provider>
}

/**
 * A 할 일 screen that is not a review screen (nothing to decide, loading, an unreadable record, an experiment): the same
 * 화면 머리 and 목록 칸, with what it shows in one scrolling column.
 */
function TodoFrame({ head, children }: { head: ReactNode; children?: ReactNode }) {
  const list = useContext(ReviewListContext)
  return <div className="review-screen">
    {head}
    <div className="workspace">{list}<main className="todo-decision" aria-label="결정">{children}</main></div>
  </div>
}

function PublicationReceipt({ gameId, receipt, next, onNext, onClose, onOpenMake, onOpenAsset, onRequestMotion }: {
  gameId: string; receipt: Receipt; next: TodoItem | null; onNext: (item: TodoItem) => void; onClose: () => void
  onOpenMake: (char: string) => void; onOpenAsset: (location: AssetLocation) => void; onRequestMotion: RequestMotion
}) {
  if (receipt.kind === 'migration') return <TodoFrame head={<ScreenHeader title={receipt.title}
    status={{ word: '등록 기록을 옮겼습니다', rest: '제작 화면을 열어 게임에 다시 넣을 변경이 있는지 확인하세요', live: true, wrap: true }}
    actions={<><Button onClick={() => onOpenMake(receipt.char)}>제작 화면 열기</Button><Button onClick={onClose}>닫기</Button></>} />} />
  const word = receipt.kind === 'animation' ? `${receipt.motionLabel} 동작을 게임에 넣었습니다`
    : receipt.assetKind === 'material' ? '등록했습니다' : '게임에 넣었습니다'
  return <TodoFrame head={<ScreenHeader title={receipt.title} status={{ word, live: true }}
    primary={next && <Button variant="primary" onClick={() => onNext(next)}>다음 내 차례</Button>}
    actions={<>
      {receipt.kind === 'asset' && receipt.assetKind === 'character' && <Button onClick={() => onRequestMotion(receipt.char, 'idle')}>첫 동작 요청</Button>}
      <Button onClick={() => onOpenAsset({ name: receipt.char, motion: receipt.kind === 'animation' ? receipt.motion : 'base', frame: 0 })}>에셋에서 보기</Button>
      {receipt.kind === 'asset' && (receipt.backups.length > 0 || receipt.notice) && <Button onClick={() => onOpenMake(receipt.char)}>제작 화면 열기</Button>}
      <Button onClick={onClose}>닫기</Button>
    </>} />}>
    <ReceiptStage gameId={gameId} receipt={receipt} />
    {receipt.kind === 'asset' && <>
      {receipt.notice && <p role="status">{receipt.notice}</p>}
      <RegistrationBackups gameId={gameId} backups={receipt.backups} replacements={receipt.backups} />
    </>}
  </TodoFrame>
}

function receiptPictureFile({ char, spec, job }: MakerView): string {
  return {
    character: spec?.kind === 'character' && spec.parts === false ? '04-touch/base.png' : '06-parts/recompose.png',
    prop: `${char}.png`, item: `${char}.png`, wall: 'walls.png', tileset: 'tiles.png', material: 'tiles.png', map: 'map-preview.png'
  }[job.kind]
}

function ReceiptStage({ gameId, receipt }: { gameId: string; receipt: Exclude<Receipt, { kind: 'migration' }> }) {
  const box = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState([0, 0])
  useLayoutEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => setSpace([entry.contentRect.width, entry.contentRect.height]))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])
  const scaleFor = (width: number, height: number): number => {
    const fit = Math.min(space[0] / width, space[1] / height)
    return fit >= 1 ? Math.floor(fit) : fit
  }
  return <div className="todo-receipt-picture" ref={box}>
    {receipt.kind === 'asset' ? <ReceiptPicture key={receipt.picture} gameId={gameId} char={receipt.char} file={receipt.picture} scaleFor={scaleFor} />
      : receipt.sheet && <MotionReceiptPicture sheet={receipt.sheet} scale={scaleFor(receipt.sheet.frameWidth, receipt.sheet.frameHeight)} />}
  </div>
}

function ReceiptPicture({ gameId, char, file, scaleFor }: { gameId: string; char: string; file: string; scaleFor: (width: number, height: number) => number }) {
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void window.wb.makerImage(gameId, char, file).then(
      (src) => { if (alive) setImage(src) },
      () => { if (alive) setImage(null) }
    )
    return () => { alive = false }
  }, [gameId, char, file])
  const [size, setSize] = useState<{ src: string; width: number; height: number } | null>(null)
  const scale = size?.src === image ? scaleFor(size.width, size.height) : 0
  return image && <img src={image} alt="등록한 에셋 그림" style={{ width: (size?.width ?? 0) * scale, height: (size?.height ?? 0) * scale }}
    onLoad={({ currentTarget: img }) => setSize({ src: image, width: img.naturalWidth, height: img.naturalHeight })} />
}

function MotionReceiptPicture({ sheet, scale }: { sheet: SpriteSheet; scale: number }) {
  const bitmap = useSheetBitmap(sheet.image)
  return <FrameCanvas bitmap={bitmap} sheet={sheet} frame={Math.floor(sheet.frameCount / 2)} scale={scale} label="등록한 동작 그림" />
}

function Head({ item }: { item: TodoItem }) {
  return <ScreenHeader title={item.title} status={itemStatus(item)} />
}

/** A made asset's stage review: the 제작 screen's own Progress in its decision layout. */
function MakeDecision({ item, gameId, char, onDecided, onRequested, onOpen, onOpenMaterial, onOpenSettings, onRegistrationReceipt, onRegistrationMigrated }: { item: TodoItem; gameId: string; char: string; onDecided: () => void
  /** A pick, a confirm or 다시 요청 keeps this item on screen (G-103, W29): it leaves 내 차례, so the list's first review item would take its place.
   *  Its own key, not the one picked before, which may have left the list (T7 review P2-6). */
  onRegistrationReceipt: (view: MakerView, backups: MakerRegistrationBackup[], notice?: string) => void
  onRegistrationMigrated: (char: string) => void
  onRequested: (key: string) => void; onOpen: () => void; onOpenMaterial: (name: string) => void; onOpenSettings: () => void }) {
  const { view, error, reload } = useMakerView(gameId, char)
  const autoContinue = useAutoContinue()
  const pinItem = useCallback(() => onRequested(item.key), [onRequested, item.key])
  if (error) return <TodoFrame head={<Head item={item} />}><p role="alert">{error}</p></TodoFrame>
  if (view === undefined) return <TodoFrame head={<Head item={item} />}><p className="caption" role="status"><Spinner />불러오는 중…</p></TodoFrame>
  // An unreadable spec.json: the asset screen cannot open it either, so the reason and the file are all there is.
  if (view === null) return <TodoFrame head={<Head item={item} />}><p className="caption">파일이 깨져 이 에셋을 열 수 없습니다. 위 제목에 적힌 파일을 고치면 다시 열립니다.</p></TodoFrame>
  return <Progress gameId={gameId} view={view} layout="decision" onChanged={reload} onRequests={onOpen} onOpenAsset={onOpen} onOpenMaterial={onOpenMaterial} registered={false}
    onRegistrationReceipt={(backups, notice) => onRegistrationReceipt(view, backups, notice)}
    onRegistered={async (name, completion) => { if (completion === 'migration') onRegistrationMigrated(name) }}
    onDecided={onDecided} onRequested={pinItem} onPlacementPaint={pinItem} run={{ autoContinue, queued: item.queued ?? null, onOpenSettings, blocked: item.blockedReason ? itemStatus(item) : null }} />
}

/** An animation request's playback review (애니메이션 만들기's AnimationJobView), read on its own. */
function AnimationDecision({ item, gameId, asset, id, onPublished, onRetryStarted }: {
  item: TodoItem; gameId: string; asset: string; id: string
  onPublished: (asset: string, motion: string, sheet: SpriteSheet | null) => void; onRetryStarted: () => (id: string | null, frames?: number[]) => void
}) {
  const { data: job, error, reload: load } = useWorkbenchQuery<AnimationView>((wb) => wb.animationGet(gameId, asset, id), [asset, id],
    { gameId, scopes: ['maker', 'assets'] })
  if (!job) return <TodoFrame head={<Head item={item} />}>{error ? <p role="alert">{error}</p> : <p className="caption" role="status"><Spinner />불러오는 중…</p>}</TodoFrame>
  return <AnimationJobView gameId={gameId} asset={asset} job={job} decision={{ title: item.title, status: itemStatus(item), error }} onChanged={() => void load()}
    onPublished={(motion) => onPublished(asset, motion, job.sheet)} onRetryStarted={onRetryStarted} />
}

/**
 * An experiment attempt's decision (Todo-Experiment, Todo-Experiment-Logic): the experiment draws its own 화면 머리 and
 * side panel beside the list; while it loads or cannot be read, this frame holds the item's head.
 */
function ExperimentDecision({ item, gameId, experiment, attempt, onDecided, onLogic, onOpenSkill, onOpenSettings }: {
  item: TodoItem; gameId: string; experiment: string; attempt: string; onDecided: () => void
  onLogic: (scene: string) => void; onOpenSkill: (id: string) => void; onOpenSettings: () => void
}) {
  return <ExperimentSheet gameId={gameId} experimentId={experiment} attemptId={attempt} title={item.title} shell={(body) => <TodoFrame head={<Head item={item} />}>{body}</TodoFrame>}
    onDecided={onDecided} onLogic={onLogic} onOpenSkill={onOpenSkill} onOpenSettings={onOpenSettings} />
}
