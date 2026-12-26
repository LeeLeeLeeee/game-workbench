import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { deleteEffect, listPlayAssets } from '../../src/main/assets/playAssets'
import { newSkill, skillDefinition, skillEffectIds } from '../../src/shared/playAssets'
import { nameStatus, putEffect, putSample, setEffect, type NamedStatuses } from '../../src/shared/skillStatus'
import { STATUS_RAMPS, STATUS_SAMPLES, STATUSES_FILE, statusProblems, statusRamp, type SkillStatus } from '../../src/shared/status/status'
import { bodyColour, statusEffectSpot, statusFigure } from '../../src/shared/status/statusLook'
import { statusOn, putStatus, type StatusBody } from '../../src/shared/status/statusRules'

// W231: a status made from an installed layer effect.
const slash = newSkill('slash', '베기', 'hero', '베기', 4, 2, 'melee')
const made = putEffect(slash, 'aura').skill, own = made.combat!.status as SkillStatus

it('is an ordinary status of one kind with the effect on top, so an older add-on still reads it', () => {
  expect(statusProblems(own, '')).toEqual([])
  const { effect, ...rest } = own
  expect(statusProblems(rest, '')).toEqual([])
  expect(effect).toEqual({ id: 'aura', colour: '#9b6cff', at: 'middle' })
  expect([rest.kind, rest.layers.body.on, rest.layers.ground.on, rest.layers.attach.on, rest.layers.scatter.on]).toEqual(['poison', true, false, false, false])
  expect(skillEffectIds(made)).toEqual(['aura'])
  for (const wrong of [{ id: '../x' }, { colour: 'red' }, { at: 'head' }]) expect(statusProblems({ ...own, effect: { ...effect, ...wrong } }, '')).toHaveLength(1)
  const shared = nameStatus(made, {}, '기운')
  expect((shared.statuses as NamedStatuses)['status-1']).toMatchObject({ name: '기운', effect })
})

it('leaves the four statuses as they were', () => {
  for (const [kind, sample] of Object.entries(STATUS_SAMPLES)) {
    expect(sample).not.toHaveProperty('effect')
    expect(statusRamp(sample)).toBe(STATUS_RAMPS[kind as keyof typeof STATUS_RAMPS])
    expect(setEffect(sample, { colour: '#ffffff' })).toBe(sample)
  }
  expect(putSample(made, 'ice').skill.combat?.status).toEqual(STATUS_SAMPLES.ice)
})

it('colours the body from dark to light around the chosen colour', () => {
  expect(statusRamp({ kind: 'poison', effect: { id: 'a', colour: '#8040ff', at: 'middle' } })).toEqual(['#201040', '#46238c', '#8040ff', '#b38cff', '#dfcfff'])
  const data = new Uint8ClampedArray(8 * 8 * 4).fill(255), body = statusFigure({ data, frameWidth: 8, frameHeight: 8, frameCount: 1, feet: 8 }, 0)!
  // No sparks or flashes of the kind underneath.
  for (const kind of ['fire', 'shock', 'ice'] as const) expect(bodyColour(body, { ...own, kind }, 1000, 0, 0, 255, 255, 255)).toBe(4)
  expect(statusEffectSpot({ middle: 3, wide: 10, tall: 41 }, true, 2, 'middle')).toEqual({ x: -6, y: -41 })
  expect(statusEffectSpot({ middle: 3, wide: 10, tall: 41 }, false, 1, 'feet')).toEqual({ x: 3, y: 0 })
})

it('goes on turning when the same one is put on again, and starts anew for another effect', () => {
  const body: StatusBody = {}, other = setEffect(own, { id: 'ring' })
  const at = (look: SkillStatus, time: number): number | undefined => { putStatus(body, look, time); return statusOn(body)?.at }
  expect([at(own, 100), at(setEffect(own, { colour: '#ffffff' }), 500), at(other, 900), at(STATUS_SAMPLES.poison, 1000)]).toEqual([100, 100, 900, 1000])
})

it('keeps an effect that a shared status is made from, and says which skills show it', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-status-effect-'))
  try {
    for (const folder of ['assets/effects/aura', 'assets/skills/slash']) mkdirSync(join(game, folder), { recursive: true })
    writeFileSync(join(game, 'assets/effects/aura/effect.json'), '{}')
    writeFileSync(join(game, STATUSES_FILE), JSON.stringify({ version: 1, statuses: { 'status-1': { ...own, name: '기운' } } }))
    writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify(skillDefinition({ ...slash, combat: { ...slash.combat!, status: 'status-1' } })))
    expect(listPlayAssets(game).effects[0].usedBy).toEqual([{ id: 'slash', name: '베기' }])
    expect(deleteEffect(game, 'aura')).toEqual({ ok: false, message: '이 이펙트를 쓰는 상태가 있어 지울 수 없습니다: 기운' })
  } finally { rmSync(game, { recursive: true, force: true }) }
})
