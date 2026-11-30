import { useEffect, useRef, useState } from 'react'
import { islandSize, maskAt, readTilesetOutput, tileDimensions, tilePosition, tilesetCanvas, tilesetMasks, type TilesetOutput as Output, type TilesetSide } from '../../../shared/maker/tileset'
import { Button } from '../../ui'
import type { FinalOutputProps } from './FinalOutput'
import { NoTilesetVariants, TilesetVariantReview } from './TilesetVariantReview'
import { checkIssues } from './ReviewNotes'

export function TilesetOutput({ gameId, view, version, editable, edits, onEdits }: FinalOutputProps<'tileset'>) {
  const settings = view.spec.tileset
  const [src, setSrc] = useState<string | null>(null)
  const [island, setIsland] = useState<string | null>(null)
  const [harmonized, setHarmonized] = useState<string | null>(null)
  const [lower, setLower] = useState<string | null>(null)
  const [showChanges, setShowChanges] = useState(false)
  const [variants, setVariants] = useState<string | null>(null)
  const [output, setOutput] = useState<Output | null>(null)
  const [mode, setMode] = useState<'island' | 'sheet' | 'variants'>('island')
  const [variantSide, setVariantSide] = useState<TilesetSide | null>(null)
  const [focused, setFocused] = useState(0)
  const [hovered, setHovered] = useState<number | null>(null)
  const handles = useRef(new Map<number, SVGRectElement>())
  const selected = edits !== null && 'tiles' in edits ? edits.tiles : []
  const [w, h] = tileDimensions(settings)
  const [iw, ih] = tilesetCanvas(settings)
  const masks = tilesetMasks(settings.layout)
  const columns = settings.layout === 16 ? 4 : 8
  const rows = Math.ceil(settings.layout / columns)
  const step = view.job.steps.find((step) => step.id === '05-tileset')
  const failed = step?.checks.filter((check) => !check.ok) ?? []
  const marking = editable && !(failed.length === 1 && failed[0].id === 'aseprite')
  const canRequestVariants = editable && (settings.layout === 16 || settings.variantPatch === true)
  /** Where the failed checks point (U-format issues, G-073): per tile, for the tile under the pointer. */
  const tileIssues = (index: number): string => {
    const words = failed.flatMap((check) => (check.issues ?? []).filter((issue) => issue.tile === index)
      .map((issue) => [issue.color, issue.material && `${issue.material === 'upper' ? '위' : '아래'} 재질로 읽힘`].filter(Boolean).join(' ')))
    const unique = [...new Set(words)].filter((w) => w !== '')
    if (unique.length === 0) return words.length > 0 ? ' · 검사에 걸림' : ''
    return ` · 검사에 걸린 색: ${unique.slice(0, 4).join(', ')}${unique.length > 4 ? ` 외 ${unique.length - 4}색` : ''}`
  }
  const cell = (index: number): number => index === -1 ? 47 : index
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.makerImage(gameId, view.char, 'tiles.png'), window.wb.makerImage(gameId, view.char, '05-tileset/review/island.png'), window.wb.makerJson(gameId, view.char, 'tileset.json'), window.wb.makerImage(gameId, view.char, '05-tileset/review/harmonized.png'), window.wb.makerImage(gameId, view.char, 'lower.png'), window.wb.makerImage(gameId, view.char, 'variants.png')]).then(([sheet, review, json, changes, background, strip]) => {
      if (!alive) return
      setSrc(sheet); setIsland(review); setOutput(readTilesetOutput(json, settings)); setHarmonized(changes); setLower(background); setVariants(strip)
    }, () => { if (alive) { setSrc(null); setIsland(null); setOutput(null); setHarmonized(null); setLower(null); setVariants(null) } })
    return () => { alive = false }
  }, [gameId, view.char, settings, version])
  const toggle = (index: number): void => {
    if (!marking || output === null) return
    const next = selected.includes(index) ? selected.filter((n) => n !== index) : [...selected, index]
    onEdits(next.length ? { tiles: next } : null)
  }
  if (src === null) return <div className="mk-empty">아직 결과가 없습니다</div>
  const bad = new Set(output?.mismatches.flatMap((m) => [m.a, m.b]) ?? [])
  const shown = hovered ?? focused
  const picture = showChanges ? harmonized : island
  const label = (index: number): string => index === -1 ? '아래 재질' : `타일 ${index + 1}`
  const tileLine = (index: number): string => `${label(index)} · 가로 ${cell(index) % columns} 세로 ${Math.floor(cell(index) / columns)}${index === -1 ? '' : ` · 연결 값 ${masks[index]} (${masks[index].toString(2).padStart(settings.layout === 16 ? 4 : 8, '0')})`}${tileIssues(index)}`
  const tileIndices = [...masks.keys(), ...(settings.layout === 47 ? [-1] : [])]
  const [cols, islandRows] = islandSize(settings.layout)
  const indexAt = (x: number, y: number): number => {
    const mask = maskAt(settings.layout, x, y)
    return mask === null ? -1 : masks.indexOf(mask)
  }
  const lines = [] as { key: string; points: string }[]
  for (let y = 0; y < islandRows; y++) {
    for (let x = 0; x < cols; x++) {
      const a = indexAt(x, y)
      for (const direction of ['right', 'bottom'] as const) {
        if (direction === 'right' && x + 1 >= cols || direction === 'bottom' && y + 1 >= islandRows) continue
        const b = indexAt(x + Number(direction === 'right'), y + Number(direction === 'bottom'))
        if (!output?.mismatches.some((m) => m.a === a && m.b === b && m.direction === direction)) continue
        const [px, py] = tilePosition(settings, x, y)
        const points = settings.view === 'quarter'
          ? direction === 'right' ? `${px + w},${py + h / 2} ${px + w / 2},${py + h}` : `${px},${py + h / 2} ${px + w / 2},${py + h}`
          : direction === 'right' ? `${px + w},${py} ${px + w},${py + h}` : `${px},${py + h} ${px + w},${py + h}`
        lines.push({ key: `${x}-${y}-${direction}`, points })
      }
    }
  }
  return <section aria-label="타일셋 마무리" className="mk-tileset-output">
    {output && <p role="status" className="caption">바닥 변형 위 {output.variants?.upper ?? 0}장 · 아래 {output.variants?.lower ?? 0}장 · 비율은 바닥 변형에서</p>}
    <div className="light-views mk-view-switch" role="group" aria-label="타일셋 보기"><Button pressed={mode === 'island'} onClick={() => setMode('island')}>이어 붙인 섬</Button><Button pressed={mode === 'sheet'} onClick={() => setMode('sheet')}>타일 모음</Button>{output && <Button pressed={mode === 'variants'} onClick={() => setMode('variants')}>바닥 변형</Button>}{mode === 'island' && harmonized && <Button pressed={showChanges} onClick={() => setShowChanges(!showChanges)}>고친 경계 보기</Button>}</div>
    {mode === 'variants' && output && (output.variants && step && lower && variants
      ? <TilesetVariantReview key={`${view.char}-${step.attempt}-${JSON.stringify(output.variants.weights)}`} gameId={gameId} char={view.char}
          attempt={step.attempt} settings={settings} variants={output.variants} atlas={src} lower={lower} strip={variants} editable={editable}
          side={variantSide ?? (output.variants.upper ? 'upper' : 'lower')} onSide={setVariantSide} />
      : output.variants ? <p className="caption">바닥 변형 그림을 읽을 수 없습니다.</p> : <>
          <NoTilesetVariants side="upper" editable={canRequestVariants} />
          <NoTilesetVariants side="lower" editable={canRequestVariants} />
        </>)}
    {mode !== 'variants' && <div className="mk-tileset-canvas">
      {mode === 'island' ? <svg viewBox={`-1 -1 ${iw + 2} ${ih + 2}`} role="img" aria-label="이어 붙인 섬">
        {picture && <image href={picture} width={iw} height={ih} />}
        {lines.map((line) => <polyline key={line.key} points={line.points} fill="none" stroke="#ff3b70" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
      </svg> : <svg viewBox={`-1 -1 ${w * columns + 2} ${h * rows + 2}`} aria-label="타일 모음과 수정 표시">
        {masks.map((_, index) => <svg key={index} x={index % columns * w} y={Math.floor(index / columns) * h} width={w} height={h} viewBox={`${index % 8 * w} ${Math.floor(index / 8) * h} ${w} ${h}`}><image href={src} width={w * 8} height={h * Math.ceil(settings.layout / 8)} /></svg>)}
        {settings.layout === 47 && lower && <image href={lower} x={7 * w} y={5 * h} width={w} height={h} />}
        {[...masks.map((mask, index) => ({ mask, index })), ...(settings.layout === 47 ? [{ mask: null, index: -1 }] : [])].map(({ mask, index }) => <rect key={index} ref={(el) => { if (el) handles.current.set(index, el); else handles.current.delete(index) }} x={cell(index) % columns * w} y={Math.floor(cell(index) / columns) * h} width={w} height={h}
          fill={selected.includes(index) ? '#ffd24d44' : 'transparent'} stroke={selected.includes(index) ? '#ffd24d' : bad.has(index) ? '#ff3b70' : '#667985'} strokeWidth={selected.includes(index) || bad.has(index) ? 2 : 0.5} vectorEffect="non-scaling-stroke"
          role="button" tabIndex={focused === index ? 0 : -1} aria-label={`${label(index)}, 가로 ${cell(index) % columns} 세로 ${Math.floor(cell(index) / columns)}`} aria-pressed={selected.includes(index)} aria-disabled={!marking || output === null}
          aria-description={`${mask === null ? '아래 재질' : `연결 값 ${mask.toString(2).padStart(settings.layout === 16 ? 4 : 8, '0')}`}. ${bad.has(index) ? '경계 검사 실패.' : ''} 방향키로 이동하고 Enter로 수정 표시합니다.`}
          onPointerEnter={() => setHovered(index)} onPointerLeave={() => setHovered(null)} onFocus={() => { setFocused(index); setHovered(null) }} onClick={() => { setFocused(index); toggle(index) }} onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(index); return }
            const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key]
            if (!move) return
            e.preventDefault()
            const next = cell(index) + move
            if (next < 0 || next >= (settings.layout === 47 ? 48 : 16)) return
            handles.current.get(next === 47 ? -1 : next)?.focus()
          }}><title>{mask === null ? '아래 재질' : `${label(index)} · 연결 값 ${mask} (${mask.toString(2).padStart(settings.layout === 16 ? 4 : 8, '0')})`}</title></rect>)}
      </svg>}
    </div>}
    <p role="status" className="caption">{output === null ? '검사 결과를 읽을 수 없습니다. 자세히를 확인하세요.' : output.mismatches.length ? `맞지 않는 경계 ${output.mismatches.length}쌍 · 붉은 표시를 확인하세요.` : '모든 이웃 타일의 경계가 이어집니다.'}</p>
    {failed.some((check) => check.issues?.length) && <section aria-label="검사에 걸린 곳" className="mk-tileset-issues">{checkIssues(failed, 'tileset')}</section>}
    {mode === 'island' && output?.harmonized && <p className="caption">에이전트가 경계를 {output.harmonized.changedPixels}칸 고쳤습니다{showChanges ? ' · 분홍색이 고친 위치입니다.' : ''}</p>}
    {/* Every tile's line sits hidden in the same grid cell, so the cell keeps the longest one's height and what is below
        does not move between tiles, however the line wraps (U2 review P3-3). */}
    {mode === 'sheet' && <div className="mk-tile-line">
      <output className="caption" aria-label="타일 연결 값" aria-live="polite">{tileLine(shown)}</output>
      {[...new Set(tileIndices.map(tileLine))].map((line) => <span key={line} className="caption mk-tile-sizer" aria-hidden="true">{line}</span>)}
    </div>}
    {marking && mode !== 'variants' && <p className="caption">타일 모음에서 누르거나 방향키와 Enter로 고칠 타일을 표시하세요.</p>}
    <div className="mk-material-selection"><p className="caption" aria-live="polite">{selected.length ? `수정 표시 ${selected.map(label).join(', ')}` : '수정 표시 없음'}</p>{selected.length > 0 && <Button onClick={() => onEdits(null)}>표시 지우기</Button>}</div>
    <details><summary>자세히</summary><p className="caption">{output ? `이웃 ${output.pairs}쌍 검사 · ${settings.layout}장 · 연결 값 오름차순, 한 줄 8장` : '타일 연결 정보를 읽을 수 없습니다.'}</p>
      {output && <ul>{output.mismatches.map((m, i) => <li key={i}>{m.a === -1 ? '아래 재질' : `${m.a + 1}번`} → {m.b === -1 ? '아래 재질' : `${m.b + 1}번`} · {m.direction === 'right' ? '오른쪽' : '아래쪽'} · 다른 픽셀 {m.pixels}개</li>)}</ul>}
    </details>
  </section>
}
