// Read-only screen references, using an isolated Electron profile.
import { _electron as electron } from '../../../app/node_modules/@playwright/test/index.mjs'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const output = dirname(fileURLToPath(import.meta.url))
const repo = resolve(output, '../../..')
const temporary = await mkdtemp(join(tmpdir(), 'wb-full-design-'))
await mkdir(join(output, 'screenshots/current'), { recursive: true })
await writeFile(join(temporary, 'config.json'), JSON.stringify({ games: [{ id: 'sprite-lab', name: 'Sprite Lab', path: join(repo, 'examples/sprite-lab'), godotPath: null }], godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: 'bat_cave' } }))
const env = Object.fromEntries(Object.entries(process.env).filter(([k,v]) => v !== undefined && k !== 'ELECTRON_RENDERER_URL' && k !== 'ELECTRON_RUN_AS_NODE'))
const app = await electron.launch({ args: ['.'], cwd: join(repo, 'app'), env: { ...env, WB_USER_DATA: temporary } })
try {
 const page = await app.firstWindow()
 await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960))
 await page.getByRole('heading', { name: '동굴 박쥐', exact: true }).waitFor()
 const capture = async (id) => { await page.screenshot({ path: join(output, 'screenshots/current', `${id}.png`) }); console.log(id) }
 await capture('registered-library')
 await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
 await page.getByRole('region', { name: '애니메이션 제작' }).waitFor()
 await capture('animation')
 await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
 await page.getByRole('button', { name: '게임 설정', exact: true }).click()
 await page.getByRole('dialog').waitFor()
 await capture('settings')
 await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click()
 await page.getByRole('button', { name: '새 에셋', exact: true }).click()
 await capture('kind-picker')
} finally { await app.close(); await rm(temporary, { recursive: true, force: true }) }
