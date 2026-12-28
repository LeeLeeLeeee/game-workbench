import { useEffect, useMemo, useRef, useState } from 'react'
import { GAME_GENRES } from '../../shared/gameGenre'
import { CAMERA_VIEWS } from '../../shared/maker/kinds'
import { PLAN_VIEWS, type NewGameRequest } from '../../shared/openRequest'
import { heroHeights, nearestHeroHeight, plannedTileSize } from '../../shared/plannedHero'
import type { GameView } from '../../shared/types'
import { errorText } from '../input'
import { Button } from '../ui'
import { HeroHeightPicker } from './HeroHeightPicker'
import './start.css'

/** 기획판에서 온 「새 게임」의 확인. The game is made only by its button. */
export function PlannedGameDialog({ request, onMade, onClose }: {
  request: NewGameRequest; onMade: (added: { game: GameView; warning?: string }) => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [smooth, setSmooth] = useState(false)
  const { heroHeight } = request
  const tileSize = plannedTileSize(request)
  const [wanted, setWanted] = useState(heroHeight)
  const heights = useMemo(() => smooth
    ? Array.from({ length: Math.max(request.size[1] - tileSize, heroHeight ?? 0) }, (_, i) => ({ height: i + 1, ratio: (i + 1) / tileSize }))
    : heroHeights(tileSize), [smooth, tileSize, request.size, heroHeight])
  const hero = wanted === undefined ? null : nearestHeroHeight(heights, wanted)
  useEffect(() => { ref.current?.showModal() }, [])
  const make = async (): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      const made = await window.wb.makePlannedGame(smooth && hero ? { ...request, heroHeight: hero.height } : request, smooth ? undefined : hero?.ratio, smooth)
      if (!('problem' in made)) return onMade(made)
      setProblem(made.problem)
    } catch (error) {
      setProblem(errorText(error))
    }
    setBusy(false)
  }
  const view = CAMERA_VIEWS.find(({ id }) => id === PLAN_VIEWS[request.view])
  return <dialog className="settings planned-dialog" aria-label="새 게임 만들기" ref={ref}
    onCancel={(event) => { if (busy) event.preventDefault() }} onClose={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <div className="eyebrow">기획에서 온 요청</div>
    <h2>새 게임을 만들까요?</h2>
    <dl className="planned-facts">
      <dt>이름</dt><dd>{request.name}</dd>
      <dt>화면 크기</dt><dd>{request.size[0]} × {request.size[1]}px</dd>
      <dt>시점</dt><dd>{view?.label}</dd>
      {request.genre && <><dt>장르</dt><dd>{GAME_GENRES[request.genre].label}</dd></>}
      <dt>폴더</dt><dd>{request.folder}</dd>
    </dl>
    {request.size[1] >= 720 && <div>
      <label><input type="checkbox" checked={smooth} disabled={busy} onChange={event => setSmooth(event.currentTarget.checked)} /> 매끄러운 그림 · 작은 창에도 화면 전체 맞추기</label>
      <p className="field-help">하트와 글자가 커집니다. 창 크기에 따라 도트 그림의 윤곽이 흐려질 수 있습니다.</p>
    </div>}
    {hero && heroHeight !== undefined && <HeroHeightPicker screen={request.size} tileSize={tileSize} planned={heroHeight} heights={heights} value={hero} disabled={busy} smooth={smooth} onChange={next => setWanted(next.height)} />}
    <p className="field-help">화면 크기는 만든 뒤 게임 지도에서, {hero ? '시점과 키는' : '시점은'} 게임 설정에서 바꿀 수 있습니다.</p>
    {problem && <p role="alert">{problem}</p>}
    <div className="settings-foot">
      <Button disabled={busy} onClick={onClose}>취소</Button>
      <Button variant="primary" disabled={busy} onClick={() => void make()}>게임 만들기</Button>
    </div>
  </dialog>
}
