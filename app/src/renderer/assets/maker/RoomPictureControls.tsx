import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { SpriteSheet } from '../../../shared/contracts/assets'
import { isDesignBackground, type MapPicture } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomBackground, RoomPictureFrom, RoomPictureImage, RoomPlacement, RoomSnapshot } from '../../../shared/maker/room'
import { Button } from '../../ui'
import type { StageBounds, StageBox } from '../../ui/StageOverlay'
import { dragPictureEdge, pictureBrightness, pictureLayer, pictureSpeed, resizePicture, type PictureEdge } from './pictureEdit'
import { RoomThumb } from './RoomThumb'
import { RoomPopup, StageGrip, StageValue } from './RoomStageParts'

export const roomPictureDrag = 'application/x-workbench-room-picture'
export type RoomPictureCard = { app?: string; key: string; name: string; from: RoomPictureFrom; hash?: string; libraryId?: string; exportVersion?: number; layers?: RoomBackground['layers']; sheet?: SpriteSheet | null; prop?: string }

/** What can be put behind or in front of the room: the backgrounds aixel sent, the game's flowing props and the room's design. */
export function useRoomPictureCards(gameId: string, room: Pick<RoomSnapshot, 'props'>, map: Pick<RoomPlacement, 'pictures'>, shown: boolean): RoomPictureCard[] {
  const [backgrounds, setBackgrounds] = useState<(RoomBackground & { sheet: SpriteSheet | null })[]>([])
  useEffect(() => {
    if (!shown) return
    let live = true, loading = false
    let previous = ''
    async function refresh() {
      if (loading) return
      loading = true
      try {
        const list = await window.wb.makerRoomBackgrounds(gameId)
        const signature = JSON.stringify(list)
        if (!live || signature === previous) return
        const cards = await Promise.all(list.map(async (background) => ({
          ...background, sheet: await window.wb.aixelImage(gameId, { path: background.path, frameWidth: 0, frameHeight: 0, frameCount: 1 })
        })))
        if (live) setBackgrounds(cards)
        previous = signature
      } catch {
        // Retry on the next refresh if an export was being written.
      } finally { loading = false }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 2500)
    return () => { live = false; window.removeEventListener('focus', refresh); window.clearInterval(timer) }
  }, [gameId, shown])
  return [
    ...backgrounds.map(({ app, hash, libraryId, assetId, name, sheet, exportVersion, layers }) => {
      const placed = map.pictures?.find(row => row.background?.assetId === assetId)?.background
      const newer = placed && exportVersion && placed.exportVersion < exportVersion
      return { key: assetId, app, hash, libraryId, exportVersion, name: newer ? name + ' · 새 판으로 바꾸기' : name, from: { background: assetId }, sheet, layers }
    }),
    ...Object.entries(room.props).filter(([, prop]) => prop.folder && prop.layers).sort(([a], [b]) => a.localeCompare(b))
      .map(([name, prop]) => ({ key: `prop:${name}`, name: prop.displayName || name, from: { prop: name }, prop: name })),
    { key: 'concept', name: '디자인 그림 전체', from: 'concept' },
    ...(map.pictures?.some(({ id }) => isDesignBackground(id)) ? [] : [{ key: 'design', name: '디자인 그림을 방 배경으로', from: 'design' as const }])
  ]
}

