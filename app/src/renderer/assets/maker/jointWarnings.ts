import type { StepCheck } from '../../../shared/maker/files'
import type { SideSkeleton } from '../../../shared/maker/projection'
import { automaticChecks, checkDetail, checkLabel, JOINT_LOCATION_CHECKS } from './helpers'

export interface JointWarning {
  id: string
  label: string
  detail: string
  findings: { keys: string[]; evidence: string }[]
}

/** 05's check payloads retain the detail text, including the parts or joints named after the colon. */
export function jointWarnings(checks: readonly StepCheck[], skeleton: SideSkeleton): JointWarning[] {
  const bones = new Set(skeleton.bones.map((bone) => bone.name))
  const parts = new Map(skeleton.slots.map((slot) => [slot.part, slot.bone]))
  return automaticChecks(checks).warnings.map((check) => {
    const detail = checkDetail(check)
    const start = check.detail.indexOf(': ')
    const findings = start < 0 || !JOINT_LOCATION_CHECKS.has(check.id) ? [] :
      check.detail.slice(start + 2).split(/,(?![^()]*\))/).flatMap((entry) => {
        const keys = (entry.match(/[a-z][a-z0-9_.-]*/gi) ?? []).flatMap((name) => {
          if (check.id === 'sides') return parts.get(name) ?? []
          if (check.id === 'offPicture' && Object.hasOwn(skeleton.ik, name)) return name + '.end'
          if (bones.has(name) || (name.endsWith('.tip') && bones.has(name.slice(0, -4)))) return name
          return []
        })
        return keys.length ? [{ keys, evidence: checkDetail({ ...check, detail: entry.trim() }) }] : []
      })
    return { id: check.id, label: checkLabel(check.id), detail, findings }
  })
}
