import { useEffect, useState } from 'react'
import type { EffectBakeInput, EffectBakePreview, EffectBakeStatus } from '../../shared/effectBake'
import { NumberInput } from '../gym/NumberInput'
import { Button } from '../ui'

/** Baking an effect into a Godot sheet: the seed, the bake itself, and what the last bake says against the current values. */
export interface EffectBake {
  seed: number; setSeed: (seed: number) => void
  busy: boolean
  /** Off while baking or while a change is not saved yet. */
  canBake: boolean
  bake: () => void
  /** 굽기 기록 없음, 지금 값과 같음, 지금 값과 다름, … */
  state: string
  latest: EffectBakeStatus['latest'] | undefined
  preview: EffectBakePreview | undefined
  error: string | undefined
  /** The last 굽기 that ran and failed (cleared when the next starts). */
  failure: string
  /** The bake record could not be read (no 굽기 ran). */
  readError: string | undefined
}

export function useEffectBake({ gameId, effectId, dirty, revision, attacker }: {
  gameId: string; effectId: string; dirty: boolean; revision: string; attacker?: readonly string[]
}): EffectBake {
  const [seed, setSeed] = useState(1)
  const [status, setStatus] = useState<{ key: string; value?: EffectBakeStatus; error?: string } | null>(null)
  const [message, setMessage] = useState('')
  const [resultPreview, setResultPreview] = useState<{ key: string; value: EffectBakePreview }>()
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

  const bake = async (): Promise<void> => {
    setMessage('')
    setResultPreview(undefined)
    setBusy(true)
    try {
      const result = await window.wb.bakeEffect(gameId, JSON.parse(input) as EffectBakeInput)
      if (result.ok) {
        setStatus({ key, value: { latest: result.record, matches: true } })
        setResultPreview({ key, value: result.preview })
        setRefresh(count => count + 1)
      } else setMessage(result.message)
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
  const readError = status?.key === key ? status.error : undefined
  return { seed, setSeed, busy, canBake: !busy && !dirty, bake: () => void bake(), state, latest,
    preview: resultPreview?.key === key ? resultPreview.value : undefined,
    error: message || readError, failure: message, readError }
}

/** The bake's seed, state and last record; `button` keeps its 굽기 button and error (the panel over a skill sheet). */
export function EffectBakeBody({ bake, button }: { bake: EffectBake; button: boolean }) {
  const { latest, preview } = bake
  return <>
    <label className="sk-value"><span>시드</span>
      <NumberInput value={bake.seed} min={0} max={0xffffffff} label="굽기 시드" disabled={bake.busy} onCommit={bake.setSeed} />
    </label>
    {button && <Button disabled={!bake.canBake} onClick={bake.bake}>Godot용 시트 굽기</Button>}
    <p className="sk-meta" role="status">{bake.state}</p>
    {preview?.emptyReason && <p className="sk-problem" role="status">구운 그림이 비어 있습니다 · {preview.emptyReason}</p>}
    {preview?.layers.map(layer => <figure key={layer.id} className="sk-meta">
      <img src={layer.image} alt={`구운 그림 · ${layer.id}`} style={{
        maxWidth: '100%', maxHeight: 160, imageRendering: layer.pixelated ? 'pixelated' : 'auto'
      }} />
      <figcaption>{layer.id}</figcaption>
    </figure>)}
    {latest && <>
      <p className="sk-meta">마지막으로 구운 시각 <time dateTime={latest.bakedAt}>{new Date(latest.bakedAt).toLocaleString()}</time></p>
      <ul className="sk-meta">
        {latest.layers.map((layer) => <li key={layer.id}>{layer.id} · {layer.frameCount}칸 · {layer.cellWidth}×{layer.cellHeight}px · 기준점 ({layer.anchor.x}, {layer.anchor.y})</li>)}
        {latest.warnings.map(({ layerId, reason }) => <li key={layerId}>{layerId} · {reason}</li>)}
      </ul>
    </>}
    {/* The page shows a failure at its side panel's top, over the help and any tab (V2 review P2-1). */}
    {button && bake.error && <p className="sk-problem" role="alert">{bake.error}</p>}
  </>
}

export function EffectBakeCard(props: { gameId: string; effectId: string; dirty: boolean; revision: string; attacker?: readonly string[] }) {
  const bake = useEffectBake(props)
  return <section className="sk-card" aria-label="굽기">
    <h2 className="sk-card-title">굽기</h2>
    <EffectBakeBody bake={bake} button />
  </section>
}
