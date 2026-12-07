import { useEffect, useRef, useState } from 'react'
import { islandSize, maskAt, readTilesetOutput, TILESET_MASK_UNDECIDABLE, tileDimensions, tilePosition, tilesetCanvas, tilesetConnectionLabel, tilesetMasks, type TilesetInspection, type TileTransform, type TilesetOutput as Output, type TilesetSide } from '../../../shared/maker/tileset'
import { Button } from '../../ui'
import type { FinalOutputProps } from './FinalOutput'
import { NoTilesetVariants, TilesetVariantReview } from './TilesetVariantReview'
import { checkIssues } from './ReviewNotes'
import type { RoomImage } from '../../../shared/maker/roomGround'
import { TilesetBrush } from './TilesetBrush'
import { TilesetTileReview } from './TilesetTileReview'
import { MASK_GUIDE_LEGEND, TileMaskGuide } from './TileMaskGuide'
import { loadTilesetPixels, tileName } from './tilesetPreview'

function correctionText(transform: TileTransform): string {
  const { tile, rotate, flipX, flipY } = transform
  const subject = tile === -1 ? '아래 재질을' : `${tileName(tile)}을`
  const flips = [flipX && '좌우 반전', flipY && '상하 반전'].filter(Boolean)
  const action = [rotate && `시계 방향 ${rotate}° 회전`, ...flips].filter(Boolean).join(' 후 ')
  const inverse = flipX !== flipY ? rotate : (360 - rotate) % 360
  const undo = [inverse && `‘시계 방향 90°’ ${inverse / 90}번`, ...flips.map((flip) => `‘${flip}’`)].filter(Boolean).join(', ')
  const applied = rotate && !flips.length ? `시계 방향 ${rotate}° 돌렸습니다.` : `${action}했습니다.`
  return `${subject} ${applied} 되돌리려면 같은 타일을 열고 ${undo} 선택 후 적용하세요.`
}

type TileSnapshot = { inspection: TilesetInspection; pixels: Record<number, RoomImage> }

function tileIssue(index: number, inspection: TilesetInspection | null, maskTiles: Set<number>, bad: Set<number>): string {
  const masks = inspection ? inspection.maskFailures.some((failure) => failure.tile === index) : maskTiles.has(index)
  const neighbours = inspection ? inspection.mismatches.some(({ a, b }) => a === index || b === index) : bad.has(index)
  return [masks && '재질 검사 실패', neighbours && '이웃 경계 검사 실패'].filter(Boolean).join(' · ')
}

