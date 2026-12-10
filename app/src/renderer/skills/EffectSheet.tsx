import { useEffect, useState } from 'react'
import { canonical, effectLayers, STYLE_LABEL, type EffectLayer } from '../../shared/playAssets'
import type { CharacterRow, EffectEntry, PlayAssetList } from '../../shared/types'
import { EFFECT_PREVIEW_HELP, EffectPreview, useEffectPreview } from '../assets/play/EffectFields'
import { PlayAddonUpdate } from '../gym/PlayAddonUpdate'
import { Button, ReviewLayout, ScreenHeader, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../ui'
import { useCharacters } from './AttemptStage'
import { AixelOpenButton } from '../assets/aixel/entry'
import { EffectBakeBody, EffectBakeCard, useEffectBake } from './EffectBakeCard'
import './skills.css'

type EffectTab = 'layers' | 'bake'
const EFFECT_TABS: readonly { id: EffectTab; label: string }[] = [{ id: 'layers', label: '층' }, { id: 'bake', label: '굽기' }]

/** Effects are made and changed in aixel (M33, M35c); this sheet plays one, shows its bake record and says where to change it. */
const AIXEL_MANAGED = '이 이펙트는 aixel에서 고칩니다. aixel에서 고친 뒤 게임에 다시 보내면 새 판이 들어옵니다.'
const OLD_EFFECT = '이 이펙트는 여기서 고치지 않습니다. 바꾸려면 aixel에서 이펙트를 새로 만들어 보내고, 스킬에서 바꿔 끼웁니다.'

const lastsLabel = (layer: EffectLayer): string => {
  const { lasts } = layer
  if (lasts === 'once') return '한 번'
  if (lasts === 'cast') return '시전 동안'
  if (lasts) return `${lasts.ms / 1000}초`
  return layer.style === 'sheet' ? '' : '한 번'
}

/** The page's sentences, moved into "?" (Effect-Sheet.dc.html). */
const HELP: ScreenHelp = { topic: 'skill', items: [
  '이펙트는 aixel에서 만들고 고칩니다. 여기서는 재생해 보고 Godot용 시트 굽기 기록을 봅니다. 시트는 들어올 때 자동으로 굽습니다.',
  '이 앱에서 만든 옛 이펙트는 그대로 재생됩니다. 바꾸려면 aixel에서 새로 만들어 스킬에서 바꿔 끼웁니다.',
  '동작 사건은 저장됩니다. 현재는 이펙트를 부른 명중 또는 시전 시점에 재생합니다.',
  ...EFFECT_PREVIEW_HELP
] }
const NO_HELP: ScreenHelp = { topic: 'skill', items: [] }

/**
 * 이펙트 한 장 (Effect-Sheet .dc.html), read-only since M35c: the preview on the stage, the layers as a list, the bake record,
 * and where to change it (aixel). Inside a floating panel over a skill sheet (`embedded`) the cards stack.
 */
export function EffectSheet({ gameId, entry, characters, embedded = false, onClose, onDeleted }: {
  gameId: string; entry: EffectEntry; characters: CharacterRow[]
  /** 스킬 한 장's 이펙트 원본 보기: the sheet inside a floating panel over the skill; its bar names the effect and closes it. */
  embedded?: boolean
  /** The page's back button. */
  onClose?: () => void
  onDeleted: () => void
}) {
  const effect = entry.effect
  const [notice, setNotice] = useState('')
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
  const target = views[targetName]
  const map = views[mapName]
  const palettes = { game: gameColors, attacker: attacker?.paletteSwatches, target: target?.paletteSwatches }
  useEffect(() => {
    let active = true
    void window.wb.listPlayAssets(gameId).then((next) => { if (active) setPlays(next) })
    void window.wb.getSettings(gameId).then((next) => { if (active) setGameColors(next.paletteSwatches ?? []) })
    return () => { active = false }
  }, [gameId, entry.id])

  const bakeRevision = `${effect ? canonical(effect) : ''}|${gameColors.join(',')}|${canonical(entry.layerImageHashes ?? {})}`
  // The page's 굽기 is the 굽기 tab; the panel over a skill sheet keeps its own card. Bakes are automatic (M35a); the record
  // is compared with the imported seed.
  const bake = useEffectBake({ gameId, effectId: entry.id, dirty: false, revision: bakeRevision, seed: effect?.seed, attacker: palettes.attacker })
  const [tab, setTab] = useState<EffectTab>('layers')
  useScreenHelp(embedded ? NO_HELP : HELP)
  const sheet = entry.sheetImage
  // The page lays the preview's parts out itself (보기 줄, stage, 읽는 줄, the timeline under it); the panel over a skill
  // sheet stacks its own EffectPreview.
  const parts = useEffectPreview({ effect: embedded ? null : effect, sheet, layerImages: entry.layerImages, palettes, attacker: attacker ?? null, target: target ?? null, map: map ?? null,
    mapName, skill, skills: entry.usedBy, skillId, onSkill: setSkillId, spaceKey: !embedded })

  const fileProblem = <>
    <p role="alert" className="sk-problem">이 이펙트 파일을 읽을 수 없습니다: {entry.problem}</p>
    <p className="sk-meta">파일을 자동으로 고치거나 기본값으로 덮어쓰지 않습니다. 파일 위치에서 effect.json을 고치거나 복구하세요.</p>
    <div><Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`)}>파일 위치 열기</Button></div>
  </>
  if (!effect) {
    if (embedded) return <section className="sk-sheet sk-embedded" aria-label="이펙트 화면">{fileProblem}</section>
    return <div className="review-screen" role="region" aria-label="이펙트 화면">
      <ScreenHeader back={{ label: '스킬·이펙트', onClick: () => onClose?.() }} title={entry.id} meta="이펙트" status={{ word: '읽기 오류' }} />
      <div className="as-message fx-sheet-message">{fileProblem}</div>
    </div>
  }

  const layers = [...effectLayers(effect)].sort((a, b) => a.order - b.order)
  // aixel owns the sheet of its layer (contract 6-4: the `aixel` sheet layer, or the only one); the rest is the game's.
  const sheetLayers = layers.filter((item) => item.style === 'sheet')
  const layered = sheetLayers.some(item => item.sheet.file !== 'sheet.png')
  const aixelLayerId = entry.aixelManaged ? (sheetLayers.find((item) => item.id === 'aixel') ?? (sheetLayers.length === 1 ? sheetLayers[0] : undefined))?.id : undefined
  const remove = (): void => {
    if (!window.confirm(`이펙트 “${effect.name}”을 지울까요?${entry.usedBy.length > 0 ? ` 이 이펙트를 쓰는 스킬 ${entry.usedBy.length}개에는 ‘붙인 이펙트 파일 없음’이 뜹니다.` : ''}`)) return
    void window.wb.deleteEffect(gameId, effect.id).then((result) => result.ok ? onDeleted() : setNotice(result.message))
  }
  const where = (item: EffectLayer): string => {
    const aixelSheet = layered ? entry.aixelManaged && item.style === 'sheet' : item.id === aixelLayerId
    return [item.order < 0 ? '캐릭터 뒤' : '캐릭터 앞', (layered || item.lasts !== undefined) && lastsLabel(item),
      item.blend === 'add' && '더하기', item.delayMs > 0 && `${item.delayMs}ms 지연`, aixelSheet && 'aixel 시트'].filter(Boolean).join(' · ')
  }
  const layerList = <ol className="fx-layer-list">{layers.map((item) => <li key={item.id}>
    <div className="fx-layer-row"><span>{layered ? item.id : STYLE_LABEL[item.style]}</span>{!embedded && <span className="caption fx-layer-where">{where(item)}</span>}</div>
    {embedded && <span className="caption">{where(item)}</span>}
    {item.style === 'sheet' && !(item.sheet.file === 'sheet.png' ? sheet : entry.layerImages?.[item.sheet.file]) && <span className="caption fx-problem">시트 없음</span>}
  </li>)}</ol>
  const changeHere = <>
    <p className="caption">{entry.aixelManaged ? AIXEL_MANAGED : OLD_EFFECT}</p>
    {entry.aixelManaged && <div><AixelOpenButton gameId={gameId} target={{ screen: 'effect', effectId: entry.id }} /></div>}
  </>
  const problemLine = entry.problem && <p className="sk-problem">{entry.problem}</p>

  // M38: a layer effect (layers/ sheets) asks for the add-on that plays add blending and timed loops.
  const addonNotice = <PlayAddonUpdate gameId={gameId} feature={layered ? 'effectLayers' : 'effects'} inline />
  if (embedded) return <section className="sk-sheet sk-embedded" aria-label="이펙트 화면">
    <header className="sk-head"><div className="screen-head-main"><p className="sk-sub">이펙트{entry.aixelManaged ? ' · aixel에서 관리' : ''} · 층 {layers.length}개 · 쓰는 스킬 {entry.usedBy.length}개</p><div className="screen-head-notice">{addonNotice}</div></div></header>
    <div className="sk-body">
      <section className="sk-stage" aria-label="무대"><EffectPreview effect={effect} sheet={sheet} layerImages={entry.layerImages} palettes={palettes}
        attacker={attacker ?? null} target={target ?? null} map={map ?? null} mapName={mapName} skill={skill}
        skills={entry.usedBy} skillId={skillId} onSkill={setSkillId} /></section>
      <aside className="sk-side" aria-label="살펴보기">
        <section className="sk-card" aria-label="층">
          <div className="sk-card-head"><h2 className="sk-card-title">층 {layers.length}개</h2></div>
          {layerList}
          {changeHere}
          {problemLine}
        </section>
        <EffectBakeCard key={entry.id} gameId={gameId} effectId={entry.id} dirty={false} revision={bakeRevision} seed={effect.seed} attacker={palettes.attacker} />
      </aside>
    </div>
  </section>

  // 이펙트 한 장 (Effect-Sheet .dc.html): no 주 버튼 (bakes are automatic). The side panel's tabs are 층 · 굽기.
  const more: MoreItem[] = [
    { label: '삭제', onSelect: remove },
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, `${entry.dir}/effect.json`) }
  ]
  const status: ScreenStatus = entry.problem ? { word: '확인 필요', rest: entry.problem }
    : { word: bake.state }
  const head = <ScreenHeader back={{ label: '스킬·이펙트', onClick: () => onClose?.() }} title={effect.name} status={status} notice={addonNotice}
    meta={`이펙트${entry.aixelManaged ? ' · aixel에서 관리' : ''} · 층 ${layers.length}개 · 쓰는 스킬 ${entry.usedBy.length}개`} more={more} />
  const sideHead = <div className="view-tabs" role="group" aria-label="옆 패널 탭">
    {EFFECT_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={tab === item.id}
      onClick={() => setTab(item.id)}>{item.label}</button>)}
  </div>
  const side = <div className="review-side fx-sheet-side">
    <div className="sk-tab" hidden={tab !== 'layers'}>
      <section aria-label="층" className="review-section">
        <div className="as-section-head"><h2 className="side-panel-title">층 {layers.length}</h2></div>
        {layerList}
        {changeHere}
        {problemLine}
      </section>
    </div>
    <div className="sk-tab" hidden={tab !== 'bake'}><section aria-label="굽기" className="review-section"><EffectBakeBody bake={bake} /></section></div>
  </div>
  return <ReviewLayout rootLabel="이펙트 화면" label="이펙트 무대" head={head} view={parts.view} stage={parts.stage} read={parts.read} under={parts.under}
    sideHead={sideHead} side={side} notice={notice || bake.readError ? <>{notice && <p>{notice}</p>}
      {bake.readError && <p>굽기 기록을 읽을 수 없음: {bake.readError}</p>}</> : undefined} />
}