export function RoomPictureDock({ preferred, cards, room, pictures, sources, name, active, disabled, busy, problem, onPick, onAdd, onDragCard, children }: {
  preferred?: string; cards: RoomPictureCard[]; room: Pick<RoomSnapshot, 'props' | 'placement'>
  pictures: readonly MapPicture[]; sources: Record<string, RoomPictureImage>; name: (id: string) => string; active: string | null
  disabled: boolean; busy: boolean; problem: string
  onPick: (id: string) => void; onAdd: (from?: RoomPictureFrom, replaceId?: string) => void; onDragCard: (card: RoomPictureCard | null) => void
  children?: ReactNode
}) {
  const single = (card: RoomPictureCard) => room.placement.view !== 'side' || !card.layers?.length
  const [choice, setChoice] = useState<{ id: string; key: string }>()
  const candidates = (id: string) => sources[id]?.chooseBackground ? cards.filter(card =>
    card.libraryId && single(card) && (card.hash === sources[id].hash || (card.exportVersion ?? 0) > 1)) : []
  const options = active ? candidates(active) : []
  const newer = (source?: MapPicture['singleBackground']) => source && cards.find(card =>
    card.key === source.assetId && card.libraryId === source.libraryId && single(card) &&
    card.exportVersion && card.exportVersion > source.exportVersion)
  const update = newer(pictures.find(row => row.id === active)?.singleBackground) ??
    options.find(card => choice?.id === active && choice.key === card.key)
  return <section className="room-palette" aria-label="놓을 방 그림">
    <div className="room-dock-side">
      <Button disabled={disabled || busy} onClick={() => onAdd()}>그림 가져오기</Button>
      {active && options.length > 0 && <select aria-label="원본 배경 고르기" disabled={disabled || busy}
        value={update?.key ?? ''} onChange={event => setChoice({ id: active, key: event.target.value })}>
        <option value="">원본 배경 고르기</option>
        {options.map(card => <option key={card.key} value={card.key}>{card.name} · {card.exportVersion}판</option>)}
      </select>}
      {update && active && <Button disabled={disabled || busy} onClick={() => onAdd(update.from, active)}>새 판으로 바꾸기</Button>}
      {children}
    </div>
    <div className="room-palette-list">
      {cards.map((card) => {
        const { key, sheet, prop } = card
        const another = single(card) && pictures.some(row => row.singleBackground?.assetId === key)
        const image = prop ? room.props[prop]?.image : undefined
        return <button key={key} type="button" className="room-palette-card" disabled={disabled || busy} draggable={!disabled && !busy}
          aria-current={key === preferred} style={key === preferred ? { order: -1 } : undefined}
          title="방에 끌어 놓기" onClick={() => onAdd(card.from)}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'copy'
            event.dataTransfer.setData(roomPictureDrag, key)
            onDragCard(card)
          }} onDragEnd={() => onDragCard(null)}>
          {sheet ? <span className="room-thumb"><img src={sheet.image} style={{ imageRendering: sheet.display ? 'auto' : undefined }} alt="" draggable={false} /></span>
            : image ? <RoomThumb image={image} display={prop ? room.props[prop]?.display : undefined} size={48} /> : <span className="room-thumb room-thumb-empty" aria-hidden="true">디자인</span>}
          <span className="room-palette-text"><strong>{card.name}</strong>{key === preferred && <span>고른 배경</span>}{another && <span>추가로 놓기</span>}{prop && <span>흐르는 그림</span>}</span>
        </button>
      })}
      {pictures.length > 0 && <span className="room-dock-line">놓은 그림</span>}
      {pictures.map(({ id, layer, singleBackground, display }) => <button key={id} type="button" className="room-palette-card" aria-label={name(id)} aria-pressed={id === active} onClick={() => onPick(id)}>
        {sources[id]?.image && <RoomThumb image={sources[id].image} display={display === 'smooth' ? display : undefined} size={48} />}
        <span className="room-palette-text"><strong>{name(id)}</strong><span>{layer === 'back' ? '방 뒤' : '방 앞'}{(newer(singleBackground) || candidates(id).length > 0) && ' · 새 판 있음'}</span></span>
      </button>)}
    </div>
    {problem && <p className="room-dock-problem" role="alert">{problem}</p>}
  </section>
}

const edges: readonly [PictureEdge, string][] = [['left', '왼쪽 가장자리'], ['right', '오른쪽 가장자리'], ['top', '위쪽 가장자리'], ['bottom', '아래쪽 가장자리']]
const drawnWidth = (picture: MapPicture, image: { width: number }): number => (picture.crop?.[2] ?? image.width) / (picture.resolution ?? 1)
const speedText = (value: number): string => value === 0 ? '화면에 붙어 있음' : value === 1 ? '방과 함께 움직임' : `화면이 1칸 가면 ${value}칸`
/** The speed arrow's length at a value of 1, and what stays when the picture does not move at all. */
const SPEED_REACH = 90
const SPEED_REST = 34

/** The frame, its grips and the bar of the picture picked on the stage. */
export function PictureBrightness({ value = 100, mixed, disabled, onChange }: {
  value?: number; mixed?: boolean; disabled: boolean; onChange: (value: number) => void
}) {
  const change = (level: number) => onChange(Math.max(0, Math.min(100, Math.round(level))))
  return <>
    배경 밝기
    <Button aria-label="배경 어둡게" disabled={disabled || value === 0} onClick={() => change(value - 10)}>−</Button>
    <StageValue label="배경 밝기" value={value} text={mixed ? '겹마다 다름' : value + '%'} disabled={disabled} onChange={change} />
    <Button aria-label="배경 밝게" disabled={disabled || value === 100} onClick={() => change(value + 10)}>+</Button>
  </>
}

