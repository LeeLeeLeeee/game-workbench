import { useEffect, useId, useRef, useState } from 'react'
import type { MapPass } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { roomActorFoot, type RoomItem, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { Button } from '../../ui'

export type RoomAsset = { kind: RoomItem['kind']; name: string }
export function roomAssetName(room: RoomSnapshot, { kind, name }: RoomAsset): string {
  return (kind === 'prop' ? room.props[name] : kind === 'item' ? room.items?.[name] : room.actors[name])?.displayName || name
}

export const roomAssetDrag = 'application/x-workbench-room-asset'

const passes: Record<MapPass, string> = { walk: '걸음', block: '막힘', platform: '발판' }

const roomScales = [[0.5, '½배'], [1, '1배'], [2, '2배']] as const

export function RoomScale({ label, value, disabled, onChange }: {
  label: string; value: number; disabled: boolean; onChange: (scale: number) => void
}) {
  return <label>{label} <select value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))}>
    {!roomScales.some(([scale]) => scale === value) && <option value={value} disabled>{value}배 (저장된 값)</option>}
    {roomScales.map(([scale, name]) => <option key={scale} value={scale}>{name}</option>)}
  </select></label>
}

export function RoomAssetList({ room, selected, disabled, onSelect, onDragEnd }: {
  room: RoomSnapshot; selected: RoomAsset | null; disabled: boolean
  onSelect: (asset: RoomAsset) => void; onDragEnd: () => void
}) {
  return <>
    {(['actor', 'prop', 'item'] as const).map((kind) => {
      const names = kind === 'prop' ? Object.keys(room.props).filter((name) => room.props[name].folder)
        : Object.keys(kind === 'actor' ? room.actors : room.items ?? {})
      return <section className="room-assets" key={kind}>
        <h2>{kind === 'actor' ? '등록 캐릭터' : kind === 'item' ? '등록 아이템' : '등록 프롭'}</h2>
        {names.length === 0 && <span>없음</span>}
        {names.sort().map((name) => <Button key={name} disabled={disabled} draggable={!disabled}
          aria-pressed={selected?.kind === kind && selected.name === name}
          onClick={() => onSelect({ kind, name })}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'copy'
            event.dataTransfer.setData(roomAssetDrag, name)
            onSelect({ kind, name })
          }} onDragEnd={onDragEnd}>{roomAssetName(room, { kind, name })}</Button>)}
      </section>
    })}
  </>
}

