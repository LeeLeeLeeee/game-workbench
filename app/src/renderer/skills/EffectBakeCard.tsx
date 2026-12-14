import { useEffect, useState } from 'react'
import type { EffectBakeInput, EffectBakeStatus } from '../../shared/effectBake'

interface EffectBake {
  state: string
  latest: EffectBakeStatus['latest'] | undefined
  readError: string | undefined
}

export function useEffectBake({ gameId, effectId, dirty, revision, seed = 1, attacker }: {
  gameId: string; effectId: string; dirty: boolean; revision: string; seed?: number; attacker?: readonly string[]
}): EffectBake {
  const [status, setStatus] = useState<{ key: string; value?: EffectBakeStatus; error?: string } | null>(null)
  const input = JSON.stringify({ effectId, seed, sampleMs: 16, paletteContext: { attacker } } satisfies EffectBakeInput)
  const key = JSON.stringify([gameId, revision, input])
  useEffect(() => {
    let active = true
    void window.wb.effectBakeStatus(gameId, JSON.parse(input) as EffectBakeInput).then((next) => {
      if (active) setStatus({ key, value: next })
    }).catch((error: unknown) => { if (active) setStatus({ key, error: String(error) }) })
    return () => { active = false }
  }, [gameId, input, key])

  const latest = status?.value?.latest
  const state = dirty ? '저장 중'
    : key !== status?.key ? '굽기 기록 확인 중' : status.error ? '굽기 기록 읽기 실패'
      : !latest ? '굽기 기록 없음' : status.value?.matches ? '현재 값과 같음' : '현재 값과 다름'
  return { state, latest, readError: status?.key === key ? status.error : undefined }
}

export function EffectBakeBody({ bake }: { bake: EffectBake }) {
  const { latest } = bake
  return <>
    <p className="sk-meta" role="status">{bake.state}</p>
    {latest && <>
      <p className="sk-meta">마지막으로 구운 시각 <time dateTime={latest.bakedAt}>{new Date(latest.bakedAt).toLocaleString()}</time></p>
      <ul className="sk-meta">
        {latest.layers.map((layer) => <li key={layer.id}>{layer.id} · {layer.frameCount}칸 · {layer.cellWidth}×{layer.cellHeight}px · 기준점 ({layer.anchor.x}, {layer.anchor.y})</li>)}
        {latest.warnings.map(({ layerId, reason }) => <li key={layerId}>{layerId} · {
          reason === '피격자 색을 실행 중에 결정하는 층입니다.' ? '피격자 색은 실행 중에 정합니다.' : reason
        }</li>)}
      </ul>
    </>}
    {bake.readError && <p className="sk-problem" role="alert">{bake.readError}</p>}
  </>
}

export function EffectBakeCard(props: { gameId: string; effectId: string; dirty: boolean; revision: string; seed?: number; attacker?: readonly string[] }) {
  const bake = useEffectBake(props)
  return <section className="sk-card" aria-label="굽기">
    <h2 className="sk-card-title">굽기</h2>
    <EffectBakeBody bake={bake} />
  </section>
}
