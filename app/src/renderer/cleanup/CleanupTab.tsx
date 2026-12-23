import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CLEANUP_GROUPS, formatBytes, localDay, type CleanupItem, type CleanupView } from '../../shared/cleanup'
type CleanupGroupId = (typeof CLEANUP_GROUPS)[number]['id']
import { errorText } from '../input'
import { Button, ScreenHeader, Spinner, useScreenHelp, ViewBar } from '../ui'
import { useNewest } from '../wb/useNewest'
import { RemovedList, useRemovedAssets } from './RemovedList'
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
  const [confirming, setConfirming] = useState(false)
  // Keep explicit picks across reloads. Clear picks when a step is asked again and its old attempt stops being suggested.
  const seen = useRef<Map<string, boolean>>(new Map())

  const started = useNewest()
  const load = useCallback(async () => {
    const newest = started()
    try {
      const next = await window.wb.cleanupList(gameId)
      if (!newest()) return
      // What was seen before this read (the updater may run after seen.current below is replaced).
      const before = seen.current
      setPicked((current) => new Set(next.items
        .filter((item) => current.has(item.id) && !(before.get(item.id) && !item.suggested))
        .map((item) => item.id)))
      seen.current = new Map(next.items.map((item) => [item.id, item.suggested]))
      setView(next)
      setError(null)
    } catch (e) { if (newest()) setError(errorText(e)) }
  }, [gameId, started])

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

  const removed = useRemovedAssets(gameId)
  const [kind, setKind] = useState<CleanupGroupId | 'removed' | null>(null)
  const chooseKind = (group: CleanupGroupId | 'removed' | null): void => {
    setConfirming(false)
    setKind(group)
  }
  // Only what the kind shown lists counts and goes (V4b review P2): ticks in another kind stay ticked for when it is shown.
  const chosen = useMemo(() => view?.items.filter((item) => picked.has(item.id) && (kind === null || item.group === kind)) ?? [], [view, picked, kind])
  const pick = (ids: string[], on: boolean): void => {
    setConfirming(false)
    setPicked((current) => {
      const next = new Set(current)
      for (const id of ids) if (on) next.add(id); else next.delete(id)
      return next
    })
  }
  const trash = async (): Promise<void> => {
    setConfirming(false)
    setBusy(true)
    setNotice('')
    try {
      const r = await window.wb.cleanupTrash(gameId, chosen.map((item) => ({ id: item.id, group: item.group })))
      if (!r.ok) throw new Error(r.message)
      setNotice(`휴지통으로 옮김 ${r.trashed}개 · ${formatBytes(r.bytes)}${r.skipped > 0 ? ` · 건너뜀 ${r.skipped}개` : ''}`)
      setError(null)
    } catch (e) { setError(errorText(e)) } finally {
      setBusy(false)
      void load()
    }
  }

  const items = view?.items ?? []
  useScreenHelp(useMemo(() => ({ topic: 'help', items: [
    '고른 작업 폴더는 Mac 휴지통에서 되살릴 수 있습니다.',
    ...CLEANUP_GROUPS.map((group) => `${group.label}: ${group.note}`),
    '게임에서 뺀 것: 게임에서 뺀 에셋을 넣어 둔 곳입니다. 「되살리기」를 누르면 설정과 고친 것까지 그대로 돌아옵니다.'
  ] }), []))
  const chosenSize = formatBytes(total(chosen))
  const head = <ScreenHeader title="정리" meta={`정리할 작업 폴더 · ${items.length}개`}
    status={{ word: `${chosen.length}개 고름`, rest: chosenSize, live: true }}
    primary={confirming && chosen.length > 0 ? <div className="cleanup-confirm">
      <span>고른 폴더 {chosen.length}개를 휴지통으로 옮깁니다.</span>
      <Button onClick={() => void trash()}>휴지통으로 옮기기</Button>
      <Button variant="text" onClick={() => setConfirming(false)}>취소</Button>
    </div> : <Button variant="primary" disabled={busy || chosen.length === 0} title={busy ? '옮기는 중입니다' : chosen.length === 0 ? '지울 것을 고르세요' : undefined}
      onClick={() => setConfirming(true)}>{busy ? '옮기는 중…' : '고른 것 휴지통으로'}</Button>} />
  if (view === null && error === null) return <div className="review-screen" role="region" aria-label="정리">{head}
    <p className="caption cleanup-loading" role="status"><Spinner />작업 폴더 읽는 중…</p></div>

  // Cleanup.dc.html (V4): the kinds are the 목록 칸; the 보기 줄 ticks the kind shown; each folder is one 32px row with
  // why it can go. A kind's own sentence is in "?".
  const groups = CLEANUP_GROUPS.map((group) => ({ ...group, rows: items.filter((item) => item.group === group.id) }))
  const shown = groups.filter((group) => (kind === null || group.id === kind) && group.rows.length > 0)
  const shownRows = shown.flatMap((group) => group.rows)
  const single = kind !== null ? groups.find((group) => group.id === kind) ?? null : shown.length === 1 ? shown[0] : null
  const suggested = shownRows.filter((item) => item.suggested)
  const list = <nav aria-label="종류" className="workspace-list cleanup-kinds">
    <button type="button" className="todo-row" aria-current={kind === null ? 'true' : undefined} onClick={() => chooseKind(null)}>
      <span className="todo-row-title">전체</span><span className="todo-row-task">{items.length}</span></button>
    {groups.map((group) => <button key={group.id} type="button" className="todo-row" aria-current={kind === group.id ? 'true' : undefined} onClick={() => chooseKind(group.id)}>
      <span className="todo-row-title">{group.label}</span><span className="todo-row-task">{group.rows.length}</span></button>)}
    <button type="button" className="todo-row" aria-current={kind === 'removed' ? 'true' : undefined} onClick={() => chooseKind('removed')}>
      <span className="todo-row-title">게임에서 뺀 것</span><span className="todo-row-task">{removed.count}</span></button>
  </nav>
  const viewBar = <>
    <Button disabled={suggested.length === 0} onClick={() => pick(suggested.map((item) => item.id), true)}>쓰지 않는 것 {suggested.length}개 고르기</Button>
    {kind !== null && single && <label className="cleanup-check">
      <GroupBox label={single.label} items={single.rows} picked={picked} onPick={pick} />
      <b>{single.label}</b>
    </label>}
    <span className="caption">{(single?.rows ?? shownRows).length}개 · {formatBytes(total(single?.rows ?? shownRows))}</span>
    <span className="view-gap" />
    {notice && <span role="status" className="caption">{notice}</span>}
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
    {view !== null && shownRows.length === 0 ? <p className="cleanup-empty">정리할 작업 폴더 없음</p> : <>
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
  if (kind === 'removed') return <div className="review-screen" role="region" aria-label="정리">
    <ScreenHeader title="정리" meta={`게임에서 뺀 것 · ${removed.count}개`} />
    <div className="workspace">{list}<main className="workspace-stage" aria-label="게임에서 뺀 것"><RemovedList gameId={gameId} removed={removed} /></main></div>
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
