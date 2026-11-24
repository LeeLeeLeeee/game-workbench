import { useEffect, useState } from 'react'
import { canonical, PARAM_SPECS, parseEffect, STYLE_LABEL, type EffectFile } from '../../shared/playAssets'
import type { CharacterRow, EffectEntry } from '../../shared/types'
import { EffectPreview, ParamsEditor } from '../assets/play/EffectFields'
import { useUnsaved } from '../control/appControl'
import { NumberInput } from '../gym/StageView'
import { Button, FloatingPanel, Icon, Spinner } from '../ui'
import { saveText, useAutosave } from './autosave'
import './skills.css'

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
  const fileVersion = entry.effect ? canonical(entry.effect) : entry.problem ?? ''
  const dirty = draft !== null && canonical(draft) !== saved || imported !== null
  useUnsaved(`effect:${entry.id}`, `이펙트 ‘${draft?.name ?? entry.id}’ 저장 안 한 변경`, dirty, { gameId, tab: 'skills' })
  useEffect(() => {
    if (dirty || !entry.effect) return
    setDraft(entry.effect)
    setSaved(canonical(entry.effect))
  }, [fileVersion]) // reacts to the file only; edits that cannot be saved yet are kept

  const problems = draft ? (() => { const parsed = parseEffect(draft); return parsed.ok ? [] : parsed.problems })() : []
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

  const params = new Map<string, unknown>(draft.style === 'sheet' ? [] : Object.entries(draft.params))
  const frequent = draft.style === 'sheet' ? [] : PARAM_SPECS[draft.style].slice(0, 3)
  const setParam = (key: string, value: number): void => {
    if (draft.style === 'sheet') return
    setDraft({ ...draft, params: { ...draft.params, [key]: value } } as EffectFile) // same style, one field replaced
  }
  return <Root className={frame} aria-label="이펙트 화면">
    <header className="sk-head">
      <div>
        {!embedded && <>
          <Button variant="text" className="sk-back" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트</Button>
          <h1 className="sk-title">{draft.name}</h1>
        </>}
        <p className="sk-sub">이펙트 · {STYLE_LABEL[draft.style]} · 쓰는 스킬 {entry.usedBy.length}개</p>
      </div>
    </header>
    <div className="sk-body">
      <section className="sk-stage" aria-label="무대">
        <EffectPreview gameId={gameId} effect={draft} sheet={imported?.image ?? entry.sheetImage} characters={characters} />
      </section>
      <aside className="sk-side" aria-label="다듬기">
        {!embedded && <section className="sk-card sk-refine" aria-label="에이전트와 다듬기">
          <h2 className="sk-card-title">에이전트와 다듬기</h2>
          <p className="sk-said">이펙트는 그것을 쓰는 스킬 화면에서 에이전트에게 맡깁니다. 에이전트가 고친 이펙트는 확정할 때 새 이펙트로 저장되고, 이 이펙트는 바뀌지 않습니다.</p>
          {entry.usedBy.length ? <ul className="sk-links">{entry.usedBy.map((skill) => <li key={skill.id}><Button variant="text" onClick={() => onOpenSkill?.(skill.id)}>{skill.name} 스킬 화면 열기</Button></li>)}</ul>
            : <p className="sk-meta">아직 이 이펙트를 쓰는 스킬이 없습니다. 스킬 화면의 ‘모든 값 펼치기’에서 ‘이펙트 붙이기’를 누르세요.</p>}
        </section>}
        <section className="sk-card sk-values" aria-label="값 직접 고치기">
          <div className="sk-card-head"><h2 className="sk-card-title">값 직접 고치기</h2><span className="sk-meta" role="status">{save.kind === 'saving' && <Spinner />}{saveText(save)}</span></div>
          {frequent.map((spec) => {
            const value = params.get(spec.key)
            return <label key={spec.key} className="sk-value"><span>{spec.label}</span><span className="sk-value-input">
              <NumberInput value={typeof value === 'number' ? value : 0} min={spec.min} max={spec.max} label={`${spec.label} (${spec.unit})`} onCommit={(next) => setParam(spec.key, next)} />
              <span className="sk-meta">{spec.unit}</span></span></label>
          })}
          {!expanded && draft.style === 'sheet' && <p className="sk-meta">프레임 이미지 이펙트의 시트와 프레임 크기는 아래 ‘모든 값 펼치기’에서 고칩니다.</p>}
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
              <div className="sk-all-col"><ParamsEditor gameId={gameId} draft={draft} onChange={setDraft} imported={imported} onImported={pick} existing={entry.sheetImage} /></div>
            </div>
            <p className="sk-meta">여기서 고치면 이 이펙트를 쓰는 스킬 {entry.usedBy.length}개가 모두 바뀝니다.</p>
            <div className="sk-row">
              <Button onClick={() => { if (dirty && !window.confirm('저장되지 않은 변경은 복제에 들어가지 않습니다. 계속할까요?')) return; void window.wb.duplicateEffect(gameId, draft.id).then((result) => result.ok ? onDuplicated(result.id) : setNotice(result.message)) }}>복제</Button>
              <Button onClick={() => { if (!window.confirm(`이펙트 “${draft.name}”을 지울까요?${entry.usedBy.length > 0 ? ` 이 이펙트를 쓰는 스킬 ${entry.usedBy.length}개에는 ‘붙인 이펙트 파일 없음’이 뜹니다.` : ''}`)) return; void window.wb.deleteEffect(gameId, draft.id).then((result) => result.ok ? onDeleted() : setNotice(result.message)) }}>삭제</Button>
              <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치</Button>
              {entry.aseprite && <Button onClick={() => void window.wb.openEffectAseprite(gameId, draft.id)}>Aseprite로 열기</Button>}
            </div>
            {notice && <p role="alert" className="sk-problem">{notice}</p>}
          </FloatingPanel>}
        </section>
      </aside>
    </div>
  </Root>
}
