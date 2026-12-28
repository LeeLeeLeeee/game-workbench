import { useEffect, useState, type ReactNode } from 'react'
import type { PlayAddonState } from '../../shared/gymPlayConnection'
import { errorText } from '../input'
import { Button } from '../ui'
import './playConnection.css'

/** The game's add-on against the app's, read again when the window gets focus or the game's gym files change. */
export function usePlayAddon(gameId: string | null, onError?: (message: string) => void) {
  const [state, setState] = useState<PlayAddonState | null>(null)
  useEffect(() => {
    if (gameId === null) return
    let serial = 0
    const read = (): void => {
      const request = ++serial
      void window.wb.playAddon(gameId).then(
        (next) => { if (serial === request) setState(next) },
        (error) => { if (serial === request) onError?.(errorText(error)) })
    }
    read()
    window.addEventListener('focus', read)
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'gym') read() })
    return () => { serial++; off(); window.removeEventListener('focus', read) }
  }, [gameId])
  return [state, setState] as const
}

/** Where the replaced add-on is and how to put it back (Opus review P2-1). */
export function addonBackupNote(backup: string): string {
  return `바꾸기 전 애드온 · ${backup}/workbench_play · 되돌리려면 게임의 addons/workbench_play를 이 폴더로 바꾸기(숨은 폴더 보기 ⌘⇧.)`
}

