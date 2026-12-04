import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import type { PropGlowSettings } from '../../../shared/maker/prop'
import type { RoomDoodleDraft } from '../../../shared/maker/roomDoodle'
import type { Point } from '../../../shared/maker/projection'
import { kindOf, type ReadyAssetKind } from '../../../shared/maker/kinds'
import type { FixEdits } from '../../../shared/maker/files'
import type { MakerViewOf } from '../../../shared/types'
import { Button } from '../../ui'
import { PropOutput } from './PropOutput'
import { MaterialOutput } from './MaterialOutput'
import { TilesetOutput } from './TilesetOutput'
import { WallOutput } from './WallOutput'
import { MapOutput } from './MapOutput'
import { GripMarker } from './GripMarker'
import { DirectionsOutput } from './DirectionsOutput'
import { PosesOutput } from './PosesOutput'
import { WeaponScalePreview } from './WeaponScalePreview'

export interface FinalOutputProps<K extends ReadyAssetKind = ReadyAssetKind> {
  gameId: string
  view: MakerViewOf<K>
  version: string | null
  controls: HTMLElement | null
  showPoses?: boolean
  showDirections?: boolean
  directionReview?: boolean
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
  const { size, held, madeFor } = view.spec.item
  const step = view.job.steps.find((step) => step.id === '05-item')
  const scaleCheck = step?.checks.find((check) => check.id === 'weaponScale')
  const heldPreview = step?.outputs.find(({ file }) => file === '05-item/review/held-character.png')?.file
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
  const gripCaption = <p className="caption">{grip ? `잡는 점 ${grip[0]}, ${grip[1]}` : '잡는 점이 없습니다.'}{editable && ' · 그림에서 끌거나 방향키로 옮기세요.'}</p>
  return <section aria-label="아이템 마무리" className={madeFor ? 'mk-item-output mk-weapon-output' : 'mk-item-output'}>
    <div className="light-views mk-view-switch" role="group" aria-label="아이콘 배율">
      {[1, 2, 4].map((value) => <Button key={value} pressed={scale === value} onClick={() => setScale(value)}>{value}배</Button>)}
    </div>
    <figure className="mk-figure">
      <figcaption className="caption">{scale}배 · {backdrop === 'light' ? '밝은' : '어두운'} 바탕</figcaption>
      <div className="mk-img-stage" data-backdrop={backdrop}>
        <svg width={size * scale} height={size * scale} viewBox={`0 0 ${size} ${size}`} aria-label={`${scale}배 · ${backdrop === 'light' ? '밝은' : '어두운'} 바탕 아이콘`}>
          <image href={src} width={size} height={size} style={{ imageRendering: 'pixelated' }} />
          {grip && <GripMarker grip={grip} size={size} interactive={interactive} onGrip={onGrip} />}
        </svg>
      </div>
    </figure>
    {held && (madeFor ? <div className="mk-weapon-grip">
      {gripCaption}
      <Button disabled={!draft} style={{ visibility: draft ? 'visible' : 'hidden' }} onClick={() => onGrip(null)}>잡는 점 되돌리기</Button>
    </div> : <>
      {gripCaption}
      {draft && <Button onClick={() => onGrip(null)}>잡는 점 되돌리기</Button>}
    </>)}
    {madeFor && <>
      <p className="caption mk-weapon-scale-note">{scaleCheck?.detail ?? '크기 측정값이 없습니다.'}</p>
      <WeaponScalePreview key={`${gameId}/${view.char}`} gameId={gameId} char={view.char} madeFor={madeFor}
        file={heldPreview} version={version} backdrop={backdrop} />
    </>}
  </section>
}

/** Final presentations are registered by kind; character review keeps its existing controls. */
export const FINAL_OUTPUTS: { [K in ReadyAssetKind]: ComponentType<FinalOutputProps<K>> } = {
  character: (props) => props.showDirections ? <DirectionsOutput {...props} /> : <>{props.children}</>,
  item: (props) => props.showPoses ? <PosesOutput {...props} /> : <ItemOutput {...props} />,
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
