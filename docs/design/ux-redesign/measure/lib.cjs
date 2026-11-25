const fs = require('fs');
const path = require('path');
const { chromium } = require('/Users/iyeonghyeon/agent-lab/game-workbench/app/node_modules/playwright-core');
const OUT = '/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/ux-redesign';
const CAP = path.join(OUT, 'captures');
const RAW = path.join(__dirname, 'raw.json');
fs.mkdirSync(CAP, { recursive: true });

function measureInPage() {
  const W = innerWidth, H = innerHeight;
  const shown = e => { if (!e.checkVisibility || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const inView = r => r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
  const EX = 'button,[role=button],input,textarea,select,option,table,h1,h2,h3,h4,h5,h6,[role=tab],[role=tablist],svg,canvas,code,pre,kbd,.keycap,summary,legend,[contenteditable]';
  const blockOf = el => { let e = el; while (e && e !== document.body) { const d = getComputedStyle(e).display; if (!d.startsWith('inline') && d !== 'contents') return e; e = e.parentElement; } return document.body; };
  const blocks = new Map();
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = tw.nextNode());) {
    const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (!t) continue;
    const el = n.parentElement; if (!el || el.closest(EX) || !shown(el)) continue;
    const b = blockOf(el); if (b.closest(EX)) continue;
    blocks.set(b, ((blocks.get(b) || '') + ' ' + t).trim());
  }
  const prose = [];
  for (const [b, t] of blocks) {
    const looks = t.length >= 8 && /[.!?…]$|[다요]$|니다|세요|습니다|됩니다|까요|나요/.test(t);
    if (!looks) continue;
    const r = b.getBoundingClientRect();
    const s = (t.match(/[.!?](\s|$)/g) || []).length || 1;
    prose.push({ t, len: t.replace(/\s/g, '').length, s, inView: inView(r), cls: (b.className && typeof b.className === 'string' ? b.className : b.tagName.toLowerCase()).slice(0, 40) });
  }
  const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
  const pv = prose.filter(p => p.inView);
  // scroll areas
  const scrolls = [];
  for (const e of document.querySelectorAll('*')) {
    if (!shown(e)) continue;
    const s = getComputedStyle(e);
    const yv = /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1;
    const xv = /(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1;
    if (yv || xv) scrolls.push({ e, y: yv, x: xv });
  }
  const se = document.scrollingElement;
  const pageY = se.scrollHeight > se.clientHeight + 1, pageX = se.scrollWidth > se.clientWidth + 1;
  const name = e => (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase());
  const scrollInfo = scrolls.map(o => ({ el: name(o.e), y: o.y, x: o.x, nestedIn: (() => { let p = o.e.parentElement; while (p) { if (scrolls.some(q => q.e === p)) return name(p); p = p.parentElement; } return null; })(), box: (r => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)])(o.e.getBoundingClientRect()) }));
  // buttons
  const btns = [...document.querySelectorAll('button,[role=button],a.btn')].filter(shown);
  const isWhite = e => { const c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g); if (!c) return false; const [r, g, b, a = 1] = c.map(Number); return a > 0.8 && r > 230 && g > 230 && b > 230; };
  const region = (e, r) => {
    if (e.closest('.topbar,header')) return 'top-bar';
    if (e.closest('.floating-panel,dialog,[role=dialog]')) return 'floating';
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const h = cx < W * 0.3 ? 'left' : cx > W * 0.7 ? 'right' : 'center';
    const v = cy < H * 0.3 ? 'top' : cy > H * 0.7 ? 'bottom' : 'middle';
    return v + '-' + h + (inView(r) ? '' : '(off-screen)');
  };
  const sel = b => b.matches('[aria-pressed=true],[aria-selected=true],[aria-checked=true],[aria-current],[role=tab],[role=radio],.active,.is-active,.selected,.on');
  const primaries = btns.filter(b => b.classList.contains('btn-primary') || (isWhite(b) && !sel(b))).map(b => { const r = b.getBoundingClientRect(); return { text: (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 30), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', region: region(b, r), xy: [Math.round(r.left), Math.round(r.top)], in: name(b.parentElement) }; });
  const floats = [...document.querySelectorAll('.floating-panel,dialog[open],[role=dialog]')].filter(shown).map(e => (e.getAttribute('aria-label') || e.querySelector('.floating-panel-title')?.textContent || name(e)).trim().slice(0, 40));
  return {
    viewport: [W, H],
    prose: { blocks: prose.length, sentences: sum(prose, p => p.s), chars: sum(prose, p => p.len), inView: { blocks: pv.length, sentences: sum(pv, p => p.s), chars: sum(pv, p => p.len) }, longest: [...prose].sort((a, b) => b.len - a.len).slice(0, 4).map(p => p.t.slice(0, 120)), all: prose.map(p => ({ t: p.t.slice(0, 200), s: p.s, inView: p.inView })) },
    scroll: { areas: scrolls.length, horizontal: scrolls.filter(o => o.x).length, nested: scrollInfo.filter(o => o.nestedIn).length, pageVertical: pageY, pageHorizontalOverflow: pageX || document.documentElement.scrollWidth > W, list: scrollInfo },
    buttons: { total: btns.length, inView: btns.filter(b => inView(b.getBoundingClientRect())).length, primary: primaries.length, primaries },
    floating: { count: floats.length, list: floats },
  };
}

async function connect() {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const page = b.contexts()[0].pages()[0];
  return { b, page };
}

let counter = null;
function nextNum() {
  const raw = fs.existsSync(RAW) ? JSON.parse(fs.readFileSync(RAW, 'utf8')) : [];
  return raw;
}

// capture one screen: id like "03-todo-list"; extra: scroll parts of the main area
async function shot(page, id, width, next, opts = {}) {
  if ((await page.evaluate(() => innerWidth)) !== width) { await page.setViewportSize({ width, height: 928 }); await page.waitForTimeout(500); }
  await page.waitForTimeout(opts.wait ?? 400);
  const m = await page.evaluate(measureInPage);
  const files = [];
  const base = `${id}-${width}`;
  await page.screenshot({ path: path.join(CAP, base + '.png'), scale: 'css' }); files.push(base + '.png');
  if (opts.scroll) {
    // scroll the largest vertical scroll area in parts
    const info = await page.evaluate(sel => {
      const all = [...document.querySelectorAll(sel || '*')].filter(e => { const s = getComputedStyle(e); return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 && e.getBoundingClientRect().width > 0; });
      all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
      const se = document.scrollingElement; const e = all[0] || (se.scrollHeight > se.clientHeight + 1 ? se : null); if (!e) return null; e.setAttribute('data-ux-scroll', '1');
      return { sh: e.scrollHeight, ch: e.clientHeight, st: e.scrollTop };
    }, opts.scrollSel || null);
    if (info) {
      const parts = Math.min(opts.maxParts ?? 4, Math.ceil(info.sh / info.ch));
      for (let i = 1; i < parts; i++) {
        await page.evaluate(([y]) => { document.querySelector('[data-ux-scroll]').scrollTop = y; }, [i * (info.ch - 60)]);
        await page.waitForTimeout(250);
        const f = `${base}-s${i + 1}.png`;
        await page.screenshot({ path: path.join(CAP, f), scale: 'css' }); files.push(f);
      }
      await page.evaluate(([y]) => { const e = document.querySelector('[data-ux-scroll]'); e.scrollTop = y; e.removeAttribute('data-ux-scroll'); }, [info.st]);
      m.scrollParts = { scrollHeight: info.sh, clientHeight: info.ch, totalParts: Math.ceil(info.sh / info.ch) };
    }
  }
  const raw = fs.existsSync(RAW) ? JSON.parse(fs.readFileSync(RAW, 'utf8')) : [];
  const rec = { id, width, files, next, ...m };
  const i = raw.findIndex(r => r.id === id && r.width === width);
  if (i >= 0) raw[i] = rec; else raw.push(rec);
  fs.writeFileSync(RAW, JSON.stringify(raw, null, 1));
  console.log(`${base}: prose ${m.prose.sentences}s/${m.prose.chars}c (view ${m.prose.inView.sentences}s) scroll ${m.scroll.areas} (x${m.scroll.horizontal}, nested ${m.scroll.nested}) btn ${m.buttons.total} primary ${m.buttons.primary} float ${m.floating.count}`);
  return m;
}

async function buttons(page, scope) {
  return page.evaluate(sc => [...document.querySelectorAll((sc || '') + ' button, ' + (sc || '') + ' [role=button], ' + (sc || '') + ' [role=tab]')].filter(e => e.checkVisibility()).map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 40)), scope);
}

module.exports = { connect, shot, buttons, CAP, measureInPage };
