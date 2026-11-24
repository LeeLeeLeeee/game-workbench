import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyDecisions, parseDecisions, parseManifest, parseStatus, type FixEdits, type CharacterSpecFile } from '../../src/shared/maker/files'
import { confirmGate, mergeJob, requestFix } from '../../src/shared/maker/job'
import { addedJoint, applyBoneOps, applyJointMoves, fittedPivots, fixProblem, handleBone, joinTarget, jointBoneOps, jointHandles, jointKeys, jointLines, newJointName, pixelAt, pixelPoint, readJointFit, readRigParts, removableBone, stageScale, strokeCells } from '../../src/shared/maker/review'
import type { SideSkeleton } from '../../src/shared/maker/projection'
import { sideOf } from '../../src/shared/maker/spec'
import { currentStage, makerStages, stageTask } from '../../src/shared/maker/stages'
import type { StepId } from '../../src/shared/maker/steps'
import { newManifest, newStatus } from './fixtures/maker/v3'

const NOW = '2026-11-05T09:00:00.000Z'
const spec: CharacterSpecFile = JSON.parse(readFileSync(join(__dirname, 'fixtures/maker/goblin_sword/spec.json'), 'utf8'))
const sk = sideOf(spec)
const empty = emptyDecisions(spec.char)

describe('separate joint and part steps', () => {
  it('parses six-step files and maps each manifest step once', () => {
    expect(parseManifest(newManifest()).ok).toBe(true)
    expect(parseStatus(newStatus()).ok).toBe(true)
    const job = mergeJob(newManifest(), newStatus(), empty, NOW)
    const stages = makerStages(job, NOW)
    expect(stages.map((s) => [s.label, s.steps])).toEqual([
      ['디자인', ['01-design']], ['픽셀 그림', ['02-pixel', '03-clean', '04-touch']],
      ['관절', ['05-joints']], ['부위', ['06-parts']], ['완성', []]
    ])
    expect(currentStage(stages)).toMatchObject({ id: 'joints', state: 'review' })
    expect(mergeJob(newManifest(), { ...newStatus(), steps: {} }, empty, NOW).broken).toContain('단계가 빠졌습니다')
    expect(newManifest().steps.every((s) => s.outDir === s.id)).toBe(true)
  })

  it('rejects empty, duplicate, reordered, incomplete and mixed manifest steps, and the old 05-split with its own words', () => {
    const manifest = newManifest()
    for (const steps of [[], [...manifest.steps, manifest.steps[0]], [...manifest.steps].reverse(), manifest.steps.slice(0, 3), manifest.steps.slice(0, 5)]) {
      expect(parseManifest({ ...manifest, steps }).ok).toBe(false)
    }
    // A character without parts stops after 04.
    expect(parseManifest({ ...manifest, steps: manifest.steps.slice(0, 4) }).ok).toBe(true)
    expect(parseManifest({ ...manifest, steps: [...manifest.steps.slice(0, 4), { ...manifest.steps[4], id: '05-split' }, manifest.steps[5]] })).toEqual({
      ok: false, problems: [{ field: 'steps', message: '예전 방식으로 만든 요청이라 이어서 할 수 없습니다.' }]
    })
    const saved: unknown = JSON.parse(readFileSync(join(__dirname, 'fixtures/maker/goblin_sword/requests/manifest.json'), 'utf8'))
    expect(parseManifest(saved)).toEqual({ ok: true, value: manifest })
  })

  it.each<[StepId, FixEdits]>([
    ['05-joints', { joints: { head: [24, 12] } }],
    ['06-parts', { cells: [[24, 12]], part: 'head' }]
  ])('saves %s fixes append-only and gives the agent the turn', (step, edits) => {
    const status = newStatus(step)
    const before = structuredClone(status)
    const job = mergeJob(newManifest(), status, empty, NOW)
    const fixed = requestFix(job, step, structuredClone(edits), '  눈 아래  ', NOW)
    expect(fixed.ok).toBe(true)
    if (!fixed.ok) return
    expect(fixed.value.decisions).toEqual([{ id: 'd1', step, kind: 'fix', edits, reason: '눈 아래', choice: null, at: NOW }])
    expect(parseDecisions(fixed.value).ok).toBe(true)
    expect(status).toEqual(before)
    const waiting = mergeJob(newManifest(), status, fixed.value, NOW)
    expect(currentStage(makerStages(waiting, NOW)).state).toBe('agent_turn')
    expect(stageTask(currentStage(makerStages(waiting, NOW)))).toContain('수정 요청을 저장했습니다')
    expect(confirmGate(waiting, step, NOW).ok).toBe(false)
  })

  it('keeps invalidated parts pending until joints are confirmed and parts are rebuilt', () => {
    const status = newStatus('06-parts')
    status.steps['05-joints'] = { ...status.steps['05-joints'], state: 'pending', attempt: 2, handled: ['d1'] }
    status.steps['06-parts'] = { ...status.steps['06-parts'], state: 'pending', attempt: 2, outputs: [] }
    const decisions = { ...empty, decisions: [{ id: 'd1', step: '05-joints' as const, kind: 'fix' as const, edits: { joints: { head: [1, 2] as [number, number] } }, reason: null, choice: null, at: NOW }] }
    for (const state of ['pending', 'running', 'needs_review'] as const) {
      status.steps['05-joints'].state = state
      const job = mergeJob(newManifest(), status, decisions, NOW)
      expect(job.broken).toBeNull()
      expect(confirmGate(job, '06-parts', NOW).ok).toBe(false)
      expect(job.steps.find((s) => s.id === '06-parts')?.state).toBe('pending')
      expect(currentStage(makerStages(job, NOW)).id).toBe('joints')
    }
    status.steps['05-joints'].state = 'done'
    const recutting = mergeJob(newManifest(), status, decisions, NOW)
    expect(currentStage(makerStages(recutting, NOW))).toMatchObject({ id: 'parts', state: 'agent_turn' })
    expect(confirmGate(recutting, '06-parts', NOW).ok).toBe(false)
    status.steps['06-parts'].state = 'needs_review'
    const rebuilt = mergeJob(newManifest(), status, decisions, NOW)
    expect(confirmGate(rebuilt, '06-parts', NOW).ok).toBe(true)
    status.steps['06-parts'].state = 'done'
    expect(currentStage(makerStages(mergeJob(newManifest(), status, decisions, NOW), NOW)).id).toBe('complete')
    status.steps['05-joints'].state = 'pending'
    expect(mergeJob(newManifest(), status, decisions, NOW).broken).toContain('먼저 진행')
  })

  it('rejects malformed, empty and cross-step fixes and allows an omitted reason', () => {
    const decision = { id: 'd1', step: '05-joints', kind: 'fix', reason: null, choice: null, at: NOW }
    for (const edits of [{ joints: {} }, { joints: { head: [1.5, 2] } }, { joints: { head: [1, 2] }, cells: [[1, 2]], part: 'head' }, { cells: [[1, 2]], part: 'head' }, null]) {
      expect(parseDecisions({ ...empty, decisions: [{ ...decision, edits }] }).ok).toBe(false)
    }
    for (const edits of [{ cells: [], part: 'head' }, { cells: [[1, 2]], part: '' }, { cells: [[1, 2]], part: 'head', extra: true }, { joints: { head: [1, 2] } }]) {
      expect(parseDecisions({ ...empty, decisions: [{ ...decision, step: '06-parts', edits }] }).ok).toBe(false)
    }
    expect(parseDecisions({ ...empty, decisions: [{ ...decision, step: '04-touch', edits: { joints: { head: [1, 2] } } }] }).ok).toBe(false)
    const job = mergeJob(newManifest(), newStatus(), empty, NOW)
    const result = requestFix(job, '05-joints', { joints: { head: [1, 2] } }, '', NOW)
    expect(result.ok && result.value.decisions[0].reason).toBeNull()
    expect(requestFix(job, '05-joints', { joints: { head: [1, 2] } }, '가'.repeat(2000), NOW).ok).toBe(true)
  })
})

