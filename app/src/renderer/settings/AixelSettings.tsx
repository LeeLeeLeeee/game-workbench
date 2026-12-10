import { useEffect, useId, useState } from 'react'
import { errorText } from '../input'
import { Button } from '../ui'

/** 설정 › aixel 라이브러리: where this game imports from and writes its profile (plan 5-5). */
export function AixelSettings({ gameId }: { gameId: string }) {
  const id = useId()
  const [library, setLibrary] = useState<string | null>(null)
  const [auto, setAuto] = useState(true)
  const [app, setApp] = useState<string | null>(null)
  const [appMessage, setAppMessage] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    window.wb.aixelSettings(gameId).then((settings) => { setLibrary(settings.library); setAuto(settings.profileAuto); setApp(settings.app) }, (e: unknown) => setMessage(errorText(e)))
  }, [gameId])
  const pick = async (): Promise<void> => {
    try {
      const picked = await window.wb.aixelPickLibrary(gameId)
      if (picked === null) return
      if ('problem' in picked) { setMessage(picked.problem); return }
      setLibrary(picked.library)
      setMessage(auto ? '라이브러리를 이었고 게임 프로필을 썼습니다.' : '라이브러리를 이었습니다.')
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
      const result = await window.wb.aixelWriteProfile(gameId)
      setMessage(result.status === 'written' ? `게임 프로필을 썼습니다 · ${result.version}판`
        : result.status === 'unchanged' ? `게임 프로필이 이미 지금 설정과 같습니다 · ${result.version}판`
          : result.status === 'no-library' ? '라이브러리를 먼저 고르세요.' : `게임 프로필을 쓰지 못했습니다: ${result.why}`)
    } catch (e) { setMessage(errorText(e)) }
  }
  const toggle = async (on: boolean): Promise<void> => {
    setAuto(on)
    try { await window.wb.aixelSetProfileAuto(gameId, on) } catch (e) { setMessage(errorText(e)) }
  }
  return <div className="field wide">
    <label htmlFor={`${id}-library`} className="field-label">aixel 라이브러리 (가져올 곳, 게임 프로필을 쓸 곳)</label>
    <div className="path-row">
      <input id={`${id}-library`} className="input mono" type="text" readOnly value={library ?? ''} placeholder="고르지 않음" />
      <Button onClick={() => void pick()}>폴더 고르기</Button>
    </div>
    <label className="field-help"><input type="checkbox" checked={auto} onChange={(e) => void toggle(e.target.checked)} /> 게임 설정이 바뀌거나 캐릭터를 새로 등록하면 게임 프로필을 저절로 다시 씁니다</label>
    <div className="path-row">
      <Button disabled={!library} onClick={() => void write()}>게임 프로필 지금 쓰기</Button>
      <p className="field-help" role="status">{message ?? (library ? 'aixel은 이 프로필의 시점, 한 칸 크기, 팔레트, 기준 키, 참고 그림으로 새 에셋을 만듭니다.' : '라이브러리를 고르면 게임 프로필을 그 안의 profiles 폴더에 씁니다.')}</p>
    </div>
    <label htmlFor={`${id}-app`} className="field-label">aixel 앱 폴더 (「aixel에서 열기」가 띄울 aixel, 모든 게임 공통)</label>
    <div className="path-row">
      <input id={`${id}-app`} className="input mono" type="text" readOnly value={app ?? ''} placeholder="찾지 못함" />
      <Button onClick={() => void pickApp()}>폴더 고르기</Button>
    </div>
    <p className="field-help" role="status">{appMessage ?? (app ? 'aixel이 떠 있으면 그 창에서, 꺼져 있으면 이 폴더에서 npm run dev로 띄워 엽니다.' : 'aixel 저장소 폴더(package.json이 있는 곳)를 고르세요.')}</p>
  </div>
}
