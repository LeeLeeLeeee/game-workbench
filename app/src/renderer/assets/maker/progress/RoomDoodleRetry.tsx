import { useEffect, useMemo, useState } from 'react'
import type { MapSpecFile } from '../../../../shared/maker/files'
import type { MapAssets } from '../../../../shared/maker/map'
import { reconcileRoomDoodle, roomDoodleTerrains, type RoomDoodleDraft } from '../../../../shared/maker/roomDoodle'
import { errorText } from '../../../input'
import { Button } from '../../../ui'
import { RoomDoodleCanvas, useRoomDoodleUndo, useSavedRoomDoodle } from '../RoomDoodleCanvas'

export function RoomDoodleRetry({ gameId, char, spec, disabled, onDirty, onSaved }: {
  gameId: string
  char: string
  spec: MapSpecFile
  disabled: boolean
  onDirty: (dirty: boolean) => void
  onSaved: () => void | Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [assets, setAssets] = useState<MapAssets | null>(null)
  const [changed, setChanged] = useState<RoomDoodleDraft>()
  const undo = useRoomDoodleUndo()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)
  const { draft: saved, error, loading } = useSavedRoomDoodle(gameId, open ? char : undefined, spec.roomDoodle?.sha256)
  const { map } = spec
  const terrains = useMemo(() => roomDoodleTerrains(map.tilesets, assets?.tilesets ?? [], spec.criteria.palette.colors),
    [assets, map.tilesets, spec.criteria.palette.colors])

  useEffect(() => {
    if (!open) return
    let active = true
    void window.wb.makerMapAssets(gameId).then((result) => { if (active) setAssets(result) })
      .catch((failure: unknown) => { if (active) setMessage({ error: true, text: errorText(failure) }) })
    return () => { active = false }
  }, [gameId, open])

  useEffect(() => () => onDirty(false), [onDirty])

  if (map.view === 'quarter') return null
  const initial: RoomDoodleDraft = { size: map.size, view: map.view, tileSize: map.tileSize, tilesets: map.tilesets,
    terrains, cells: [], meanings: {} }
  const drawing = reconcileRoomDoodle(changed ?? saved ?? initial, map, terrains)
  const change = (draft: RoomDoodleDraft): void => {
    setChanged(draft)
    onDirty(true)
    setMessage(null)
  }
  const save = async (): Promise<void> => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await window.wb.makerSaveRoomDoodle(gameId, char, drawing.draft)
      if (!result.ok) {
        setMessage({ error: true, text: result.problems.map(({ message }) => message).join(' ') })
        return
      }
      await onSaved()
      setChanged(undefined)
      undo.reset()
      onDirty(false)
      setMessage({ error: false, text: '낙서를 저장했습니다. [다시 요청]을 누르면 이 판을 보냅니다.' })
    } catch (failure) {
      setMessage({ error: true, text: errorText(failure) })
    } finally {
      setBusy(false)
    }
  }

  return <details className="review-fold" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>방 배치 낙서 고치기</summary>
    {open && <>
      {error && <p role="alert">{error}</p>}
      {assets && !loading && <RoomDoodleCanvas draft={drawing.draft} terrains={terrains} missing={drawing.missing}
        disabled={disabled || busy} onChange={change} onStroke={(draft) => {
          undo.remember(drawing.draft)
          change(draft)
        }} canUndo={undo.canUndo} onUndo={() => {
          const previous = undo.take()
          if (previous) change({ ...previous, meanings: drawing.draft.meanings })
        }} />}
      {changed && <Button disabled={disabled || busy} onClick={() => void save()}>낙서 저장</Button>}
      {message && <p className="caption" role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    </>}
  </details>
}
