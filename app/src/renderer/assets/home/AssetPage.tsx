import { useCallback, useEffect, useState } from 'react'
import { useAssetOverview } from './AssetsHome'
import { kindOf, type ReadyAssetKind } from '../../../shared/maker/kinds'
import type { MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, ScreenHeader, Spinner, type MoreItem } from '../../ui'
import { useAutoContinue } from '../../ui/useAutoContinue'
import { useMakerActions } from '../maker/MakerActions'
import { Progress, type AssetFrame } from '../maker/Progress'
import { RoomEditor, type RoomAssetRequest } from '../maker/RoomEditor'
import { screenOf } from '../maker/kindScreens'
import { makerStages } from '../../../shared/maker/stages'
import { DetailSettings } from './DetailSettings'
import { aixelLockReason, useAixelLock, useAixelNotices } from '../aixel/entry'
import '../maker/maker.css'
import './home.css'

/** A made asset read again whenever art/make changes (the agent writing status.json); undefined while loading. */
export function useMakerView(gameId: string, char: string): { view: MakerView | null | undefined; error: string | null; reload: () => Promise<void> } {
  const [view, setView] = useState<MakerView | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [reads] = useState({ sequence: 0, latest: null as Promise<void> | null })
  const reload = useCallback(() => {
    const mine = ++reads.sequence
    const read = async () => {
      try {
        const next = await window.wb.makerGet(gameId, char)
        if (mine !== reads.sequence) return
        setView(next)
        setError(null)
      } catch (e) {
        if (mine === reads.sequence) setError(errorText(e))
      }
    }
    const request = read()
    reads.latest = request
    // A watcher can supersede this read. Wait for the read that supplies the screen.
    return request.then(async () => {
      let latest = request
      while (reads.latest !== null && latest !== reads.latest) {
        latest = reads.latest
        await latest
      }
    })
  }, [gameId, char, reads])
  useEffect(() => {
    void reload()
    const unsubscribe = window.wb.onChanged((event) => { if (event.gameId === gameId && (event.scope === 'maker' || event.scope === 'assets')) void reload() })
    window.addEventListener('focus', reload)
    return () => {
      unsubscribe()
      window.removeEventListener('focus', reload)
    }
  }, [gameId, reload])
  return { view, error, reload }
}

/**
 * 에셋 한 장 (Make-Progress, Make-Confirm, Make-Done .dc.html): the same review screen as 할 일 (Progress), without the
 * list, with 에셋 관리 in its 화면 머리 and 자세히 정하기 in its side panel.
 */
