import type { ReactNode } from 'react'
import { isSkillGuidePath, placePathPoint, type SkillPathLink } from '../../../shared/paths'
import { arrowKeys, drag, StageNumber } from '../../assets/character/pointer'
import { Button } from '../../ui'

/** The guide line and what can be done with it. It is kept apart from the skill, and saved only when asked. */
export interface GuideTool {
  /** As it is now, also before it is saved. */
  link: SkillPathLink | undefined
  options: readonly { ref: string; name: string; on: boolean }[]
  busy: boolean; unsaved: boolean; shown: boolean
  /** Why it cannot be used, or what is still missing. */
  notes: readonly string[]; blocked: boolean; heightPx: number | undefined
  look: () => void; choose: (ref: string) => void; set: (link: SkillPathLink) => void; show: (on: boolean) => void; save: () => void; drop: () => void
  /** Where paths are drawn, when there is none. */
  source: ReactNode
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
const placed = (link: SkillPathLink, patch: Partial<SkillPathLink['placement']>): SkillPathLink => ({ ...link, placement: { ...link.placement, ...patch } })

export function GuidePick({ tool, onPick }: { tool: GuideTool; onPick: (ref: string) => void }) {
  return <div className="ss-pop-column" role="group" aria-label="참고 경로">
    {tool.options.length ? <div className="ss-pop-row">{tool.options.map(({ ref, name, on }) => <button key={ref} type="button" aria-pressed={on} disabled={tool.busy} onClick={() => onPick(ref)}>{name}</button>)}</div> : tool.source}
    {tool.notes.map((note) => <span key={note} className="cs-pop-text cs-pop-long" role="status">{note}</span>)}
  </div>
}

/** The line itself is pulled to move it, its corner to size it. `at` is where the feet are when it starts. */
export function GuideHandles({ tool, at, zoom }: { tool: GuideTool; at: { x: number; y: number }; zoom: number }) {
  const { link } = tool
  if (!link || !isSkillGuidePath(link.path)) return null
  const points = link.path.points.map((point) => placePathPoint(point, link.path, link.placement)), xs = points.map(({ x }) => x), ys = points.map(({ y }) => y)
  const left = Math.min(...xs), top = Math.min(...ys), width = Math.max(...xs) - left, height = Math.max(...ys) - top
  const { offsetX, offsetY, scale } = link.placement
  const move = (dx: number, dy: number): void => tool.set(placed(link, { offsetX: clamp(Math.round(offsetX + dx), -4096, 4096), offsetY: clamp(Math.round(offsetY + dy), -4096, 4096) }))
  const grow = (by: number): void => tool.set(placed(link, { scale: Math.round(clamp(scale * by, 0.01, 16) * 100) / 100 }))
  const wide = Math.max(1, width + height) * zoom
  return <>
    <button type="button" className="ss-guide" aria-label="참고선" style={{ left: at.x + left * zoom - 8, top: at.y + top * zoom - 8, width: width * zoom + 16, height: height * zoom + 16 }}
      onPointerDown={(event) => drag(event, { move: (dx, dy) => move(dx / zoom, dy / zoom) })} onKeyDown={arrowKeys(move)} />
    <button type="button" className="ss-knob ss-corner" data-knob="guide-size" aria-label="참고선 크기" style={{ left: at.x + (left + width) * zoom + 8, top: at.y + (top + height) * zoom + 8, cursor: 'nwse-resize' }}
      onPointerDown={(event) => drag(event, { move: (dx, dy) => grow(Math.max(0.05, 1 + (dx + dy) / Math.max(40, wide))) })} onKeyDown={arrowKeys((dx, dy) => grow(1 + (dx || -dy) * 0.05))} />
  </>
}

export function GuideBar({ tool, onOther, onClose }: { tool: GuideTool; onOther: (at: Element) => void; onClose: () => void }) {
  const { link } = tool
  if (!link) return null
  const { offsetX, offsetY, scale } = link.placement
  const number = (text: string, value: number, label: string, set: (value: number) => Partial<SkillPathLink['placement']>): ReactNode => <StageNumber text={text} value={value} label={label} onValue={(next) => tool.set(placed(link, set(next)))} />
  return <div className="ss-ask ss-guide-bar" role="group" aria-label="참고선 고치기">
    <button type="button" disabled={tool.busy} onClick={(event) => onOther(event.currentTarget)}>{link.path.name} · {link.path.revision}판</button>
    {number(tool.heightPx === undefined ? '키를 적어 주세요' : `맞출 키 ${tool.heightPx}px`, tool.heightPx ?? 0, '참고선을 맞출 키 px', (value) => ({ targetHeightPx: value > 0 ? Math.min(4096, value) : undefined }))}
    {number(`${scale}배`, scale, '참고선 배율', (value) => ({ scale: clamp(value, 0.01, 16) }))}
    {number(`옆으로 ${offsetX}`, offsetX, '참고선 옆으로 px', (value) => ({ offsetX: clamp(value, -4096, 4096) }))}
    {number(`위아래 ${offsetY}`, offsetY, '참고선 위아래 px', (value) => ({ offsetY: clamp(value, -4096, 4096) }))}
    {tool.notes.map((note) => <span key={note} role="status">{note}</span>)}
    <button type="button" aria-pressed={tool.shown} onClick={() => tool.show(!tool.shown)}>{tool.shown ? '보임' : '숨김'}</button>
    <Button disabled={tool.blocked || tool.busy || !tool.unsaved} onClick={tool.save}>참고선 저장</Button>
    <Button variant="text" onClick={() => { tool.drop(); onClose() }}>{tool.unsaved ? '되돌리기' : '닫기'}</Button>
  </div>
}
