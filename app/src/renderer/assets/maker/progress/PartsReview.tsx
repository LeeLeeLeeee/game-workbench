// 부위 review: the whole body in part colours or its own, a hovered or pinned part lit, and the pictures to compare.
import type { ReactNode } from 'react'
import type { CrumbCluster, SuspectCells } from './partReview'
import type { Point } from '../../../../shared/maker/projection'
import type { JobStep } from '../../../../shared/maker/job'
import type { MakerView } from '../../../../shared/types'
import { Badge, Button, MoreMenu } from '../../../ui'
import { baseImage, splitOutputs, userMessage } from '../helpers'
import { PartEditBar, PartLayerView, PartName, type PartEdit, type PartReviewData } from '../PartReview'
import type { Backdrop, ImageFn } from './MakerImage'

/**
 * 부위 (2026-11-18): one picture of the whole body, in part colours or the original ones, where a hovered or pinned part
 * is lit. Parts are for posing the same asset later, so the rotation checks moved to 자세히. 합친 그림 and 확정한 원본 are
 * offered only when they differ; old records without layers keep their saved review pictures.
 */
interface PartsReviewProps {
  view: MakerView; step: JobStep; image: ImageFn; data: PartReviewData | null; loading: boolean
  /** The picture shown (부위 색, 원래 색, 겹쳐 보기, a saved review picture). */
  picture: { selected: string | null; onSelect: (view: string) => void }
  /** The part lit, the suspect cells shown, pointing and pinning, and 부위 고치기 while it is on. */
  parts: { active: string | null; suspect: SuspectCells | null; crumb: CrumbCluster | null; previewCells?: readonly Point[]; onHover: (name: string | null) => void; onPin: (name: string | null) => void; edit: PartEdit | null; editable: boolean }
  backdrop: Backdrop
}

/** 부위 review's pieces, for the review screen to place: view buttons (보기 줄), the picture (무대), 합친 그림 = 기준 그림 (읽는 줄). */
export interface PartsReviewParts {
  /** null: nothing to choose between. */
  views: ReactNode
  /** What the shown view is for (moved into "?" on the review screen). */
  note: string | null
  /** 부위 고치기's commands, right above the picture they act on. */
  editBar: ReactNode
  picture: ReactNode
  readPart: ReactNode
  same: ReactNode
}

const VIEW_BUTTONS = 3

