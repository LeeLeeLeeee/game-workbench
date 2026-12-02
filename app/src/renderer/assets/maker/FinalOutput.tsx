import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import type { PropGlowSettings } from '../../../shared/maker/prop'
import type { RoomDoodleDraft } from '../../../shared/maker/roomDoodle'
import type { Point } from '../../../shared/maker/projection'
import { kindOf, type ReadyAssetKind } from '../../../shared/maker/kinds'
import type { FixEdits } from '../../../shared/maker/files'
import { pixelAt, pixelPoint } from '../../../shared/maker/review'
import type { MakerViewOf } from '../../../shared/types'
import { Button } from '../../ui'
import { PropOutput } from './PropOutput'
import { MaterialOutput } from './MaterialOutput'
import { TilesetOutput } from './TilesetOutput'
import { WallOutput } from './WallOutput'
import { MapOutput } from './MapOutput'

export interface FinalOutputProps<K extends ReadyAssetKind = ReadyAssetKind> {
  gameId: string
  view: MakerViewOf<K>
  version: string | null
  controls: HTMLElement | null
  children: ReactNode
  editable: boolean
  backdrop: 'light' | 'dark'
  edits: FixEdits | null
  onEdits: (edits: FixEdits | null) => void
  onFinishedPropLight?: (glow: PropGlowSettings | null) => void
  roomDoodle?: RoomDoodleDraft
}

function readGrip(value: unknown, size: number): Point | null {
  if (typeof value !== 'object' || value === null || !('grip' in value)) return null
  const p = value.grip
  if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < size)) return null
  return [p[0], p[1]]
}

function ItemOutput({ gameId, view, version, editable, backdrop, edits, onEdits }: FinalOutputProps<'item'>) {
  const [src, setSrc] = useState<string | null>(null)
  const [savedGrip, setSavedGrip] = useState<Point | null>(null)
  const [scale, setScale] = useState(4)
  const draft = edits !== null && 'grip' in edits ? edits.grip : null
  const onGrip = (point: Point | null) => onEdits(point === null ? null : { grip: point })
  const { size, held } = view.spec.item
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.makerImage(gameId, view.char, `${view.char}.png`), window.wb.makerJson(gameId, view.char, 'item.json')]).then(([url, json]) => {
      if (!alive) return
      setSrc(url)
      setSavedGrip(readGrip(json, size))
    }, () => { if (alive) { setSrc(null); setSavedGrip(null) } })
    return () => { alive = false }
  }, [gameId, view.char, size, version])
  const grip = held ? draft ?? savedGrip : null
  const interactive = editable && held
  if (src === null) return <div className="mk-empty">아직 결과가 없습니다</div>
  return <section aria-label="아이템 마무리" className="mk-item-output">
    <div className="light-views mk-view-switch" role="group" aria-label="아이콘 배율">
      {[1, 2, 4].map((value) => <Button key={value} pressed={scale === value} onClick={() => setScale(value)}>{value}배</Button>)}
    </div>
    <figure className="mk-figure">
      <figcaption className="caption">{scale}배 · {backdrop === 'light' ? '밝은' : '어두운'} 바탕</figcaption>
      <div className="mk-img-stage" data-backdrop={backdrop}>
        <svg width={size * scale} height={size * scale} viewBox={`0 0 ${size} ${size}`} aria-label={`${scale}배 · ${backdrop === 'light' ? '밝은' : '어두운'} 바탕 아이콘`}>
          <image href={src} width={size} height={size} style={{ imageRendering: 'pixelated' }} />
          {grip && <circle cx={grip[0] + 0.5} cy={grip[1] + 0.5} r={interactive ? 2 : 0.8} fill="none" stroke="#ff3b70" strokeWidth={interactive ? 0.7 : 0.5}
            role={interactive ? 'button' : undefined} aria-label={interactive ? '잡는 점' : undefined} aria-hidden={!interactive} tabIndex={interactive ? 0 : undefined}
            aria-description={interactive ? `그림에서 끌거나 방향키로 옮깁니다. 현재 ${grip[0]}, ${grip[1]}` : undefined}
            style={{ pointerEvents: interactive ? 'all' : 'none', cursor: interactive ? 'move' : undefined, touchAction: 'none' }}
            onPointerDown={(e) => {
              if (!interactive) return
              e.preventDefault()
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (!interactive || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect()
              if (rect) onGrip(pixelAt(e.clientX, e.clientY, rect, [size, size]))
            }}
            onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }}
            onKeyDown={(e) => {
              if (!interactive) return
              const delta: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
              const move = delta[e.key]
              if (!move) return
              e.preventDefault()
              onGrip(pixelPoint(grip[0] + move[0], grip[1] + move[1], [size, size]))
            }} />}
        </svg>
      </div>
    </figure>
    {held && <p className="caption">{grip ? `잡는 점 ${grip[0]}, ${grip[1]}` : '잡는 점이 없습니다.'}{editable && ' · 그림에서 끌거나 방향키로 옮기세요.'}</p>}
    {held && draft && <Button onClick={() => onGrip(null)}>잡는 점 되돌리기</Button>}
  </section>
}

/** Final presentations are registered by kind; character review keeps its existing controls. */
export const FINAL_OUTPUTS: { [K in ReadyAssetKind]: ComponentType<FinalOutputProps<K>> } = {
  character: ({ children }) => <>{children}</>,
  item: ItemOutput,
  prop: PropOutput,
  material: MaterialOutput,
  tileset: TilesetOutput,
  wall: WallOutput,
  map: MapOutput
}

export const OUTPUT_BACKDROPS: Record<ReadyAssetKind, boolean> = { character: true, item: true, prop: true, material: false, tileset: false, wall: false, map: false }

export function FinalOutput(props: FinalOutputProps) {
  // The spec discriminator selects the component and its matching view type.
  const Output = FINAL_OUTPUTS[kindOf(props.view.spec)] as ComponentType<FinalOutputProps>
  return <Output {...props} />
}
