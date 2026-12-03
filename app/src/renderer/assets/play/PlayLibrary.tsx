import { isCharacter } from '../../../shared/maker/kinds'
import type { RequestMotion } from '../AssetsTab'
import { useCallback, useEffect, useState } from 'react'
import type { CharacterListView, PlayAssetList } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon, Spinner } from '../../ui'
import { AssetLibrary } from '../AssetLibrary'
import { PathEditor } from './PathEditor'
import { PlayNew } from './PlayNew'
import { SkillTable } from './SkillTable'
import { EffectSheet } from '../../skills/EffectSheet'
import { SkillSheet } from '../../skills/SkillSheet'

/** An effect or skill to open; id null = a new one of that kind. */
export type PlayOpen = { kind: 'effect' | 'skill'; id: string | null }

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
  const [drawing, setDrawing] = useState(false)
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [list, setList] = useState<CharacterListView | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadPlays = useCallback(async () => {
    try { setPlays(await window.wb.listPlayAssets(gameId)) } catch { setPlays({ effects: [], skills: [] }) }
  }, [gameId])
  const loadList = useCallback(async () => {
    try { setList(await window.wb.listCharacters(gameId)); setError(null) } catch (e) { setError(errorText(e)) }
  }, [gameId])
  useEffect(() => {
    void loadPlays()
    void loadList()
    return window.wb.onChanged((event) => {
      if (event.gameId !== gameId) return
      if (event.scope === 'effects' || event.scope === 'assets' || event.scope === 'settings') void loadPlays()
      if (event.scope === 'assets' || event.scope === 'settings') void loadList()
    })
  }, [gameId, loadPlays, loadList])

  const rows = list?.characters ?? []
  const back = (): void => setPlay(null)
  const open = (next: { kind: 'effect' | 'skill'; id: string }): void => { setPlay(next); void loadPlays() }

  if (play === null) return <><AssetLibrary notice={error} onOpenSettings={onOpenSettings} onNew={(kind) => setPlay({ kind, id: null })}
    onDrawPath={() => setDrawing(true)} drawingPath={drawing}
    plays={plays} onEffect={(id) => setPlay({ kind: 'effect', id })} onSkill={(id) => setPlay({ kind: 'skill', id })} onFree={onFree}
    skillTable={(skills, grouped) => <SkillTable gameId={gameId} skills={skills} grouped={grouped} effects={plays?.effects ?? []} characters={rows} onOpen={(id) => setPlay({ kind: 'skill', id })} onSaved={() => void loadPlays()} />} />
    {drawing && <PathEditor gameId={gameId} characters={rows} initialCharacter="" initialAnchor="actorFeet"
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
