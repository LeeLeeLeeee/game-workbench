import { useEffect, useState } from 'react'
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
  return `바꾸기 전 애드온은 ${backup}/workbench_play에 있습니다. 되돌리려면 게임의 addons/workbench_play를 이 폴더로 바꾸세요(Finder에서 숨은 폴더 보기: ⌘⇧.).`
}

const featureAddons = {
  effects: { missing: (state: PlayAddonState) => state.old.includes('baked_effects.gd'), subject: '매끄러운 이펙트', particle: '를' },
  pictures: { missing: (state: PlayAddonState) => !state.roomPictures, subject: '방 그림', particle: '을' },
  propLayers: { missing: (state: PlayAddonState) => !state.propLayers, subject: '움직이는 소품', particle: '을' },
  effectLayers: { missing: (state: PlayAddonState) => !state.effectLayers, subject: '레이어 이펙트', particle: '를',
    note: '갱신 전에 게임을 Godot에서 실행하면 더하기는 보통 섞기로, 정한 시간은 시전 동안으로 보입니다.' },
  groundMotion: { missing: (state: PlayAddonState) => !state.groundMotion, subject: '움직이는 바닥', particle: '을' }
}

type AddonFeature = keyof typeof featureAddons

function featureNote(subjects: readonly { subject: string; particle: string }[], update = false): string {
  const last = subjects.at(-1)
  if (!last) return ''
  const features = [...subjects.slice(0, -1).map(({ subject }) => subject), last.subject + last.particle].join(', ')
  return `${features} 게임에서 쓰려면 ${update ? '새 ' : ''}실행 애드온이 필요합니다.`
}

function oldNote(state: PlayAddonState, legacyOutside: boolean, features: readonly AddonFeature[]): string {
  const subjects = (['effects', 'pictures', ...features] satisfies AddonFeature[])
    .filter((key, index, keys) => keys.indexOf(key) === index && featureAddons[key].missing(state))
    .map((key) => { const { subject, particle } = featureAddons[key]; return { subject, particle } })
  if (legacyOutside) subjects.push({ subject: '쿼터뷰 방 밖 바닥', particle: '을' })
  // M38: a missing feature may add what the game shows until the add-on is updated.
  const notes = features.flatMap((key) => {
    const entry: { missing: (state: PlayAddonState) => boolean; note?: string } = featureAddons[key]
    return entry.note && entry.missing(state) ? [entry.note] : []
  })
  const reasons = [featureNote(subjects, true) || '옛 파일이 있으면 게임이 앱의 지금 애드온과 다르게 돌 수 있습니다.', ...notes].join(' ')
  return legacyOutside ? `${reasons} 애드온을 바꾸면 앱과 게임에서 방 밖에 바닥 칸을 이어 그릴 수 있습니다.` : reasons
}