const featureAddons = {
  effects: { missing: (state: PlayAddonState) => state.old.includes('baked_effects.gd'), subject: '매끄러운 이펙트', particle: '를' },
  pictures: { missing: (state: PlayAddonState) => !state.roomPictures, subject: '방 그림', particle: '을' },
  propLayers: { missing: (state: PlayAddonState) => !state.propLayers, subject: '움직이는 소품', particle: '을' },
  effectLayers: { missing: (state: PlayAddonState) => !state.effectLayers, subject: '레이어 이펙트', particle: '를' },
  groundMotion: { missing: (state: PlayAddonState) => !state.groundMotion, subject: '움직이는 바닥', particle: '을' },
  idleBodies: { missing: (state: PlayAddonState) => !state.idleBodies, subject: '가만히 있을 때의 동작', particle: '을' },
  talkAfter: { missing: (state: PlayAddonState) => !state.talkAfter, subject: '대사 뒤 동작과 다시 말 걸기', particle: '를' },
  talkBodies: { missing: (state: PlayAddonState) => !state.talkBodies, subject: '대화 중 몸 동작', particle: '을' },
  bubbles: { missing: (state: PlayAddonState) => !state.bubbles, subject: '말풍선과 고른 단추 표시', particle: '를' },
  extraSlots: { missing: (state: PlayAddonState) => !state.screenApis?.includes('SMOOTH_UI_API'), subject: '하트와 적 막대 그림', particle: '을' },
  smoothUi: { missing: (state: PlayAddonState) => !state.screenApis?.includes('SMOOTH_UI_API'), subject: '매끈한 UI 그림', particle: '을' },
  uiFit: { missing: (state: PlayAddonState) => !state.screenApis?.includes('UI_FIT_API'), subject: '늘여 그린 UI와 테두리에 맞춘 말풍선 꼬리', particle: '를' },
  uiExtras: { missing: (state: PlayAddonState) => !state.screenApis?.includes('UI_EXTRAS_API'), subject: '말풍선과 고른 단추 표시 그림', particle: '을' },
  portraits: { missing: (state: PlayAddonState) => !state.portraits, subject: '대화 초상과 표정', particle: '을' },
  roomSound: { missing: (state: PlayAddonState) => !state.roomSound, subject: '환경음과 아이템 소리', particle: '를' },
  roomEffects: { missing: (state: PlayAddonState) => !state.roomEffects, subject: '방 이펙트', particle: '를' },
  waves: { missing: (state: PlayAddonState) => !state.waves, subject: '무리별 등장', particle: '을' },
  task: { missing: (state: PlayAddonState) => !state.task, subject: '방 목표와 다음 무리', particle: '를' },
  goalTime: { missing: (state: PlayAddonState) => !state.goalTime, subject: '다 이룬 모습 보여 주기', particle: '를' },
  actionEffect: { missing: (state: PlayAddonState) => !state.actionEffect, subject: '줍기와 착지 이펙트', particle: '를' },
  threadSound: { missing: (state: PlayAddonState) => !state.threadSound, subject: '지나온 길 소리와 줍는 소리 음 높이기', particle: '를' },
  stitch: { missing: (state: PlayAddonState) => !state.stitch, subject: '다닐 칸 점선', particle: '을' },
  footpath: { missing: (state: PlayAddonState) => !state.footpath, subject: '지나온 길에 선 남기기', particle: '를' },
  timedProps: { missing: (state: PlayAddonState) => !state.timedProps, subject: '시간에 따라 바뀌는 소품', particle: '을' },
  propLight: { missing: (state: PlayAddonState) => !state.propLight, subject: '소품의 빛 전환', particle: '을' },
  roomArrival: { missing: (state: PlayAddonState) => !state.roomArrival, subject: '도착 연출', particle: '을' },
  roomGoal: { missing: (state: PlayAddonState) => !state.roomGoal, subject: '방 목표와 아이템별 설정', particle: '을' },
  standinItems: { missing: (state: PlayAddonState) => !state.standinItems, subject: '임시 아이템', particle: '을' },
  quarterFloor: { missing: (state: PlayAddonState) => !state.quarterFloor, subject: '쿼터뷰 바닥 두께', particle: '를' },
  bossHands: { missing: (state: PlayAddonState) => !state.bossHands, subject: '손이 붙은 보스', particle: '를' },
  trailViews: { missing: (state: PlayAddonState) => !state.trailViews, subject: '쿼터뷰와 옆뷰의 보행과 뱀 이동', particle: '을' },
  walk: { missing: (state: PlayAddonState) => !state.walk, subject: '절차적 보행', particle: '을' },
  trail: { missing: (state: PlayAddonState) => !state.trail, subject: '뱀의 경로 따라가기', particle: '를' },
  nearMiss: { missing: (state: PlayAddonState) => !state.nearMiss, subject: '아슬아슬하게 피하기', particle: '를' },
  touch: { missing: (state: PlayAddonState) => !state.touch, subject: '닿으면 다치는 적', particle: '을' },
  shadowFreeRoom: { missing: (state: PlayAddonState) => !state.shadowFreeRoom, subject: '그림자 없는 방', particle: '을' },
  start: { missing: (state: PlayAddonState) => ['screen_layout.gd', 'screen_menu.gd', 'room_preview.gd', 'room_music.gd'].some(file => state.old.includes(file)), subject: '시작 화면', particle: '을' },
  pause: { missing: (state: PlayAddonState) => state.old.includes('screen_layout.gd') || state.old.includes('screen_menu.gd'), subject: '일시정지 메뉴', particle: '를' },
  talkHealth: { missing: (state: PlayAddonState) => state.old.includes('screen_layout.gd'), subject: '대화 상자와 겹친 체력 숨기기', particle: '를' },
  hiddenCounters: { missing: (state: PlayAddonState) => state.old.includes('screen_layout.gd'), subject: '게임 화면의 숨김 설정', particle: '을' },
  ownScreen: { missing: (state: PlayAddonState) => !state.ownScreen, subject: '큰 게임 화면', particle: '을' },
  status: { missing: (state: PlayAddonState) => !state.status, subject: '맞으면 걸리는 상태', particle: '를' },
  follow: { missing: (state: PlayAddonState) => !state.follow, subject: '쫓아오기와 돌진 순서', particle: '를' },
  hitMs: { missing: (state: PlayAddonState) => !state.hitMs, subject: '맞는 시간', particle: '을' },
  noLaunch: { missing: (state: PlayAddonState) => !state.noLaunch, subject: '날아가지 않음', particle: '을' },
  slip: { missing: (state: PlayAddonState) => !state.slip, subject: '미끄러운 바닥', particle: '을' },
  flatShadows: { missing: (state: PlayAddonState) => !state.flatShadows, subject: '납작한 발밑 그림자', particle: '를' },
  standLine: { missing: (state: PlayAddonState) => !state.standLine, subject: '소품의 밟는 선', particle: '을' },
  touchPickup: { missing: (state: PlayAddonState) => !state.touchPickup, subject: '그림이 닿으면 줍기', particle: '를' },
  shadowLift: { missing: (state: PlayAddonState) => !state.shadowLift, subject: '높이에 따른 그림자 조절', particle: '을' },
  returnTarget: { missing: (state: PlayAddonState) => !state.returnTarget, subject: '돌아오는 적 선택과 표시', particle: '를' },
  launch: { missing: (state: PlayAddonState) => !state.launch, subject: '맞은 적 날리기', particle: '를' },
  statusEffect: { missing: (state: PlayAddonState) => !state.statusEffect, subject: '이펙트로 만든 상태', particle: '를' },
  screenFeel: { missing: (state: PlayAddonState) => !state.screenFeel, subject: '흔들림과 번쩍임', particle: '을' },
  sounds: { missing: (state: PlayAddonState) => !state.sounds, subject: '컷 소리와 방 음악', particle: '을' }
}

