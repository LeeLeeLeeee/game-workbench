import type { RoomImage } from '../../../shared/maker/roomGround'
import { RoomThumb } from './RoomPlacementPanel'

export interface RoomPick { value: string; label: string; image?: RoomImage; color?: string; disabled?: boolean; title?: string }

/** One of a few things, all in sight: pictures where there are pictures, words otherwise. */
export function RoomPicks({ label, value, picks, disabled, onPick }: {
  label: string; value: string; picks: readonly RoomPick[]; disabled: boolean; onPick: (value: string) => void
}) {
  return <span className="room-picks" role="group" aria-label={label} data-value={value}>
    {picks.map((pick) => <button key={pick.value} type="button" data-pick={pick.value} disabled={disabled || pick.disabled} aria-pressed={pick.value === value}
      aria-label={pick.label} title={pick.title ?? pick.label} onClick={() => { if (pick.value !== value) onPick(pick.value) }}>
      {pick.image && <RoomThumb image={pick.image} size={30} />}
      {pick.color && <span className="room-swatch" style={{ backgroundColor: pick.color }} />}
      {!pick.image && <span>{pick.label}</span>}
    </button>)}
  </span>
}
