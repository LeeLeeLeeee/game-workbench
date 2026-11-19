import { useEffect, useId, useMemo, useState } from 'react'
import { AUTO_RUN_LIMIT, type AutoRun } from '../../../shared/agents'
import { ART_STYLES, type ArtStyleId } from '../../../shared/maker/artStyles'
import { CHARACTER_VIEWS, type CharacterView, type CriteriaPatch, type ItemSettings, type Outline, type SpecOptions } from '../../../shared/maker/files'
import { ASSET_KINDS, ITEM_SIZES, kindOf, type CameraView, type ReadyAssetKind } from '../../../shared/maker/kinds'
import { mapSizeProblem, type MapAssets, type MapSettings } from '../../../shared/maker/map'
import { REPEAT_DIRECTIONS, type MaterialSettings, type RepeatDirection } from '../../../shared/maker/material'
import { projectSide } from '../../../shared/maker/projection'
import type { PropSettings } from '../../../shared/maker/prop'
import { ASSET_NAME, CHARACTER_VIEW_LABELS, characterView, viewConflict, type AssetSetup, type CharacterStart, type SpecStart } from '../../../shared/maker/spec'
import { KIND_USER_STAGES } from '../../../shared/maker/stages'
import { wantsParts } from '../../../shared/maker/steps'
import { TEMPLATE_CARDS, generateSkeleton, templateById, type TemplateId } from '../../../shared/maker/templates'
import { tilesetSizeProblem, type FinishedMaterial, type TilesetMaterial, type TilesetSettings } from '../../../shared/maker/tileset'
import type { MakerActionResult, MakerView, PresetView, StyleRefOption } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, FloatingPanel, Icon, Spinner } from '../../ui'
import { useAutoContinue } from '../../ui/useAutoContinue'
import { screenOf } from '../maker/kindScreens'
import { MakerActions } from '../maker/MakerActions'
import { RequestPreview } from '../maker/RequestPreview'
import { DetailSettings } from './DetailSettings'
import './home.css'

/** 새 에셋 makes the six picture kinds; 이펙트 and 스킬 are made in 스킬·이펙트. */
const KINDS = ASSET_KINDS.filter((k) => k.ready).map((k) => ({ id: k.id as ReadyAssetKind, label: k.label }))
const TEMPLATES = TEMPLATE_CARDS.filter((card) => card.id !== 'empty')
const OUTLINES: readonly { id: Outline; label: string }[] = [
  { id: 'darkest', label: '외곽선 1px' },
  { id: 'hue-dark', label: '재질 색 외곽선' },
  { id: 'none', label: '외곽선 없음' }
]
/** What the agent does at each stage, and (white) what I do there. */
const STEP_LINES: Record<string, [string, string]> = {
  design: ['디자인 2장을 그립니다.', '하나를 고릅니다.'],
  pixel: ['픽셀 그림으로 옮깁니다.', '그림을 확정합니다.'],
  joints: ['관절을 찾습니다.', '위치를 확정합니다.'],
  parts: ['부위로 나눕니다.', '확정하면 게임에 들어갑니다.'],
  finish: ['마무리합니다.', '확정하면 게임에 들어갑니다.']
}
const MAP_LINES: Record<string, [string, string]> = { pixel: ['칸 색상표로 줄입니다.', '색상표를 확정합니다.'], finish: ['배치 초안을 만듭니다.', '확정하면 게임에 들어갑니다.'] }
/** The last stage's confirm puts the asset in the game (a character without parts: its pixel picture). */
const LAST_LINE = '확정하면 게임에 들어갑니다.'

type Template = { kind: 'template'; id: TemplateId } | { kind: 'preset'; preset: PresetView }
interface Style { artStyle: ArtStyleId | null; palette: { file: string | null; colors: string[] }; outline: Outline }
interface Settings {
  template: Template
  item: ItemSettings
  prop: PropSettings
  material: MaterialSettings
  tileset: TilesetSettings
  map: MapSettings
}
/** One asset to make: from the form, or one line of 여러 개 한꺼번에. */
interface Entry { char: string; title: string; description: string }
type Outcome = { char: string; text: string; ok: boolean }
/** A simple-form choice that 자세히 정하기 also edits (its own setup and the whole 기준); `options` = 부위·그림체 참고. */
type FormField = 'description' | 'style' | 'palette' | 'outline' | 'setup' | 'options'

const outlined = (kind: ReadyAssetKind): boolean => kind === 'character' || kind === 'item' || kind === 'prop'
/** The kinds made on the game's tile size (자세히 정하기's 한 칸 크기). */
const tiled = (kind: ReadyAssetKind): boolean => kind === 'prop' || kind === 'material' || kind === 'tileset' || kind === 'map'
/** The game's view and tile size on the kinds that follow them. */
const withGame = (s: Settings, view: CameraView, tileSize: number): Settings => ({ ...s, prop: { ...s.prop, tileSize, view }, material: { ...s.material, tileSize, view },
  tileset: { ...s.tileset, tileSize, view }, map: { ...s.map, tileSize, view } })
const DETAIL_UNSAVED = '자세히 정하기의 변경을 저장하지 못해 멈췄습니다. 자세히 정하기의 안내를 확인한 뒤 다시 눌러 주세요.'
/** How long a start waits for 자세히 정하기's saves before it stops; the edits stay and the next press tries again. */
const DETAIL_WAIT_MS = 10_000
const DETAIL_SLOW = '자세히 정하기의 저장이 10초 안에 끝나지 않아 멈췄습니다. 입력한 내용은 그대로 있습니다. 잠시 뒤 다시 눌러 주세요.'

