import type { CombatLabStart } from '../../gym/CombatLab'
import { skillKeyLabel, type SkillKey } from '../../../shared/characterSettings'
import { isCharacter } from '../../../shared/maker/kinds'
import type { RequestMotion } from '../AssetsTab'
import { useCallback, useEffect, useRef, useState } from 'react'
import { skillNamesAddonProblem } from '../../../shared/gymPlayConnection'
import type { SkillNamesImportPreview, SkillNamesImportSource } from '../../../shared/skillNames'
import { errorText } from '../../input'
import { useNewest } from '../../wb/useNewest'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { Button, Icon, Spinner } from '../../ui'
import { PlayAddonUpdate, usePlayAddon } from '../../gym/PlayAddonUpdate'
import { AssetLibrary } from '../AssetLibrary'
import { SkillTable } from './SkillTable'
import { EffectSheet } from '../../skills/EffectSheet'
import { RemovedMotionNotice } from '../../skills/RemovedMotionNotice'
import { SkillSheet } from '../../skills/SkillSheet'

/** An effect or skill to open. Effects are made in aixel, skills on a character's stage. */
export type PlayOpen = { kind: 'effect'; id: string } | { kind: 'skill'; id: string; focusGameName?: boolean; pickMotion?: boolean }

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
        <span role="status">스킬 경로를 {entry.source}에서 읽는 게임 코드 ({entry.references.join(', ')})</span>
        {index === 0 && problem && <p role="status" className="caption">{problem}</p>}
        {index === 0 && <PlayAddonUpdate gameId={gameId} addon={addon} install compact />}
      </div>
      {state && !problem && <Button disabled={working} onClick={() => onRequest(entry)}>에이전트에게 잇기 맡기기</Button>}
    </div>)}
  </>
}

