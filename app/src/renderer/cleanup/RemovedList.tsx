import { useCallback, useEffect, useState } from 'react'
import { REMOVAL_KIND_LABELS, type RemovedAsset, type RemovedAssets } from '../../shared/assetRemoval'
import { localDay } from '../../shared/cleanup'
import { SheetThumb } from '../assets/removal/AssetRemoval'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import { useNewest } from '../wb/useNewest'

export function useRemovedAssets(gameId: string) {
  const [view, setView] = useState<RemovedAssets | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useNewest()
  const load = useCallback(() => {
    const newest = started()
    return window.wb.removedAssets(gameId).then((next) => { if (newest()) { setView(next); setError(null) } }, (e: unknown) => { if (newest()) setError(errorText(e)) })
  }, [gameId, started])
  useEffect(() => {
    void load()
    return window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'assets') void load() })
  }, [gameId, load])
  return { view, error, load, count: (view?.items.length ?? 0) + (view?.unread.length ?? 0) }
}

/** 게임에서 뺀 것 (W184): each goes back whole. Nothing here deletes one for good. */
export function RemovedList({ gameId, removed: { view, error, load } }: { gameId: string; removed: ReturnType<typeof useRemovedAssets> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; problem: boolean } | null>(null)
  const restore = async ({ id, title }: RemovedAsset): Promise<void> => {
    setBusy(id)
    try {
      const result = await window.wb.assetRestore(gameId, id)
      setNotice(result.ok ? { text: `「${title}」 되살림`, problem: false } : { text: result.message, problem: true })
      await load()
    } catch (e) { setNotice({ text: errorText(e), problem: true }) } finally { setBusy(null) }
  }
  return <div className="removed-stage">
    {error && <p role="alert" className="sk-problem">{error}</p>}
    {notice && <p role={notice.problem ? 'alert' : 'status'} className={notice.problem ? 'sk-problem' : 'caption'}>{notice.text}</p>}
    {view?.items.length === 0 && view.unread.length === 0 && <p className="cleanup-empty">게임에서 뺀 것 없음</p>}
    <div className="removed-cards">
      {view?.items.map((item) => <article key={item.id} className="removed-card" aria-label={item.title}>
        <SheetThumb sheet={item.thumb} />
        <b className="cleanup-title" title={item.title}>{item.title}</b>
        <span className="caption">{REMOVAL_KIND_LABELS[item.kind]} · {localDay(item.at)}에 뺌</span>
        {item.skills.length > 0 && <span className="caption">함께 뺀 스킬: {item.skills.join(' · ')}</span>}
        {item.problem && <span className="caption removed-problem">{item.problem}</span>}
        <span className="removed-actions">
          <Button disabled={busy !== null || item.problem !== undefined} title={item.problem} icon={busy === item.id ? <Spinner /> : undefined} onClick={() => void restore(item)}>되살리기</Button>
          <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, `.workbench/removed-assets/${item.id}`)}>위치 보기</Button>
        </span>
      </article>)}
      {view?.unread.map((path) => <article key={path} className="removed-card">
        <span className="caption removed-problem">보관 기록을 읽지 못했습니다. 파일은 그대로 두었습니다.</span>
        <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, path)}>위치 보기</Button>
      </article>)}
    </div>
  </div>
}
