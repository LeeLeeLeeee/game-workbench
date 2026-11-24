'use strict'
/* 전투 도구 디자인 시안. 거미 skill-2와 기사 그림으로 design.md 2부 화면을 흉내 낸다. 계산은 설명용 근사값이다. */

// ── 자료 ─────────────────────────────────────────────
const SP = { w: 156, h: 80, dur: [90, 90, 160, 60, 220, 110, 90, 90] }
const START = SP.dur.reduce((acc, d, i) => (acc.push(i ? acc[i - 1] + SP.dur[i - 1] : 0), acc), [])
const MOTION = SP.dur.reduce((a, b) => a + b, 0) // 910
const KN = { w: 80, h: 64, frames: 4 }
const X0 = 70, FLOOR = 92, WW = 260, WH = 100
const COOLDOWN = 900, RECOVERY = 180, STUN = 320
const PALETTE = ['#14121a', '#3b4252', '#6b7385', '#a3abbb', '#dde3ec', '#22301c', '#3d5230', '#5f7a45', '#8ea26a', '#d9c99a', '#2e1d14', '#5a3622', '#8a5a36', '#b98454', '#6e4f1e', '#b58a2e', '#e8c45a', '#8a5040', '#c98a6a', '#f0c09a', '#4a1f14', '#8a3a20', '#c0602e', '#2a5a7a']
const DELIVERY = {
  melee: { name: '직접 때림', hint: '그림의 공격 범위가 그 프레임에 닿으면 맞음' },
  dash: { name: '돌진해서 때림', hint: '몸이 앞으로 움직이며 닿으면 맞음' },
  projectile: { name: '날려서 맞힘', hint: '투사체가 날아가 닿으면 맞음' },
  area: { name: '바닥에 깔림', hint: '정한 자리에 범위가 남아 여러 번 맞힘' }
}
const PROPOSAL = [{ from: 3, to: 3, x: 22, y: -60, w: 20, h: 12 }, { from: 4, to: 4, x: 14, y: -14, w: 26, h: 14 }]
const COLORS = { attacker: [], target: [] }

const S = {
  screen: 'skill', view: 'app', legacy: false, delivery: 'melee', settingsOpen: false, viewMode: null,
  activeStart: 3, activeEnd: 4, hitFrame: 4,
  boxes: [{ id: 1, group: 1, from: 3, to: 4, x: 8, y: -28, w: 40, h: 28 }], nextId: 2, selBox: 1,
  ground: [{ frame: 4, x: 28, y: 0 }],
  hurt: { x: -12, y: -30, w: 24, h: 30 }, hurtSaved: { x: -12, y: -30, w: 24, h: 30 }, hurtNote: null,
  tool: 'attack', onion: true, frame: 4, proposal: false,
  staging: { hitstop: 90, knockback: 8, damage: 2 },
  result: 'hit', previewD: 50, t: 0, playing: false, speed: 1, loop: true,
  sweep: null,
  godot: { state: 'idle', progress: 0, results: null, sel: 0, saved: false, common: false, sig: null, place: 'base' },
  gt: 0, gPlaying: false, mt: 0, mPlaying: false, ev: null,
  newSkill: null, list: 'table',
  logic: { inputs: null }
}
const E = {
  view: 'stage', scene: 'empty', t: 0, playing: true, sel: 0, curve: 'size', stop: 1,
  layers: [
    { id: 'ring', name: '충격파 고리', kind: 'ring', trigger: '발이 바닥에 닿음', delay: 0, anchor: '바닥점', follow: '남음', order: -1,
      p: { life: 260, r0: 2, r1: 22, thick: 2, squash: 40 }, size: { t: 0.23, v: 0.8 }, opacity: null, ramp: [{ hex: '#ffffff' }, { pal: 'game', i: 16 }] },
    { id: 'dust', name: '바닥 먼지', kind: 'dust', trigger: '발이 바닥에 닿음', delay: 30, anchor: '앞발 끝 양쪽', follow: '남음', order: 1,
      p: { life: 300, count: 6, spread: 10 }, size: null, opacity: null, ramp: [{ pal: 'game', i: 3 }, { pal: 'game', i: 2 }] },
    { id: 'spark', name: '반짝임', kind: 'spark', trigger: '맞음', delay: 0, anchor: '닿은 점', follow: '남음', order: 2,
      p: { life: 180, count: 6, speed: 14 }, size: null, opacity: null, ramp: [{ hex: '#ffffff' }, { pal: 'target', i: 2 }] }
  ]
}
const PARAMS = {
  ring: [['life', '수명', 'ms', 60, 1000], ['r0', '시작 크기', 'px', 0, 40], ['r1', '끝 크기', 'px', 1, 80], ['thick', '두께', 'px', 1, 6], ['squash', '세로 비율', '%', 10, 100]],
  dust: [['life', '수명', 'ms', 60, 1000], ['count', '개수', '개', 1, 20], ['spread', '퍼짐', 'px', 2, 30]],
  spark: [['life', '수명', 'ms', 60, 1000], ['count', '개수', '개', 1, 20], ['speed', '튀는 거리', 'px', 2, 40]]
}

// ── 그림 ─────────────────────────────────────────────
const IMG = {}
function load(name, src) { return new Promise((ok) => { const i = new Image(); i.onload = () => { IMG[name] = i; ok() }; i.onerror = () => ok(); i.src = src }) }
function tinted(img) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return c }
function usedColors(img) {
  try {
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0)
    const d = x.getImageData(0, 0, c.width, c.height).data, n = new Map()
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; const h = '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''); n.set(h, (n.get(h) || 0) + 1) }
    return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map((e) => e[0])
  } catch { return [] }
}

// ── 도움 함수 ─────────────────────────────────────────
const $ = (s, r = document) => r.querySelector(s)
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const fmt = (n) => n.toLocaleString('ko-KR')
const gf = (ms) => Math.round(ms * 60 / 1000)
const sec = (ms) => (ms / 1000).toFixed(2).replace(/0$/, '')
const pressed = (b) => `aria-pressed="${b ? 'true' : 'false'}"`
let toastTimer = 0
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600) }
function rgb(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) }
function mix(a, b, p) { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * p).toString(16).padStart(2, '0')).join('') }
function stopColor(s) { return s.hex ?? (s.pal === 'game' ? PALETTE[s.i] : (COLORS[s.pal][s.i] ?? '#888888')) }
function stopName(s) { return s.hex ? `${s.hex}${PALETTE.includes(s.hex) ? ' · 게임 팔레트 안' : ' · 팔레트 밖'}` : s.pal === 'game' ? `게임 팔레트 ${s.i + 1}번` : s.pal === 'attacker' ? `공격자 ${s.i + 1}번` : `피격자 ${s.i + 1}번` }
function curveAt(c, p) { if (!c) return null; const pts = [[0, 0], [c.t, c.v], [1, 1]]; if (p <= c.t) return pts[1][1] * (p / c.t); return c.v + (1 - c.v) * ((p - c.t) / (1 - c.t)) }
function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }

// ── 판정 계산 (설명용) ────────────────────────────────
const frameOf = (a) => { for (let i = 7; i >= 0; i--) if (a >= START[i]) return i; return 0 }
const isActive = (f) => f >= S.activeStart && f <= S.activeEnd
const boxesAt = (f, list = S.boxes) => list.filter((b) => f >= b.from && f <= b.to && isActive(f))
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const boxW = (b) => ({ x: X0 + b.x, y: FLOOR + b.y, w: b.w, h: b.h })
const hurtW = (kx, h = S.hurt) => ({ x: kx + h.x, y: FLOOR + h.y, w: h.w, h: h.h })
function contactFrame(kx, needWay = false) { if (needWay && !S.delivery) return null; for (let f = S.activeStart; f <= S.activeEnd; f++) if (boxesAt(f).some((b) => overlap(boxW(b), hurtW(kx)))) return f; return null }
function reach() { return S.boxes.length ? Math.max(...S.boxes.map((b) => b.x + b.w)) : 0 }
function groundAt(f) { let g = null; for (const k of S.ground) if (k.frame <= f) g = k; return g ?? { x: 0, y: 0, none: true } }
function timing(hitAnim) {
  const stop = hitAnim == null ? 0 : S.staging.hitstop
  return {
    hit: hitAnim, stop, total: MOTION + stop,
    toAnim: (t) => hitAnim == null || t < hitAnim ? t : t < hitAnim + stop ? hitAnim : t - stop,
    toReal: (a) => hitAnim == null || a <= hitAnim ? a : a + stop,
    ready: Math.max(COOLDOWN, MOTION + stop + RECOVERY)
  }
}
function dmgFor(result) { return result === 'block' ? Math.max(1, Math.round(S.staging.damage / 2)) : S.staging.damage }

// 이벤트 (G2): 기사 목록 [{id, x, hp}]
function events(knights) {
  const hits = knights.map((k) => ({ k, f: contactFrame(k.x, true) })).filter((h) => h.f != null).sort((a, b) => a.f - b.f)
  const tm = timing(hits.length ? START[hits[0].f] : null)
  const list = [{ kind: 'cast', t: 0, label: '시전 1' }]
  for (const h of hits) list.push({ kind: 'hit', t: tm.toReal(START[h.f]), label: `기사 ${h.k.id} 맞음`, frame: h.f, k: h.k })
  if (S.delivery) list.push({ kind: 'motion', t: tm.toReal(START[4]), label: '발이 바닥에 닿음', frame: 4 })
  if (!hits.length) list.push({ kind: 'miss', t: tm.toReal(START[Math.min(7, S.activeEnd + 1)]), label: '빗나감' })
  list.push({ kind: 'ready', t: tm.ready, label: '다시 시전 가능' })
  return { list: list.sort((a, b) => a.t - b.t), tm, hits }
}
function missGap(kx) {
  let best = Infinity
  for (let f = S.activeStart; f <= S.activeEnd; f++) for (const b of boxesAt(f)) { const r = boxW(b), h = hurtW(kx); best = Math.min(best, Math.max(0, h.x - (r.x + r.w)), Math.max(0, r.x - (h.x + h.w))) }
  return Number.isFinite(best) ? best : null
}
function pickText(e, ctx) {
  if (!e) return ['사건을 고르면 왜 맞았는지 나옵니다.', '']
  const t = `${fmt(Math.round(e.t))}ms`
  if (e.kind === 'hit') {
    const b = boxesAt(e.frame).find((x) => overlap(boxW(x), hurtW(e.k.x))) ?? boxesAt(e.frame)[0]
    const n = S.boxes.indexOf(b) + 1
    return [`<b>기사 ${e.k.id} 맞음</b> · ${t} · 거미 ${e.frame + 1}번 그림${e.frame < S.hitFrame ? ' · 설명(5번)보다 이름' : ''}`,
      `거미 시전 1 → 공격 ${b.group} 상자 ${n} → 기사 ${e.k.id} 몸에 닿음 → HP ${e.k.hp} → ${e.k.hp - S.staging.damage} (피해 ${S.staging.damage})`]
  }
  if (e.kind === 'motion') { const g = groundAt(4); return [`<b>발이 바닥에 닿음</b> · ${t} · 거미 5번 그림`, `동작 사건 foot_down → 이펙트 거미 앞발 지면 충격 · 바닥점 (x ${g.x}, y ${g.y})`] }
  if (e.kind === 'cast') return [`<b>시전 1</b> · ${t}`, `거미가 attack을 시작함 · 판정 ${S.activeStart + 1}~${S.activeEnd + 1}번`]
  if (e.kind === 'ready') return [`<b>다시 시전 가능</b> · ${t}`, `동작 ${MOTION}${ctx.tm.stop ? ` + 정지 ${ctx.tm.stop}` : ''} + 회복 ${RECOVERY} = ${fmt(MOTION + ctx.tm.stop + RECOVERY)}ms가 재사용 ${COOLDOWN}ms보다 김`]
  const gap = ctx.knights.length ? missGap(ctx.knights[0].x) : null
  return [`<b>빗나감</b> · ${t}`, ctx.knights.length ? `판정이 꺼질 때까지 몸과 겹치지 않음${gap != null ? ` · 가장 가까울 때 ${gap}px` : ''}` : '기사 없음 · 접촉 없이 판정 기회가 끝남']
}

// ── 그리기 ─────────────────────────────────────────────
function fitScale(el, w, max = 4) { const width = el?.clientWidth ?? 600; return clamp(Math.floor((width - 2) / w), 1, max) }
function setup(canvas, w, h, s) { if (canvas.width !== w * s || canvas.height !== h * s) { canvas.width = w * s; canvas.height = h * s; canvas.style.width = `${w * s}px`; canvas.style.height = `${h * s}px` } const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false; return ctx }
const OFF = document.createElement('canvas')
function world(w, h) { OFF.width = w; OFF.height = h; const c = OFF.getContext('2d'); c.imageSmoothingEnabled = false; return c }
function spider(c, f, x, alpha = 1) { if (!IMG.spider) return; c.globalAlpha = alpha; c.drawImage(IMG.spider, f * SP.w, 0, SP.w, SP.h, x - 78, FLOOR - SP.h, SP.w, SP.h); c.globalAlpha = 1 }
function knight(c, kx, t, flash, floor = FLOOR) {
  if (!IMG.knight) return
  const f = Math.floor(t / 160) % KN.frames
  c.save(); c.translate(kx + 40, 0); c.scale(-1, 1)
  c.drawImage(flash ? IMG.knightWhite : IMG.knight, f * KN.w, 0, KN.w, KN.h, 0, floor - KN.h + 2, KN.w, KN.h)
  c.restore()
}
function drawRing(c, L, x, y, age, mult = 1) {
  if (age < 0 || age > L.p.life) return
  const p = age / L.p.life, v = curveAt(L.size, p) ?? (1 - (1 - p) * (1 - p))
  const r = (L.p.r0 + (L.p.r1 - L.p.r0) * v) * mult, a = L.opacity ? 1 - curveAt(L.opacity, p) : 1 - p * p
  c.globalAlpha = clamp(a, 0, 1); c.strokeStyle = mix(stopColor(L.ramp[0]), stopColor(L.ramp[L.ramp.length - 1]), p); c.lineWidth = L.p.thick
  c.beginPath(); c.ellipse(x, y, Math.max(0.5, r), Math.max(0.5, r * L.p.squash / 100), 0, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1
}
function drawDust(c, L, pts, age) {
  if (age < 0 || age > L.p.life) return
  const p = age / L.p.life, R = rand(7)
  for (const [x, y, dir] of pts) for (let i = 0; i < L.p.count; i++) {
    const sp = 0.4 + R() * 0.6, s = R() < 0.5 ? 2 : 1
    c.globalAlpha = 1 - p; c.fillStyle = mix(stopColor(L.ramp[0]), stopColor(L.ramp[1]), p)
    c.fillRect(Math.round(x + dir * (i * 1.5 + p * L.p.spread * sp)), Math.round(y - p * 6 * sp - (i % 2) * 2), s, s)
  }
  c.globalAlpha = 1
}
function drawSpark(c, L, x, y, age) {
  if (age < 0 || age > L.p.life) return
  const p = age / L.p.life, R = rand(11)
  for (let i = 0; i < L.p.count; i++) {
    const ang = -Math.PI / 2 + (R() - 0.5) * 2.4, d = L.p.speed * p * (0.5 + R() * 0.5)
    c.globalAlpha = 1 - p * 0.6; c.fillStyle = mix(stopColor(L.ramp[0]), stopColor(L.ramp[1]), p)
    c.fillRect(Math.round(x + Math.cos(ang) * d), Math.round(y + Math.sin(ang) * d), 1, 1 + (i % 2))
  }
  c.globalAlpha = 1
}
// 화면 해상도 위에 겹치는 표시: 공격 = 흰 실선, 맞는 범위 = pearl 실선, 바닥점·닿은 곳 = 흰 십자, 늘 글자를 붙인다.
function rectOver(ctx, s, r, color, label, below = false, right = false) {
  ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash([])
  ctx.strokeRect(Math.round(r.x * s) + 0.5, Math.round(r.y * s) + 0.5, Math.round(r.w * s) - 1, Math.round(r.h * s) - 1)
  if (!label) return
  ctx.font = '11px Inter, "Noto Sans KR", sans-serif'; ctx.fillStyle = color; ctx.textBaseline = below ? 'top' : 'bottom'; ctx.textAlign = right ? 'right' : 'left'
  ctx.fillText(label, right ? Math.round((r.x + r.w) * s) - 1 : Math.round(r.x * s) + 1, below ? Math.round((r.y + r.h) * s) + 2 : Math.round(r.y * s) - 2); ctx.textAlign = 'left'
}
function crossOver(ctx, s, x, y, label) {
  const X = Math.round(x * s) + 0.5, Y = Math.round(y * s) + 0.5
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X - 5, Y); ctx.lineTo(X + 5, Y); ctx.moveTo(X, Y - 5); ctx.lineTo(X, Y + 5); ctx.stroke()
  if (label) { ctx.font = '11px Inter, "Noto Sans KR", sans-serif'; ctx.fillStyle = '#fff'; ctx.textBaseline = 'top'; ctx.fillText(label, X + 6, Y + 3) }
}
function textOver(ctx, s, x, y, text, color = '#fff', align = 'center') { ctx.font = '11px Inter, "Noto Sans KR", sans-serif'; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'bottom'; ctx.fillText(text, x * s, y * s); ctx.textAlign = 'left' }
function floorTiles(c, w, y) { for (let x = 0; x < w; x += 8) for (let yy = y; yy < y + 12; yy += 4) { c.fillStyle = ((x / 8 + yy / 4) % 2) ? '#2f3644' : '#3b4252'; c.fillRect(x, yy, 8, 4) } c.fillStyle = '#6b7385'; c.fillRect(0, y, w, 1) }

