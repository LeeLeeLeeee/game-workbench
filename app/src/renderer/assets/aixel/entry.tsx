import { aixelRequestProblem, type AixelLibraryLink } from '../../../shared/aixelScreen'
import './aixel-import.css'
import { useEffect, useRef, useState } from 'react'
import { aixelBundleLabel, type AixelNewVersion, type AixelNotices } from '../../../shared/aixelImport'
import type { MigrationMakerLock } from '../../../shared/migration'
import type { AixelOpenTarget } from '../../../shared/aixelOpen'
import { Button } from '../../ui'
import { paletteUseText } from '../../settings/AixelPaletteField'

/** An external export may arrive without a Workbench change event. */
function useOnChange(gameId: string, read: () => void, poll = false, enabled = true): void {
  useEffect(() => {
    if (!enabled) return
    read()
    const unsubscribe = window.wb.onChanged((event) => { if (event.gameId === gameId || event.gameId === null) read() })
    window.addEventListener('focus', read)
    const timer = poll ? window.setInterval(() => { if (document.hasFocus()) read() }, 5000) : undefined
    return () => {
      unsubscribe()
      window.removeEventListener('focus', read)
      window.clearInterval(timer)
    }
    // `read` is rebuilt each render; gameId decides what it reads
  }, [gameId, poll, enabled])
}

/** 「aixel에서 가져오기 · 새 묶음 1 · 새로 1」 (Main.src.html, Make.src.html). Counts only when a library is set. */
export function AixelImportButton({ notices, onOpen, primary }: { notices: AixelNotices | null; onOpen: () => void; primary?: boolean }) {
  const newer = notices?.newVersions.length
  const fresh = notices?.fresh
  const label = ['aixel에서 가져오기', newer ? `새 묶음 ${newer}` : '', fresh ? `새로 ${fresh}` : ''].filter(Boolean).join(' · ')
  return <Button variant={primary ? "primary" : undefined} onClick={onOpen}>{label}</Button>
}

export function useAixelNotices(gameId: string, enabled = true) {
  const [found, setFound] = useState<{ gameId: string; notices: AixelNotices | null } | null>(null)
  const latestRead = useRef(0)
  const read = async (dismissRecovery = false): Promise<void> => {
    const id = ++latestRead.current
    const notices = await window.wb.aixelNotices(gameId, dismissRecovery).catch(() => null)
    if (id === latestRead.current) setFound({ gameId, notices })
  }
  useOnChange(gameId, () => void read(), true, enabled)
  return { notices: enabled && found?.gameId === gameId ? found.notices : null, dismissRecovery: () => void read(true) }
}

export function AixelRecoveryNotice({ recovered = [], rolledBack = [], onDismiss }: {
  recovered?: AixelNotices['recovered']
  rolledBack?: AixelNotices['rolledBack']
  onDismiss?: () => void
}) {
  if (recovered.length === 0 && rolledBack.length === 0) return null
  return <div className="ai-recovered">
    <div className="ai-recovered-items" role="status">
      {recovered.map((r) => <span key={`done-${r.assetId}-${r.exportVersion}`}><b>「{r.displayName}」 · aixel {aixelBundleLabel(r.exportVersion)} 복구 완료</b></span>)}
      {rolledBack.map((r) => <span key={`undone-${r.assetId}`}><b>「{r.displayName}」 · 가져오기 되돌림</b>
        <span className="ai-sub"> · {r.exportVersion === null ? '게임에 없음' : `게임 ${aixelBundleLabel(r.exportVersion)} 유지`}</span></span>)}
    </div>
    {onDismiss && <Button onClick={onDismiss}>복구 소식 닫기</Button>}
  </div>
}

/**
 * 「aixel 팔레트 새 판 있음 · 게임 팔레트 갱신」 (palettes.md 6절): the game keeps its copy until a person presses the
 * button; the result names the registered assets that now have colours outside the palette.
 */
