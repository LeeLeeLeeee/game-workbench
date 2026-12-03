import { useEffect, useState } from 'react'
import type { MotionView, WeaponItem } from '../../../shared/types'
import { WEAPON_POSES, type HandFrame, type MotionHand, type WeaponPoint } from '../../../shared/weapon'
import { Button } from '../../ui'
import { useSheetBitmap, type HeldFrame } from '../sprite'

const poseLabel = { held: '들기', raised: '치켜들기', swing_a: '휘두르기 A', swing_b: '휘두르기 B' }
const layerLabel = { front: '몸 앞', back: '몸 뒤' }
const layers = ['front', 'back'] as const

export function useEquipment(gameId: string, character: string | null, weapons: WeaponItem[] | null, motion: MotionView | null, frame: number,
  onSaved: (motion: string, hand: MotionHand) => void) {
  const items = weapons ?? []
  const [selection, setSelection] = useState<string | null>(null)
  const [sheet, setSheet] = useState<{ item: string; image: string } | null>(null)
  const [draft, setDraft] = useState<{ motion: string; frames: MotionHand['frames'] } | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (character === null) return
    let active = true
    void window.wb.equipment(gameId).then((equipment) => {
      if (!active) return
      setSelection(Object.hasOwn(equipment.held, character) ? equipment.held[character] : null)
      setLoading(false)
    }, () => { if (active) setError('저장한 장비를 읽을 수 없습니다.') })
    return () => { active = false }
  }, [gameId, character])

  const item = items.find((candidate) => candidate.name === selection)
  useEffect(() => {
    if (!item) return
    let active = true
    void window.wb.getCharacter(gameId, item.name).then((view) => {
      if (!active) return
      const image = view?.motions.find((entry) => entry.file === `${item.dir}/${item.poseSet.sheet}`)?.sheet.image
      if (image) setSheet({ item: item.name, image })
      else setError('무기 자세 그림을 읽을 수 없습니다.')
    }, () => { if (active) setError('무기 자세 그림을 읽을 수 없습니다.') })
    return () => { active = false }
  }, [gameId, item])
  const bitmap = useSheetBitmap(sheet && sheet.item === item?.name ? sheet.image : null)
  const editing = draft !== null && draft.motion === motion?.name
  const frames = editing ? draft.frames : motion?.hand?.frames
  const hand = frames?.[frame] ?? null
  const held: HeldFrame | undefined = item && bitmap && hand
    ? { bitmap, size: item.size, cell: item.poseSet.poses[hand.pose], hand } : undefined
  const pad = character === null ? 1 : items.length ? Math.max(...items.map(({ size }) => size)) : 16

  const choose = async (name: string | null) => {
    if (character === null || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await window.wb.saveEquipment(gameId, character, name)
      if (result.ok) setSelection(name)
      else setError(result.message)
    } catch {
      setError('고른 무기를 저장할 수 없습니다.')
    } finally {
      setBusy(false)
    }
  }
  const start = () => {
    if (!motion) return
    setDraft({ motion: motion.name, frames: motion.hand?.frames.slice() ?? Array.from({ length: motion.sheet.frameCount }, () => null) })
  }
  const setFrame = (next: HandFrame | null) => {
    if (!editing || busy) return
    setDraft({ ...draft, frames: draft.frames.map((prev, i) => i === frame ? next : prev) })
  }
  const pick = (at: WeaponPoint) => setFrame({ pose: 'held', layer: 'front', ...hand, at })
  const save = async () => {
    if (character === null || !editing || busy) return
    const value: MotionHand = { version: 1, source: 'marked', frames: draft.frames }
    setBusy(true)
    setError('')
    try {
      const result = await window.wb.saveHand(gameId, character, draft.motion, value)
      if (!result.ok) { setError(result.message); return }
      onSaved(draft.motion, value)
      setDraft(null)
    } catch {
      setError('손 정보를 저장할 수 없습니다.')
    } finally {
      setBusy(false)
    }
  }
  const message = weapons === null ? '등록된 무기 목록을 읽을 수 없습니다.' : error
  return { items, item, held, pad, loading: loading || weapons === null, busy, error: message, hand, frames, editing, choose, start, pick, setFrame, save, cancel: () => setDraft(null) }
}

export function EquipmentPanel({ equipment, frame, count, onEdit }: {
  equipment: ReturnType<typeof useEquipment>; frame: number; count: number; onEdit: () => void
}) {
  const { items, item, loading, busy, error, hand, frames, editing, choose, setFrame, save, cancel } = equipment
  return <div className="review-side as-side">
    <section className="as-field">
      <label className="as-field">들 무기<select className="input" value={item?.name ?? ''} disabled={busy || loading}
        onChange={(event) => void choose(event.target.value || null)}>
        <option value="">없음</option>
        {items.map(({ name }) => <option key={name} value={name}>{name}</option>)}
      </select></label>
      <p aria-live="polite" className="caption as-color-line">{frame + 1}번 프레임 · {hand ? `${poseLabel[hand.pose]}, ${layerLabel[hand.layer]}` : '손 정보 없음'}</p>
      <p className="caption as-color-line">손 정보 {frames?.filter(Boolean).length ?? 0}/{count}</p>
      {editing ? <>
        <p className="caption">그림에서 무기를 쥘 위치를 누르세요.</p>
        <div className="as-section-head"><span className="caption">손 위치</span><span className="caption">{hand ? hand.at.join(', ') : '고르지 않음'}</span></div>
        <div className="as-fps" style={{ flexWrap: 'wrap' }} role="group" aria-label="무기 자세">
          {WEAPON_POSES.map((pose) => <Button key={pose} variant="segment" disabled={busy || !hand} pressed={hand?.pose === pose}
            onClick={() => hand && setFrame({ ...hand, pose })}>{poseLabel[pose]}</Button>)}
        </div>
        <div className="as-fps" role="group" aria-label="그리는 순서">
          {layers.map((layer) => <Button key={layer} variant="segment" disabled={busy || !hand} pressed={hand?.layer === layer}
            onClick={() => hand && setFrame({ ...hand, layer })}>{layerLabel[layer]}</Button>)}
        </div>
        <Button disabled={busy || frame === 0} onClick={() => setFrame(frames?.[frame - 1] ?? null)}>앞 프레임과 같게</Button>
        <Button disabled={busy || !hand} onClick={() => setFrame(null)}>이 프레임 손 정보 지우기</Button>
        <div className="as-fps">
          <Button variant="primary" disabled={busy} onClick={() => void save()}>저장</Button>
          <Button disabled={busy} onClick={cancel}>취소</Button>
        </div>
      </> : <Button disabled={busy} onClick={onEdit}>손 위치 고치기</Button>}
      {error && <p role="alert" className="animation-error">{error}</p>}
    </section>
  </div>
}
