import { useState } from 'react'
import { SPAWN_GAP, type MapSpawn } from '../../../shared/maker/map'
import type { RoomSnapshot } from '../../../shared/maker/room'
import { roomAssetName, RoomThumb } from './RoomThumb'
import { StageGrip, StageValue } from './RoomStageParts'
import { spawnCount, spawnGap } from './spawnEdit'

const THUMB = 26
/** Drawn width between two pictures for half a second. */
const HALF = 5
const same = (a: MapSpawn, b: MapSpawn) => a.gapMs === b.gapMs && a.list.length === b.list.length && a.list.every((name, at) => name === b.list[at])

/** The enemies of a 등장 위치 in the order they come. The line's end sets how many, the space between two how long apart. */
export function RoomSpawnLine({ spawn, room, disabled, change }: {
  spawn: MapSpawn; room: RoomSnapshot; disabled: boolean; change: (next: MapSpawn) => void
}) {
  const [pulled, setPulled] = useState<MapSpawn | null>(null)
  const shown = pulled ?? spawn
  const space = shown.gapMs / SPAWN_GAP.step * HALF
  const save = (next: MapSpawn) => {
    setPulled(null)
    if (!same(next, spawn)) change(next)
  }
  const longer = (dx: number) => spawnCount(spawn, spawn.list.length + dx / (THUMB + spawn.gapMs / SPAWN_GAP.step * HALF))
  const apart = (dx: number) => spawnGap(spawn, spawn.gapMs + dx / HALF * SPAWN_GAP.step)
  const seconds = `${shown.gapMs / 1000}초`
  return <div className="room-spawn" role="group" aria-label="차례로 나오는 적">
    <div className="room-spawn-line">
      {shown.list.map((name, at) => {
        const image = room.actors[name]?.image, title = roomAssetName(room, { kind: 'actor', name })
        return <span key={at} className="room-spawn-one">
          {at > 0 && (at === 1 ? <StageGrip label={`그림 사이 · ${seconds}`} className="room-spawn-gap" style={{ width: space }} disabled={disabled}
            onDrag={(dx) => setPulled(apart(dx))} onDrop={(dx) => save(apart(dx))} onCancel={() => setPulled(null)}
            onStep={(dx) => save(spawnGap(spawn, spawn.gapMs + dx * SPAWN_GAP.step))} />
            : <span className="room-spawn-gap" style={{ width: space }} />)}
          <button type="button" className="room-spawn-enemy" disabled={disabled || shown.list.length === 1} aria-label={`${at + 1}번째 · ${title} · 빼기`} title={`${at + 1}번째 · ${title} · 누르면 빼기`}
            onClick={() => save({ ...spawn, list: spawn.list.filter((_, index) => index !== at) })}>
            {image ? <RoomThumb display={room.actors[name].display} image={image} size={THUMB - 2} /> : '?'}</button>
        </span>
      })}
      <StageGrip label={`줄 끝 · ${shown.list.length}마리`} className="room-spawn-end" disabled={disabled}
        onDrag={(dx) => setPulled(longer(dx))} onDrop={(dx) => save(longer(dx))} onCancel={() => setPulled(null)}
        onStep={(dx) => save(spawnCount(spawn, spawn.list.length + dx))} />
    </div>
    <StageValue label="나오는 수" value={shown.list.length} text={`${shown.list.length}마리`} disabled={disabled} onChange={(count) => save(spawnCount(spawn, count))} />
    <StageValue label="나오는 간격" value={shown.gapMs / 1000} text={shown.nextWhenLeft === undefined ? `${seconds}마다` : `최소 ${seconds} · ${shown.nextWhenLeft}마리 이하`} disabled={disabled} onChange={(value) => save(spawnGap(spawn, value * 1000))} />
  </div>
}
