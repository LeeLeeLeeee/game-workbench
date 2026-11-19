import { useEffect, useId, useRef, useState, type MutableRefObject } from 'react'
import { CAMERA_VIEWS, DEFAULT_TILE_SIZE, validTileSize, type CameraView } from '../../../shared/maker/kinds'
import { errorText } from '../../input'

/**
 * What 자세히 정하기 keeps of this panel while it is folded (2026-11-15): picks not on disk yet or refused, why, and a
 * tile size typed and not saved. Opened again, they go over what the file says; what was saved is read anew.
 */
export interface GameEdit {
  /**
   * The view and tile size picked here and not on disk yet, each kept on its own, also while their save is on its way
   * (opened again meanwhile, the panel shows them): a failed save leaves them for the next.
   */
  unsaved: { view?: CameraView; tile?: number }
  /** The last save failed: the wait for 만들기 시작 sends what is unsaved again instead of only waiting. */
  failed: boolean
  problem: string | null
  /** The tile size as typed while it is not the saved one (out of range, or its save not through). */
  typed: string | null
  /**
   * The saves' line, kept while folded (2026-11-15): saves run one after another, each sending the latest values, also
   * across folding, so an early reply never lets an older value land last.
   */
  line: Promise<boolean>
  /** Counts the picks: a reply for a save sent before the latest pick changes nothing here; the save queued after it decides. */
  seq: number
}

