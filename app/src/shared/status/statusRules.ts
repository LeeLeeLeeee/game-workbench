import { STATUS_END_MS, STATUS_SLOW, STATUS_STOP_LIMIT, type SkillStatus, type StatusMove } from './status'

// How a status runs on one body, a millisecond at a time. status.gd has the same numbers and order.

export interface BodyStatus {
  look: SkillStatus
  /** When this kind of status began. A new hit of the same kind keeps it. */
  at: number
  until: number
  /** Since when a status has been on without a gap: the second of its damage counts from here. */
  since: number
  /** Over, or its body died. The pieces fly apart until it is gone. */
  endedAt?: number
  /** How the body moves now, with the limit of a boss and the hero. */
  move: StatusMove
  /** What a slowed clock has saved up, in %. */
  pace: number
}
/** Kept beside the status, because it counts on after one ends. */
export interface StopLimit { until: number; restUntil: number }
export interface StatusBody {
  status?: BodyStatus
  /** Only a boss and the hero have one. */
  stopLimit?: StopLimit
}

export const statusOn = (body: StatusBody): BodyStatus | undefined => body.status?.endedAt === undefined ? body.status : undefined

function limited(body: StatusBody, move: StatusMove, time: number): StatusMove {
  const limit = body.stopLimit
  if (!limit || move !== 'stop') return move
  if (time < limit.restUntil && time >= limit.until) return 'slow'
  if (time >= limit.until) {
    limit.until = time + STATUS_STOP_LIMIT.stopMs
    limit.restUntil = limit.until + STATUS_STOP_LIMIT.restMs
  }
  return 'stop'
}

/** A stop that ended before its limit starts the rest from now. */
function freed(body: StatusBody, time: number): void {
  const limit = body.stopLimit
  if (!limit || time >= limit.until) return
  limit.until = time
  limit.restUntil = time + STATUS_STOP_LIMIT.restMs
}

export function putStatus(body: StatusBody, look: SkillStatus, time: number): BodyStatus {
  const old = statusOn(body)
  if (old?.move === 'stop' && look.move !== 'stop') freed(body, time)
  const same = old?.look.kind === look.kind && old.look.effect?.id === look.effect?.id
  body.status = { look, at: same ? old.at : time, until: time + look.ms, since: old?.since ?? time,
    move: limited(body, look.move, time), pace: old?.pace ?? 0 }
  return body.status
}

export function endStatus(body: StatusBody, time: number): void {
  const status = statusOn(body)
  if (!status) return
  if (status.move === 'stop') freed(body, time)
  status.endedAt = time
}

/** One millisecond. Returns the damage of a full second and whether the status ends now; the caller takes the damage first. */
export function stepStatus(body: StatusBody, time: number): { damage: number; ends: boolean } {
  const { status } = body
  if (status?.endedAt !== undefined && time >= status.endedAt + STATUS_END_MS) delete body.status
  if (!status || status.endedAt !== undefined || time > status.until) return { damage: 0, ends: false }
  const on = time - status.since
  if (status.move === 'stop' && body.stopLimit && time >= body.stopLimit.until) status.move = 'slow'
  return { damage: on > 0 && on % 1000 === 0 ? status.look.damagePerSecond : 0, ends: time === status.until }
}

/** Whether a clock of this pace goes on in this millisecond. `held` keeps what a slowed one has saved up. */
export function paced(held: { move: StatusMove; pace: number } | undefined): boolean {
  if (!held || held.move === 'keep') return true
  if (held.move === 'stop') return false
  held.pace += STATUS_SLOW
  if (held.pace < 100) return false
  held.pace -= 100
  return true
}
