// Capture the actual Electron app with an isolated profile; asset files are read only.
import { _electron as electron } from '../../../app/node_modules/@playwright/test/index.mjs'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const output = dirname(fileURLToPath(import.meta.url))
const repo = resolve(output, '../../..')
const temporary = await mkdtemp(join(tmpdir(), 'wb-implemented-'))
const shots = join(output, 'screenshots/implemented')
await mkdir(shots, { recursive: true })
await writeFile(join(temporary, 'config.json'), JSON.stringify({ games: [{ id: 'sprite-lab', name: 'Sprite Lab', path: join(repo, 'examples/sprite-lab'), godotPath: null }], godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: 'bat_cave' } }))
const env = Object.fromEntries(Object.entries(process.env).filter(([k,v]) => v !== undefined && k !== 'ELECTRON_RENDERER_URL' && k !== 'ELECTRON_RUN_AS_NODE'))
const app = await electron.launch({ args: ['.'], cwd: join(repo, 'app'), env: { ...env, WB_USER_DATA: temporary } })
try {
 const page = await app.firstWindow()
 page.on('pageerror', e => console.error('PAGE ERROR:', e.message))
 const capture = async (id) => { await page.screenshot({ path: join(shots, `${id}.png`) }); console.log(id, await page.evaluate(() => ({ width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth }))) }
 await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960))
 await page.getByRole('heading', { name: '동굴 박쥐', exact: true }).waitFor()
 await page.locator('.motion-row').filter({ hasText: 'walk' }).click()
 await page.getByRole('group', { name: '프레임', exact: true }).getByRole('button', { name: /^프레임 6,/ }).click()
 await capture('registered-1440')
 await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 800))
 await capture('registered-1100')
 await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960))
 await page.getByRole('button', { name: 'Gym에서 테스트', exact: true }).click()
 await page.getByRole('region', { name: '연출 실험', exact: true }).waitFor()
 await capture('effects-1440')
 await page.getByRole('button', { name: '로직 검사', exact: true }).click()
 await capture('gym-1440')
 await page.getByRole('button', { name: '에셋', exact: true }).click()
 await page.getByRole('heading', { name: '에셋 라이브러리', exact: true }).waitFor()
 await capture('library-1440')
 await page.getByRole('button', { name: '새 에셋', exact: true }).click()
 await capture('kind-picker-1440')
 await page.getByRole('region', { name: '만들 에셋' }).getByRole('button', { name: /^캐릭터/ }).click()
 await page.getByRole('heading', { name: '새 캐릭터', exact: true }).waitFor()
 await capture('maker-1440')
 await page.getByRole('button', { name: '게임 설정', exact: true }).click()
 await page.getByRole('dialog').getByLabel('기준 팔레트', { exact: true }).waitFor()
 await capture('settings-1440')
} finally { await app.close(); await rm(temporary, { recursive: true, force: true }) }
