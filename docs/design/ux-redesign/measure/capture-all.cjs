// Replays every capture in order. Only opens/closes/views; never confirms, runs, saves or deletes.
const fs = require('fs');
const L = require('./lib.cjs');
const NEXT = JSON.parse(fs.readFileSync(__dirname + '/nexts.json', 'utf8'));
(async () => {
  const { b, page } = await L.connect();
  let n = 0;
  const S = async (id, widths, o = {}) => {
    n++; const num = String(n).padStart(2, '0');
    for (const w of [].concat(widths)) {
      await L.shot(page, `${num}-${id}`, w, NEXT[`${id}@${w}`] || NEXT[`${id}@1440`] || '?', o);
    }
    if (await page.evaluate(() => innerWidth) !== 1440) { await page.setViewportSize({ width: 1440, height: 928 }); await page.waitForTimeout(400); }
  };
  const click = async (name, wait = 700) => { await page.getByRole('button', { name, exact: typeof name === 'string' }).first().click(); await page.waitForTimeout(wait); };
  const tab = async (name) => { await page.locator('header').getByRole('button', { name, exact: typeof name === 'string' }).first().click(); await page.waitForTimeout(1000); };
  const closeAll = async () => { for (let i = 0; i < 5; i++) { const h = page.locator('.floating-panel .floating-panel-head button'); if (!(await h.count())) break; await h.last().evaluate(e => e.click()); await page.waitForTimeout(250); } if (await page.locator('dialog[open]').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); } };
  const openAsset = async (re) => { await tab('에셋'); await click(re, 1200); };
  const FP = { scroll: true, maxParts: 3, scrollSel: '.floating-panel *' };
  try {
    await page.setViewportSize({ width: 1440, height: 928 });
    await closeAll();
    // 할 일
    await tab(/^할 일/); await click(/^생쥐 3/, 900);
    await S('todo-item-make-done', [1440, 1100], { scroll: true });
    for (const [k, id] of [['디자인', 'design'], ['픽셀 그림', 'pixel'], ['관절', 'joints'], ['부위', 'parts']]) { await click(k, 900); await S('todo-make-step-' + id, 1440, { scroll: true, maxParts: 3 }); }
    await click('자세히', 900); await S('todo-make-detail-panel', 1440); await closeAll();
    await click(/rock_golem/, 900); await S('todo-item-animation-check', 1440, { scroll: true });
    await click(/^walk/, 900); await S('todo-item-animation-check-walk', [1440, 1100], { scroll: true });
    // 셸: 가이드, 설정
    await click('사용자 가이드', 900); await S('shell-guide', 1440, FP); await closeAll();
    await click('게임 설정', 900); await S('shell-settings', 1440, { scroll: true, maxParts: 4, scrollSel: 'dialog *, dialog' }); await closeAll();
    // 에셋
    await tab('에셋'); await S('assets-list-cards', [1440, 1100]);
    await click(/^동굴 박쥐/, 1200); await S('asset-detail-character', 1440);
    await click(/^walk/, 800); await click('쓴 색과 팔레트', 600); await S('asset-detail-character-walk', [1440, 1100], { scroll: true });
    await closeAll(); await click('애니메이션 만들기', 1000); await S('asset-animation-make', [1440, 1100], FP);
    await click('walk 완료', 900); await S('asset-animation-make-done-clip', 1440, FP); await closeAll();
    await click('제작 화면 열기', 1300); await S('maker-character-done', 1440, { scroll: true });
    for (const [k, id] of [[/^1 디자인/, 'design'], [/^2 픽셀/, 'pixel'], [/^3 관절/, 'joints'], [/^4 부위/, 'parts']]) { await click(k, 1000); await S('maker-step-' + id, 1440, { scroll: true, maxParts: 3 }); }
    for (const [re, id] of [[/^draft_cave_rock/, 'prop'], [/^draft_cave_stone/, 'material'], [/^draft_cave_tiles/, 'tileset'], [/^draft_cave_arena/, 'map'], [/^생쥐\s*캐릭터/, 'character-base-only'], [/^바위 골렘/, 'character-new-anim']]) { await openAsset(re); await S('asset-detail-' + id, 1440, { scroll: true }); }
    for (const [re, id] of [[/^draft_cave_arena/, 'map'], [/^draft_cave_rock/, 'prop'], [/^생쥐\s*캐릭터/, 'character-base-only']]) { await openAsset(re); await click('제작 화면 열기', 1300); await S('maker-' + id, 1440, { scroll: true }); }
    // 새 에셋
    await click('새로 만들기', 1200); await S('asset-new-character', [1440, 1100], { scroll: true });
    await click('자세히 정하기', 900); await S('asset-new-character-detail', 1440); await closeAll();
    const fold = page.getByRole('button', { name: '자세히 정하기 접기' }); if (await fold.count()) { await fold.click(); await page.waitForTimeout(300); }
    for (const [k, id] of [['아이템', 'item'], ['프롭', 'prop'], ['재질', 'material'], ['타일셋', 'tileset'], ['맵', 'map']]) { await click(k, 600); await S('asset-new-' + id, 1440, { scroll: true, maxParts: 2 }); }
    await click('캐릭터', 400);
    // 스킬·이펙트
    await tab('스킬·이펙트'); await S('skills-list', 1440);
    await click('목록', 600); await S('skills-list-rows', [1440, 1100], { scroll: true }); await click('카드', 600);
    await click('새 스킬', 1000); await S('skill-new', 1440);
    await tab('스킬·이펙트'); await click(/^스?\s*용암탄/, 1500); await S('skill-sheet', [1440, 1100], { scroll: true, maxParts: 3 });
    await S('skill-sheet-right-column', 1440, { scroll: true, maxParts: 4, scrollSel: '.sk-side' });
    for (const [k, id] of [['공격 범위', 'range'], ['Godot에서 맞는지 검사', 'godot'], ['맵에서 싸워 보기', 'map']]) { await click(k, 1000); await S('skill-sheet-view-' + id, 1440); }
    await click('앱에서 미리 보기', 800);
    await click(/^모든 값 펼치기/, 1000); await S('skill-sheet-all-values', 1440, FP); await closeAll();
    await tab('스킬·이펙트'); await click(/거미 마왕 앞다리/, 1500); await S('skill-sheet-v2', 1440, { scroll: true, maxParts: 3 });
    await tab('스킬·이펙트'); await click('새 이펙트', 1000); await S('effect-new', 1440);
    await tab('스킬·이펙트'); await click(/거미 내리찍기 충격파/, 1500); await S('effect-sheet', 1440);
    await tab('스킬·이펙트'); await click(/draft_lunge_trail · 초안/, 1500); await S('effect-sheet-draft', 1440);
    await tab('스킬·이펙트'); await click('자유 실험', 1500); await S('free-experiment', [1440, 1100], { scroll: true, maxParts: 3 });
    // 로직 검사, 정리
    await tab('로직 검사'); await S('logic-check', 1440);
    await tab('정리'); await S('cleanup', [1440, 1100], { scroll: true, maxParts: 3 });
    await tab(/^할 일/);
  } catch (e) { console.error('ERR', e.message.split('\n').slice(0, 3).join('\n')); await page.screenshot({ path: __dirname + '/err.png', scale: 'css' }); }
  await b.close().catch(() => {});
})();
