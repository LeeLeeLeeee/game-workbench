import { useRef, useState } from 'react'
import type { RoomsPlay } from '../../../shared/contracts/maker'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { PlayStops } from './PlayStops'

export function useRoomsPlay({ gameId, available, start, blocked, settled, onRoomsChanged, onOpen, onNotice }: {
  gameId: string
  available: boolean
  start?: boolean
  blocked?: string
  /** Waits for what the screen is still saving; false when that failed, and the game does not start. */
  settled?: () => Promise<boolean>
  onRoomsChanged: () => void
  onOpen: (room: string) => void
  onNotice: (message: string) => void
}) {
  const inFlight = useRef(false)
  const [busy, setBusy] = useState('')
  const [stops, setStops] = useState<Extract<RoomsPlay, { ok: false }> | null>(null)

  async function play(skip?: string[]): Promise<void> {
    if (inFlight.current || blocked) return
    inFlight.current = true
    setStops(null)
    onNotice('')
    setBusy('방을 게임에 넣는 중')
    try {
      if (settled && !await settled()) return
      const result = await window.wb.makerRoomsPlay(gameId, undefined, skip)
      onRoomsChanged()
      if (!result.ok) {
        if (result.stopped.length) setStops(result)
        else onNotice(result.message)
        return
      }
      setBusy('Godot을 여는 중')
      const opened = await window.wb.playGodotScene(gameId, result.scene, start)
      if (opened.ok && result.startVersion) {
        const { room, version } = result.startVersion
        await window.wb.makerRoomCheck(gameId, room, version, { opened: true })
      }
      onNotice(opened.ok ? result.notes.join(' ') : opened.message ?? 'Godot 장면 열기 실패')
    } catch (reason) {
      onNotice(errorText(reason))
    } finally {
      inFlight.current = false
      setBusy('')
    }
  }

  return {
    button: <Button variant="primary" disabled={!!(busy || blocked) || !available} onClick={() => void play()}>{busy || blocked || 'Godot에서 해 보기'}</Button>,
    dialog: stops && <PlayStops gameId={gameId} play={stops} onClose={() => setStops(null)} onOpen={onOpen}
      onSkip={() => void play(stops.stopped.map(({ room }) => room))} />
  }
}
