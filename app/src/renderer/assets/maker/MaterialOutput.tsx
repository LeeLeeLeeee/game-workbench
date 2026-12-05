import { useEffect, useRef, useState } from 'react'
import { EDGE_LABELS, materialEdges, readMaterialOutput, type MaterialEdge, type MaterialOutput as Output, type MixedSeam } from '../../../shared/maker/material'
import { Button } from '../../ui'
import type { FinalOutputProps } from './FinalOutput'

// Consecutive values (including the wrap) show every ordered pair on either axis.
const mixedPatterns = [
  [0], [0, 0, 1, 1], [0, 0, 1, 0, 2, 1, 1, 2, 2], [0, 0, 1, 0, 2, 0, 3, 1, 1, 2, 1, 3, 2, 2, 3, 3],
]

const mixedSeamLabel = ({ axis, from, to, severity }: MixedSeam): string =>
  `${from}번 ${axis === 'horizontal' ? '오른쪽' : '아래'} ↔ ${to}번 ${axis === 'horizontal' ? '왼쪽' : '위'} · ${severity === 'fail' ? '실패' : severity === 'warning' ? '주의' : '통과'}`

export function MaterialOutput({ gameId, view, version, editable, edits, onEdits }: FinalOutputProps<'material'>) {
  const [src, setSrc] = useState<string | null>(null)
  const [output, setOutput] = useState<Output | null>(null)
  const [mode, setMode] = useState<'tiled' | 'mixed' | 'variants'>('tiled')
  const [variant, setVariant] = useState(0)
  const handles = useRef(new Map<MaterialEdge, SVGGElement>())
  const settings = view.spec.material
  const { tileSize: size, variants } = settings
  const edges = materialEdges(settings.repeat)
  const pattern = mode === 'mixed' && output?.mixedSeams ? mixedPatterns[variants - 1] : null
  const span = pattern ? (settings.repeat === 'both' ? Math.ceil(pattern.length / 2) : pattern.length) + 1 : 3
  const cols = settings.repeat === 'vertical' ? 1 : span
  const rows = settings.repeat === 'horizontal' ? 1 : span
  const margin = size / 4
  const band = size / 3
  const selected = edits !== null && 'edges' in edits ? edits.edges : []
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.makerImage(gameId, view.char, 'tiles.png'), window.wb.makerJson(gameId, view.char, 'material.json')]).then(([url, json]) => {
      if (!alive) return
      setSrc(url)
      setOutput(readMaterialOutput(json, settings))
    }, () => { if (alive) { setSrc(null); setOutput(null) } })
    return () => { alive = false }
  }, [gameId, view.char, settings, version])
  const toggle = (edge: MaterialEdge): void => {
    if (!editable || output === null) return
    const next = selected.includes(edge) ? selected.filter((id) => id !== edge) : [...selected, edge]
    onEdits(next.length === 0 ? null : { edges: next })
  }
  const failed = output?.seams.some((row) => row.some((edge) => !edge.ok)) ?? false
  const warning = output?.seams.flat().find((edge) => edge.severity === 'warning')
  const failedChecks = view.job.steps.find((step) => step.id === '05-material')?.checks.some((check) => !check.ok) ?? false
  const mixed = output?.mixedSeams
  const mixedFailure = mixed?.find((join) => join.severity === 'fail')
  const mixedWarning = mixed?.find((join) => join.severity === 'warning')
  const notice = (mode === 'mixed' ? mixedFailure ?? mixedWarning : mixedFailure)
  if (src === null) return <div className="mk-empty">아직 결과가 없습니다</div>
  return <section aria-label="재질 마무리" className="mk-material-output">
    <div className="light-views mk-view-switch" role="group" aria-label="재질 보기">
      <Button pressed={mode === 'tiled'} onClick={() => setMode('tiled')}>이어 붙이기</Button>
      {variants > 1 && <><Button pressed={mode === 'mixed'} onClick={() => setMode('mixed')}>섞어 붙이기</Button><Button pressed={mode === 'variants'} onClick={() => setMode('variants')}>변형 나란히</Button></>}
    </div>
    {variants > 1 && mode === 'tiled' && <label className="mk-material-choice">확인할 변형<select className="input" aria-label="확인할 변형" value={variant} onChange={(e) => setVariant(Number(e.target.value))}>{Array.from({ length: variants }, (_, i) => <option value={i} key={i}>{i + 1}번{output?.seams[i]?.some((edge) => !edge.ok || edge.severity === 'warning') ? ' · 이음새 확인' : ''}</option>)}</select></label>}
    <div className="mk-material-canvas">
      {mode !== 'variants' ? <svg viewBox={`${-margin} ${-margin} ${size * cols + margin * 2} ${size * rows + margin * 2}`} aria-label={`재질 ${cols}×${rows} ${mode === 'mixed' ? '섞어' : '반복'} 보기`}>
        {Array.from({ length: cols * rows }, (_, i) => {
          const x = i % cols
          const y = Math.floor(i / cols)
          const index = pattern ? pattern[(x + y) % pattern.length] : mode === 'mixed' ? i % variants : variant
          return <svg key={i} x={x * size} y={y * size} width={size} height={size} viewBox={`${index * size} 0 ${size} ${size}`} overflow="hidden"><image href={src} width={size * variants} height={size} /></svg>
        })}
        {mode === 'tiled' && edges.map((edge, index) => {
          const vertical = edge === 'left' || edge === 'right'
          const coordinate = (edge === 'left' || edge === 'top' ? 1 : 2) * size
          const seam = output?.seams[variant]?.find((item) => item.edge === edge)
          const isBad = seam?.ok === false
          const active = selected.includes(edge)
          const interactive = editable && output !== null
          return <g key={edge} ref={(el) => { if (el) handles.current.set(edge, el); else handles.current.delete(edge) }}
            data-failed={isBad} data-selected={active} role={interactive ? 'button' : undefined} tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? `${EDGE_LABELS[edge]} 이음새` : undefined} aria-pressed={interactive ? active : undefined}
            aria-description={interactive ? `현재 ${vertical ? '가로' : '세로'} 좌표 ${coordinate}. ${isBad ? '검사 실패' : seam?.severity === 'warning' ? '검사 주의' : '검사 통과'}. 누르면 수정 표시, 방향키로 다른 변을 고릅니다.` : undefined}
            style={{ pointerEvents: interactive ? 'all' : 'none', cursor: interactive ? 'pointer' : undefined }}
            onClick={() => toggle(edge)} onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(edge); return }
              const move = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
              if (!move) return
              e.preventDefault()
              handles.current.get(edges[(index + move + edges.length) % edges.length])?.focus()
            }}>
            <rect x={vertical ? coordinate - band / 2 : (cols === 3 ? size : 0)} y={vertical ? (rows === 3 ? size : 0) : coordinate - band / 2} width={vertical ? band : size} height={vertical ? size : band} fill="transparent" />
            <line className="mk-material-marker" x1={vertical ? coordinate : -margin * 0.8} x2={vertical ? coordinate : -margin * 0.2} y1={vertical ? -margin * 0.8 : coordinate} y2={vertical ? -margin * 0.2 : coordinate}
              stroke={active ? '#ffd24d' : isBad ? '#ff3b70' : seam?.severity === 'warning' ? '#e6a36b' : '#54c4b4'} vectorEffect="non-scaling-stroke" />
          </g>
        })}
      </svg> : <svg viewBox={`0 0 ${size * variants} ${size}`} aria-label="재질 변형 나란히 보기"><image href={src} width={size * variants} height={size} /></svg>}
    </div>
    <p role="status" className="caption">{output === null ? '검사 결과를 읽을 수 없습니다. 자세히를 확인하세요.'
      : notice?.severity === 'fail' ? `${mixedSeamLabel(notice)} · 고친 뒤 다시 검사하세요.`
      : failed ? mixed ? '반복 이음새를 고친 뒤 다시 검사하세요.' : '붉게 표시한 변을 살펴보세요. 이음새만 실패했다면 이유를 적고 확정할 수 있습니다.'
      : failedChecks ? '마무리 검사를 통과하지 못했습니다. 자세히를 확인하세요.'
      : notice ? mixedSeamLabel(notice) : warning?.detail ?? '모든 변형의 이음새가 이어집니다.'}</p>
    {editable && output && mode === 'tiled' && <p className="caption">가운데 타일의 변 근처를 누르거나 방향키와 Enter로 수정할 이음새를 표시하세요.</p>}
    <div className="mk-material-selection"><p className="caption" aria-live="polite">{selected.length > 0 ? `수정 표시: ${selected.map((edge) => EDGE_LABELS[edge]).join(', ')}` : '수정 표시 없음'}</p>
      {selected.length > 0 && <Button onClick={() => onEdits(null)}>표시 지우기</Button>}</div>
    {output && <details><summary>자세히</summary><ul>{mode === 'mixed' && mixed
      ? mixed.map((join) => <li key={`${join.axis}:${join.from}:${join.to}`}>{mixedSeamLabel(join)} · {join.score.toFixed(2)} / 1.00</li>)
      : output.seams[variant]?.map((edge) => <li key={edge.edge}>{EDGE_LABELS[edge.edge]}: {edge.score.toFixed(2)} / 1.00 · 색 차이 {edge.difference.toFixed(2)} · 내부 {edge.inside.toFixed(2)} · 허용값 {edge.threshold.toFixed(2)} · {edge.severity === 'warning' ? '주의' : edge.ok ? '통과' : '실패'}{edge.detail && ` · ${edge.detail}`}</li>)}</ul></details>}
  </section>
}
