import { StageGrip, StageValue } from './RoomStageParts'

/** How far the sun goes between the darkest room and one as drawn, in CSS pixels. */
const SKY = 96
const DARK = 10
const level = (value: number) => Math.max(DARK, Math.min(100, Math.round(value / 5) * 5))

/** W163 I3: the room's brightness. The sun up is as drawn, down is night; the room changes while it is pulled. */
export function RoomSun({ brightness, saved, disabled, onPull, onChange }: {
  /** Shown now, while pulled. */
  brightness: number; saved: number; disabled: boolean; onPull: (brightness: number | null) => void; onChange: (brightness: number) => void
}) {
  const pulled = (dy: number) => level(saved - dy / SKY * (100 - DARK))
  const save = (next: number) => {
    onPull(null)
    if (next !== saved) onChange(next)
  }
  return <div className="room-sun" role="group" aria-label="방의 해">
    <div className="room-sun-sky" style={{ height: SKY }}>
      <StageGrip label={`해 · 방 밝기 ${brightness}%`} className="room-sun-disc" disabled={disabled} style={{ top: (100 - brightness) / (100 - DARK) * SKY }}
        onDrag={(_, dy) => onPull(pulled(dy))} onDrop={(_, dy) => save(pulled(dy))} onCancel={() => onPull(null)} onStep={(_, dy) => save(level(saved - dy * 5))} />
    </div>
    <StageValue label="방 밝기" value={brightness} text={`${brightness}%`} disabled={disabled}
      onChange={(value) => save(Math.max(DARK, Math.min(100, Math.round(value))))} />
  </div>
}
