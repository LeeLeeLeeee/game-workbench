import { useEffect, useId, useState } from 'react'
import { ASSET_KINDS, CAMERA_VIEWS, DEFAULT_TILE_SIZE, validTileSize, type ReadyAssetKind, type CameraView } from '../../../shared/maker/kinds'
import { errorText } from '../../input'

/**
 * 새 에셋 (docs/asset-kinds-plan.md): the game's view, one for all its assets (art/make/_game.json), then the kind to
 * make. The remaining kinds are shown off with 다음에 만듭니다.
 */
export function KindPicker({ gameId, onPick, onPlayAsset }: { gameId: string; onPick: (kind: ReadyAssetKind) => void; onPlayAsset?: (kind: 'effect' | 'skill') => void }) {
  const [view, setView] = useState<CameraView | null>(null)
  const [tileSize, setTileSize] = useState(String(DEFAULT_TILE_SIZE))
  const [savedTile, setSavedTile] = useState(String(DEFAULT_TILE_SIZE))
  const [problem, setProblem] = useState<string | null>(null)
  const id = useId()
  const tileOk = validTileSize(Number(tileSize))

  useEffect(() => {
    let alive = true
    window.wb.makerGameSettings(gameId).then(
      (file) => {
        if (!alive) return
        setView(file.view)
        setTileSize(String(file.tileSize ?? DEFAULT_TILE_SIZE))
        setSavedTile(String(file.tileSize ?? DEFAULT_TILE_SIZE))
      },
      (e: unknown) => {
        if (alive) setProblem(errorText(e))
      }
    )
    return () => {
      alive = false
    }
  }, [gameId])

  const saveView = async (next: CameraView, includeTile = false): Promise<boolean> => {
    const tile = Number(tileSize)
    if (includeTile && !validTileSize(tile)) { setProblem('한 칸 크기는 8–64px 정수로 정하세요.'); return false }
    setView(next)
    try {
      const changed = includeTile && tileSize !== savedTile
      const result = changed ? await window.wb.makerSaveGameSettings(gameId, next, tile) : await window.wb.makerSaveGameSettings(gameId, next)
      setProblem(result.ok ? null : result.problems.map((p) => p.message).join(' '))
      if (result.ok && changed) setSavedTile(tileSize)
      return result.ok
    } catch (e) {
      setProblem(errorText(e))
      return false
    }
  }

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
              <input type="radio" name={`${id}-view`} checked={view === v.id} disabled={view === null} onChange={() => void saveView(v.id)} />
              <span className="mk-option-text">
                <span>{v.label}</span>
                <span className="caption">{v.note}</span>
              </span>
            </label>
          ))}
        </div>
        <label className="mk-field">한 칸 크기 (px)<input className="input" type="number" min={8} max={64} step={1} value={tileSize} disabled={view === null} onChange={(e) => { setTileSize(e.target.value); setProblem(null) }} onBlur={() => { if (view !== null && tileSize !== savedTile && tileOk) void saveView(view, true) }} /></label>
        {/* Same line either way: a message that pushes the cards down would swallow the click that blurred the field. */}
        <p className="caption" aria-live="polite">{tileOk ? '프롭·재질·타일셋·맵에 쓰는 타일 크기입니다. 이미 만든 에셋의 크기는 바뀌지 않습니다.' : '한 칸 크기는 8–64px 정수로 정하세요. 타일을 쓰는 에셋은 이 값이 맞아야 만들 수 있습니다.'}</p>
        {problem && (
          <p role="alert" className="mk-message">
            {problem}
          </p>
        )}
      </section>

      <section aria-labelledby={`${id}-kind`} className="panel">
        <div className="panel-head">
          <span id={`${id}-kind`} className="eyebrow">
            만들 에셋
          </span>
          <span className="caption">종류마다 맞는 단계로 만듭니다</span>
        </div>
        <div className="mk-cards">
          {ASSET_KINDS.map((k) => (
            <button key={k.id} type="button" className="mk-card mk-kind" disabled={!k.ready || view === null || ((k.id === 'prop' || k.id === 'material' || k.id === 'tileset' || k.id === 'map') && !tileOk)} onClick={() => { if (k.ready && view !== null) void saveView(view, k.id === 'prop' || k.id === 'material' || k.id === 'tileset' || k.id === 'map').then((ok) => { if (ok) onPick(k.id) }) }}>
              <span className="h-card">{k.label}</span>
              <span className="caption">{k.examples}</span>
              {!k.ready && <span className="caption mk-kind-later">다음에 만듭니다</span>}
            </button>
          ))}
        </div>
      </section>

      {onPlayAsset && <section aria-labelledby={`${id}-play`} className="panel">
        <div className="panel-head">
          <span id={`${id}-play`} className="eyebrow">움직임 연출</span>
          <span className="caption">그림 제작 단계 없이 설정으로 만들고 Gym에서 시험합니다</span>
        </div>
        <div className="mk-cards">
          <button type="button" className="mk-card mk-kind" onClick={() => onPlayAsset('effect')}><span className="h-card">이펙트</span><span className="caption">충격파 고리, 바닥 먼지, 반짝임, 잔상, PNG 프레임</span></button>
          <button type="button" className="mk-card mk-kind" onClick={() => onPlayAsset('skill')}><span className="h-card">스킬</span><span className="caption">캐릭터 동작 + 타격 시점 + 이펙트 + 연출</span></button>
        </div>
      </section>}
    </>
  )
}