type AddonFeature = keyof typeof featureAddons
/** An add-on whose screen_layout.gd does not know one of these leaves out the whole workbench-screen.json. */
const layoutApis: Partial<Record<AddonFeature, string>> = { start: 'START_API', pause: 'PAUSE_API', talkHealth: 'TALK_HEALTH_API', hiddenCounters: 'HIDDEN_COUNTERS_API', uiExtras: 'UI_EXTRAS_API', extraSlots: 'SMOOTH_UI_API' }
type AddonSubject = { subject: string; particle: string }

function featureNote(subjects: readonly AddonSubject[], update = false): string {
  const last = subjects.at(-1)
  if (!last) return ''
  const features = [...subjects.slice(0, -1).map(({ subject }) => subject), last.subject + last.particle].join(', ')
  return `${features} 게임에서 쓰려면 ${update ? '새 ' : ''}실행 애드온 필요`
}

function oldNote(state: PlayAddonState, legacyOutside: boolean, features: readonly AddonFeature[], wallReasons: readonly AddonSubject[]): string {
  const subjects = (['effects', 'pictures', 'standinItems', ...features] satisfies AddonFeature[])
    .filter((key, index, keys) => keys.indexOf(key) === index && featureAddons[key].missing(state))
    .map((key) => { const { subject, particle } = featureAddons[key]; return { subject, particle } })
  subjects.push(...wallReasons)
  if (legacyOutside) subjects.push({ subject: '쿼터뷰 방 밖 바닥', particle: '을' })
  const loses = features.some((key) => layoutApis[key] && !state.screenApis?.includes(layoutApis[key]))
  const oversized = !loses && features.includes('smoothUi') && featureAddons.smoothUi.missing(state)
  const shadow = state.old.includes('character_shadow.gd') && '바꾸면 매끈한 캐릭터의 그림자가 발 너비에 맞춰집니다. 통행 폭은 그대로입니다.'
  const note = [featureNote(subjects, true), shadow, oversized && '앱 것으로 바꾸기 전에는 게임에서 매끈한 UI 그림의 크기가 맞지 않습니다.', loses && '앱 것으로 바꾸기 전에는 게임에서 화면 배치와 UI 그림이 모두 기본으로 나옵니다.'].filter(Boolean).join('\n')
  if (state.old.includes('top_fight.gd')) {
    return [note, '탑다운과 쿼터뷰에서 적이 덮친 뒤 서로 비키고, 벽과 절벽 너머로 덮치지 않습니다.'].filter(Boolean).join('\n')
  }
  return note || '옛 파일 있음 · 게임이 앱과 다르게 돌 수 있음'
}