export function AssetPage({ gameId, char, notice, onBack, backLabel = '에셋', initialRoomTool, onEdit, onRegistered, onDeleted, onNewAssetName, onNewRoomAsset, onOpenMaterial, onOpenSettings, onAixelImport }: {
  gameId: string; char: string; notice: string | null; onBack: () => void; onEdit: () => void; onRegistered: (name: string, completion?: 'migration') => void; onDeleted: () => void
  onNewAssetName: (kind: ReadyAssetKind) => void
  onNewRoomAsset: (request: RoomAssetRequest) => void
  backLabel?: string
  initialRoomTool?: RoomAssetRequest['tool']
  onOpenMaterial: (name: string, registered?: boolean) => void
  /** Opens 설정, beside a failed start's reason. */
  onOpenSettings?: () => void
  /** aixel에서 가져오기, opened at this asset when it came from aixel. */
  onAixelImport?: (assetId: string | null, title: string) => void
}) {
  const { view, error, reload } = useMakerView(gameId, char)
  const lock = useAixelLock(gameId, char)
  const owner = lock && 'assetId' in lock ? lock : null
  const aixelNew = useAixelNotices(gameId, Boolean(lock)).notices?.newVersions.find((entry) => entry.assetId === owner?.assetId)
  const [room, setRoom] = useState<string | null>(null)
  const needsPlacementRecovery = view?.registration?.nextAction === 'recover-room-placement' ||
    view?.job.steps.some((step) => !!step.placementRecovery)
  const needsRegistrationReview = view?.registration?.nextAction === 'find-registration' || view?.registration?.nextAction === 'new-asset-name'
  const openInRoom = !!view && !needsPlacementRecovery && !needsRegistrationReview && (!!view.changedRoomMaterials?.length || view.registration?.nextAction === 'review-room-passage' ||
    (view.job.kind === 'map' && (initialRoomTool || view.registration?.state === 'migrate' ||
      (view.job.steps.length === 1 && view.job.steps[0].id === '05-map'))))
  useEffect(() => {
    if (openInRoom) setRoom(char)
  }, [char, openInRoom])
  const head = (title: string) => <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title} />
  // Migrated to aixel (m3-lock-file.md): the lock is known before anything else shows, so a leftover registration record
  // (link-check) never offers to register again; the make is read-only here and the reason is said in words.
  if (lock === undefined) return <div className="review-screen" role="region" aria-label="에셋 한 장">{head(char)}<p className="caption ap-message" role="status"><Spinner />불러오는 중…</p></div>
  if (lock) {
    const registeredName = 'registeredDir' in lock ? lock.registeredDir.split('/').at(-1) ?? lock.name : null
    return <div className="review-screen" role="region" aria-label="에셋 한 장">
      <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={view?.displayName ?? char} status={{ word: 'migratedAt' in lock ? 'aixel에서 관리' : '일괄 이전', rest: aixelLockReason(lock) }}
        actions={owner && onAixelImport && <Button onClick={() => onAixelImport(owner.assetId, view?.displayName ?? char)}>aixel에서 가져오기</Button>}
        primary={registeredName && <Button variant="primary" onClick={() => onOpenMaterial(registeredName, true)}>게임에 들어간 에셋 보기</Button>} />
      <div className="ap-message ap-locked">
        {owner && <p className="caption">aixel ID <code>{owner.assetId}</code></p>}
        {owner && <p>그림을 고치려면 aixel에서 손질한 뒤 「게임에 보내기」를 누르고, 이 게임에서 「aixel에서 가져오기」로 새 판을 받으세요.</p>}
        <p className="caption ap-aixel-version" role="status">{aixelNew ? `aixel에 새 판이 있습니다 (v${aixelNew.latestVersion}).` : ''}</p>
      </div>
    </div>
  }
  if (error) return <div className="review-screen" role="region" aria-label="에셋 한 장">{head(char)}<p role="alert" className="ap-message">{error}</p></div>
  if (view === undefined) return <div className="review-screen" role="region" aria-label="에셋 한 장">{head(char)}<p className="caption ap-message" role="status"><Spinner />불러오는 중…</p></div>
  if (view === null) return <div className="review-screen" role="region" aria-label="에셋 한 장">{head(char)}<p className="caption ap-message">이 에셋의 설정 파일(spec.json)을 읽을 수 없습니다. 에셋 폴더에서 설정을 확인하세요.</p></div>
  if (view.job.kind !== 'map') {
    const title = view.displayName ?? char
    return <div className="review-screen" role="region" aria-label="에셋 한 장">
      <ScreenHeader back={{ label: backLabel, onClick: onBack }} title={title}
        status={{ word: '제작 기록', rest: '이어서 만들려면 먼저 aixel로 이전하세요.' }}
        actions={onAixelImport && <Button onClick={() => onAixelImport(null, title)}>aixel에서 가져오기</Button>} />
      <div className="ap-message ap-locked">
        <p>에셋 목록의 「aixel 일괄 이전」에서 이 작업을 옮기세요. 새 그림과 동작도 aixel에서 만듭니다.</p>
        <p className="caption">기존 제작 파일은 <code>art/make/{char}</code>에 있습니다.</p>
      </div>
    </div>
  }
  if (!needsPlacementRecovery && !needsRegistrationReview && (openInRoom || room === char)) {
    return <RoomEditor key={char} gameId={gameId} name={char} title={view.displayName ?? char} onBack={onBack} backLabel={backLabel} initialTool={initialRoomTool} onNewRoomAsset={onNewRoomAsset}
      onOpenMaterial={onOpenMaterial} onRoomCreated={onOpenMaterial} />
  }
  return <MadeAsset gameId={gameId} view={view} reload={reload} notice={notice} onBack={onBack} backLabel={backLabel} onEdit={onEdit} onRegistered={onRegistered} onDeleted={onDeleted} onNewAssetName={onNewAssetName} onOpenMaterial={onOpenMaterial} onOpenSettings={onOpenSettings} />
}

