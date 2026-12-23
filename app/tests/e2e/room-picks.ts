import type { Locator } from '@playwright/test'

/** 「자세히」 of the bar beside the picked thing holds what is seldom changed. */
export async function openPickedDetail(room: Locator) {
  const more = room.getByRole('region', { name: '고른 것', exact: true }).getByRole('button', { name: '자세히', exact: true })
  // The bar comes up a moment after the thing is put down; a doodle exit has none.
  await more.waitFor({ timeout: 3000 }).catch(() => undefined)
  if (await more.count() && await more.getAttribute('aria-expanded') === 'false') await more.click()
}

/** Presses one of the choices in a RoomPicks group: by its value, or by the words on it. */
export async function pickFrom(group: Locator, choice: string | { label: string }) {
  const button = typeof choice === 'string' ? group.locator(`[data-pick=${JSON.stringify(choice)}]`) : group.getByRole('button', { name: choice.label, exact: true })
  await button.click()
}
