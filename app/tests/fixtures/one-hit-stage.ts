import { expect, type Locator } from '@playwright/test'

/** 한 번 맞히기 of 스킬·피격 실험, as a person uses it: things are pressed on the stage and numbers typed where they stand. */
export function oneHitStage(lab: Locator) {
  const page = lab.page(), pop = lab.locator('.cs-pop'), readout = lab.locator('.combat-readout')
  const type = async (scope: Locator, label: string, value: number): Promise<void> => {
    await scope.getByRole('button', { name: new RegExp(`^${label} .*눌러서 숫자 치기$`) }).click()
    const field = scope.getByRole('textbox', { name: label, exact: true })
    await field.fill(String(value))
    await field.press('Enter')
  }
  const close = async (): Promise<void> => { await page.keyboard.press('Escape'); await expect(pop).toHaveCount(0) }
  const openTarget = async (): Promise<void> => { await lab.locator('.ss-target').press('Enter'); await expect(pop).toBeVisible() }
  const thing = (spot: 'attackerX' | 'propX' | 'wallX'): Locator => lab.locator(`[data-lane="${spot}"]`)
  return {
    pop, readout, thing, type, close, openTarget,
    placeTarget: async (x: number): Promise<void> => { await openTarget(); await type(pop, '맞는 쪽 자리', x); await close() },
    place: async (spot: 'attackerX' | 'propX' | 'wallX', x: number): Promise<void> => {
      await thing(spot).press('Enter')
      await type(pop, { attackerX: '공격하는 쪽 자리', propX: '소품 자리', wallX: '벽 자리' }[spot], x)
      await close()
    },
    pick: async (what: '맵' | '소품', name: string): Promise<void> => { await lab.getByRole('button', { name: `${what} 고르기`, exact: true }).click(); await pop.getByRole('button', { name }).click(); await expect(pop).toHaveCount(0) },
    events: async (): Promise<void> => { await lab.getByRole('button', { name: '사건', exact: true }).click(); await expect(readout).toBeVisible() },
    line: async (): Promise<void> => { await lab.getByRole('button', { name: '시간줄', exact: true }).click() },
    end: async (): Promise<void> => { await lab.locator('.screen-head h1').click(); await page.keyboard.press('End') }
  }
}
