import { useCallback, useEffect, useId, useState } from 'react'
import { paletteRefProblem, type AixelPaletteChoices, type AixelPaletteUse } from '../../shared/aixelImport'
import type { AixelPaletteRef } from '../../shared/types'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'

/** The words after a palette was copied: what changed, and which registered assets now have colours outside it. */
export function paletteUseText(result: Extract<AixelPaletteUse, { ok: true }>, update: boolean): string {
  const off = result.offPaletteAssets
  const done = `게임 팔레트 ${result.version}판 · ${update ? '갱신됨' : '저장됨'}`
  const names = off.slice(0, 5).join(', ') + (off.length > 5 ? ` 외 ${off.length - 5}개` : '')
  return `${done} · ${off.length ? `팔레트 밖 색이 있는 에셋 ${off.length}개: ${names}` : '팔레트 밖 색이 있는 에셋 없음'}`
}

/**
 * No library, or one that cannot be read: link one, and (W99 g1 review 8) let go of a palette reference the settings still
 * hold, keeping the .gpl copy.
 */
export function AixelPaletteNoLibrary({ why, linked, disabled, busy, message, onLink, onUnlink }: {
  why?: string; linked: AixelPaletteRef | undefined; disabled: boolean; busy: boolean; message: string | null
  onLink: () => void; onUnlink: () => void
}) {
  return <>
    <div className="path-row">
      <span className="field-help" role="status">{message ?? 'aixel 라이브러리 미연결'}</span>
      {why && <details className="field-help"><summary>오류 자세히</summary>{why}</details>}
      <Button disabled={disabled || busy} onClick={onLink}>aixel 라이브러리 연결</Button>
    </div>
    {linked && <div className="path-row">
      <p className="field-help">게임 팔레트 「{linked.paletteId}」 {linked.version}판 참조 · 라이브러리를 읽을 수 없음</p>
      <Button disabled={disabled || busy} onClick={onUnlink}>참조 해제 (GPL 유지)</Button>
    </div>}
  </>
}

/**
 * 게임 설정 › 게임 팔레트 › aixel 팔레트 (palettes.md 6절): pick a library palette; the game keeps a .gpl copy of its
 * version, and a newer version in aixel shows 「게임 팔레트 갱신」 instead of changing the game by itself.
 */
export function AixelPaletteField({ gameId, linked, disabled, onUsed, onLinkLibrary, onWriteProfile }: {
  gameId: string
  linked: AixelPaletteRef | undefined
  disabled: boolean
  /** Re-reads the settings so the swatches show the new copy. */
  onUsed: () => Promise<void>
  onLinkLibrary: () => Promise<string | null>
  /** 「게임 프로필 지금 쓰기」 when the profile is not written by itself (W99 g1 review 7); returns the line to show. */
  onWriteProfile: () => Promise<string>
}) {
  const writesNotice = useId()
  const [choices, setChoices] = useState<AixelPaletteChoices | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const read = useCallback(() => {
    window.wb.aixelPalettes(gameId).then(setChoices, (e: unknown) => setMessage(errorText(e)))
  }, [gameId])
  // A version raised in aixel shows when the window is used again.
  useEffect(() => {
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [read, linked?.paletteId, linked?.version])

  const use = async (paletteId: string, update: boolean): Promise<void> => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await window.wb.aixelUsePalette(gameId, paletteId)
      if (!result.ok) { setMessage(result.message); return }
      await onUsed()
      read()
      setMessage(paletteUseText(result, update))
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  /** B01 (W99): the game keeps its .gpl colours; aixel then uses them as the profile's colours. */
  const unlink = async (): Promise<void> => {
    setBusy(true)
    setMessage(null)
    try {
      await window.wb.aixelUnlinkPalette(gameId)
      await onUsed()
      read()
      setMessage('팔레트 참조 해제 · 게임 팔레트 .gpl 그대로')
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (choices === null) return <p className="caption" role="status">{message ?? <><Spinner />aixel 팔레트 읽는 중…</>}</p>
  if (choices.library === null) {
    return <AixelPaletteNoLibrary why={choices.why} linked={linked} disabled={disabled} busy={busy} message={message}
      onUnlink={() => void unlink()} onLink={async () => {
        setBusy(true)
        try { setMessage(await onLinkLibrary()) } finally { setBusy(false) }
      }} />
  }
  const state = choices.linked
  // B01·B02 (W99): the library has no such palette, or only versions older than the game's copy.
  const problem = state && paletteRefProblem(state)
  const newer = state !== null && state.latest !== null && state.latest > state.version
  const hint = state === null ? '' : problem ?? `게임 팔레트 ${state.version}판${newer ? '' : ' · aixel과 같은 판'}`
  const folder = choices.library.split(/[\\/]/).filter(Boolean).at(-1) ?? choices.library
  return <>
    <p className="field-help" title={choices.library}>라이브러리 「{folder}」 · 팔레트 {choices.palettes.length}개</p>
    {(choices.palettes.length > 0 || newer) && <p id={writesNotice} className="field-help">게임 설정을 바로 바꾸고 .gpl 사본을 씁니다. 같은 팔레트의 사본은 덮어씁니다.</p>}
    {choices.palettes.length === 0 ? <p className="field-help" role="status">팔레트 없음 · aixel 라이브러리에서 팔레트를 만드세요.</p> : <select aria-label="aixel 팔레트 고르기" aria-describedby={writesNotice} className="input" value={problem ? '' : state?.paletteId ?? ''} disabled={disabled || busy}
      onChange={(e) => { if (e.target.value) void use(e.target.value, false) }}>
      {(state === null || problem) && <option value="">{problem ? '팔레트 다시 고르기' : '고르세요'}</option>}
      {choices.palettes.map((p) => <option key={p.paletteId} value={p.paletteId}>{p.name} {p.version}판 · {p.colors.length}색</option>)}
    </select>}
    <div className="path-row">
      {hint && <p className="field-help" role="status">{hint}{newer && ` · aixel 팔레트 ${state.latest}판 · 바뀐 색 ${state.changedColors}개`}</p>}
      {newer && <Button disabled={disabled || busy} aria-describedby={writesNotice} onClick={() => void use(state.paletteId, true)}>게임 팔레트 갱신</Button>}
      {problem && <Button disabled={disabled || busy} onClick={() => void unlink()}>참조 해제 (GPL 유지)</Button>}
    </div>
    {choices.unwritten && <div className="path-row">
      <p className="field-help" role="status">게임 프로필에 아직 안 씀 · aixel 새 에셋은 이전 팔레트</p>
      <Button disabled={disabled || busy} onClick={async () => {
        setBusy(true)
        try { setMessage(await onWriteProfile()); read() } catch (e) { setMessage(errorText(e)) } finally { setBusy(false) }
      }}>게임 프로필 지금 쓰기</Button>
    </div>}
    {choices.unreadable.length > 0 && <details className="field-help"><summary>읽기 실패 {choices.unreadable.length}개</summary>{choices.unreadable.join(', ')}</details>}
    <p className="field-help" aria-live="polite">{busy ? '게임 팔레트 저장 중…' : message ?? ' '}</p>
  </>
}
