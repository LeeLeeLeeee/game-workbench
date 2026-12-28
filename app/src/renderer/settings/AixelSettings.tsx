import type { AixelLibraryLink } from '../../shared/aixelScreen'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { AixelProfileWrite } from '../../shared/aixelImport'
import { errorText } from '../input'
import { Button } from '../ui'

/** What a profile write did, in the game's name: the version aixel now reads, or why nothing was written. */
export function profileWriteText(result: AixelProfileWrite, gameName: string): string {
  // Aixel cannot make assets for the game until its palette is picked again or let go.
  const palette = 'paletteProblem' in result && result.paletteProblem ? ` · ${result.paletteProblem} · 게임 팔레트 다시 고르기` : ''
  if (result.status === 'written') return `${gameName} 프로필 ${result.version}판 · aixel에 저장됨${palette}`
  if (result.status === 'unchanged') return `${gameName} 프로필 ${result.version}판 · 변경 없음${palette}`
  if (result.status === 'no-library') return 'aixel 라이브러리 미연결'
  return `게임 프로필 저장 실패 · ${result.why}`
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
}): { library: ReactNode; details: ReactNode; profileProblem: string | null; pickLibrary: () => Promise<string | null> } {
  const id = useId()
  const [loaded, setLoaded] = useState(false)
  const [links, setLinks] = useState<AixelLibraryLink[]>([])
  const [library, setLibrary] = useState<string | null>(null)
  const [auto, setAuto] = useState(true)
  const [app, setApp] = useState<string | null>(null)
  const [appMessage, setAppMessage] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [profileProblem, setProfileProblem] = useState<string | null>(null)
  /** The profile the library holds for this game, read when the dialog opens (the pick's line goes with the dialog). */
  const [written, setWritten] = useState<{ version: number; writtenAt: string | null } | null>(null)
  useEffect(() => {
    window.wb.aixelSettings(gameId).then((settings) => {
      setLinks(settings.links ?? []); setLibrary(settings.library); setAuto(settings.profileAuto); setApp(settings.app); setWritten(settings.profile ?? null); setLoaded(true)
    }, (e: unknown) => setMessage(errorText(e)))
  }, [gameId])
  // A profile written by itself while the dialog is open (another setting changed): show that version, not the pick's line.
  const shown = useRef({ library, version: written?.version })
  shown.current = { library, version: written?.version }
  useEffect(() => window.wb.onChanged((event) => {
    if (event.gameId !== gameId || event.scope !== 'settings') return
    window.wb.aixelSettings(gameId).then((settings) => {
      const profile = settings.profile ?? null
      if (settings.library !== shown.current.library || profile === null || profile.version === shown.current.version) return
      setWritten(profile); setMessage(null); setProfileProblem(null)
    }, () => undefined)
  }), [gameId])
  const reload = async (): Promise<void> => {
    const settings = await window.wb.aixelSettings(gameId)
    setLinks(settings.links ?? [])
    setLibrary(settings.library)
    setWritten(settings.profile ?? null)
    onLinked?.()
  }
  const makeFirst = async (path: string): Promise<void> => {
    try {
      if (!await window.wb.aixelFirstLibrary(gameId, path)) return
      await reload()
      setProfileProblem(null)
      setMessage('첫 보관함으로 옮겼습니다.')
    } catch (e) { setMessage(errorText(e)) }
  }
  const unlink = async (path: string): Promise<void> => {
    try {
      const { palette } = await window.wb.aixelUnlinkLibrary(gameId, path)
      await reload()
      setProfileProblem(null)
      setMessage('연결을 해제했습니다. 가져온 에셋은 게임에 남습니다.' + (palette ? ` · ${palette} · 게임 팔레트 다시 고르기` : ''))
    } catch (e) { setMessage(errorText(e)) }
  }
  const pickLibrary = async (mode: 'add' | 'replace' = 'replace', path?: string): Promise<string | null> => {
    try {
      const picked = await window.wb.aixelPickLibrary(gameId, mode, path)
      if (picked === null) return null
      if ('problem' in picked) { setMessage(picked.problem); return picked.problem }
      await reload()
      const profile = picked.profile
      const text = profile ? profileWriteText(profile, gameName)
        : `aixel 라이브러리 연결됨${picked.palette ? ` · ${picked.palette} · 게임 팔레트 다시 고르기` : ''}`
      setMessage(text)
      setProfileProblem(profile?.status === 'failed' ? text : null)
      return null
    } catch (e) {
      const problem = errorText(e)
      setMessage(problem)
      return problem
    }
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
  const write = async (path?: string): Promise<void> => {
    try {
      const result = await window.wb.aixelWriteProfile(gameId, path)
      const text = (path ? links.find(link => link.path === path)?.label + ' · ' : '') + profileWriteText(result, gameName)
      setMessage(text)
      setProfileProblem(result.status === 'failed' ? text : null)
    } catch (e) {
      const text = errorText(e)
      setMessage(text)
      setProfileProblem(text)
    }
  }
  const toggle = async (on: boolean): Promise<void> => {
    setAuto(on)
    try { await window.wb.aixelSetProfileAuto(gameId, on) } catch (e) { setMessage(errorText(e)) }
  }
  return { pickLibrary, profileProblem, library: <div className="field wide">
    <label htmlFor={`${id}-library`} className="field-label">aixel 라이브러리</label>
    {links.length > 1 ? links.map((link, index) => <div key={link.path} className="path-row">
      <span title={link.path}>{link.label}{link.why && ' · 연결 확인'}</span>
      <input id={index === 0 ? id + '-library' : undefined} aria-label={link.label} className="input mono" readOnly value={link.path} />
      {index > 0 && <Button disabled={!!link.why} onClick={() => void makeFirst(link.path)}>첫 보관함으로</Button>}
      <Button onClick={() => void pickLibrary('replace', link.path)}>바꾸기</Button>
      <Button onClick={() => void unlink(link.path)}>연결 해제</Button>
    </div>) : <div className="path-row">
      <input id={id + '-library'} className="input mono" type="text" readOnly value={library ?? ''} placeholder="고르지 않음" />
      <Button onClick={() => void pickLibrary()}>{library ? '라이브러리 바꾸기' : 'aixel 라이브러리 연결'}</Button>
      {library && <Button onClick={() => void unlink(library)}>연결 해제</Button>}
    </div>}
    {library && <div className="path-row">
      <Button onClick={() => void pickLibrary('add')}>보관함 추가</Button>
      {links.length > 1 && <span className="field-help">게임 팔레트와 화풍은 첫 보관함에서 고릅니다.</span>}
    </div>}
    <p className="field-help" role="status">{message ?? (links.length < 2 && library && written
      ? `${gameName} 프로필 ${written.version}판을 aixel에 썼습니다${writtenWhen(written.writtenAt)}` : '')}</p>
    {loaded && app === null && <div className="path-row"><span className="field-help">aixel 앱을 찾을 수 없음</span>
      <Button onClick={() => void pickApp()}>aixel 앱 폴더 고르기</Button>
      {appMessage && <span role="status" className="field-help">{appMessage}</span>}
    </div>}
  </div>, details: <div className="field wide">
      <label className="field-help"><input type="checkbox" checked={auto} onChange={(e) => void toggle(e.target.checked)} /> 게임 프로필 자동 갱신</label>
      <div className="path-row">
        {links.length > 1 ? links.map(link => <Button key={link.path} disabled={!!link.why} onClick={() => void write(link.path)}>{link.label}에 프로필 쓰기</Button>)
          : <Button disabled={!library} onClick={() => void write()}>게임 프로필 지금 쓰기</Button>}
      </div>
      <label htmlFor={`${id}-app`} className="field-label">aixel 앱 폴더 · 모든 게임 공통</label>
      <div className="path-row">
        <input id={`${id}-app`} className="input mono" type="text" readOnly value={app ?? ''} placeholder="찾지 못함" />
        <Button onClick={() => void pickApp()}>앱 폴더 고르기</Button>
      </div>
      <p className="field-help" role="status">{appMessage}</p>
  </div> }
}
