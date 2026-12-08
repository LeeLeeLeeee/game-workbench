import { useEffect, useState } from 'react'
import { allowedAttach, canonical, defaultAttach, effectLayers, effectPaletteProblems, newEffectLayer, PARAM_SPECS, parseEffect, STYLE_LABEL, TEMPLATES, withEffectLayers, type EffectBody, type EffectFile, type EffectLayer, type EffectPalettes, type EffectStyle } from '../../shared/playAssets'
import { AIXEL_EFFECT_SHEET_BLOCK } from '../../shared/assetsStatus'
import { DISPLAY_EDGE } from '../../shared/display'
import type { CharacterRow, EffectEntry, PlayAssetList } from '../../shared/types'
import { EFFECT_PREVIEW_HELP, EffectPreview, LayerCurves, LayerFields, ParamsEditor, resizeSheet, sheetResolution, useEffectPreview } from '../assets/play/EffectFields'
import { PathEditor, WeaponTipButton, type PathEditorInitial } from '../assets/play/PathEditor'
import { useUnsaved } from '../control/appControl'
import { NumberInput } from '../gym/NumberInput'
import { PlayAddonUpdate } from '../gym/PlayAddonUpdate'
import { errorText } from '../input'
import { Button, FloatingPanel, ReviewLayout, ScreenHeader, Spinner, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../ui'
import { saveText, useAutosave } from './autosave'
import { useCharacters } from './AttemptStage'
import { EffectBakeBody, EffectBakeCard, useEffectBake } from './EffectBakeCard'
import './skills.css'

const styles = Object.keys(STYLE_LABEL) as EffectStyle[]

type EffectTab = 'layers' | 'values' | 'bake' | 'agent'
const EFFECT_TABS: readonly { id: EffectTab; label: string }[] = [{ id: 'layers', label: '층' }, { id: 'values', label: '값' }, { id: 'bake', label: '굽기' }, { id: 'agent', label: '에이전트' }]

/** The page's sentences, moved into "?" (Effect-Sheet.dc.html). */
const HELP: ScreenHelp = { topic: 'skill', items: [
  '이펙트는 그것을 쓰는 스킬 화면에서 에이전트에게 맡깁니다. 에이전트가 고친 이펙트는 확정할 때 새 이펙트로 저장되고, 이 이펙트는 바뀌지 않습니다. 에이전트 탭에서 그 스킬 화면을 엽니다.',
  '옛 형식(v1) 이펙트는 기본 모양이라 고칠 수 없습니다. 복제해서 편집하면 새 형식으로 고칩니다.',
  '값은 고치면 바로 저장됩니다. 이 이펙트를 쓰는 스킬이 모두 바뀝니다.',
  '동작 사건은 저장됩니다. 현재는 이펙트를 부른 명중 또는 시전 시점에 재생합니다.',
  ...EFFECT_PREVIEW_HELP
] }
const NO_HELP: ScreenHelp = { topic: 'skill', items: [] }

function material(style: EffectStyle): EffectBody {
  if (style !== 'sheet') return structuredClone(TEMPLATES[style])
  return { style, sheet: { file: 'sheet.png', frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: false, anchor: { x: 16, y: 16 } } }
}

/**
 * 이펙트 한 장 (Effect-Sheet, Effect-Edit .dc.html): the same frame as 스킬 한 장. The preview on the stage; the side
 * panel's tabs hold the layers, the values (saved by themselves), the bake and the skills that use it (an agent refines an
 * effect inside a skill; its changed definition is saved as a new effect when confirmed). Inside a floating panel over a
 * skill sheet (`embedded`) the cards stack as before, and 모든 값 opens in a floating panel of its own (2026-11-17).
 */
export function EffectSheet({ gameId, entry, characters, embedded = false, onClose, onOpenSkill, onDuplicated, onDeleted }: {
  gameId: string; entry: EffectEntry; characters: CharacterRow[]
  /**
   * 스킬 한 장's 이펙트 원본 편집 (2026-11-17): the sheet inside a floating panel over the skill. The panel's bar names the
   * effect and closes it, so the back button, the title and 에이전트와 다듬기 (it points to skill sheets) are left out.
   */
  embedded?: boolean
  /** The page's back button. */
  onClose?: () => void
  onOpenSkill?: (id: string) => void; onDuplicated: (id: string) => void; onDeleted: () => void
}) {
  const [draft, setDraft] = useState<EffectFile | null>(entry.effect)
  const [saved, setSaved] = useState(entry.effect ? canonical(entry.effect) : '')
  const [imported, setImported] = useState<{ width: number; height: number; image: string } | null>(null)
  /** Counts sheets picked: two pictures of one size are still two versions to save. */
  const [picks, setPicks] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [drawing, setDrawing] = useState<boolean | PathEditorInitial>(false)
  const [importing, setImporting] = useState(false)
  const [importMessage, setImportMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [layerId, setLayerId] = useState('layer-1')
  const [dragged, setDragged] = useState<string | null>(null)
  const [addMaterial, setAddMaterial] = useState('ring')
  const [copied, setCopied] = useState<Record<string, string>>({})
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [gameColors, setGameColors] = useState<string[]>([])
  const [skillId, setSkillId] = useState(entry.usedBy[0]?.id ?? '')
  const skill = plays?.skills.find((item) => item.id === skillId)?.skill ?? null
  const actors = characters.filter((row) => !row.kind || row.kind === 'character')
  const attackerName = skill?.character ?? actors.find((row) => /spider|거미/i.test(row.name + row.displayName))?.name ?? actors[0]?.name ?? ''
  const targetName = actors.find((row) => row.name !== attackerName && /knight|기사/i.test(row.name + row.displayName))?.name ?? actors.find((row) => row.name !== attackerName)?.name ?? ''
  const mapName = characters.find((row) => row.kind === 'map')?.name ?? ''
  const views = useCharacters(gameId, [attackerName, targetName, mapName])
  const attacker = views[attackerName]
  const attackerMotion = attacker?.motions.find((motion) => motion.name === skill?.motion)
    ?? attacker?.motions.find((motion) => motion.name === 'idle') ?? attacker?.motions[0]
  const target = views[targetName]
  const map = views[mapName]
  const palettes: EffectPalettes = { game: gameColors, attacker: attacker?.paletteSwatches, target: target?.paletteSwatches }
  useEffect(() => {
    let active = true
    void window.wb.listPlayAssets(gameId).then((next) => { if (active) setPlays(next) })
    void window.wb.getSettings(gameId).then((next) => { if (active) setGameColors(next.paletteSwatches ?? []) })
    return () => { active = false }
  }, [gameId, entry.id])

  const fileVersion = entry.effect ? canonical(entry.effect) : entry.problem ?? ''
  const dirty = draft !== null && canonical(draft) !== saved || imported !== null
  useUnsaved(`effect:${entry.id}`, `이펙트 ‘${draft?.name ?? entry.id}’ 저장 안 한 변경`, dirty, { gameId, tab: 'skills' })
  useEffect(() => {
    if (dirty || !entry.effect) return
    setDraft(entry.effect)
    setSaved(canonical(entry.effect))
  }, [fileVersion]) // reacts to the file only; edits that cannot be saved yet are kept

  const problems = draft ? (() => {
    const parsed = parseEffect(draft)
    return parsed.ok ? effectPaletteProblems(parsed.value, { game: gameColors }) : parsed.problems
  })() : []
  const save = useAutosave(`${draft ? canonical(draft) : ''}|${picks}`, dirty, problems.length, async () => {
    if (!draft) return { ok: false, message: '이펙트가 없습니다.' }
    const snapshot = draft
    const sheet = imported
    const result = await window.wb.saveEffect(gameId, snapshot, sheet !== null)
    if (!result.ok) return result
    setSaved(canonical(snapshot))
    // A sheet picked while this save ran is the next one to save, not one this save took.
    setImported((current) => current === sheet ? null : current)
    return result
  })
  const pick = (next: { width: number; height: number; image: string } | null): void => { setImported(next); setPicks((n) => n + 1) }
  const bakeRevision = `${saved}|${picks}|${gameColors.join(',')}`
  // The page's 굽기 is its 화면 머리 button and the 굽기 tab; the panel over a skill sheet keeps its own card.
  const bake = useEffectBake({ gameId, effectId: entry.id, dirty, revision: bakeRevision, attacker: palettes.attacker })
  const [tab, setTab] = useState<EffectTab>('layers')
  useScreenHelp(embedded ? NO_HELP : HELP)
  const sheet = imported?.image ?? entry.sheetImage
  // The page lays the preview's parts out itself (보기 줄, stage, 읽는 줄, the timeline under it); the panel over a skill
  // sheet stacks its own EffectPreview.
  const parts = useEffectPreview({ effect: embedded ? null : draft, sheet, palettes, attacker: attacker ?? null, target: target ?? null, map: map ?? null,
    mapName, skill, skills: entry.usedBy, skillId, onSkill: setSkillId, spaceKey: !embedded })

  const fileProblem = <>
    <p role="alert" className="sk-problem">이 이펙트 파일을 읽을 수 없습니다: {entry.problem}</p>
    <p className="sk-meta">파일을 자동으로 고치거나 기본값으로 덮어쓰지 않습니다. 파일 위치에서 effect.json을 고치거나 복구하세요.</p>
    <div><Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치 열기</Button></div>
  </>
  if (!draft) {
    if (embedded) return <section className="sk-sheet sk-embedded" aria-label="이펙트 화면">{fileProblem}</section>
    return <div className="review-screen" role="region" aria-label="이펙트 화면">
      <ScreenHeader back={{ label: '스킬·이펙트', onClick: () => onClose?.() }} title={entry.id} meta="이펙트" status={{ word: '읽기 오류' }} />
      <div className="as-message fx-sheet-message">{fileProblem}</div>
    </div>
  }

  const layers = [...effectLayers(draft)].sort((a, b) => a.order - b.order)
  const layer = layers.find((item) => item.id === layerId) ?? layers[0]
  const canEdit = draft.version === 2
  // aixel owns the sheet of its layer (contract 6-4: the `aixel` sheet layer, or the only one); the rest is the game's.
  const sheetLayers = layers.filter((item) => item.style === 'sheet')
  const aixelLayerId = entry.aixelManaged ? (sheetLayers.find((item) => item.id === 'aixel') ?? (sheetLayers.length === 1 ? sheetLayers[0] : undefined))?.id : undefined
  const sheetLocked = layer.id === aixelLayerId ? AIXEL_EFFECT_SHEET_BLOCK : undefined
  const changeLayer = (next: EffectLayer): void => {
    if (draft.version !== 2) return
    setDraft(withEffectLayers(draft, draft.layers.map((item) => item.id === next.id ? next : item)))
  }
  async function importSheet(): Promise<void> {
    if (layer.style !== 'sheet') return
    setImporting(true)
    setImportMessage('')
    try {
      const result = await window.wb.importEffectSheet(gameId, entry.id)
      if (!result) return
      if (!result.ok) { setImportMessage(result.message); return }
      const edge = layer.sheet.display === 'smooth' ? DISPLAY_EDGE : 1024
      const counts = [result.frameCount, layer.sheet.frameCount, ...Array.from({ length: 64 }, (_, index) => index + 1)]
      const frameCount = counts.find((count) => count && result.width % count === 0 && result.width / count <= edge)
      if (!frameCount || result.height > edge) {
        setImportMessage(`시트 ${result.width}×${result.height}px의 프레임을 ${edge}px 이내로 맞출 수 없습니다.`)
        pick(result)
        return
      }
      const frameWidth = result.width / frameCount
      const resolution = layer.sheet.display === 'smooth' && !sheet && layer.sheet.resolution === undefined
        ? sheetResolution(result.height, attackerMotion?.sheet.frameHeight) : layer.sheet.resolution
      const next = { frameCount, frameWidth, frameHeight: result.height, resolution }
      setDraft((current) => current?.version === 2 ? withEffectLayers(current, current.layers.map((item) =>
        item.id === layer.id && item.style === 'sheet' ? { ...item, sheet: resizeSheet(item.sheet, next) } : item)) : current)
      pick(result)
      setImportMessage(`시트 ${result.width}×${result.height}px를 가져왔습니다. 프레임 ${frameWidth}×${result.height}px ${frameCount}개로 맞췄습니다.`)
    } catch (error) {
      setImportMessage(errorText(error))
    } finally {
      setImporting(false)
    }
  }
  const changeMaterial = (style: EffectStyle): void => {
    const { id, trigger, delayMs, follow, order, offsetX, offsetY, scale, curves } = layer
    const attach = layer.attach && !allowedAttach(style).includes(layer.attach) ? defaultAttach(style) : layer.attach
    const colorRamp = style === 'sheet' ? undefined : layer.colorRamp
    changeLayer({ ...material(style), id, trigger, delayMs, follow, order, offsetX, offsetY, scale, curves, attach, colorRamp })
    if (style !== 'sheet' && !layers.some((item) => item.id !== id && item.style === 'sheet')) pick(null)
  }
  const move = (from: string, to: string): void => {
    if (from === to) return
    const index = layers.findIndex((item) => item.id === from)
    const destination = layers.findIndex((item) => item.id === to)
    if (index < 0 || destination < 0) return
    const next = layers.slice()
    const [moved] = next.splice(index, 1)
    next.splice(destination, 0, { ...moved, order: layers[destination].order })
    setDraft(withEffectLayers(draft, next.map((item, i) => ({ ...item, order: item.order < 0 ? i - next.length : i }))))
    setLayerId(from)
  }
  const addLayer = (): void => {
    if (draft.version !== 2) return
    let n = 1
    while (layers.some((item) => item.id === `layer-${n}`)) n++
    const id = `layer-${n}`
    const style = styles.find((item) => item === addMaterial)
    const source = plays?.effects.find((item) => `copy:${item.id}` === addMaterial)?.effect
    const sourceLayer = source && effectLayers(source)[0]
    if (!style && !sourceLayer) return
    const next = sourceLayer ? { ...structuredClone(sourceLayer), id } : newEffectLayer(id, material(style ?? 'ring'))
    if (style) next.attach = defaultAttach(style)
    setCopied((current) => ({ ...current, [id]: source?.name ?? '' }))
    setDraft(withEffectLayers(draft, [...draft.layers, next]))
    setLayerId(id)
  }
  const removeLayer = (): void => {
    const next = layers.filter((item) => item.id !== layer.id)
    setDraft(withEffectLayers(draft, next))
    if (!next.some((item) => item.style === 'sheet')) pick(null)
  }
  const duplicate = (): void => {
    if (dirty && !window.confirm('저장되지 않은 변경은 복제에 들어가지 않습니다. 계속할까요?')) return
    void window.wb.duplicateEffect(gameId, draft.id).then((result) => result.ok ? onDuplicated(result.id) : setNotice(result.message))
  }
  const params = new Map<string, unknown>(layer.style === 'sheet' ? [] : Object.entries(layer.params))
  const frequent = layer.style === 'sheet' ? [] : PARAM_SPECS[layer.style].slice(0, 3)
  const setParam = (key: string, value: number): void => {
    if (layer.style !== 'sheet') changeLayer({ ...layer, params: { ...layer.params, [key]: value } } as EffectLayer)
  }
  const remove = (): void => {
    if (!window.confirm(`이펙트 “${draft.name}”을 지울까요?${entry.usedBy.length > 0 ? ` 이 이펙트를 쓰는 스킬 ${entry.usedBy.length}개에는 ‘붙인 이펙트 파일 없음’이 뜹니다.` : ''}`)) return
    void window.wb.deleteEffect(gameId, draft.id).then((result) => result.ok ? onDeleted() : setNotice(result.message))
  }
  const layerList = <ol className="fx-layer-list">{layers.map((item, index) => <li key={item.id} draggable={canEdit}
    onDragStart={(event) => { event.dataTransfer.setData('text/plain', item.id); setDragged(item.id) }}
    onDragOver={(event) => { if (dragged) event.preventDefault() }}
    onDrop={(event) => { event.preventDefault(); if (dragged) move(dragged, item.id); setDragged(null) }}
    onDragEnd={() => setDragged(null)}>
    <div className="fx-layer-row">
      <button type="button" className="sk-link" aria-pressed={layer.id === item.id} onClick={() => setLayerId(item.id)}>{embedded && layer.id === item.id ? '고른 층 · ' : ''}{STYLE_LABEL[item.style]}</button>
      {!embedded && <span className="caption fx-layer-where">{item.order < 0 ? '캐릭터 뒤' : '캐릭터 앞'}{item.delayMs > 0 && ` · ${item.delayMs}ms 지연`}{copied[item.id] && ` · ${copied[item.id]}에서 복사`}{item.id === aixelLayerId && ' · aixel 시트'}</span>}
      {canEdit && <><button type="button" className="sk-link" aria-label={`${index + 1}번 층 위로`} disabled={index === 0} onClick={() => move(item.id, layers[index - 1].id)}>↑</button>
        <button type="button" className="sk-link" aria-label={`${index + 1}번 층 아래로`} disabled={index === layers.length - 1} onClick={() => move(item.id, layers[index + 1].id)}>↓</button></>}
    </div>
    {embedded && <span className="caption">{item.order < 0 ? '캐릭터 뒤' : '캐릭터 앞'}{item.delayMs > 0 && ` · ${item.delayMs}ms 지연`}{copied[item.id] && ` · ${copied[item.id]}에서 복사`}{item.id === aixelLayerId && ' · aixel 시트'}</span>}
    {item.style === 'sheet' && !sheet && <span className="caption fx-problem">시트 없음</span>}
  </li>)}</ol>
  const layerAdd = <div className="fx-layer-row">
    <select className="input" aria-label="추가할 층 재료" value={addMaterial} onChange={(event) => setAddMaterial(event.target.value)}>
      <optgroup label="기본 재료">{styles.map((style) => <option key={style} value={style}>{STYLE_LABEL[style]}</option>)}</optgroup>
      <optgroup label="다른 이펙트의 첫 층에서 복사">{plays?.effects.filter((item) => item.id !== draft.id && item.effect && effectLayers(item.effect)[0].style !== 'sheet').map((item) => <option key={item.id} value={`copy:${item.id}`}>{item.effect?.name}</option>)}</optgroup>
    </select><Button onClick={addLayer}>층 더하기</Button>
  </div>
  const sheetImport = layer.style === 'sheet' && (sheetLocked ? <p className="caption">{sheetLocked}</p> : <>
    <div className="pa-row">
      <Button disabled={importing} onClick={() => void importSheet()}>PNG 시트 가져오기</Button>
      {imported && <Button variant="text" disabled={importing} onClick={() => { pick(null); setImportMessage('가져온 시트를 취소했습니다.') }}>가져오기 취소</Button>}
    </div>
    {importMessage && <p className="caption" role="status">{importMessage}</p>}
  </>)
  const layerEdit = <>
    <label className="xp-field"><span className="fx-lbl">{embedded ? '고른 층의 재료' : '재료'}</span><select className="input" aria-label="고른 층의 재료" value={layer.style} disabled={!!sheetLocked} aria-description={sheetLocked} onChange={(event) => {
      const style = styles.find((item) => item === event.target.value)
      if (style) changeMaterial(style)
    }}>{styles.map((style) => <option key={style} value={style}>{STYLE_LABEL[style]}</option>)}</select></label>
    <LayerFields layer={layer} onChange={changeLayer} />
    {layers.length > 1 && !sheetLocked && <Button variant="text" onClick={removeLayer}>고른 층 빼기</Button>}
    {embedded && layers.some(({ trigger }) => trigger !== 'inherit' && trigger.kind === 'motion') && <p className="caption">동작 사건은 저장됩니다. 현재는 이펙트를 부른 명중 또는 시전 시점에 재생합니다.</p>}
  </>
  const frequentValues = <>
    {frequent.map((spec) => {
      const value = params.get(spec.key)
      return <label key={spec.key} className="sk-value"><span>{spec.label}</span><span className="sk-value-input">
        <NumberInput value={typeof value === 'number' ? value : 0} min={spec.min} max={spec.max} label={`${spec.label} (${spec.unit})`} onCommit={(next) => setParam(spec.key, next)} />
        <span className="sk-meta">{spec.unit}</span></span></label>
    })}
    {embedded && !expanded && layer.style === 'sheet' && !sheetLocked && <p className="sk-meta">프레임 크기는 아래 ‘모든 값 펼치기’에서 고칩니다.</p>}
    <LayerCurves layer={layer} palettes={palettes} sheet={sheet} attacker={attacker ?? null} onChange={changeLayer} />
    {problems.length > 0 && <ul className="sk-problem" role="alert">{problems.map((item) => <li key={item}>{item}</li>)}</ul>}
    {entry.problem && entry.effect && <p className="sk-problem">{entry.problem}</p>}
  </>
  const allValues = <div className="sk-all-cols">
    <div className="sk-all-col">
      <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="이펙트 이름" value={draft.name} onChange={(e) => {
        if ([...e.target.value].length <= 40) setDraft({ ...draft, name: e.target.value })
      }} /></label>
      <label className="xp-field"><span className="fx-lbl">설명</span><textarea className="input" rows={2} aria-label="이펙트 설명" value={draft.description} onChange={(e) => {
        if ([...e.target.value].length <= 300) setDraft({ ...draft, description: e.target.value })
      }} /></label>
    </div>
    <div className="sk-all-col"><ParamsEditor key={layer.id} draft={layer} onChange={changeLayer} source={sheet} attackerHeight={attackerMotion?.sheet.frameHeight} locked={sheetLocked} /></div>
  </div>

  const pathEditor = <>
    <div className="sk-row">
      <Button disabled={!!drawing} onClick={() => setDrawing(true)}>경로 그리기</Button>
      {(!skillId || plays) && <WeaponTipButton gameId={gameId} characters={actors} skill={skill ?? undefined} disabled={!!drawing} onOpen={setDrawing} />}
    </div>
    {drawing && <PathEditor gameId={gameId} initialCharacter={attackerName} characters={actors}
      initialPath={typeof drawing === 'object' ? drawing : undefined} onClose={() => setDrawing(false)} onExported={onDuplicated} />}
  </>

  const addonNotice = <PlayAddonUpdate gameId={gameId} feature="effects" inline />
  if (embedded) return <section className="sk-sheet sk-embedded" aria-label="이펙트 화면">
    <header className="sk-head"><div className="screen-head-main"><p className="sk-sub">이펙트{entry.aixelManaged ? ' · aixel에서 관리' : ''} · 층 {layers.length}개{canEdit ? '' : ' · 옛 형식'} · 쓰는 스킬 {entry.usedBy.length}개</p><div className="screen-head-notice">{addonNotice}</div></div></header>
    <div className="sk-body">
      <section className="sk-stage" aria-label="무대"><EffectPreview effect={draft} sheet={sheet} palettes={palettes}
        attacker={attacker ?? null} target={target ?? null} map={map ?? null} mapName={mapName} skill={skill}
        skills={entry.usedBy} skillId={skillId} onSkill={setSkillId} /></section>
      <aside className="sk-side" aria-label="다듬기">
        {pathEditor}
        <section className="sk-card" aria-label="층">
          <div className="sk-card-head"><h2 className="sk-card-title">층 {layers.length}개{canEdit ? '' : ' · 옛 형식'}</h2><span className="sk-meta" role="status">{canEdit && saveText(save)}</span></div>
          {layerList}
          {canEdit ? <>{layerAdd}{layerEdit}</> : <><p className="caption">기본 모양 · 옛 파일을 편집하려면 새 형식으로 복제하세요.</p><Button onClick={duplicate}>복제해서 편집</Button></>}
          {!canEdit && notice && <p role="alert" className="sk-problem">{notice}</p>}
        </section>
        {canEdit && <section className="sk-card sk-values" aria-label="값 직접 고치기">
          <div className="sk-card-head"><h2 className="sk-card-title">값 직접 고치기</h2><span className="sk-meta" role="status">{save.kind === 'saving' && <Spinner />}{saveText(save)}</span></div>
          {sheetImport}
          {frequentValues}
          <button type="button" className="sk-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '자주 쓰는 값만 보기' : '모든 값 펼치기 (이름, 색, 모든 수치)'}</button>
          {/* The full list floats over the screen (2026-11-17); it edits the same draft as the values above. */}
          {expanded && <FloatingPanel id="effect-all-values" title={`모든 값 · ${draft.name || entry.id}`} onClose={() => setExpanded(false)}
            size={{ width: 660, height: Math.min(760, window.innerHeight - 120), y: 96 }}>
            {allValues}
            <p className="sk-meta">여기서 고치면 이 이펙트를 쓰는 스킬 {entry.usedBy.length}개가 모두 바뀝니다.</p>
            <div className="sk-row">
              <Button onClick={duplicate}>복제</Button>
              <Button onClick={remove}>삭제</Button>
              <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치</Button>
              {entry.aseprite && <Button onClick={() => void window.wb.openEffectAseprite(gameId, draft.id)}>Aseprite로 열기</Button>}
            </div>
            {notice && <p role="alert" className="sk-problem">{notice}</p>}
          </FloatingPanel>}
        </section>}
        <EffectBakeCard key={entry.id} gameId={gameId} effectId={entry.id} dirty={dirty} revision={bakeRevision} attacker={palettes.attacker} />
      </aside>
    </div>
  </section>

  // 이펙트 한 장 (Effect-Sheet, Effect-Edit .dc.html): the 주 버튼 is the next thing to do: 복제해서 편집 for an old file,
  // Godot용 시트 굽기 for a new one. The three cards are the side panel's tabs 층 · 값 · 굽기 · 에이전트.
  const more: MoreItem[] = [
    ...(canEdit ? [{ label: '복제', onSelect: duplicate }] : []),
    { label: '삭제', onSelect: remove },
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`) },
    ...(entry.aseprite ? [{ label: 'Aseprite로 열기', onSelect: () => void window.wb.openEffectAseprite(gameId, draft.id) }] : [])
  ]
  const bakeButton = (primary: boolean) => <Button variant={primary ? 'primary' : 'ghost'} disabled={!bake.canBake} onClick={() => { setTab('bake'); bake.bake() }}>Godot용 시트 굽기</Button>
  const status: ScreenStatus = !canEdit ? { word: '옛 형식', rest: '다음: 복제해서 편집 · 이 파일은 고칠 수 없음' }
    : problems.length > 0 ? { word: `고칠 값 ${problems.length}`, rest: problems[0] }
      : { word: bake.state, rest: bake.state === '지금 값과 같음' ? saveText(save) || undefined : bake.canBake ? '다음: Godot용 시트 굽기' : saveText(save) || undefined }
  const head = <ScreenHeader back={{ label: '스킬·이펙트', onClick: () => onClose?.() }} title={draft.name} status={status} notice={addonNotice}
    meta={`이펙트${entry.aixelManaged ? ' · aixel에서 관리' : ''} · 층 ${layers.length}개 · 쓰는 스킬 ${entry.usedBy.length}개`} more={more}
    actions={!canEdit ? bakeButton(false) : undefined}
    primary={canEdit ? bakeButton(true) : <Button variant="primary" onClick={duplicate}>복제해서 편집</Button>} />
  const sideHead = <div className="view-tabs" role="group" aria-label="옆 패널 탭">
    {EFFECT_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={tab === item.id}
      disabled={item.id === 'values' && !canEdit} title={item.id === 'values' && !canEdit ? '옛 형식은 복제해서 편집하면 고칠 수 있습니다' : undefined}
      onClick={() => setTab(item.id)}>{item.label}</button>)}
  </div>
  const side = <div className="review-side fx-sheet-side">
    {pathEditor}
    {/* All four tabs stay mounted (as on 스킬 한 장): a name or a value being typed survives a switch. */}
    <div className="sk-tab" hidden={tab !== 'layers'}>
      <section aria-label="층" className="review-section">
        <div className="as-section-head"><h2 className="side-panel-title">층 {layers.length}</h2><span className="caption" role="status">{canEdit ? saveText(save) : '옛 형식'}</span></div>
        {layerList}
        {canEdit && layerAdd}
      </section>
      {canEdit && <section aria-label="고른 층" className="review-section">
        <h2 className="side-panel-title">고른 층 · {STYLE_LABEL[layer.style]}</h2>
        {sheetImport}
        {layerEdit}
      </section>}
    </div>
    {canEdit && <div className="sk-tab" hidden={tab !== 'values'}>
      <section aria-label="값 직접 고치기" className="review-section">
        <div className="as-section-head"><h2 className="side-panel-title">고른 층 · {STYLE_LABEL[layer.style]}</h2><span className="caption" role="status">{save.kind === 'saving' && <Spinner />}{saveText(save)}</span></div>
        {sheetImport}
        {frequentValues}
      </section>
      <details className="review-fold as-fold">
        <summary><span>모든 값</span><span className="caption">이름, 설명, 모든 수치</span></summary>
        <div className="as-fold-body">{allValues}</div>
      </details>
    </div>}
    <div className="sk-tab" hidden={tab !== 'bake'}><section aria-label="굽기" className="review-section"><EffectBakeBody bake={bake} button={false} /></section></div>
    <div className="sk-tab" hidden={tab !== 'agent'}><section aria-label="에이전트와 다듬기" className="review-section">
      <h2 className="side-panel-title">이 이펙트를 쓰는 스킬</h2>
      {entry.usedBy.length ? <ul className="sk-links">{entry.usedBy.map((used) => <li key={used.id}><Button variant="text" onClick={() => onOpenSkill?.(used.id)}>{used.name} 스킬 화면 열기</Button></li>)}</ul>
        : <p className="caption">쓰는 스킬 없음</p>}
    </section></div>
  </div>
  return <ReviewLayout rootLabel="이펙트 화면" label="이펙트 무대" head={head} view={parts.view} stage={parts.stage} read={parts.read} under={parts.under}
    sideHead={sideHead} side={side} notice={notice || bake.error ? <>{notice && <p>{notice}</p>}
      {bake.failure && <p>굽기 실패: {bake.failure}</p>}{bake.readError && <p>굽기 기록을 읽을 수 없음: {bake.readError}</p>}</> : undefined} />
}
