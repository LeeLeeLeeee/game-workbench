import type { ReactNode } from 'react'
import type { CameraView } from '../../../shared/maker/kinds'
import { roomExitNames, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { exitPictureFits } from '../../../shared/maker/roomWalls'

import { RoomThumb } from './RoomThumb'

export interface RoomDoor { frame: string; openFrame: string }
export const NO_DOOR: RoomDoor = { frame: '', openFrame: '' }

/** Closed doors to choose from: one of each set, those drawn for this view first, then one-cell props. */
export function roomDoors(view: CameraView, choices: { frames: string[]; props: string[] }, props: RoomSnapshot['props']): { name: string; fits: boolean }[] {
  const sets = new Set<string>()
  const frames = choices.frames.flatMap((name) => {
    const { exitSet, exitState } = props[name]
    if (exitState && exitState !== 'closed') return []
    if (exitSet && sets.has(exitSet)) return []
    if (exitSet) sets.add(exitSet)
    return [{ name, fits: exitPictureFits(view, 'frame', props[name]) }]
  })
  return [...frames.sort((a, b) => Number(b.fits) - Number(a.fits)), ...choices.props.map((name) => ({ name, fits: true }))]
}

/** Doors are placed like everything else, from pictures under the room. */
export function RoomDoorDock({ map, choices, props, effects, placing, door, picked, disabled, onDoor, onPick, children }: {
  map: Pick<RoomPlacement, 'view' | 'exits' | 'size'>; choices: { frames: string[]; props: string[] }; props: RoomSnapshot['props']; effects?: RoomSnapshot['effects']
  placing: boolean; door: RoomDoor; picked: number | null; disabled: boolean
  onDoor: (door: RoomDoor) => void; onPick: (index: number) => void; children?: ReactNode
}) {
  const names = roomExitNames(map)
  return <section className="room-palette" aria-label="놓을 문">
    <div className="room-palette-list">
      <button type="button" className="room-palette-card" disabled={disabled} aria-label="새 출입구" aria-pressed={placing && !door.frame} onClick={() => onDoor(NO_DOOR)}>
        <span className="room-thumb room-thumb-empty" aria-hidden="true">그림 없음</span>
        <span className="room-palette-text"><strong>새 출입구</strong><span>뚫린 길</span></span>
      </button>
      {roomDoors(map.view, choices, props).map(({ name, fits }) => {
        const { image, displayName, exitFrame } = props[name]
        return <button key={name} type="button" className="room-palette-card" disabled={disabled} aria-label={`문 · ${displayName || name}`}
          aria-pressed={placing && door.frame === name} onClick={() => onDoor({ frame: name, openFrame: '' })}>
          {image && <RoomThumb display={props[name].display} image={image} size={48} />}
          <span className="room-palette-text"><strong>{displayName || name}</strong><span>{!fits ? '다른 시점 문' : exitFrame ? '문' : '한 칸 소품'}</span></span>
        </button>
      })}
      {map.exits.length > 0 && <span className="room-dock-line">놓은 출입구</span>}
      {map.exits.map((entry, index) => {
        const frame = entry.frame || entry.openFrame
        const image = (frame && props[frame]?.image) || (entry.markerEffect && effects?.[entry.markerEffect]?.image)
        const label = `${names[index]} · 칸 (${entry.cell.join(', ')})`
        return <button key={entry.id} type="button" className="room-palette-card" disabled={disabled} aria-label={label} aria-pressed={picked === index} onClick={() => onPick(index)}>
          {image ? <RoomThumb display={frame ? props[frame]?.display : undefined} image={image} size={48} /> : <span className="room-thumb room-thumb-empty" aria-hidden="true">그림 없음</span>}
          <span className="room-palette-text"><strong>{names[index]}</strong><span>칸 ({entry.cell.join(', ')})</span></span>
        </button>
      })}
    </div>
    {children}
  </section>
}
