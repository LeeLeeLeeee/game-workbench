import { expect, type Page } from '@playwright/test'

const list = (page: Page) => page.getByRole('main', { name: '에셋 목록' })
const stageOf = (page: Page) => page.getByRole('region', { name: '캐릭터', exact: true })
const sheetOf = (page: Page) => page.getByRole('region', { name: '게임에 넣은 에셋' })

/** From a character's stage to its pictures (「그림 살피기」); any other asset shows them at once. */
export async function toAssetPictures(page: Page): Promise<void> {
  await expect(stageOf(page).or(sheetOf(page))).toBeVisible()
  // The screen that waits for the asset's file has the same name as the pictures: on a busy machine it was taken for them.
  await expect(page.getByText('에셋을 불러오는 중…')).toHaveCount(0)
  if (await sheetOf(page).isVisible()) return
  await stageOf(page).getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '그림 살피기', exact: true }).click()
  await expect(sheetOf(page)).toBeVisible()
}

export async function openAssetPictures(page: Page, name: string): Promise<void> {
  await list(page).locator(`[data-card="registered:${name}"]`).click()
  await toAssetPictures(page)
}

/** Back to the asset list, by way of the stage when the pictures were opened from there. */
export async function closeAssetPictures(page: Page): Promise<void> {
  const toStage = sheetOf(page).getByRole('button', { name: '캐릭터 무대', exact: true })
  if (await toStage.isVisible()) {
    await toStage.click()
    await stageOf(page).getByRole('button', { name: '에셋', exact: true }).click()
  } else await sheetOf(page).getByRole('button', { name: '에셋', exact: true }).first().click()
  await expect(list(page)).toBeVisible()
}
