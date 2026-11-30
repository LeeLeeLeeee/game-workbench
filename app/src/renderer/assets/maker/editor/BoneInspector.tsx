// 선택한 뼈: the picked bone's parent, thickness and joints (뼈 놓기), or its turn (자세 잡기).
import { useMemo } from 'react'
import {
  BONE_GROUPS,
  BONE_SIDES,
  matchSegment,
  mirrorName,
  moveJoint,
  sameSegment,
  setBoneMeta,
  renameBone,
  type Bone,
  type BoneGroup,
  type BoneMeta,
  type BoneSide,
  type Skeleton
} from '../../../../shared/maker/skeleton3d'
import type { Result } from '../../../../shared/maker/result'
import { IDENTITY, eulerDegFromQuat, length, quatFromEulerDeg, sub, type Vec3 } from '../../../../shared/maker/vec3'
import { Button } from '../../../ui'
import { partLabel, type EditMode, type JointRef } from '../helpers'
import { parentChoices } from '../parentDrop'
import { NameField, NumField } from '../SkeletonFields'
import { named, round1, turned, type Apply } from './edits'

const GROUP_LABELS: Record<BoneGroup, string> = {
  head: '머리',
  neck: '목',
  torso: '몸통',
  arm: '팔',
  leg: '다리',
  foot: '발',
  tail: '꼬리',
  weapon: '무기',
  other: '기타'
}
const SIDE_LABELS: Record<BoneSide, string> = { near: '가까운 쪽', center: '가운데', far: '먼 쪽' }
const AXES = ['앞 x', '위 y', '몸의 좌우 z']
/** architecture §3-5: plain axes, because which one twists depends on where the bone points. */
const TURNS = ['x 축', 'y 축', 'z 축']

type MatchWhat = { radius: true } | { y: JointRef['end'] } | { z: JointRef['end'] }

interface InspectorProps {
  /** The kept skeleton (edits start from it) and the one shown (a draft while dragging); the picked bone and joint in it. */
  sk: { present: Skeleton; shown: Skeleton; bone: Bone; selected: JointRef }
  flags: { mode: EditMode; locked: boolean; parts: boolean; hidden: boolean; symmetric: boolean; branch: boolean; pickingParent: boolean }
  act: {
    apply: Apply
    pick: (ref: JointRef) => void
    reparent: (name: string, parent: string) => boolean
    setPickingParent: (on: boolean) => void
  }
}

