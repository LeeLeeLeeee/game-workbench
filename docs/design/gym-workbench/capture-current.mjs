// Run from the repository root. Export the built renderer without changing the user's app profile.
import { _electron as electron } from '../../../app/node_modules/@playwright/test/index.mjs'
import { mkdir, mkdtemp, readFile, writeFile, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const output = dirname(fileURLToPath(import.meta.url))
const repo = resolve(output, '../../..')
const temporary = await mkdtemp(join(tmpdir(), 'wb-design-export-'))
await mkdir(join(output, 'screenshots'), { recursive: true })
await mkdir(join(output, 'assets'), { recursive: true })
const games = ['sprite-lab', 'pixel-knights'].map((id) => ({
  id, name: id === 'sprite-lab' ? 'Sprite Lab' : 'Pixel Knights', path: join(repo, 'examples', id), godotPath: null
}))
await writeFile(join(temporary, 'config.json'), JSON.stringify({ games, godotPath: null,
  last: { gameId: 'sprite-lab', tab: 'assets', item: 'bat_cave' } }))
const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) =>
  value !== undefined && key !== 'ELECTRON_RENDERER_URL' && key !== 'ELECTRON_RUN_AS_NODE'))
const app = await electron.launch({ args: ['.'], cwd: join(repo, 'app'), env: { ...env, WB_USER_DATA: temporary } })
const pages = []
try {
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960))
  await page.getByRole('heading', { name: '동굴 박쥐', exact: true }).waitFor()
  await page.getByRole('row', { name: /^walk / }).click()
  await page.getByRole('button', { name: /^프레임 6,/ }).click()

  async function capture(id, title) {
    await page.screenshot({ path: join(output, 'screenshots', `${id}.png`) })
    const snapshot = await page.evaluate(() => {
      const clone = document.querySelector('#root').cloneNode(true)
      const originals = document.querySelectorAll('#root canvas')
      clone.querySelectorAll('canvas').forEach((canvas, index) => {
        const image = document.createElement('img')
        for (const attr of canvas.attributes) image.setAttribute(attr.name, attr.value)
        image.src = originals[index].toDataURL()
        const style = getComputedStyle(originals[index])
        image.style.width = style.width
        image.style.height = style.height
        image.style.imageRendering = 'pixelated'
        canvas.replaceWith(image)
      })
      const controls = document.querySelectorAll('#root input, #root textarea, #root select')
      clone.querySelectorAll('input, textarea, select').forEach((control, index) => {
        const source = controls[index]
        if (source.tagName === 'TEXTAREA') control.textContent = source.value
        else if (source.tagName === 'SELECT') [...control.options].forEach((option) => option.toggleAttribute('selected', option.value === source.value))
        else control.setAttribute('value', source.value)
      })
      const css = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join('\n')
      return { html: clone.innerHTML, css }
    })
    pages.push({ id, title, ...snapshot })
    console.log(`Captured: ${id}`)
  }
  await capture('registered', '등록 에셋 · 동작과 핵심 자세 비교')
  await page.getByRole('button', { name: '새 에셋', exact: true }).click()
  await page.getByRole('heading', { name: /새 에셋|에셋 만들기|무엇을/ }).first().waitFor({ timeout: 10000 }).catch(() => {})
  await capture('maker', '제작 에셋 · 새 요청')
  await page.getByRole('button', { name: /^Pixel Knights/ }).click()
  await page.getByRole('navigation', { name: '탭' }).getByRole('button', { name: 'gym', exact: true }).click()
  await page.getByRole('heading', { name: 'coyote_time', exact: true }).waitFor()
  await capture('logic', 'Gym · 현재 로직 검증')
  await page.getByRole('button', { name: /^Sprite Lab/ }).click()
  await page.getByRole('heading', { name: /gym 애드온이 없습니다/ }).waitFor()
  await capture('unconnected', 'Gym · 연결되지 않은 게임')
  for (const { id, title, html, css } of pages) {
    const links = pages.map((item) => `<a href="current-${item.id}.html"${item.id === id ? ' aria-current="page"' : ''}>${item.title}</a>`).join('')
    const toolbar = `<nav class="export-nav" aria-label="기준 화면"><strong>현재 앱 · 정적 화면</strong>${links}</nav>`
    const extra = `.export-nav{display:flex;align-items:center;flex-wrap:wrap;gap:14px;padding:8px 14px;border-bottom:1px solid #404040;background:#171717;font:12px system-ui}.export-nav strong{color:#fff}.export-nav a{color:#aaa;text-decoration:none}.export-nav a[aria-current]{color:#fff;text-decoration:underline}.al-thumb img{image-rendering:pixelated} .export-nav~#root{height:calc(100% - 38px)}`
    await writeFile(join(output, `current-${id}.html`), `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>현재 앱 — ${title}</title><style>${css}\n${extra}</style></head><body>${toolbar}<div id="root">${html}</div></body></html>`)
  }
  const bat = join(repo, 'examples/sprite-lab/assets/characters/bat_cave')
  const slime = join(repo, 'examples/sprite-lab/assets/characters/slime_lava')
  for (const [source, target] of [[join(bat, 'walk.png'), 'bat-walk.png'], [join(bat, 'attack.png'), 'bat-attack.png'],
    [join(bat, '기준그림.png'), 'bat-base.png'], [join(bat, 'references/walk.png'), 'bat-walk-poses.png'],
    [join(slime, 'attack.png'), 'slime-attack.png'], [join(slime, '기준그림.png'), 'slime-base.png']]) {
    await copyFile(source, join(output, 'assets', target))
  }
  await writeFile(join(output, 'assets/bat.json'), await readFile(join(bat, 'asset.json')))
  await writeFile(join(output, 'assets/slime.json'), await readFile(join(slime, 'asset.json')))
} finally {
  await app.close()
  await rm(temporary, { recursive: true, force: true })
}
