import { useEffect, useState } from 'react'
import type { EffectBakeInput, EffectBakeStatus } from '../../shared/effectBake'
import { NumberInput } from '../gym/NumberInput'
import { Button } from '../ui'

export function EffectBakeCard({ gameId, effectId, dirty, revision, attacker }: {
  gameId: string; effectId: string; dirty: boolean; revision: string; attacker?: readonly string[]
}) {
  const [seed, setSeed] = useState(1)
  const [status, setStatus] = useState<{ key: string; value?: EffectBakeStatus; error?: string } | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const input = JSON.stringify({ effectId, seed, sampleMs: 16, paletteContext: { attacker } } satisfies EffectBakeInput)
  const key = JSON.stringify([gameId, revision, input])
  useEffect(() => {
    let active = true
    void window.wb.effectBakeStatus(gameId, JSON.parse(input) as EffectBakeInput).then((next) => {
      if (active) setStatus({ key, value: next })
    }).catch((error: unknown) => { if (active) setStatus({ key, error: String(error) }) })
    return () => { active = false }
  }, [gameId, input, key, refresh])

  const bake = async () => {
    setMessage('')
    setBusy(true)
    try {
      const result = await window.wb.bakeEffect(gameId, JSON.parse(input) as EffectBakeInput)
      if (result.ok) setRefresh((count) => count + 1)
      else setMessage(result.message)
    } catch (error) {
      setMessage(String(error))
    } finally {
      setBusy(false)
    }
  }
  const latest = status?.value?.latest
  const state = busy ? '굽는 중…' : dirty ? '변경을 저장하는 중'
    : key !== status?.key ? '굽기 기록 확인 중' : status.error ? '굽기 기록을 읽을 수 없음'
      : !latest ? '굽기 기록 없음' : status.value?.matches ? '지금 값과 같음' : '지금 값과 다름'
  const error = message || (status?.key === key ? status.error : undefined)

  return <section className="sk-card" aria-label="굽기">
    <h2 className="sk-card-title">굽기</h2>
    <label className="sk-value"><span>시드</span>
      <NumberInput value={seed} min={0} max={0xffffffff} label="굽기 시드" disabled={busy} onCommit={setSeed} />
    </label>
    <Button disabled={busy || dirty} onClick={() => void bake()}>Godot용 시트 굽기</Button>
    <p className="sk-meta" role="status">{state}</p>
    {latest && <>
      <p className="sk-meta">마지막으로 구운 시각 <time dateTime={latest.bakedAt}>{new Date(latest.bakedAt).toLocaleString()}</time></p>
      <ul className="sk-meta">
        {latest.layers.map((layer) => <li key={layer.id}>{layer.id} · {layer.frameCount}칸 · {layer.cellWidth}×{layer.cellHeight}px · 기준점 ({layer.anchor.x}, {layer.anchor.y})</li>)}
        {latest.warnings.map(({ layerId, reason }) => <li key={layerId}>{layerId} · {reason}</li>)}
      </ul>
    </>}
    {error && <p className="sk-problem" role="alert">{error}</p>}
  </section>
}
