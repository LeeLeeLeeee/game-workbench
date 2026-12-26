import type { Locator } from '@playwright/test'

/** A number beside what it says: pressed, it is typed right there. `label` starts the button's name. */
export async function typeNumber(root: Locator, label: string, value: number | string): Promise<void> {
  await root.getByRole('button', { name: new RegExp(`^${label} .*눌러서 숫자 치기$`) }).press('Enter')
  const input = root.getByRole('textbox', { name: label, exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}
