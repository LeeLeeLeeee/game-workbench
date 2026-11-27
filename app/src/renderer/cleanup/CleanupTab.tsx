import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { bridgeFolders, CLEANUP_GROUPS, formatBytes, localDay, type CleanupItem, type CleanupView } from '../../shared/cleanup'
type CleanupGroupId = (typeof CLEANUP_GROUPS)[number]['id']
import { errorText } from '../input'
import { Button, ScreenHeader, Spinner, useScreenHelp, ViewBar } from '../ui'
import './cleanup.css'

/** Changes that add or remove a listed folder: made assets, animation requests, registered assets. */
const SCOPES = new Set(['maker', 'assets', 'games'])

/** 왜 지워도 되나 in a word (Cleanup.dc.html: `확정한 단계의 지난 시도`); the whole reason is the cell's title. */
const shortReason = (reason: string): string => reason.split('. ')[0].replace(/(입니다)?\.?$/, '')

const total = (items: readonly CleanupItem[]): number => items.reduce((sum, item) => sum + item.bytes, 0)

function GroupBox({ label, items, picked, onPick }: { label: string; items: readonly CleanupItem[]; picked: ReadonlySet<string>; onPick: (ids: string[], on: boolean) => void }) {
  const box = useRef<HTMLInputElement>(null)
  const count = items.filter((item) => picked.has(item.id)).length
  useEffect(() => { if (box.current) box.current.indeterminate = count > 0 && count < items.length }, [count, items.length])
  return <input ref={box} type="checkbox" aria-label={`${label} 모두 고르기`} checked={items.length > 0 && count === items.length} disabled={items.length === 0}
    onChange={(e) => onPick(items.map((item) => item.id), e.target.checked)} />
}

/**
 * 정리 (2026-11-24 user): what the agents' work left and nothing reads again, by kind, with why. The user ticks what
 * goes and sends it to the macOS trash; requests and steps an agent works on are not listed.
 */