export function RoomPictureControls({ picture, shown, source, name, box, zoom, bounds, disabled, onDraft, onChange, onRemove, onKeyDown, onSpeed }: {
  /** `picture` as it was before the drag, `shown` as the drag has it now. */
  picture: MapPicture; shown: MapPicture; source: RoomPictureImage; name: string; box: StageBox; zoom: number; bounds: StageBounds; disabled: boolean
  onDraft: (picture: MapPicture | null) => void; onChange: (picture: MapPicture) => void; onRemove: () => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  /** The speed is being pulled: the stage lets the picture drift as the screen would. */
  onSpeed: (active: boolean) => void
}) {
  const [grip, setGrip] = useState<PictureEdge | 'corner' | 'speed' | null>(null)
  const [detail, setDetail] = useState(false)
  const grab = (next: NonNullable<typeof grip>, change: (dx: number, dy: number) => MapPicture, step: (dx: number, dy: number) => MapPicture) => {
    const finish = () => {
      setGrip(null)
      onSpeed(false)
      onDraft(null)
    }
    return {
      disabled, onCancel: finish,
      onDrag: (dx: number, dy: number) => {
        setGrip(next)
        onSpeed(next === 'speed')
        onDraft(change(dx, dy))
      },
      onDrop: (dx: number, dy: number) => {
        finish()
        const changed = change(dx, dy)
        if (changed !== picture) onChange(changed)
      },
      onStep: (dx: number, dy: number) => {
        const changed = step(dx, dy)
        if (changed !== picture) onChange(changed)
      }
    }
  }
  const { image } = source
  const left = Math.max(0, box.x), right = Math.min(bounds.width, box.x + box.width)
  const top = Math.max(0, box.y), bottom = Math.min(bounds.height, box.y + box.height)
  const middle: Point = [(left + right) / 2, (top + bottom) / 2]
  const speed = shown.parallax ?? 1
  const width = Math.round(box.width / zoom), height = Math.round(box.height / zoom)
  const reach = SPEED_REST + speed * SPEED_REACH
  const speedAt: Point = [middle[0] - (SPEED_REST + SPEED_REACH) / 2, Math.min(middle[1] + 40, bounds.height - 40)]
  const cut = shown.crop && `${shown.crop[2]}×${shown.crop[3]}만 씀`
  const live = grip === 'corner' ? `${width}×${height}px` : grip === 'speed' || !grip ? '' : shown.repeat ? '옆으로 이어짐' : cut ?? '그림 전체'
  // Half a grip's size: around a small picture the grips stand outside it, or none of it is left to drag.
  const asideX = box.width < 72 ? 12 : 0, asideY = box.height < 72 ? 12 : 0
  const place: Record<PictureEdge, { left: number; top: number; width?: number; height?: number }> = {
    left: { left: box.x - asideX, top, height: bottom - top }, right: { left: box.x + box.width + asideX, top, height: bottom - top },
    top: { left, top: box.y - asideY, width: right - left }, bottom: { left, top: box.y + box.height + asideY, width: right - left }
  }
  const seen = { left: box.x >= -2, right: box.x + box.width <= bounds.width + 2, top: box.y >= -2, bottom: box.y + box.height <= bounds.height + 2 }
  return <>
    <span className="room-picture-frame" aria-hidden="true" data-repeat={shown.repeat} style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />
    {edges.filter(([edge]) => seen[edge] && (!picture.prop || edge === 'left' || edge === 'right')).map(([edge, label]) => {
      const sideways = edge === 'left' || edge === 'right'
      const pull = (delta: number) => dragPictureEdge(picture, image, edge, delta)
      return <StageGrip key={edge} className="room-picture-edge" style={{ ...place[edge], cursor: sideways ? 'ew-resize' : 'ns-resize' }}
        label={`${label} · ${sideways ? picture.prop ? '밖으로 끌면 이어짐' : '밖으로 끌면 이어지고 안으로 끌면 잘림' : '안으로 끌면 잘림'}`}
        {...grab(edge, (dx, dy) => pull((sideways ? dx : dy) / zoom), (dx, dy) => pull(!sideways ? dy : dx * (edge === 'left' ? -1 : 1) > 0 ? dx * 9 : dx))} />
    })}
    {!picture.prop && seen.right && seen.bottom && <StageGrip className="room-picture-corner" label="모서리 · 끌면 크기가 바뀜"
      style={{ left: box.x + box.width + asideX, top: box.y + box.height + asideY }}
      {...grab('corner', (dx) => resizePicture(picture, image, drawnWidth(picture, image) + dx / zoom), (dx) => resizePicture(picture, image, drawnWidth(picture, image) + dx * 4))} />}
    {live && <span className="room-picture-live" role="status" style={{ left: middle[0], top: middle[1] }}>{live}</span>}
    <StageGrip className="room-picture-speed" label={`움직이는 빠르기 · ${speedText(speed)}`} style={{ left: speedAt[0], top: speedAt[1], width: reach }}
      {...grab('speed', (dx) => pictureSpeed(picture, (picture.parallax ?? 1) + dx / SPEED_REACH), (dx) => pictureSpeed(picture, (picture.parallax ?? 1) + dx * 0.05))} />
    <StageValue label="움직이는 빠르기" value={speed} text={speedText(speed)} disabled={disabled}
      style={{ left: speedAt[0], top: speedAt[1] + 22 }} onChange={(value) => onChange(pictureSpeed(picture, value))} />
    {!grip && <RoomPopup box={box} bounds={bounds} label="고른 것" onKeyDown={onKeyDown}>
      <div className="room-popup-row">
        <strong className="room-picked-name">{name}</strong>
        <span className="room-seg" role="group" aria-label="그림 자리">
          {(['back', 'front'] as const).map((layer) => <button key={layer} type="button" disabled={disabled} aria-pressed={picture.layer === layer}
            onClick={() => onChange(pictureLayer(picture, layer))}>{layer === 'back' ? '뒤에 두기' : '앞에 두기'}</button>)}
        </span>
        <Button aria-pressed={!!picture.repeat} disabled={disabled} onClick={() => {
          const { repeat, ...rest } = picture
          onChange(repeat ? rest : { ...rest, repeat: 'x' })
        }}>옆으로 잇기</Button>
        <Button aria-pressed={picture.lit === false} disabled={disabled} onClick={() => onChange({ ...picture, lit: picture.lit === false })}>빛 안 받기</Button>
        <Button disabled={disabled} onClick={onRemove}>빼기</Button>
        <Button aria-expanded={detail} onClick={() => setDetail(!detail)}>자세히</Button>
      </div>
      {picture.layer === 'back' && <div className="room-popup-row">
        <PictureBrightness value={picture.brightness} disabled={disabled} onChange={value => onChange(pictureBrightness(picture, value))} />
      </div>}
      {detail && <div className="room-popup-row">
        <Button disabled={disabled || picture.order === 0} onClick={() => onChange({ ...picture, order: picture.order - 1 })}>한 겹 뒤로</Button>
        <Button disabled={disabled || picture.order === 3} onClick={() => onChange({ ...picture, order: picture.order + 1 })}>한 겹 앞으로</Button>
        <Button aria-pressed={picture.display === 'smooth'} disabled={disabled} onClick={() => {
          const { display, resolution: _, ...rest } = picture
          onChange(display === 'smooth' ? rest : { ...rest, display: 'smooth' })
        }}>매끄럽게</Button>
        <span className="room-reason">{picture.order + 1}번째 겹{cut && ` · ${cut}`}</span>
        {([0, 1] as const).map((axis) => <StageValue key={axis} label={axis === 0 ? '왼쪽 X' : '위쪽 Y'} value={picture.at[axis]} disabled={disabled}
          text={`${axis === 0 ? 'X' : 'Y'} ${picture.at[axis]}`} onChange={(value) => {
            const at: Point = [...picture.at]
            at[axis] = Math.round(value)
            onChange({ ...picture, at })
          }} />)}
        {picture.prop ? <span className="room-reason">{width}×{height}px</span>
          : <StageValue label="가로 크기" value={width} text={`${width}×${height}px`} disabled={disabled} onChange={(value) => {
            const changed = resizePicture(picture, image, value)
            if (changed !== picture) onChange(changed)
          }} />}
      </div>}
    </RoomPopup>}
  </>
}
