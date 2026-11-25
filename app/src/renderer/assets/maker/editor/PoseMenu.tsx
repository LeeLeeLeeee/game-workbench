// 자세 잡기's menu: 자세 모음 and 내 자세 of this body, and 내 자세로 저장.
import { useEffect, useMemo, useState } from 'react'
import { applyPosePreset, applySavedPose, exactPosePreset, matchingPosePreset, posePresetsFor, samePose, type PosePreset, type Skeleton } from '../../../../shared/maker/skeleton3d'
import type { PoseFile } from '../../../../shared/maker/files'
import { errorText } from '../../../input'
import { Button } from '../../../ui'
import type { Apply } from './edits'
import { POSE_SHOWN, said } from './useSkeletonHistory'

const poseShown = (p: { id: PosePreset; label: string }): string => POSE_SHOWN[p.id] ?? p.label

/** The menu's state, kept by the editor so it lasts across 뼈 놓기 and 자세 잡기. */
export function usePoseMenu(gameId: string, present: Skeleton, apply: Apply, setNote: (note: string | null) => void, partWarning: string) {
  /** 내 자세 of this body; the name typed while saving one (null = not saving). */
  const [poses, setPoses] = useState<PoseFile[]>([])
  const [poseLabel, setPoseLabel] = useState<string | null>(null)
  /** The menu value last picked: kept while the pose is still exactly that (조립 자세 and 서 있기 are one pose on a lone root). */
  const [posePick, setPosePick] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    window.wb.makerPoses(gameId).then(
      (list) => {
        if (alive) setPoses(list)
      },
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [gameId])

  const myPoses = useMemo(() => poses.filter((p) => p.body === present.body), [poses, present.body])
  // The menu names the pose only when it is exactly a 내 자세 or a preset, so picking that name again always re-applies
  // it; a pose near a preset (presetNow, what the 01 prompt calls it) shows as 직접 바꾼 자세 near that preset.
  const savedNow = useMemo(
    () =>
      myPoses.find((p) => {
        const r = applySavedPose(present, p.body, p.pose)
        return r.ok && samePose(r.value.pose, present.pose)
      }),
    [myPoses, present]
  )
  const exactPreset = useMemo(() => exactPosePreset(present), [present])
  const presetNow = useMemo(() => matchingPosePreset(present), [present])
  const nearCard = posePresetsFor(present.body).find((p) => p.id === presetNow)
  const nearLabel = nearCard === undefined ? undefined : poseShown(nearCard)
  const pickStill = useMemo(() => {
    const [kind, id] = (posePick ?? '').split(':')
    if (kind !== 'preset') return false
    const card = posePresetsFor(present.body).find((p) => p.id === id)
    const r = card === undefined ? null : applyPosePreset(present, card.id)
    return r !== null && r.ok && samePose(r.value.pose, present.pose)
  }, [posePick, present])
  const value =
    savedNow !== undefined ? `saved:${savedNow.name}` : pickStill && posePick !== null ? posePick : exactPreset !== null ? `preset:${exactPreset}` : ''

  /** 자세 모음 or 내 자세 from the menu: `preset:<id>` or `saved:<name>`. */
  const pick = (picked: string): void => {
    setPosePick(picked)
    const [kind, id] = picked.split(':')
    if (kind === 'preset') {
      const card = posePresetsFor(present.body).find((p) => p.id === id)
      if (card === undefined) return
      const done =
        card.id === 'assembly'
          ? '팔다리 벌린 자세로 바꿨습니다. 옆에서 볼 때 팔꿈치와 무릎 아래가 몸통과 겹치지 않습니다.'
          : card.id === 'rest'
            ? `돌림 없이 서 있는 자세로 바꿨습니다.${partWarning}`
            : `‘${poseShown(card)}’ 자세로 바꿨습니다.${partWarning}`
      apply(applyPosePreset(present, card.id), done)
      return
    }
    const mine = myPoses.find((p) => p.name === id)
    if (mine !== undefined) apply(applySavedPose(present, mine.body, mine.pose), `내 자세 ‘${mine.label}’을 썼습니다.${partWarning}`)
  }

  const save = async (): Promise<void> => {
    const label = (poseLabel ?? '').trim()
    try {
      const result = await window.wb.makerSavePose(gameId, { label, body: present.body, pose: present.pose })
      if (!result.ok) {
        setNote(said(result))
        return
      }
      setPoses(await window.wb.makerPoses(gameId))
      setPoseLabel(null)
      setNote(`내 자세에 ‘${label}’로 저장했습니다. 같은 종류 뼈대의 자세 메뉴에 보입니다.`)
    } catch (e) {
      setNote(errorText(e))
    }
  }

  return { present, myPoses, value, nearLabel, presetNow, label: poseLabel, setLabel: setPoseLabel, pick, save }
}

export type PoseMenuModel = ReturnType<typeof usePoseMenu>

export function PoseMenu({ menu, locked }: { menu: PoseMenuModel; locked: boolean }) {
  const { present, myPoses, value, nearLabel, label } = menu
  return (
    <>
      <select aria-label="자세 고르기" className="input mk-pose-pick" disabled={locked} value={value} onChange={(e) => menu.pick(e.target.value)}>
        {value === '' && <option value="">{nearLabel === undefined ? '직접 바꾼 자세' : `직접 바꾼 자세 (${nearLabel}에 가까움)`}</option>}
        <optgroup label="자세 모음">
          {posePresetsFor(present.body).map((p) => (
            <option key={p.id} value={`preset:${p.id}`}>
              {poseShown(p)}
            </option>
          ))}
        </optgroup>
        {myPoses.length > 0 && (
          <optgroup label="내 자세">
            {myPoses.map((p) => (
              <option key={p.name} value={`saved:${p.name}`}>
                {p.label}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {label === null ? (
        <Button disabled={locked} onClick={() => menu.setLabel('')}>
          내 자세로 저장
        </Button>
      ) : (
        <form
          className="mk-pose-save"
          onSubmit={(e) => {
            e.preventDefault()
            void menu.save()
          }}
        >
          <input aria-label="자세 이름" className="input" value={label} maxLength={40} placeholder="자세 이름" autoFocus onChange={(e) => menu.setLabel(e.target.value)} />
          <Button type="submit" disabled={label.trim() === ''}>
            저장
          </Button>
          <Button onClick={() => menu.setLabel(null)}>취소</Button>
        </form>
      )}
    </>
  )
}