function MadeAsset({ gameId, view, reload, notice, onBack, backLabel, onEdit, onRegistered, onDeleted, onNewAssetName, onOpenMaterial, onOpenSettings }: {
  gameId: string; view: MakerView; reload: () => Promise<void>; notice: string | null; onBack: () => void; backLabel: string; onEdit: () => void
  onRegistered: (name: string, completion?: 'migration') => void; onDeleted: () => void; onNewAssetName: (kind: ReadyAssetKind) => void; onOpenMaterial: (name: string, registered?: boolean) => void; onOpenSettings?: () => void
}) {
  const char = view.char
  const autoContinue = useAutoContinue()
  /** 뼈대 고치기: counts up to open 자세히 정하기 at the skeleton editor. */
  const [skeletonOpen, setSkeletonOpen] = useState(0)
  // The list's own row: 대기 and its place, and whether an asset of this name is in the game.
  const { overview } = useAssetOverview(gameId)
  const row = overview?.makes.find((r) => r.char === char) ?? null
  // In the game by this make: no longer listed as made (a same-name asset from elsewhere keeps 게임에 넣기 to retry).
  const registered = overview !== null && row === null && overview.registered.some((r) => r.name === char)
  const manage = useMakerActions({ gameId, view, beforeAction: () => Promise.resolve(), onRenamed: reload, onDeleted })
  const screen = screenOf(kindOf(view.spec))
  // 자세히 정하기 stays open to change until the design (the first stage) is confirmed; a character's stays after it for
  // 뼈대 고치기 (2026-11-22: its skeleton editor changes the skeleton and starts again from the design).
  const beforeDesign = makerStages(view.job, new Date().toISOString())[0]?.state !== 'done' || kindOf(view.spec) === 'character'
  const editable = view.job.sent && !view.job.started && !view.stale && !view.locked && view.fileProblem === null
  // 에셋 관리 (Make-*.dc.html): the management buttons in one menu; Aseprite로 열기 stays out.
  const more: MoreItem[] = [
    // Where a tangled leg in the pixel picture is seen: the skeleton is fixed from here (the editor opens ready to fix).
    ...('skeleton' in view.spec ? [{ label: '뼈대 고치기', onSelect: () => setSkeletonOpen((n) => n + 1) }] : []),
    ...(row?.inGame ? [{ label: '게임에 들어간 같은 이름의 에셋 보기', onSelect: () => onRegistered(char) }] : []),
    ...manage.items
  ]
  const frame: AssetFrame = {
    back: { label: backLabel, onClick: onBack },
    meta: `${screen.label} · ${screen.summary(view)}`,
    actions: editable && <Button onClick={onEdit}>제작 기준 편집</Button>,
    more,
    sideTop: notice && <p role="status" className="caption ap-notice">{notice}</p>,
    sideEnd: beforeDesign && <DetailSettings kind={kindOf(view.spec)} hideLink={kindOf(view.spec) === 'character' && view.job.started} gameId={gameId} view={view} onSaved={reload} onPrepare={null} openTo={skeletonOpen} change skeletonOnly />,
    overlay: manage.dialog
  }
  return <Progress gameId={gameId} view={view} layout="page" frame={frame} onChanged={reload} onRequests={onEdit} registered={registered} onOpenMaterial={onOpenMaterial}
    onNewAssetName={() => onNewAssetName(kindOf(view.spec))} onRegistered={async (name, completion) => onRegistered(name, completion)} run={{ autoContinue, queued: row?.queued ?? null, onOpenSettings }} />
}
