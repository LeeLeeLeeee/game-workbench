import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ATTEMPT_ID } from '../../src/shared/experiments'
import { FAILURE_CAUSES, KIND_STEPS, OLD_SPLIT_STEP, PICTURE_STEPS } from '../../src/shared/maker/steps'
import { TOOL_ARGS } from '../../src/shared/mcpSchemas'
import { newEffectLayer, newSkill, parseEffect, parseSkill, skillDefinition, TEMPLATES, type EffectBody } from '../../src/shared/playAssets'
import { ATTACH_MODES, DELIVERY_KINDS, PLAY_LIMITS, PROCEDURAL_STYLES } from '../../src/shared/rules/playRules'
import { PLAY_ID } from '../../src/shared/validators'

function python(tool: 'gym' | 'make', script: string, input?: string): unknown {
  const cwd = join(__dirname, '../../../tools', tool)
  return JSON.parse(execFileSync('python3', ['-B', '-c', script], { timeout: 10_000, killSignal: 'SIGKILL', cwd, encoding: 'utf8', input }))
}

describe('shared TypeScript and Python rules', () => {
  it('agrees on play IDs, effect materials, attachments and delivery kinds', () => {
    const gym = python('gym', `
import gym
import json
print(json.dumps({
    'idPattern': gym.ID.pattern, 'attemptPattern': gym.ATTEMPT_ID.pattern,
    'effectStyles': sorted(gym.STYLES), 'attachModes': sorted(gym.ATTACH),
    'deliveryKinds': gym.DELIVERY_KINDS,
}))
`)
    const bodies: EffectBody[] = [
      ...PROCEDURAL_STYLES.map((style) => TEMPLATES[style]),
      { style: 'sheet', sheet: { file: 'sheet.png', frameWidth: 1, frameHeight: 1, frameCount: 1,
        durations: [80], loop: false, anchor: { x: 0, y: 0 } } }
    ]
    const layers = bodies.map((body, i) => newEffectLayer(`layer-${i}`, body))
    const effect = { id: 'impact', name: 'Impact', version: 2, layers }
    expect(parseEffect(effect).ok).toBe(true)
    expect(TOOL_ARGS.save_effect.safeParse({ gameId: 'game', effect }).success).toBe(true)
    expect(gym).toEqual({
      idPattern: PLAY_ID.source, attemptPattern: ATTEMPT_ID.source,
      effectStyles: layers.map((layer) => layer.style).sort(), attachModes: [...ATTACH_MODES].sort(),
      deliveryKinds: DELIVERY_KINDS
    })
  })

  it('accepts the shared sound and feedback limits and rejects one past each limit', () => {
    const { maxSounds, maxSoundFrame, maxFeedbacks } = PLAY_LIMITS
    const skill = skillDefinition(newSkill('strike', 'Strike', 'hero', 'attack', maxSoundFrame + 1, 0, 'melee'))
    const sound = { sound: 'thud', at: 'frame', frame: maxSoundFrame, when: 'always', volume: 100 }
    const sounds = Array.from({ length: maxSounds }, () => sound)
    const piece = { kind: 'hitstop', trigger: { kind: 'cast' }, delayMs: 0, target: 'both', ms: 25 }
    const feedbacks = Array.from({ length: maxFeedbacks }, (_, i) => ({ ...piece, id: `stop-${i}` }))
    const atLimit = { ...skill, sounds, feedbacks }
    const cases = [
      atLimit,
      { ...atLimit, sounds: [...sounds, sound] },
      { ...atLimit, sounds: [{ ...sound, frame: maxSoundFrame + 1 }] },
      { ...atLimit, feedbacks: [...feedbacks, { ...piece, id: 'extra' }] }
    ]
    const gym = python('gym', `
import gym
import json
import sys

def accepts(skill):
    try:
        gym.check_bundle({'skill': skill, 'effects': []})
    except gym.Fail:
        return False
    return True

print(json.dumps([accepts(skill) for skill in json.load(sys.stdin)]))
`, JSON.stringify(cases))
    const expected = [true, false, false, false]
    expect(gym).toEqual(expected)
    expect(cases.map((value) => parseSkill(value).ok)).toEqual(expected)
    expect(cases.map((value) => TOOL_ARGS.save_skill.safeParse({ gameId: 'game', skill: value }).success)).toEqual(expected)
  })

  it('agrees on kind orders, fixes, confirmation checks and picture redo rules', () => {
    const maker = python('make', `
import json
import status

steps = {}
for kind, (order, *_) in status.KIND_STEPS.items():
    steps[kind] = []
    for step in order:
        rule = status.STEP_RULES[step]
        checks = rule.get('kindGates', {}).get(kind, rule.get('gateChecks'))
        picture = rule.get('pictureChecks', ())
        if picture == 'picture':
            picture = status.PICTURE_CHECKS
        steps[kind].append({
            'id': step, 'fix': rule.get('fix'), 'localRedo': rule.get('local', False),
            'confirmChecks': checks, 'reason': rule.get('reasonCheck'),
            'legacyFail': rule.get('reasonLegacyFail'), 'pictureChecks': sorted(picture),
        })
print(json.dumps({
    'steps': steps, 'picture': status.KIND_STEPS['character'][1],
    'retired': status.RETIRED_STEPS, 'causes': status.CAUSES,
}))
`)
    const steps = Object.fromEntries(Object.entries(KIND_STEPS).map(([kind, order]) => [kind, order.map((step) => ({
      id: step.id, fix: step.fix, localRedo: step.localRedo, confirmChecks: step.confirmChecks ?? null,
      reason: step.confirmReason?.check ?? null, legacyFail: step.confirmReason?.legacyFail ?? null,
      pictureChecks: [...(step.failureRedo?.checks ?? [])].sort()
    }))]))
    expect(maker).toEqual({ steps, picture: PICTURE_STEPS.map((step) => step.id), retired: [OLD_SPLIT_STEP], causes: FAILURE_CAUSES })
  })
})
