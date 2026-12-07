import './aixel-import.css'
import { useEffect, useState } from 'react'
import type { AixelManagedLock, AixelNewVersion } from '../../../shared/aixelImport'
import { Button } from '../../ui'

/** Re-reads on every app change event (a new export, an import, a settings change). */
function useOnChange(gameId: string, read: () => void): void {
  useEffect(() => {
    read()
    return window.wb.onChanged((event) => { if (event.gameId === gameId || event.gameId === null) read() })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read is rebuilt each render; gameId decides what it reads
  }, [gameId])
}

/** 「aixel에서 가져오기 · 새 판 1 · 새로 1」 (Main.src.html, Make.src.html). Counts only when a library is set. */
export function AixelImportButton({ gameId, onOpen }: { gameId: string; onOpen: () => void }) {
  const [label, setLabel] = useState('aixel에서 가져오기')
  useOnChange(gameId, () => {
    window.wb.aixelLibrary(gameId).then((view) => {
      if (view.state !== 'ready') { setLabel('aixel에서 가져오기'); return }
      const newer = view.entries.filter((entry) => entry.status === 'newer').length
      const fresh = view.entries.filter((entry) => entry.status === 'new').length
      setLabel(['aixel에서 가져오기', newer ? `새 판 ${newer}` : '', fresh ? `새로 ${fresh}` : ''].filter(Boolean).join(' · '))
    }, () => setLabel('aixel에서 가져오기'))
  })
  return <Button onClick={onOpen}>{label}</Button>
}

/** Installed aixel assets with a higher export, keyed by registered folder name. */
export function useAixelNewVersions(gameId: string): Map<string, AixelNewVersion> {
  const [found, setFound] = useState<Map<string, AixelNewVersion>>(new Map())
  useOnChange(gameId, () => {
    window.wb.aixelNotices(gameId).then((notices) => setFound(new Map(notices.newVersions.map((entry) => [entry.asset, entry]))), () => setFound(new Map()))
  })
  return found
}

/** 「aixel 새 판 v3 · 가져오기에서 보기」 (Editor.src.html). */
export function AixelNewVersionLink({ notice, onOpen }: { notice: AixelNewVersion | undefined; onOpen: (assetId: string) => void }) {
  if (!notice) return null
  return <button type="button" className="aixel-new-link" onClick={(event) => { event.stopPropagation(); onOpen(notice.assetId) }}>
    aixel 새 판 v{notice.latestVersion} · 가져오기에서 보기
  </button>
}

/** The migration lock of one make (`art/make/<name>/aixel-managed.json`), null without one, undefined while reading. */
export function useAixelLock(gameId: string, char: string): AixelManagedLock | null | undefined {
  const [lock, setLock] = useState<AixelManagedLock | null | undefined>(undefined)
  useOnChange(gameId, () => {
    window.wb.aixelManagedLock(gameId, char).then(setLock, () => setLock(null))
  })
  return lock
}

const lockTime = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`
}

/** Why the make screen is locked (m3-lock-file.md 제작 화면에 보일 까닭). */
export const aixelLockReason = (lock: AixelManagedLock): string =>
  `aixel에서 관리합니다(${lockTime(lock.migratedAt)} 이전). 고치려면 aixel 라이브러리에서 여세요.`
