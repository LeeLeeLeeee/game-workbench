import { isCharacter } from '../../../shared/maker/kinds'
import type { RequestMotion } from '../AssetsTab'
import { useCallback, useEffect, useRef, useState } from 'react'
import { skillNamesAddonProblem } from '../../../shared/gymPlayConnection'
import type { SkillNamesImportPreview, SkillNamesImportSource } from '../../../shared/skillNames'
import type { CharacterListView, PlayAssetList } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon, Spinner } from '../../ui'
import { PlayAddonUpdate, usePlayAddon } from '../../gym/PlayAddonUpdate'
import { AssetLibrary } from '../AssetLibrary'
import type { PathRef } from '../../../shared/paths'
import { PathEditor, WeaponTipButton } from './PathEditor'
import { PlayNew } from './PlayNew'
import { SkillTable } from './SkillTable'
import { EffectSheet } from '../../skills/EffectSheet'
import { SkillSheet } from '../../skills/SkillSheet'

/** An effect or skill to open; id null = a new one of that kind. */
export type PlayOpen = { kind: 'effect' | 'skill'; id: string | null }

function SkillImportNotices({ gameId, imports, working, onRequest }: {
  gameId: string; imports: SkillNamesImportSource[]; working: boolean; onRequest: (source: SkillNamesImportSource) => void
}) {
  const [readError, setReadError] = useState('')
  const addon = usePlayAddon(gameId, setReadError)
  const [state] = addon
  const problem = state ? skillNamesAddonProblem(state) : readError
  return <>
    {imports.map((entry, index) => <div className="al-notice" key={entry.source}>
      <div>
        <span role="status">{entry.source}을 읽는 게임 코드 ({entry.references.join(', ')})</span>
        {index === 0 && problem && <p role="status" className="caption">{problem}</p>}
        {index === 0 && <PlayAddonUpdate gameId={gameId} addon={addon} install compact />}
      </div>
      {state && !problem && <Button disabled={working} onClick={() => onRequest(entry)}>에이전트에게 잇기 맡기기</Button>}
    </div>)}
  </>
}