function startOf(kind: ReadyAssetKind, s: Settings, description: string): SpecStart {
  if (kind === 'character') {
    const start: CharacterStart = s.template.kind === 'template' ? { kind: 'template', template: s.template.id } : { kind: 'preset', name: s.template.preset.name }
    return { kind: 'character', start }
  }
  if (kind === 'item') return { kind: 'item', item: s.item }
  if (kind === 'prop') return { kind: 'prop', prop: s.prop }
  if (kind === 'material') return { kind: 'material', material: s.material }
  if (kind === 'tileset') return { kind: 'tileset', tileset: s.tileset }
  return { kind: 'map', map: { ...s.map, description } }
}

/** A draft's own setup, saved again before its request (a character's skeleton is set when it is made). */
function setupOf(kind: ReadyAssetKind, s: Settings, description: string): AssetSetup | null {
  const start = startOf(kind, s, description)
  return start.kind === 'character' || start.kind === 'template' || start.kind === 'preset' ? null : start
}

/** `goblin_archer (고블린 궁수): 활을 든 초록 고블린` → one entry; a problem in Korean otherwise. */
export function parseLine(line: string): Entry | { problem: string } {
  const match = /^\s*([^\s(:：]+)\s*(?:\(([^)]*)\))?\s*[:：]\s*(.*)$/.exec(line)
  if (!match) return { problem: '‘이름: 설명’ 꼴로 적습니다.' }
  const [, char, title = '', description] = match
  if (!ASSET_NAME.test(char)) return { problem: '이름은 영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자입니다.' }
  if (description.trim() === '') return { problem: '설명을 적습니다.' }
  return { char, title: title.trim(), description: description.trim() }
}

const notice = (auto: AutoRun | undefined): string => {
  if (auto?.state === 'started') return '에이전트가 시작했습니다'
  if (auto?.state === 'pending') return '실행 중인 에이전트 다음에 이어서 합니다'
  if (auto?.state === 'queued') return `대기 · 에이전트 ${AUTO_RUN_LIMIT}건이 끝나는 대로 시작합니다${auto.ahead > 0 ? ` (앞에 ${auto.ahead}건)` : ''}`
  if (auto?.state === 'failed') return `요청은 저장했지만 실행하지 못했습니다: ${auto.message}`
  return '요청을 저장했습니다. 실행을 누르면 시작합니다'
}

const problemsOf = (result: MakerActionResult): string[] => result.ok ? [] : result.problems.map((p) => p.message)

/**
 * 새 에셋 (NewAsset.dc.html): kind, name, what it is, its body or size, 그림체와 색 on one screen; 만들기 시작 saves the
 * request and starts the agent (확정하면 자동으로 이어서 실행). Also 여러 개 한꺼번에 (name and description per line) and a
 * draft whose request was not saved yet (`draft`).
 */