/** Feature editors offer an update when the installed add-on lacks support. */
export function PlayAddonUpdate({ gameId, feature, features = feature ? [feature] : [], wallReasons = [], outside = false, install = features.length > 0 || wallReasons.length > 0, anyOld = false, compact = false, inline = false, installLabel, addon, onUpdated, renderNotice }: {
  gameId: string; feature?: AddonFeature; features?: readonly AddonFeature[]; wallReasons?: readonly AddonSubject[]; outside?: boolean; install?: boolean; /** Also show an old add-on that has all of `features`. */ anyOld?: boolean
  compact?: boolean; inline?: boolean; installLabel?: string
  addon?: ReturnType<typeof usePlayAddon>; onUpdated?: (note: string, state: PlayAddonState) => void
  renderNotice?: (summary?: string, details?: ReactNode, action?: ReactNode) => ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const observed = usePlayAddon(addon ? null : gameId, setMessage)
  const [state, setState] = addon ?? observed

  async function update(): Promise<void> {
    if (!state) return
    setBusy(true)
    setMessage('')
    try {
      const result = await window.wb.playAddonUpdate(gameId, state.token)
      if (!result.ok) {
        // Files changed since the list was shown, or still differ: show the list as it is now (astra P1-3, P2-8).
        if (result.state) setState(result.state)
        setMessage(result.message)
        return
      }
      setState(result.state)
      const note = `애드온을 앱 것으로 바꿈${result.backup ? ` · ${addonBackupNote(result.backup)}` : ''}${result.warning ? ` · ${result.warning}` : ''}`
      if (onUpdated && !result.state.old.length && !result.state.edited.length) onUpdated(note, result.state)
      else setMessage(note)
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }

  async function restore(): Promise<void> {
    setBusy(true)
    setMessage('')
    try {
      const result = await window.wb.playAddonRestore(gameId)
      if (result.state) setState(result.state)
      setMessage(result.ok ? '바꾸기 전 애드온으로 되돌림' : result.message)
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }

  const stopped = state?.interrupted
  const alert = !inline && message && <p role="alert" className="caption gym-play-reason">{message}</p>
  if (stopped) {
    const label = '애드온 바꾸기 중단'
    const details = label +
      (stopped.backup ? ` · 바꾸기 전 애드온 ${stopped.backup}/workbench_play` : '') +
      (stopped.problem ? `\n${stopped.problem}` : '')
    const notice = <p role="alert" className="caption gym-play-reason" title={inline ? [details, message].filter(Boolean).join(' ') : undefined}>{inline ? message || label : details}</p>
    const action = stopped.restorable && <Button variant={inline ? 'text' : undefined} disabled={busy} onClick={() => void restore()}>되돌리기</Button>
    if (renderNotice) return renderNotice(label, <>{notice}{alert}</>, action)
    return <div className="play-addon-update" data-inline={inline || undefined}>{notice}{action}{alert}</div>
  }
  const needed = state ? [...features.map(key => featureAddons[key]).filter(({ missing }) => missing(state)), ...wallReasons] : []
  const legacyOutside = outside && !!state?.installed && !state.outsideFloor
  const outsideInstallNote = outside && state && !state.installed && !state.outsideFloor
    ? '쿼터뷰 방 밖 바닥을 게임에서 쓰려면 실행 애드온 필요' : ''
  if (!state || (!state.installed && !install) ||
      (!legacyOutside && !outsideInstallNote && !wallReasons.length && (!state.old.length || (!anyOld && features.length > 0 && !needed.length)))) {
    if (inline) return message ? <div className="play-addon-update" data-inline>
      <p role="status" className="caption gym-play-reason" title={message}>{message}</p>
    </div> : null
    const backup = !message && !features.length && !addon && state?.backup
    const notice = <>
      {message && <p role="status" className="caption gym-play-reason">{message}</p>}
      {outsideInstallNote && <p className="caption gym-play-reason">{outsideInstallNote}</p>}
      {backup && <p className="caption gym-play-reason">{addonBackupNote(backup)}</p>}
    </>
    if (!renderNotice) return notice
    if (outsideInstallNote) return renderNotice('실행 애드온 필요', notice)
    return message || backup ? renderNotice('애드온 안내', notice) : renderNotice()
  }
  if (state.installed && !state.old.length && wallReasons.length && !legacyOutside) {
    const notice = <p className="caption gym-play-reason" role="status">{featureNote(wallReasons, true)}</p>
    return renderNotice ? renderNotice('애드온 업데이트 필요', notice) : notice
  }
  const needsFeature = !state.installed ? featureNote(needed) : ''
  const edited = state.edited.length > 0
  const details = [
    state.installed ? `애드온 업데이트 가능${state.old.length ? ` · ${state.old.join(', ')}` : ''}\n${oldNote(state, legacyOutside, features, wallReasons)}` : '실행 애드온 없음',
    outsideInstallNote,
    needsFeature,
    edited ? `게임에서 고친 파일 ${state.edited.join(', ')}도 앱 것으로 덮어씀` : '',
    state.installed ? '바꾸기 전 애드온은 .workbench/addon-backups에 보관' : ''
  ].filter(Boolean).join('\n')
  const label = state.installed ? '애드온 업데이트 가능' : needsFeature || '실행 애드온 없음'
  const summary = message || (edited ? `${label} · 게임에서 고친 파일도 덮어씀` : label)
  // 3-13: what changes in the game first; the file names only behind 「바꿀 파일」.
  const lead = [
    state.installed ? `${label} · ${oldNote(state, legacyOutside, features, wallReasons)}` : '실행 애드온 없음',
    outsideInstallNote,
    needsFeature,
    edited ? `게임에서 고친 파일 ${state.edited.join(', ')}도 앱 것으로 덮어씀` : '',
    state.installed ? '바꾸기 전 애드온은 .workbench/addon-backups에 보관' : ''
  ].filter(Boolean).join('\n')
  const notice = <>
    <p className="caption gym-play-reason">{lead}</p>
    {state.installed && state.old.length > 0 && <details className="caption play-addon-files">
      <summary>바꿀 파일 {state.old.length}개</summary>{state.old.join(', ')}
    </details>}
  </>
  const action = <Button variant={inline ? 'text' : undefined} disabled={busy} onClick={() => void update()}>{state.installed ? '앱 것으로 바꾸기' : installLabel ?? '앱의 애드온 넣기'}</Button>
  if (renderNotice) return renderNotice(state.installed ? '애드온 업데이트 필요' : '실행 애드온 필요', <>{notice}{alert}</>, action)
  return <div className="play-addon-update" data-inline={inline || undefined}>
    {inline ? <p role={message ? 'alert' : undefined} className="caption gym-play-reason" title={[details, message].filter(Boolean).join(' ')}>{summary}</p>
      : (!compact || edited) && notice}
    {action}{alert}
  </div>
}