// 옆보기 무대 한 장면
function drawSide(canvas, o) {
  const s = o.scale, ctx = setup(canvas, WW, WH, s), c = world(WW, WH)
  c.fillStyle = '#0b0f15'; c.fillRect(0, 0, WW, WH)
  if (o.tiles) floorTiles(c, WW, FLOOR); else { c.fillStyle = '#10151c'; c.fillRect(0, FLOOR, WW, WH - FLOOR); c.fillStyle = '#242d38'; c.fillRect(0, FLOOR, WW, 1) }
  if (o.wall != null) { c.fillStyle = '#525252'; c.fillRect(o.wall, FLOOR - 46, 3, 46) }
  for (const fx of o.behind ?? []) fx(c)
  if (o.onion != null) spider(c, o.onion, X0, 0.3)
  spider(c, o.frame, X0)
  for (const k of o.knights ?? []) knight(c, k.x + (k.knock ?? 0), o.time ?? 0, k.flash)
  for (const fx of o.front ?? []) fx(c)
  ctx.drawImage(OFF, 0, 0, WW * s, WH * s)
  if (o.wall != null) textOver(ctx, s, o.wall + 2, FLOOR - 48, '벽', '#a3a3a3')
  if (o.boxes) {
    if (o.onion != null) { ctx.globalAlpha = 0.35; for (const b of boxesAt(o.onion)) rectOver(ctx, s, boxW(b), '#ffffff', ''); ctx.globalAlpha = 1 }
    for (const b of boxesAt(o.frame)) { const n = S.boxes.indexOf(b) + 1; rectOver(ctx, s, boxW(b), '#ffffff', `공격 ${b.group} · 상자 ${n}${S.selBox === b.id && o.editing ? ' · 고름' : ''}`) }
    if (o.proposal) for (const b of PROPOSAL.filter((p) => o.frame >= p.from && o.frame <= p.to)) rectOver(ctx, s, boxW(b), '#d4d4d5', `제안 · ${b.from + 1}번`, true)
  }
  if (o.hurt) for (const k of o.knights ?? []) rectOver(ctx, s, hurtW(k.x + (k.knock ?? 0)), '#d4d4d5', `기사 ${k.id ?? ''} 몸`.replace('  ', ' '), true, true)
  if (o.groundMark) { const g = groundAt(o.frame); crossOver(ctx, s, X0 + g.x, FLOOR + g.y, g.none ? '발밑' : '바닥점') }
  if (o.contact) crossOver(ctx, s, o.contact.x, o.contact.y, '닿은 곳')
  for (const k of o.knights ?? []) if (k.label) textOver(ctx, s, k.x + (k.knock ?? 0), FLOOR - 66, k.label, '#d4d4d5')
  if (o.floater) textOver(ctx, s, o.floater.x, o.floater.y, o.floater.text, '#ffffff')
  return s
}

// ── 화면: 셸 ─────────────────────────────────────────
const SCREENS = [['list', '스킬 목록 (S5)'], ['new', '새 스킬 (S1)'], ['skill', '스킬 화면'], ['effect', '이펙트 (E1·E2·E4)'], ['logic', '로직 검사 (G3·G5)']]
function reviewBar() {
  $('#rv-screens').innerHTML = `<span class="rv-lbl">화면</span>` + SCREENS.map(([id, label]) => `<button class="rv-btn" data-act="screen" data-arg="${id}" ${pressed(S.screen === id)}>${label}</button>`).join('')
  $('#rv-states').innerHTML = `<span class="rv-lbl">상태</span>
    <button class="rv-btn" data-act="rv-legacy" ${pressed(S.legacy)}>옛 파일 · 방식 미정</button>
    <button class="rv-btn" data-act="rv-proposal" ${pressed(S.proposal)}>에이전트 제안 도착</button>
    <button class="rv-btn" data-act="rv-top" ${pressed(S.viewMode === 'top')}>게임 시점 위보기</button>`
}
function topbar() {
  const tab = (id, label, extra = '') => `<button class="tab" data-act="tab" data-arg="${id}" ${(id === 'skills' && ['list', 'new', 'skill', 'effect'].includes(S.screen)) || (id === 'logic' && S.screen === 'logic') ? 'aria-current="page"' : ''}>${label}${extra}</button>`
  $('#topbar').innerHTML = `<span class="wordmark">Workbench</span>
    <nav class="tabs">${tab('todo', '할 일', '<span class="tab-count">5</span>')}${tab('assets', '에셋')}${tab('skills', '스킬·이펙트')}${tab('logic', '로직 검사')}${tab('clean', '정리')}</nav>
    <div class="topbar-actions"><span class="caption">게임</span><select class="input" aria-label="게임" style="width:178px"><option>Sprite Lab · 확인할 것 5</option></select>
      <button class="btn btn-icon" data-act="toast" data-arg="시안: 게임 추가" aria-label="게임 추가">+</button>
      <button class="btn btn-primary" data-act="toast" data-arg="시안: 새로 만들기 메뉴">새로 만들기</button>
      <button class="btn btn-icon" data-act="toast" data-arg="시안: 도움말" aria-label="도움말">?</button>
      <button class="btn btn-icon" data-act="settings" aria-label="게임 설정" ${pressed(S.settingsOpen)}>⚙</button>
      ${S.settingsOpen ? settingsPop() : ''}</div>`
}
function settingsPop() {
  return `<div class="pop" role="dialog" aria-label="게임 설정">
    <b class="h-card">게임 설정 · 전투 시점</b>
    <div class="seg-box"><button class="btn" data-act="viewmode" data-arg="side" ${pressed(S.viewMode !== 'top')}>옆보기</button><button class="btn" data-act="viewmode" data-arg="top" ${pressed(S.viewMode === 'top')}>위보기</button></div>
    <p class="caption">옆보기는 상자를 그대로, 위보기는 상자의 가로를 앞으로 닿는 길이, 세로를 좌우 폭으로 읽습니다.</p>
    <p class="caption">${S.viewMode ? '저장됨 · .workbench/settings.json' : '설정 없음 · 기본 옆보기로 읽는 중. 이 게임의 시점은 사용자가 정합니다.'}</p></div>`
}

