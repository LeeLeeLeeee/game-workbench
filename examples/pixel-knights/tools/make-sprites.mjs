// Generates the sample sprite sheets in assets/characters (Node stdlib only).
// Run from anywhere: node examples/pixel-knights/tools/make-sprites.mjs
// knight: idle 4 · walk 8 · attack 5 frames (settings expect attack 6 → frame-count failure on purpose);
// walk frames 5–6 carry off-palette pixels (#8a95b3 ×2, #d24a4c ×1). slime and bat: idle 4.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const SIZE = 32
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'characters')

/** A sheet of `frames` 32×32 RGBA frames laid out horizontally. */
function sheet(frames) {
  const width = SIZE * frames
  const data = Buffer.alloc(width * SIZE * 4)
  const set = (frame, x, y, hex) => {
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return
    const i = (y * width + frame * SIZE + x) * 4
    data[i] = parseInt(hex.slice(1, 3), 16)
    data[i + 1] = parseInt(hex.slice(3, 5), 16)
    data[i + 2] = parseInt(hex.slice(5, 7), 16)
    data[i + 3] = 255
  }
  const rect = (frame, [x, y, w, h, hex], dx = 0, dy = 0) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(frame, xx + dx, yy + dy, hex)
  }
  return { width, data, set, rect }
}

function chunk(type, body) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
  return Buffer.concat([head, body, crc])
}

function png({ width, data }) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(SIZE, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const rows = []
  for (let y = 0; y < SIZE; y++) rows.push(Buffer.from([0]), data.subarray(y * width * 4, (y + 1) * width * 4))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function save(character, motion, s) {
  mkdirSync(join(OUT, character), { recursive: true })
  writeFileSync(join(OUT, character, `${motion}.png`), png(s))
}

// Knight, same pixels as the design's Godot window. [x, y, w, h, color]
const PLUME = [[15, 2, 2, 1, '#d04648'], [14, 3, 4, 2, '#d04648']]
const BODY = [
  [11, 5, 10, 8, '#1b1b2a'], [12, 6, 8, 6, '#c7cfdd'], [13, 9, 6, 1, '#1b1b2a'], [12, 11, 8, 1, '#8b93af'],
  [10, 13, 12, 9, '#1b1b2a'], [11, 14, 10, 7, '#8b93af'], [12, 14, 4, 3, '#c7cfdd'], [11, 19, 10, 1, '#e8b04b'],
  [8, 14, 2, 6, '#4e5470'], [22, 13, 2, 7, '#4e5470']
]
const SWORD = [[24, 6, 1, 12, '#c7cfdd'], [23, 17, 3, 1, '#e8b04b']]
const SWORD_OUT = [[24, 15, 7, 1, '#c7cfdd'], [23, 14, 1, 3, '#e8b04b']]
const LEFT_LEG = [[12, 22, 3, 5, '#4e5470'], [11, 27, 4, 2, '#5a3a29']]
const RIGHT_LEG = [[17, 22, 3, 5, '#4e5470'], [17, 27, 4, 2, '#5a3a29']]

function knight(s, frame, { bob = 0, left = 0, right = 0, sword = SWORD } = {}) {
  for (const r of LEFT_LEG) s.rect(frame, r, left)
  for (const r of RIGHT_LEG) s.rect(frame, r, right)
  for (const r of [...PLUME, ...BODY, ...sword]) s.rect(frame, r, 0, bob)
}

const idle = sheet(4)
;[0, 0, 1, 1].forEach((bob, f) => knight(idle, f, { bob }))
save('knight', 'idle', idle)

const walk = sheet(8)
const stride = [0, 1, 2, 1, 0, -1, -2, -1]
// Frame 5 (index 4) floats 1px: the empty row under the waist the design memo talks about.
const walkBob = [0, -1, 0, 0, -1, -1, 0, 0]
stride.forEach((d, f) => knight(walk, f, { bob: walkBob[f], left: d, right: -d }))
walk.set(4, 18, 15, '#8a95b3')
walk.set(4, 16, 2, '#d24a4c')
walk.set(5, 18, 15, '#8a95b3')
save('knight', 'walk', walk)

const attack = sheet(5)
;[SWORD, SWORD_OUT, SWORD_OUT, SWORD_OUT, SWORD].forEach((sword, f) => knight(attack, f, { sword, right: f === 2 ? 1 : 0 }))
save('knight', 'attack', attack)

// Slime: squashes over 4 frames.
const slime = sheet(4)
;[0, 1, 2, 1].forEach((squash, f) => {
  const top = 18 + squash
  slime.rect(f, [8 - squash, top, 16 + squash * 2, 30 - top, '#45283c'])
  slime.rect(f, [9 - squash, top + 1, 14 + squash * 2, 28 - top, '#6abe30'])
  slime.rect(f, [11 - squash, top + 2, 4, 2, '#99e550'])
  slime.rect(f, [13, top + 5, 2, 2, '#1b1b2a'])
  slime.rect(f, [18, top + 5, 2, 2, '#1b1b2a'])
})
save('slime', 'idle', slime)

// Bat: wings up / mid / down / mid.
const bat = sheet(4)
;[-3, 0, 3, 0].forEach((wing, f) => {
  bat.rect(f, [12, 12, 8, 7, '#45283c'])
  bat.rect(f, [13, 13, 6, 5, '#76428a'])
  bat.rect(f, [14, 14, 1, 1, '#c7cfdd'])
  bat.rect(f, [17, 14, 1, 1, '#c7cfdd'])
  bat.rect(f, [4, 14 + wing, 8, 3, '#76428a'])
  bat.rect(f, [20, 14 + wing, 8, 3, '#76428a'])
})
save('bat', 'idle', bat)

console.log(`wrote sprite sheets to ${OUT}`)
