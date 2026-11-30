import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/heightRules.json'

it('keeps the copied Godot addon on the shared height rules', () => {
  const addon = readFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), 'utf8')
  const constant = (name: string) => Number(addon.match(new RegExp(`^const ${name} := ([0-9.]+)$`, 'm'))?.[1])
  expect({
    maxLevel: constant('HEIGHT_MAX_LEVEL'), stepRatio: constant('HEIGHT_STEP_RATIO'), treads: constant('HEIGHT_TREADS'),
    sortHeightRatio: constant('HEIGHT_SORT_RATIO')
  }).toEqual({ maxLevel: rules.maxLevel, stepRatio: rules.stepRatio, treads: rules.treads, sortHeightRatio: rules.sortHeightRatio })
  const up = addon.match(/^const STAIR_UP := \{(.+)\}$/m)?.[1] ?? ''
  expect([...up.matchAll(/"([NSEW])"/g)].map((match) => match[1])).toEqual(rules.stairDirections)
})