export function BoneInspector({ sk, flags, act }: InspectorProps) {
  const { present, shown, bone, selected } = sk
  const { mode, locked, parts, symmetric, branch } = flags
  const { apply } = act
  const parent = shown.bones.find((b) => b.name === bone.parent)
  const joint: Vec3 = selected.end === 'head' ? bone.head : bone.tail
  const turn = eulerDegFromQuat(shown.pose[bone.name] ?? IDENTITY)
  const twin = mirrorName(bone.name)
  const hasTwin = twin !== null && shown.bones.some((b) => b.name === twin)
  /** 아래 뼈도 같이 moves one limb on its own (a copied far leg set back from the near one): its twin does not follow. */
  const moveTwin = symmetric && !branch
  /** 같은 마디: every leg's upper bone for an upper bone, both sides (sameSegment). */
  const segment = useMemo(() => sameSegment(shown.bones, bone.name), [shown.bones, bone.name])
  const joined = shown.bones.filter((b) => b.partOf === bone.name).map((b) => b.name)
  const partTargets = shown.bones.filter((b) => b.partOf === null && b.name !== bone.name)
  /** 조각, what it means and what joins this one. */
  const partNote = `부위: 그림을 잘라 따로 움직이는 단위입니다.${joined.length > 0 ? ` 이 부위에 함께 들어가는 뼈: ${joined.map(partLabel).join(', ')}.` : ''}`
  /** Its pair on the other side (by the near/far word in the name), and whether 대칭 편집 moves it too. */
  const pairNote = ((): string => {
    if (!symmetric) return ''
    return branch ? ' · ‘아래 뼈도 같이’가 켜져 있어 짝은 따라오지 않습니다' : ' · ‘짝도 같이’가 켜져 함께 움직입니다'
  })()
  const twinNote =
    twin !== null && hasTwin ? `짝(반대쪽 같은 뼈): ${partLabel(twin)}${pairNote}` : '짝(반대쪽 같은 뼈) 없음 · 반대쪽으로 복사하면 생깁니다'

  const matchedWhat = (what: MatchWhat): string => {
    if ('radius' in what) return `굵기를 ${round1(bone.radius * 2)}px`
    const end = 'y' in what ? what.y : what.z
    const at = end === 'head' ? bone.head : bone.tail
    const place = end === 'head' ? '시작' : '끝'
    return 'y' in what ? `${place} 높이를 ${round1(at[1])}px` : `${place}의 옆 거리를 ${round1(Math.abs(at[2]))}px(먼 쪽은 반대 방향)`
  }
  const matchAll = (what: MatchWhat): void => {
    apply(matchSegment(present, bone.name, what), `같은 자리 뼈 ${segment.length}개의 ${matchedWhat(what)}로 맞췄습니다.`)
  }
  /** 살 두께 and 조각: the twin gets the same (its own side's bone to join) under 대칭 편집. */
  const metaBoth = (meta: (name: string) => BoneMeta): Result<Skeleton> => {
    const r = setBoneMeta(present, bone.name, meta(bone.name))
    return r.ok && symmetric && twin !== null && hasTwin ? setBoneMeta(r.value, twin, meta(twin)) : r
  }
  const joinPart = (target: string | null): Result<Skeleton> =>
    metaBoth((name) => {
      if (target === null || name === bone.name) return { partOf: target }
      const other = mirrorName(target)
      return { partOf: other !== null && present.bones.some((b) => b.name === other) ? other : target }
    })
  const rename = (name: string): void => {
    if (apply(renameBone(present, bone.name, name))) act.pick({ ...selected, bone: name })
  }

  return (
    <fieldset className="mk-fieldset mk-inspect mk-tab-panel" disabled={locked} aria-labelledby="mk-insp-h" hidden={flags.hidden}>
      <div className="mk-section-head">
        <h2 id="mk-insp-h" className="eyebrow">
          선택한 뼈
        </h2>
        <span className="caption">
          길이 <span className="mono">{round1(length(sub(bone.tail, bone.head)))}px</span>
        </span>
      </div>
      {mode === 'build' ? (
        <>
          <div className="mk-num">
            <span className="caption">부모</span>
            <div className="mk-parent">
              {parent === undefined ? (
                <span title="없음 · 맨 위 뼈(다른 뼈가 모두 여기에 매달립니다)">없음 · 맨 위 뼈(다른 뼈가 모두 여기에 매달립니다)</span>
              ) : (
                <select aria-label="부모" className="input" value={parent.name} onChange={(e) => act.reparent(bone.name, e.target.value)}>
                  {parentChoices(present.bones, bone.name).map((c) => (
                    <option key={c.name} value={c.name} disabled={c.mark !== null}>
                      {`${'  '.repeat(Math.min(c.depth, 8))}${named(c.name)}${c.mark === null ? '' : ` · ${c.mark}`}`}
                    </option>
                  ))}
                </select>
              )}
              <Button pressed={flags.pickingParent} disabled={parent === undefined} onClick={() => act.setPickingParent(!flags.pickingParent)}>
                {flags.pickingParent ? '취소' : '화면에서 고르기'}
              </Button>
            </div>
          </div>
          {/* 굵기 is shown whole (both sides of the bone); spec.json keeps half of it (radius), as before. */}
          <div className="mk-row2">
            <NumField
              key={`${bone.name}-radius`}
              label="굵기 px"
              value={round1(bone.radius * 2)}
              step={1}
              onCommit={(n) => apply(metaBoth(() => ({ radius: Math.max(0, n) / 2 })))}
            />
          </div>
          {segment.length > 0 && (
            <div className="mk-match">
              <Button onClick={() => matchAll({ radius: true })}>
                같은 자리 뼈 {segment.length}개의 굵기도 맞추기
              </Button>
            </div>
          )}
          <p className="caption">굵기: 그림 AI에 보내는 그림에서 이 뼈 둘레의 몸 굵기입니다.</p>
          {/* Fixed height (mk-lines-1): picking another bone changes the words, never where the rows below sit. */}
          <p className="caption mk-lines-1" title={twinNote}>
            {twinNote}
          </p>
          <fieldset className="mk-plain">
            <legend className="caption">관절 위치 (px · 바닥 가운데가 0)</legend>
            <div role="group" aria-label="고칠 관절" className="mk-segments">
              <Button variant="segment" pressed={selected.end === 'head'} onClick={() => act.pick({ bone: bone.name, end: 'head' })}>
                뼈 시작
              </Button>
              <Button variant="segment" pressed={selected.end === 'tail'} onClick={() => act.pick({ bone: bone.name, end: 'tail' })}>
                뼈 끝
              </Button>
            </div>
            <div className="mk-row3">
              {AXES.map((axis, i) => (
                <NumField
                  key={`${bone.name}-${selected.end}-${i}`}
                  label={axis}
                  value={joint[i]}
                  step={1}
                  onCommit={(n) => {
                    const to: Vec3 = [joint[0], joint[1], joint[2]]
                    to[i] = n
                    apply(moveJoint(present, bone.name, selected.end, to, moveTwin, branch), null, `${bone.name}:${selected.end}`)
                  }}
                />
              ))}
            </div>
            {segment.length > 0 && (
              <>
                <div className="mk-match">
                  <Button onClick={() => matchAll({ y: selected.end })}>
                    같은 자리 뼈 {segment.length}개의 {selected.end === 'head' ? '시작' : '끝'} 높이도 맞추기
                  </Button>
                  <Button onClick={() => matchAll({ z: selected.end })}>
                    같은 자리 뼈 {segment.length}개의 {selected.end === 'head' ? '시작' : '끝'} 좌우 위치도 맞추기
                  </Button>
                </div>
                <p className="caption">다른 팔다리에서 같은 순서에 있는 뼈를 맞춥니다.</p>
              </>
            )}
            <p className="caption mk-lines-2">
              {branch
                ? '이 관절과 아래로 이어진 뼈를 함께 옮깁니다.'
                : '이 관절만 옮깁니다. 여기에 붙은 뼈 끝은 같이 움직이고 나머지 뼈는 그대로입니다.'}
            </p>
          </fieldset>
          {/* Changed now and then (2026-11-22): folded, so 굵기 and 관절 위치 show without scrolling. */}
          <details className="mk-more">
            <summary>더 보기 · 이름 · 몸 부분 · 어느 쪽{parts && ' · 부위'}</summary>
            <NameField key={bone.name} value={bone.name} onCommit={rename} />
            <div className="mk-row2">
              <div className="mk-num">
                <label htmlFor="mk-bone-group">몸 부분</label>
                <select
                  id="mk-bone-group"
                  className="input"
                  value={bone.group}
                  onChange={(e) => apply(setBoneMeta(present, bone.name, { group: e.target.value as BoneGroup }))}
                >
                  {BONE_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {GROUP_LABELS[g]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mk-num">
                <label htmlFor="mk-bone-side">어느 쪽</label>
                <select
                  id="mk-bone-side"
                  className="input"
                  value={bone.side}
                  onChange={(e) => apply(setBoneMeta(present, bone.name, { side: e.target.value as BoneSide }))}
                >
                  {BONE_SIDES.map((s) => (
                    <option key={s} value={s}>
                      {SIDE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="mk-check">
              <input
                type="checkbox"
                checked={bone.connected}
                disabled={parent === undefined}
                onChange={(e) => apply(setBoneMeta(present, bone.name, { connected: e.target.checked }))}
              />
              부모 뼈 끝에서 시작
            </label>
            {parts && (
              <>
                <div className="mk-num">
                  <label htmlFor="mk-bone-part">부위</label>
                  <select
                    id="mk-bone-part"
                    className="input"
                    value={bone.partOf ?? ''}
                    disabled={joined.length > 0}
                    onChange={(e) => apply(joinPart(e.target.value === '' ? null : e.target.value))}
                  >
                    <option value="">따로 자름</option>
                    {partTargets.map((b) => (
                      <option key={b.name} value={b.name}>
                        {partLabel(b.name)} 부위에 포함
                      </option>
                    ))}
                  </select>
                </div>
                <p className="caption mk-lines-2" title={partNote}>
                  {partNote}
                </p>
              </>
            )}
          </details>
        </>
      ) : (
        <>
          <p className="mono">{bone.name}</p>
          <fieldset className="mk-plain">
            <legend className="caption">돌림 (도 · 시작 관절을 중심으로)</legend>
            <div className="mk-row3">
              {TURNS.map((axis, i) => (
                <NumField
                  key={`${bone.name}-${i}`}
                  label={axis}
                  value={round1(turn[i])}
                  step={5}
                  onCommit={(n) => {
                    const degrees: Vec3 = [turn[0], turn[1], turn[2]]
                    degrees[i] = n
                    apply(turned(present, bone.name, quatFromEulerDeg(degrees)), null, `${bone.name}:turn`)
                  }}
                />
              ))}
            </div>
            <p className="caption">길이는 그대로이고 아래 뼈가 같이 돕니다. 그림 AI는 이 자세로 그립니다.{parts && ' 부위도 이 자세에서 나눕니다.'} 옆에서 본 그림에서 돌리려면 z 축을 바꿉니다.</p>
          </fieldset>
          <Button disabled={shown.pose[bone.name] === undefined} onClick={() => apply(turned(present, bone.name, null))}>
            이 뼈 돌림 없애기
          </Button>
        </>
      )}
    </fieldset>
  )
}
