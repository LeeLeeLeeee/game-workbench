import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { CharacterSettings, FighterTag, FighterValues } from '../../../shared/characterSettings'
import type { SkillEntry } from '../../../shared/contracts/assets'
import type { Point } from '../../../shared/maker/projection'
import type { StageBounds, StageBox } from '../../ui/StageOverlay'
import { fighterPlain, withFighterValue, type FighterPlain, type FighterValue } from './fighterOverride'
import { StageGrip, StageValue } from './RoomStageParts'

export const isFighter = (tag: string): tag is Exclude<FighterTag, 'player'> => tag === 'enemy' || tag === 'boss'

/** What this character fights with everywhere, read from its settings and skills. Null until read, or when it cannot be. */
export function useFighterPlain(gameId: string, asset: string | undefined, tag: string, tile: number): FighterPlain | null {
  const [read, setRead] = useState<{ asset: string; settings: CharacterSettings; skills: SkillEntry[] } | null>(null)
  useEffect(() => {
    if (!asset) return
    let gone = false
    const load = () => Promise.all([window.wb.getCharacterGame(gameId, asset), window.wb.listPlayAssets(gameId)]).then(([game, plays]) => {
      if (!gone) setRead(game.problem ? null : { asset, settings: game.settings, skills: plays.skills })
    }, () => { if (!gone) setRead(null) })
    void load()
    const stop = window.wb.onChanged((event) => {
      if (event.gameId === gameId && ['characterSettings', 'settings', 'assets', 'playAssets'].includes(event.scope)) void load()
    })
    return () => { gone = true; stop() }
  }, [gameId, asset])
  return useMemo(() => read && read.asset === asset && isFighter(tag) ? fighterPlain(tag, read.asset, read.settings, read.skills, tile) : null, [read, asset, tag, tile])
}

const HP_WIDTH = 140
/** Reserve the speed label and the HP bar with its number on the right. */
export const FIGHTER_SPACE = { above: 30, below: 50, left: 90, right: HP_WIDTH / 2 + 60 } as const

/** What a bar beside an enemy keeps clear. At the edge of the stage its HP bar moves inward, away from the enemy. */
export function fighterBox(box: StageBox, stageWidth: number): StageBox {
  const middle = box.x + box.width / 2, hpRoom = HP_WIDTH + 60
  const left = Math.min(box.x, middle - FIGHTER_SPACE.left, stageWidth - hpRoom)
  const right = Math.max(box.x + box.width, middle + FIGHTER_SPACE.right, 4 + hpRoom)
  return { x: left, width: right - left, y: box.y - FIGHTER_SPACE.above, height: box.height + FIGHTER_SPACE.above + FIGHTER_SPACE.below }
}