export function AixelPaletteNotice({ gameId, notice, onDone }: { gameId: string; notice: AixelNotices['palette']; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false)
  if (!notice) return null
  const update = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.aixelUsePalette(gameId, notice.paletteId)
      onDone(result.ok ? paletteUseText(result, true) : result.message)
    } catch (error) {
      onDone(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  return <div className="ah-notice" role="status">
    <p>aixel 팔레트 「{notice.name}」 새 판 있음 · 게임은 v{notice.version}, aixel은 v{notice.latest} (바뀐 색 {notice.changedColors}개)</p>
    <Button disabled={busy} onClick={() => void update()}>{busy ? '갱신하는 중…' : '게임 팔레트 갱신'}</Button>
  </div>
}

/** 「aixel 3번째 묶음 · 가져오기에서 보기」 (Editor.src.html). */
export function AixelNewVersionLink({ notice, onOpen }: { notice: AixelNewVersion | undefined; onOpen: (assetId: string) => void }) {
  if (!notice) return null
  return <button type="button" className="aixel-new-link" style={{ minHeight: 36 }} onClick={(event) => { event.stopPropagation(); onOpen(notice.assetId) }}>
    {notice.libraryLabel ?? 'aixel'} {aixelBundleLabel(notice.latestVersion)} · 가져오기에서 보기
  </button>
}

/** The migration lock of one make (`art/make/<name>/aixel-managed.json`), null without one, undefined while reading. */
export function useAixelLock(gameId: string, char: string): MigrationMakerLock | null | undefined {
  const [lock, setLock] = useState<MigrationMakerLock | null | undefined>(undefined)
  useOnChange(gameId, () => {
    window.wb.aixelManagedLock(gameId, char).then(setLock, () => setLock(null))
  }, true)
  return lock
}

const lockTime = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`
}

/** Why the make screen is locked (m3-lock-file.md 제작 화면에 보일 까닭). */
export const aixelLockReason = (lock: MigrationMakerLock): string =>
  'migratedAt' in lock ? `aixel에서 관리합니다(${lockTime(lock.migratedAt)} 이전). 고치려면 aixel 라이브러리에서 여세요.` : '일괄 이전 진행 중 · 이전 화면에서 이어서 진행하세요.'

/**
 * M36a 「aixel에서 열기」: aixel opens the target's screen (starting first when it is not running). What happened is
 * said under the button, over the page (nothing moves); a problem stays until the next press.
 */
export function AixelOpenButton({ gameId, target, label = 'aixel에서 열기', onNotManaged }: {
  gameId: string
  target: AixelOpenTarget
  label?: string
  /** The asset has no aixel ID: the caller goes where that is explained; without it the sentence shows here. */
  onNotManaged?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; problem: boolean } | null>(null)
  const choose = target.screen === 'new-prop' || target.screen === 'path'
  const [links, setLinks] = useState<AixelLibraryLink[]>([])
  const [selected, setSelected] = useState('')
  useOnChange(gameId, () => {
    void window.wb.aixelSettings(gameId).then(settings => setLinks(settings.links ?? []))
  }, false, choose)
  const link = choose ? links.find(row => row.path === selected) ?? links[0] : undefined
  const problem = link && aixelRequestProblem(link, links.length)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const open = async (): Promise<void> => {
    window.clearTimeout(timer.current)
    setBusy(true)
    setNote({ text: 'aixel을 여는 중…', problem: false })
    try {
      const result = await window.wb.aixelOpen(gameId, link ? { ...target, library: link.path } : target)
      if (result.status === 'not-managed' && onNotManaged) { setNote(null); onNotManaged(); return }
      const problem = result.status === 'problem' || result.status === 'not-managed'
      setNote({ text: result.message, problem })
      if (!problem) timer.current = window.setTimeout(() => setNote(null), 6000)
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : String(e), problem: true })
    } finally {
      setBusy(false)
    }
  }
  return <span className="aixel-open">
    {link && links.length > 1 && <select aria-label="요청을 받을 보관함" value={link.path} disabled={busy}
      onChange={event => { setSelected(event.target.value); setNote(null) }}>
      {links.map(row => <option key={row.path} value={row.path}>{row.label}</option>)}
    </select>}
    {problem && <span className="caption" role="status">{problem}</span>}
    <Button disabled={busy || !!problem} onClick={() => void open()}>{label}</Button>
    {note && <span className="aixel-open-note caption" role={note.problem ? 'alert' : 'status'}>{note.text}</span>}
  </span>
}
