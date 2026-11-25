import { useEffect, useState } from 'react'
import { allowedAttach, canonical, defaultAttach, effectLayers, effectPaletteProblems, newEffectLayer, PARAM_SPECS, parseEffect, STYLE_LABEL, TEMPLATES, withEffectLayers, type EffectBody, type EffectFile, type EffectLayer, type EffectPalettes, type EffectStyle } from '../../shared/playAssets'
import type { CharacterRow, EffectEntry, PlayAssetList } from '../../shared/types'
import { EffectPreview, LayerCurves, LayerFields, ParamsEditor } from '../assets/play/EffectFields'
import { useUnsaved } from '../control/appControl'
import { NumberInput } from '../gym/NumberInput'
import { Button, FloatingPanel, Icon, Spinner } from '../ui'
import { saveText, useAutosave } from './autosave'
import { useCharacters } from './AttemptStage'
import { EffectBakeCard } from './EffectBakeCard'
import './skills.css'

const styles = Object.keys(STYLE_LABEL) as EffectStyle[]

function material(style: EffectStyle): EffectBody {
  if (style !== 'sheet') return structuredClone(TEMPLATES[style])
  return { style, sheet: { file: 'sheet.png', frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: false, anchor: { x: 16, y: 16 } } }
}

/**
 * 이펙트 한 장: the same frame as 스킬 한 장. The preview on the left; on the right 에이전트와 다듬기 points to the
 * skills that use the effect (an agent refines an effect inside a skill, and its changed definition is saved as a new
 * effect when confirmed), and 값 직접 고치기 saves by itself. 모든 값 opens in a floating panel (2026-11-17).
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
  const [notice, setNotice] = useState('')
  const [layerId, setLayerId] = useState('layer-1')
  const [dragged, setDragged] = useState<string | null>(null)
  const [addMaterial, setAddMaterial] = useState('ring')
  const [copied, setCopied] = useState<Record<string, string>>({})
  const [plays, setPlays] = useState<PlayAssetList>({ effects: [], skills: [] })
  const [gameColors, setGameColors] = useState<string[]>([])
  const [skillId, setSkillId] = useState(entry.usedBy[0]?.id ?? '')
  const skill = plays.skills.find((item) => item.id === skillId)?.skill ?? null
  const actors = characters.filter((row) => !row.kind || row.kind === 'character')
  const attackerName = skill?.character ?? actors.find((row) => /spider|거미/i.test(row.name + row.displayName))?.name ?? actors[0]?.name ?? ''
  const targetName = actors.find((row) => row.name !== attackerName && /knight|기사/i.test(row.name + row.displayName))?.name ?? actors.find((row) => row.name !== attackerName)?.name ?? ''
  const mapName = characters.find((row) => row.kind === 'map')?.name ?? ''
  const views = useCharacters(gameId, [attackerName, targetName, mapName])
  const attacker = views[attackerName]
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

  const Root = embedded ? 'section' : 'main'
  const frame = embedded ? 'sk-sheet sk-embedded' : 'sk-sheet'
  if (!draft) {
    return <Root className={frame} aria-label="이펙트 화면">
      {!embedded && <>
        <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트 목록</Button>
        <h1 className="sk-title">{entry.id}</h1>
      </>}
      <p role="alert" className="sk-problem">이 이펙트 파일을 읽을 수 없습니다: {entry.problem}</p>
      <p className="sk-meta">파일을 자동으로 고치거나 기본값으로 덮어쓰지 않습니다. 파일 위치에서 effect.json을 고치거나 복구하세요.</p>
      <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치 열기</Button>
    </Root>
  }

  const layers = [...effectLayers(draft)].sort((a, b) => a.order - b.order)
  const layer = layers.find((item) => item.id === layerId) ?? layers[0]
  const canEdit = draft.version === 2
  const sheet = imported?.image ?? entry.sheetImage
  const changeLayer = (next: EffectLayer): void => {
    if (draft.version !== 2) return
    setDraft(withEffectLayers(draft, draft.layers.map((item) => item.id === next.id ? next : item)))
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
    const source = plays.effects.find((item) => `copy:${item.id}` === addMaterial)?.effect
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
  return <Root className={frame} aria-label="이펙트 화면">
    <header className="sk-head">
      <div>
        {!embedded && <>
          <Button variant="text" className="sk-back" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트</Button>
          <h1 className="sk-title">{draft.name}</h1>
        </>}
        <p className="sk-sub">이펙트 · 층 {layers.length}개{canEdit ? '' : ' · 옛 형식'} · 쓰는 스킬 {entry.usedBy.length}개</p>
      </div>
    </header>
    <div className="sk-body">
      <section className="sk-stage" aria-label="무대">
        <EffectPreview effect={draft} sheet={sheet} palettes={palettes}
          attacker={attacker ?? null} target={target ?? null} map={map ?? null} mapName={mapName} skill={skill}
          skills={entry.usedBy} skillId={skillId} onSkill={setSkillId} />
      </section>
      <aside className="sk-side" aria-label="다듬기">
        {!embedded && <section className="sk-card sk-refine" aria-label="에이전트와 다듬기">
          <h2 className="sk-card-title">에이전트와 다듬기</h2>
          <p className="sk-said">이펙트는 그것을 쓰는 스킬 화면에서 에이전트에게 맡깁니다. 에이전트가 고친 이펙트는 확정할 때 새 이펙트로 저장되고, 이 이펙트는 바뀌지 않습니다.</p>
          {entry.usedBy.length ? <ul className="sk-links">{entry.usedBy.map((skill) => <li key={skill.id}><Button variant="text" onClick={() => onOpenSkill?.(skill.id)}>{skill.name} 스킬 화면 열기</Button></li>)}</ul>
            : <p className="sk-meta">스킬 화면의 ‘모든 값 펼치기’에서 ‘이펙트 붙이기’를 누르세요.</p>}
        </section>}
        <section className="sk-card" aria-label="층">
          <div className="sk-card-head"><h2 className="sk-card-title">층 {layers.length}개{canEdit ? '' : ' · 옛 형식'}</h2><span className="sk-meta" role="status">{canEdit && saveText(save)}</span></div>
          <ol className="fx-layer-list">{layers.map((item, index) => <li key={item.id} draggable={canEdit}
            onDragStart={(event) => { event.dataTransfer.setData('text/plain', item.id); setDragged(item.id) }}
            onDragOver={(event) => { if (dragged) event.preventDefault() }}
            onDrop={(event) => { event.preventDefault(); if (dragged) move(dragged, item.id); setDragged(null) }}
            onDragEnd={() => setDragged(null)}>
            <div className="fx-layer-row">
              <button type="button" className="sk-link" aria-pressed={layer.id === item.id} onClick={() => setLayerId(item.id)}>{layer.id === item.id ? '고른 층 · ' : ''}{STYLE_LABEL[item.style]}</button>
              {canEdit && <><button type="button" className="sk-link" aria-label={`${index + 1}번 층 위로`} disabled={index === 0} onClick={() => move(item.id, layers[index - 1].id)}>↑</button>
                <button type="button" className="sk-link" aria-label={`${index + 1}번 층 아래로`} disabled={index === layers.length - 1} onClick={() => move(item.id, layers[index + 1].id)}>↓</button></>}
            </div>
            <span className="caption">{item.order < 0 ? '캐릭터 뒤' : '캐릭터 앞'}{item.delayMs > 0 && ` · ${item.delayMs}ms 지연`}{copied[item.id] && ` · ${copied[item.id]}에서 복사`}</span>
            {item.style === 'sheet' && !sheet && <span className="caption fx-problem">시트 없음</span>}
          </li>)}</ol>
          {canEdit ? <>
            <div className="fx-layer-row">
              <select className="input" aria-label="추가할 층 재료" value={addMaterial} onChange={(event) => setAddMaterial(event.target.value)}>
                <optgroup label="기본 재료">{styles.map((style) => <option key={style} value={style}>{STYLE_LABEL[style]}</option>)}</optgroup>
                <optgroup label="다른 이펙트의 첫 층에서 복사">{plays.effects.filter((item) => item.id !== draft.id && item.effect && effectLayers(item.effect)[0].style !== 'sheet').map((item) => <option key={item.id} value={`copy:${item.id}`}>{item.effect?.name}</option>)}</optgroup>
              </select><Button onClick={addLayer}>층 더하기</Button>
            </div>
            <label className="xp-field"><span className="fx-lbl">고른 층의 재료</span><select className="input" value={layer.style} onChange={(event) => {
              const style = styles.find((item) => item === event.target.value)
              if (style) changeMaterial(style)
            }}>{styles.map((style) => <option key={style} value={style}>{STYLE_LABEL[style]}</option>)}</select></label>
            <LayerFields layer={layer} onChange={changeLayer} />
            {layers.length > 1 && <Button variant="text" onClick={removeLayer}>고른 층 빼기</Button>}
            {layers.some(({ trigger }) => trigger !== 'inherit' && trigger.kind === 'motion') && <p className="caption">동작 사건은 저장됩니다. 현재는 이펙트를 부른 명중 또는 시전 시점에 재생합니다.</p>}
          </> : <><p className="caption">기본 모양 · 옛 파일을 편집하려면 새 형식으로 복제하세요.</p><Button onClick={duplicate}>복제해서 편집</Button></>}
          {!canEdit && notice && <p role="alert" className="sk-problem">{notice}</p>}
        </section>
        {canEdit && <section className="sk-card sk-values" aria-label="값 직접 고치기">
          <div className="sk-card-head"><h2 className="sk-card-title">값 직접 고치기</h2><span className="sk-meta" role="status">{save.kind === 'saving' && <Spinner />}{saveText(save)}</span></div>
          {frequent.map((spec) => {
            const value = params.get(spec.key)
            return <label key={spec.key} className="sk-value"><span>{spec.label}</span><span className="sk-value-input">
              <NumberInput value={typeof value === 'number' ? value : 0} min={spec.min} max={spec.max} label={`${spec.label} (${spec.unit})`} onCommit={(next) => setParam(spec.key, next)} />
              <span className="sk-meta">{spec.unit}</span></span></label>
          })}
          {!expanded && layer.style === 'sheet' && <p className="sk-meta">프레임 이미지 이펙트의 시트와 프레임 크기는 아래 ‘모든 값 펼치기’에서 고칩니다.</p>}
          <LayerCurves layer={layer} palettes={palettes} sheet={sheet} attacker={attacker ?? null} onChange={changeLayer} />
          {problems.length > 0 && <ul className="sk-problem" role="alert">{problems.map((item) => <li key={item}>{item}</li>)}</ul>}
          {entry.problem && entry.effect && <p className="sk-problem">{entry.problem}</p>}
          <button type="button" className="sk-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '자주 쓰는 값만 보기' : '모든 값 펼치기 (이름, 색, 모든 수치)'}</button>
          {/* The full list floats over the screen (2026-11-17); it edits the same draft as the values above. */}
          {expanded && <FloatingPanel id="effect-all-values" title={`모든 값 · ${draft.name || entry.id}`} onClose={() => setExpanded(false)}
            size={{ width: 660, height: Math.min(760, window.innerHeight - 120), y: 96 }}>
            <div className="sk-all-cols">
              <div className="sk-all-col">
                <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="이펙트 이름" maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
                <label className="xp-field"><span className="fx-lbl">설명</span><textarea className="input" rows={2} aria-label="이펙트 설명" maxLength={300} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
              </div>
              <div className="sk-all-col"><ParamsEditor key={layer.id} gameId={gameId} effectId={draft.id} draft={layer} onChange={changeLayer} imported={imported} onImported={pick} existing={entry.sheetImage} /></div>
            </div>
            <p className="sk-meta">여기서 고치면 이 이펙트를 쓰는 스킬 {entry.usedBy.length}개가 모두 바뀝니다.</p>
            <div className="sk-row">
              <Button onClick={duplicate}>복제</Button>
              <Button onClick={() => { if (!window.confirm(`이펙트 “${draft.name}”을 지울까요?${entry.usedBy.length > 0 ? ` 이 이펙트를 쓰는 스킬 ${entry.usedBy.length}개에는 ‘붙인 이펙트 파일 없음’이 뜹니다.` : ''}`)) return; void window.wb.deleteEffect(gameId, draft.id).then((result) => result.ok ? onDeleted() : setNotice(result.message)) }}>삭제</Button>
              <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치</Button>
              {entry.aseprite && <Button onClick={() => void window.wb.openEffectAseprite(gameId, draft.id)}>Aseprite로 열기</Button>}
            </div>
            {notice && <p role="alert" className="sk-problem">{notice}</p>}
          </FloatingPanel>}
        </section>}
        <EffectBakeCard key={entry.id} gameId={gameId} effectId={entry.id} dirty={dirty}
          revision={`${saved}|${picks}|${gameColors.join(',')}`} attacker={palettes.attacker} />
      </aside>
    </div>
  </Root>
}
