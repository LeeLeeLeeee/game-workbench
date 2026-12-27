import { useRef, type ReactNode } from 'react'
import type { RoomPlacement } from '../../../shared/maker/room'

const groups = [
  { label: '그림', layers: [
    ['ground', '지형 바닥'], ['outside', '방 밖 바닥'], ['back', '방 그림 뒤'], ['wall', '벽'],
    ['prop', '소품'], ['actor', '캐릭터·아이템·이펙트'], ['exit', '출입구'], ['height', '높은 바닥·계단'], ['front', '방 그림 앞']
  ] },
  { label: '조명', layers: [['light', '조명 미리보기']] },
  { label: '안내선', layers: [
    ['pass', '통행 기호와 닫힌 경계'], ['hatch', '갈 수 없는 칸'],
    ['feet', '발밑 점', true], ['collision', '충돌', true], ['viewport', '게임 화면', true]
  ] }
] as const

export type RoomLayer = typeof groups[number]['layers'][number][0]
export type RoomLayersState = Record<RoomLayer, { visible: boolean; opacity: number }>

const quarterLayers = new Set<RoomLayer>(['outside', 'wall', 'light', 'height'])

const defaultHidden = new Set<RoomLayer>(['pass', 'feet', 'collision', 'viewport'])

export function isRoomLayerLocked(id: RoomLayer, baked: boolean): boolean {
  return baked && id !== 'pass' && id !== 'viewport'
}

export function defaultRoomLayers(pass: boolean): RoomLayersState {
  const shown = { visible: true, opacity: 100 }
  const hidden = { visible: false, opacity: 100 }
  return {
    ground: shown, outside: shown, back: shown, wall: shown, prop: shown, actor: shown, exit: shown,
    height: shown, front: shown, light: shown, hatch: shown, pass: pass ? shown : hidden,
    feet: hidden, collision: hidden, viewport: hidden
  }
}

export function RoomLayers({ lighting, layers, onChange, view, hasHeight, baked, forceViewport }: {
  lighting?: ReactNode
  layers: RoomLayersState; onChange: (layers: RoomLayersState) => void; view: RoomPlacement['view']; hasHeight: boolean; baked: boolean; forceViewport: boolean
}) {
  const dock = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  const close = () => {
    if (dock.current) dock.current.open = false
    summary.current?.focus()
  }
  const shownGroups = groups.map(({ label, layers }) => ({
    label, rows: layers.filter(([id]) =>
      (view === 'quarter' || !quarterLayers.has(id) || (view === 'side' && id === 'light')) && (view !== 'side' || id !== 'hatch') && (hasHeight || id !== 'height'))
  })).filter(({ rows }) => rows.length > 0)
  const hidden = shownGroups.reduce((count, { rows }) => count + rows.filter(([id]) =>
    !defaultHidden.has(id) && !isRoomLayerLocked(id, baked) && (!layers[id].visible || layers[id].opacity === 0)).length, 0)
  return <details className="room-layers" ref={dock} onKeyDown={(event) => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return
    event.stopPropagation()
    close()
  }}>
    <summary ref={summary}>레이어{hidden > 0 && ` · ${hidden}개 숨김`}</summary>
    <div className="room-layer-shade" onClick={close} />
    <div className="room-layer-list">
      {baked && <p className="caption">잠김 · 게임에 넣은 방 그림에 합쳐짐</p>}
      {shownGroups.map(({ label, rows }) => <fieldset key={label}>
        <legend>{label}</legend>
        {label === '조명' && lighting}
        {rows.map(([id, name, toggleOnly]) => {
          const viewportRequired = id === 'viewport' && forceViewport
          const { opacity } = layers[id]
          const visible = layers[id].visible || viewportRequired
          const disabled = isRoomLayerLocked(id, baked) || viewportRequired
          return <div className="room-layer" key={id}>
            <button type="button" aria-label={name} aria-pressed={visible} disabled={disabled}
              onClick={() => onChange({ ...layers, [id]: { visible: !visible, opacity } })}>
              <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor">
                <path d="M1.5 10S4.5 4.5 10 4.5s8.5 5.5 8.5 5.5-3 5.5-8.5 5.5S1.5 10 1.5 10Z" />
                <circle cx="10" cy="10" r="2.5" />
                {!visible && <path d="m3 3 14 14" strokeWidth="2" />}
              </svg>
              {name}
            </button>
            {!toggleOnly && <label>
              <input type="range" min="0" max="100" aria-label={`${name} 불투명도`} disabled={disabled || !visible}
                value={opacity} onChange={(event) => onChange({ ...layers, [id]: { visible, opacity: event.currentTarget.valueAsNumber } })} />
              <span>{opacity}%</span>
            </label>}
          </div>
        })}
      </fieldset>)}
    </div>
  </details>
}
