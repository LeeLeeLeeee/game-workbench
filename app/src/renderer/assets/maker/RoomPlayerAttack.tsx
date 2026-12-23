import { useEffect, useState } from 'react'
import type { RoomPlayerAttackStatus } from '../../../shared/playAssets'
import type { CombatView } from '../../../shared/play/types'
import { errorText } from '../../input'
import { Button } from '../../ui'

export function RoomPlayerAttack({ gameId, character, view, disabled }: {
  gameId: string; character: string; view: CombatView; disabled: boolean
}) {
  const [status, setStatus] = useState<RoomPlayerAttackStatus | null>(null)
  const [creating, setCreating] = useState(false)
  const [problem, setProblem] = useState('')
  /** The motion just used: its button keeps its place, so the words beside it stay put. */
  const [made, setMade] = useState<RoomPlayerAttackStatus['motion']>(null)
  useEffect(() => {
    let request = 0
    const load = (): void => {
      const id = ++request
      void window.wb.roomPlayerAttack(gameId, character).then((next) => {
        if (id !== request) return
        setProblem('')
        setStatus(next)
      }).catch((error: unknown) => {
        if (id !== request) return
        setStatus(null)
        setProblem(errorText(error))
      })
    }
    load()
    const off = window.wb.onChanged(({ gameId: changedGame, scope }) => {
      if (gameId === changedGame && (scope === 'effects' || scope === 'assets' || scope === 'settings')) load()
    })
    return () => { request++; off() }
  }, [gameId, character])

  const create = async (): Promise<void> => {
    setProblem('')
    setCreating(true)
    try {
      const result = await window.wb.createRoomPlayerAttack(gameId, character, view)
      if (result.ok) {
        setMade(status?.motion ?? null)
        setStatus({ hasSkill: true, motion: null })
      }
      else setProblem(result.message)
    } catch (error) { setProblem(errorText(error)) } finally { setCreating(false) }
  }

  const motion = status?.motion ?? made
  return <div className="room-godot-line room-player-start room-player-attack">
    <span className="room-chip">주인공</span>
    <span role="status">{problem || (status ? `공격 ${status.hasSkill ? '있음' : '없음'}${status.missingFrames ? ' · 동작 프레임 정보 없음' : ''}` : '공격 확인 중…')}</span>
    {motion && <Button style={status?.motion ? undefined : { visibility: 'hidden' }} disabled={disabled || creating} onClick={() => void create()}>
      {creating ? '만드는 중…' : motion === '쏘기' ? '쏘기로 공격 만들기' : '공격 스킬 만들기'}
    </Button>}
  </div>
}