describe('joint overlay and cell brush', () => {
  it('reads fit points and rig parts defensively', () => {
    expect(readJointFit({ pivots: { head: [2, 3] } })).toEqual({ pivots: { head: [2, 3] }, ends: {}, tips: {} })
    expect(readJointFit({ pivots: { head: [1.8, 3.2] }, ends: { arm_far: [2.9, 4.9] }, tips: { head: [3.4, 5.1] } })).toEqual({
      pivots: { head: [1, 3] }, ends: { arm_far: [2, 4] }, tips: { head: [3, 5] }
    })
    for (const value of [null, [], { pivots: { head: [NaN, 3] } }, { pivots: { head: ['1', 3] } }, { ends: [] }]) expect(readJointFit(value)).toBeNull()
    expect(readRigParts({ slots: [{ part: 'head' }, { part: null }, { part: 'head' }, { part: 'torso' }] })).toEqual(['head', 'torso'])
    expect(readRigParts({ slots: [{ part: 1 }] })).toBeNull()
  })

  it('moves linked feet, weapon wrists, IK ends and leaf tips without leaving old line ends behind', () => {
    const fit = { pivots: {}, ends: {}, tips: {} }
    for (const [key, linked, line] of [
      ['foot_far', 'leg_far', 'leg_far_lo'], ['foot_near', 'leg_near', 'leg_near_lo'], ['weapon', 'arm_near', 'arm_near_lo']
    ]) {
      const next = applyJointMoves(sk, fit, { [key]: [20, 30] })
      expect(next.pivots[key]).toEqual([20, 30])
      expect(next.ends[linked]).toEqual([20, 30])
      expect(jointLines(sk, next, fittedPivots(sk, next)).find((b) => b.name === line)?.to).toEqual([20, 30])
      expect(applyJointMoves(sk, fit, { [`${linked}.end`]: [22, 31] }).pivots[key]).toEqual([22, 31])
    }
    const next = applyJointMoves(sk, fit, { 'arm_far.end': [15, 20], 'weapon.tip': [30, 18], 'head.tip': [40, 10], arm_far_up: [20, 22] })
    expect(next.ends.arm_far).toEqual([15, 20])
    expect(next.pivots.shoulder_far).toEqual([20, 22])
    expect(next.pivots.arm_far_up).toEqual([20, 22])
    const lines = jointLines(sk, next, fittedPivots(sk, next))
    expect(lines.find((b) => b.name === 'arm_far_lo')?.to).toEqual([15, 20])
    expect(lines.find((b) => b.name === 'weapon')?.to).toEqual([30, 18])
    expect(lines.find((b) => b.name === 'head')?.to).toEqual([40, 10])
  })

  it('exposes all independent joints and tips while merging coincident girdles and wrist/ankle aliases', () => {
    const handles = jointHandles(sk, { pivots: {}, ends: {}, tips: {} })
    const keys = handles.map((h) => h.key)
    const aliases = ['shoulder_far', 'shoulder_near', 'hip_far', 'hip_near', 'arm_near.end', 'leg_far.end', 'leg_near.end']
    expect(keys).toEqual(jointKeys(sk).filter((key) => !aliases.includes(key)))
    expect(keys).toEqual(expect.arrayContaining(['arm_far.end', 'head.tip', 'weapon.tip', 'foot_far.tip', 'foot_near.tip']))
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('fits the actual 340px stage and maps every pixel center and the bottom row', () => {
    for (const [w, h] of [[84, 72], [84, 86], [84, 87], [720, 800]]) {
      const scale = stageScale(w, h)
      expect(h * scale).toBeLessThanOrEqual(340)
      expect(w * scale).toBeLessThanOrEqual(640)
      const narrow = stageScale(w, h, [288, 300])
      expect(h * narrow).toBeLessThanOrEqual(300)
      expect(w * narrow).toBeLessThanOrEqual(288)
    }
    const rect = { left: 10, top: 20, width: 336, height: 288 }
    for (let y = 0; y < 72; y++) for (let x = 0; x < 84; x++) {
      expect(pixelAt(10 + (x + 0.5) * 4, 20 + (y + 0.5) * 4, rect, [84, 72])).toEqual([x, y])
    }
    expect(pixelAt(346, 308, rect, [84, 72])).toEqual([83, 71])
  })

  it('uses fitted pivots for bone lines and snaps dragged positions to bounded logical pixels', () => {
    const fit = { pivots: { head: [20, 12] as [number, number] }, ends: {}, tips: {} }
    const pivots = fittedPivots(sk, fit, { head: [21, 13] })
    expect(jointLines(sk, fit, pivots).find((l) => l.name === 'head')?.from).toEqual([21, 13])
    expect(pixelPoint(2.6, 3.1, [10, 8])).toEqual([3, 3])
    expect(pixelPoint(-3, 99, [10, 8])).toEqual([0, 7])
  })

  it('fills gaps in quick brush strokes in either direction', () => {
    expect(strokeCells([1, 1], [4, 1])).toEqual([[1, 1], [2, 1], [3, 1], [4, 1]])
    expect(strokeCells([3, 3], [1, 1])).toEqual([[3, 3], [2, 2], [1, 1]])
    expect(strokeCells([2, 2], [2, 2])).toEqual([[2, 2]])
  })

  it('validates names and canvas bounds before appending a decision', () => {
    expect(fixProblem({ joints: { wrong: [1, 2] } }, [8, 8], ['head'], [])).not.toBeNull()
    expect(fixProblem({ joints: { head: [8, 2] } }, [8, 8], ['head'], [])).not.toBeNull()
    expect(fixProblem({ cells: [[1, 2]], part: 'head' }, [8, 8], [], ['torso'])).not.toBeNull()
    expect(fixProblem({ cells: [[-1, 2]], part: 'head' }, [8, 8], [], ['head'])).not.toBeNull()
    expect(fixProblem({ cells: [[1, 2]], part: 'head' }, [8, 8], [], ['head'])).toBeNull()
  })
})

describe('joints added and removed on the 관절 stage', () => {
  const fit = { pivots: {}, ends: {}, tips: {} }
  const added = (after: SideSkeleton | string): SideSkeleton => {
    if (typeof after === 'string') throw new Error(after)
    return after
  }

  it('records joint changes only from 05 fixes, in order, and parses them strictly', () => {
    const op = { op: 'add' as const, name: 'head_1', parent: 'head', pivot: [30, 12] as [number, number], end: [31, 8] as [number, number] }
    const fix = (id: string, edits: FixEdits) => ({ id, step: '05-joints' as const, kind: 'fix' as const, edits, reason: null, choice: null, at: NOW })
    const decisions = [fix('d1', { joints: {}, bones: [op] }), fix('d2', { joints: { head: [1, 2] } }), fix('d3', { joints: {}, bones: [{ op: 'remove', name: 'weapon' }] })]
    expect(jointBoneOps(decisions)).toEqual([op, { op: 'remove', name: 'weapon' }])
    expect(parseDecisions({ ...empty, decisions }).ok).toBe(true)
    for (const edits of [{ joints: {}, bones: [] }, { joints: {} }, { joints: {}, bones: [{ ...op, name: 'Head' }] }, { joints: {}, bones: [{ ...op, extra: 1 }] }, { joints: {}, bones: [{ op: 'remove', name: 'weapon', parent: 'x' }] }, { joints: {}, bones: [op], cells: [] }]) {
      expect(parseDecisions({ ...empty, decisions: [{ ...fix('d1', { joints: {} }), edits }] }).ok).toBe(false)
    }
  })

  it('adds a bone as its own part in front of its parent, and removes one handing its children to its parent', () => {
    const op = { op: 'add' as const, name: 'head_1', parent: 'head', pivot: [30, 12] as [number, number], end: [31, 8] as [number, number] }
    const grown = added(applyBoneOps(sk, [op]))
    expect(grown.bones.at(-1)).toMatchObject({ name: 'head_1', parent: 'head', pivot: [30, 12], end: [31, 8], part: 'head_1' })
    const at = grown.slots.findIndex((s) => s.part === 'head_1')
    expect(grown.slots[at - 1].bones).toContain('head')
    expect(jointKeys(grown)).toContain('head_1.tip')
    expect(jointKeys(grown)).not.toContain('head.tip')
    const lower = added(applyBoneOps(sk, [{ op: 'remove', name: 'arm_far_lo' }]))
    expect(lower.ik.arm_far).toBeUndefined()
    expect(lower.rest.ends.arm_far).toBeUndefined()
    expect(lower.slots.some((s) => s.part === 'arm_far_lo')).toBe(false)
    expect(jointKeys(lower)).toContain('arm_far_up.tip')
    const neckless = added(applyBoneOps(sk, [{ op: 'remove', name: 'neck' }]))
    expect(neckless.bones.find((b) => b.name === 'head')?.parent).toBe(sk.bones.find((b) => b.name === 'neck')?.parent)
    // The head's slot was formed by neck and head; it stays the head's.
    expect(neckless.slots.find((s) => s.part === 'head')).toMatchObject({ bone: 'head', bones: ['head'] })
    expect(applyBoneOps(sk, [{ op: 'remove', name: 'root' }])).toBe('맨 위 관절은 지울 수 없습니다.')
    expect(applyBoneOps(sk, [op, op])).toContain('이미 있습니다')
    expect(applyBoneOps(sk, [{ ...op, parent: 'weapon' }, { op: 'remove', name: 'weapon' }, { op: 'remove', name: 'weapon' }])).toContain('없습니다')
  })

  it('names, places and picks joints from the selected handle', () => {
    expect(newJointName(sk, 'head')).toBe('head_1')
    expect(newJointName(added(applyBoneOps(sk, [{ op: 'add', name: 'head_1', parent: 'head', pivot: [1, 1], end: [1, 0] }])), 'head')).toBe('head_2')
    expect(newJointName({ ...sk, bones: [...sk.bones, { ...sk.bones[0], name: 'tail_3' }] }, 'tail_3')).toBe('tail_4')
    const tip = jointHandles(sk, fit).find((h) => h.key === 'head.tip')!.point
    const made = addedJoint(sk, fit, 'head.tip')!
    expect(made.op).toMatchObject({ op: 'add', name: 'head_1', parent: 'head' })
    expect(made.at).toEqual(tip)
    const pivot = fittedPivots(sk, fit).head
    // The new tip continues away from the head's joint, and the skeleton keeps the same offsets from the parent.
    expect(Math.sign(made.tip[1] - made.at[1])).toBe(Math.sign(tip[1] - pivot[1]))
    const head = sk.bones.find((b) => b.name === 'head')!
    expect(made.op.pivot).toEqual([head.pivot[0] + made.at[0] - pivot[0], head.pivot[1] + made.at[1] - pivot[1]])
    // From a joint it starts on the bone, never on the parent's joint.
    expect(addedJoint(sk, fit, 'head')!.at).not.toEqual(pivot)
    expect(addedJoint(sk, fit, 'arm_far.end')?.op.parent).toBe('arm_far_lo')
    expect(addedJoint(sk, fit, 'missing')).toBeNull()
    expect(removableBone(sk, 'weapon.tip')).toBe('weapon')
    expect(removableBone(sk, 'head')).toBe('head')
    expect(removableBone(sk, 'arm_far.end')).toBeNull()
    expect(removableBone(sk, 'root')).toBeNull()
  })
})

describe('parts joined on the 관절 stage (조각 합치기)', () => {
  const after = (next: SideSkeleton | string): SideSkeleton => {
    if (typeof next === 'string') throw new Error(next)
    return next
  }
  const partOf = (side: SideSkeleton, bone: string): string | null | undefined => side.slots.find((s) => s.bones.includes(bone))?.part

  it('joins a whole part into the one next to it, keeping every joint, and can split a bone off again', () => {
    const joined = after(applyBoneOps(sk, [{ op: 'join', name: 'arm_near_lo', into: 'arm_near_up' }]))
    expect(joined.slots.filter((s) => s.part !== null)).toHaveLength(sk.slots.filter((s) => s.part !== null).length - 1)
    expect(partOf(joined, 'arm_near_lo')).toBe('arm_near_up')
    expect(joined.bones.find((b) => b.name === 'arm_near_lo')?.part).toBe('arm_near_up')
    expect(joined.bones.map((b) => b.name)).toEqual(sk.bones.map((b) => b.name))
    expect(joined.ik).toEqual(sk.ik)
    const apart = after(applyBoneOps(joined, [{ op: 'join', name: 'arm_near_lo', into: null }]))
    expect(partOf(apart, 'arm_near_lo')).toBe('arm_near_lo')
    expect(apart.slots.findIndex((s) => s.part === 'arm_near_lo')).toBe(apart.slots.findIndex((s) => s.part === 'arm_near_up') + 1)
  })

  it('refuses parts that do not touch, an unknown part and splitting a bone that is already its own part', () => {
    expect(applyBoneOps(sk, [{ op: 'join', name: 'head', into: 'arm_far_lo' }])).toBe('붙어 있는 조각끼리만 합칠 수 있습니다.')
    expect(applyBoneOps(sk, [{ op: 'join', name: 'head', into: 'tail' }])).toContain('합칠 수 없습니다')
    expect(applyBoneOps(sk, [{ op: 'join', name: 'head', into: null }])).toContain('이미 따로인 조각')
  })

  it('names the part above to join into and the bone a handle stands for', () => {
    expect(joinTarget(sk, 'arm_near_lo')).toBe('arm_near_up')
    // The neck is part of the head already, so the head joins the part above the neck.
    expect(joinTarget(sk, 'head')).toBe(partOf(sk, 'neck') === 'head' ? partOf(sk, sk.bones.find((b) => b.name === 'neck')?.parent ?? '') : 'neck')
    expect(joinTarget(sk, 'root')).toBeNull()
    expect(handleBone(sk, 'weapon.tip')).toBe('weapon')
    expect(handleBone(sk, 'root')).toBe('root')
    expect(handleBone(sk, `${Object.keys(sk.ik)[0]}.end`)).toBeNull()
  })

  it('parses a join strictly', () => {
    const fix = (edits: FixEdits) => ({ id: 'd1', step: '05-joints' as const, kind: 'fix' as const, edits, reason: null, choice: null, at: NOW })
    expect(parseDecisions({ ...empty, decisions: [fix({ joints: {}, bones: [{ op: 'join', name: 'arm_near_lo', into: 'arm_near_up' }] })] }).ok).toBe(true)
    expect(parseDecisions({ ...empty, decisions: [fix({ joints: {}, bones: [{ op: 'join', name: 'arm_near_lo', into: null }] })] }).ok).toBe(true)
    for (const bad of [{ op: 'join', name: 'arm_near_lo' }, { op: 'join', name: 'arm_near_lo', into: 'Arm' }, { op: 'join', name: 'arm_near_lo', into: 'x', extra: 1 }]) {
      expect(parseDecisions({ ...empty, decisions: [{ ...fix({ joints: {} }), edits: { joints: {}, bones: [bad] } }] }).ok).toBe(false)
    }
  })
})
