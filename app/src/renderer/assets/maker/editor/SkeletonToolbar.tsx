// 뼈대 도구: 뼈 놓기 / 자세 잡기, the tools of each (뼈 · 반대쪽 · 옮길 때, or the pose menu), 무기, 되돌리기/다시,
// and the one line under them saying why a tool is off.
import { useState } from 'react'
import {
  MAX_BONES,
  attachWeapon,
  bonesBelow,
  detachWeapon,
  mirrorBack,
  mirrorChain,
  mirrorName,
  removeBone,
  removeBranch,
  type Bone,
  type Skeleton
} from '../../../../shared/maker/skeleton3d'
import type { WeaponMode } from '../../../../shared/maker/files'
import { Button, Icon } from '../../../ui'
import { partLabel, type EditMode, type JointRef } from '../helpers'
import { NumField } from '../SkeletonFields'
import { round1 } from './edits'
import { PoseMenu, type PoseMenuModel } from './PoseMenu'
import type { SkeletonHistory } from './useSkeletonHistory'

export const PLACE_HINT = '붙일 뼈 위를 눌러 시작점, 한 번 더 눌러 끝점 · 이어서 누르면 다음 뼈 · Esc로 끝'

interface ToolbarProps {
  hist: Pick<SkeletonHistory, 'present' | 'locked' | 'apply' | 'canUndo' | 'canRedo' | 'redo'> & { undo: () => void }
  /** The picked bone; `set` picks another, `focusAfter` also moves the focus to its row (after a delete). */
  pick: { bone: Bone; selected: JointRef; shown: readonly Bone[]; set: (ref: JointRef) => void; focusAfter: (name: string) => void; stopPickingParent: () => void }
  mode: EditMode
  setMode: (mode: EditMode) => void
  placing: { on: boolean; toggle: () => void }
  /** 짝도 같이 (off at the start when the pairs differ, said until pressed) and 아래로 이어진 뼈도 이동. */
  moving: { mirror: boolean; mirrorOffSaid: boolean; toggleMirror: () => void; branch: boolean; toggleBranch: () => void }
  weapon?: WeaponMode
  weaponHint: string | null
  poses: PoseMenuModel
  height: { value: number; show: () => void }
}

