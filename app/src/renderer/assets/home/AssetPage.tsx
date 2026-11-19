import { useCallback, useEffect, useState } from 'react'
import { useAssetOverview } from './AssetsHome'
import { kindOf } from '../../../shared/maker/kinds'
import type { MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon, Spinner } from '../../ui'
import { useAutoContinue } from '../../ui/useAutoContinue'
import { MakerActions } from '../maker/MakerActions'
import { Progress } from '../maker/Progress'
import { screenOf } from '../maker/kindScreens'
import { makerStages } from '../../../shared/maker/stages'
import { DetailSettings } from './DetailSettings'
import '../maker/maker.css'
import './home.css'

/** A made asset read again whenever art/make changes (the agent writing status.json); undefined while loading. */
export function useMakerView(gameId: string, char: string): { view: MakerView | null | undefined; error: string | null; reload: () => Promise<void> } {
  const [view, setView] = useState<MakerView | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  /** Reads overlap when files change quickly: only the latest one is shown, never an older one arriving late. */
  const [reads] = useState({ latest: 0 })
  const reload = useCallback(async () => {
    const mine = ++reads.latest
    try {
      const next = await window.wb.makerGet(gameId, char)
      if (mine !== reads.latest) return
      setView(next)
      setError(null)
    } catch (e) {
      if (mine === reads.latest) setError(errorText(e))
    }
  }, [gameId, char, reads])
  useEffect(() => {
    void reload()
    return window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'maker') void reload() })
  }, [gameId, reload])
  return { view, error, reload }
}

/**
 * 에셋 한 장 (AssetRunning.dc.html): the stages with where they are, 지금 상태 with the agent's run, and the result as far
 * as it goes. A stage waiting for me is decided here with the same screen as 할 일 (Progress).
 */
export function AssetPage({ gameId, char, notice, onBack, onEdit, onRegistered, onDeleted, onOpenSettings }: {
  gameId: string; char: string; notice: string | null; onBack: () => void; onEdit: () => void; onRegistered: (name: string) => void; onDeleted: () => void
  /** Opens 설정, beside a failed start's reason. */
  onOpenSettings?: () => void
}) {
  const { view, error, reload } = useMakerView(gameId, char)
  const autoContinue = useAutoContinue()
  // The list's own row: 대기 and its place, and whether an asset of this name is in the game.
  const { overview } = useAssetOverview(gameId)
  const row = overview?.makes.find((r) => r.char === char) ?? null
  // In the game by this make: no longer listed as made (a same-name asset from elsewhere keeps 게임에 넣기 to retry).
  const registered = overview !== null && row === null && overview.registered.some((r) => r.name === char)

  const back = <Button variant="text" icon={<Icon name="chevronLeft" />} className="ah-back" onClick={onBack}>에셋</Button>
  if (error) return <main className="asset-page">{back}<p role="alert">{error}</p></main>
  if (view === undefined) return <main className="asset-page placeholder" role="status"><Spinner />불러오는 중…</main>
  if (view === null) return <main className="asset-page">{back}<p className="caption">이 에셋의 기준(spec.json)을 읽을 수 없습니다. 파일을 고치면 다시 열 수 있습니다.</p></main>
  const screen = screenOf(kindOf(view.spec))
  // 자세히 정하기 stays open to change until the design (the first stage) is confirmed.
  const beforeDesign = makerStages(view.job, new Date().toISOString())[0]?.state !== 'done'
  return <main className="asset-page" aria-label="에셋 한 장">
    <header className="ap-head">
      <div>
        {back}
        <h1>{view.displayName ?? view.char}</h1>
        <p className="caption">{screen.label} · {screen.summary(view)}</p>
      </div>
      <div className="ap-actions">
        {row?.inGame && <Button onClick={() => onRegistered(char)}>게임에 들어간 같은 이름의 에셋 보기</Button>}
        <MakerActions gameId={gameId} view={view} beforeAction={() => Promise.resolve()} onRenamed={reload} onDeleted={onDeleted} />
      </div>
    </header>
    {notice && <p role="status" className="caption ap-notice">{notice}</p>}
    <div className="ap-body">
      <Progress gameId={gameId} view={view} layout="page" onChanged={() => void reload()} onRequests={onEdit} registered={registered}
        onRegistered={async (name) => onRegistered(name)} autoContinue={autoContinue} queued={row?.queued ?? null} onOpenSettings={onOpenSettings} />
      {beforeDesign && <DetailSettings gameId={gameId} view={view} onSaved={reload} onPrepare={null} />}
    </div>
  </main>
}
