import { useCallback, useEffect, useId, useState } from 'react'
import type { AixelStyleChoices, AixelStyleChosen, AixelStyleUse } from '../../shared/aixelImport'
import type { AixelStyleRef } from '../../shared/types'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import { Dropdown } from '../ui/Dropdown'
import './aixelStyle.css'

/** 「고르지 않음」: no style ID is empty. */
const NONE = ''

/** The words after a style was picked, updated or cleared; a failed profile write says so. */
export function styleUseText(result: Extract<AixelStyleUse, { ok: true }>, update: boolean): string {
  const done = result.style ? `${result.style.name} ${result.style.version}판 · ${update ? '갱신됨' : '저장됨'}` : '고르지 않음 · 저장됨'
  return result.profile?.status === 'failed' ? `${done} · 게임 프로필 저장 실패 · ${result.profile.why}` : done
}

/** The saved version against the library: same, newer (with how many values changed) or gone. */
export function chosenText(chosen: AixelStyleChosen): string {
  const saved = `저장된 판 ${chosen.version}판`
  if (!chosen.found) return `${saved} · 찾을 수 없음`
  if (chosen.latest !== null && chosen.latest > chosen.version) return `${saved} · 최신 판 ${chosen.latest}판 · 바뀐 값 ${chosen.changedValues}개`
  return `${saved} · 최신 판과 같음`
}

/** One picture inside the library, read through the main process like the import screen's pictures. */
function StylePicture({ gameId, path, large }: { gameId: string; path: string; large?: boolean }) {
  const [image, setImage] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setImage(undefined)
    window.wb.aixelImage(gameId, { path, frameWidth: 0, frameHeight: 0, frameCount: 1 }).then(
      (sheet) => { if (live) setImage(sheet?.image ?? null) }, () => { if (live) setImage(null) })
    return () => { live = false }
  }, [gameId, path])
  return <span className={`aixel-style-picture${large ? ' large' : ''}`}>
    {image ? <img src={image} alt="" /> : <span className="caption">{image === null ? '그림 없음' : ''}</span>}
  </span>
}

/**
 * 게임 설정 › 게임 화풍 (W79 GwStyle): pick one saved version of a library style for new assets. A newer version in
 * aixel shows 「N판으로 갱신」 instead of changing the game by itself; assets already made keep their own copy.
 */
