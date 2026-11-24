import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CLEANUP_GROUPS, formatBytes, type CleanupItem, type CleanupView } from '../../shared/cleanup'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import './cleanup.css'

/** Changes that add or remove a listed folder: made assets, animation requests, registered assets. */
const SCOPES = new Set(['maker', 'assets', 'games'])

const total = (items: readonly CleanupItem[]): number => items.reduce((sum, item) => sum + item.bytes, 0)

function GroupBox({ label, items, picked, onPick }: { label: string; items: readonly CleanupItem[]; picked: ReadonlySet<string>; onPick: (ids: string[], on: boolean) => void }) {
  const box = useRef<HTMLInputElement>(null)
  const count = items.filter((item) => picked.has(item.id)).length
  useEffect(() => { if (box.current) box.current.indeterminate = count > 0 && count < items.length }, [count, items.length])
  return <input ref={box} type="checkbox" aria-label={`${label} 모두 고르기`} checked={count === items.length}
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
  // Items seen before keep the user's choice across reloads; new ones start as suggested.
  const seen = useRef<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const next = await window.wb.cleanupList(gameId)
      setPicked((current) => new Set(next.items.filter((item) => seen.current.has(item.id) ? current.has(item.id) : item.suggested).map((item) => item.id)))
      seen.current = new Set(next.items.map((item) => item.id))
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

  const chosen = useMemo(() => view?.items.filter((item) => picked.has(item.id)) ?? [], [view, picked])
  const pick = (ids: string[], on: boolean): void => setPicked((current) => {
    const next = new Set(current)
    for (const id of ids) if (on) next.add(id); else next.delete(id)
    return next
  })
  const trash = async (): Promise<void> => {
    setBusy(true)
    setNotice('')
    try {
      const r = await window.wb.cleanupTrash(gameId, chosen.map((item) => item.id))
      if (!r.ok) throw new Error(r.message)
      setNotice(`${r.trashed}개(${formatBytes(r.bytes)})를 휴지통으로 옮겼습니다.${r.skipped > 0 ? ` ${r.skipped}개는 그사이 목록에서 빠져 건너뛰었습니다.` : ''}`)
      setError(null)
    } catch (e) { setError(errorText(e)) } finally {
      setBusy(false)
      void load()
    }
  }

  if (view === null && error === null) return <main className="cleanup placeholder" role="status"><Spinner />작업 파일을 살펴보는 중…</main>
  const items = view?.items ?? []

  return <main className="cleanup" aria-label="정리">
    <header className="cleanup-head">
      <div className="cleanup-intro">
        <h1 className="h-page">정리</h1>
        <p className="caption">에이전트 작업이 남긴 폴더 중 다시 쓰이지 않는 것입니다. 지우면 Mac 휴지통으로 가서 되살릴 수 있습니다. 에이전트가 작업 중인 것은 보이지 않습니다.</p>
      </div>
      <div className="cleanup-action">
        <span className="caption">{chosen.length}개 고름 · {formatBytes(total(chosen))}</span>
        <Button variant="primary" disabled={busy || chosen.length === 0} disabledReason={busy ? '옮기는 중입니다' : '지울 것을 고르세요'}
          onClick={() => void trash()}>{busy ? '옮기는 중…' : '고른 것 휴지통으로'}</Button>
      </div>
    </header>
    {notice && <p role="status" className="caption">{notice}</p>}
    {error && <p role="alert" className="cleanup-error">{error}</p>}
    {view !== null && items.length === 0 && <p className="cleanup-empty">정리할 것이 없습니다.</p>}
    {CLEANUP_GROUPS.map((group) => {
      const rows = items.filter((item) => item.group === group.id)
      if (rows.length === 0) return null
      return <section key={group.id} className="cleanup-group card" aria-label={group.label}>
        <header className="cleanup-group-head">
          <label className="cleanup-check">
            <GroupBox label={group.label} items={rows} picked={picked} onPick={pick} />
            <span className="h-section">{group.label}</span>
          </label>
          <span className="caption">{rows.length}개 · {formatBytes(total(rows))}</span>
        </header>
        <p className="caption cleanup-note">{group.note}</p>
        <ul className="cleanup-rows">
          {rows.map((item) => <li key={item.id} className="cleanup-row">
            <label className="cleanup-check">
              <input type="checkbox" checked={picked.has(item.id)} onChange={(e) => pick([item.id], e.target.checked)} />
              <span className="cleanup-text">
                <span className="cleanup-title">{item.title}</span>
                <span className="caption">{item.reason}</span>
              </span>
            </label>
            <span className="cleanup-size caption">{formatBytes(item.bytes)} · 파일 {item.files}개{item.at ? ` · ${item.at.slice(0, 10)}` : ''}</span>
            <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, item.reveal)}>위치 보기</Button>
          </li>)}
        </ul>
      </section>
    })}
  </main>
}