export function partsReviewParts({ view, step, image, data, loading, picture, parts, backdrop }: PartsReviewProps): PartsReviewParts {
  const { selected, onSelect } = picture
  const { active, suspect, crumb, previewCells, onHover, onPin, edit, editable } = parts
  const visual = data !== null && data.layers.length > 0
  const failed = step.id === '06-parts' && step.state === 'failed'
  const waiting = !visual && failed && loading
  const controlsBelow = failed || editable
  const readName = edit?.target ?? suspect?.part ?? active
  const base = baseImage(view.job.steps)
  const { recompose, review } = splitOutputs(step.outputs)
  const same = step.checks.find((c) => c.id === 'recompose')
  const files: { id: string; label: string; note: string; file?: string }[] = [
    ...(recompose ? [{ id: 'result', file: recompose.file, label: '합친 그림', note: '나눈 부위를 원래 순서로 다시 합친 결과입니다.' }] : []),
    ...(base ? [{ id: 'base', file: base.file, label: '기준 그림', note: '부위를 나누기 전에 확정한 픽셀 그림입니다.' }] : [])
  ]
  const choices = [
    ...(visual || waiting ? [
      { id: 'map', label: '부위 색', note: '부위마다 색을 칠했습니다. 마우스를 올리면 그 부위가 밝게 보이고 누르면 고정됩니다. 휠로 확대, 끌어서 이동, 두 번 누르면 처음 크기입니다.' },
      { id: 'plain', label: '원래 색', note: '원래 색으로 봅니다. 마우스를 올리면 그 부위가 밝게 보이고, 휠로 확대하고 끌어서 옮깁니다.' },
      { id: 'layers', label: '겹쳐 보기', note: '부위마다 체크해서 켜고 끕니다. 켠 부위만 뒤에서 앞 순서로 겹쳐 그리므로, 앞 부위를 끄면 뒤 부위가 가려진 곳에 채운 칸이 드러납니다.' },
      ...(visual && same !== undefined && !same.ok ? files : [])
    ] : [
      ...files,
      ...review.filter((r) => !/motion-|misassigned/.test(r.file)).map((r) => ({
        id: r.file, file: r.file,
        label: /joints/i.test(r.file) ? '관절 위치' : /parts-sheet/i.test(r.file) ? '부위 하나씩' : /order\.png/i.test(r.file) ? '겹침 순서' : /stand/i.test(r.file) ? '기본 자세로 돌려 보기' : userMessage(r.label, view.job.steps, view.job.kind),
        note: /stand/i.test(r.file) ? '왼쪽은 원래 그림, 오른쪽은 뼈대의 기본 자세에 맞춰 부위를 돌린 결과입니다.' : '부위를 나눌 때 저장한 확인 그림입니다.'
      }))
    ])
  ]
  const shown: { id: string; label: string; note: string; file?: string } | undefined = choices.find((c) => c.id === selected) ?? choices[0]
  if (shown === undefined) {
    return { views: null, note: null, editBar: null, readPart: null, same: null, picture: (
      <div className="mk-empty">
        <p>아직 결과가 없습니다</p>
        <p className="caption">관절과 부위를 맞춘 그림을 기다립니다.</p>
      </div>
    ) }
  }
  return {
    // Keep the row in place when an older failed attempt falls back to its only picture.
    views: choices.length > 1 || (failed && step.outputs.length > 0) ? <div className="mk-view-tabs">
      {choices.slice(0, VIEW_BUTTONS).map((c) => <Button key={c.id} variant="segment" pressed={shown.id === c.id} disabled={waiting || choices.length === 1} onClick={() => onSelect(c.id)}>{c.label}</Button>)}
      {choices.length > VIEW_BUTTONS && <MoreMenu label="다른 보기" text={choices.indexOf(shown) >= VIEW_BUTTONS ? shown.label : '다른 보기'}
        items={choices.slice(VIEW_BUTTONS).map((c) => ({ label: c.label, checked: shown.id === c.id, onSelect: () => onSelect(c.id) }))} />}
    </div> : null,
    note: shown.note,
    editBar: editable ? <PartEditBar edit={shown.id === 'map' || shown.id === 'plain' ? edit : null} /> : null,
    picture: <section className={controlsBelow ? 'mk-parts-fixed' : undefined} aria-label="검토 그림" aria-busy={loading || undefined}>
      {waiting ? <figure className="mk-figure mk-part-picture" data-editable={editable}>
        <div className="mk-img-stage" data-backdrop={backdrop} />
        <figcaption className="caption">부위 그림을 읽고 있습니다.</figcaption>
      </figure>
        : visual && !shown.file ? <PartLayerView data={data} tint={shown.id === 'map'} active={active} suspect={suspect} crumb={crumb} previewCells={previewCells}
          backdrop={backdrop} onHover={onHover} onPin={onPin} edit={shown.id === 'layers' ? null : edit} editable={editable}
          shownInLayers={shown.id === 'layers'} controlsBelow={controlsBelow} />
        : shown.file && image(shown.file, shown.label, 640, false, undefined, failed ? false : undefined)}
    </section>,
    readPart: visual && readName ? <PartName name={readName} read /> : null,
    same: same ? (
      <p className="mk-same">
        <span>합친 그림 = 기준 그림</span>
        <Badge text={same.ok ? '같음' : '다름'} tier={same.ok ? 'done' : 'attention'} />
        {!same.ok && <span className="caption">{userMessage(same.detail, view.job.steps, view.job.kind)} · 부위를 다시 요청하세요.</span>}
      </p>
    ) : null
  }
}