export function SkeletonToolbar({ hist, pick, mode, setMode, placing, moving, weapon, weaponHint, poses, height }: ToolbarProps) {
  const { present, locked, apply } = hist
  const { bone, selected } = pick
  /** 반대쪽으로 복사's 뒤로 돌리기 px (the foot's): where the bone's pair says (mirrorBack), until a number is typed for this bone. */
  const [backTyped, setBackTyped] = useState<{ bone: string; px: number } | null>(null)
  const backFrom = mirrorBack(present, bone.name)
  const back = backFrom !== null && backTyped?.bone === bone.name ? backTyped.px : backFrom
  const mirrored = bone.side === 'center' ? null : mirrorChain(present, bone.name, back ?? undefined)
  /** The name 반대쪽으로 복사 gives the copy (a name without near/far gets the side word, mirrorChain). */
  const copyName = mirrorName(bone.name) ?? `${bone.name}_${bone.side === 'near' ? 'far' : 'near'}`
  const below = bonesBelow(pick.shown, bone.name)
  const copyRefusal = ((): string | null => {
    if (locked) return null
    if (mirrored === null) return '가까운 쪽이나 먼 쪽 뼈를 고르면 켜집니다'
    return mirrored.ok ? null : mirrored.problems[0].message
  })()
  const armed = present.bones.find((b) => b.group === 'weapon')
  const weaponEdit = armed === undefined ? attachWeapon(present) : detachWeapon(present)
  const full = present.bones.length >= MAX_BONES
  const showWeapon = armed !== undefined || weapon !== 'item' && present.bones.some((b) => b.group === 'arm')
  const suggestWeapon = showWeapon && armed === undefined && (weapon === 'part' || weapon === undefined && weaponHint !== null)

  /** 삭제 takes the bone with every bone under it; 이 뼈만 빼기 (whole = false) hangs them on the bone above. */
  const remove = (whole: boolean): void => {
    if (bone.parent === null) return
    const done = whole
      ? apply(removeBranch(present, bone.name), below === 0 ? `‘${partLabel(bone.name)}’을 지웠습니다.` : `‘${partLabel(bone.name)}’과 아래 뼈 ${below}개를 지웠습니다.`)
      : apply(removeBone(present, bone.name), `‘${partLabel(bone.name)}’만 뺐습니다. 아래 뼈는 위 뼈에 다시 매달렸습니다.`)
    if (!done) return
    pick.focusAfter(bone.parent)
  }

  /** Where the copy went in `after`: the foot's real 뒤로 when the leg could not turn as far as asked (it barely splays out). */
  const copiedWhere = (after: Skeleton): string => {
    if (back === null) return ' 복사본은 부모 뼈의 짝 끝에 붙였습니다.'
    if (back === 0) return ' 발끝을 뒤로 0px로 두어, 옆에서 보면 원래 다리에 가려집니다.'
    const reached = mirrorBack(after, mirrorName(bone.name) === null ? `${bone.name}_${bone.side}` : bone.name) ?? back
    if (Math.abs(reached - back) > 0.5) return ` 발끝을 ${back}px 뒤로 보내려 했지만, 다리가 옆으로 벌어진 폭이 좁아 ${round1(reached)}px까지만 갔습니다.`
    return ` 뿌리는 같은 자리이고, 다리를 돌려 발끝이 ${back}px 뒤에 있습니다.`
  }

  /** 반대쪽으로 복사: root on the mirror, the leg turned until its foot is `back` px behind; at 0 it hides behind the original from the side. */
  const copyAcross = (): void => {
    if (mirrored === null) return
    const fresh = !present.bones.some((b) => b.name === copyName)
    if (!mirrored.ok || !apply(mirrored, `‘${partLabel(bone.name)}’와 아래 뼈를 반대쪽으로 복사했습니다.${copiedWhere(mirrored.value)}`)) return
    // The hidden copy is the one to move next; else a name without near/far got its side word (bone_1 → bone_1_near).
    if (fresh) pick.set({ bone: copyName, end: 'head' })
    else if (mirrorName(bone.name) === null) pick.set({ ...selected, bone: `${bone.name}_${bone.side}` })
  }

  /** 무기 붙이기 picks the weapon's tip; 무기 떼기 picks the nearest bone above the picked one that stays. Either ends 부모 바꾸기. */
  const toggleWeapon = (): void => {
    pick.stopPickingParent()
    if (armed === undefined) {
      if (apply(weaponEdit, '가까운 쪽 손에 무기를 붙였습니다. 파란 선이 무기입니다.')) pick.set({ bone: 'weapon', end: 'tail' })
      return
    }
    if (!apply(weaponEdit, '무기를 뗐습니다.') || !weaponEdit.ok) return
    const stays = new Set(weaponEdit.value.bones.map((b) => b.name))
    let keep = present.bones.find((b) => b.name === bone.name)
    while (keep !== undefined && !stays.has(keep.name)) keep = present.bones.find((b) => b.name === keep?.parent)
    if (keep !== undefined && keep.name !== bone.name) pick.set({ bone: keep.name, end: 'tail' })
  }

  /** Why the tools are off for this bone, or how 뼈 추가 goes on while it is on. */
  const toolSaid = ((): string => {
    if (locked) return ''
    if (mode === 'build' && placing.on) return PLACE_HINT
    const off: string[] = []
    if (mode === 'build' && full) off.push(`뼈 추가: 뼈는 ${MAX_BONES}개까지입니다`)
    if (mode === 'build' && bone.parent !== null && below === 0) off.push('이 뼈만 빼기: 아래 뼈가 있을 때 씁니다')
    if (mode === 'build' && copyRefusal !== null) off.push(`반대쪽으로 복사: ${copyRefusal}`)
    else if (mode === 'build' && back === null) off.push('복사한 발끝이 뒤로 가는 거리: 다리 중간 뼈를 복사하면 복사본은 윗뼈의 짝에 붙습니다. 뒤로 보내려면 다리 뿌리 뼈를 골라 복사하세요')
    if (mode === 'build' && moving.mirrorOffSaid && !moving.mirror) off.push('짝도 같이: 좌우 짝의 모양이 서로 달라 꺼 두었습니다. 켜면 한쪽을 옮긴 만큼 반대쪽도 움직입니다')
    if (showWeapon && !weaponEdit.ok) off.push(`${armed === undefined ? '무기 붙이기' : '무기 떼기'}: ${weaponEdit.problems[0].message}`)
    return off.join(' · ')
  })()

  return (
    <div role="toolbar" aria-label="뼈대 도구" className={suggestWeapon ? 'mk-tools mk-tools-with-suggestion' : 'mk-tools'}>
      <details className="mk-more mk-advanced-tools">
        <summary>더 보기 · 뼈 추가와 자세 편집</summary>
        <div className="mk-toolbar">
          <div role="group" aria-label="편집 방식" className="mk-segments">
            <Button variant="segment" pressed={mode === 'build'} onClick={() => setMode('build')}>
              뼈 놓기
            </Button>
            <Button variant="segment" pressed={mode === 'pose'} onClick={() => setMode('pose')}>
              자세 잡기
            </Button>
          </div>
          <span aria-hidden="true" className="mk-toolbar-sep" />
          {mode === 'build' ? (
            <>
              {/* Three named groups (2026-11-22): what each set of buttons is about shows before reading them. */}
              <div role="group" aria-label="뼈" className="mk-tool-group">
                <span className="caption" aria-hidden="true">
                  뼈
                </span>
                <Button icon={<Icon name="plus" />} pressed={placing.on} disabled={locked || full} onClick={placing.toggle}>
                  뼈 추가
                </Button>
                <Button icon={<Icon name="trash" />} className="mk-delete" disabled={locked || bone.parent === null} onClick={() => remove(true)}>
                  {below === 0 ? '삭제' : `삭제 (아래 뼈 ${below}개 포함)`}
                </Button>
                <Button disabled={locked || bone.parent === null || below === 0} onClick={() => remove(false)}>
                  이 뼈만 빼기
                </Button>
              </div>
              <div role="group" aria-label="반대쪽" className="mk-tool-group">
                <span className="caption" aria-hidden="true">
                  반대쪽
                </span>
                <Button icon={<Icon name="flip" />} disabled={locked || mirrored === null || !mirrored.ok} onClick={copyAcross}>
                  반대쪽으로 복사
                </Button>
                {/* How far the copy's foot goes back, the leg turned about its root; seen before the press (2026-11-22). */}
                <div className="mk-back">
                  <span className="caption" aria-hidden="true">
                    복사한 발끝이 뒤로 가는 거리
                  </span>
                  <NumField
                    key={`${bone.name}-${backFrom}`}
                    label="복사한 발끝이 뒤로 가는 거리 px"
                    quiet
                    value={back ?? 0}
                    step={1}
                    disabled={locked || back === null}
                    onCommit={(n) => setBackTyped({ bone: bone.name, px: Math.max(0, n) })}
                  />
                  <span className="caption" aria-hidden="true">
                    px
                  </span>
                </div>
              </div>
              <div role="group" aria-label="옮길 때" className="mk-tool-group">
                <span className="caption" aria-hidden="true">
                  옮길 때
                </span>
                <Button pressed={moving.mirror} onClick={moving.toggleMirror}>
                  짝도 같이
                </Button>
                <Button pressed={moving.branch} onClick={moving.toggleBranch}>
                  아래로 이어진 뼈도 이동
                </Button>
              </div>
            </>
          ) : (
            <PoseMenu menu={poses} locked={locked} />
          )}
          {showWeapon && !suggestWeapon && (
            <>
              <span aria-hidden="true" className="mk-toolbar-sep" />
              <Button disabled={locked || !weaponEdit.ok} onClick={toggleWeapon}>
                {armed === undefined ? '무기 붙이기' : '무기 떼기'}
              </Button>
            </>
          )}
        </div>
        <p className="caption mk-lines-1 mk-tool-said" title={toolSaid}>
          {toolSaid}
        </p>
      </details>
      <div className="mk-toolbar-end">
        {suggestWeapon && <Button disabled={locked || !weaponEdit.ok} onClick={toggleWeapon}>무기 붙이기</Button>}
        <Button onClick={height.show}>키 확인 · {height.value}px</Button>
        <Button variant="icon" aria-label="되돌리기" title="되돌리기 (⌘Z)" disabled={!hist.canUndo} onClick={hist.undo}>
          <Icon name="undo" size={18} />
        </Button>
        <Button variant="icon" aria-label="다시 하기" title="다시 하기 (⇧⌘Z)" disabled={!hist.canRedo} onClick={hist.redo}>
          <Icon name="redo" size={18} />
        </Button>
      </div>
      {suggestWeapon && <p className="caption mk-tool-said mk-weapon-suggestion">{weaponEdit.ok
        ? `무기 뼈가 없어 ${weaponHint === null ? '무기가' : `‘${weaponHint}’ 그림이`} 팔 부위에 섞입니다.`
        : weaponEdit.problems[0].message}</p>}
    </div>
  )
}