export function RoomItemFields({ map, room, item, at, move, change, front, duplicate, remove, disabled }: {
  map: RoomPlacement; room: RoomSnapshot; item: RoomItem; at?: Point; disabled: boolean
  move: (at: Point) => void; change: (next: RoomPlacement) => void; front: (next: boolean) => void; duplicate: () => void; remove: () => void
}) {
  const prop = item.kind === 'prop' ? map.props[item.index] : undefined
  const actor = item.kind === 'actor' ? map.actors[item.index] : undefined
  const asset = actor && Object.hasOwn(room.actors, actor.asset) && room.actors[actor.asset]
  const foot = actor && asset && roomActorFoot(map, actor.asset, asset.anchor)
  const image = asset && asset.image
  const scale = prop?.scale ?? actor?.scale ?? 1
  const setProp = (patch: Partial<RoomPlacement['props'][number]>) => change({
    ...map, props: map.props.map((value, index) => index === item.index ? { ...value, ...patch } : value)
  })
  const setActor = (patch: Partial<RoomPlacement['actors'][number]>) => change({
    ...map, actors: map.actors.map((value, index) => index === item.index ? { ...value, ...patch } : value)
  })
  if (!prop && !actor && !map.items?.[item.index]) return null
  return <div className="room-fields">
    {at && (['X', 'Y'] as const).map((axis, index) => <label key={axis}>{axis} (px)
      <input aria-label={`발밑 ${axis}`} type="number" step={1} key={at[index]} defaultValue={at[index]} disabled={disabled}
        onBlur={(event) => {
          const value = event.currentTarget.valueAsNumber
          if (!Number.isInteger(value) || value === at[index]) return
          move(index === 0 ? [value, at[1]] : [at[0], value])
        }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
    </label>)}
    {(prop || actor) && <RoomScale label="배치 배율" value={scale} disabled={disabled} onChange={(next) => {
      if (prop) setProp({ scale: next })
      else setActor({ scale: next })
    }} />}
    {actor && <ActorTag tag={actor.tag} disabled={disabled} onChange={(tag) => setActor({ tag })} />}
    {actor && image && foot && <details>
      <summary>발밑 다시 찍기</summary>
      <div className="room-foot-editor">
        <canvas ref={(canvas) => {
          canvas?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
        }} aria-label="발밑을 찍을 캐릭터 그림" width={image.width} height={image.height}
          onClick={(event) => {
            if (disabled) return
            const bounds = event.currentTarget.getBoundingClientRect()
            const x = Math.round((event.clientX - bounds.left) * image.width / bounds.width)
            const y = Math.round((event.clientY - bounds.top) * image.height / bounds.height)
            change({ ...map, feet: { ...map.feet, [actor.asset]: [x, y] } })
          }} />
        <span className="room-foot" style={{ left: `${foot[0] / image.width * 100}%`, top: `${foot[1] / image.height * 100}%` }} />
      </div>
      <p>{foot.join(', ')} px</p>
    </details>}
    {prop && <label>통행 <select value={prop.pass ?? (map.view === 'side' ? 'walk' : 'block')} disabled={disabled}
      onChange={(event) => setProp({ pass: event.target.value as MapPass })}>
      {(Object.keys(passes) as MapPass[]).filter((pass) => map.view === 'side' || pass !== 'platform')
        .map((pass) => <option key={pass} value={pass}>{passes[pass]}</option>)}
    </select></label>}
    {prop && map.view === 'side' && <label><input type="checkbox" checked={!!prop.front} disabled={disabled}
      onChange={(event) => front(event.target.checked)} />캐릭터 앞에 그리기</label>}
    <div><Button disabled={disabled} onClick={duplicate}>복제</Button> <Button disabled={disabled} onClick={remove}>빼기</Button></div>
  </div>
}

const actorTags = [
  ['', '없음'], ['player', '주인공 시작'], ['enemy', '적'], ['boss', '보스'], ['treasure', '보물'],
  ['spawn', '등장 위치 (기존)'], ['prop', '프롭'], ['item', '아이템']
] as const

export function roomActorTagName(tag: string): string {
  return actorTags.find(([id]) => id === tag)?.[1] ?? tag
}

function ActorTag({ tag, disabled, onChange }: { tag: string; disabled: boolean; onChange: (tag: string) => void }) {
  const builtin = actorTags.some(([id]) => id === tag)
  const [custom, setCustom] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (custom) input.current?.focus() }, [custom])
  const mode = custom || !builtin ? ':custom' : tag
  return <>
    <label>꼬리표 <select value={mode} disabled={disabled} onChange={(event) => {
      const next = event.target.value
      setCustom(next === ':custom')
      if (next !== ':custom') onChange(next)
    }}>
      {actorTags.filter(([id]) => !['spawn', 'prop', 'item'].includes(id) || id === tag)
        .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      <option value=":custom">직접 적기</option>
    </select></label>
    {mode === ':custom' && <label>직접 적는 꼬리표 <input ref={input} key={tag} defaultValue={builtin ? '' : tag} disabled={disabled}
      onBlur={(event) => {
        const next = event.currentTarget.value.trim()
        if (next !== tag && (next || !builtin)) onChange(next)
      }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>}
  </>
}

export function RoomExitFields({ id, frame, openFrame, choices, open, hasOpenFrame, disabled, onId, onFrame, onOpen, onNewProp, displayName, remove }: {
  id: string; frame: string; openFrame: string; choices: { frames: string[]; props: string[] }; open: boolean; hasOpenFrame: boolean; disabled: boolean
  onId: (id: string) => void; onFrame: (key: 'frame' | 'openFrame', name: string) => void; onOpen: (open: boolean) => void; onNewProp?: () => void; remove?: () => void
  displayName: (name: string) => string | undefined
}) {
  const hintId = useId()
  const hasChoices = choices.frames.length > 0 || choices.props.length > 0
  const options = (names: string[]) => names.map((name) => {
    const title = displayName(name)
    return <option key={name} value={name}>{title && title !== name ? title + ' · ' + name : name}</option>
  })
  return <div className="room-fields">
    <label>출구 이름 <input aria-label="출구 이름" key={id} defaultValue={id} disabled={disabled}
      onBlur={(event) => { if (event.target.value !== id) onId(event.target.value.trim()) }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
    {(['frame', 'openFrame'] as const).map((key) => {
      const selected = key === 'frame' ? frame : openFrame
      const missing = selected && !choices.frames.includes(selected) && !choices.props.includes(selected)
      const label = key === 'frame' ? '닫힌 문틀' : '열린 문틀'
      const descriptionId = hintId + '-' + key
      return <label key={key} className="room-material-select">{label}
        <select aria-label={label} aria-describedby={selected ? descriptionId : undefined} value={selected} disabled={disabled || (!hasChoices && !selected)}
          onChange={(event) => onFrame(key, event.target.value)}>
          <option value="">문틀 없음</option>
          {missing && <option value={selected}>{selected}</option>}
          {choices.frames.length > 0 && <optgroup label="문틀 프롭">{options(choices.frames)}</optgroup>}
          {choices.props.length > 0 && <optgroup label="일반 1×1 프롭 · 문틀용인지 확인하세요">{options(choices.props)}</optgroup>}
        </select>
        {selected && <small id={descriptionId}>{displayName(selected) || selected}</small>}
      </label>
    })}
    <p className="room-tool-hint">문틀은 한 칸(1×1) 프롭으로 만듭니다. 닫힌 모습과 열린 모습을 따로 만들어 등록한 뒤 각각 고르세요.</p>
    {onNewProp && <Button variant="text" disabled={disabled} onClick={onNewProp}>문틀 프롭 만들기</Button>}
    {!hasChoices && <p className="room-tool-hint">문틀 없이도 출구를 놓을 수 있습니다.</p>}
    <label><input type="checkbox" checked={open} disabled={disabled || !hasOpenFrame} onChange={(event) => onOpen(event.target.checked)} />열린 모습</label>
    {!hasOpenFrame && hasChoices && <p className="room-tool-hint">열린 문틀을 고르면 열린 모습을 볼 수 있습니다.</p>}
    {remove && <Button disabled={disabled} onClick={remove}>출구 빼기</Button>}
  </div>
}
