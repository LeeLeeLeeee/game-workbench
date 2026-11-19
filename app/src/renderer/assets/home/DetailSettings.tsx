import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { CriteriaPatch } from '../../../shared/maker/files'
import { kindOf, type CameraView } from '../../../shared/maker/kinds'
import type { MakerView } from '../../../shared/types'
import { Button, FloatingPanel } from '../../ui'
import { CriteriaForm } from '../maker/CriteriaForm'
import type { KeptSetup } from '../maker/ItemSetup'
import { KindPicker, type GameEdit } from '../maker/KindPicker'
import { screenOf } from '../maker/kindScreens'
import '../maker/maker.css'

/**
 * 자세히 정하기 (2026-11-15): the step-by-step maker's own editors, folded under 새 에셋 and 에셋 한 장 — the skeleton
 * and pose editor or each kind's setup, the full 기준 form, and the game's view and tile size. Closed, the simple choices
 * on 새 에셋 are enough to start. `view` null: the asset is saved as a draft first (`onPrepare`), as 요청문 보기 does.
 * Opened, they float in their own panel over the screen (2026-11-17), so the page stays as short as it was.
 */
export function DetailSettings({ gameId, view, onSaved, onPrepare, onPlayNew, onGame, onTileValid, saves, open: initiallyOpen = false }: {
  gameId: string
  view: MakerView | null
  onSaved: () => Promise<void>
  /** Saves the form as a draft so its editors have an asset to change; null when it cannot be saved yet. */
  onPrepare: (() => void) | null
  onPlayNew?: (kind: 'effect' | 'skill') => void
  /** The game's view or tile size was saved here. */
  onGame?: (view: CameraView, tileSize: number) => void
  /** Whether the typed tile size is one the game can use (8–64px). */
  onTileValid?: (ok: boolean) => void
  /**
   * Set to wait for every pending save here (the setup's and the 기준 form's line, the game's view and tile size);
   * resolves false when one did not go through.
   */
  saves?: MutableRefObject<() => Promise<boolean>>
  open?: boolean
}) {
  const [open, setOpen] = useState(initiallyOpen)
  /** One line for the setup's saves and the 기준 form's: a 기준 save never puts an older grid over a new setup's. */
  const saving = useRef<Promise<boolean>>(Promise.resolve(true))
  const gameSave = useRef<() => Promise<boolean>>(() => Promise.resolve(true))
  const setup = useRef<HTMLDivElement>(null)
  const criteriaSave = useRef<() => Promise<boolean>>(() => Promise.resolve(true))
  /** The 기준 form's changes not saved yet: kept here, so folding this away and opening it again loses none of them. */
  const criteriaEdits = useRef<CriteriaPatch>({})
  /** Likewise the setup's change not saved or refused (KeptSetup) and the game's view and tile size (GameEdit). */
  const setupEdit = useRef<KeptSetup | null>(null)
  const gameEdit = useRef<GameEdit>({ unsaved: {}, failed: false, problem: null, typed: null, line: Promise.resolve(true), seq: 0 })
  // Opened, the setup editors show what is saved, with a change not saved over it (setupEdit): only that one still
  // stops a start (a refused skeleton save started over from what is saved). The 기준 form sends its changes again.
  useEffect(() => {
    if (!open) return
    saving.current = saving.current.then((ok) => ok || setupEdit.current === null)
  }, [open])
  useEffect(() => {
    if (saves) saves.current = async () => {
      const criteriaOk = await criteriaSave.current()
      const [setupOk, gameOk] = await Promise.all([saving.current, gameSave.current()])
      return criteriaOk && setupOk && gameOk
    }
  }, [saves])
  /**
   * The setup and the 기준 form hold what they show: after the setup saves (a new canvas or footprint changes the grid) the
   * form is read again, and after the form saves a map's description (it is the map's too) the setup is.
   */
  const [revisions, setRevisions] = useState({ setup: 0, criteria: 0 })
  const kind = view ? kindOf(view.spec) : null
  const screen = kind ? screenOf(kind) : null
  const Setup = screen?.setup
  const setupSaved = async (): Promise<void> => {
    await onSaved()
    // The form's last change (now behind this save in the line, put over the new grid) is saved before it is read again.
    void criteriaSave.current().then(() => setRevisions((r) => ({ ...r, setup: r.setup + 1 })))
  }
  const criteriaSaved = async (): Promise<void> => {
    await onSaved()
    if (kind === 'map') setRevisions((r) => ({ ...r, criteria: r.criteria + 1 }))
  }
  return <section className="na-detail" aria-label="자세히 정하기">
    <button type="button" className="na-link" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? '자세히 정하기 접기' : '자세히 정하기 (뼈대와 자세 · 종류별 세부 값 · 기준 전체 · 게임 시점)'}</button>
    {/* In the section, not a portal: the editors keep their place under 자세히 정하기. Wide enough for the skeleton editor
        beside its tabs, nearly the window's height, on the right; it reopens where it was left. */}
    {open && <FloatingPanel id="new-asset-detail" title="자세히 정하기" onClose={() => setOpen(false)}
      size={{ y: 104, width: Math.min(960, window.innerWidth - 48), height: window.innerHeight - 116 }}>
      <div className="na-detail-body">
        {view === null ? <p className="caption">자세히 정하려면 지금 입력한 내용을 초안으로 먼저 저장합니다. 요청은 아직 보내지 않습니다.
          {' '}<Button disabled={onPrepare === null} onClick={() => onPrepare?.()}>초안으로 저장하고 자세히 정하기</Button></p> : <>
          {Setup && <div ref={setup}><Setup key={revisions.criteria} gameId={gameId} view={view} onSaved={setupSaved} saving={saving} kept={setupEdit} onNext={() => setOpen(false)} /></div>}
          {/* 기준's 뼈대에서 체형 정하기 points at the skeleton editor above it (the panel scrolls to it). */}
          <CriteriaForm key={revisions.setup} gameId={gameId} view={view} onSaved={criteriaSaved} onNext={() => setOpen(false)} onSkeleton={() => setup.current?.scrollIntoView({ block: 'start' })} saves={criteriaSave} saving={saving} edits={criteriaEdits} />
        </>}
        <KindPicker gameId={gameId} onPlayAsset={onPlayNew} onSaved={onGame} saves={gameSave} kept={gameEdit} onTileValid={onTileValid} />
      </div>
    </FloatingPanel>}
  </section>
}