export function CleanupTab({ gameId }: { gameId: string }) {
  const [view, setView] = useState<CleanupView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  // Items seen before keep the user's choice across reloads; new ones start as suggested. Each one's suggestion when last
  // read: one that stops being suggested (its step is asked again, T7 review P2-1) is unticked.
  const seen = useRef<Map<string, boolean>>(new Map())
  // Aseprite jobs the user unticked (V4b re-review P2): the jobs shown together get a new id when one more finishes, and
  // stay unticked while they hold one of these, so a newly finished job never takes them to the trash.
  const declined = useRef<Set<string>>(new Set())
  const suggested = (item: CleanupItem): boolean => item.suggested && !bridgeFolders(item.id).some((job) => declined.current.has(job))

  const load = useCallback(async () => {
    try {
      const next = await window.wb.cleanupList(gameId)
      // What was seen before this read (the updater may run after seen.current below is replaced).
      const before = seen.current
      const keep = (item: CleanupItem, current: ReadonlySet<string>): boolean => {
        const was = before.get(item.id)
        if (was === undefined) return suggested(item)
        return current.has(item.id) && !(was && !item.suggested)
      }
      setPicked((current) => new Set(next.items.filter((item) => keep(item, current)).map((item) => item.id)))
      seen.current = new Map(next.items.map((item) => [item.id, item.suggested]))
      setView(next)
      setError(null)
    } catch (e) { setError(errorText(e)) }
  }, [gameId])

  useEffect(() => {
    void load()
    let timer: number | undefined
    const off = window.wb.onChanged((e) => {
      if ((e.gameId !== gameId && e.gameId !== null) || !SCOPES.has(e.scope)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void load(), 300)
    })
    return () => { window.clearTimeout(timer); off() }
  }, [gameId, load])

  const [kind, setKind] = useState<CleanupGroupId | null>(null)
  // Only what the kind shown lists counts and goes (V4b review P2): ticks in another kind stay ticked for when it is shown.
  const chosen = useMemo(() => view?.items.filter((item) => picked.has(item.id) && (kind === null || item.group === kind)) ?? [], [view, picked, kind])
  const pick = (ids: string[], on: boolean): void => {
    for (const job of ids.flatMap(bridgeFolders)) if (on) declined.current.delete(job); else declined.current.add(job)
    setPicked((current) => {
      const next = new Set(current)
      for (const id of ids) if (on) next.add(id); else next.delete(id)
      return next
    })
  }
  const trash = async (): Promise<void> => {
    setBusy(true)
    setNotice('')
    try {
      const r = await window.wb.cleanupTrash(gameId, chosen.map((item) => ({ id: item.id, group: item.group })))
      if (!r.ok) throw new Error(r.message)
      setNotice(`${r.trashed}개(${formatBytes(r.bytes)})를 휴지통으로 옮겼습니다.${r.skipped > 0 ? ` ${r.skipped}개는 그사이 목록에서 빠져 건너뛰었습니다.` : ''}`)
      setError(null)
    } catch (e) { setError(errorText(e)) } finally {
      setBusy(false)
      void load()
    }
  }

  const items = view?.items ?? []
  useScreenHelp(useMemo(() => ({ topic: 'help', items: [
    '정리는 에이전트 작업이 남긴 폴더 중 다시 쓰이지 않는 것입니다. 지우면 Mac 휴지통으로 가서 되살릴 수 있습니다. 에이전트가 작업 중인 것은 보이지 않습니다.',
    ...CLEANUP_GROUPS.map((group) => `${group.label}: ${group.note}`)
  ] }), []))
  const head = <ScreenHeader title="정리" meta={`에이전트 작업이 남긴 폴더 중 다시 쓰이지 않는 것 · ${items.length}개`}
    status={{ word: `${chosen.length}개 고름`, rest: formatBytes(total(chosen)), live: true }}
    primary={<Button variant="primary" disabled={busy || chosen.length === 0} title={busy ? '옮기는 중입니다' : chosen.length === 0 ? '지울 것을 고르세요' : undefined}
      onClick={() => void trash()}>{busy ? '옮기는 중…' : '고른 것 휴지통으로'}</Button>} />
  if (view === null && error === null) return <div className="review-screen" role="region" aria-label="정리">{head}
    <p className="caption cleanup-loading" role="status"><Spinner />작업 파일을 살펴보는 중…</p></div>

  // Cleanup.dc.html (V4): the kinds are the 목록 칸; the 보기 줄 ticks the kind shown; each folder is one 32px row with
  // why it can go. A kind's own sentence is in "?".
  const groups = CLEANUP_GROUPS.map((group) => ({ ...group, rows: items.filter((item) => item.group === group.id) }))
  const shown = groups.filter((group) => (kind === null || group.id === kind) && group.rows.length > 0)
  const shownRows = shown.flatMap((group) => group.rows)
  const single = kind !== null ? groups.find((group) => group.id === kind) ?? null : shown.length === 1 ? shown[0] : null
  // 전체's box takes only what nothing reads again (G-082), also when one kind is left (T7 review P2-1): a step still
  // checked is ticked in its own kind.
  const bulk = kind === null ? shownRows.filter((item) => item.suggested) : single?.rows ?? []
  const bulkLabel = kind === null ? '다시 쓰이지 않는 것' : single?.label ?? ''
  const list = <nav aria-label="종류" className="workspace-list cleanup-kinds">
    <button type="button" className="todo-row" aria-current={kind === null ? 'true' : undefined} onClick={() => setKind(null)}>
      <span className="todo-row-title">전체</span><span className="todo-row-task">{items.length}</span></button>
    {groups.map((group) => <button key={group.id} type="button" className="todo-row" aria-current={kind === group.id ? 'true' : undefined} onClick={() => setKind(group.id)}>
      <span className="todo-row-title">{group.label}</span><span className="todo-row-task">{group.rows.length}</span></button>)}
  </nav>
  const viewBar = <>
    <label className="cleanup-check">
      <GroupBox label={bulkLabel} items={bulk} picked={picked} onPick={pick} />
      <b>{bulkLabel}</b>
    </label>
    <span className="caption">{(single?.rows ?? shownRows).length}개 · {formatBytes(total(single?.rows ?? shownRows))}</span>
    <span className="view-gap" />
    {notice && <span role="status" className="caption">{notice}</span>}
    <span className="caption">지우면 Mac 휴지통으로</span>
  </>
  const rowsOf = (rows: readonly CleanupItem[]) => rows.map((item) => <div key={item.id} className="cleanup-row">
    <input type="checkbox" aria-label={item.title} checked={picked.has(item.id)} onChange={(e) => pick([item.id], e.target.checked)} />
    <span className="cleanup-title" title={item.title}>{item.title}</span>
    <span className="caption cleanup-why" title={item.reason}>{shortReason(item.reason)}</span>
    <span className="caption cleanup-num">{formatBytes(item.bytes)}</span>
    <span className="caption cleanup-num">{item.files}개</span>
    <span className="caption cleanup-num">{item.at ? localDay(item.at) : ''}</span>
    <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, item.reveal)}>위치 보기</Button>
  </div>)
  const stage = <div className="cleanup-table">
    {error && <p role="alert" className="sk-problem">{error}</p>}
    {view !== null && shownRows.length === 0 ? <p className="cleanup-empty">정리할 것 없음</p> : <>
      <div className="cleanup-row cleanup-row-head" aria-hidden="true"><span /><span>폴더</span><span>왜 지워도 되나</span><span>크기</span><span>파일</span><span>옮긴 날</span><span /></div>
      <div className="cleanup-rows">
        {shown.map((group) => <section key={group.id} aria-label={group.label}>
          {!single && <div className="cleanup-subhead"><label className="cleanup-check"><GroupBox label={group.label} items={group.rows} picked={picked} onPick={pick} /><b>{group.label}</b></label>
            <span className="caption">{group.rows.length}개 · {formatBytes(total(group.rows))}</span></div>}
          {rowsOf(group.rows)}
        </section>)}
      </div>
    </>}
  </div>
  return <div className="review-screen" role="region" aria-label="정리">
    {head}
    <div className="workspace">
      {list}
      <main className="workspace-stage" aria-label="정리 목록">
        <ViewBar>{viewBar}</ViewBar>
        <div className="stage-area cleanup-stage">{stage}</div>
      </main>
    </div>
  </div>
}