/** 스킬·이펙트 › 목록: the effect and skill library, each opened as one sheet (스킬 한 장 · 이펙트 한 장, 2026-11-15). */
export function PlayLibrary({ gameId, initial, onOpenSettings, onCombat, onOpenExperiment, onFree, onRequestMotion }: {
  gameId: string; initial: PlayOpen | null
  onOpenSettings: () => void
  onRequestMotion: RequestMotion
  /** 스킬·피격 실험 for this skill (the full scene editor). */
  onCombat: (id: string) => void
  onOpenExperiment: (experiment: string, attempt: string | null) => void
  /** 자유 실험 (no skill file). */
  onFree: () => void
}) {
  const [play, setPlay] = useState<PlayOpen | null>(initial)
  const [drawing, setDrawing] = useState<boolean | PathRef>(false)
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [list, setList] = useState<CharacterListView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [nameProblems, setNameProblems] = useState<string[]>([])
  const [defaultCount, setDefaultCount] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ file: SkillNamesImportPreview; sha256: string | null } | null>(null)
  const [imports, setImports] = useState<SkillNamesImportSource[]>([])
  const [importMessage, setImportMessage] = useState('')
  const [importProblem, setImportProblem] = useState('')
  const [working, setWorking] = useState(false)
  const confirm = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (preview && !confirm.current?.open) confirm.current?.showModal()
  }, [preview])

  const loadPlays = useCallback(async () => {
    try { setPlays(await window.wb.listPlayAssets(gameId)) } catch { setPlays({ effects: [], skills: [] }) }
  }, [gameId])
  const loadList = useCallback(async () => {
    try { setList(await window.wb.listCharacters(gameId)); setError(null) } catch (e) { setError(errorText(e)) }
  }, [gameId])
  const loadNames = useCallback(async () => {
    try {
      const view = await window.wb.skillNames(gameId, true)
      setNameProblems(view.problems)
      setImports(view.imports ?? [])
      const file = view.sha256 === null && !view.problems.length
        ? await window.wb.skillNamesImportPreview(gameId, 'data/assets.json')
        : null
      setDefaultCount(file?.count ?? null)
    } catch (error) { setNameProblems([errorText(error)]); setDefaultCount(null); setImports([]) }
  }, [gameId])
  useEffect(() => {
    void loadPlays()
    void loadNames()
    void loadList()
    const focus = (): void => { void loadPlays(); void loadNames() }
    window.addEventListener('focus', focus)
    const off = window.wb.onChanged((event) => {
      if (event.gameId !== gameId) return
      if (event.scope === 'effects' || event.scope === 'assets' || event.scope === 'settings') focus()
      if (event.scope === 'assets' || event.scope === 'settings') void loadList()
    })
    return () => { off(); window.removeEventListener('focus', focus) }
  }, [gameId, loadPlays, loadList, loadNames])

  const openImport = async (source: string): Promise<void> => {
    setWorking(true)
    setImportProblem('')
    setImportMessage('')
    try {
      const [file, view] = await Promise.all([window.wb.skillNamesImportPreview(gameId, source), window.wb.skillNames(gameId)])
      if (file.source || file.problems.length) setPreview({ file, sha256: view.sha256 })
    } catch (error) { setImportProblem(errorText(error)) } finally { setWorking(false) }
  }

  const closeImport = (): void => { setPreview(null); setImportProblem('') }
  const applyImport = async (): Promise<void> => {
    const source = preview?.file.source
    if (!preview || !source || working) return
    setWorking(true)
    setImportProblem('')
    try {
      const result = await window.wb.importSkillNames(gameId, source, preview.sha256)
      if (!result.ok) { setImportProblem(result.message); return }
      setDefaultCount(null)
      if (!result.references.length) setImportMessage(`${source}에서 게임 이름을 가져왔습니다.`)
      closeImport()
      void loadNames()
    } catch (error) { setImportProblem(errorText(error)) } finally { setWorking(false) }
  }

  const requestImportWiring = async (imported: SkillNamesImportSource): Promise<void> => {
    if (working) return
    setWorking(true)
    setImportProblem('')
    try {
      const assets = await window.wb.listPlayAssets(gameId)
      if (!assets.skills.some((entry) => entry.gameNames?.length)) {
        setImportProblem('스킬 대응표에 게임 이름을 먼저 저장하세요.')
        return
      }
      const usable = assets.skills.filter((entry) => entry.skill?.version === 2)
      const skill = usable.find((entry) => entry.gameNames?.some((name) => imported.names.includes(name))) ?? usable[0]
      if (!skill) { setImportProblem('전투 잇기에 쓸 판정 스킬을 먼저 저장하세요.'); return }
      const { scene } = await window.wb.gymPlayConnection(gameId)
      const want = `\`${imported.source}\`에서 읽던 스킬 경로는 \`Assets.skill_path\`로 찾도록 바꿔 주세요. 소리 설정은 기존 파일에서 계속 읽으세요.`
      const result = await window.wb.gymWiringRequest(gameId, { skill: skill.id, scene, want })
      if (!result.ok) { setImportProblem(result.message); return }
      if (result.experiment) onOpenExperiment(result.experiment, result.id)
    } catch (error) { setImportProblem(errorText(error)) } finally { setWorking(false) }
  }

  const rows = list?.characters ?? []
  const back = (): void => { setPlay(null); void loadPlays(); void loadNames() }
  const open = (next: { kind: 'effect' | 'skill'; id: string }): void => { setPlay(next); void loadPlays() }

  if (play === null) return <><AssetLibrary notice={error} onOpenSettings={onOpenSettings} onNew={(kind) => setPlay({ kind, id: null })}
    onDrawPath={() => setDrawing(true)} drawingPath={!!drawing}
    more={[{ label: '다른 파일에서 이름 가져오기…', onSelect: () => void openImport(''), disabled: working }]}
    skillNotice={<>
      <div className="al-notice"><WeaponTipButton gameId={gameId} characters={rows.filter(isCharacter)} onOpen={setDrawing} /></div>
      {nameProblems.length > 0 && <p className="al-notice" role="alert">스킬 대응표 · {nameProblems.join(' · ')}</p>}
      {defaultCount !== null && <div className="al-notice"><span>data/assets.json에 게임 행동 이름 {defaultCount}개가 있습니다</span>
        <Button disabled={working} onClick={() => void openImport('data/assets.json')}>대응표로 가져오기</Button></div>}
      {imports.length > 0 && <SkillImportNotices key={gameId} gameId={gameId} imports={imports} working={working}
        onRequest={(entry) => void requestImportWiring(entry)} />}
      {importMessage && <p className="al-notice" role="status">{importMessage}</p>}
      {!preview && importProblem && <p className="al-notice" role="alert">{importProblem}</p>}
    </>}
    plays={plays} onEffect={(id) => setPlay({ kind: 'effect', id })} onSkill={(id) => setPlay({ kind: 'skill', id })} onFree={onFree}
    skillTable={(skills, grouped) => <SkillTable gameId={gameId} skills={skills} grouped={grouped} effects={plays?.effects ?? []} characters={rows} onOpen={(id) => setPlay({ kind: 'skill', id })} onSaved={() => void loadPlays()} />} />
    {preview && <dialog ref={confirm} className="al-skill-import" aria-label="게임 이름 가져오기"
      onCancel={(event) => { event.preventDefault(); if (!working) closeImport() }}>
      <h2>게임 이름 가져오기</h2>
      {preview.file.source && <p className="caption">{preview.file.source}</p>}
      <ul>{Object.entries(preview.file.skills).map(([name, { skill }]) => {
        const label = plays?.skills.find((entry) => entry.id === skill)?.skill?.name
        return <li key={name}>{name} → {label ? `${label}(${skill})` : skill}</li>
      })}
        {preview.file.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
      {preview.file.source && Object.keys(preview.file.skills).length > 0 && <p className="caption">
        {preview.sha256 === null ? 'workbench-skills.json을 새로 만듭니다.' : 'workbench-skills.json에 이름을 더합니다.'} {preview.file.source}과 게임 코드는 그대로 둡니다.
      </p>}
      {importProblem && <p role="alert">{importProblem}</p>}
      <div className="pa-row">
        <Button disabled={working} onClick={closeImport}>닫기</Button>
        <Button variant="primary" disabled={working || Object.keys(preview.file.skills).length === 0} onClick={() => void applyImport()}>가져오기</Button>
      </div>
    </dialog>}
    {drawing && <PathEditor gameId={gameId} characters={rows} initialCharacter="" initialAnchor="actorFeet"
      initialPath={typeof drawing === 'object' ? drawing : undefined}
      onClose={() => setDrawing(false)} onExported={(id) => { setDrawing(false); open({ kind: 'effect', id }) }} />}
  </>
  if (play.id === null) return <PlayNew gameId={gameId} kind={play.kind} characters={rows.filter(isCharacter)} onRequestMotion={onRequestMotion} onClose={back} onCreated={(id) => open({ kind: play.kind, id })} />
  if (!plays) return <main className="detail-col placeholder" role="status"><Spinner />불러오는 중…</main>
  const effect = play.kind === 'effect' ? plays.effects.find((entry) => entry.id === play.id) : undefined
  const skill = play.kind === 'skill' ? plays.skills.find((entry) => entry.id === play.id) : undefined
  if (effect) return <EffectSheet key={effect.id} gameId={gameId} entry={effect} characters={rows} onClose={back} onOpenSkill={(id) => open({ kind: 'skill', id })}
    onDuplicated={(id) => open({ kind: 'effect', id })} onDeleted={() => { back(); void loadPlays() }} />
  // 이펙트 원본 편집 opens the effect in a panel on the skill sheet (2026-11-17); the list still opens it as a page.
  if (skill) return <SkillSheet key={skill.id} gameId={gameId} entry={skill} plays={plays} characters={rows} onClose={back}
    onRequestMotion={onRequestMotion} onOpenSettings={onOpenSettings} onCombat={onCombat} onOpenExperiment={onOpenExperiment} onDuplicated={(id) => open({ kind: 'skill', id })} onDeleted={() => { back(); void loadPlays() }} />
  return <main className="detail-col"><Button variant="text" icon={<Icon name="chevronLeft" />} onClick={back}>스킬·이펙트 목록</Button>
    <p role="alert">{play.kind === 'effect' ? '이펙트' : '스킬'} {play.id}를 찾을 수 없습니다. 파일이 지워졌거나 이동했습니다.</p></main>
}
