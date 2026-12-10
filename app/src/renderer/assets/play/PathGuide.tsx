// 스킬 경로 안내선 (SkillPathLink)이 쓰는 경로 판 읽기와 놓는 자리 입력. 경로는 aixel에서 그립니다(M33e, M35c);
// game-workbench는 저장된 경로 판을 읽어 스킬 무대에 놓기만 합니다.
import { useEffect, useId, useState } from 'react'
import { pathGameView, pathScale, type PathListing, type PathPlacement, type PathRevision, type PathView } from '../../../shared/paths'
import type { SpriteSheet } from '../../../shared/types'
import { decodeImage } from '../../gym/playDraw'
import { errorText } from '../../input'
import './pathGuide.css'

/** 경로를 그리는 곳 안내: 이 앱에서는 경로를 그리지 않습니다. */
export const PATH_IN_AIXEL = '경로는 aixel에서 그립니다. aixel에서 그린 무기 끝 길과 투사체 길을 게임에 보내면 여기서 고를 수 있습니다.'

const EMPTY: PathListing = { revisions: [], problems: [] }
export const PATH_VIEW_LABEL = { side: '옆모습', quarter: '쿼터뷰', 'top-down': '탑뷰' }

export const pathOption = (path: { id: string; revision: number }): string => path.id + ':' + path.revision

export function usePathGameView(gameId: string, enabled = true) {
  const [loaded, setLoaded] = useState<{ gameId: string; view: PathView | null; problem: string }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    let request = 0
    async function refresh() {
      const current = ++request
      try {
        const [{ settings }, make] = await Promise.all([window.wb.getSettings(gameId), window.wb.makerGameSettings(gameId)])
        if (active && current === request) setLoaded({ gameId, view: pathGameView(settings.view, make.view), problem: '' })
      } catch (error) {
        if (active && current === request) setLoaded({ gameId, view: null, problem: errorText(error) })
      }
    }
    void refresh()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && (event.scope === 'settings' || event.scope === 'maker')) void refresh()
    })
    return () => { active = false; off() }
  }, [enabled, gameId])
  return enabled && loaded?.gameId === gameId ? loaded : { view: null, problem: '' }
}

export function usePathListing(gameId: string, enabled = true) {
  const [loaded, setLoaded] = useState<{ gameId: string; listing: typeof EMPTY; problem: string }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    let request = 0
    const fail = (current: number, problem: string): void => {
      if (active && current === request) {
        setLoaded((previous) => ({ gameId, listing: previous?.gameId === gameId ? previous.listing : EMPTY, problem }))
      }
    }
    const refresh = async () => {
      const current = ++request
      try {
        const result = await window.wb.listPaths(gameId)
        if (!result.ok) return fail(current, result.message)
        if (active && current === request) setLoaded({ gameId, listing: result.value, problem: '' })
      } catch (error) { fail(current, errorText(error)) }
    }
    void refresh()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && event.scope === 'effects') void refresh()
    })
    return () => { active = false; off() }
  }, [enabled, gameId])
  const current = loaded?.gameId === gameId ? loaded : undefined
  return { listing: current?.listing ?? EMPTY, problem: current?.problem ?? '', reading: !current }
}

/** Frame 1 of the basic pose, with height measured from nontransparent pixels. */
async function measurePose(sheet: SpriteSheet) {
  const image = await decodeImage(sheet.image)
  if (!image) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = sheet.frameWidth
    canvas.height = sheet.frameHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let first = canvas.height
    let last = -1
    for (let i = 3; i < data.length; i += 4) {
      if (!data[i]) continue
      const y = Math.floor((i >> 2) / canvas.width)
      first = Math.min(first, y)
      last = y
    }
    return last < 0 ? null : {
      image: canvas.toDataURL(), width: canvas.width, height: canvas.height,
      heightPx: last - first + 1, feetY: last + 1
    }
  } finally { image.close() }
}

export function usePathPose(gameId: string, character: string) {
  const [loaded, setLoaded] = useState<{ key: string; pose: Awaited<ReturnType<typeof measurePose>> }>()
  const key = gameId + ':' + character
  useEffect(() => {
    if (!character) return
    let active = true
    void window.wb.getCharacter(gameId, character).then(async (view) => {
      const motion = view?.motions.find(({ name }) => name === 'idle') ?? view?.motions[0]
      const pose = motion ? await measurePose(motion.sheet) : null
      if (active) setLoaded({ key, pose })
    }).catch(() => { if (active) setLoaded({ key, pose: null }) })
    return () => { active = false }
  }, [gameId, character, key])
  return loaded?.key === key ? loaded.pose : null
}

export function PathPlacementFields({ path, placement, measuredHeightPx, waitingForHeight, blankHeightHelp, onChange }: {
  path: PathRevision; placement: PathPlacement; measuredHeightPx?: number; waitingForHeight: boolean
  blankHeightHelp?: string
  onChange: (placement: PathPlacement) => void
}) {
  const targetHeightPx = placement.targetHeightPx ?? measuredHeightPx
  const heightHelpId = useId()
  const heightHelp = targetHeightPx === undefined ? blankHeightHelp : undefined
  return <>
    <div className="path-fields">
      <label>대상 키 (px)<input type="number" min="1" max="4096" value={targetHeightPx ?? ''} aria-describedby={heightHelp ? heightHelpId : undefined} onChange={(e) =>
        onChange({ ...placement, targetHeightPx: e.target.value ? Number(e.target.value) : undefined })} /></label>
      <label>추가 배율<input type="number" min="0.01" max="16" step="0.01" value={placement.scale} onChange={(e) =>
        onChange({ ...placement, scale: Number(e.target.value) })} /></label>
      <label>위치 x (px)<input type="number" min="-4096" max="4096" step="any" value={placement.offsetX} onChange={(e) =>
        onChange({ ...placement, offsetX: Number(e.target.value) })} /></label>
      <label>위치 y (px)<input type="number" min="-4096" max="4096" step="any" value={placement.offsetY} onChange={(e) =>
        onChange({ ...placement, offsetY: Number(e.target.value) })} /></label>
    </div>
    {heightHelp && <p className="caption" id={heightHelpId}>{heightHelp}</p>}
    {waitingForHeight
      ? <p className="caption" role="status">대상 키를 읽을 때까지 기다리거나 직접 입력하세요.</p>
      : <p className="caption">원본 키 {path.backdrop.heightPx ? path.backdrop.heightPx + 'px' : '없음'} · 적용 배율 {pathScale(path, { ...placement, targetHeightPx }).toFixed(2)}배</p>}
  </>
}