export function AixelStyleField({ gameId, chosen, disabled, onUsed, onLinkLibrary, onWriteProfile }: {
  gameId: string
  chosen: AixelStyleRef | null | undefined
  disabled: boolean
  /** Re-reads the settings after a pick. */
  onUsed: () => Promise<void>
  onLinkLibrary: () => Promise<string | null>
  /** 「게임 프로필 지금 쓰기」 for a choice the profile does not name yet; returns the line to show. */
  onWriteProfile: () => Promise<string>
}) {
  const id = useId()
  const [choices, setChoices] = useState<AixelStyleChoices | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const read = useCallback(() => {
    window.wb.aixelStyles(gameId).then(setChoices, (e: unknown) => setMessage(errorText(e)))
  }, [gameId])
  // A version saved in aixel shows when the window is used again.
  useEffect(() => {
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [read, chosen?.styleId, chosen?.version])

  const run = async (work: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    setMessage(null)
    try {
      setMessage(await work())
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const use = (styleId: string | null, update: boolean): Promise<void> => run(async () => {
    const result = await window.wb.aixelUseStyle(gameId, styleId)
    if (!result.ok) { read(); return result.message }
    await onUsed()
    read()
    return styleUseText(result, update)
  })

  if (choices === null) return <p className="caption" role="status">{message ?? <><Spinner />aixel 화풍 읽는 중…</>}</p>
  if (choices.library === null) {
    return <div className="path-row">
      <span className="field-help" role="status">{message ?? 'aixel 라이브러리 미연결'}</span>
      {choices.why && <details className="field-help"><summary>오류 자세히</summary>{choices.why}</details>}
      <Button disabled={disabled || busy} onClick={() => void run(onLinkLibrary)}>aixel 라이브러리 연결</Button>
    </div>
  }
  const state = choices.chosen
  const listed = state !== null && choices.styles.some((style) => style.styleId === state.styleId)
  const newer = state !== null && state.found && state.latest !== null && state.latest > state.version
  const options = [
    ...choices.styles.map((style) => ({
      value: style.styleId, label: style.name,
      detail: style.styleId === state?.styleId ? `저장된 판 ${state.version}판${style.version !== state.version ? ` · 최신 ${style.version}판` : ''}`
        : `${style.version}판${style.tests ? '' : ' · 시험 그림 없음'}`
    })),
    ...(state && !listed ? [{ value: state.styleId, label: state.name, detail: `저장된 판 ${state.version}판 · 찾을 수 없음` }] : []),
    { value: NONE, label: '고르지 않음', detail: '새 에셋에 화풍 없음' }
  ]
  const folder = choices.library.split(/[\\/]/).filter(Boolean).at(-1) ?? choices.library
  return <div className="aixel-style">
    <p className="field-help" title={choices.library}>라이브러리 「{folder}」 · 화풍 {choices.styles.length}개</p>
    <p className="field-help">새 에셋부터 적용 · 만든 에셋 그대로</p>
    <Dropdown id={`${id}-style`} aria-label="게임 화풍 고르기" value={state?.styleId ?? NONE} options={options} disabled={disabled || busy}
      onChange={(value) => void use(value === NONE ? null : value, false)} />
    {choices.failed ? <div className="path-row">
      <p className="aixel-style-line" role="alert">화풍 목록 읽기 실패</p>
      <details className="field-help"><summary>오류 자세히</summary>{choices.failed}</details>
      <Button disabled={disabled || busy} onClick={read}>다시 읽기</Button>
    </div> : choices.styles.length === 0 && state === null && <p className="aixel-style-line" role="status">화풍 없음 · aixel 라이브러리에서 화풍을 만드세요.</p>}
    {state && <div className="path-row">
      <p className="aixel-style-line" role="status">{chosenText(state)}</p>
      {newer && <Button disabled={disabled || busy} onClick={() => void use(state.styleId, true)}>{state.latest}판으로 갱신</Button>}
      {!state.found && <Button disabled={disabled || busy} onClick={read}>다시 찾기</Button>}
    </div>}
    {state?.found && <>
      <p className="field-help">저장된 판({state.version}판)의 최근 시험 그림과 대표 그림</p>
      <div className="aixel-style-pictures" aria-label={`${state.name} ${state.version}판 그림`}>
        {state.test ? <StylePicture key={state.test} gameId={gameId} path={state.test} large />
          : <span className="aixel-style-picture large"><span className="caption">시험 그림 없음</span></span>}
        {state.examples.map((path) => <StylePicture key={path} gameId={gameId} path={path} />)}
      </div>
      <p className="field-help">{!state.palette ? '어울리는 팔레트 없음' : state.palette.name === null ? '어울리는 팔레트 · 찾을 수 없음'
        : <>어울리는 팔레트 <strong>{state.palette.name}</strong> · {state.palette.same ? '게임 팔레트와 같음' : '게임 팔레트와 다름'}</>}</p>
    </>}
    {choices.unwritten && <div className="path-row">
      <p className="field-help" role="status">게임 프로필에 아직 안 씀 · aixel 새 에셋은 이전 값</p>
      <Button disabled={disabled || busy} onClick={() => void run(async () => { const text = await onWriteProfile(); read(); return text })}>게임 프로필 지금 쓰기</Button>
    </div>}
    {choices.unreadable.length > 0 && <details className="field-help"><summary>읽기 실패 {choices.unreadable.length}개</summary>{choices.unreadable.join(', ')}</details>}
    <p className="field-help" aria-live="polite">{busy ? '게임 화풍 저장 중…' : message ?? ' '}</p>
  </div>
}
