import { useGameLabel } from '../../gameLabel'
import { useId, useMemo } from 'react'
import { roomMaterialSummary } from '../../../shared/contracts/maker'
import type { RoomPlacement, RoomSnapshot } from '../../../shared/maker/room'
import { roomChangeSummary } from '../../../shared/maker/roomVersions'
import { Button } from '../../ui'
import { GameCodeHandoff } from '../GameCodeHandoff'
import { roomActorTagName } from './RoomPlacementPanel'
import { RoomResizeNotice } from './RoomResizeDialog'
import { roomCheckSummary, roomVersionDate } from './RoomVersionsPanel'
import type { RoomPublish } from './useRoomPublish'

/** What goes into the game and what changes there, asked before 게임에 넣기. */
export function RoomPublishDialog({ game, gameId, name, title, room, map, disabled, needsPassCheck, footingWarning, fireWarning, heightProblem, hasCodeHandoff, compatibilityLine }: {
  game: RoomPublish; gameId: string; name: string; title: string; room: RoomSnapshot; map: RoomPlacement
  disabled: boolean; needsPassCheck: boolean; footingWarning: string
  fireWarning: React.ReactNode
  /** Why the game cannot read this room's heights. */
  heightProblem: string | undefined
  hasCodeHandoff: boolean; compatibilityLine: string | undefined
}) {
  const { publishDialog, otherRooms, versions, currentVersion, registered, publishBase, installedLayerChange, newCovers, publishSaved, tryInGodot } = game
  const titleId = useId(), copyId = useId(), compatibilityId = useId(), passId = useId()
  const materialChanges = room.changedMaterials ?? []
  const needsMaterialCheck = materialChanges.some(({ needsCheck }) => needsCheck)
  const publishTried = currentVersion?.check?.tried
  const publishTarget = currentVersion?.version ?? versions.next
  const publishCaution = publishTried?.result === 'problem'
    ? `${publishTarget}판은 「문제 있음」으로 남긴 판(${publishTried.note}) · 그래도 넣을까요?`
    : !publishTried ? `${publishTarget}판은 직접 해 본 기록 없음 · 그래도 넣을까요?` : ''
  // One line under the title, 「게임 2판 → 저장한 3판 · 장면만 열었음」.
  const publishFrom = !registered ? '게임에 처음 넣음' : versions.inGame === undefined ? '게임에 든 방' : `게임 ${versions.inGame}판`
  const publishTo = currentVersion ? `저장한 ${publishTarget}판` : `지금 방(넣을 때 ${publishTarget}판으로 저장)`
  const publishCheck = publishTried ? `직접 해 봄 · ${publishTried.result === 'ok' ? '문제 없음' : '문제 있음'}`
    : currentVersion?.check?.sceneOpenedAt ? '장면만 열었음' : '확인 전'
  const target = useGameLabel()
  const publishLine = `${publishFrom} → ${publishTo} · ${publishCheck}`
  const roleCounts = [...map.actors.reduce((counts, { tag }) => counts.set(tag, (counts.get(tag) ?? 0) + 1), new Map<string, number>())]
    .map(([tag, count]) => `${roomActorTagName(tag)} ${count}`).join(', ')
  const wallCount = useMemo(() => map.walls.reduce((count, row) => count + row.filter(Boolean).length, 0), [map.walls])
  const doodleBlockCount = map.doodleApplied?.pass.length ?? 0
  return <dialog ref={publishDialog} className="mk-manage-dialog room-publish-dialog" aria-labelledby={titleId} aria-describedby={copyId}>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (heightProblem) return
      publishDialog.current?.close()
      void publishSaved()
    }}>
      <h2 className="h-card" id={titleId}>{title}{registered ? ' 방을 게임에 다시 넣을까요?' : ' 방을 게임에 넣을까요?'}</h2>
      <p className="caption" id={copyId}>{target && `받는 게임 ${target} · `}{publishLine}</p>
      {publishCaution && <p className="room-publish-caution"><span className="room-chip" data-warn>주의</span> <span>{publishCaution}</span></p>}
      {!publishTried && <>
        {otherRooms === undefined && <p role="status">함께 넣을 방 확인 중…</p>}
        {otherRooms === null && <p role="alert">함께 넣을 방을 확인할 수 없습니다. 창을 닫고 다시 열어 주세요.</p>}
        {!!otherRooms?.length && <p className="room-publish-others">Godot에서 해 보면 다음 방도 게임에 함께 넣습니다. {otherRooms.map(room => `「${room}」`).join(', ')}</p>}
        <Button type="button" disabled={!otherRooms} onClick={() => {
          publishDialog.current?.close()
          void tryInGodot()
        }}>게임에 넣고 Godot에서 해 보기</Button>
      </>}
      <dl className="room-publish-rows">
        <dt>넣을 것</dt>
        <dd>{title} · {currentVersion ? `저장한 방 ${publishTarget}판 (${roomVersionDate(currentVersion.savedAt)})` : `지금 방 · 넣을 때 ${publishTarget}판으로 저장`}</dd>
        <dt>게임에서 바뀌는 것</dt>
        <dd>{!registered ? '처음 넣음'
          : versions.inGame === undefined ? '게임에 든 방을 바꿈'
            : versions.inGame === publishTarget ? `게임에 든 ${versions.inGame}판을 다시 넣음`
              : `게임에 든 ${versions.inGame}판을 바꿈${publishBase ? ` · ${versions.inGame}판 뒤로 고친 것: ${roomChangeSummary(publishBase, map)}` : ''}`}
          {registered && versions.inGame === undefined && installedLayerChange && ` · ${installedLayerChange}`}
          {registered && newCovers.length > 0 && ` · 새 덮개 타일셋 ${newCovers.map((name) => `「${name}」`).join(', ')}`}
          {registered && materialChanges.length > 0 && <> · {needsMaterialCheck ? '확인할 재료' : '바뀐 재료'}: {roomMaterialSummary(materialChanges)}</>}</dd>
        <dt>들어가는 것</dt>
        <dd>캐릭터 {map.actors.length}{roleCounts && `(${roleCounts})`} · 소품 {map.props.length}개 · {map.exits.length
          ? `출입구 ${map.exits.length}개` : <strong className="room-publish-warning">출입구 없음</strong>} · 벽 {wallCount}칸 · 그림 {map.pictures?.length ?? 0}장
          {doodleBlockCount > 0 && ` · 낙서로 막은 통행 ${doodleBlockCount}칸`}</dd>
        {/* Without a tried record the caution above already says so; the pass row only when it is asked for. */}
        {publishTried && <><dt>직접 해 봄</dt>
          <dd>{publishTarget}판 · {roomCheckSummary(currentVersion?.check)}</dd></>}
        {needsPassCheck && <><dt>통행 확인</dt>
          <dd>확인 전</dd></>}
      </dl>
      {registered && room.ownCode && map.resizeChanges?.length ? <RoomResizeNotice size={map.size} changes={map.resizeChanges} pending={!room.resizeHistoryProblem} /> : null}
      {fireWarning}
      {footingWarning && <p className="caption room-publish-warning" id={passId}>{footingWarning}</p>}
      {hasCodeHandoff && <div className="room-publish-handoff" id={compatibilityId}>
        {compatibilityLine && <p className="caption">{compatibilityLine}</p>}
        <GameCodeHandoff gameId={gameId} room={name} draft={map} />
      </div>}
      <div className="mk-manage-footer">
        <Button autoFocus onClick={() => publishDialog.current?.close()}>취소</Button>
        <Button type="submit" variant="primary" disabled={disabled}
          aria-describedby={[footingWarning && passId, hasCodeHandoff && compatibilityId].filter(Boolean).join(' ') || undefined}>
          {registered ? '확인하고 다시 넣기' : '확인하고 넣기'}
        </Button>
      </div>
    </form>
  </dialog>
}
