import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { AixelProfileWrite } from '../../shared/aixelImport'
import { errorText } from '../input'
import { Button } from '../ui'

/** What a profile write did, in the game's name: the version aixel now reads, or why nothing was written. */
export function profileWriteText(result: AixelProfileWrite, gameName: string): string {
  if (result.status === 'written') return `${gameName} 프로필 ${result.version}판을 aixel에 썼습니다.`
  if (result.status === 'unchanged') return `${gameName} 프로필 ${result.version}판이 이미 지금 설정과 같습니다.`
  if (result.status === 'no-library') return '라이브러리를 먼저 고르세요.'
  return `게임 프로필을 쓰지 못했습니다: ${result.why}`
}

/** 「 (12월 13일 11:29)」 after a profile write, or nothing when the time is unknown. */
function writtenWhen(iso: string | null): string {
  const at = iso ? new Date(iso) : null
  if (!at || Number.isNaN(at.getTime())) return ''
  return ` (${at.getMonth() + 1}월 ${at.getDate()}일 ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')})`
}

/**
 * 설정 › aixel 라이브러리: where this game imports from and writes its profile (plan 5-5). The profile is written by
 * itself, so `library` (the field and the result line) stays in sight; `details` (the automatic switch, writing by
 * hand and the app folder) goes into the dialog's 「자세히」.
 */
export function useAixelSettings({ gameId, gameName, onLinked }: {
  gameId: string
  gameName: string
  /** A library was linked: what read the old one (the 게임 팔레트 tab) reads again. */
  onLinked?: () => void
}): { library: ReactNode; details: ReactNode } {
  const id = useId()
  const [loaded, setLoaded] = useState(false)
  const [library, setLibrary] = useState<string | null>(null)
  const [auto, setAuto] = useState(true)
  const [app, setApp] = useState<string | null>(null)
  const [appMessage, setAppMessage] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  /** The profile the library holds for this game, read when the dialog opens (W66 L4: the pick's line goes with the dialog). */
  const [written, setWritten] = useState<{ version: number; writtenAt: string | null } | null>(null)
  useEffect(() => {
    window.wb.aixelSettings(gameId).then((settings) => {
      setLibrary(settings.library); setAuto(settings.profileAuto); setApp(settings.app); setWritten(settings.profile ?? null); setLoaded(true)
    }, (e: unknown) => setMessage(errorText(e)))
  }, [gameId])
  // A profile written by itself while the dialog is open (another setting changed): show that version, not the pick's line.
  const shownVersion = useRef<number | null>(null)
  shownVersion.current = written?.version ?? null
  useEffect(() => window.wb.onChanged((event) => {
    if (event.gameId !== gameId || event.scope !== 'settings') return
    window.wb.aixelSettings(gameId).then((settings) => {
      const profile = settings.profile ?? null
      if (profile === null || profile.version === shownVersion.current) return
      setWritten(profile); setMessage(null)
    }, () => undefined)
  }), [gameId])
  const pick = async (): Promise<void> => {
    try {
      const picked = await window.wb.aixelPickLibrary(gameId)
      if (picked === null) return
      if ('problem' in picked) { setMessage(picked.problem); return }
      setLibrary(picked.library)
      onLinked?.()
      const profile = picked.profile
      setMessage(!profile ? '라이브러리를 이었습니다. 게임 프로필은 「게임 프로필 지금 쓰기」로 씁니다.'
        : profile.status === 'failed' ? `라이브러리를 이었지만 게임 프로필을 쓰지 못했습니다: ${profile.why}`
          : `라이브러리를 이었습니다 · ${profileWriteText(profile, gameName)}`)
    } catch (e) { setMessage(errorText(e)) }
  }
  const pickApp = async (): Promise<void> => {
    try {
      const picked = await window.wb.aixelPickApp()
      if (picked === null) return
      if ('problem' in picked) { setAppMessage(picked.problem); return }
      setApp(picked.app)
      setAppMessage('aixel 앱 폴더를 정했습니다.')
    } catch (e) { setAppMessage(errorText(e)) }
  }
  const write = async (): Promise<void> => {
    try {
      setMessage(profileWriteText(await window.wb.aixelWriteProfile(gameId), gameName))
    } catch (e) { setMessage(errorText(e)) }
  }
  const toggle = async (on: boolean): Promise<void> => {
    setAuto(on)
    try { await window.wb.aixelSetProfileAuto(gameId, on) } catch (e) { setMessage(errorText(e)) }
  }
  return { library: <div className="field wide">
    <label htmlFor={`${id}-library`} className="field-label">aixel 라이브러리 (가져올 곳, 게임 프로필을 쓸 곳)</label>
    <div className="path-row">
      <input id={`${id}-library`} className="input mono" type="text" readOnly value={library ?? ''} placeholder="고르지 않음" />
      <Button onClick={() => void pick()}>폴더 고르기</Button>
    </div>
    <p className="field-help" role="status">{message ?? (library && written ? `${gameName} 프로필 ${written.version}판을 aixel에 썼습니다${writtenWhen(written.writtenAt)}. aixel은 이 프로필의 시점, 한 칸 크기, 팔레트, 기준 키, 참고 그림으로 새 에셋을 만듭니다.`
      : library ? 'aixel은 이 게임 프로필의 시점, 한 칸 크기, 팔레트, 기준 키, 참고 그림으로 새 에셋을 만듭니다.' : '라이브러리를 고르면 게임 프로필을 그 안의 profiles 폴더에 씁니다.')}</p>
    {loaded && app === null && <p className="field-help">aixel 앱 폴더를 찾지 못했습니다. 「자세히」의 aixel 앱 폴더에서 고르세요.</p>}
  </div>, details: <div className="field wide">
      <label className="field-help"><input type="checkbox" checked={auto} onChange={(e) => void toggle(e.target.checked)} /> 게임 설정이 바뀌거나 캐릭터를 새로 등록하면 게임 프로필을 저절로 다시 씁니다</label>
      <div className="path-row">
        <Button disabled={!library} onClick={() => void write()}>게임 프로필 지금 쓰기</Button>
        <p className="field-help">저절로 쓰기를 껐거나 예전 프로필을 지금 설정으로 다시 쓸 때 누릅니다.</p>
      </div>
      <label htmlFor={`${id}-app`} className="field-label">aixel 앱 폴더 (「aixel에서 열기」가 띄울 aixel, 모든 게임 공통)</label>
      <div className="path-row">
        <input id={`${id}-app`} className="input mono" type="text" readOnly value={app ?? ''} placeholder="찾지 못함" />
        <Button onClick={() => void pickApp()}>앱 폴더 고르기</Button>
      </div>
      <p className="field-help" role="status">{appMessage ?? (app ? 'aixel이 떠 있으면 그 창에서, 꺼져 있으면 이 폴더에서 npm run dev로 띄워 엽니다.' : 'aixel 저장소 폴더(package.json이 있는 곳)를 고르세요.')}</p>
  </div> }
}