/** The character screen's handles on one enemy in the room. What is its own is orange. */
export function RoomFighterControls({ override, plain, lunge, box, foot, left, bounds, zoom, axes, side, disabled, onChange }: {
  override: FighterValues | undefined; plain: FighterPlain; lunge: boolean; box: StageBox; foot: StageBox
  /** Drawn looking left: the arrow points there. */
  left: boolean; bounds: StageBounds; zoom: number
  /** One cell to the right and one down, in CSS pixels on the stage. */
  axes: [Point, Point]; side: boolean; disabled: boolean
  onChange: (override: FighterValues | undefined) => void
}) {
  const [draft, setDraft] = useState<{ key: FighterValue; override: FighterValues | undefined } | null>(null)
  const own = draft ? draft.override : override
  const saved = { ...plain, ...override }, shown = { ...plain, ...own }
  const point = Math.min(20, HP_WIDTH / saved.hp)
  const way = left ? -1 : 1
  const grab = (key: FighterValue, moved: (dx: number, dy: number) => number, step: number) => {
    const changed = (value: number) => withFighterValue(override, key, value, plain)
    const keep = (value: number) => {
      const next = changed(value)
      if (next?.[key] !== override?.[key]) onChange(next)
    }
    return {
      disabled, onCancel: () => setDraft(null),
      onDrag: (dx: number, dy: number) => setDraft({ key, override: changed(saved[key] + moved(dx, dy)) }),
      onDrop: (dx: number, dy: number) => { setDraft(null); keep(saved[key] + moved(dx, dy)) },
      onStep: (dx: number, dy: number) => keep(saved[key] + (dx * (key === 'speed' ? way : 1) || -dy) * step)
    }
  }
  const type = (key: FighterValue) => (value: number) => {
    const next = withFighterValue(override, key, value, plain)
    if (next?.[key] !== override?.[key]) onChange(next)
  }
  const isOwn = (key: FighterValue) => own?.[key] !== undefined || undefined
  const middle = box.x + box.width / 2
  const hpWidth = Math.max(8, point * shown.hp)
  const hpLeft = Math.max(4, Math.min(middle - point * saved.hp / 2, bounds.width - hpWidth - 60))
  const hpTop = Math.max(6, box.y - 20)
  // The circle of cells around the feet as this view draws it: a circle, or an ellipse in a quarter room.
  const reach = Math.hypot(axes[0][0], axes[1][0])
  const across = shown.sight * reach
  const seen = (x: number) => Math.max(8, Math.min(x, bounds.width - 8))
  const lineTop = Math.max(4, box.y - 26), lineBottom = Math.min(bounds.height - 4, foot.y)
  const ring = Array.from({ length: 48 }, (_, index) => {
    const turn = index / 24 * Math.PI, x = Math.cos(turn) * shown.sight, y = Math.sin(turn) * shown.sight
    return `${foot.x + x * axes[0][0] + y * axes[1][0]},${foot.y + x * axes[0][1] + y * axes[1][1]}`
  }).join(' ')
  const speedWidth = Math.max(24, shown.speed * zoom), footTop = Math.min(foot.y + 6, bounds.height - 40)
  const grips: { at: number; way: number; label: string }[] = [
    { at: foot.x + across, way: 1, label: '오른쪽' }, { at: foot.x - across, way: -1, label: '왼쪽' }
  ]
  const wide = grips.find(({ at }) => at > 8 && at < bounds.width - 8) ?? grips[0]
  return <div className="room-fighter" data-draft={draft?.key}>
    {!lunge && !plain.noAttack && <>
      <svg className="room-fighter-sight" aria-hidden="true" data-own={isOwn('sight')}>
        {side ? <line x1={foot.x - across} x2={foot.x + across} y1={lineBottom} y2={lineBottom} /> : <polygon points={ring} />}
      </svg>
      {grips.map((grip) => <StageGrip key={grip.way} className="room-fighter-edge" label={`알아채는 거리 ${grip.label} · ${shown.sight}칸`}
        style={{ left: seen(grip.at), ...(side ? { top: lineTop, height: Math.max(24, lineBottom - lineTop) } : { top: Math.max(4, foot.y - 14), height: 28 }),
          '--fighter': isOwn('sight') ? 'var(--room-own)' : undefined } as CSSProperties}
        {...grab('sight', (dx) => grip.way * dx / reach, grip.way * 0.5)} />)}
      <StageValue label="알아채는 거리" value={shown.sight} text={`알아챔 ${shown.sight}칸`} disabled={disabled} own={isOwn('sight')}
        style={{ left: Math.max(4, Math.min(wide.at + (wide.way > 0 ? 8 : -84), bounds.width - 90)), top: side ? Math.max(4, (lineTop + lineBottom) / 2 - 10) : Math.max(4, foot.y - 36) }} onChange={type('sight')} />
    </>}
    <span className="room-fighter-hp" aria-hidden="true" data-own={isOwn('hp')} style={{ left: hpLeft, top: hpTop, width: hpWidth,
      '--point': `${point}px` } as CSSProperties} data-ticks={point >= 5 || undefined} />
    <StageGrip className="room-fighter-end" label={`체력 · ${shown.hp}`} style={{ left: hpLeft + hpWidth, top: hpTop,
      '--fighter': isOwn('hp') ? 'var(--room-own)' : undefined } as CSSProperties} {...grab('hp', (dx) => dx / point, 1)} />
    <StageValue label="체력" value={shown.hp} text={`체력 ${shown.hp}`} disabled={disabled} own={isOwn('hp')}
      style={{ left: hpLeft + hpWidth + 10, top: hpTop - 5 }} onChange={type('hp')} />
    <StageGrip className="room-fighter-speed" label={`빠르기 · 1초에 ${shown.speed}px`}
      style={{ left: left ? foot.x - speedWidth : foot.x, top: footTop, width: speedWidth, transform: left ? 'scaleX(-1)' : undefined,
        '--fighter': isOwn('speed') ? 'var(--room-own)' : undefined } as CSSProperties} {...grab('speed', (dx) => way * dx / zoom, 5)} />
    <StageValue label="빠르기" value={shown.speed} text={`1초에 ${shown.speed}px`} disabled={disabled} own={isOwn('speed')}
      style={{ left: Math.max(4, Math.min(foot.x + (left ? -84 : 0), bounds.width - 90)), top: footTop + 20 }} onChange={type('speed')} />
  </div>
}