export function TilesetOutput({ gameId, view, version, editable, edits, onEdits }: FinalOutputProps<'tileset'>) {
  const settings = view.spec.tileset
  const [src, setSrc] = useState<string | null>(null)
  const [island, setIsland] = useState<string | null>(null)
  const [harmonized, setHarmonized] = useState<string | null>(null)
  const [lower, setLower] = useState<string | null>(null)
  const [showChanges, setShowChanges] = useState(false)
  const [variants, setVariants] = useState<string | null>(null)
  const [output, setOutput] = useState<Output | null>(null)
  const [chosenMode, setMode] = useState<'island' | 'sheet' | 'variants' | 'brush' | null>(null)
  const [choosingTile, setChoosingTile] = useState(false)
  const [variantSide, setVariantSide] = useState<TilesetSide | null>(null)
  const [focused, setFocused] = useState(0)
  const [hovered, setHovered] = useState<number | null>(null)
  const [guide, setGuide] = useState(false)
  const [startedBrush, setStartedBrush] = useState(false)
  const [reading, setReading] = useState<{ version: string | null; snapshot: TileSnapshot | null } | null>(null)
  const [brushPixels, setBrushPixels] = useState<Record<number, RoomImage> | null>(null)
  const [brushLoading, setBrushLoading] = useState(false)
  const [target, setTarget] = useState<{ tile: number; origin: HTMLElement | SVGElement } | null>(null)
  const [review, setReview] = useState<{ target: typeof target; snapshot: TileSnapshot | null } | null>(null)
  const handles = useRef(new Map<number, SVGRectElement>())
  const selected = edits !== null && 'tiles' in edits ? edits.tiles : []
  const [w, h] = tileDimensions(settings)
  const [iw, ih] = tilesetCanvas(settings)
  const masks = tilesetMasks(settings.layout)
  const columns = settings.layout === 16 ? 4 : 8
  const rows = Math.ceil(settings.layout / columns)
  const step = view.job.steps.find((step) => step.id === '05-tileset')
  const applied = step?.tileTransformDecision && view.job.decisions.find(({ id }) => id === step.tileTransformDecision)
  const correction = applied && applied.edits && 'tiles' in applied.edits ? applied.edits.transforms?.[0] : undefined
  const failed = step?.checks.filter((check) => !check.ok) ?? []
  const marking = editable && !(failed.length === 1 && failed[0].id === 'aseprite')
  const maskCheck = step?.checks.find(({ id }) => id === 'masks')
  const maskTiles = new Set(maskCheck?.issues?.flatMap(({ tile }) => tile === undefined ? [] : [tile]) ?? [])
  const suggestMarks = maskCheck?.ok === false && maskTiles.size > 0
  const mode = chosenMode ?? (marking && suggestMarks ? 'sheet' : 'island')
  const canInspect = mode === 'sheet' || mode === 'brush'
  const snapshot = reading?.version === version ? reading.snapshot : null
  const inspection = snapshot?.inspection ?? null
  useEffect(() => {
    if (!canInspect) return
    let alive = true
    void window.wb.makerInspectTileset(gameId, view.char)
      .then(async (inspection) => ({ inspection, pixels: await loadTilesetPixels(settings, inspection.atlas, inspection.lower ?? null) }))
      .then((snapshot) => { if (alive) setReading({ version, snapshot }) }, () => { if (alive) setReading({ version, snapshot: null }) })
    return () => { alive = false }
  }, [canInspect, gameId, view.char, settings, version])
  useEffect(() => {
    if (!startedBrush || !src || snapshot) return
    let alive = true
    setBrushLoading(true)
    void loadTilesetPixels(settings, src, lower).then((pixels) => {
      if (alive) { setBrushPixels(pixels); setBrushLoading(false) }
    }, () => { if (alive) { setBrushPixels(null); setBrushLoading(false) } })
    return () => { alive = false }
  }, [startedBrush, snapshot, settings, src, lower])
  useEffect(() => {
    if (!target) return
    let alive = true
    void window.wb.makerInspectTileset(gameId, view.char, target.tile)
      .then(async (inspection) => ({ inspection, pixels: await loadTilesetPixels(settings, inspection.atlas, inspection.lower ?? null) }))
      .then((snapshot) => { if (alive) setReview({ target, snapshot }) }, () => { if (alive) setReview({ target, snapshot: null }) })
    return () => { alive = false }
  }, [target, gameId, view.char, settings])
  const openTile = (tile: number, origin: HTMLElement | SVGElement): void => setTarget({ tile, origin })
  const closeTile = (): void => {
    const origin = target?.origin
    setTarget(null)
    setReview(null)
    requestAnimationFrame(() => origin?.focus({ preventScroll: true }))
  }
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
  const markTiles = (tiles: number[]): void => onEdits(tiles.length || suggestMarks ? { tiles } : null)
  const toggle = (index: number): void => {
    if (!marking || output === null) return
    const next = selected.includes(index) ? selected.filter((n) => n !== index) : [...selected, index]
    markTiles(next)
  }
  const chooseMode = (next: typeof mode): void => {
    setChoosingTile(false)
    setMode(next)
  }
  const activateTile = (index: number, origin: SVGRectElement): void => {
    if (choosingTile) {
      setChoosingTile(false)
      openTile(index, origin)
    } else toggle(index)
  }
  if (src === null) return <div className="mk-empty">아직 결과가 없습니다</div>
  const bad = new Set((inspection?.mismatches ?? output?.mismatches)?.flatMap((m) => [m.a, m.b]) ?? [])
  const issues = (index: number) => tileIssue(index, inspection, maskTiles, bad)
  const masksOk = (mode !== 'island' ? inspection?.masksOk : undefined) ?? maskCheck?.ok
  const maskProblem = inspection ? inspection.maskProblem : maskCheck?.ok === false && !maskCheck.issues?.length ? TILESET_MASK_UNDECIDABLE : undefined
  const screenAtlas = inspection?.atlas ?? src, screenLower = inspection?.lower ?? lower
  const tileReview = target && review?.target === target ? review.snapshot : null
  const shown = hovered ?? focused
  const picture = showChanges ? harmonized : island
  const label = tileName
  const tileLine = (index: number): string => `${label(index)} · 가로 ${cell(index) % columns} 세로 ${Math.floor(cell(index) / columns)}${index === -1 ? '' : ` · ${tilesetConnectionLabel(settings.layout, masks[index], settings.view)}`}${issues(index) ? ` · ${issues(index)}` : ''}${tileIssues(index)}`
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
  const mismatches = mode === 'island' ? output?.mismatches : inspection?.mismatches ?? output?.mismatches
  return <section aria-label="타일셋 마무리" className="mk-tileset-output">
    {output && <p role="status" className="caption">바닥 변형 위 {output.variants?.upper ?? 0}장 · 아래 {output.variants?.lower ?? 0}장 · 비율은 바닥 변형에서</p>}
    <div className="light-views mk-view-switch" role="group" aria-label="타일셋 보기">
      <Button pressed={mode === 'island'} onClick={() => chooseMode('island')}>이어 붙인 섬</Button>
      <Button pressed={mode === 'sheet'} onClick={() => chooseMode('sheet')}>타일 모음</Button>
      <Button pressed={mode === 'brush'} onClick={() => { setStartedBrush(true); chooseMode('brush') }}>브러시 테스트</Button>
      {output && <Button pressed={mode === 'variants'} onClick={() => chooseMode('variants')}>바닥 변형</Button>}
    </div>
    {correction && <p className="caption" role="status">{correctionText(correction)}</p>}
    {(mode === 'island' || mode === 'sheet') && <div className="mk-tile-tools mk-tile-view-tools">
      {mode === 'island' && harmonized && <Button pressed={showChanges} onClick={() => setShowChanges(!showChanges)}>고친 경계 보기</Button>}
      {mode === 'sheet' && <>
        <Button pressed={choosingTile} disabled={!output && !inspection} onClick={() => setChoosingTile(!choosingTile)}>이웃 보기·보정</Button>
        {settings.layout === 47 && <Button pressed={guide} onClick={() => setGuide(!guide)}>재질 기대 구역</Button>}
      </>}
    </div>}
    {startedBrush && <div hidden={mode !== 'brush'}><TilesetBrush settings={settings} tiles={snapshot?.pixels ?? brushPixels}
      loading={brushLoading || reading?.version !== version} inspected={inspection !== null || masksOk !== undefined && output !== null} issue={issues} maskProblem={maskProblem} onInspect={openTile} /></div>}
    {mode === 'variants' && output && (output.variants && step && lower && variants
      ? <TilesetVariantReview key={`${view.char}-${step.attempt}-${JSON.stringify(output.variants.weights)}`} gameId={gameId} char={view.char}
          attempt={step.attempt} settings={settings} variants={output.variants} atlas={src} lower={lower} strip={variants} editable={editable}
          side={variantSide ?? (output.variants.upper ? 'upper' : 'lower')} onSide={setVariantSide} />
      : output.variants ? <p className="caption">바닥 변형 그림을 읽을 수 없습니다.</p> : <>
          <NoTilesetVariants side="upper" editable={canRequestVariants} />
          <NoTilesetVariants side="lower" editable={canRequestVariants} />
        </>)}
    {(mode === 'island' || mode === 'sheet') && <div className="mk-tileset-canvas">
      {mode === 'island' ? <svg viewBox={`-1 -1 ${iw + 2} ${ih + 2}`} role="img" aria-label="이어 붙인 섬">
        {picture && <image href={picture} width={iw} height={ih} />}
        {lines.map((line) => <polyline key={line.key} points={line.points} fill="none" stroke="#ff4747" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
      </svg> : <svg viewBox={`-1 -1 ${w * columns + 2} ${h * rows + 2}`} aria-label="타일 모음과 수정 표시">
        {masks.map((_, index) => <svg key={index} x={index % columns * w} y={Math.floor(index / columns) * h} width={w} height={h} viewBox={`${index % 8 * w} ${Math.floor(index / 8) * h} ${w} ${h}`}><image href={screenAtlas} width={w * 8} height={h * Math.ceil(settings.layout / 8)} /></svg>)}
        {settings.layout === 47 && screenLower && <image href={screenLower} x={7 * w} y={5 * h} width={w} height={h} />}
        {guide && settings.layout === 47 && tileIndices.filter((index) => index === shown || issues(index).includes('재질')).map((index) => <g key={index}
          transform={`translate(${cell(index) % columns * w} ${Math.floor(cell(index) / columns) * h})`}>
          <TileMaskGuide settings={settings} tile={index} spans={inspection?.maskFailures.find(({ tile }) => tile === index)?.spans} />
        </g>)}
        {[...masks.map((mask, index) => ({ mask, index })), ...(settings.layout === 47 ? [{ mask: null, index: -1 }] : [])].map(({ mask, index }) => <rect key={index} ref={(el) => { if (el) handles.current.set(index, el); else handles.current.delete(index) }} x={cell(index) % columns * w} y={Math.floor(cell(index) / columns) * h} width={w} height={h}
          fill={selected.includes(index) ? '#ffd24d44' : 'transparent'} stroke={selected.includes(index) ? '#ffd24d' : bad.has(index) ? '#ff4747' : issues(index).includes('재질') ? '#ff3890' : '#667985'} strokeWidth={selected.includes(index) || issues(index) ? 2 : 0.5} vectorEffect="non-scaling-stroke"
          role="button" tabIndex={focused === index ? 0 : -1} aria-label={`${label(index)}, 가로 ${cell(index) % columns} 세로 ${Math.floor(cell(index) / columns)}`} aria-pressed={selected.includes(index)} aria-disabled={!choosingTile && (!marking || output === null)}
          aria-description={`${tilesetConnectionLabel(settings.layout, mask, settings.view)}. ${issues(index)}. 방향키로 이동하고 Enter로 ${choosingTile ? '이웃을 보거나 보정합니다' : '수정 표시합니다'}.`}
          onPointerEnter={() => setHovered(index)} onFocus={() => { setFocused(index); setHovered(null) }} onClick={(e) => { setFocused(index); setHovered(null); activateTile(index, e.currentTarget) }} onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); activateTile(index, e.currentTarget); return }
            const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key]
            if (!move) return
            e.preventDefault()
            const next = cell(index) + move
            if (next < 0 || next >= (settings.layout === 47 ? 48 : 16)) return
            handles.current.get(next === 47 ? -1 : next)?.focus()
          }}><title>{mask === null ? '아래 재질' : `${label(index)} · ${tilesetConnectionLabel(settings.layout, mask, settings.view)}`}</title></rect>)}
      </svg>}
    </div>}
    <p role="status" className="caption">{!mismatches ? '검사 결과를 읽을 수 없습니다. 자세히를 확인하세요.'
      : mismatches.length ? `이웃 경계 검사 · 맞지 않는 경계 ${mismatches.length}쌍${mode === 'brush' ? '' : ' · 붉은 표시'}` : '이웃 경계 검사 · 모든 이웃 타일의 경계가 이어집니다.'}
      {masksOk !== undefined && (masksOk ? ' · 재질 검사 통과' : ' · 재질 검사 실패')}
    </p>
    {maskCheck?.ok === false && marking && <p className="caption">{selected.length
      ? '수정 표시를 확인한 뒤 「표시한 타일 다시 요청」을 누르세요.'
      : suggestMarks ? '걸린 타일을 표시한 뒤 「표시한 타일 다시 요청」을 누르세요.'
      : '검사 결과에서 위·아래 재질을 확인하세요.'}</p>}
    {mode === 'sheet' && <p className="caption">분홍 테두리는 재질 검사 실패 · 노란 테두리는 수정 표시</p>}
    {mode === 'sheet' && guide && <p className="caption">{MASK_GUIDE_LEGEND}</p>}
    {target && <TilesetTileReview key={target.tile} tile={target.tile} settings={settings} inspection={tileReview?.inspection ?? null}
      pixels={tileReview?.pixels ?? null} loading={review?.target !== target}
      issue={tileIssue(target.tile, tileReview?.inspection ?? inspection, maskTiles, bad)} maskProblem={tileReview ? tileReview.inspection.maskProblem : maskProblem} editable={marking} confirmed={step?.state === 'done'} marked={selected.length > 0}
      onClose={closeTile} onApply={(edits) => window.wb.makerApplyTileTransform(gameId, view.char, step?.attempt ?? 0, edits)} />}
    {failed.some((check) => check.issues?.length) && <section aria-label="검사에 걸린 곳" className="mk-tileset-issues">{checkIssues(failed, 'tileset')}</section>}
    {mode === 'island' && output?.harmonized && <p className="caption">에이전트가 경계를 {output.harmonized.changedPixels}칸 고쳤습니다{showChanges ? ' · 분홍색이 고친 위치입니다.' : ''}</p>}
    {/* Every tile's line sits hidden in the same grid cell, so the cell keeps the longest one's height and what is below
        does not move between tiles, however the line wraps (U2 review P3-3). */}
    {mode === 'sheet' && <div className="mk-tile-line">
      <output className="caption" aria-label="타일 연결 값" aria-live="polite">{tileLine(shown)}</output>
      {[...new Set(tileIndices.map(tileLine))].map((line) => <span key={line} className="caption mk-tile-sizer" aria-hidden="true">{line}</span>)}
    </div>}
    {mode === 'sheet' && <p className="caption" role="status">{choosingTile
      ? '이웃을 보거나 보정할 타일을 고르세요.'
      : marking ? '타일 모음에서 누르거나 방향키와 Enter로 고칠 타일을 표시하세요.' : ''}</p>}
    <div className="mk-material-selection"><p className="caption" aria-live="polite">{selected.length ? `수정 표시 ${selected.map(label).join(', ')}` : '수정 표시 없음'}</p>{selected.length > 0 && <Button onClick={() => markTiles([])}>표시 지우기</Button>}</div>
    <details><summary>자세히</summary><p className="caption">{output ? `이웃 ${output.pairs}쌍 검사 · ${settings.layout}장 · 연결 값 오름차순, 한 줄 8장` : '타일 연결 정보를 읽을 수 없습니다.'}</p>
      {output && <ul>{output.mismatches.map((m, i) => <li key={i}>{m.a === -1 ? '아래 재질' : `${m.a + 1}번`} → {m.b === -1 ? '아래 재질' : `${m.b + 1}번`} · {m.direction === 'right' ? '오른쪽' : '아래쪽'} · 다른 픽셀 {m.pixels}개</li>)}</ul>}
    </details>
  </section>
}