/** 스킬·이펙트 › 목록: the effect and skill library, each opened as one sheet (스킬 한 장 · 이펙트 한 장, 2026-11-15). */
export function PlayLibrary({ gameId, initial, onCharacter, onShowCharacter, onNewSkill, onOpenSettings, onCombat, onOpenExperiment, onFree, onRequestMotion }: {
  gameId: string; initial: PlayOpen | null
  /** The first skill was opened from a character's stage: closing it goes back there. */
  onCharacter?: () => void
  onShowCharacter: (name: string) => void
  /** 새 스킬 is made on a character's stage: the hero's, else the first one's; null when the game has none. */
  onNewSkill: (character: string | null) => void
  onOpenSettings: (tab?: 'assetFolder') => void
  onRequestMotion: RequestMotion
  /** 스킬·피격 실험 for this skill (the full scene editor). */
  onCombat: (id: string, start?: CombatLabStart) => void
  onOpenExperiment: (experiment: string, attempt: string | null) => void
  /** 자유 실험 (no skill file). */
  onFree: () => void
}) {
  const [unbound, setUnbound] = useState<{ id: string; character: string; motion: string; name: string; keys: SkillKey[] } | null>(null)
  const [keyError, setKeyError] = useState('')
  const [needsCharacter, setNeedsCharacter] = useState(false)
  const [play, setPlay] = useState<PlayOpen | null>(initial)
  const { data: plays, error: playsError, reload: loadPlays } = useWorkbenchQuery((wb) => wb.listPlayAssets(gameId), [gameId], { gameId, scopes: ['effects', 'assets', 'settings', 'characterSettings'] })
  const { data: list, error: listError } = useWorkbenchQuery((wb) => wb.listCharacters(gameId), [gameId], { gameId, scopes: ['assets', 'settings'] })
  const error = [playsError, listError].filter(Boolean).join(' · ') || null
  const [nameProblems, setNameProblems] = useState<string[]>([])
  const [defaultCount, setDefaultCount] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ file: SkillNamesImportPreview; sha256: string | null } | null>(null)
  const [imports, setImports] = useState<SkillNamesImportSource[]>([])
  const [importMessage, setImportMessage] = useState('')
  const [importProblem, setImportProblem] = useState('')
  const [nameNeeded, setNameNeeded] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const confirm = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (preview && !confirm.current?.open) confirm.current?.showModal()
  }, [preview])

  const startedNames = useNewest()
  const loadNames = useCallback(async () => {
    const newest = startedNames()
    try {
      const view = await window.wb.skillNames(gameId, true)
      if (!newest()) return
      setNameProblems(view.problems)
      setImports(view.imports ?? [])
      const file = view.sha256 === null && !view.problems.length
        ? await window.wb.skillNamesImportPreview(gameId, 'data/assets.json')
        : null
      if (newest()) setDefaultCount(file?.count ?? null)
    } catch (error) { if (!newest()) return; setNameProblems([errorText(error)]); setDefaultCount(null); setImports([]) }
  }, [gameId, startedNames])
  useEffect(() => {
    void loadNames()
    const focus = (): void => { loadPlays(); void loadNames() }
    window.addEventListener('focus', focus)
    const off = window.wb.onChanged((event) => {
      if (event.gameId !== gameId) return
      if (event.scope === 'effects' || event.scope === 'assets' || event.scope === 'settings') void loadNames()
    })
    return () => { off(); window.removeEventListener('focus', focus) }
  }, [gameId, loadPlays, loadNames])

  const openImport = async (source: string): Promise<void> => {
    setWorking(true)
    setImportProblem('')
    setImportMessage('')
    setNameNeeded(null)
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
    setNameNeeded(null)
    try {
      const assets = await window.wb.listPlayAssets(gameId)
      const usable = assets.skills.filter((entry) => entry.skill?.version === 2)
      const skill = usable.find((entry) => entry.gameNames?.some((name) => imported.names.includes(name))) ?? usable[0]
      if (!skill) { setImportProblem('판정 스킬 없음'); return }
      if (!assets.skills.some((entry) => entry.gameNames?.length)) {
        setNameNeeded(skill.id)
        return
      }
      const { scene } = await window.wb.gymPlayConnection(gameId)
      const want = `\`${imported.source}\`에서 읽던 스킬 경로는 \`Assets.skill_path\`로 찾도록 바꿔 주세요. 소리 설정은 기존 파일에서 계속 읽으세요.`
      const result = await window.wb.gymWiringRequest(gameId, { skill: skill.id, scene, want })
      if (!result.ok) { setImportProblem(result.message); return }
      if (result.experiment) onOpenExperiment(result.experiment, result.id)
    } catch (error) { setImportProblem(errorText(error)) } finally { setWorking(false) }
  }

  const rows = list?.characters ?? []
  const back = (): void => { setPlay(null); loadPlays(); void loadNames() }
  const newSkill = async (): Promise<void> => {
    let first: string | null = null
    for (const { name } of rows.filter(row => isCharacter(row) && row.role !== 'portrait')) {
      const view = await window.wb.getCharacter(gameId, name).catch(() => null)
      if (!view?.motions.length) continue
      if (view.role === 'player') return onNewSkill(name)
      first ??= name
    }
    if (first) return onNewSkill(first)
    setNeedsCharacter(true)
  }
  const open = (next: { kind: 'effect' | 'skill'; id: string }): void => { setPlay(next); loadPlays() }

  const undoKeys = async () => {
    if (!unbound || working) return
    setWorking(true)
    try {
      const { id, character, motion, keys } = unbound
      const result = await window.wb.repairSkillMotion(gameId, id, character, motion, 'rebind', keys)
      if (!result.ok) return setKeyError(result.message)
      setUnbound(null)
      loadPlays()
    } catch (error) { setKeyError(errorText(error)) } finally { setWorking(false) }
  }
  const missingKeys = plays?.missingSkillKeys ?? []
  const missing = missingKeys[0]
  const owner = missing && rows.find(row => row.name === missing.character)
  if (play === null) return <><AssetLibrary notice={error} onOpenAssetFolder={() => onOpenSettings('assetFolder')} onNew={() => void newSkill()}
    more={[{ label: '다른 파일에서 이름 가져오기…', onSelect: () => void openImport(''), disabled: working }]}
    motionNotice={entry => <RemovedMotionNotice key={entry.id} gameId={gameId}
      entry={entry} onChanged={keys => {
        if (keys && entry.skill) {
          const { character, motion, name } = entry.skill
          setUnbound({ id: entry.id, character, motion, name, keys })
          setKeyError('')
        }
        loadPlays()
      }} onPick={() => setPlay({ kind: 'skill', id: entry.id, pickMotion: true })} />}
    skillNotice={<>
      {unbound && <div className="al-notice removed-motion" role="status">
        <span>{unbound.name} · {unbound.keys.map(skillKeyLabel).join(', ')} 키에서 뺐어요</span>
        <Button disabled={working} onClick={() => void undoKeys()}>키에서 빼기 취소</Button>
        {keyError && <span role="alert">{keyError}</span>}
        <Button onClick={() => setUnbound(null)}>닫기</Button>
      </div>}
      {missing && <div className="al-notice removed-motion" role="status">
        <strong>키에 연결한 스킬이 없어요</strong>
        <span>{owner?.displayName ?? missing.character} · {missing.keys.map(skillKeyLabel).join(', ')} · {missing.id}</span>
        {missingKeys.length > 1 && <span>외 {missingKeys.length - 1}개</span>}
        {owner && <Button onClick={() => onShowCharacter(missing.character)}>캐릭터에서 키 고치기</Button>}
      </div>}
      {needsCharacter && <div className="al-notice" role="status">스킬을 만들려면 동작이 있는 캐릭터를 먼저 가져오세요.
        <Button onClick={() => onNewSkill(null)}>aixel에서 가져오기</Button></div>}
      {nameProblems.length > 0 && <p className="al-notice" role="alert">스킬 대응표 · {nameProblems.join(' · ')}</p>}
      {defaultCount !== null && <div className="al-notice"><span>data/assets.json · 게임 행동 이름 {defaultCount}개</span>
        <Button disabled={working} onClick={() => void openImport('data/assets.json')}>대응표로 가져오기</Button></div>}
      {imports.length > 0 && <SkillImportNotices key={gameId} gameId={gameId} imports={imports} working={working}
        onRequest={(entry) => void requestImportWiring(entry)} />}
      {importMessage && <p className="al-notice" role="status">{importMessage}</p>}
      {nameNeeded && <div className="al-notice"><span role="status">게임 이름 없음</span>
        <Button onClick={() => { setNameNeeded(null); setPlay({ kind: 'skill', id: nameNeeded, focusGameName: true }) }}>게임 이름 저장</Button>
      </div>}
      {!preview && importProblem && <p className="al-notice" role="alert">{importProblem}</p>}
    </>}
    plays={plays} characters={rows} onEffect={(id) => setPlay({ kind: 'effect', id })} onSkill={(id, focusGameName) => setPlay({ kind: 'skill', id, focusGameName })} onFree={onFree}
    skillTable={(skills, grouped) => <SkillTable gameId={gameId} skills={skills} grouped={grouped} effects={plays?.effects ?? []} characters={rows} onOpen={(id, focusGameName) => setPlay({ kind: 'skill', id, focusGameName })} onSaved={() => loadPlays()} />} />
    {preview && <dialog ref={confirm} className="al-skill-import" aria-label="게임 이름 가져오기"
      onCancel={(event) => { event.preventDefault(); if (!working) closeImport() }}>
      <h2>게임 이름 가져오기</h2>
      {preview.file.source && <p className="caption">{preview.file.source}</p>}
      <ul>{Object.entries(preview.file.skills).map(([name, { skill }]) => {
        const label = plays?.skills.find((entry) => entry.id === skill)?.skill?.name
        return <li key={name}>{name} → {label ?? '스킬 이름 없음'}</li>
      })}
        {preview.file.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
      {preview.file.source && Object.keys(preview.file.skills).length > 0 && <p className="caption">
        {preview.sha256 === null ? '대응표 만들기' : '대응표에 추가'} · 이름 {Object.keys(preview.file.skills).length}개
      </p>}
      {importProblem && <p role="alert">{importProblem}</p>}
      <div className="pa-row">
        <Button disabled={working} onClick={closeImport}>닫기</Button>
        <Button variant="primary" disabled={working || Object.keys(preview.file.skills).length === 0} onClick={() => void applyImport()}>가져오기</Button>
      </div>
    </dialog>}
  </>
  if (!plays && error) return <main className="detail-col"><Button variant="text" icon={<Icon name="chevronLeft" />} onClick={back}>스킬·이펙트 목록</Button>
    <p role="alert">{error}</p></main>
  if (!plays) return <main className="detail-col placeholder" role="status"><Spinner />불러오는 중…</main>
  const effect = play.kind === 'effect' ? plays.effects.find((entry) => entry.id === play.id) : undefined
  const skill = play.kind === 'skill' ? plays.skills.find((entry) => entry.id === play.id) : undefined
  if (effect) return <EffectSheet key={effect.id} gameId={gameId} entry={effect} characters={rows} onClose={back}
    onDeleted={() => { back(); loadPlays() }} />
  // 이펙트 원본 보기 opens the effect in a panel on the skill sheet (2026-11-17); the list still opens it as a page.
  if (skill) return <SkillSheet key={skill.id} onMotionRepair={loadPlays} pickRemovedMotion={play.kind === 'skill' && play.pickMotion} gameId={gameId} entry={skill} plays={plays} characters={rows} focusGameName={play.kind === 'skill' && play.focusGameName} onClose={onCharacter && play.id === initial?.id ? onCharacter : back} backLabel={onCharacter && play.id === initial?.id ? '캐릭터 무대' : undefined}
    onRequestMotion={onRequestMotion} onShowCharacter={onShowCharacter} onOpenSettings={onOpenSettings} onCombat={onCombat} onOpenExperiment={onOpenExperiment} onDuplicated={(id) => open({ kind: 'skill', id })} onDeleted={() => { back(); loadPlays() }} />
  return <main className="detail-col"><Button variant="text" icon={<Icon name="chevronLeft" />} onClick={back}>스킬·이펙트 목록</Button>
    <p role="alert">{play.kind === 'effect' ? '이펙트' : '스킬'} 파일 없음</p></main>
}