/** Feature editors offer an update when the installed add-on lacks support. */
export function PlayAddonUpdate({ gameId, feature, features = feature ? [feature] : [], outside = false, install = features.length > 0, featureOnly = false, compact = false, inline = false, installLabel, addon, onUpdated }: {
  gameId: string; feature?: AddonFeature; features?: readonly AddonFeature[]; outside?: boolean; install?: boolean; featureOnly?: boolean
  compact?: boolean; inline?: boolean; installLabel?: string
  addon?: ReturnType<typeof usePlayAddon>; onUpdated?: (note: string, state: PlayAddonState) => void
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
      const note = `애드온을 앱 것으로 바꿨습니다.${result.backup ? ` ${addonBackupNote(result.backup)}` : ''}${result.warning ? ` ${result.warning}` : ''}`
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
      setMessage(result.ok ? '바꾸기 전 애드온으로 되돌렸습니다.' : result.message)
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }

  const stopped = state?.interrupted
  if (stopped) {
    const label = '애드온 바꾸기가 중간에 멈췄습니다.'
    const details = label +
      (stopped.backup ? ` 바꾸기 전 애드온은 ${stopped.backup}/workbench_play에 있습니다.` : '') +
      (stopped.problem ? `\n${stopped.problem}` : '')
    return <div className="play-addon-update" data-inline={inline || undefined}>
      <p role="alert" className="caption gym-play-reason" title={inline ? [details, message].filter(Boolean).join(' ') : undefined}>{inline ? message || label : details}</p>
      {stopped.restorable && <Button variant={inline ? 'text' : undefined} disabled={busy} onClick={() => void restore()}>되돌리기</Button>}
      {!inline && message && <p role="alert" className="caption gym-play-reason">{message}</p>}
    </div>
  }
  const needed = state ? features.map(key => featureAddons[key]).filter(({ missing }) => missing(state)) : []
  const legacyOutside = outside && !!state?.installed && !state.outsideFloor
  const outsideInstallNote = outside && state && !state.installed && !state.outsideFloor
    ? '실행 애드온을 넣으면 쿼터뷰 방 밖 바닥이 게임에서도 앱과 같은 방식으로 보입니다.' : ''
  if (!state || (!state.installed && !install) ||
      (!legacyOutside && !outsideInstallNote && (!state.old.length || ((features.length > 0 || featureOnly) && !needed.length)))) {
    if (inline) return message ? <div className="play-addon-update" data-inline>
      <p role="status" className="caption gym-play-reason" title={message}>{message}</p>
    </div> : null
    return <>
      {message && <p role="status" className="caption gym-play-reason">{message}</p>}
      {outsideInstallNote && <p className="caption gym-play-reason">{outsideInstallNote}</p>}
      {!message && !features.length && !addon && state?.backup && <p className="caption gym-play-reason">{addonBackupNote(state.backup)}</p>}
    </>
  }
  const needsFeature = !state.installed ? featureNote(needed) : ''
  const edited = state.edited.length > 0
  const details = [
    state.installed ? `애드온이 옛 판입니다${state.old.length ? `: ${state.old.join(', ')}` : '.'}\n${oldNote(state, legacyOutside, features)}` : '게임에 실행 애드온이 없습니다.',
    outsideInstallNote,
    needsFeature,
    edited ? `게임에서 고친 파일 ${state.edited.join(', ')}도 앱 것으로 덮습니다.` : '',
    state.installed ? '바꾸기 전 애드온은 게임 안 .workbench/addon-backups 폴더에 통째로 남깁니다.' : ''
  ].filter(Boolean).join('\n')
  const label = state.installed ? '실행 애드온이 옛 판입니다.' : needsFeature || '게임에 실행 애드온이 없습니다.'
  const summary = message || (edited ? `${label} 게임에서 고친 파일도 바뀝니다.` : label)
  // 3-13: what changes in the game first; the file names only behind 「바꿀 파일」.
  const lead = [
    state.installed ? `${label} ${oldNote(state, legacyOutside, features)}` : '게임에 실행 애드온이 없습니다.',
    outsideInstallNote,
    needsFeature,
    edited ? `게임에서 고친 파일 ${state.edited.join(', ')}도 앱 것으로 덮습니다.` : '',
    state.installed ? '바꾸기 전 애드온은 게임 안 .workbench/addon-backups 폴더에 통째로 남깁니다.' : ''
  ].filter(Boolean).join('\n')
  return <div className="play-addon-update" data-inline={inline || undefined}>
    {inline ? <p role={message ? 'alert' : undefined} className="caption gym-play-reason" title={[details, message].filter(Boolean).join(' ')}>{summary}</p>
      : (!compact || edited) && <>
        <p className="caption gym-play-reason">{lead}</p>
        {state.installed && state.old.length > 0 && <details className="caption play-addon-files">
          <summary>바꿀 파일 {state.old.length}개</summary>{state.old.join(', ')}
        </details>}
      </>}
    <Button variant={inline ? 'text' : undefined} disabled={busy} onClick={() => void update()}>{state.installed ? '앱 것으로 바꾸기' : installLabel ?? '앱의 애드온 넣기'}</Button>
    {!inline && message && <p role="alert" className="caption gym-play-reason">{message}</p>}
  </div>
}