// ── 화면: 스킬 목록 (S5 스킬 표) ───────────────────────
function screenList() {
  const sm = summary()
  const rows = [
    ['거미 마왕', '앞다리 내리찍기', S.legacy ? '공격 방식 미정' : DELIVERY[S.delivery].name, sm.meter, `${reach()}px`, S.staging.damage, `${sec(sm.readyMiss)}~${sec(sm.readyHit)}초`, '0.9', (S.staging.damage / (sm.readyHit / 1000)).toFixed(1), '거미 앞발 지면 충격', 'skill'],
    ['용암 주술사', '용암탄', '날려서 맞힘', '12 / 40 / 10', '—', 3, '1.20초', '1.2', '2.5', '용암 접촉 파편', ''],
    ['용암 주술사', '용암 폭발', '바닥에 깔림', '18 / 54 / 12', '반경 48px', 1, '1.60초', '1.6', '1.9', '용암 접촉 파편', ''],
    ['기사', 'draft_knight_lunge', '공격 방식 미정', '8 / 6 / 14', '32px', 4, '0.60초', '0.6', '6.7', 'draft_hit_sparks', '']
  ]
  const body = S.list === 'table' ? `<div class="sk-row"><label class="caption"><input type="checkbox" checked> 캐릭터별로 묶기</label><span class="caption grow">계산 열은 앱이 계산함 · 입력칸 열은 눌러 바로 고침</span><span class="wave">물결 3 · 정적</span></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>캐릭터</th><th>스킬</th><th>방식</th><th>준비/판정/회복</th><th>닿는 거리</th><th class="num">피해</th><th>다음 공격까지</th><th class="num">재사용(초)</th><th class="num">초당 피해</th><th>이펙트</th></tr></thead>
    <tbody>${rows.map((r) => `<tr data-act="${r[10] ? 'screen' : 'toast'}" data-arg="${r[10] || '시안: 이 줄은 예시 스킬입니다'}"><td>${r[0]}</td><td><b>${esc(r[1])}</b></td><td>${r[2]}</td><td class="mono">${r[3]}</td><td>${r[4]}</td><td class="num"><input class="input in" value="${r[5]}" aria-label="${esc(r[1])} 피해" data-stop></td><td>${r[6]}</td><td class="num"><input class="input in" value="${r[7]}" aria-label="${esc(r[1])} 재사용" data-stop></td><td class="num">${r[8]}</td><td>${r[9]}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="caption">스킬 4</p><div class="cards">${['거미 마왕 앞다리 내리찍기', '용암탄', '용암 폭발', 'draft_knight_lunge'].map((n, i) => `<div class="card" data-act="${i ? 'toast' : 'screen'}" data-arg="${i ? '시안: 예시 카드' : 'skill'}"><div class="thumb">${i ? '<span class="caption">그림 없음</span>' : '<canvas id="thumb-spider"></canvas>'}</div><b>${n}</b><span class="caption">스킬</span></div>`).join('')}</div>`
  return `<nav class="list-col" aria-label="거름"><span class="eyebrow" style="padding:0 8px 6px">스킬·이펙트</span>
      <button class="side-row" aria-current="true">전체 <span class="caption">9</span></button><button class="side-row">문제 있음 <span class="caption">0</span></button><button class="side-row">문제 없음 <span class="caption">9</span></button></nav>
    <main class="detail-col"><div class="lib-head"><div><div class="eyebrow">Sprite Lab</div><h1 class="h-page">스킬·이펙트</h1><p class="caption">타격 시점과 연출을 정하고 시험하기</p></div>
      <div class="sk-row"><button class="btn btn-text" data-act="toast" data-arg="시안: 자유 실험">자유 실험</button><button class="btn btn-ghost" data-act="screen" data-arg="effect">+ 새 이펙트</button><button class="btn btn-primary" data-act="screen" data-arg="new">+ 새 스킬</button></div></div>
      <div class="lib-tools"><input class="input" placeholder="이름 검색" style="width:240px"><select class="input" style="width:150px"><option>모든 종류</option></select><span class="grow"></span><span class="caption">스킬 4</span>
        <div class="seg-box"><button class="btn" data-act="listmode" data-arg="cards" ${pressed(S.list === 'cards')}>카드</button><button class="btn" data-act="listmode" data-arg="table" ${pressed(S.list === 'table')}>목록</button></div></div>
      ${body}</main>`
}

// ── 화면: 새 스킬 (S1) ─────────────────────────────────
function screenNew() {
  const d = S.newSkill
  return `<main class="new-sheet" aria-label="새 스킬">
    <button class="btn btn-text sk-back" data-act="screen" data-arg="list" style="align-self:flex-start">‹ 스킬·이펙트</button>
    <h1 class="sk-title">새 스킬</h1>
    <p class="secondary">공격 방식을 먼저 고르세요. 고른 방식에 맞는 시험 배치가 열립니다.</p>
    <div class="delivery" role="group" aria-label="공격 방식">${Object.entries(DELIVERY).map(([k, v]) => `<button class="dv" data-act="newdv" data-arg="${k}" ${pressed(d === k)}><b>${v.name}</b><span>${v.hint}</span></button>`).join('')}</div>
    <div class="fields"><label class="field"><span class="lbl">캐릭터</span><select class="input"><option>거미 마왕 (test)</option><option>기사</option></select></label>
      <label class="field"><span class="lbl">동작</span><select class="input"><option>attack · 8프레임</option><option>walk · 8프레임</option></select></label>
      <label class="field" style="grid-column:1/-1"><span class="lbl">이름</span><input class="input" value="거미 마왕 앞다리 내리찍기 2"></label></div>
    <p class="caption slot">${d ? `처음 열리는 시험 배치: ${d === 'melee' || d === 'dash' ? '앞발 안쪽에 기사 한 명, 끝 바로 바깥에 한 명' : d === 'projectile' ? '날아가는 길 중간에 벽, 그 뒤에 기사' : '범위 안과 밖에 기사 한 명씩'}` : ''}</p>
    <div class="btn-wrap"><button class="btn btn-primary" data-act="create" ${d ? '' : 'disabled'}>만들기</button>${d ? '' : '<span class="caption">공격 방식을 고르면 켜집니다</span>'}</div></main>`
}

// ── 화면: 스킬 ──────────────────────────────────────────
function summary() {
  const kx = X0 + S.previewD, f = contactFrame(kx), tm = timing(f == null ? null : START[f])
  const pre = START[S.activeStart], act = (S.activeEnd < 7 ? START[S.activeEnd + 1] : MOTION) - pre, rec = MOTION - pre - act
  return { pre, act, rec, meter: `${gf(pre)} / ${gf(act)} / ${gf(rec)}`, readyHit: Math.max(COOLDOWN, MOTION + S.staging.hitstop + RECOVERY), readyMiss: Math.max(COOLDOWN, MOTION + RECOVERY), contact: f, tm }
}
function headLine() {
  const sm = summary()
  const way = S.delivery ? DELIVERY[S.delivery].name : '<b>공격 방식 미정</b>'
  return `${way} · 판정 ${S.activeStart + 1}~${S.activeEnd + 1}번 · 맞는 프레임 ${S.hitFrame + 1} · 닿는 거리 ${reach()}px · 피해 ${S.staging.damage} · 다음 공격까지 ${sec(sm.readyMiss)}~${sec(sm.readyHit)}초 · 기본 장면에서만 검사함`
}
function screenSkill() {
  const views = [['app', '앱에서 미리 보기'], ['range', '공격 범위'], ['godot', 'Godot에서 맞는지 검사'], ['map', '맵에서 싸워 보기']]
  const badge = S.proposal ? '<div class="sk-badge" data-tone="turn" role="status">내 차례 · 에이전트 제안을 비교해 보세요</div>' : ''
  return `<main class="sk-sheet" aria-label="스킬 화면">
    <header class="sk-head"><div><button class="btn btn-text sk-back" data-act="screen" data-arg="list">‹ 스킬·이펙트</button>
      <h1 class="sk-title">거미 마왕 앞다리 내리찍기</h1><p class="sk-sub" id="headline">${headLine()}</p></div>${badge}</header>
    <div class="sk-body">
      <section class="sk-stage" aria-label="무대" id="stagecol">
        <div class="sk-toggles"><div class="sk-seg" role="group" aria-label="보기">${views.map(([id, l]) => `<button data-act="view" data-arg="${id}" ${pressed(S.view === id)}>${l}</button>`).join('')}</div>
          <div class="sk-seg sk-compare" role="group" aria-label="비교"><button ${pressed(true)}>지금 값</button><button ${S.proposal ? '' : 'disabled title="에이전트 제안이 오면 켜집니다"'} data-act="toast" data-arg="시안: 제안 상자는 공격 범위 보기에 겹쳐 보입니다">에이전트 제안</button><button disabled title="번갈아 보기는 앱에서 미리 보기에서 됩니다">번갈아 보기</button></div></div>
        ${S.view === 'app' ? viewApp() : S.view === 'range' ? viewRange() : S.view === 'godot' ? viewGodot() : viewMap()}
      </section>
      <aside class="sk-side" aria-label="다듬기" id="sidecol">${sideCol()}</aside>
    </div></main>`
}

function transport(prefix, playing, readout) {
  return `<div class="fx-transport"><button class="btn btn-icon" data-act="${prefix}-home" aria-label="처음">⏮</button><button class="btn btn-icon" data-act="${prefix}-prev" aria-label="이전 프레임">‹</button>
    <button class="btn btn-icon fx-play" data-act="${prefix}-play" aria-label="${playing ? '멈춤' : '재생'}">${playing ? '❚❚' : '▶'}</button><button class="btn btn-icon" data-act="${prefix}-next" aria-label="다음 프레임">›</button>
    <span class="fx-readout" id="${prefix}-readout">${readout}</span></div>`
}

// 앱에서 미리 보기: 무대 + 프레임 미터(S3) + 의도 + 타임라인(S4) + 조건 반복표(S5)
function previewScene() {
  const kx = X0 + (S.result === 'miss' ? 70 : S.previewD), f = contactFrame(kx), tm = timing(f == null ? null : START[f])
  return { kx, f, tm }
}
function viewApp() {
  const sc = previewScene()
  return `<div class="fx-stage-card"><div class="fx-stage-bar">공격자 <b>거미 attack</b> → 피격자 <b>기사 idle</b><span class="fx-skill-tag">스킬 <b>거미 마왕 앞다리 내리찍기</b></span><span class="grow"></span><span class="fx-tag">앱이 그린 미리보기 · 실제 계산 아님</span></div>
      <div class="fx-stage" id="stagewrap"><canvas id="stage" aria-label="스킬 미리보기 무대"></canvas></div>
      <div class="fx-stage-foot"><span>공격자 · test attack 156×80</span><span id="scale-note"></span><span>피격자 · knight idle 80×64</span></div>
      ${transport('p', S.playing, readoutP(sc))}</div>
    ${meter(sc)}
    <div class="fx-intent" id="intent">${intentCells(sc)}</div>
    ${timeline(sc)}
    <div class="sk-row"><span class="caption">피격자</span><select class="input" style="width:140px"><option>기사 knight</option></select>
      <div class="sk-seg" role="group" aria-label="결과">${[['hit', '맞음'], ['block', '막힘'], ['kill', '죽임'], ['miss', '빗나감']].map(([k, l]) => `<button data-act="result" data-arg="${k}" ${pressed(S.result === k)}>${l}</button>`).join('')}</div>
      <label class="caption"><input type="checkbox"> 합성 타격음</label></div>
    ${sweepTable()}`
}
function readoutP(sc) {
  const a = sc.tm.toAnim(S.t), f = frameOf(a), frozen = sc.f != null && S.t >= sc.tm.hit && S.t < sc.tm.hit + sc.tm.stop
  return `<b>프레임 ${f + 1}</b> /8 · ${fmt(Math.round(S.t))}/${fmt(sc.tm.total)}ms · 정지 ${frozen ? Math.round(S.t - sc.tm.hit) : 0}/${sc.tm.stop}ms`
}
function meter(sc) {
  const sm = summary(), hitF = sc.f == null ? null : gf(START[sc.f]), stopF = gf(sc.tm.stop), stunF = gf(STUN)
  const total = Math.max(gf(sm.pre) + gf(sm.act) + gf(sm.rec) + stopF, (hitF ?? 0) + stopF + stunF)
  const w = (n) => `${(n / total) * 100}%`
  const atk = `<div class="meter-seg pre" style="width:${w(gf(sm.pre))}">준비 ${gf(sm.pre)}</div><div class="meter-seg act" style="width:${w(gf(sm.act) + stopF)}">판정 ${gf(sm.act)}${stopF ? ` + 정지 ${stopF}` : ''}</div><div class="meter-seg rec" style="width:${w(gf(sm.rec))}">회복 ${gf(sm.rec)}</div>`
  const def = hitF == null ? `<div class="meter-seg none" style="width:100%">맞지 않음 · 피격자 줄 없음</div>`
    : `<div class="meter-seg none" style="width:${w(hitF)}"></div><div class="meter-seg stop" style="width:${w(stopF)}">정지 ${stopF}</div><div class="meter-seg stun" style="width:${w(stunF)}">경직 ${stunF}</div>`
  const ready = hitF == null ? sm.readyMiss : sm.readyHit
  const defFree = hitF == null ? null : START[sc.f] + sc.tm.stop + STUN
  const adv = defFree == null ? '맞힌 뒤 유불리 · 맞지 않아 셀 수 없음' : `맞힌 뒤 기사가 <b>${gf(ready - defFree)}프레임</b> 먼저 움직임 (거미 불리)`
  const why = ready === COOLDOWN ? '적은 값 그대로' : `적은 값 0.9초보다 동작 ${sec(MOTION)}${hitF == null ? '' : ` + 정지 ${sec(sc.tm.stop)}`} + 회복 ${sec(RECOVERY)}이 더 김`
  return `<div class="meter" aria-label="프레임 미터"><div class="meter-row"><span>프레임 미터</span><span class="caption">60프레임 = 1초 · 앱이 계산함</span></div>
    <div class="meter-row"><span>공격자</span><div class="meter-bar" id="meter-a">${atk}<i class="meter-cursor" id="mc-a"></i></div></div>
    <div class="meter-row"><span>피격자</span><div class="meter-bar" id="meter-d">${def}<i class="meter-cursor" id="mc-d"></i></div></div>
    <p class="meter-sum">${adv} · 다음 공격까지 <b>${sec(ready)}초</b> (${why})</p>
    <p class="meter-alt">${S.proposal ? '에이전트 제안 · 준비 20 / 판정 17 / 회복 17 · 첫 명중 5번(400ms)으로 늦어짐' : '에이전트 제안 없음'}</p></div>`
}
function intentCells(sc) {
  const a = sc.tm.toAnim(S.t), f = frameOf(a), phase = f < S.activeStart ? '준비' : isActive(f) ? '발동' : '회복'
  const frozen = sc.f != null && S.t >= sc.tm.hit && S.t < sc.tm.hit + sc.tm.stop
  const now = frozen ? '타격 정지 중 · 기사 번쩍임' : f <= 2 ? '앞다리 한 쌍을 높이 듦' : f === 3 ? '앞다리를 앞 아래로 내림' : f === 4 ? '두 앞발이 바닥을 찍음' : '앞다리를 거둠'
  const next = f < 3 ? '4번에 판정이 켜짐' : f < 4 ? '5번에 발이 바닥에 닿음' : f === 4 ? '6번에 판정이 꺼짐' : '동작 끝'
  return `<div class="fx-int-cell"><span class="caption">어떤 단계</span><b class="fx-int-phase">${phase}</b><span class="caption">프레임 ${f + 1} / 8</span></div>
    <div class="fx-int-cell"><span class="caption">지금 일어나는 일</span><b>${now}</b><span class="caption">설명: 5번 프레임에 두 앞발이 바닥을 찍을 때 맞힌다</span></div>
    <div class="fx-int-cell"><span class="caption">다음 변화</span><b>${next}</b></div>`
}
function timeline(sc) {
  const T = sc.tm.total, pct = (t) => `${(t / T) * 100}%`, at = (a) => sc.tm.toReal(a)
  const lanes = []
  const band = (l, r, cls, text, extra = '') => `<span class="fx-ev ${cls}" style="left:${pct(l)};width:${pct(Math.max(4, r - l))}" ${extra}><i>${text}</i></span>`
  lanes.push(['스킬 구간', band(0, at(START[S.activeStart]), 'ph-prep', '준비') + band(at(START[S.activeStart]), at(S.activeEnd < 7 ? START[S.activeEnd + 1] : MOTION), 'ph-hit', '판정') + band(at(S.activeEnd < 7 ? START[S.activeEnd + 1] : MOTION), T, 'ph-rec', '회복')])
  let frames = ''
  for (let i = 0; i < 8; i++) { const l = at(START[i]), r = at(START[i] + SP.dur[i]); frames += band(l, r, 'fx-frame', i + 1) }
  if (sc.f != null) frames += band(sc.tm.hit, sc.tm.hit + sc.tm.stop, 'fx-freeze', '정지')
  lanes.push(['프레임', frames])
  lanes.push(['동작 사건 · 시전', `<span class="fx-mark" style="left:${pct(at(START[4]))}"><i>발이 바닥에 닿음 (foot_down)</i></span>`])
  lanes.push(['명중', sc.f != null ? `<span class="fx-mark" style="left:${pct(sc.tm.hit)}"><i>기사 ${S.result === 'block' ? '막음' : S.result === 'kill' ? '죽음' : '맞음'} · 공격 1 · ${sc.f + 1}번 그림</i></span>` : '<span class="fx-lane-empty">명중 없음</span>'])
  const onHit = (lbl, w, text, cls = 'fx-band') => [lbl, sc.f != null ? band(sc.tm.hit, sc.tm.hit + w, cls, text) : '<span class="fx-lane-empty">빗나감에선 일어나지 않음</span>']
  lanes.push(onHit('타격 정지 · 맞음', sc.tm.stop, `${sc.tm.stop}ms`, 'fx-freeze'))
  lanes.push(onHit('피격 번쩍임 · 맞음', 90, '90ms'))
  lanes.push([`밀림 · 맞음`, sc.f != null ? band(sc.tm.hit + sc.tm.stop, sc.tm.hit + sc.tm.stop + 220, 'fx-band soft', `${S.staging.knockback}px`) : '<span class="fx-lane-empty">빗나감에선 일어나지 않음</span>'])
  lanes.push(onHit('흔들림 · 맞음', 200, '3px', 'fx-band soft'))
  lanes.push(['이펙트 · 발 닿음', band(at(START[4]), at(START[4]) + 300, 'fx-band', '거미 앞발 지면 충격 · 바닥점')])
  lanes.push(['소리 · 발 닿음', `<span class="fx-sound" style="left:${pct(at(START[4]))}"><i>쿵</i></span>`])
  lanes.push(['소리 · 맞음', sc.f != null ? `<span class="fx-sound" style="left:${pct(sc.tm.hit)}"><i>피격음</i></span>` : '<span class="fx-lane-empty">빗나감에선 일어나지 않음</span>'])
  const ticks = [0, 200, 400, 600, 800, 1000].filter((v) => v <= T).map((v) => `<span class="fx-tick" style="left:${pct(v)}">${v}</span>`).join('')
  return `<div class="fx-tl"><div class="fx-tl-head"><b class="h-card">타격과 연출</b><span class="caption">폭은 실제 시간 비례 · 빗금은 타격 정지 · 줄 이름 뒤는 붙는 사건</span><span class="grow"></span>
      <button class="mini-btn" data-act="toast" data-arg="시안: 조각 종류 · 이펙트 · 소리 · 타격 정지 · 흔들림 · 번쩍임">+ 조각 더하기 ▾</button><span class="wave">물결 3 · 끌기는 정적</span></div>
    <div class="fx-tl-body" id="tl">${lanes.map(([l, c]) => `<div class="fx-lane"><span class="fx-lane-lbl" title="${l}">${l}</span><div class="fx-lane-track">${c}</div></div>`).join('')}
      <div class="fx-lane fx-lane-ruler"><span class="fx-lane-lbl">ms</span><div class="fx-lane-track">${ticks}</div></div><i class="fx-tl-cursor" id="tl-cursor"></i></div></div>`
}
function sweepTable() {
  const ds = Array.from({ length: 13 }, (_, i) => i * 8), hps = [2, 30, 60]
  const head = `<div class="sk-row"><b class="h-card">조건 바꿔 돌리기</b><span class="caption">앱 계산 · 거리 0~96px, 8px 간격 × 기사 HP 3단계</span><span class="grow"></span><span class="wave">물결 3</span>
    ${S.sweep === 'running' ? '<span class="caption"><i class="spinner"></i>돌리는 중 39개</span>' : `<button class="btn btn-ghost" data-act="sweep">${S.sweep ? '다시 돌리기' : '돌리기'}</button>`}</div>`
  if (S.sweep !== 'done') return `<div class="sk-card" style="flex:none">${head}<p class="caption" style="min-height:150px">돌리기를 누르면 앱이 39번 계산해 거리별 맞음·빗나감을 표로 보입니다. 칸을 누르면 그 거리로 미리 봅니다.</p></div>`
  const cell = (d, hp) => { const hit = contactFrame(X0 + d) != null; return !hit ? '빗나감' : hp <= S.staging.damage ? '죽음' : '맞음' }
  let last = null; for (const d of ds) if (contactFrame(X0 + d) != null) last = d
  return `<div class="sk-card" style="flex:none">${head}<div class="tbl-wrap"><table class="tbl tight"><thead><tr><th>기사 HP \\ 거리</th>${ds.map((d) => `<th class="num">${d}</th>`).join('')}</tr></thead>
    <tbody>${hps.map((hp) => `<tr>${`<td>${hp}</td>`}${ds.map((d) => `<td class="num" data-act="sweepcell" data-arg="${d}" ${S.previewD === d && S.result !== 'miss' ? 'aria-selected="true"' : ''}>${cell(d, hp)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="caption">닿는 거리 ${reach()}px · ${last != null ? `${last + 8}px부터 빗나감` : '모든 거리에서 빗나감'} · 기사 자리 ${S.previewD}px로 미리 보는 중</p></div>`
}

// 공격 범위 (S2 · A1)
function viewRange() {
  const f = S.frame
  const cells = Array.from({ length: 8 }, (_, i) => { const ph = i < S.activeStart ? '준비' : isActive(i) ? '판정' : '회복'; return `<button class="frm" data-act="frame" data-arg="${i}" ${i === f ? 'aria-current="true"' : ''}><b>${i + 1}</b><span>${ph}${i === S.hitFrame ? ' · 맞는 프레임' : ''}</span></button>` }).join('')
  const diff = diffLine()
  return `<div class="fx-stage-card"><div class="fx-stage-bar">${S.tool === 'hurt' ? '<b>기사 idle의 맞는 범위</b> · 기사를 맞히는 모든 스킬에 쓰입니다' : `<b>거미 attack ${f + 1}번</b> · ${SP.dur[f]}ms · 판정 ${isActive(f) ? '켜짐' : '꺼짐'}`}<span class="grow"></span>
      ${S.viewMode === 'top' ? '<span>위보기 · 상자의 가로 = 앞으로 닿는 길이, 세로 = 좌우 폭 · 옆보기 상자를 위보기로 맞춰 읽음</span>' : ''}<span id="scale-note"></span>
      <label><input type="checkbox" data-in="onion" ${S.onion ? 'checked' : ''}> 앞 프레임 겹쳐 보기</label></div>
      <div class="fx-stage" id="stagewrap"><canvas id="stage" tabindex="0" aria-label="공격 범위 편집 무대. 끌어서 상자를 그리고, 화살표로 1px 옮깁니다"></canvas></div></div>
    <div class="tools"><span class="caption">도구</span><div class="sk-seg" role="group" aria-label="도구">${[['attack', '공격 범위 그리기'], ['hurt', '맞는 범위'], ['ground', '바닥점 찍기']].map(([k, l]) => `<button data-act="tool" data-arg="${k}" ${pressed(S.tool === k)}>${l}</button>`).join('')}</div>
      <span class="caption">← → 1px · Shift 4px</span><span class="grow"></span><button class="mini-btn" data-act="propose" ${S.proposal ? 'disabled' : ''}>부위에서 제안</button><span class="wave">A1 · 물결 3</span></div>
    <div class="frames" role="group" aria-label="프레임">${cells}</div>
    <div class="sk-row"><span class="caption">${f + 1}번 판정</span><button class="mini-btn" data-act="active" data-arg="on" ${isActive(f) ? 'disabled' : ''}>켜기</button><button class="mini-btn" data-act="active" data-arg="off" ${isActive(f) && S.activeStart !== S.activeEnd ? '' : 'disabled'}>끄기</button>
      <button class="mini-btn" data-act="hitframe" ${isActive(f) && f !== S.hitFrame ? '' : 'disabled'}>맞는 프레임으로</button><span class="caption">판정 구간은 이어져야 해서 양 끝에서만 늘리고 줄입니다</span></div>
    <p class="diff-line" id="diffline">${diff}</p>`
}
function diffLine() {
  const c = contactFrame(X0 + 50)
  if (!S.delivery) return '공격 방식을 고르면 기사에 닿는지 셉니다'
  if (c == null) return '<b>앞발 안쪽 기사(50px)에 닿지 않습니다</b> · 공격 범위나 기사 자리를 확인하세요'
  if (c < S.hitFrame) return `<b>${c + 1}번에도 기사에 닿습니다</b> · 설명은 “5번에 맞힌다” · 4번부터 맞아도 되는지는 사용자가 정합니다`
  return `기사에 처음 닿는 그림 ${c + 1}번 · 설명과 같음`
}

// Godot에서 맞는지 검사 (G1 · G2 · A3)
const CASES = [
  { id: 'in', name: '앞발 안쪽의 기사', knights: () => [{ id: 'A', x: X0 + 40, hp: 60 }] },
  { id: 'out', name: '앞발 끝 바깥의 기사', knights: () => [{ id: 'A', x: X0 + reach() + 13, hp: 60 }] },
  { id: 'wall', name: '벽을 등진 기사', knights: () => [{ id: 'A', x: X0 + 40, hp: 60 }], wall: () => X0 + 40 + 14 },
  { id: 'empty', name: '기사 없는 바닥', knights: () => [] }
]
function expectText(c) {
  const d = S.staging.damage
  if (c.id === 'in') return `한 번 맞고 HP ${d} 줄어듦`
  if (c.id === 'out') return 'HP 그대로, 밀리지 않음'
  if (c.id === 'wall') return S.staging.knockback ? `HP ${d} 줄어듦, 벽 앞에서 멈춤` : '—'
  return '명중 없음 · 빗나감 한 번 · 발이 바닥에 닿음 한 번'
}
function runResult(c) {
  const hit = c.knights().some((k) => contactFrame(k.x, true) != null)
  if (c.id === 'in') return hit ? { ok: true, text: `통과 · HP 60 → ${60 - S.staging.damage}`, app: '같음' } : { ok: false, text: '실패 · 맞지 않음', app: '같음' }
  if (c.id === 'out') return hit ? { ok: false, text: `실패 · 맞음 (HP ${60 - S.staging.damage})`, app: '같음' } : { ok: true, text: '통과', app: '같음' }
  if (c.id === 'wall') return !S.staging.knockback ? { na: true, text: '적용 불가 · 밀림이 0이라 벽을 시험할 수 없음', app: '—' } : hit ? { ok: false, text: '실패 · 벽을 3px 넘어감', app: '다름' } : { ok: false, text: '실패 · 맞지 않음', app: '같음' }
  return { ok: true, text: '통과', app: '같음' }
}
const sig = () => JSON.stringify([S.boxes, S.activeStart, S.activeEnd, S.staging, S.hurtSaved, S.delivery])
function viewGodot() {
  const G = S.godot, running = G.state === 'running', stale = G.results && G.sig !== sig()
  if (!S.delivery) return `<div class="sk-card"><b class="h-card">이 스킬로 검사</b><p class="caption">공격 방식을 정하면 상황이 만들어집니다. 오른쪽 위 카드에서 고르세요.</p>
    <div class="btn-wrap"><button class="btn btn-ghost" disabled>Godot로 검사</button><span class="caption">공격 방식을 고르면 켜집니다</span></div>
    <button class="fold-btn" data-act="common">공통 전투 규칙 6건 · 고정 시험 스킬로 돌 수 있음 ${G.common ? '접기' : '펼치기'} ›</button>${G.common ? commonList() : ''}</div>`
  const rows = CASES.map((c, i) => {
    const r = G.results?.[i], res = !r ? (running && G.progress > i ? '' : '실행 전') : r.na ? `<span class="caption">${r.text}</span>` : r.ok ? r.text : `<span class="badge badge-attention">실패</span> <span class="result-fail">${r.text.replace('실패 · ', '')}</span>`
    return `<tr data-act="case" data-arg="${i}" ${G.sel === i ? 'aria-selected="true"' : ''}><td><b>${c.name}</b></td><td>${expectText(c)}</td><td>${res}</td><td class="mono">skill-2</td><td>${r ? (r.app === '다름' ? '<button class="mini-btn" data-act="appdiff" data-arg="' + i + '">다름 ›</button>' : r.app) : ''}</td></tr>`
  }).join('')
  const kn = CASES[G.sel].knights(), ev = events(kn)
  return `<div class="check-head"><b class="h-card">이 스킬로 검사</b><span class="caption">거미 마왕 앞다리 내리찍기 (skill-2)</span><span class="grow"></span>
      <span class="caption">실행할 곳</span><select class="input" style="width:200px" aria-label="실행할 곳"><option>Workbench 기본 장면</option><option disabled>내 게임의 전투 장면 · 게임과 연결을 마치면 켜집니다</option></select>
      ${running ? `<span class="caption"><i class="spinner"></i>Godot 실행 중 ${G.progress}/4</span><button class="btn btn-text" data-act="cancel">취소</button>` : '<button class="btn btn-ghost" data-act="run">Godot로 검사</button>'}</div>
    <p class="caption slot">${stale ? '<b style="color:#fff">스킬을 고친 뒤의 결과가 아님</b> · 다시 검사하세요' : G.results ? '기본 장면에서 검사함 · 방금 · 결과는 Godot에서 잼' : '아직 검사하지 않았습니다'}</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>상황</th><th>기대 (내가 적음)</th><th>결과 (Godot에서 잼)</th><th>쓴 스킬</th><th>앱 계산</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="sk-row"><span class="caption">${G.saved ? '저장한 배치 · 스킬 폴더 checks.json' : '기본 배치 · 이번 실행에만 씀'}</span>${G.saved ? '' : '<button class="mini-btn" data-act="savecases">이 배치와 기대 저장</button>'}
      <button class="mini-btn" data-act="toast" data-arg="시안: 상황 더하기는 무대에서 기사를 옮겨 만듭니다">+ 상황 더하기</button><button class="sk-link" data-act="toast" data-arg="시안: 오른쪽 열에 기대 고치기 카드가 열립니다">기대 문장 고치기 ›</button></div>
    <button class="fold-btn" data-act="common">공통 전투 규칙 6건 · ${G.results ? '모두 통과' : '실행 전'} · 검사 장치 점검용, 내 스킬과 무관 · ${G.common ? '접기' : '펼치기'} ›</button>${G.common ? commonList() : ''}
    <div class="fx-stage-card"><div class="fx-stage-bar"><b>${CASES[G.sel].name}</b> · 옆보기 · ${G.results ? 'Godot 결과를 앱이 다시 그림' : '실행 전 배치'}<span class="grow"></span><span id="scale-note"></span></div>
      <div class="fx-stage" id="stagewrap"><canvas id="stage" aria-label="검사 장면"></canvas></div>${transport('g', S.gPlaying, readoutG(ev))}</div>
    ${eventsBox(ev, kn, G.sel === 2 && G.results ? 'Godot: 벽을 3px 넘어 멈춤 · 앱은 벽 앞에서 멈춤 (앱 계산과 다름)' : G.results ? 'Godot 결과와 같음' : '앱이 계산함 · Godot 실행 전')}
    ${agentCases()}`
}
function commonList() { return `<div class="common-list">${['거리 안 · 피해 10 한 번', '거리 밖 · 피해와 밀림 없음', '벽 앞 · 벽 앞에서 멈춤', '경직 · 경직 중 행동 못 함', '사망 · HP 0 뒤 사망 유지', '프롭 · 프롭 충돌면을 넘지 않음'].map((t) => `<span>${S.godot.results ? '✓' : '·'} ${t}</span>`).join('')}<span class="caption">고정 시험 스킬(probe-dash, 피해 10)로 돕니다</span></div>` }
function readoutG(ev) { return `${fmt(Math.round(S.gt))}ms · 게임 프레임 ${gf(S.gt)}` }
function eventsBox(ev, knights, godotLine) {
  const sel = S.ev != null ? ev.list[clamp(S.ev, 0, ev.list.length - 1)] : null
  const [a, b] = pickText(sel, { tm: ev.tm, knights })
  const hpLine = knights[0] ? hpGraph(ev, knights[0]) : '<span class="caption">기사 없음 · 값 그래프 없음</span>'
  return `<div class="events" aria-label="사건 줄"><div class="ev-chips">${ev.list.map((e, i) => `<button class="ev-chip" data-act="ev" data-arg="${i}" ${pressed(S.ev === i)}>${e.label} · ${fmt(Math.round(e.t))}ms</button>`).join('')}</div>
    <div class="ev-pick"><div>${a}</div><div>${b}</div><div class="caption">${sel ? godotLine : ''}</div></div>
    <div class="ev-graph"><span>값 · 기사 ${knights[0]?.id ?? ''} HP</span>${hpLine}</div></div>`
}
function hpGraph(ev, k) {
  const T = 1400, h = ev.hits.find((x) => x.k.id === k.id), hx = h ? (ev.tm.toReal(START[h.f]) / T) * 300 : null
  const y0 = 8, y1 = h ? 26 : 8
  return `<svg viewBox="0 0 300 34" preserveAspectRatio="none" aria-label="HP 그래프"><path d="M0 ${y0} H${hx ?? 300}${hx != null ? ` V${y1} H300` : ''}" stroke="#d4d4d5" fill="none" stroke-width="1" vector-effect="non-scaling-stroke"/>
    <text x="2" y="${y0 - 1}" fill="#a3a3a3" font-size="7">${k.hp}</text>${h ? `<text x="${hx + 3}" y="${y1 - 2}" fill="#a3a3a3" font-size="7">${k.hp - S.staging.damage}</text>` : ''}<line id="hp-cursor" x1="0" x2="0" y1="0" y2="34" stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>`
}
function agentCases() {
  return `<div class="sk-card" style="flex:none"><div class="sk-card-head"><b class="sk-card-title">에이전트가 찾은 배치 3 · 거미 설명 기준</b><span class="wave">A3 · 물결 4 · 정적</span></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>상황</th><th>노린 것</th><th>결과</th><th></th></tr></thead><tbody>
    <tr><td>4번에만 앞발과 겹치는 기사</td><td>너무 이른 명중</td><td><span class="badge badge-attention">실패</span> 4번에 HP 2 줄어듦 (설명은 5번)</td><td><button class="mini-btn" data-act="toast" data-arg="시안: 이 배치를 G1 표에 넣습니다">검사에 넣기</button></td></tr>
    <tr><td>두 앞발에 함께 겹치는 기사</td><td>피해 두 번</td><td>통과 · 한 번만 줄어듦</td><td><button class="mini-btn" data-act="toast" data-arg="시안: 이 배치를 G1 표에 넣습니다">검사에 넣기</button></td></tr>
    <tr><td>앞발 밖 · 점은 닿는 자리</td><td>잘못된 방식</td><td>통과</td><td><button class="mini-btn" data-act="toast" data-arg="시안: 이 배치를 G1 표에 넣습니다">검사에 넣기</button></td></tr></tbody></table></div>
    <div class="sk-row"><span class="caption">실패한 배치에서 할 일</span><button class="mini-btn" data-act="view" data-arg="range">공격 범위 고치기</button><button class="mini-btn" data-act="toast" data-arg="시안: 설명을 '4번부터 맞힌다'로 고칩니다 · 사용자가 정할 일">4번부터 맞아도 됨 · 설명 고치기</button></div>
    <p class="caption">검사 품질: 망친 사본 2개 중 2개를 잡음 (방식을 투사체로 바꾼 사본, 피해를 두 배로 한 사본)</p></div>`
}

// 맵에서 싸워 보기 (G4 · G2)
function mapKnights() { return S.viewMode === 'top' ? [{ id: 'A', x: 112, y: 100, hp: 60 }, { id: 'B', x: 190, y: 100, hp: 60 }, { id: 'C', x: 112, y: 150, hp: 60 }] : [{ id: 'A', x: X0 + 40, hp: 60 }, { id: 'B', x: X0 + 90, hp: 60 }] }
function topContact(k) { // 위보기: 상자의 가로 = 앞으로 닿는 길이, 세로 = 좌우 폭(가운데에 맞춰 읽음), 맞는 범위는 16×16
  if (!S.delivery) return null
  for (let f = S.activeStart; f <= S.activeEnd; f++) for (const b of boxesAt(f)) { const r = { x: 70 + b.x, y: 100 - b.h / 2, w: b.w, h: b.h }; if (overlap(r, { x: k.x - 8, y: k.y - 8, w: 16, h: 16 })) return f }
  return null
}
function viewMap() {
  const kn = mapKnights(), ev = S.viewMode === 'top' ? topEvents(kn) : events(kn)
  const head = !S.delivery ? '<b>공격 방식 미정</b> · 옛 기본값(투사체)으로 재생' : `${S.viewMode === 'top' ? '위보기' : '옆보기'} · 판정은 공격 범위 상자${S.viewMode ? '' : ' · 게임 시점 설정 없음, 기본 옆보기'}`
  return `<div class="sk-row"><button class="btn btn-ghost" data-act="toast" data-arg="시안: 같은 맵·대상·스킬로 Godot 창을 엽니다">Godot에서 직접 싸워 보기</button><span class="caption">같은 맵·대상·스킬로 Godot 창을 엽니다.</span></div>
    <button class="sk-link" data-act="toast" data-arg="시안: 대상·방어·지형 편집">맵 장면 자세히 고치기 (대상·방어·지형)</button>
    <div class="fx-stage-card"><div class="fx-stage-bar">${head}<span class="grow"></span>${S.viewMode === 'top' ? '<span>옆보기 상자를 위보기로 맞춰 읽음</span>' : ''}<span id="scale-note"></span></div>
      <div class="fx-stage" id="stagewrap"><canvas id="stage" aria-label="맵 전투 재생"></canvas></div>${transport('m', S.mPlaying, `${fmt(Math.round(S.mt))}ms · 게임 프레임 ${gf(S.mt)}`)}</div>
    ${eventsBox(ev, kn, '앱이 계산함 · Godot 창에서 싸운 기록은 G3 입력 표로 고칩니다')}`
}
function topEvents(kn) {
  const hits = kn.map((k) => ({ k, f: topContact(k) })).filter((h) => h.f != null)
  const tm = timing(hits.length ? START[hits[0].f] : null)
  const list = [{ kind: 'cast', t: 0, label: '시전 1' }, ...hits.map((h) => ({ kind: 'hit', t: tm.toReal(START[h.f]), label: `기사 ${h.k.id} 맞음`, frame: h.f, k: { ...h.k, x: X0 + 40 } })),
    ...(S.delivery ? [{ kind: 'motion', t: tm.toReal(START[4]), label: '발이 바닥에 닿음', frame: 4 }] : []), ...(hits.length ? [] : [{ kind: 'miss', t: tm.toReal(START[Math.min(7, S.activeEnd + 1)]), label: '빗나감' }]), { kind: 'ready', t: tm.ready, label: '다시 시전 가능' }]
  return { list: list.sort((a, b) => a.t - b.t), tm, hits }
}

// 오른쪽 열
function sideCol() {
  const legacy = !S.delivery ? `<section class="sk-card" aria-label="공격 방식"><b class="sk-card-title">공격 방식 미정</b>
      <p class="sk-said">이 스킬은 공격 방식이 적혀 있지 않습니다. 맵 시험은 전에 쓰던 투사체로 돌았습니다. 방식을 고르면 그 방식으로 시험합니다.</p>
      <div class="delivery" style="grid-template-columns:repeat(2,minmax(0,1fr))">${Object.entries(DELIVERY).map(([k, v]) => `<button class="dv" data-act="pickdv" data-arg="${k}"><b>${v.name}</b><span>${v.hint}</span></button>`).join('')}</div>
      <p class="caption">전진 6px이 적혀 있습니다 · 돌진해서 때림이면 이 값을 씁니다. 파일은 고르기 전엔 바꾸지 않습니다.</p></section>` : ''
  const proposal = S.proposal ? `<section class="sk-card" aria-label="바뀐 곳"><div class="sk-card-head"><b class="sk-card-title">바뀐 곳 2개 · 부위에서 제안</b><span class="wave">A1</span></div>
      <ul class="caption" style="display:grid;gap:2px"><li>공격 1 · 상자 1 (4~5번) → 4번 상자 x 22 y −60 20×12 (앞다리가 위에 있음)</li><li>공격 1 · 5번 상자 x 14 y −14 26×14 (앞발 끝 바닥)</li></ul>
      <p class="caption">공격 범위 보기에 '제안' 글자가 붙은 상자로 겹쳐 보입니다. 받으면 첫 명중이 5번(400ms)으로 늦어집니다.</p>
      <div class="sk-row"><button class="btn btn-primary" data-act="accept">제안 받기</button><button class="btn btn-ghost" data-act="reject">버리기</button></div></section>` : ''
  return `${legacy}${proposal}
    <section class="sk-card" aria-label="에이전트와 다듬기"><b class="sk-card-title">에이전트와 다듬기</b><p class="caption">아직 요청이 없습니다. 바꾸고 싶은 점을 적으면 에이전트가 값을 고쳐 제안합니다.</p>
      <input class="input" placeholder="예: 맞는 순간이 가볍다. 묵직하게."><button class="btn btn-ghost" style="align-self:flex-start" data-act="toast" data-arg="시안: 요청 저장">요청</button></section>
    <section class="sk-card" aria-label="값 직접 고치기"><div class="sk-card-head"><b class="sk-card-title">값 직접 고치기</b><span class="caption">저장됨</span></div>
      ${valueRow('hitstop', '타격 정지', 'ms')}${valueRow('knockback', '밀림', 'px')}${valueRow('damage', '피해량', '')}
      <button class="sk-link" data-act="toast" data-arg="시안: 모든 값 창 (공격 방식이 첫 묶음)">모든 값 펼치기 (공격 방식, 맞는 프레임, 이펙트, 소리)</button></section>
    ${rangeCard()}
    <section class="sk-card" aria-label="그림으로 읽은 공격"><div class="sk-card-head"><b class="sk-card-title">그림으로 읽은 공격</b><span class="wave">A2 · 물결 3 · 정적</span></div>
      <p class="caption">11-24 20:30 · 맵 재생 캡처 6장 · 계획을 모르는 다른 모델이 읽음</p>
      <p><span class="caption">읽은 말</span><br>“멀리서 주황 점을 쏜다. 4번쯤 맞는다.”</p>
      <p><span class="caption">스킬 설명</span><br>“앞다리 한 쌍으로 바로 앞을 내리찍는다. 5번에 맞힌다.”</p>
      <p><span class="caption">다름</span><br><b>공격 방식</b> (쏨 ↔ 직접 때림) · <b>맞는 때</b> (4번 ↔ 5번)</p>
      <div class="sk-row"><button class="sk-link" data-act="toast" data-arg="시안: 캡처 6장을 떠 있는 창으로">캡처 보기 ›</button><button class="mini-btn" data-act="toast" data-arg="시안: 다시 읽기">다시 읽기</button></div></section>`
}
function valueRow(key, label, unit) { return `<label class="sk-value"><span>${label}</span><span class="sk-value-input"><input class="input" type="number" data-in="staging" data-key="${key}" value="${S.staging[key]}">${unit ? `<span class="caption">${unit}</span>` : ''}</span></label>` }
function rangeCard() {
  if (S.delivery === 'projectile' || S.delivery === 'area') return `<section class="sk-card"><b class="sk-card-title">공격 물체</b><p class="caption">${DELIVERY[S.delivery].name}은 상자가 없고 공격 물체의 원으로 맞힙니다.</p>
    <div class="sk-value"><span>반경</span><span class="caption">10px</span></div><div class="sk-value"><span>수명</span><span class="caption">900ms</span></div><div class="sk-value"><span>날아가는 몸통 이펙트</span><span class="caption">없음 · 점으로 표시</span></div></section>`
  const groups = [...new Set(S.boxes.map((b) => b.group))].sort()
  const outOfRange = (b) => b.from < S.activeStart || b.to > S.activeEnd
  const rows = groups.map((g) => `<div class="caption" style="color:var(--pearl)">공격 ${g} · 같은 적에게 한 번</div>` + S.boxes.filter((b) => b.group === g).map((b) => {
    const n = S.boxes.indexOf(b) + 1, span = b.from === b.to ? `${b.from + 1}번` : `${b.from + 1}~${b.to + 1}번`
    return `<div class="box-row" ${S.selBox === b.id ? 'aria-current="true"' : ''} data-act="selbox" data-arg="${b.id}"><span class="lbl">상자 ${n}</span><span>${span}</span><span class="vals" data-vals="${b.id}">x ${b.x}  y ${b.y}  폭 ${b.w}  높이 ${b.h}</span>
      <span>${b.from !== b.to && S.frame >= b.from && S.frame <= b.to ? `<button class="mini-btn" data-act="split" data-arg="${b.id}">${S.frame + 1}번만 따로</button>` : ''}<button class="mini-btn" data-act="delbox" data-arg="${b.id}" ${S.boxes.length > 1 ? '' : 'disabled'}>지우기</button></span></div>
      ${outOfRange(b) ? `<p class="sk-problem caption" style="color:#fff">${b.to + 1 > S.activeEnd + 1 ? b.to + 1 : b.from + 1}번은 판정이 꺼져 있습니다 · 상자 구간을 줄이세요 (저장 막힘)</p>` : ''}`
  }).join('')).join('')
  const g = groundAt(S.frame), firstG = S.ground[0]
  const hurtChanged = JSON.stringify(S.hurt) !== JSON.stringify(S.hurtSaved)
  return `<section class="sk-card" aria-label="공격 범위"><div class="sk-card-head"><b class="sk-card-title">공격 범위</b><span class="caption">${S.boxes.some(outOfRange) ? '저장 못 함 · 판정 구간 밖 상자' : '저장됨'}</span></div>
    ${rows}
    <div class="sk-row"><button class="mini-btn" data-act="addbox" ${isActive(S.frame) ? '' : 'disabled'}>+ 이 공격에 상자 더하기 (${S.frame + 1}번)</button><button class="mini-btn" data-act="addgroup" ${isActive(S.frame) ? '' : 'disabled'}>+ 새 공격 (따로 피해)</button></div>
    <div class="sk-value"><span>맞는 범위 · 기사 idle</span><span class="caption" id="hurt-vals">${S.hurt.w}×${S.hurt.h}${hurtChanged ? ' · 저장 전' : S.hurtNote ? '' : ' (기본값 · 기사 동작에 아직 없음)'}</span></div>
    <button class="sk-link" data-act="edithurt">기사 동작에서 고치기 ›</button>
    <div class="sk-value"><span>바닥점</span><span class="caption">${firstG ? `${firstG.frame + 1}번부터 x ${firstG.x}  y ${firstG.y}${firstG.frame > 0 ? ` (${firstG.frame}번까지는 발밑)` : ''}` : '없음 · 발밑 가운데 사용'}</span></div>
    <div class="confirm-slot">${hurtChanged ? `<span><b>등록 캐릭터 파일을 고칩니다</b> · knight/asset.json idle 맞는 범위 · 기사를 맞히는 모든 스킬에 쓰임</span><div class="sk-row"><button class="btn btn-ghost" data-act="savehurt">저장</button><button class="btn btn-text" data-act="reverthurt">되돌리기</button></div>`
      : `<span class="caption">${S.hurtNote ?? '맞는 범위를 고치면 여기서 한 번 확인하고 저장합니다.'}</span>`}</div></section>`
}

// ── 화면: 이펙트 (E1 · E2 · E4 · E3 · E5) ────────────────
function screenEffect() {
  const L = E.layers[E.sel]
  return `<main class="sk-sheet" aria-label="이펙트 화면"><header class="sk-head"><div><button class="btn btn-text sk-back" data-act="screen" data-arg="list">‹ 스킬·이펙트</button>
      <h1 class="sk-title">거미 앞발 지면 충격</h1><p class="sk-sub">이펙트 · 층 ${E.layers.length}개 · 쓰는 스킬 1개 (거미 마왕 앞다리 내리찍기)</p></div></header>
    <div class="sk-body"><section class="sk-stage" aria-label="무대" id="stagecol">
      <div class="fx-stage-card"><div class="fx-stage-bar"><div class="sk-seg" role="group" aria-label="보기">${[['orig', '원본 크기'], ['stage', '거미와 기사'], ['floor', '게임 바닥']].map(([k, l]) => `<button data-act="eview" data-arg="${k}" ${pressed(E.view === k)}>${l}</button>`).join('')}</div>
        <span class="grow"></span>${E.view !== 'orig' ? `<div class="sk-seg" role="group" aria-label="결과">${[['empty', '빈 바닥'], ['hit', '기사 명중']].map(([k, l]) => `<button data-act="escene" data-arg="${k}" ${pressed(E.scene === k)}>${l}</button>`).join('')}</div>` : ''}<span id="scale-note"></span></div>
        <div class="fx-stage" id="stagewrap"><canvas id="stage" aria-label="이펙트 무대"></canvas></div>
        <div class="fx-stage-foot"><span>${E.view === 'orig' ? '가운데 십자 = 붙는 자리 · 층의 기준점을 한곳에 모아 1배로 보임' : '스킬 거미 마왕 앞다리 내리찍기 · 실제 시점·기준점으로 재생'}</span><span>${E.view === 'floor' ? '예시 바닥 · 등록 맵이 있으면 그 타일' : ''}</span></div>
        ${transport('e', E.playing, `${fmt(Math.round(E.t))}ms`)}</div>
      ${layerTimeline()}
      ${bakeRows()}
      <div class="sk-card" style="flex:none"><div class="sk-card-head"><b class="sk-card-title">새 이펙트 종류</b><span class="wave">E5 · 물결 3 · 정적</span></div>
        <div class="chips">${['충격파 고리', '바닥 먼지', '반짝임·파편', '이동 잔상', '프레임 이미지', '휘두르기 궤적', '충격선', '투사체 몸통', '투사체 꼬리'].map((n, i) => `<button class="chip" ${pressed(i === 5)}>${n}</button>`).join('')}</div>
        <p class="caption">휘두르기 궤적 · 칼끝이 지나간 호를 그립니다. 무기와 다른 층(fx.이름)에 둡니다. 캐릭터에 거는 찌그러짐·떨림·색 덧칠은 스킬의 연출 조각으로 더합니다(계약에 아직 없음).</p></div>
    </section>
    <aside class="sk-side" aria-label="다듬기">${layerCard()}${paramsCard(L)}${colorCard(L)}</aside></div></main>`
}
function triggerT(L, hitT) { const tm = timing(hitT); return L.trigger === '맞음' ? (hitT == null ? null : tm.hit) : tm.toReal(START[4]) }
function effectTiming() { const hit = E.scene === 'hit' && E.view !== 'orig' ? START[contactFrame(X0 + 50) ?? 4] : null; return { hit, tm: timing(hit) } }
function layerTimeline() {
  const { hit, tm } = effectTiming(), T = E.view === 'orig' ? 700 : tm.total, base = E.view === 'orig' ? 0 : null
  const pct = (t) => `${(t / T) * 100}%`
  const lanes = E.layers.map((L) => {
    const t0 = base ?? triggerT(L, hit)
    if (L.trigger === '맞음' && E.scene !== 'hit' && E.view !== 'orig') return [L.name, '<span class="fx-lane-empty">이번 재생엔 피격자가 없어 나오지 않음</span>']
    const s = (t0 ?? 0) + L.delay
    return [L.name, `<span class="fx-ev fx-band" style="left:${pct(s)};width:${pct(L.p.life)}"><i>${L.trigger}${L.delay ? ` +${L.delay}ms` : ''} · ${L.p.life}ms</i></span>`]
  })
  return `<div class="fx-tl"><div class="fx-tl-head"><b class="h-card">층 시간</b><span class="caption">${E.view === 'orig' ? '원본 크기에선 모든 층이 0ms에 시작' : '사건 시각 기준 · 폭은 실제 시간 비례'}</span></div>
    <div class="fx-tl-body">${lanes.map(([l, c]) => `<div class="fx-lane"><span class="fx-lane-lbl">${l}</span><div class="fx-lane-track">${c}</div></div>`).join('')}<i class="fx-tl-cursor" id="tl-cursor"></i></div></div>`
}
function bakeRows() {
  const rows = E.layers.map((L) => {
    if (L.ramp.some((s) => s.pal === 'target')) return `<div class="sk-value"><span>층 ${E.layers.indexOf(L) + 1} ${L.name}</span><span class="caption">굽지 않음 · 피격자 색을 읽어 게임에서 그림</span></div>`
    const n = Math.ceil(L.p.life * 60 / 1000), cell = L.kind === 'ring' ? `${Math.ceil(L.p.r1 * 2 + 4)}×${Math.ceil(L.p.r1 * 2 * L.p.squash / 100 + 4)}` : '40×16'
    return `<div class="sk-value"><span>층 ${E.layers.indexOf(L) + 1} ${L.name}</span><span class="caption">${n}칸 · 칸 ${cell} · 기준점 가운데 아래 · ${L.p.life}ms</span></div>`
  }).join('')
  return `<div class="sk-card" style="flex:none"><div class="sk-card-head"><b class="sk-card-title">굽기</b><span class="wave">E3 · 물결 3 · 정적</span></div>
    <div class="sk-row"><span class="caption">시드</span><input class="input" style="width:64px" value="42"><button class="btn btn-ghost" data-act="toast" data-arg="시안: 층마다 PNG 시트와 SpriteFrames(.tres)를 굽습니다">Godot용 시트 굽기</button><span class="caption">마지막으로 구움 11-24 20:10 · 지금 값과 같음</span></div>
    ${rows}<div class="sk-row"><button class="sk-link" data-act="toast" data-arg="시안: 1배 보기">1배로 보기</button><button class="sk-link" data-act="toast" data-arg="시안: 파일 위치">파일 위치</button><button class="sk-link" data-act="toast" data-arg="시안: Aseprite로 열기">Aseprite로 열기</button></div></div>`
}
function layerCard() {
  return `<section class="sk-card" aria-label="층"><div class="sk-card-head"><b class="sk-card-title">층</b><span class="caption">저장됨</span></div>
    <div class="tbl-wrap"><table class="layers"><thead><tr><th>재료</th><th>시작</th><th>기준점</th><th>움직임 · 캐릭터</th><th></th></tr></thead><tbody>
    ${E.layers.map((L, i) => `<tr class="${i === E.sel ? 'sel' : ''}" data-act="layer" data-arg="${i}"><td>${i + 1} ${L.name}</td><td>${L.trigger}${L.delay ? ` +${L.delay}ms` : ''}</td><td>${L.anchor}</td><td>${L.follow} · ${L.order < 0 ? '뒤' : '앞'}</td>
      <td><button class="mini-btn" data-act="lup" data-arg="${i}" ${i ? '' : 'disabled'} aria-label="위로">↑</button> <button class="mini-btn" data-act="ldown" data-arg="${i}" ${i < E.layers.length - 1 ? '' : 'disabled'} aria-label="아래로">↓</button></td></tr>`).join('')}</tbody></table></div>
    <div class="sk-row"><button class="mini-btn" data-act="toast" data-arg="시안: 새 재료 또는 다른 이펙트에서 복사">+ 층 더하기</button><span class="caption">다른 이펙트에서 가져오면 값을 복사해 담습니다 · 행 순서 = 그리는 순서 · 남음 = 시작 자리에 고정, 따라감 = 붙은 것을 따라감</span></div></section>`
}
function paramsCard(L) {
  const rows = PARAMS[L.kind].map(([k, label, unit, mn, mx]) => `<div class="fx-prm"><span class="fx-prm-lbl">${label}</span><input type="range" min="${mn}" max="${mx}" value="${L.p[k]}" data-in="eparam" data-key="${k}" aria-label="${label}">
    <input class="input fx-num" type="number" min="${mn}" max="${mx}" value="${L.p[k]}" data-in="eparam" data-key="${k}" aria-label="${label} 값"><span class="fx-unit">${unit}</span></div>`).join('')
  return `<section class="sk-card" aria-label="값 직접 고치기"><div class="sk-card-head"><b class="sk-card-title">값 직접 고치기 · 층 ${E.sel + 1} ${L.name}</b><span class="caption">저장됨</span></div>${rows}
    <div class="fx-prm"><span class="fx-prm-lbl">시간 곡선</span><div class="sk-row"><button class="fx-curve-btn" data-act="curve" data-arg="size" ${pressed(E.curve === 'size')}>크기 ${L.size ? '∿ 곡선' : '기본 모양'}</button><button class="fx-curve-btn" data-act="curve" data-arg="opacity" ${pressed(E.curve === 'opacity')}>진하기 ${L.opacity ? '∿ 곡선' : '기본 모양'}</button></div><span></span><span></span></div>
    ${curveEditor(L)}<p class="caption">여기서 고치면 이 이펙트를 쓰는 스킬 1개가 모두 바뀝니다.</p></section>`
}
function curveEditor(L) {
  const key = E.curve, c = L[key]
  const px = (t) => 10 + t * 260, py = (v) => 86 - v * 70
  const life = L.p.life
  let text
  if (!c) text = `기본 모양 · ${key === 'size' ? (L.kind === 'ring' ? '빠르게 퍼졌다 느려짐' : '일정하게 커짐') : '빠르게 옅어짐'} <button class="mini-btn" data-act="mkcurve">곡선 만들기</button>`
  else {
    const real = L.kind === 'ring' && key === 'size' ? ` → 실제 ${L.p.r0} · ${Math.round(L.p.r0 + (L.p.r1 - L.p.r0) * c.v)} · ${L.p.r1}px` : ''
    text = `점 0ms ×0 · ${Math.round(c.t * life)}ms ×${c.v.toFixed(2)} · ${life}ms ×1.0${real} <button class="mini-btn" data-act="rmcurve">기본 모양으로</button>`
  }
  const path = c ? `M${px(0)} ${py(0)} L${px(c.t)} ${py(c.v)} L${px(1)} ${py(1)}` : `M${px(0)} ${py(0)} ${Array.from({ length: 21 }, (_, i) => { const p = i / 20; return `L${px(p)} ${py(key === 'size' ? 1 - (1 - p) ** 2 : p * p)}` }).join(' ')}`
  return `<div class="curve"><svg id="curve" viewBox="0 0 280 96" aria-label="${key === 'size' ? '크기' : '진하기'} 곡선">
      <line x1="10" x2="270" y1="86" y2="86" stroke="#262626"/><line x1="10" x2="270" y1="16" y2="16" stroke="#262626"/>
      <path d="${path}" stroke="#fff" fill="none" stroke-width="1.5"/>
      ${c ? `<circle cx="${px(0)}" cy="${py(0)}" r="3" fill="#a3a3a3"/><circle cx="${px(1)}" cy="${py(1)}" r="3" fill="#a3a3a3"/><circle id="mid" cx="${px(c.t)}" cy="${py(c.v)}" r="6" fill="#fff" style="cursor:grab"/>` : ''}
      <text x="12" y="12" fill="#737373" font-size="9">×1.0</text><text x="226" y="94" fill="#737373" font-size="9">${life}ms</text></svg>
    <span class="curve-text">${text}</span><span class="caption">실제 크기 띠 · 시간 순 (1배 그림을 2배로)</span><canvas class="strip" id="strip"></canvas></div>`
}
function colorCard(L) {
  const sw = (list, pal) => `<div class="sw-row">${list.map((h, i) => `<button class="sw" style="background:${h}" title="${pal === 'game' ? `게임 팔레트 ${i + 1}번` : pal === 'attacker' ? `공격자 ${i + 1}번` : `피격자 ${i + 1}번`} ${h}" data-act="swatch" data-arg="${pal}:${i}"></button>`).join('')}</div>`
  return `<section class="sk-card" aria-label="색"><div class="sk-card-head"><b class="sk-card-title">색 · 층 ${E.sel + 1}</b><span class="caption">저장됨</span></div>
    <div class="ramp">${L.ramp.map((s, i) => `<button class="stop" data-act="stop" data-arg="${i}" ${pressed(E.stop === i)}><i style="background:${stopColor(s)}"></i>${i ? '끝' : '처음'}</button>${i < L.ramp.length - 1 ? '<span class="caption">→</span>' : ''}`).join('')}<span class="caption">고른 칸: ${stopName(L.ramp[E.stop])}</span></div>
    <div class="swatches"><span>게임 팔레트</span>${sw(PALETTE, 'game')}<span>공격자 색 (거미)</span>${sw(COLORS.attacker, 'attacker')}<span>피격자 색 (기사)</span>${sw(COLORS.target, 'target')}</div>
    <p class="caption">공격자·피격자 칸을 고르면 색 값이 아니라 자리(예: 피격자 3번)로 저장되어 상대에 따라 바뀝니다. 피격자 색을 쓰는 층은 시트로 굽지 않고 게임에서 그립니다.</p>
    <button class="sk-link" data-act="toast" data-arg="시안: 색 직접 고르기 · 팔레트에 없으면 '팔레트 밖'으로 표시">다른 색 직접 고르기 ›</button></section>`
}

// ── 화면: 로직 검사 (G5 · G3 · A4) ───────────────────────
function screenLogic() {
  if (!S.logic.inputs) { const a = Array.from({ length: 3 }, () => Array(60).fill(false)); for (let i = 0; i < 34; i++) a[1][i] = true; a[2][37] = true; a[2][52] = true; S.logic.inputs = a }
  const names = ['왼쪽', '오른쪽', '공격'], grid = S.logic.inputs
  const ruler = `<span class="lab">게임 프레임</span>${[0, 10, 20, 30, 40, 50].map((n) => `<span class="ruler">${n}</span>`).join('')}`
  const cells = names.map((n, r) => `<span class="lab">${n}</span>${grid[r].map((on, i) => `<span class="c${on ? ' on' : ''}${i % 10 === 0 ? ' t10' : ''}" data-act="cell" data-arg="${r}:${i}" title="${n} · 게임 프레임 ${i}"></span>`).join('')}`).join('')
  return `<div class="logic"><nav class="list-col" aria-label="검사 장면"><span class="eyebrow" style="padding:0 8px 6px">검사 장면</span>
      <button class="side-row" aria-current="true">거미 앞발 · 기본 장면</button><button class="side-row">점프 4프레임 안 상승</button><button class="side-row">벽 앞 밀림</button></nav>
    <main class="detail-col"><div class="lib-head"><div><div class="eyebrow">로직 검사</div><h1 class="h-page">거미 앞발 · 기본 장면</h1><p class="caption">맵 위에서 로직이 맞게 도는지 확인하기</p></div><span class="wave">G3 · G5 · A4 · 물결 3·4 · 정적</span></div>
      <section class="sk-card" aria-label="게임과 연결"><b class="sk-card-title">게임과 연결</b><div class="steps">
        <div class="step"><span>01 · 검사 애드온 넣기 <span class="mono caption">addons/gym</span></span><span class="st">넣음</span></div>
        <div class="step"><span>02 · 실행 애드온 넣기 <span class="mono caption">addons/workbench_play</span></span><span class="st"><button class="btn btn-primary" data-act="toast" data-arg="시안: 애드온 폴더를 게임에 복사합니다">넣기</button> 아직</span></div>
        <div class="step"><span>03 · 공격·피격·HP 잇기 <span class="caption">게임마다 한 번</span></span><span class="st"><button class="sk-link" data-act="toast" data-arg="시안: 이어야 할 함수 목록">무엇을 이어야 하는지 보기 ›</button> 아직</span></div>
        <div class="step"><span>04 · 내 게임 전투 장면 고르기</span><span class="st">아직</span></div></div>
        <p class="caption">04까지 끝나면 스킬 화면 검사의 ‘실행할 곳’에 ‘내 게임의 전투 장면’이 켜집니다.</p></section>
      <section class="sk-card" aria-label="입력 표"><div class="sk-card-head"><b class="sk-card-title">입력 표 · 기록 3 (기록 1에서 게임 프레임 34에 갈라짐)</b>
        <div class="seg-box"><button class="btn">기록 1</button><button class="btn">에이전트 · 벽에 붙어 연타</button><button class="btn" ${pressed(true)}>기록 3</button></div></div>
        <div class="inputs">${ruler}${cells}</div>
        <p class="caption">판정 · 고친 뒤 아직 안 돌림 · 칸을 눌러 켜고 끕니다</p>
        <div class="sk-row"><button class="mini-btn" data-act="toast" data-arg="시안: 원본은 두고 새 이름으로 저장">여기서 갈라 새 기록</button><button class="mini-btn" data-act="toast" data-arg="시안: 앱에서 돌리기">앱에서 돌리기</button><button class="mini-btn" data-act="toast" data-arg="시안: 게임 프레임 34까지 빨리 돌린 뒤 엽니다">Godot로 돌리기</button><span class="caption">게임 프레임 34까지 빨리 돌린 뒤 엽니다</span></div></section>
      <section class="sk-card" aria-label="에이전트 보고"><b class="sk-card-title">에이전트 보고 · 대신 싸워 보기 4건 중 1건 이상함</b>
        <p>연타하면 2타째가 벽을 뚫음 · 기록 ‘에이전트 · 벽에 붙어 연타’ 게임 프레임 52 <button class="sk-link" data-act="toast" data-arg="시안: 캡처">캡처 ›</button> <button class="sk-link" data-act="toast" data-arg="시안: 이 기록 열기">이 기록 열기 ›</button></p>
        <p class="caption">나머지 3건은 기대와 같음</p>
        <div class="sk-row"><input class="input" style="flex:1 1 280px" placeholder="말로 조건 쓰기 · 예: 점프 누르고 4프레임 안에 위로 움직여야 함"><button class="btn btn-ghost" data-act="toast" data-arg="시안: 에이전트가 검사 조건으로 옮기면 '에이전트가 옮김 · 확인'이 붙은 행으로 들어옵니다">조건으로 옮기기</button></div></section>
    </main></div>`
}

// ── 그리기 루프 ─────────────────────────────────────────
let scale = 3
function drawPreview() {
  const cv = $('#stage'); if (!cv) return
  const sc = previewScene(), a = sc.tm.toAnim(S.t), f = frameOf(a)
  const hitT = sc.f == null ? null : sc.tm.hit, after = hitT != null && S.t >= hitT
  const knock = after ? S.staging.knockback * (1 - (1 - clamp((S.t - hitT - sc.tm.stop) / 220, 0, 1)) ** 2) : 0
  const ringL = E.layers[0], g = groundAt(4), footT = sc.tm.toReal(START[4])
  const hpAfter = S.result === 'kill' ? 0 : 60 - dmgFor(S.result)
  scale = drawSide(cv, {
    scale: fitScale($('#stagewrap'), WW), frame: f, time: S.t,
    knights: [{ id: '', x: sc.kx, knock, flash: after && S.t < hitT + 90, label: `HP ${after ? hpAfter : 60}` }],
    behind: [(c) => drawRing(c, ringL, X0 + g.x, FLOOR + g.y, S.t - footT, 1.5)], boxes: true, hurt: true,
    floater: after && S.t < hitT + 400 ? { x: sc.kx + knock, y: FLOOR - 70 - (S.t - hitT) / 40, text: S.result === 'block' ? `−${dmgFor('block')} 막음` : `−${S.staging.damage}` } : null
  })
  $('#scale-note') && ($('#scale-note').textContent = `${scale}배`)
  const ro = $('#p-readout'); if (ro) ro.innerHTML = readoutP(sc)
  const tl = $('#tl-cursor'); if (tl) tl.style.setProperty('--p', String(clamp(S.t / sc.tm.total, 0, 1)))
  const intent = $('#intent'); if (intent) { const html = intentCells(sc); if (intent.dataset.h !== html) { intent.innerHTML = html; intent.dataset.h = html } }
  const tot = Math.max(54 + gf(sc.tm.stop), (sc.f == null ? 0 : gf(START[sc.f])) + gf(sc.tm.stop) + gf(STUN))
  for (const id of ['mc-a', 'mc-d']) { const m = $('#' + id); if (m) m.style.left = `${clamp(gf(S.t) / tot, 0, 1) * 100}%` }
}
function drawRange() {
  const cv = $('#stage'); if (!cv) return
  const f = S.frame
  scale = drawSide(cv, { scale: fitScale($('#stagewrap'), WW), frame: f, onion: S.onion && f > 0 ? f - 1 : null, knights: [{ id: '', x: X0 + 50 }], boxes: true, hurt: true, groundMark: true, proposal: S.proposal, editing: true })
  $('#scale-note') && ($('#scale-note').textContent = `${scale}배`)
}
function drawGodot() {
  const cv = $('#stage'); if (!cv) return
  const c = CASES[S.godot.sel], kn = c.knights(), ev = events(kn), tm = ev.tm
  const a = tm.toAnim(S.gt), f = frameOf(a), hit = ev.hits[0], hitT = hit ? tm.toReal(START[hit.f]) : null, after = hitT != null && S.gt >= hitT
  const wall = c.wall ? c.wall() : null
  let knock = after ? S.staging.knockback * (1 - (1 - clamp((S.gt - hitT - tm.stop) / 220, 0, 1)) ** 2) : 0
  if (wall != null && kn[0]) knock = Math.min(knock, wall - (kn[0].x + 12) + (S.godot.results ? 3 : 0))
  const sel = S.ev != null ? ev.list[S.ev] : null
  const contact = sel?.kind === 'hit' ? (() => { const b = boxesAt(sel.frame).find((x) => overlap(boxW(x), hurtW(sel.k.x))); const r = boxW(b), h = hurtW(sel.k.x); const x0 = Math.max(r.x, h.x), x1 = Math.min(r.x + r.w, h.x + h.w), y0 = Math.max(r.y, h.y), y1 = Math.min(r.y + r.h, h.y + h.h); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } })() : null
  scale = drawSide(cv, {
    scale: fitScale($('#stagewrap'), WW), frame: f, time: S.gt, wall,
    knights: kn.map((k) => ({ ...k, knock, flash: after && S.gt < hitT + 90, label: `${k.id} · HP ${after ? k.hp - S.staging.damage : k.hp}` })),
    behind: [(cx) => { const g = groundAt(4); drawRing(cx, E.layers[0], X0 + g.x, FLOOR + g.y, S.gt - tm.toReal(START[4]), 1.5) }], boxes: true, hurt: true, contact
  })
  $('#scale-note') && ($('#scale-note').textContent = `${scale}배`)
  const ro = $('#g-readout'); if (ro) ro.textContent = readoutG(ev)
  const hc = $('#hp-cursor'); if (hc) { const x = clamp(S.gt / 1400, 0, 1) * 300; hc.setAttribute('x1', x); hc.setAttribute('x2', x) }
}
function drawMap() {
  const cv = $('#stage'); if (!cv) return
  if (S.viewMode !== 'top') {
    const kn = mapKnights(), ev = events(kn), tm = ev.tm, a = tm.toAnim(S.mt), f = frameOf(a)
    const hitT = ev.hits[0] ? tm.toReal(START[ev.hits[0].f]) : null, after = hitT != null && S.mt >= hitT
    scale = drawSide(cv, {
      scale: fitScale($('#stagewrap'), WW), frame: f, time: S.mt, boxes: true, hurt: true,
      knights: kn.map((k) => { const hit = ev.hits.some((h) => h.k.id === k.id) && after; return { ...k, knock: hit ? S.staging.knockback * clamp((S.mt - hitT - tm.stop) / 220, 0, 1) : 0, flash: hit && S.mt < hitT + 90, label: `${k.id} · HP ${hit ? k.hp - S.staging.damage : k.hp}` } }),
      behind: [(cx) => { const g = groundAt(4); drawRing(cx, E.layers[0], X0 + g.x, FLOOR + g.y, S.mt - tm.toReal(START[4]), 1.5) }],
      front: S.delivery ? [] : [(cx) => { const p = clamp((S.mt - 340) / 600, 0, 1); if (S.mt > 340 && p < 1) { cx.fillStyle = '#fff'; cx.fillRect(Math.round(X0 + 10 + p * 150), FLOOR - 14, 3, 3) } }]
    })
    if (!S.delivery) { const ctx = cv.getContext('2d'); textOver(ctx, scale, X0 + 30, FLOOR - 18, '투사체 · 몸통 이펙트 없음 · 점으로 표시', '#a3a3a3', 'left') }
  } else {
    const W = 300, H = 180, s = fitScale($('#stagewrap'), W, 3), ctx = setup(cv, W, H, s), c = world(W, H)
    const kn = mapKnights(), ev = topEvents(kn), tm = ev.tm, f = frameOf(tm.toAnim(S.mt))
    c.fillStyle = '#0b0f15'; c.fillRect(0, 0, W, H); c.fillStyle = 'rgba(255,255,255,0.04)'
    for (let x = 0; x < W; x += 16) c.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += 16) c.fillRect(0, y, W, 1)
    const g = groundAt(4); drawRing(c, E.layers[0], 70 + g.x, 100, S.mt - tm.toReal(START[4]), 1.5)
    if (IMG.spider) c.drawImage(IMG.spider, f * SP.w, 0, SP.w, SP.h, 70 - 78, 100 - SP.h, SP.w, SP.h)
    const hitT = ev.hits[0] ? tm.toReal(START[ev.hits[0].f]) : null, after = hitT != null && S.mt >= hitT
    for (const k of kn) { const hit = after && ev.hits.some((h) => h.k.id === k.id); if (IMG.knight) { c.save(); c.translate(k.x + 40 + (hit ? 4 : 0), 0); c.scale(-1, 1); c.drawImage(hit && S.mt < hitT + 90 ? IMG.knightWhite : IMG.knight, 0, 0, KN.w, KN.h, 0, k.y - KN.h + 2, KN.w, KN.h); c.restore() } }
    ctx.drawImage(OFF, 0, 0, W * s, H * s)
    if (S.delivery) for (let fr = S.activeStart; fr <= S.activeEnd; fr++) if (fr === f) for (const b of boxesAt(fr)) rectOver(ctx, s, { x: 70 + b.x, y: 100 - b.h / 2, w: b.w, h: b.h }, '#ffffff', `공격 ${b.group} · 위보기`)
    for (const k of kn) { const hit = after && ev.hits.some((h) => h.k.id === k.id); rectOver(ctx, s, { x: k.x - 8 + (hit ? 4 : 0), y: k.y - 8, w: 16, h: 16 }, '#d4d4d5', ''); textOver(ctx, s, k.x, k.y + 20, `${k.id} · HP ${hit ? k.hp - S.staging.damage : k.hp}`, '#d4d4d5') }
    scale = s
  }
  $('#scale-note') && ($('#scale-note').textContent = `${scale}배`)
  const ro = $('#m-readout'); if (ro) ro.textContent = `${fmt(Math.round(S.mt))}ms · 게임 프레임 ${gf(S.mt)}`
  const hc = $('#hp-cursor'); if (hc) { const x = clamp(S.mt / 1400, 0, 1) * 300; hc.setAttribute('x1', x); hc.setAttribute('x2', x) }
}
function drawEffect() {
  const cv = $('#stage'); if (!cv) return
  const { hit, tm } = effectTiming()
  if (E.view === 'orig') {
    const W = 96, H = 48, s = fitScale($('#stagewrap'), W, 6), ctx = setup(cv, W, H, s), c = world(W, H)
    c.fillStyle = '#0b0f15'; c.fillRect(0, 0, W, H); c.fillStyle = '#242d38'; c.fillRect(0, 40, W, 1)
    for (const L of E.layers) drawLayer(c, L, E.t - L.delay, { ground: [48, 40], tips: [[40, 40, -1], [56, 40, 1]], contact: [66, 26] }, 1)
    ctx.drawImage(OFF, 0, 0, W * s, H * s); crossOver(ctx, s, 48, 40, '붙는 자리'); scale = s
  } else {
    const a = tm.toAnim(E.t), f = frameOf(a), g = groundAt(4), kx = X0 + 50, after = hit != null && E.t >= tm.hit
    const pts = { ground: [X0 + g.x, FLOOR + g.y], tips: [[X0 + 20, FLOOR, -1], [X0 + 38, FLOOR, 1]], contact: [kx - 12, FLOOR - 14] }
    const run = (L) => (c) => { const t0 = triggerT(L, hit); if (t0 != null) drawLayer(c, L, E.t - t0 - L.delay, pts) }
    scale = drawSide(cv, {
      scale: fitScale($('#stagewrap'), WW), frame: f, time: E.t, tiles: E.view === 'floor',
      knights: E.scene === 'hit' ? [{ id: '', x: kx, flash: after && E.t < tm.hit + 90 }] : [],
      behind: E.layers.filter((L) => L.order < 0).map(run), front: E.layers.filter((L) => L.order >= 0).map(run)
    })
  }
  $('#scale-note') && ($('#scale-note').textContent = `${scale}배`)
  const ro = $('#e-readout'); if (ro) ro.textContent = `${fmt(Math.round(E.t))}ms`
  const T = E.view === 'orig' ? 700 : tm.total, tl = $('#tl-cursor'); if (tl) tl.style.setProperty('--p', String(clamp(E.t / T, 0, 1)))
}
function drawLayer(c, L, age, pts, mult = 1.5) {
  if (L.kind === 'ring') drawRing(c, L, pts.ground[0], pts.ground[1], age, mult)
  else if (L.kind === 'dust') drawDust(c, L, pts.tips, age)
  else drawSpark(c, L, pts.contact[0], pts.contact[1], age)
}
function drawStrip() {
  const cv = $('#strip'); if (!cv) return
  const L = E.layers[E.sel], n = 8, cw = 30, ch = 18, s = 2, ctx = setup(cv, cw * n, ch, s), c = world(cw * n, ch)
  c.fillStyle = '#05070a'; c.fillRect(0, 0, cw * n, ch)
  for (let i = 0; i < n; i++) { const age = (i / (n - 1)) * L.p.life * 0.999; const pts = { ground: [i * cw + cw / 2, ch - 4], tips: [[i * cw + 11, ch - 3, -1], [i * cw + 19, ch - 3, 1]], contact: [i * cw + cw / 2, ch / 2] }; c.save(); c.beginPath(); c.rect(i * cw, 0, cw, ch); c.clip(); if (L.kind === 'ring') drawRing(c, L, pts.ground[0], pts.ground[1], age, 0.6); else drawLayer(c, L, age, pts); c.restore() }
  ctx.drawImage(OFF, 0, 0, cw * n * s, ch * s)
}
function drawThumb() { const cv = $('#thumb-spider'); if (!cv || !IMG.spider) return; const ctx = setup(cv, SP.w, SP.h, 1); ctx.drawImage(IMG.spider, 4 * SP.w, 0, SP.w, SP.h, 0, 0, SP.w, SP.h) }

let last = 0
function loop(now) {
  const dt = last ? Math.min(50, now - last) : 0; last = now
  if (S.screen === 'skill') {
    if (S.view === 'app') { const sc = previewScene(); if (S.playing) { S.t += dt * S.speed; if (S.t > sc.tm.total) { if (S.loop) S.t = 0; else { S.t = sc.tm.total; S.playing = false; render() } } } drawPreview() }
    else if (S.view === 'godot') { if (S.gPlaying) { S.gt += dt; if (S.gt > 1400) S.gt = 0 } drawGodot() }
    else if (S.view === 'map') { if (S.mPlaying) { S.mt += dt; if (S.mt > 1400) S.mt = 0 } drawMap() }
  } else if (S.screen === 'effect') {
    const T = E.view === 'orig' ? 700 : effectTiming().tm.total
    if (E.playing) { E.t += dt; if (E.t > T) E.t = 0 } drawEffect()
  }
  requestAnimationFrame(loop)
}

// ── 렌더와 조작 ─────────────────────────────────────────
function render() {
  const keep = ['#stagecol', '#sidecol', '.detail-col'].map((q) => [q, $(q)?.scrollTop ?? 0])
  reviewBar(); topbar()
  const body = $('#body')
  body.innerHTML = S.screen === 'list' ? screenList() : S.screen === 'new' ? screenNew() : S.screen === 'effect' ? screenEffect() : S.screen === 'logic' ? screenLogic() : screenSkill()
  for (const [q, top] of keep) { const el = $(q); if (el) el.scrollTop = top }
  if (S.screen === 'skill' && S.view === 'range') { drawRange(); bindRange() }
  if (S.screen === 'effect') { drawStrip(); bindCurve() }
  if (S.screen === 'list') drawThumb()
}
function act(name, arg, el) {
  const G = S.godot
  switch (name) {
    case 'screen': S.screen = arg; S.settingsOpen = false; break
    case 'tab': if (arg === 'skills') S.screen = 'list'; else if (arg === 'logic') S.screen = 'logic'; else return toast('시안: 이 탭은 이번 시안 범위 밖입니다')
      break
    case 'toast': return toast(arg)
    case 'settings': S.settingsOpen = !S.settingsOpen; break
    case 'viewmode': S.viewMode = arg; break
    case 'rv-legacy': S.legacy = !S.legacy; S.delivery = S.legacy ? null : 'melee'; S.screen = 'skill'; break
    case 'rv-proposal': S.proposal = !S.proposal; S.screen = 'skill'; if (S.proposal) { S.view = 'range'; S.frame = 3 } break
    case 'rv-top': S.viewMode = S.viewMode === 'top' ? 'side' : 'top'; S.screen = 'skill'; S.view = 'map'; S.ev = null; break
    case 'listmode': S.list = arg; break
    case 'newdv': S.newSkill = arg; break
    case 'create': S.delivery = S.newSkill; S.legacy = false; S.screen = 'skill'; S.view = 'range'; toast(`새 스킬을 ${DELIVERY[S.newSkill].name}으로 만들었습니다 · 시안은 거미 스킬로 엽니다`); break
    case 'pickdv': S.delivery = arg; S.legacy = false; toast(`공격 방식을 ${DELIVERY[arg].name}으로 정했습니다 · 첫 시험 배치를 바꿨습니다 · 되돌리기`); break
    case 'view': S.view = arg; S.ev = null; break
    case 'p-play': S.playing = !S.playing; if (S.playing && S.t >= previewScene().tm.total) S.t = 0; break
    case 'p-home': S.t = 0; S.playing = false; break
    case 'p-prev': case 'p-next': { const sc = previewScene(), f = frameOf(sc.tm.toAnim(S.t)), nf = clamp(f + (name === 'p-next' ? 1 : -1), 0, 7); S.t = sc.tm.toReal(START[nf]) + (sc.f != null && nf === sc.f ? 0 : 0); S.playing = false; break }
    case 'g-play': S.gPlaying = !S.gPlaying; break
    case 'g-home': S.gt = 0; S.gPlaying = false; break
    case 'g-prev': S.gt = Math.max(0, S.gt - 1000 / 60 * 6); break
    case 'g-next': S.gt = Math.min(1400, S.gt + 1000 / 60 * 6); break
    case 'm-play': S.mPlaying = !S.mPlaying; break
    case 'm-home': S.mt = 0; S.mPlaying = false; break
    case 'm-prev': S.mt = Math.max(0, S.mt - 100); break
    case 'm-next': S.mt = Math.min(1400, S.mt + 100); break
    case 'e-play': E.playing = !E.playing; break
    case 'e-home': E.t = 0; E.playing = false; break
    case 'e-prev': E.t = Math.max(0, E.t - 1000 / 60 * 3); E.playing = false; break
    case 'e-next': E.t += 1000 / 60 * 3; E.playing = false; break
    case 'result': S.result = arg; S.t = 0; break
    case 'sweep': S.sweep = 'running'; setTimeout(() => { S.sweep = 'done'; render() }, 700); break
    case 'sweepcell': S.previewD = Number(arg); S.result = 'hit'; S.t = 0; S.playing = true; toast(`기사를 ${arg}px에 두고 미리 봅니다`); break
    case 'frame': S.frame = Number(arg); break
    case 'tool': S.tool = arg; break
    case 'active': {
      const f = S.frame
      if (arg === 'on') { if (f === S.activeStart - 1) S.activeStart = f; else if (f === S.activeEnd + 1) S.activeEnd = f; else return toast('판정 구간은 이어져야 합니다 · 구간 양 끝 옆 프레임만 켤 수 있습니다') }
      else { if (f === S.activeStart) S.activeStart++; else if (f === S.activeEnd) S.activeEnd--; else return toast('판정 구간은 이어져야 합니다 · 양 끝 프레임만 끌 수 있습니다') }
      S.hitFrame = clamp(S.hitFrame, S.activeStart, S.activeEnd); break
    }
    case 'hitframe': S.hitFrame = S.frame; break
    case 'selbox': S.selBox = Number(arg); { const b = S.boxes.find((x) => x.id === S.selBox); if (b && !(S.frame >= b.from && S.frame <= b.to)) S.frame = b.from } S.view = 'range'; break
    case 'split': {
      const b = S.boxes.find((x) => x.id === Number(arg)), f = S.frame; if (!b) break
      const parts = []; if (b.from < f) parts.push({ ...b, id: S.nextId++, to: f - 1 }); const mid = { ...b, id: S.nextId++, from: f, to: f }; parts.push(mid); if (b.to > f) parts.push({ ...b, id: S.nextId++, from: f + 1 })
      S.boxes.splice(S.boxes.indexOf(b), 1, ...parts); S.selBox = mid.id; toast(`${f + 1}번 상자를 따로 나눴습니다 · 같은 공격 ${b.group}`); break
    }
    case 'delbox': S.boxes = S.boxes.filter((b) => b.id !== Number(arg)); S.selBox = S.boxes[0]?.id; break
    case 'addbox': case 'addgroup': {
      const g = name === 'addgroup' ? Math.max(...S.boxes.map((b) => b.group)) + 1 : (S.boxes.find((b) => b.id === S.selBox)?.group ?? 1)
      const nb = { id: S.nextId++, group: g, from: S.frame, to: S.frame, x: 20, y: -20, w: 16, h: 16 }; S.boxes.push(nb); S.selBox = nb.id; S.tool = 'attack'; S.view = 'range'; break
    }
    case 'edithurt': S.view = 'range'; S.tool = 'hurt'; break
    case 'savehurt': S.hurtSaved = { ...S.hurt }; S.hurtNote = `기사 idle 맞는 범위 저장함 · ${S.hurt.w}×${S.hurt.h} · 기사를 맞히는 모든 스킬에 쓰임`; break
    case 'reverthurt': S.hurt = { ...S.hurtSaved }; break
    case 'propose': S.proposal = true; S.frame = 3; toast('에이전트에게 부위에서 제안을 맡겼습니다 · 시안은 바로 결과를 보입니다'); break
    case 'accept': S.boxes = PROPOSAL.map((p, i) => ({ id: S.nextId++, group: 1, ...p })); S.selBox = S.boxes[0].id; S.proposal = false; toast('제안을 받았습니다 · 첫 명중이 5번으로 늦어집니다'); break
    case 'reject': S.proposal = false; break
    case 'case': S.godot.sel = Number(arg); S.ev = null; S.gt = 0; break
    case 'appdiff': S.godot.sel = Number(arg); { const ev = events(CASES[S.godot.sel].knights()); S.ev = ev.list.findIndex((e) => e.kind === 'hit'); S.gt = ev.list[S.ev]?.t ?? 0 } break
    case 'run': G.state = 'running'; G.progress = 0; G.results = []; G.sig = sig(); stepRun(); break
    case 'cancel': G.state = 'idle'; G.results = null; break
    case 'savecases': G.saved = true; toast('스킬 폴더 checks.json에 배치와 기대를 저장했습니다'); break
    case 'common': G.common = !G.common; break
    case 'ev': {
      S.ev = Number(arg); const kn = S.view === 'godot' ? CASES[G.sel].knights() : mapKnights(), ev = S.view === 'godot' ? events(kn) : S.viewMode === 'top' ? topEvents(kn) : events(kn)
      const t = ev.list[S.ev]?.t ?? 0; if (S.view === 'godot') { S.gt = t; S.gPlaying = false } else { S.mt = t; S.mPlaying = false } break
    }
    case 'eview': E.view = arg; E.t = 0; break
    case 'escene': E.scene = arg; E.t = 0; break
    case 'layer': E.sel = Number(arg); E.stop = Math.min(E.stop, E.layers[E.sel].ramp.length - 1); break
    case 'lup': case 'ldown': { const i = Number(arg), j = name === 'lup' ? i - 1 : i + 1; [E.layers[i], E.layers[j]] = [E.layers[j], E.layers[i]]; E.layers[j].order = j === 0 ? -1 : Math.max(1, j); E.layers[i].order = i === 0 ? -1 : Math.max(1, i); E.sel = j; break }
    case 'curve': E.curve = arg; break
    case 'mkcurve': E.layers[E.sel][E.curve] = { t: 0.3, v: 0.7 }; break
    case 'rmcurve': E.layers[E.sel][E.curve] = null; break
    case 'stop': E.stop = Number(arg); break
    case 'swatch': { const [pal, i] = arg.split(':'); E.layers[E.sel].ramp[E.stop] = pal === 'game' ? { pal: 'game', i: Number(i) } : { pal, i: Number(i) }; break }
    case 'cell': { const [r, i] = arg.split(':').map(Number); S.logic.inputs[r][i] = !S.logic.inputs[r][i]; el.classList.toggle('on'); return }
    default: return
  }
  render()
}
function stepRun() {
  const G = S.godot
  if (G.state !== 'running') return
  if (G.progress >= 4) { G.state = 'done'; render(); return }
  setTimeout(() => { if (G.state !== 'running') return; G.results[G.progress] = runResult(CASES[G.progress]); G.progress++; render(); stepRun() }, 450)
}

// 공격 범위 무대: 끌어 그리기·옮기기·크기 바꾸기
let drag = null
function bindRange() {
  const cv = $('#stage'); if (!cv) return
  const toW = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale } }
  cv.addEventListener('pointerdown', (e) => {
    const w = toW(e), f = S.frame, tol = 6 / scale
    cv.setPointerCapture(e.pointerId)
    if (S.tool === 'ground') { const k = S.ground.find((g) => g.frame === f); const v = { frame: f, x: Math.round(w.x - X0), y: Math.round(w.y - FLOOR) }; if (k) Object.assign(k, v); else { S.ground.push(v); S.ground.sort((a, b) => a.frame - b.frame) } render(); return }
    if (S.tool === 'hurt') {
      const r = hurtW(X0 + 50), corner = Math.abs(w.x - (r.x + r.w)) < tol && Math.abs(w.y - (r.y + r.h)) < tol
      drag = { kind: 'hurt', mode: corner ? 'resize' : (w.x >= r.x && w.x <= r.x + r.w && w.y >= r.y && w.y <= r.y + r.h) ? 'move' : 'new', start: w, orig: { ...S.hurt } }
      if (drag.mode === 'new') { S.hurt = { x: Math.round(w.x - X0 - 50), y: Math.round(w.y - FLOOR), w: 1, h: 1 }; drag.orig = { ...S.hurt } }
      return
    }
    if (!isActive(f)) { toast(`${f + 1}번은 판정이 꺼져 있습니다 · 아래에서 켜세요`); return }
    for (const b of [...boxesAt(f)].reverse()) {
      const r = boxW(b)
      if (Math.abs(w.x - (r.x + r.w)) < tol && Math.abs(w.y - (r.y + r.h)) < tol) { drag = { kind: 'box', mode: 'resize', b, start: w, orig: { ...b } }; S.selBox = b.id; return }
      if (w.x >= r.x && w.x <= r.x + r.w && w.y >= r.y && w.y <= r.y + r.h) { drag = { kind: 'box', mode: 'move', b, start: w, orig: { ...b } }; S.selBox = b.id; drawRange(); return }
    }
    const g = S.boxes.find((b) => b.id === S.selBox)?.group ?? 1
    const nb = { id: S.nextId++, group: g, from: f, to: f, x: Math.round(w.x - X0), y: Math.round(w.y - FLOOR), w: 1, h: 1 }
    S.boxes.push(nb); S.selBox = nb.id; drag = { kind: 'box', mode: 'new', b: nb, start: w, orig: { ...nb } }
  })
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return
    const w = toW(e), dx = Math.round(w.x - drag.start.x), dy = Math.round(w.y - drag.start.y), t = drag.kind === 'hurt' ? S.hurt : drag.b, o = drag.orig
    if (drag.mode === 'move') { t.x = o.x + dx; t.y = o.y + dy } else { t.w = Math.max(1, o.w + dx); t.h = Math.max(1, o.h + dy) }
    drawRange(); liveVals()
  })
  const end = () => { if (!drag) return; const d = drag; drag = null; if (d.kind === 'box' && d.mode === 'new' && d.b.w < 3 && d.b.h < 3) { S.boxes = S.boxes.filter((b) => b !== d.b); S.selBox = S.boxes[0]?.id } render() }
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end)
  cv.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return
    e.preventDefault(); const n = e.shiftKey ? 4 : 1, t = S.tool === 'hurt' ? S.hurt : S.boxes.find((b) => b.id === S.selBox); if (!t) return
    t.x += k[0] * n; t.y += k[1] * n; render(); $('#stage')?.focus()
  })
}
function liveVals() {
  for (const b of S.boxes) { const el = document.querySelector(`[data-vals="${b.id}"]`); if (el) el.textContent = `x ${b.x}  y ${b.y}  폭 ${b.w}  높이 ${b.h}` }
  const h = $('#hurt-vals'); if (h) h.textContent = `${S.hurt.w}×${S.hurt.h} · 저장 전`
  const d = $('#diffline'); if (d) d.innerHTML = diffLine()
}
function bindCurve() {
  const svg = $('#curve'), mid = $('#mid'); if (!svg || !mid) return
  let on = false
  mid.addEventListener('pointerdown', (e) => { on = true; mid.setPointerCapture(e.pointerId) })
  mid.addEventListener('pointermove', (e) => {
    if (!on) return
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 280, y = (e.clientY - r.top) / r.height * 96
    const c = E.layers[E.sel][E.curve]; c.t = clamp((x - 10) / 260, 0.05, 0.95); c.v = clamp((86 - y) / 70, 0, 1.2)
    mid.setAttribute('cx', 10 + c.t * 260); mid.setAttribute('cy', 86 - c.v * 70)
    svg.querySelector('path').setAttribute('d', `M10 86 L${10 + c.t * 260} ${86 - c.v * 70} L270 16`)
    drawStrip()
  })
  mid.addEventListener('pointerup', () => { on = false; render() })
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-stop]')) return
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return
  act(el.dataset.act, el.dataset.arg, el)
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (el.dataset.in === 'onion') { S.onion = el.checked; render() }
  if (el.dataset.in === 'staging') { const v = Number(el.value); if (Number.isFinite(v) && v >= 0) { S.staging[el.dataset.key] = Math.round(v); render() } }
  if (el.dataset.in === 'eparam') { const v = Number(el.value); if (Number.isFinite(v)) { E.layers[E.sel].p[el.dataset.key] = v; render() } }
})
document.addEventListener('input', (e) => {
  const el = e.target
  if (el.dataset.in === 'eparam' && el.type === 'range') { E.layers[E.sel].p[el.dataset.key] = Number(el.value); const n = el.parentElement.querySelector('.fx-num'); if (n) n.value = el.value; drawStrip() }
})
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select, canvas')) return
  if (e.key === ' ' && S.screen === 'skill' && S.view === 'app') { e.preventDefault(); act('p-play') }
})
window.addEventListener('resize', () => { if (S.screen === 'skill' && S.view === 'range') drawRange(); if (S.screen === 'effect') drawStrip() })

// 시작: 해시로 화면·상태를 고를 수 있다 (캡처용). 예: #skill/godot, #effect, #skill/range?legacy
function fromHash() {
  const [path, q] = location.hash.slice(1).split('?')
  const [screen, view] = (path || 'skill/app').split('/')
  if (screen) S.screen = screen
  if (view) S.view = view
  const opts = new URLSearchParams(q || '')
  if (opts.has('legacy')) { S.legacy = true; S.delivery = null }
  if (opts.has('proposal')) { S.proposal = true; S.frame = 3 }
  if (opts.has('top')) S.viewMode = 'top'
  if (opts.has('t')) S.t = S.gt = S.mt = E.t = Number(opts.get('t'))
  if (opts.has('frame')) S.frame = Number(opts.get('frame'))
  if (opts.has('ran')) { S.godot.state = 'done'; S.godot.results = CASES.map(runResult); S.godot.progress = 4; S.godot.sig = sig() }
  if (opts.has('sel')) S.godot.sel = Number(opts.get('sel'))
  if (opts.has('ev')) S.ev = Number(opts.get('ev'))
  if (opts.has('sweep')) S.sweep = 'done'
  if (opts.has('tool')) S.tool = opts.get('tool')
  if (opts.has('hurt')) S.hurt = { x: -10, y: -34, w: 20, h: 34 }
  if (opts.has('new')) S.newSkill = opts.get('new')
  if (opts.has('list')) S.list = opts.get('list')
  if (opts.has('eview')) E.view = opts.get('eview')
  if (opts.has('escene')) E.scene = opts.get('escene')
  if (opts.has('still')) E.playing = false
}
Promise.all([load('spider', 'assets/spider/attack.png'), load('knight', 'assets/knight/idle.png')]).then(() => {
  if (IMG.knight) { IMG.knightWhite = tinted(IMG.knight); COLORS.target = usedColors(IMG.knight) }
  if (IMG.spider) COLORS.attacker = usedColors(IMG.spider)
  fromHash(); render(); requestAnimationFrame(loop)
})
window.addEventListener('hashchange', () => { fromHash(); render() })