export function NewAsset({ gameId, draft, onBack, onOpen, onPlayNew, detail = false }: {
  gameId: string; draft: string | null; onBack: () => void
  /** 이펙트·스킬 are made in 스킬·이펙트 (자세히 정하기 points there). */
  onPlayNew?: (kind: 'effect' | 'skill') => void
  /** Opens with 자세히 정하기 unfolded (에셋 한 장's 자세히 정하기). */
  detail?: boolean
  /** `notice`: what the asset's page should say on arrival (the agent could not start). */
  onOpen: (char: string, notice?: string | null) => void
}) {
  const id = useId()
  const autoContinue = useAutoContinue()
  /** The asset already made (a draft, or the form after a start that stopped before the request). */
  const [made, setMade] = useState<MakerView | null>(null)
  const [kind, setKind] = useState<ReadyAssetKind>('character')
  const [batch, setBatch] = useState(false)
  const [char, setChar] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [lines, setLines] = useState('')
  const [settings, setSettings] = useState<Settings>({
    template: { kind: 'template', id: 'human' }, item: { size: 32, held: false },
    prop: { footprint: [1, 1], tileSize: 16, heightAllowance: 2, shadow: false }, material: { tileSize: 16, repeat: 'both', variants: 1 },
    tileset: { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: '' }, lower: { source: 'words', description: '' } },
    map: { size: [32, 24], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
  })
  const [style, setStyle] = useState<Style>({ artStyle: null, palette: { file: null, colors: [] }, outline: 'darkest' })
  const [styleFrom, setStyleFrom] = useState('')
  /** 부위로 움직일 캐릭터 (characters; off for a new one) and 그림체 참고 (a registered asset of this game, or none). */
  const [parts, setParts] = useState(false)
  /** 보는 방향 (characters); a character with parts is drawn from the side whatever this says. */
  const [charView, setCharView] = useState<CharacterView>('side')
  const [styleRef, setStyleRef] = useState<string | null>(null)
  const [styleRefs, setStyleRefs] = useState<StyleRefOption[]>([])
  const [editing, setEditing] = useState<'style' | 'palette' | 'outline' | null>(null)
  const [presets, setPresets] = useState<PresetView[]>([])
  const [materials, setMaterials] = useState<FinishedMaterial[]>([])
  const [mapAssets, setMapAssets] = useState<MapAssets>({ tilesets: [], props: [] })
  const [game, setGame] = useState<{ view: CameraView; tileSize: number }>({ view: 'side', tileSize: 16 })
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  /** Names this screen made a folder for, until their request is saved: a retry goes on with them. */
  const [memory] = useState(() => ({ created: new Set<string>() }))
  /** 요청문 보기: the saved draft's requests (RequestPreview) are shown in a panel over the form. */
  const [preview, setPreview] = useState(false)
  /**
   * Which simple choices go over the asset: all of them until a draft is read from disk (adopt); after that only the ones
   * changed on this form, since 자세히 정하기 edits the same 기준 and setup (its saves come back through adopt).
   */
  const [edited] = useState(() => ({ all: true, fields: new Set<FormField>() }))
  /**
   * Waits for 자세히 정하기's pending saves (its editors, the game's view and tile size), so a start, a draft or a
   * preview uses what was just typed there; false when one did not go through.
   */
  const [detailSaves] = useState<{ current: () => Promise<boolean> }>(() => ({ current: () => Promise.resolve(true) }))
  /** The game's view and tile size as last saved in 자세히 정하기: a start that waited for that save makes the asset with them. */
  const [gameNow] = useState<{ current: { view: CameraView; tileSize: number } | null }>(() => ({ current: null }))
  /** Whether 자세히 정하기's typed 한 칸 크기 can be used (8–64px): the tiled kinds cannot start with it otherwise. */
  const [tileValid, setTileValid] = useState(true)

  // The starting 그림체와 색 (the latest asset's, else the game palette), the game's view and tile size, and the lists.
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const [defaults, presetList, finished, assets] = await Promise.all([window.wb.makerDefaults(gameId), window.wb.makerPresets(gameId), window.wb.makerMaterials(gameId), window.wb.makerMapAssets(gameId)])
        if (!alive) return
        setPresets(presetList.filter((p) => p.problems.length === 0))
        setMaterials(finished)
        setMapAssets(assets)
        setGame({ view: defaults.view, tileSize: defaults.tileSize })
        setSettings((s) => ({ ...s, prop: { ...s.prop, tileSize: defaults.tileSize, view: defaults.view }, material: { ...s.material, tileSize: defaults.tileSize, view: defaults.view },
          tileset: { ...s.tileset, tileSize: defaults.tileSize, view: defaults.view }, map: { ...s.map, tileSize: defaults.tileSize, view: defaults.view } }))
        if (draft !== null) return
        setStyle({ artStyle: defaults.artStyle, palette: defaults.palette ?? { file: null, colors: [] }, outline: defaults.outline })
        setStyleFrom(defaults.from?.kind === 'make' ? `같은 게임에서 지난번(${defaults.from.title})에 쓴 값을 그대로 가져왔습니다.` : defaults.from?.kind === 'game' ? '게임 기준 팔레트를 가져왔습니다.' : '팔레트를 고르세요.')
      } catch (e) {
        if (alive) setProblems([errorText(e)])
      }
    })()
    return () => { alive = false }
  }, [gameId, draft])

  // 그림체 참고's choices; none when they cannot be read (the request goes without one).
  useEffect(() => {
    let alive = true
    window.wb.makerStyleRefs(gameId).then((list) => { if (alive) setStyleRefs(list) }, () => { if (alive) setStyleRefs([]) })
    return () => { alive = false }
  }, [gameId])

  // A draft opens with what it has (its kind is fixed).
  useEffect(() => {
    if (draft === null) return
    let alive = true
    window.wb.makerGet(gameId, draft).then((view) => {
      if (!alive || view === null) return
      adopt(view)
    }, (e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId, draft])

  const adopt = (view: MakerView): void => {
    const spec = view.spec
    // 부위·그림체 참고 changed here and not saved yet stay: 자세히 정하기's saves come back here but never change them.
    const keepOptions = edited.fields.has('options') && made?.char === view.char
    edited.all = false
    edited.fields.clear()
    if (keepOptions) edited.fields.add('options')
    setMade(view)
    setKind(kindOf(spec))
    setChar(view.char)
    setTitle(view.displayName ?? '')
    setDescription(spec.criteria.description)
    setStyle({ artStyle: spec.criteria.artStyle ?? null, palette: spec.criteria.palette, outline: spec.criteria.outline })
    setStyleFrom('')
    if (!keepOptions) {
      setParts('skeleton' in spec && wantsParts(spec))
      setCharView('skeleton' in spec ? spec.view ?? 'side' : 'side')
      setStyleRef(spec.styleRef ?? null)
    }
    setSettings((s) => ({ ...s, ...('item' in spec ? { item: spec.item } : {}), ...('prop' in spec ? { prop: spec.prop } : {}),
      ...('material' in spec ? { material: spec.material } : {}), ...('tileset' in spec ? { tileset: spec.tileset } : {}), ...('map' in spec ? { map: spec.map } : {}) }))
  }

  const screen = screenOf(kind)
  const skeleton = useMemo(() => settings.template.kind === 'template' ? generateSkeleton(settings.template.id) : settings.template.preset.skeleton, [settings.template])
  const canvas = useMemo(() => projectSide(skeleton).canvas, [skeleton])
  // A character without parts ends at its pixel picture (requestSteps): 2 stages to decide instead of 4.
  const stages = KIND_USER_STAGES[kind].filter((s) => s.id !== 'complete' && (kind !== 'character' || parts || (s.id !== 'joints' && s.id !== 'parts')))
  const shownView: CharacterView = parts ? 'side' : charView
  const options = (): SpecOptions => kind === 'character' ? { parts, view: shownView, styleRef } : { styleRef }
  /** The batch lines that hold an entry, with their line number; a later line with an earlier line's name is marked. */
  const entries = useMemo(() => {
    const seen = new Set<string>()
    return lines.split('\n').flatMap((line, index) => {
      if (line.trim() === '') return []
      const parsed = parseLine(line)
      const duplicate = 'char' in parsed && seen.has(parsed.char)
      if ('char' in parsed) seen.add(parsed.char)
      return [{ index, parsed, duplicate }]
    })
  }, [lines])
  const runnable = entries.filter((e) => !('problem' in e.parsed))
  const update = <K extends keyof Settings>(key: K, value: Settings[K]): void => {
    edited.fields.add('setup')
    setSettings((s) => ({ ...s, [key]: value }))
  }
  const changeStyle = (field: 'style' | 'outline', patch: Partial<Style>): void => {
    edited.fields.add(field)
    setStyle((s) => ({ ...s, ...patch }))
  }
  /** 자세히 정하기 changed the game's view or tile size: new assets start with them (main snapshots them too). */
  const changeGame = (view: CameraView, tileSize: number): void => {
    gameNow.current = { view, tileSize }
    setGame({ view, tileSize })
    setSettings((s) => withGame(s, view, tileSize))
  }

  /**
   * Makes (or goes on with) one asset and saves its 기준. A folder this screen already made for that name (an earlier
   * try that stopped part way) is read again, not made twice.
   */
  const makeOne = async (entry: Entry, existing: MakerView | null): Promise<{ problems: string[]; view: MakerView | null }> => {
    // A draft read here keeps what 자세히 정하기 set; a new asset takes every choice of the form.
    const changed = (field: FormField): boolean => existing === null || edited.all || edited.fields.has(field)
    let view = existing
    if (view === null && memory.created.has(entry.char)) {
      view = await window.wb.makerGet(gameId, entry.char)
      if (view === null) return { problems: ['만들던 에셋을 읽을 수 없습니다. 에셋 목록에서 확인하세요.'], view: null }
    }
    if (view === null) {
      const created = await window.wb.makerCreate(gameId, entry.char, startOf(kind, gameNow.current ? withGame(settings, gameNow.current.view, gameNow.current.tileSize) : settings, entry.description), options())
      if (!created.ok) return { problems: problemsOf(created), view: null }
      memory.created.add(entry.char)
    } else {
      const setup = view.job.started || !(changed('setup') || (kind === 'map' && changed('description'))) ? null : setupOf(kind, settings, entry.description)
      if (setup !== null) {
        const saved = await window.wb.makerSaveSetup(gameId, view.char, setup)
        if (!saved.ok) return { problems: problemsOf(saved), view }
      }
      // Only a choice made here and different from the draft's: an unchanged one is not sent.
      const spec = view.spec
      const differs = (kind === 'character' && 'skeleton' in spec && (wantsParts(spec) !== parts || characterView(spec) !== shownView)) || (spec.styleRef ?? null) !== styleRef
      if (!view.job.started && changed('options') && differs) {
        const saved = await window.wb.makerSaveOptions(gameId, view.char, options())
        if (!saved.ok) return { problems: problemsOf(saved), view }
      }
    }
    if (entry.title !== '' && entry.title !== (view?.displayName ?? '')) {
      const renamed = await window.wb.makerRename(gameId, entry.char, entry.title)
      if (!renamed.ok) return { problems: problemsOf(renamed), view: await window.wb.makerGet(gameId, entry.char) }
    }
    view = await window.wb.makerGet(gameId, entry.char)
    if (view === null) return { problems: ['만든 에셋을 읽을 수 없습니다.'], view: null }
    // Only the choices made here go over the 기준 (main reads it again when saving): 자세히 정하기 or another window
    // keeps the rest, also its own per-step style choices when the style did not change.
    const restyled = changed('style') && style.artStyle !== (view.spec.criteria.artStyle ?? null)
    const criteria: CriteriaPatch = { ...(changed('description') ? { description: entry.description } : {}),
      ...(restyled ? { artStyle: style.artStyle, artStyleOverrides: {} } : {}), ...(changed('palette') ? { palette: style.palette } : {}),
      ...(outlined(kind) && changed('outline') ? { outline: style.outline } : {}) }
    const saved = await window.wb.makerSaveCriteria(gameId, entry.char, criteria)
    if (!saved.ok) return { problems: problemsOf(saved), view }
    return { problems: [], view }
  }

  /** Waits for 자세히 정하기's saves, at most DETAIL_WAIT_MS: why the start stops, or null when all went through. */
  const detailProblem = async (): Promise<string | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const slow = new Promise<'slow'>((done) => { timer = setTimeout(() => done('slow'), DETAIL_WAIT_MS) })
    try {
      const saved = await Promise.race([detailSaves.current(), slow])
      return saved === 'slow' ? DETAIL_SLOW : saved ? null : DETAIL_UNSAVED
    } finally {
      clearTimeout(timer)
    }
  }

  /** 요청 저장 (and the agent, as 자동 이어서 실행 says). The request is saved even when the agent could not start. */
  const send = async (target: string): Promise<{ problems: string[]; auto?: AutoRun }> => {
    const sent = await window.wb.makerSend(gameId, target)
    if (!sent.ok) return { problems: problemsOf(sent) }
    memory.created.delete(target)
    return { problems: [], auto: sent.autoRun }
  }

  const startOne = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    try {
      const waited = await detailProblem()
      if (waited !== null) { setProblems([waited]); return }
      const prepared = await makeOne({ char, title: title.trim(), description: description.trim() }, made)
      if (prepared.view !== null) setMade(prepared.view)
      if (prepared.problems.length > 0) { setProblems(prepared.problems); return }
      const sent = await send(char)
      if (sent.problems.length > 0) { setProblems(sent.problems); return }
      // A request saved but no agent started: the asset's page says why and offers 실행.
      const failed = sent.auto?.state === 'failed' ? `요청은 저장했지만 에이전트를 실행하지 못했습니다: ${sent.auto.message} 아래 ‘실행’을 눌러 다시 시도하세요.` : null
      if (failed === null) { onOpen(char); return }
      setProblems([failed])
      onOpen(char, failed)
    } catch (e) {
      setProblems([errorText(e)])
    } finally {
      setBusy(false)
    }
  }

  /** Line by line: one line failing (or throwing) never stops the next; the lines that started leave the box. */
  const startMany = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    const done: Outcome[] = []
    const started = new Set<number>()
    const names = new Set<string>()
    const waited = await detailProblem().catch(() => DETAIL_UNSAVED)
    if (waited !== null) {
      setProblems([waited])
      setBusy(false)
      return
    }
    for (const { index, parsed } of runnable) {
      if ('problem' in parsed) continue
      if (names.has(parsed.char)) {
        done.push({ char: parsed.char, text: '위 줄과 이름이 같아 만들지 않았습니다. 이름을 바꿔 다시 시작하세요.', ok: false })
        setOutcomes([...done])
        continue
      }
      names.add(parsed.char)
      try {
        const prepared = await makeOne(parsed, null)
        const sent = prepared.problems.length > 0 ? prepared : await send(parsed.char)
        if (sent.problems.length === 0) started.add(index)
        done.push(sent.problems.length > 0 ? { char: parsed.char, text: sent.problems.join(' '), ok: false } : { char: parsed.char, text: notice('auto' in sent ? sent.auto : undefined), ok: true })
      } catch (e) {
        done.push({ char: parsed.char, text: errorText(e), ok: false })
      }
      setOutcomes([...done])
    }
    setLines((text) => text.split('\n').filter((line, index) => line.trim() !== '' && !started.has(index)).join('\n'))
    setBusy(false)
  }

  /** 자세히 정하기 on a new asset: its editors change a saved draft, so the form is saved as one first (작성 중). */
  const prepareDraft = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    try {
      const waited = await detailProblem()
      if (waited !== null) { setProblems([waited]); return }
      const prepared = await makeOne({ char, title: title.trim(), description: description.trim() }, made)
      if (prepared.problems.length > 0) setProblems(prepared.problems)
      // makeOne read the asset before saving its 기준: the editors open on the saved one.
      const view = prepared.view === null ? null : (await window.wb.makerGet(gameId, prepared.view.char)) ?? prepared.view
      if (view !== null) adopt(view)
    } catch (e) {
      setProblems([errorText(e)])
    } finally {
      setBusy(false)
    }
  }

  /** 요청문 보기: the request is built from a saved 기준, so the asset is saved as a draft first (작성 중). */
  const showRequests = async (): Promise<void> => {
    setBusy(true)
    setProblems([])
    try {
      const waited = await detailProblem()
      if (waited !== null) { setProblems([waited]); return }
      const prepared = await makeOne({ char, title: title.trim(), description: description.trim() }, made)
      if (prepared.view !== null) setMade(prepared.view)
      if (prepared.problems.length > 0) { setProblems(prepared.problems); return }
      const view = await window.wb.makerPreviewRequests(gameId, char)
      if (view && view.problems.length > 0) setProblems(view.problems.map((p) => p.message))
      // The criteria were saved after makeOne read the asset: the preview's attachments (palette) need the saved one.
      const saved = await window.wb.makerGet(gameId, char)
      if (saved !== null) setMade(saved)
      setPreview(view !== null)
    } catch (e) {
      setProblems([errorText(e)])
    } finally {
      setBusy(false)
    }
  }

  const pickPalette = async (): Promise<void> => {
    const picked = await window.wb.makerPickPalette(gameId)
    if (picked === null) return
    if (!picked.ok) { setProblems([picked.message]); return }
    edited.fields.add('palette')
    setStyle((s) => ({ ...s, palette: { file: picked.file, colors: picked.colors } }))
    setStyleFrom('')
  }

  // A tileset or map in a quarter view needs an even tile size: said before anything is made (a draft made since keeps its own).
  const sizeProblem = made !== null ? null : kind === 'tileset' ? tilesetSizeProblem(game) : kind === 'map' ? mapSizeProblem(game) : null
  // A 한 칸 크기 typed out of range in 자세히 정하기 is not saved: a tiled kind would start with the older one.
  const tileProblem = tiled(kind) && !tileValid
  const valid = (batch ? runnable.length > 0 && entries.every((e) => !('problem' in e.parsed)) : ASSET_NAME.test(char) && description.trim() !== '') && sizeProblem === null && !tileProblem
  const ready = valid && style.palette.colors.length >= 2 && !busy
  const locked = made !== null
  const styleLabel = ART_STYLES.find((s) => s.id === style.artStyle)?.label ?? '그림체 지정 안 함'
  const paletteLabel = style.palette.colors.length < 2 ? '팔레트 없음' : `${style.palette.file ?? '팔레트'} ${style.palette.colors.length}색`

  return <main className="new-asset" aria-label="새 에셋">
    <header>
      <Button variant="text" icon={<Icon name="chevronLeft" />} className="ah-back" onClick={onBack}>에셋으로 돌아가기</Button>
      <h1 className="ah-title">{locked ? `${made.displayName ?? made.char} · 이어서 만들기` : '새 에셋'}</h1>
      {/* A draft is an asset already: it can be renamed, opened in Aseprite or deleted here, as on its page. */}
      {made && <MakerActions gameId={gameId} view={made} beforeAction={() => Promise.resolve()} onDeleted={onBack} onRenamed={async () => {
        const view = await window.wb.makerGet(gameId, made.char)
        if (view !== null) adopt(view)
      }} />}
      <p className="caption">한 화면에서 정하고 바로 시작합니다. 시점({game.view === 'quarter' ? '쿼터뷰' : '옆모습'})과 한 칸 크기({game.tileSize}px)는 게임 설정을 따릅니다.</p>
    </header>

    <div role="group" aria-label="에셋 종류" className="na-kinds">
      {KINDS.map((k) => <button key={k.id} type="button" aria-pressed={kind === k.id} disabled={locked || busy} onClick={() => setKind(k.id)}>{k.label}</button>)}
    </div>

    <div className="na-layout">
      <section className="na-form" aria-label="만들 것">
        {!batch && <div className="na-row">
          <label className="na-field"><span className="na-label">이름</span>
            <input className="input mono" aria-label="이름" value={char} disabled={locked} placeholder="werewolf" autoComplete="off" spellCheck={false} onChange={(e) => setChar(e.target.value.trim())} />
            <span className="caption">파일 이름: 영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자</span>
          </label>
          <label className="na-field"><span className="na-label">보이는 이름 (선택)</span>
            <input className="input" aria-label="보이는 이름" value={title} placeholder="늑대인간" onChange={(e) => setTitle(e.target.value)} />
          </label>
        </div>}
        {!locked && <button type="button" className="na-link" aria-pressed={batch} onClick={() => setBatch((b) => !b)}>
          {batch ? '하나만 만들기' : '같은 기준으로 여러 개 한꺼번에 만들기 (이름과 설명만 다르게)'}
        </button>}
        {batch ? <div className="na-field">
          <label htmlFor={`${id}-lines`} className="na-label">한 줄에 하나씩: 이름 (보이는 이름): 설명</label>
          <textarea id={`${id}-lines`} aria-label="한 줄에 하나씩" className="input mono" rows={6} value={lines} onChange={(e) => setLines(e.target.value)}
            placeholder={'goblin_archer (고블린 궁수): 활을 든 초록 고블린\ngoblin_shield (고블린 방패병): 둥근 나무 방패를 든 고블린'} />
          {entries.length > 0 && <table className="na-batch" aria-label="만들 에셋">
            <thead><tr><th>이름</th><th>보이는 이름</th><th>설명</th></tr></thead>
            <tbody>{entries.map(({ index, parsed, duplicate }) => 'problem' in parsed
              ? <tr key={index}><td colSpan={3} data-bad="true">{index + 1}번째 줄: {parsed.problem}</td></tr>
              : <tr key={index}><td className="mono">{parsed.char}</td><td>{parsed.title || '—'}</td>
                <td>{parsed.description}{duplicate && <span className="caption" data-bad="true"> · 위 줄과 이름이 같습니다. 첫 줄만 만들어집니다.</span>}</td></tr>)}</tbody>
          </table>}
          <span className="caption">아래 뼈대·크기와 그림체·색은 모두 같게 씁니다. 자동 실행은 동시에 {AUTO_RUN_LIMIT}개까지이고, 나머지는 대기했다가 차례로 시작합니다.</span>
        </div> : <label className="na-field"><span className="na-label">{kind === 'character' ? '어떤 캐릭터인가요?' : `어떤 ${screen.label}인가요?`}</span>
          <textarea className="input" aria-label="설명" rows={3} value={description} placeholder={screen.criteria.placeholder} onChange={(e) => { edited.fields.add('description'); setDescription(e.target.value) }} />
          <span className="caption">디자인 요청에 그대로 들어갑니다. 영어로 적으면 그림이 더 잘 맞습니다.</span>
        </label>}

        <KindSettings kind={kind} settings={settings} update={update} presets={presets} materials={materials} mapAssets={mapAssets} canvas={canvas} locked={locked} />
        {kind === 'character' && <div className="na-field">
          <label className="na-check"><input type="checkbox" checked={parts} disabled={busy || made?.job.started === true} aria-describedby={`${id}-parts`}
            onChange={(e) => { edited.fields.add('options'); setParts(e.target.checked) }} />부위로 움직일 캐릭터 (관절·부위까지 만들기)</label>
          <span id={`${id}-parts`} className="caption">켜면 픽셀 그림 뒤에 관절과 부위도 만들어, 내가 확정할 곳이 두 번(관절, 부위) 늘어납니다.</span>
        </div>}
        {kind === 'character' && <div className="na-field" role="radiogroup" aria-label="보는 방향">
          <span className="na-label">보는 방향</span>
          <div className="na-options">{CHARACTER_VIEWS.map((v) => <label key={v}>
            <input type="radio" name={`${id}-view`} checked={shownView === v} disabled={busy || made?.job.started === true || (parts && v !== 'side')}
              onChange={() => { edited.fields.add('options'); setCharView(v) }} />{CHARACTER_VIEW_LABELS[v]}
          </label>)}</div>
          {parts ? <span className="caption">부위로 움직일 캐릭터는 옆모습 뼈대로 움직이므로 옆모습으로 그립니다.</span>
            : !batch && viewConflict(description, shownView) !== null && <span className="caption na-warn">{viewConflict(description, shownView)}</span>}
        </div>}

        <div className="na-field" role="group" aria-label="그림체와 색">
          <span className="na-label">그림체와 색</span>
          <div className="na-style">
            <button type="button" className="na-choice" aria-expanded={editing === 'style'} onClick={() => setEditing(editing === 'style' ? null : 'style')}>{styleLabel} · 바꾸기</button>
            <button type="button" className="na-choice" aria-expanded={editing === 'palette'} onClick={() => setEditing(editing === 'palette' ? null : 'palette')}>{paletteLabel} · 바꾸기</button>
            {outlined(kind) && <button type="button" className="na-choice" aria-expanded={editing === 'outline'} onClick={() => setEditing(editing === 'outline' ? null : 'outline')}>{OUTLINES.find((o) => o.id === style.outline)?.label} · 바꾸기</button>}
          </div>
          {editing === 'style' && <div className="na-style-edit"><label>그림체 <select className="input" value={style.artStyle ?? ''} onChange={(e) => changeStyle('style', { artStyle: ART_STYLES.find((a) => a.id === e.target.value)?.id ?? null })}>
            <option value="">그림체 지정 안 함</option>{ART_STYLES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select></label></div>}
          {editing === 'palette' && <div className="na-style-edit">
            <div className="swatches" aria-label="팔레트 색">{style.palette.colors.map((c) => <span key={c} className="swatch" style={{ background: c }} title={c} />)}</div>
            <Button icon={<Icon name="folder" />} onClick={() => void pickPalette().catch((e: unknown) => setProblems([errorText(e)]))}>팔레트 파일 고르기</Button>
          </div>}
          {editing === 'outline' && <div className="na-style-edit na-options" role="radiogroup" aria-label="외곽선">{OUTLINES.map((o) => <label key={o.id}>
            <input type="radio" name={`${id}-outline`} checked={style.outline === o.id} onChange={() => changeStyle('outline', { outline: o.id })} />{o.label}
          </label>)}</div>}
          {styleFrom && <span className="caption">{styleFrom}</span>}
        </div>
        <label className="na-field"><span className="na-label">그림체 참고 (선택)</span>
          <select className="input" aria-label="그림체 참고" value={styleRef ?? ''} disabled={busy || made?.job.started === true} aria-describedby={`${id}-style-ref`}
            onChange={(e) => { edited.fields.add('options'); setStyleRef(e.target.value === '' ? null : e.target.value) }}>
            <option value="">없음</option>
            {styleRef !== null && !styleRefs.some((r) => r.name === styleRef) && <option value={styleRef}>{styleRef} (찾을 수 없음)</option>}
            {styleRefs.map((r) => <option key={r.name} value={r.name}>{r.title} · {ASSET_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind}</option>)}
          </select>
          <span id={`${id}-style-ref`} className="caption">이 게임에 등록한 에셋의 확정 그림을 디자인 요청에 함께 붙입니다. 그림체만 따르고 모양·자세는 따르지 않습니다.</span>
        </label>
      </section>

      <aside className="na-aside" aria-label="진행 순서">
        <h2>이렇게 진행됩니다</h2>
        <ol>{stages.map((s, i) => {
          const [agent, mine] = (kind === 'map' ? MAP_LINES[s.id] : undefined) ?? STEP_LINES[s.id] ?? [`${s.label}${s.objectParticle} 만듭니다.`, '확정합니다.']
          return <li key={s.id}>{agent} <strong>{i === stages.length - 1 ? LAST_LINE : mine}</strong></li>
        })}</ol>
        <p className="caption">내가 할 일은 흰 글씨 {stages.length}번입니다. {autoContinue ? '확정하면 다음 단계는 에이전트가 바로 이어서 합니다.' : '확정한 뒤 실행을 누르면 에이전트가 이어서 합니다(설정에서 자동 이어서 실행을 켤 수 있습니다).'}</p>
        {problems.length > 0 && <div role="alert" className="na-problems">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
        {sizeProblem && <p role="alert" className="na-problems">{sizeProblem}</p>}
        {style.palette.colors.length < 2 && <p className="caption">팔레트를 고르면 시작할 수 있습니다.</p>}
        {tileProblem && <p className="caption">한 칸 크기를 8–64px로 고치면 시작할 수 있습니다.</p>}
        <Button variant="primary" disabled={!ready} icon={busy ? <Spinner /> : undefined} onClick={() => void (batch ? startMany() : startOne())}>{busy ? '시작하는 중…' : batch && runnable.length > 0 ? `${runnable.length}개 만들기 시작` : '만들기 시작'}</Button>
        {!batch && <Button variant="text" disabled={busy || !valid} onClick={() => void showRequests()}>에이전트에게 보낼 요청문 보기</Button>}
        {outcomes.length > 0 && <ul className="na-batch-results" aria-label="한꺼번에 만든 결과">
          {outcomes.map((o) => <li key={o.char}><strong className="mono">{o.char}</strong> · {o.text}{o.ok && <> · <button type="button" className="na-link" onClick={() => onOpen(o.char)}>열기</button></>}</li>)}
        </ul>}
        {outcomes.length > 0 && !busy && <p className="caption">결과가 나오면 ‘할 일’에 올라옵니다. 에셋 목록에서도 상태를 볼 수 있습니다.</p>}
      </aside>
    </div>
    {!batch && <DetailSettings gameId={gameId} view={made} open={detail} onPlayNew={onPlayNew} saves={detailSaves} onGame={changeGame} onTileValid={setTileValid} onSaved={async () => {
      const view = await window.wb.makerGet(gameId, made?.char ?? char)
      if (view !== null) adopt(view)
    }} onPrepare={valid && !busy ? () => void prepareDraft() : null} />}
    {/* On the left, over the form: 진행 순서 and 만들기 시작 stay usable beside it. */}
    {preview && made && <FloatingPanel id="new-asset-request" title="에이전트에게 보낼 요청문" onClose={() => setPreview(false)}
      size={{ x: 24, y: 52, width: Math.min(760, window.innerWidth - 48), height: window.innerHeight - 64 }}>
      <section className="na-preview" aria-label="요청문">
        <div className="panel-head"><h2 className="h-card">{made.job.sent ? '요청문' : '요청문 (아직 보내지 않았습니다)'}</h2><Button onClick={() => setPreview(false)}>요청문 닫기</Button></div>
        <RequestPreview gameId={gameId} view={made} />
      </section>
    </FloatingPanel>}
  </main>
}

function KindSettings({ kind, settings, update, presets, materials, mapAssets, canvas, locked }: {
  kind: ReadyAssetKind; settings: Settings; update: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  presets: PresetView[]; materials: FinishedMaterial[]; mapAssets: MapAssets; canvas: [number, number]; locked: boolean
}) {
  const id = useId()
  if (kind === 'character') {
    const chosen = settings.template
    return <div className="na-field" role="group" aria-label="몸의 뼈대">
      <span className="na-label">몸의 뼈대</span>
      <div className="na-cards">
        {TEMPLATES.map((t) => <button key={t.id} type="button" disabled={locked} aria-pressed={chosen.kind === 'template' && chosen.id === t.id} title={t.line} onClick={() => update('template', { kind: 'template', id: t.id })}>{t.label}</button>)}
        {presets.map((p) => <button key={p.name} type="button" disabled={locked} aria-pressed={chosen.kind === 'preset' && chosen.preset.name === p.name} onClick={() => update('template', { kind: 'preset', preset: p })}>{p.label}</button>)}
      </div>
      <div className="na-facts"><span>{chosen.kind === 'template' ? templateById(chosen.id)?.line : '내 뼈대'} · 그림 {canvas[0]}×{canvas[1]}px · 조립 자세</span></div>
      {locked && <span className="caption">뼈대는 만들 때 정해졌습니다.</span>}
    </div>
  }
  if (kind === 'item') {
    const item = settings.item
    return <div className="na-row">
      <div className="na-field" role="radiogroup" aria-label="아이콘 크기"><span className="na-label">아이콘 크기</span>
        <div className="na-options">{ITEM_SIZES.map((size) => <label key={size}><input type="radio" name={`${id}-size`} checked={item.size === size} onChange={() => update('item', { ...item, size })} />{size}px</label>)}</div>
      </div>
      <div className="na-field" role="radiogroup" aria-label="손에 드는 물건"><span className="na-label">손에 드는 물건</span>
        <div className="na-options">{[true, false].map((held) => <label key={String(held)}><input type="radio" name={`${id}-held`} checked={item.held === held} onChange={() => update('item', { ...item, held })} />{held ? '예' : '아니요'}</label>)}</div>
      </div>
    </div>
  }
  if (kind === 'prop') {
    const prop = settings.prop
    const cell = (value: string, min: number): number => Math.max(min, Math.min(8, Math.round(Number(value)) || min))
    return <div className="na-row">
      <label className="na-field"><span className="na-label">차지하는 칸 (가로)</span><input className="input" type="number" min={1} max={8} value={prop.footprint[0]} onChange={(e) => update('prop', { ...prop, footprint: [cell(e.target.value, 1), prop.footprint[1]] })} /></label>
      <label className="na-field"><span className="na-label">차지하는 칸 (세로)</span><input className="input" type="number" min={1} max={8} value={prop.footprint[1]} onChange={(e) => update('prop', { ...prop, footprint: [prop.footprint[0], cell(e.target.value, 1)] })} /></label>
      <label className="na-field"><span className="na-label">위쪽 여유 (칸)</span><input className="input" type="number" min={0} max={8} value={prop.heightAllowance} onChange={(e) => update('prop', { ...prop, heightAllowance: cell(e.target.value, 0) })} /></label>
      <label className="na-field"><span className="na-label">그림자</span><span className="na-options"><input type="checkbox" checked={prop.shadow} onChange={(e) => update('prop', { ...prop, shadow: e.target.checked })} />바닥 그림자 그리기</span></label>
    </div>
  }
  if (kind === 'material') {
    const material = settings.material
    return <div className="na-row">
      <div className="na-field" role="radiogroup" aria-label="반복 방향"><span className="na-label">반복 방향</span>
        <div className="na-options">{REPEAT_DIRECTIONS.map((d) => <label key={d.id}><input type="radio" name={`${id}-repeat`} checked={material.repeat === d.id} onChange={() => update('material', { ...material, repeat: d.id as RepeatDirection })} />{d.label}</label>)}</div>
      </div>
      <label className="na-field"><span className="na-label">변형 수</span><select className="input" value={material.variants} onChange={(e) => update('material', { ...material, variants: Number(e.target.value) })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}종</option>)}</select></label>
    </div>
  }
  if (kind === 'tileset') {
    const tileset = settings.tileset
    const side = (key: 'upper' | 'lower', label: string) => {
      const value = tileset[key]
      const set = (next: TilesetMaterial): void => update('tileset', { ...tileset, [key]: next })
      return <div className="na-field"><span className="na-label">{label}</span>
        <select className="input" aria-label={`${label} 재질`} value={value.source === 'asset' ? value.name : ''} onChange={(e) => set(e.target.value === '' ? { source: 'words', description: '' } : { source: 'asset', name: e.target.value })}>
          <option value="">글로 적기</option>{materials.map((m) => <option key={m.name} value={m.name}>완성한 재질 · {m.name}</option>)}
        </select>
        {value.source === 'words' && <input className="input" aria-label={`${label} 설명`} maxLength={200} value={value.description} placeholder={key === 'upper' ? '예: 초록 풀' : '예: 갈색 흙'} onChange={(e) => set({ source: 'words', description: e.target.value })} />}
      </div>
    }
    return <div className="na-row">
      <div className="na-field" role="radiogroup" aria-label="경계 장수"><span className="na-label">경계 장수</span>
        <div className="na-options">{([16, 47] as const).map((n) => <label key={n}><input type="radio" name={`${id}-layout`} checked={tileset.layout === n} onChange={() => update('tileset', { ...tileset, layout: n })} />{n}장</label>)}</div>
      </div>
      {side('upper', '위쪽 재질')}
      {side('lower', '아래쪽 재질')}
    </div>
  }
  const map = settings.map
  const size = (value: string): number => Math.max(8, Math.min(128, Math.round(Number(value)) || 8))
  const toggle = (list: string[], name: string): string[] => list.includes(name) ? list.filter((n) => n !== name) : [...list, name]
  return <div className="na-field">
    <div className="na-row">
      <label className="na-field"><span className="na-label">가로 칸</span><input className="input" type="number" min={8} max={128} value={map.size[0]} onChange={(e) => update('map', { ...map, size: [size(e.target.value), map.size[1]] })} /></label>
      <label className="na-field"><span className="na-label">세로 칸</span><input className="input" type="number" min={8} max={128} value={map.size[1]} onChange={(e) => update('map', { ...map, size: [map.size[0], size(e.target.value)] })} /></label>
    </div>
    {mapAssets.tilesets.length + mapAssets.props.length > 0 ? <div className="na-options" role="group" aria-label="쓸 타일셋과 프롭">
      {mapAssets.tilesets.map((t) => <label key={t.name}><input type="checkbox" checked={map.tilesets.includes(t.name)} onChange={() => update('map', { ...map, tilesets: toggle(map.tilesets, t.name) })} />타일셋 · {t.name}</label>)}
      {mapAssets.props.map((p) => <label key={p.name}><input type="checkbox" checked={map.props.includes(p.name)} onChange={() => update('map', { ...map, props: toggle(map.props, p.name) })} />프롭 · {p.name}</label>)}
    </div> : <span className="caption">완성한 타일셋·프롭이 없으면 색만으로 칸을 나눕니다.</span>}
  </div>
}
