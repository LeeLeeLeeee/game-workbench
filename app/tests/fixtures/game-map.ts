import type { Locator, Page } from '@playwright/test'

/** The rooms on the game map (W156). */
export const mapStage = (page: Page): Locator => page.getByRole('region', { name: '이 게임의 방' })

/** A room's place on the map; its title, stage and state are its text. */
export const mapRoom = (page: Page, title: string): Locator => mapStage(page).locator('.gm-room', { hasText: title })

export const openMapRoom = (room: Locator): Promise<void> => room.locator('.gm-card').dblclick()

/** 「방」 with the keyboard, then 「AI로 만들기」: the form that asks for a room's concept. */
export async function newMapRoom(page: Page): Promise<void> {
  await page.getByRole('toolbar', { name: '지도 도구' }).getByRole('button', { name: '방', exact: true }).press('Enter')
  await mapStage(page).getByRole('button', { name: 'AI로 만들기' }).click()
}