/** 자세히 정하기's game panel: the game's view, one for all its assets (art/make/_game.json), and its tile size. */
export function KindPicker({ gameId, onPlayAsset, onSaved, saves, kept, onTileValid }: {
  gameId: string; onPlayAsset?: (kind: 'effect' | 'skill') => void
  /** The view was saved; the tile size is the one on disk now. */
  onSaved?: (view: CameraView, tileSize: number) => void
  /**
   * Set to wait for this panel's saves, sending a failed one again first (만들기 시작 pressed again), also once the
   * panel is folded; resolves whether everything picked here is saved. 새 에셋 waits for it before making.
   */
  saves?: MutableRefObject<() => Promise<boolean>>
  /** What is not saved here and the saves' line (GameEdit), held by 자세히 정하기. */
  kept: MutableRefObject<GameEdit>
  /** Whether the typed tile size is one the game can use; true again once this is closed (a typed value only shows when opened). */
  onTileValid?: (ok: boolean) => void
}) {
  const [view, setView] = useState<CameraView | null>(null)
  const [tileSize, setTileSize] = useState(String(DEFAULT_TILE_SIZE))
  const [savedTile, setSavedTile] = useState(String(DEFAULT_TILE_SIZE))
  const [problem, setProblem] = useState<string | null>(kept.current.problem)
  const id = useId()
  const tileOk = validTileSize(Number(tileSize))
  /** The tile size on disk: a view-only save reports this one, not a size still typed or failed. */
  const diskTile = useRef(DEFAULT_TILE_SIZE)

  useEffect(() => {
    let alive = true
    window.wb.makerGameSettings(gameId).then(
      (file) => {
        if (!alive) return
        const edit = kept.current
        setView(edit.unsaved.view ?? file.view)
        setTileSize(edit.typed ?? String(edit.unsaved.tile ?? file.tileSize ?? DEFAULT_TILE_SIZE))
        setSavedTile(String(file.tileSize ?? DEFAULT_TILE_SIZE))
        diskTile.current = file.tileSize ?? DEFAULT_TILE_SIZE
      },
      (e: unknown) => {
        if (alive) setProblem(errorText(e))
      }
    )
    return () => {
      alive = false
    }
  }, [gameId])

  // Told when it changes only: the callback is the parent's state setter.
  useEffect(() => {
    onTileValid?.(tileOk)
    return () => onTileValid?.(true)
  }, [tileOk])

  /** Sends everything unsaved (a tile size always goes with a view); resolves whether it went through. */
  const write = async (): Promise<boolean> => {
    const edit = kept.current
    const sending = edit.unsaved
    if (sending.view === undefined) return true
    const seq = edit.seq
    let message: string | null
    try {
      const result = sending.tile === undefined ? await window.wb.makerSaveGameSettings(gameId, sending.view) : await window.wb.makerSaveGameSettings(gameId, sending.view, sending.tile)
      message = result.ok ? null : result.problems.map((p) => p.message).join(' ')
    } catch (e) {
      message = errorText(e)
    }
    // Picked again meanwhile: the save queued for that pick sends everything unsaved and says how it went.
    if (edit.seq !== seq) return message === null
    edit.failed = message !== null
    edit.problem = message
    setProblem(message)
    if (message !== null) return false
    edit.unsaved = {}
    if (sending.tile !== undefined) {
      diskTile.current = sending.tile
      setSavedTile(String(sending.tile))
      if (edit.typed === String(sending.tile)) edit.typed = null
    }
    onSaved?.(sending.view, diskTile.current)
    return true
  }

  const save = (patch: { view: CameraView; tile?: number }): Promise<boolean> => {
    const edit = kept.current
    edit.unsaved = { ...edit.unsaved, ...patch }
    edit.seq += 1
    setView(patch.view)
    const run = edit.line.then(write)
    edit.line = run
    return run
  }

  // Kept when closed: what is not saved stays in `kept` (opened again, it goes over the file), and a failed save is sent
  // again by 만들기 시작 whether this is open or not.
  useEffect(() => {
    if (!saves) return
    saves.current = () => {
      if (kept.current.failed && kept.current.unsaved.view !== undefined) void save({ view: kept.current.unsaved.view })
      return kept.current.line
    }
  }, [saves])

  return (
    <>
      <section aria-labelledby={`${id}-view`} className="panel">
        <div className="panel-head">
          <span id={`${id}-view`} className="eyebrow">
            이 게임의 시점
          </span>
          <span className="caption">이 게임의 에셋은 모두 이 시점으로 그립니다</span>
        </div>
        <div role="radiogroup" aria-labelledby={`${id}-view`} className="mk-options">
          {CAMERA_VIEWS.map((v) => (
            <label key={v.id} className="mk-option">
              <input type="radio" name={`${id}-view`} checked={view === v.id} disabled={view === null} onChange={() => void save({ view: v.id })} />
              <span className="mk-option-text">
                <span>{v.label}</span>
                <span className="caption">{v.note}</span>
              </span>
            </label>
          ))}
        </div>
        <label className="mk-field">한 칸 크기 (px)<input className="input" type="number" min={8} max={64} step={1} value={tileSize} disabled={view === null} onChange={(e) => { setTileSize(e.target.value); setProblem(null); kept.current.problem = null; kept.current.typed = e.target.value === savedTile ? null : e.target.value }} onBlur={() => { if (view !== null && tileSize !== savedTile && tileOk) void save({ view, tile: Number(tileSize) }) }} /></label>
        {/* Same line either way: a message that pushes the cards down would swallow the click that blurred the field. */}
        <p className="caption" aria-live="polite">{tileOk ? '프롭·재질·타일셋·맵에 쓰는 타일 크기입니다. 이미 만든 에셋의 크기는 바뀌지 않습니다.' : '한 칸 크기는 8–64px 정수로 정하세요. 타일을 쓰는 에셋은 이 값이 맞아야 만들 수 있습니다.'}</p>
        {problem && (
          <p role="alert" className="mk-message">
            {problem}
          </p>
        )}
      </section>

      {onPlayAsset && <section aria-labelledby={`${id}-play`} className="panel">
        <div className="panel-head">
          <span id={`${id}-play`} className="eyebrow">움직임 연출</span>
          <span className="caption">그림 제작 단계 없이 설정으로 만들고 Gym에서 시험합니다</span>
        </div>
        <div className="mk-cards">
          <button type="button" className="mk-card" onClick={() => onPlayAsset('effect')}><span className="h-card">이펙트</span><span className="caption">충격파 고리, 바닥 먼지, 반짝임, 잔상, PNG 프레임</span></button>
          <button type="button" className="mk-card" onClick={() => onPlayAsset('skill')}><span className="h-card">스킬</span><span className="caption">캐릭터 동작 + 타격 시점 + 이펙트 + 연출</span></button>
        </div>
      </section>}
    </>
  )
}
