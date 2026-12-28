import { useEffect, useMemo, useState } from 'react'
import type { PickupEffects } from '../../../shared/characterSettings'
import type { RoomItemImage, RoomSnapshot } from '../../../shared/maker/room'
import { PlayAddonUpdate } from '../../gym/PlayAddonUpdate'
import { errorText } from '../../input'
import type { WorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { useEffectClock } from '../effects/effectClock'
import { RoomLayeredProp } from './RoomLayeredProp'

function PickupThumb({ entry }: { entry: RoomItemImage }) {
  const clock = useEffectClock()
  const layers = useMemo(() => entry.layers?.map(layer => ({ ...layer, once: undefined })), [entry])
  useEffect(() => clock.play(true), [clock])
  if (!layers) return null
  const { image } = entry
  const zoom = 36 / Math.max(image.width, image.height)
  return <span className="room-pickup-thumb">
    <RoomLayeredProp layers={layers} fallback={image} sourceWidth={image.width} sourceHeight={image.height} clock={clock} playing
      x={0} y={0} at={[18 / zoom - image.width / 2, 18 / zoom - image.height / 2]} zoom={zoom} display={entry.display}
      opacity={1} lights={[]} brightness={100} lighting={0} />
  </span>
}

export function PickupEffect({ gameId, room, disabled, onNotice, query, asset, preview }: {
  query: WorkbenchQuery<PickupEffects>; asset?: string; preview?: (id: string) => void
  gameId: string; room: RoomSnapshot; disabled: boolean; onNotice: (text: string) => void
}) {
  const { data, error, reload } = query
  const [target, setItem] = useState('@default')
  const [busy, setBusy] = useState(false)
  if (error) return <p className="room-sound-hint" role="alert">{error}</p>
  if (!data) return null
  const { items = {}, effects = {} } = room
  const item = asset ?? target
  const base = data['@default']
  const chosen = Object.hasOwn(data, item) ? data[item] : undefined
  const save = async (value: string) => {
    setBusy(true)
    try {
      await window.wb.savePickupEffect(gameId, item, value === '@inherit' ? undefined : value || null)
      reload()
    } catch (error) {
      onNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const value = chosen === undefined && item !== '@default' ? '@inherit' : chosen ?? ''
  const inherited = base ? effects[base]?.displayName ?? base : '없음'
  const addon = Object.values(data).some(Boolean) && <PlayAddonUpdate gameId={gameId} feature="actionEffect" compact />
  if (asset) return <div className="room-popup-row">
    <strong>주우면</strong>
    <span className="room-picks room-pickup-choices" role="group" aria-label="주우면">
      {['@inherit', '', ...Object.keys(effects)].map(id => {
        const effect = effects[id === '@inherit' ? base ?? '' : id]
        const name = id === '@inherit' ? '게임 기본 · ' + inherited : id ? effect.displayName ?? id : '없음'
        const show = () => preview?.(id === '@inherit' ? base ?? '' : id)
        return <button type="button" key={id} aria-pressed={id === value} title={name} disabled={disabled || busy}
          onMouseEnter={show} onFocus={event => { if (event.currentTarget.matches(':focus-visible')) show() }} onClick={() => { if (id !== value) void save(id) }}>
          {effect && <PickupThumb entry={effect} />}{name}
        </button>
      })}
    </span>
    <span className="room-reason">모든 방에 바로 저장 · 되돌리려면 이전 선택을 다시 누르세요</span>{addon}
  </div>
  return <>
    <div className="room-sound-card room-pickup-effect">
      <strong>줍기 이펙트 · 모든 방에 바로 저장</strong>
      <label>아이템<select aria-label="줍기 이펙트를 쓸 대상" value={item} disabled={busy || disabled} onChange={e => setItem(e.target.value)}>
        <option value="@default">게임 기본</option>
        {Object.entries(items).map(([id, entry]) => <option key={id} value={id}>{entry.displayName ?? id}</option>)}
      </select></label>
      <label>이펙트<select aria-label="줍기 이펙트" value={value}
        disabled={busy || disabled} onChange={e => void save(e.target.value)}>
        {item !== '@default' && <option value="@inherit">게임 기본 · {inherited}</option>}
        <option value="">없음</option>
        {chosen && !effects[chosen] && <option value={chosen}>{chosen} · 그림 없음</option>}
        {Object.entries(effects).map(([id, entry]) => <option key={id} value={id}>{entry.displayName ?? id}</option>)}
      </select></label>
    </div>
    {addon}
  </>
}
