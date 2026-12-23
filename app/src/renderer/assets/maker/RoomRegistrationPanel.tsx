import { useId, type ReactNode } from 'react'
import { Button } from '../../ui'
import { RegistrationBackups } from './progress/RegistrationBackups'
import { RegistrationFileChoiceForm, RegistrationFinder } from './progress/RegistrationControls'
import type { RoomPublish } from './useRoomPublish'

/** Why the room did not go into the game yet, and what the person decides so it can. */
export function RoomRegistrationPanel({ game, review, gameId, name, locked, saving, reloadHint, onReload, addonUpdate }: {
  game: RoomPublish; review: NonNullable<RoomPublish['registrationReview']>; gameId: string; name: string
  locked: boolean; saving: boolean; reloadHint: string; onReload: () => void; addonUpdate: ReactNode
}) {
  const { publish, publishing, recoverRegistration, setRegistrationReview } = game
  const reloadHintId = useId()
  const registration = review.registration
  const registrationConflict = registration?.conflict
  return <section className="room-exit-repair room-stage-panel" aria-label="등록 미리보기">
    <div className="room-stage-panel-head"><h2>등록 미리보기</h2>
      <Button variant="text" onClick={() => setRegistrationReview(null)}>닫기</Button></div>
    <p role="status">{review.message}</p>
    {review.addonOutdated && addonUpdate}
    {review.conflict && <>
      <Button aria-describedby={reloadHintId} onClick={() => onReload()}>최신 방 다시 읽기</Button>
      <p className="caption" id={reloadHintId}>{reloadHint}</p>
    </>}
    {registration?.dir && <p><code>{registration.dir}</code></p>}
    {registration?.nextAction === 'find-registration' && <RegistrationFinder gameId={gameId} char={name}
      previous={registration.registrationSearchPath} onChanged={() => setRegistrationReview(null)} />}
    {!!registration?.files.length && <ul>{registration.files.map(({ path, detail }) => <li key={path}><code>{path}</code> · {detail}</li>)}</ul>}
    {registration?.fileChoices && <RegistrationFileChoiceForm key={registration.fileChoices.token} review={registration.fileChoices}
      disabled={locked || saving || publishing} onApprove={token => void publish({ phase: 'prepared', token })} />}
    {!registration?.fileChoices && review.approval && <Button variant="primary" disabled={locked || saving} onClick={() => void publish(review.approval)}>
      {registration?.state === 'migrate' ? '등록 기록 이전하고 다시 넣기' : registration?.state === 'repair' ? '누락 파일 복구'
        : registration?.replacesPreserved ? '게임 파일을 보관하고 다시 넣기' : '파일 인수하고 다시 넣기'}
    </Button>}
    {registration?.state === 'recovery-needed' && (registrationConflict ? <>
      <details><summary>파일 위치</summary>
        <p>게임 경로 <code>{registrationConflict.target}</code></p>
        <p>편집한 파일 <code>{registrationConflict.current}</code></p>
        {registrationConflict.original && <p>보관한 원본 <code>{registrationConflict.original}</code></p>}
      </details>
      {registrationConflict.cancelRegistration
        ? <Button disabled={publishing} onClick={() => void recoverRegistration({ token: registrationConflict.token, use: 'archive' })}>편집본 보관하고 등록 취소</Button>
        : <Button disabled={publishing} onClick={() => void recoverRegistration({ token: registrationConflict.token, use: 'current' })}>편집한 파일 유지</Button>}
      {registrationConflict.original && <Button disabled={publishing} onClick={() => void recoverRegistration({ token: registrationConflict.token, use: 'original' })}>보관한 원본 복원</Button>}
    </> : <Button disabled={publishing} onClick={() => void recoverRegistration()}>중단된 등록 복구</Button>)}
    {registration?.journal && <details><summary>등록 일지 위치</summary><code>{registration.journal}</code></details>}
    <RegistrationBackups gameId={gameId} backups={registration?.backups ?? []} />
  </section>
}
