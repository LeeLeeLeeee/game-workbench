/* Workbench 전체 디자인 시안. 외부 의존성 없음.
   저장·실행·등록·판단은 이 페이지 메모리 안에서만 일어나는 시뮬레이션이다. 실제 프로젝트 파일은 바뀌지 않는다. */
(() => {
  'use strict';

  /* ───────────── 기본 도구 ───────────── */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const josa = (w) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c <= 11171 && c % 28 ? '을' : '를'; };
  const ICON = {
    play: '<path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/>',
    pause: '<path d="M4.5 3.5h2.4v9H4.5zM9.1 3.5h2.4v9H9.1z" fill="currentColor"/>',
    prev: '<path d="M10 3.5 5.5 8l4.5 4.5" class="st"/>',
    next: '<path d="m6 3.5 4.5 4.5L6 12.5" class="st"/>',
    restart: '<path d="M4 3.5v9" class="st"/><path d="M12.5 3.5 6.5 8l6 4.5z" fill="currentColor"/>',
    external: '<path d="M9.5 2.5h4v4M13.5 2.5 8 8M12 9.5v4H2.5V4H6.5" class="st"/>',
    folder: '<path d="M2 4h4.2l1.4 1.5H14V13H2z" class="st"/>',
    back: '<path d="M7 3.5 2.5 8 7 12.5M2.5 8h11" class="st"/>',
    chev: '<path d="m6 4 4 4-4 4" class="st"/>',
    gear: '<circle cx="8" cy="8" r="2.2" class="st"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" class="st"/>',
    plus: '<path d="M8 3v10M3 8h10" class="st"/>',
    copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" class="st"/><path d="M3 10.5v-7a1 1 0 0 1 1-1h7" class="st"/>',
    check: '<path d="m3.5 8.5 3 3 6-7" class="st"/>',
    close: '<path d="m4 4 8 8M12 4l-8 8" class="st"/>',
  };
  const icon = (n, s = 16) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 16 16" aria-hidden="true">${ICON[n]}</svg>`;
  let toastTimer = 0;
  function toast(html) {
    const t = $('#toast'); t.innerHTML = html; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
  }

  /* ───────────── 그림 파일 ───────────── */
  const GA = '../gym-workbench/assets/';
  const STY = '../../../app/src/renderer/assets/maker/art-styles/';
  const GYM_SRC = '../gym-workbench/proposal.html';
  const IMG = {};
  let renderQueued = false;
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  }
  function img(src) {
    if (!IMG[src]) {
      const i = new Image();
      i.onload = queueRender;
      i.onerror = () => { i.dataset.err = '1'; queueRender(); };
      i.src = src; IMG[src] = i;
    }
    return IMG[src];
  }
  const isReady = (s) => !!s && (s instanceof HTMLCanvasElement || (s.complete && s.naturalWidth > 0));

  const SHEETS = {
    batBase: { src: GA + 'bat-base.png', fw: 92, fh: 72, file: 'art/characters/bat/기준그림.png' },
    batWalk: { src: GA + 'bat-walk.png', fw: 92, fh: 72, file: 'art/characters/bat/walk.png' },
    batAttack: { src: GA + 'bat-attack.png', fw: 92, fh: 72, file: 'art/characters/bat/attack.png' },
    slimeBase: { src: GA + 'slime-base.png', fw: 72, fh: 64, file: 'art/characters/slime/기준그림.png' },
    slimeAttack: { src: GA + 'slime-attack.png', fw: 72, fh: 64, file: 'art/characters/slime/attack.png' },
  };
  const POSES = { batWalk: { src: GA + 'bat-walk-poses.png', cols: 4 } };
  const sheetSrc = (k) => (SHEETS[k] ? SHEETS[k].canvas || img(SHEETS[k].src) : null);

  /* manifest: 실제 JSON을 읽는다. 로컬 파일로 열어 fetch가 막히면 같은 값의 내장 사본을 쓴다. */
  const I = (intent, next) => ({ intent, next });
  const MAN = {
    bat: { displayName: '동굴 박쥐', motions: {
      '기준그림': { frameWidth: 92, frameHeight: 72, frameCount: 1 },
      idle: { frameWidth: 92, frameHeight: 72, frameCount: 8, durations: [85, 70, 100, 55, 95, 85, 75, 65], loop: true,
        frameIntents: [I('날개 든 준비', '날개가 더 위로 올라감'), I('날개 상승', '날개가 가장 높이 펼쳐짐'), I('가장 높이 펼침', '수평으로 내려치기 시작'), I('수평 내려치기', '날개가 가장 낮게 펼쳐짐'), I('가장 낮게 펼침', '낮게 접히기 시작'), I('낮게 접음', '접힌 날개가 풀리며 회복'), I('접음·회복', '반쯤 열리며 위로 올라감'), I('반쯤 펴며 상승', '1번 준비 자세로 이어짐(반복)')],
        keyPoses: { file: 'references/idle.png', columns: 4, frames: [1, 2, 3, 4, 5, 6, 7, 8] } },
      walk: { frameWidth: 92, frameHeight: 72, frameCount: 8, durations: [110, 70, 60, 80, 90, 100, 80, 90], loop: true,
        frameIntents: [I('위로 든 준비', '더 넓게 수평으로 펼쳐짐'), I('넓게 수평 펼침', '강하게 내려치며 몸이 앞으로 기욺'), I('강한 내려치기·앞 기움', '날개가 가장 낮게 펼쳐짐'), I('가장 낮게 펼침', '날개를 접기 시작'), I('접기 시작', '가장 많이 접으며 위로 올림'), I('가장 접은 상승', '날개가 다시 열리기 시작'), I('다시 펼침', '높이 든 반쯤 준비 자세로'), I('높이 든 반준비', '1번 준비 자세로 이어짐(반복)')],
        keyPoses: { file: 'references/walk.png', columns: 4, frames: [1, 2, 3, 4, 5, 6, 7, 8] } },
      attack: { frameWidth: 92, frameHeight: 72, frameCount: 8, durations: [110, 150, 70, 55, 130, 100, 110, 200], loop: false,
        frameIntents: [I('날개 든 준비', '날개를 뒤로 당기고 머리를 숙임'), I('날개 당김·머리 숙임', '급강하 시작, 입이 열리기 시작'), I('급강하 시작·입 열림', '앞·아래로 더 내려가며 입 크게 벌림'), I('급강하·입 벌림', '가장 멀고 낮은 곳에서 물기'), I('가장 낮은 물기 타격', '날개를 넓게 펴 제동'), I('날개 펴 제동', '속도를 줄이며 자세 회복'), I('회복', '준비 자세로 정리'), I('준비 유지', '마지막 자세 유지')],
        keyPoses: { file: 'references/attack.png', columns: 4, frames: [1, 2, 3, 4, 5, 6, 7, 8] } },
    } },
    slime: { displayName: '용암 슬라임', motions: {
      '기준그림': { frameWidth: 72, frameHeight: 64, frameCount: 1 },
      idle: { frameWidth: 72, frameHeight: 64, frameCount: 8, durations: [200, 160, 150, 240, 170, 150, 260, 180], loop: true },
      walk: { frameWidth: 72, frameHeight: 64, frameCount: 8, durations: [130, 60, 90, 150, 80, 70, 110, 140], loop: true },
      attack: { frameWidth: 72, frameHeight: 64, frameCount: 8, durations: [100, 180, 60, 50, 150, 90, 120, 200], loop: false },
    } },
  };
  const MAN_FROM = { bat: '내장 사본', slime: '내장 사본' };
  ['bat', 'slime'].forEach((k) => {
    fetch(GA + k + '.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { MAN[k] = j; MAN_FROM[k] = `${k}.json`; queueRender(); })
      .catch(() => { /* file://로 열면 내장 사본을 그대로 쓴다 */ });
  });

  /* ───────────── 시안용 예시 그림 (점선 '예시'로 표시) ───────────── */
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function pc(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); fn(x, w, h); return c; }
  const ART = {};
  const memo = (key, make) => ART[key] || (ART[key] = make());
  const SWORD = ['..............kk', '.............kwk', '............kwsk', '...........kwsk.', '..........kwsk..', '.........kwsk...', '........kwsk....', '..kk...kwsk.....', '..kgk.kwsk......', '...kgkwsk.......', '....kgsk........', '....kbkgk.......', '...kbk.kgk......', '..kbk...kk......', '.kpk............', '.kk.............'];
  const SWORD_PAL = [{ g: '#d6a637', b: '#6b4226' }, { g: '#9aa3ad', b: '#3a2a4a' }, { g: '#b5563a', b: '#2f3b2a' }];
  const sword = (v = 0) => memo(`sword${v}`, () => pc(16, 16, (x) => {
    const P = { k: '#1d1a22', w: '#e9edf2', s: '#9aa3ad', g: SWORD_PAL[v].g, b: SWORD_PAL[v].b, p: SWORD_PAL[v].g };
    SWORD.forEach((r, y) => [...r].forEach((ch, i) => { if (P[ch]) { x.fillStyle = P[ch]; x.fillRect(i, y, 1, 1); } }));
  }));
  const CRATE_PAL = [['#8a5a32', '#a06a3c', '#5a3a20', '#2a1a10'], ['#7a6a52', '#958267', '#4f4434', '#211c15'], ['#9a6232', '#b7783f', '#62401f', '#2a1a10']];
  const crate = (v = 0) => memo(`crate${v}`, () => pc(16, 16, (x) => {
    const P = CRATE_PAL[v];
    x.fillStyle = P[3]; x.fillRect(1, 2, 14, 14);
    x.fillStyle = P[0]; x.fillRect(2, 3, 12, 12);
    x.fillStyle = P[1]; for (let i = 0; i < 3; i++) x.fillRect(2, 3 + i * 4, 12, 1);
    x.fillStyle = P[2]; x.fillRect(2, 3, 1, 12); x.fillRect(13, 3, 1, 12); x.fillRect(2, 14, 12, 1);
    for (let i = 0; i < 10; i++) { x.fillStyle = P[2]; x.fillRect(3 + i, 13 - i, 1, 1); x.fillStyle = P[1]; x.fillRect(4 + i, 13 - i, 1, 1); }
  }));
  const stone = (v = 0, n = 16) => memo(`stone${v}-${n}`, () => pc(n, n, (x) => {
    const r = rng(11 + v * 7); const C = ['#6d7178', '#767a81', '#62666d', '#7e828a'];
    for (let y = 0; y < n; y++) for (let i = 0; i < n; i++) { x.fillStyle = C[Math.floor(r() * C.length)]; x.fillRect(i, y, 1, 1); }
    const h = n / 2; x.fillStyle = '#3a3c41';
    x.fillRect(0, h - 1, n, 1); x.fillRect(0, n - 1, n, 1);
    x.fillRect(Math.round(n * (0.5 + v * 0.08)), 0, 1, h - 1); x.fillRect(Math.round(n * (0.12 + v * 0.06)), h, 1, h - 1);
  }));
  const G_COL = ['#4f8a3c', '#5a9844', '#47803a'], D_COL = ['#8a6a44', '#7f6140', '#94744c'];
  const gdTile = (bits, seed = 1) => memo(`gd${bits}-${seed}`, () => pc(16, 16, (x) => {
    const r = rng(seed * 31 + bits);
    const grass = (i, y) => (i < 0 || i > 15 || y < 0 || y > 15 ? null : !!(bits & (1 << ((y < 8 ? 0 : 2) + (i < 8 ? 0 : 1)))));
    for (let y = 0; y < 16; y++) for (let i = 0; i < 16; i++) {
      const g = grass(i, y); const nb = [grass(i - 1, y), grass(i + 1, y), grass(i, y - 1), grass(i, y + 1)];
      let col = (g ? G_COL : D_COL)[Math.floor(r() * 3)];
      if (g && nb.includes(false)) col = '#3d6b2e';
      else if (!g && nb.includes(true)) col = '#6e5233';
      x.fillStyle = col; x.fillRect(i, y, 1, 1);
    }
  }));
  const atlas16 = () => memo('atlas16', () => pc(64, 64, (x) => { for (let b = 0; b < 16; b++) x.drawImage(gdTile(b), (b % 4) * 16, Math.floor(b / 4) * 16); }));
  const MAPC = { g: ['#5a9844', '풀'], d: ['#8a6a44', '흙길·광장'], w: ['#3f6fa8', '연못'], c: ['#d08a45', '나무 상자(프롭)'] };
  function mapCells(w = 24, h = 16) {
    const cy = Math.floor(h / 2), cx = Math.floor(w / 2); const cells = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) {
        let c = 'g';
        if (y === cy || x === cx) c = 'd';
        if (Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 1) c = 'd';
        const dx = (x - (w - 5)) / 3, dy = (y - 3) / 2; if (dx * dx + dy * dy <= 1) c = 'w';
        row.push(c);
      }
      cells.push(row);
    }
    [[cx - 4, cy - 2], [cx + 3, cy - 2], [cx + 4, cy + 2], [cx - 3, cy + 3]].forEach(([x, y]) => { if (cells[y] && cells[y][x] === 'g') cells[y][x] = 'c'; });
    return cells;
  }
  const mapChart = () => memo('mapChart', () => { const m = mapCells(); return pc(24, 16, (x) => m.forEach((r, y) => r.forEach((c, i) => { x.fillStyle = MAPC[c][0]; x.fillRect(i, y, 1, 1); }))); });
  const mapDraft = () => memo('mapDraft', () => { const m = mapCells(); return pc(24 * 16, 16 * 16, (x) => m.forEach((r, y) => r.forEach((c, i) => {
    const X = i * 16, Y = y * 16;
    if (c === 'w') { x.fillStyle = '#3f6fa8'; x.fillRect(X, Y, 16, 16); x.fillStyle = '#5b8bc4'; x.fillRect(X + 3, Y + 5, 5, 1); x.fillRect(X + 9, Y + 11, 4, 1); return; }
    x.drawImage(gdTile(c === 'd' ? 0 : 15, (i * 7 + y * 3) % 5 + 1), X, Y);
    if (c === 'c') x.drawImage(crate(0), X, Y);
  }))); });
  const ART_IDS = new WeakMap(); let artSeq = 0;
  const artId = (c) => { if (!ART_IDS.has(c)) ART_IDS.set(c, ++artSeq); return ART_IDS.get(c); };
  const tiled = (src, nx, ny) => memo(`tiled-${nx}-${ny}-${artId(src)}`, () => pc(src.width * nx, src.height * ny, (x) => { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) x.drawImage(src, i * src.width, j * src.height); }));

  /* 캐릭터 후보(그림체 견본 재사용)를 줄여 만든 픽셀 그림 예시 */
  const PIXEL = {};
  function pixelOf(styleId) {
    if (PIXEL[styleId]) return PIXEL[styleId];
    const im = img(STY + styleId + '.png'); if (!isReady(im)) return null;
    const W = im.naturalWidth, H = im.naturalHeight;
    const c = pc(34, 64, (x) => {
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.drawImage(im, W * 0.25, H * 0.03, W * 0.5, H * 0.94, 0, 0, 34, 64);
      try {
        const d = x.getImageData(0, 0, 34, 64);
        for (let i = 0; i < d.data.length; i += 4) { const lum = Math.min(d.data[i], d.data[i + 1], d.data[i + 2]); d.data[i + 3] = lum > 222 ? 0 : 255; }
        x.putImageData(d, 0, 0);
      } catch (e) { /* 다른 출처면 배경 제거를 건너뛴다 */ }
    });
    PIXEL[styleId] = c; return c;
  }

  /* ───────────── 제품 데이터 (현재 코드 기준) ───────────── */
  const VIEWS = [['side', '옆모습', '2D 횡스크롤'], ['top-down', '탑다운', '위에서 비스듬히 · 2D RPG'], ['quarter', '쿼터뷰', '2.5D · 아이소메트릭']];
  const FAMILIES = [['classic', '클래식 게임풍', '콘솔 · RPG · 아케이드'], ['character', '만화·캐릭터풍', '카툰 · 셀 애니 · 그래픽'], ['clean', '간결한 픽셀풍', '아이콘 · 클린 · 소프트'], ['volume', '재질·입체풍', '미니어처 · 회화 · 마모']];
  const TR = { shape: { round: '둥글게', balanced: '균형 있게', angular: '각지게' }, shading: { simple: '간결한 면', cel: '선명한 셀', stepped: '풍부한 단계' }, surface: { smooth: '매끈하게', material: '재질 구분', worn: '낡은 질감' }, detail: { minimal: '간결', standard: '기본', rich: '세밀' }, mood: { cozy: '포근', lively: '경쾌', calm: '차분', somber: '음산', eerie: '기묘' } };
  const TR_LABEL = { shape: '형태', shading: '명암', surface: '표면', detail: '디테일', mood: '분위기' };
  const ST = (id, f, label, note, prompt, t) => ({ id, f, label, note, prompt, t: { shape: t[0], shading: t[1], surface: t[2], detail: t[3], mood: t[4] } });
  const STYLES = [
    ST('console', 'classic', '초기 콘솔', '큰 색 덩어리 · 핵심 특징만', 'Early console pixel art', ['balanced', 'simple', 'smooth', 'minimal', 'lively']),
    ST('classic-rpg', 'classic', '16비트 RPG', '정돈된 픽셀 · 읽히는 재질', 'Classic 16-bit RPG pixel art', ['balanced', 'stepped', 'material', 'standard', 'calm']),
    ST('arcade', 'classic', '아케이드', '강한 면 분할 · 또렷한 형태', 'Arcade sprite pixel art', ['angular', 'cel', 'material', 'standard', 'lively']),
    ST('rounded-cartoon', 'character', '둥근 카툰', '둥근 인상 · 단순한 표정', 'Cartoon pixel art', ['round', 'simple', 'smooth', 'minimal', 'cozy']),
    ST('cel-anime', 'character', '셀 애니', '정돈된 얼굴 · 뚜렷한 그림자', 'Cel-animation pixel art', ['balanced', 'cel', 'smooth', 'standard', 'lively']),
    ST('graphic-poster', 'character', '그래픽 포스터', '대담한 면 · 각진 명암 덩어리', 'Graphic poster pixel art', ['angular', 'cel', 'smooth', 'minimal', 'calm']),
    ST('icon-minimal', 'clean', '아이콘 미니멀', '필수 특징만 · 매우 적은 세부', 'Minimal icon-like pixel art', ['balanced', 'simple', 'smooth', 'minimal', 'calm']),
    ST('clean-pixel', 'clean', '클린 픽셀', '명료한 경계 · 잡음 없는 면', 'Clean contemporary pixel art', ['balanced', 'cel', 'smooth', 'standard', 'calm']),
    ST('soft-pixel', 'clean', '소프트 픽셀', '완만한 단계 명암 · 선명한 픽셀', 'Softly modeled pixel art with crisp pixel steps', ['round', 'stepped', 'smooth', 'standard', 'cozy']),
    ST('miniature', 'volume', '미니어처', '작은 입체물 같은 부피감', 'Miniature-like volumetric pixel art', ['round', 'stepped', 'material', 'standard', 'calm']),
    ST('painterly', 'volume', '픽셀 페인터리', '색 덩어리를 쌓은 재질과 명암', 'Painterly pixel art built from discrete connected colour clusters', ['balanced', 'stepped', 'material', 'rich', 'calm']),
    ST('rough-retro', 'volume', '거친 레트로', '큰 마모 흔적 · 디더링 없음', 'Retro pixel art', ['angular', 'stepped', 'worn', 'standard', 'somber']),
  ];
  const styleOf = (id) => STYLES.find((s) => s.id === id) || null;
  const TPLS = [['human', '사람', '머리 1/7 · 두 발', 'biped', 7, 1, 1, 1], ['small', '소인', '머리 1/3 · 짧은 다리 · 긴 팔', 'biped', 3, 1.25, 0.7, 1], ['giant', '거인', '머리 1/9 · 넓은 어깨', 'biped', 9, 1, 1.05, 1.45], ['quadruped', '네발 동물', '다리 4개 · 꼬리', 'quadruped', 5, 1, 1, 1], ['empty', '빈 뼈대', '뿌리 하나에서 직접 만듭니다', 'custom', 7, 1, 1, 1]]
    .map(([id, label, line, body, head, arm, leg, shoulder]) => ({ id, label, line, body, head, arm, leg, shoulder }));
  const KINDS = [
    { id: 'character', label: '캐릭터', ex: '고블린, 기사, 동물', stages: [['design', '디자인'], ['pixel', '픽셀 그림'], ['joints', '관절'], ['parts', '부위'], ['complete', '완성']] },
    { id: 'item', label: '아이템', ex: '칼, 물약, 열쇠', finish: '잡는 점', stages: [['design', '디자인'], ['pixel', '픽셀 그림'], ['finish', '마무리'], ['complete', '완성']] },
    { id: 'prop', label: '프롭', ex: '나무, 돌, 상자, 집', finish: '바닥 기준점·충돌 범위', stages: [['design', '디자인'], ['pixel', '픽셀 그림'], ['finish', '마무리'], ['complete', '완성']] },
    { id: 'material', label: '재질', ex: '철판, 천, 풀, 돌바닥', finish: '타일 반복·이음새', stages: [['design', '디자인'], ['pixel', '픽셀 그림'], ['finish', '마무리'], ['complete', '완성']] },
    { id: 'tileset', label: '타일셋', ex: '풀↔흙 경계, 벽', finish: '경계 아틀라스', stages: [['design', '디자인'], ['pixel', '픽셀 그림'], ['finish', '마무리'], ['complete', '완성']] },
    { id: 'map', label: '맵', ex: '마을, 숲', finish: 'Godot에서 직접 배치', stages: [['design', '디자인'], ['pixel', '칸 색상표'], ['finish', '배치 초안'], ['complete', '완성']] },
  ];
  const kindOf = (j) => KINDS.find((k) => k.id === j.kind);
  const STATE_LABEL = { before_run: '실행 전', agent_turn: '에이전트 차례', running: '에이전트 작업 중', stale: '멈춘 것 같음', review: '내 확인 차례', done: '완료', failed: '실패', waiting: '대기' };
  const STATE_CLS = { before_run: 'turn', agent_turn: 'turn', running: 'run', stale: 'attn', review: 'attn', done: 'done', failed: 'attn', waiting: 'notyet' };
  const LIST_STATES = [['review', '내 확인 차례'], ['active', '제작 중'], ['draft', '작성 중'], ['attention', '수정·오류'], ['ready', '완성·등록']];
  const PRESETS = [
    ['idle', '대기', 6, 160, true, '몸통의 작은 호흡과 장비의 후행 움직임. 발은 같은 자리에 두고 마지막에서 처음으로 자연스럽게 연결.'],
    ['walk', '걷기', 8, 100, true, '제자리 보행. 접지 → 내려감 → 교차 → 올라감을 양발에 배분. 접지한 발의 미끄러짐과 몸통 떨림 확인.'],
    ['attack', '공격', 8, 90, false, '예비 동작 → 타격 → 회수. 타격 직전은 짧게, 타격 자세는 읽히게 유지. 무기와 잡은 손을 연결하고 시작 자세로 회수.'],
    ['dash', '돌진', 6, 70, false, '준비 → 강한 밀기 → 돌진 → 제동. 이동은 게임 코드가 담당하는 제자리 동작. 몸통 기울기와 힘의 방향을 읽히게.'],
    ['die', '쓰러짐', 8, 130, false, '충격 → 균형 상실 → 쓰러짐 → 정지. 마지막 자세를 유지하며 처음으로 되돌아가지 않음.'],
    ['hurt', '피격', 4, 100, false, '충격 → 움츠림 → 회복. 얼굴과 장비를 유지하고 짧고 분명한 실루엣 변화.'],
    ['run', '달리기', 8, 80, true, '제자리 달리기. 접지와 공중 구간을 구분하고 팔·장비의 후행 움직임. 마지막에서 처음으로 연결.'],
  ].map(([id, label, frames, ms, loop, plan]) => ({ id, label, frames, ms, loop, plan }));
  const GAME_PAL = ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179', '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57'];

  function newJob(o) {
    const base = {
      key: o.key || o.id, id: '', name: '', kind: 'character', kindChosen: true, sent: false, listed: true, step: 'kind', maxStep: 0, si: 0, st: 'waiting',
      picked: null, waitKind: null, fail: null, updated: '방금', log: [], registered: false,
      setup: {}, crit: { style: null, family: 'classic', desc: '', gear: '', keep: '', pal: [], grid: 64, outline: 'dark' },
    };
    const j = { ...base, ...o, crit: { ...base.crit, ...(o.crit || {}) } };
    j.setup = { ...defaultSetup(j.kind), ...(o.setup || {}) };
    return j;
  }
  function defaultSetup(kind) {
    return ({ character: { template: 'human', head: 7, arm: 1, leg: 1, shoulder: 1 }, item: { size: 32, held: true }, prop: { w: 1, h: 1, up: 0, shadow: true }, material: { tile: 16, repeat: 'both', variants: 3 }, tileset: { layout: 16, upper: '풀', lower: '흙' }, map: { w: 24, h: 16, tilesets: ['grass_dirt'], props: ['wood_crate'], desc: '' } })[kind];
  }
  const STEPS = ['kind', 'setup', 'criteria', 'request'];
  const JOBS = [
    newJob({ id: 'traveler', name: '여행자', kind: 'character', sent: true, step: 'progress', maxStep: 3, si: 0, st: 'review', updated: '4분 전',
      crit: { style: 'classic-rpg', family: 'classic', desc: 'A young traveler walking a forest path, side view.', gear: '허리 가방, 주황 스카프', keep: '초록 눈, 스카프 끝자락, 무릎까지 오는 갈색 장화', pal: ['#2a1d1a', '#7a3b22', '#c0552c', '#e98a3d', '#f1c7a1', '#2f6b6b', '#4f9a8f', '#5a3a28', '#8a5a3a', '#d9b86a'], grid: 64 },
      log: [{ t: '12분 전', x: '요청 저장' }, { t: '11분 전', x: 'Codex에서 시작' }, { t: '4분 전', x: '디자인 후보 3장 도착' }] }),
    newJob({ id: 'iron_sword', name: '철검', kind: 'item', sent: true, step: 'progress', maxStep: 3, si: 1, st: 'running', picked: 0, updated: '1분 전', setup: { size: 16, held: true },
      crit: { style: 'clean-pixel', family: 'clean', desc: 'A plain iron short sword.', keep: '금색 손잡이 테', pal: ['#1d1a22', '#e9edf2', '#9aa3ad', '#d6a637', '#6b4226'] },
      log: [{ t: '20분 전', x: '요청 저장' }, { t: '18분 전', x: 'Claude Code에서 시작' }, { t: '9분 전', x: '후보 1 확정' }] }),
    newJob({ id: 'wood_crate', name: '나무 상자', kind: 'prop', sent: false, step: 'criteria', maxStep: 2, setup: { w: 1, h: 1, up: 0, shadow: true }, crit: { family: 'classic' } }),
    newJob({ id: 'stone_floor', name: '돌바닥', kind: 'material', sent: true, step: 'progress', maxStep: 3, si: 3, st: 'done', picked: 0, updated: '어제', setup: { tile: 16, repeat: 'both', variants: 3 },
      crit: { style: 'rough-retro', family: 'volume', desc: 'Grey flagstone floor.', pal: ['#3a3c41', '#62666d', '#6d7178', '#767a81', '#7e828a'] }, log: [{ t: '어제', x: '마무리 확정 · 완성' }] }),
    newJob({ id: 'grass_dirt', name: '풀↔흙 경계', kind: 'tileset', sent: true, step: 'progress', maxStep: 3, si: 2, st: 'failed', picked: 0, updated: '32분 전', setup: { layout: 16, upper: '풀', lower: '흙' },
      fail: '편집 파일(.aseprite)을 만들지 못했습니다. 그림과 경계 맞물림 검사는 통과했습니다.', crit: { style: 'classic-rpg', family: 'classic', pal: [...G_COL, ...D_COL, '#3d6b2e', '#6e5233'] },
      log: [{ t: '1시간 전', x: '픽셀 그림 확정' }, { t: '32분 전', x: '마무리 실패: aseprite 검사' }] }),
    newJob({ id: 'forest_village', name: '숲 마을', kind: 'map', sent: true, step: 'progress', maxStep: 3, si: 2, st: 'review', picked: 0, updated: '6분 전',
      setup: { w: 24, h: 16, tilesets: ['grass_dirt'], props: ['wood_crate'], desc: '숲 가운데 작은 마을. 흙길이 광장으로 모이고 북동쪽에 연못이 있습니다.' }, crit: { style: 'classic-rpg', family: 'classic' },
      log: [{ t: '40분 전', x: '견본 확정' }, { t: '25분 전', x: '칸 색상표 확정' }, { t: '6분 전', x: '배치 초안 도착' }] }),
  ];
  /* 작업은 바뀌지 않는 key로 찾는다. 새 에셋의 이름(id)을 입력하는 동안 다른 작업과 섞이지 않게 하기 위해서다. */
  const job = (key) => JOBS.find((j) => j.key === key) || null;

  const REGS = [
    { id: 'bat', name: '동굴 박쥐', man: 'bat', base: 'batBase', sheets: { '기준그림': 'batBase', walk: 'batWalk', attack: 'batAttack' }, poses: { walk: 'batWalk' }, added: {}, anims: [],
      palette: { attack: 3 },
      gym: [{ id: 'bat_bite_hit', name: '박쥐 물기가 슬라임에 한 번 맞는다', motion: 'attack', role: '공격' }, { id: 'slime_pounce_once', name: '슬라임 덮치기는 한 번만 피해를 준다', motion: 'walk', role: '맞는 쪽' }] },
    { id: 'slime', name: '용암 슬라임', man: 'slime', base: 'slimeBase', sheets: { '기준그림': 'slimeBase', attack: 'slimeAttack' }, poses: {}, added: {}, anims: [], palette: {},
      gym: [{ id: 'slime_pounce_once', name: '슬라임 덮치기는 한 번만 피해를 준다', motion: 'attack', role: '공격' }, { id: 'bat_bite_hit', name: '박쥐 물기가 슬라임에 한 번 맞는다', motion: '기준그림', role: '맞는 쪽' }] },
  ];
  const reg = (id) => REGS.find((r) => r.id === id) || null;
  const motionIds = (r) => [...Object.keys(MAN[r.man].motions), ...Object.keys(r.added)];
  const motionOf = (r, id) => r.added[id] || MAN[r.man].motions[id] || null;
  const sheetOf = (r, id) => (r.added[id] ? r.added[id].sheet : r.sheets[id] || null);

  /* ───────────── 상태 ───────────── */
  const S = {
    project: true, startErr: false, view: 'library', game: 'sprite-lab',
    games: {
      'sprite-lab': { name: 'Sprite Lab', path: '~/agent-lab/game-workbench/examples/sprite-lab', godot: '/Applications/Godot.app', addon: '', charDir: 'art/characters', fps: 12, pal: 'art/palette.gpl', palState: 'ok', view: 'side', tile: 16 },
      'pixel-knights': { name: 'Pixel Knights', path: '~/agent-lab/game-workbench/examples/pixel-knights', godot: '/Applications/Godot.app', addon: '0.3.0', charDir: 'characters', fps: 12, pal: '', palState: 'none', view: 'side', tile: 16 },
    },
    lib: { q: '', kind: 'all', state: 'all', mode: 'cards', none: false },
    jobId: null, peek: null, pick: {}, redo: false, renaming: false, deleting: false, mzoom: 'fit', part: null, seams: true,
    regId: 'bat', motion: 'walk', vdraft: { v: null, memo: '' }, verdicts: {},
    returnGym: null, returnAsset: null, animSel: null, animForm: null, fixOpen: false,
    settings: false, welcome: false, copied: '', gymXo: false, gymState: 'normal', newSeq: 1,
  };
  const P = { t: 0, playing: true, speed: 1, loop: true, zoom: 'fit', cmp: 'pose' };
  const HO = { text: '', codex: '', claude: '' };

  /* ───────────── 캔버스 그리기 ───────────── */
  let DRAW = [];
  const dc = (fn, attrs = '') => { DRAW.push(fn); return `<canvas data-d="${DRAW.length - 1}" ${attrs}></canvas>`; };
  function paintAll() { $$('canvas[data-d]').forEach((c) => { const fn = DRAW[Number(c.dataset.d)]; if (fn) fn(c); }); }
  function fitK(box, sw, sh, pad = 24, max = 10) {
    if (!box) return 1;
    return Math.max(1, Math.min(max, Math.floor(Math.min((box.clientWidth - pad) / sw, (box.clientHeight - pad) / sh))));
  }
  function blit(c, src, sx, sy, sw, sh, o = {}) {
    if (!isReady(src)) { c.width = 1; c.height = 1; return 0; }
    let k = o.k;
    if (!k) { c.width = 1; c.height = 1; k = fitK(c.closest('[data-fit]') || c.parentElement, sw, sh, o.pad ?? 24, o.max || 10); }
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    const x = c.getContext('2d'); x.imageSmoothingEnabled = !!o.smooth; x.clearRect(0, 0, c.width, c.height);
    x.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
    c.dataset.k = k;
    return k;
  }
  const spriteCv = (key, f = 0, o = {}) => dc((c) => { const s = SHEETS[key]; blit(c, sheetSrc(key), f * s.fw, 0, s.fw, s.fh, o); });
  const artCv = (src, o = {}) => dc((c) => { if (src) blit(c, src, 0, 0, src.width, src.height, o); });
  const lazyCv = (get, o = {}) => dc((c) => { const src = get(); if (src) blit(c, src, 0, 0, src.width, src.height, o); else { c.width = 1; c.height = 1; } });

  /* ───────────── 목록 상태 ───────────── */
  function listState(j) {
    if (!j.sent) return 'draft';
    if (j.st === 'review') return 'review';
    if (j.st === 'failed' || j.st === 'stale') return 'attention';
    if (j.st === 'done') return 'ready';
    return 'active';
  }
  const stageState = (j, i) => (!j.sent ? 'waiting' : i < j.si ? 'done' : i > j.si ? 'waiting' : j.st);
  const badge = (st, txt) => `<span class="badge ${STATE_CLS[st] || 'notyet'}">${esc(txt || STATE_LABEL[st])}</span>`;
  function candList(j) {
    if (j.kind === 'character') {
      const fam = (styleOf(j.crit.style) || { f: 'classic' }).f;
      return STYLES.filter((s) => s.f === fam).map((s) => ({ img: STY + s.id + '.png', style: s.id, note: s.label }));
    }
    if (j.kind === 'tileset') return [{ px: atlas16(), note: '경계 견본' }];
    if (j.kind === 'map') return [{ px: mapDraft(), note: '맵 견본' }];
    const make = { item: sword, prop: crate, material: (v) => tiled(stone(v), 2, 2) }[j.kind];
    return [0, 1, 2].map((v) => ({ px: make(v), note: ['기본', '색 변형', '형태 변형'][v] }));
  }
  function pixelArt(j) {
    const v = j.picked ?? 0;
    if (j.kind === 'character') { const c = candList(j)[v]; return c ? pixelOf(c.style) : null; }
    return { item: () => sword(v), prop: () => crate(v), material: () => stone(v), tileset: atlas16, map: mapChart }[j.kind]();
  }
  function thumbOf(j) {
    if (!j.sent) return null;
    if (j.si === 0) { const c = candList(j)[0]; return c.img ? { img: c.img } : { px: c.px }; }
    if (j.kind === 'map' && j.si >= 2) return { px: mapDraft() };
    if (j.kind === 'character') return { get: () => pixelArt(j) };
    return { px: pixelArt(j) };
  }
  function thumbHtml(t, o = {}) {
    if (!t) return '<span class="none">그림 없음 · 요청 작성 중</span>';
    if (t.img) return `<img src="${t.img}" alt="">`;
    if (t.get) return lazyCv(t.get, { pad: o.pad ?? 16, max: o.max || 6 });
    return artCv(t.px, { pad: o.pad ?? 16, max: o.max || 6 });
  }

  /* ───────────── 렌더 ───────────── */
  function render() {
    const a = document.activeElement; const fid = a && a.id; let sel = null;
    if (fid && a.tagName !== 'SELECT') { try { sel = [a.selectionStart, a.selectionEnd]; } catch (e) { sel = null; } }
    DRAW = [];
    // 다시 그려도 사용자가 펼치거나 접은 묶음(details)은 그대로 둔다.
    const foldKey = (d) => { const s = d.querySelector('summary'); return s ? [...s.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim() : ''; };
    const folds = {}; $$('details').forEach((d) => { const k = foldKey(d); if (k) folds[k] = d.open; });
    $('#review').innerHTML = reviewHtml();
    $('#topbar').innerHTML = topHtml();
    const gym = S.project && S.view === 'gym';
    $('#page').hidden = gym; $('#gym-host').hidden = !gym;
    if (gym) { ensureGym(); $('#gym-ctx').innerHTML = gymCtxHtml(); } else $('#page').innerHTML = pageHtml();
    const m = $('#modal'); m.hidden = !S.settings; m.innerHTML = S.settings ? settingsHtml() : '';
    $$('details').forEach((d) => { const k = foldKey(d); if (k in folds) d.open = folds[k]; });
    paintAll();
    if (playSpec()) updatePlayback(true);
    if (fid) {
      const el = document.getElementById(fid);
      if (el && el !== document.activeElement) {
        el.focus({ preventScroll: true });
        if (sel && sel[0] != null && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* number 입력 */ } }
      }
    }
  }
  function pageHtml() {
    if (!S.project) return startHtml();
    if (S.game !== 'sprite-lab') return otherGameHtml();
    if (S.view === 'job' && job(S.jobId)) { const j = job(S.jobId); return j.sent ? progressHtml(j) : draftHtml(j); }
    if (S.view === 'asset' && reg(S.regId)) return assetHtml();
    if (S.view === 'anim' && reg(S.regId)) return animHtml();
    return libraryHtml();
  }

  /* ── 시안 검토 바 ── */
  const SCREENS = [['start', '처음 연결'], ['library', '에셋 목록'], ['new', '새 에셋 만들기'], ['job:traveler', '제작 · 여행자 (캐릭터)'], ['job:iron_sword', '제작 · 철검 (아이템)'], ['job:wood_crate', '제작 · 나무 상자 (프롭, 작성 중)'], ['job:stone_floor', '제작 · 돌바닥 (재질, 완성)'], ['job:grass_dirt', '제작 · 풀↔흙 (타일셋, 실패)'], ['job:forest_village', '제작 · 숲 마을 (맵)'], ['asset:bat', '등록 · 동굴 박쥐'], ['asset:slime', '등록 · 용암 슬라임'], ['anim:bat', '애니메이션 · 동굴 박쥐'], ['gym', 'Gym'], ['settings', '게임 설정']];
  function stateSet() {
    if (!S.project) return [['start-empty', '폴더 고르기 전', !S.startErr], ['start-error', 'project.godot 없음', S.startErr]];
    if (S.settings) { const g = S.games[S.game]; return [['set-normal', '기본', !S.welcome && g.palState === 'ok'], ['set-welcome', '처음 추가 직후', S.welcome], ['set-pal-none', '팔레트 미지정', g.palState === 'none'], ['set-pal-err', '팔레트 읽기 오류', g.palState === 'error']]; }
    if (S.view === 'gym') return [['normal', '정상'], ['fail', '검사 실패'], ['running', '실행 중'], ['empty', '상황 없음'], ['unconnected', 'Gym 미연결'], ['saved', '저장 완료']].map(([k, l]) => [`gym-${k}`, l, S.gymState === k]);
    if (S.view === 'job') {
      const j = job(S.jobId); if (!j) return [];
      if (!j.sent) return STEPS.map((s, i) => [`draft-${s}`, ['종류', '구성', '그림 기준', '요청 확인'][i], j.step === s]);
      return ['before_run', 'agent_turn', 'running', 'stale', 'review', 'failed', 'done'].map((k) => [`st-${k}`, k === 'done' ? '완성' : STATE_LABEL[k], j.st === k && (k !== 'done' || j.si === kindOf(j).stages.length - 1)]);
    }
    if (S.view === 'asset') return [['as-bat-walk', '박쥐 walk · 핵심 자세 있음', S.regId === 'bat' && S.motion === 'walk'], ['as-bat-attack', '박쥐 attack · 참조 파일 없음', S.regId === 'bat' && S.motion === 'attack'], ['as-bat-idle', '박쥐 idle · 시트 없음', S.regId === 'bat' && S.motion === 'idle'], ['as-slime', '슬라임 attack · 의도·참조 기록 없음', S.regId === 'slime' && S.motion === 'attack']];
    if (S.view === 'anim') { const a = curAnim(); return [['an-form', '요청 작성', !a], ...['before_run', 'running', 'stale', 'review', 'failed'].map((k) => [`an-${k}`, k === 'review' ? '재생 검토' : k === 'before_run' ? '전달 대기' : STATE_LABEL[k], !!a && a.st === k])]; }
    return [['lib-normal', '기본', !S.lib.none && !S.lib.q], ['lib-search', '빈 검색 결과', !!S.lib.q], ['lib-none', '에셋 없음', S.lib.none], ['no-project', '프로젝트 없음', false]];
  }
  function simLabel() {
    if (!S.project || S.settings || S.game !== 'sprite-lab') return null;
    let st = null;
    if (S.view === 'job') { const j = job(S.jobId); if (!j || !j.sent) return null; st = j.st; }
    else if (S.view === 'anim') { const a = curAnim(); if (!a) return null; st = a.st; }
    else return null;
    if (st === 'before_run' || st === 'agent_turn' || st === 'stale') return '에이전트가 시작함 ▸';
    if (st === 'running') return '결과 도착 ▸';
    return '';
  }
  function reviewHtml() {
    const sim = simLabel();
    return `<strong class="review-title">디자인 시안</strong>
      <span class="review-text">저장·실행·등록·판단은 이 페이지 메모리 안의 시뮬레이션입니다. 실제 파일은 바뀌지 않습니다.</span>
      <span class="vsep"></span>
      <select class="select rv-sel" id="rv-screen" data-in="screen" aria-label="화면 바로 가기"><option value="">화면 바로 가기…</option>${SCREENS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
      <span class="review-lbl" id="rv-lbl">상태</span>
      <div class="review-states" role="group" aria-labelledby="rv-lbl">${stateSet().map(([k, l, on]) => `<button class="rv-btn" data-act="rv" data-k="${k}" aria-pressed="${!!on}">${esc(l)}</button>`).join('')}</div>
      ${sim === null ? '' : `<span class="vsep"></span><button class="rv-btn rv-sim" data-act="sim" ${sim ? '' : 'disabled'} title="외부 에이전트의 진행을 흉내 냅니다">${sim || '지금은 사용자 차례'}</button>`}
      <span class="grow"></span><a class="review-link" href="screen-map.md">화면 지도</a><a class="review-link" href="design-notes.md">설계 노트</a>`;
  }

  /* ── 상단 ── */
  function topHtml() {
    const on = S.project;
    const tabs = `<nav class="tabs" aria-label="주 메뉴">
      <button class="tab" data-act="nav" data-v="library" ${on && S.view !== 'gym' ? 'aria-current="page"' : ''} ${on ? '' : 'disabled'}>에셋</button>
      <button class="tab" data-act="nav" data-v="gym" ${on && S.view === 'gym' ? 'aria-current="page"' : ''} ${on ? '' : 'disabled'}>Gym</button>
      <button class="tab" disabled title="현재 앱에서도 비활성입니다">어울림<span class="soon">나중에</span></button></nav>`;
    if (!on) return `<span class="brand">Workbench</span>${tabs}`;
    return `<span class="brand">Workbench</span>${tabs}<span class="vsep"></span>
      <label class="game-pick"><span class="lbl">게임</span><select class="select quiet" id="game-select" data-in="game">${Object.entries(S.games).map(([id, g]) => `<option value="${id}" ${S.game === id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}<option value="__add">게임 폴더 추가…</option></select></label>
      <div class="top-right"><button class="btn ghost sm" data-act="godot">${icon('external')}Godot에서 열기</button>
      <button class="icon-btn" data-act="settings" aria-label="게임 설정" title="게임 설정">${icon('gear')}</button></div>`;
  }

  /* ── 처음 연결 ── */
  function startHtml() {
    return `<div class="start"><div class="state-page">
      <h1 class="start-title">게임 폴더 하나로 시작합니다</h1>
      <p class="muted"><span class="mono">project.godot</span>가 있는 폴더를 고르면 캐릭터와 gym 항목을 찾습니다. 나머지 설정은 비워 둘 수 있습니다.</p>
      ${S.startErr ? '<p class="err-text">고른 폴더 <span class="mono">~/Downloads/sprites</span>에 project.godot가 없습니다. Godot 프로젝트의 가장 위 폴더를 고르세요.</p>' : ''}
      <div class="state-acts"><button class="btn primary" data-act="add-folder">${icon('folder')}게임 폴더 추가</button></div>
      <p class="hint">시안: 폴더 대화상자 대신 Sprite Lab 폴더를 고른 것으로 처리합니다.</p></div>
      <div class="stack"><h2 class="h-sub">이 앱에서 하는 일</h2><ul class="does">
        <li><span class="thumb-mini" data-fit>${spriteCv('batBase', 0, { pad: 4 })}</span><div><b>에셋</b><p class="sub">캐릭터 동작을 재생하고 판단을 남깁니다. 새 에셋 제작 요청을 만들고 결과를 확인합니다.</p></div></li>
        <li><span class="thumb-mini" data-fit>${spriteCv('slimeAttack', 4, { pad: 4 })}</span><div><b>Gym</b><p class="sub">맵 위에서 로직을 직접 해 보고 저장합니다.</p></div></li>
        <li><span class="thumb-mini" data-fit>${spriteCv('batAttack', 4, { pad: 4 })}</span><div><b>다시 돌리기</b><p class="sub">코드를 고친 뒤 같은 입력으로 확인합니다.</p></div></li>
      </ul></div></div>`;
  }
  function otherGameHtml() {
    const g = S.games[S.game];
    return `<div class="lib"><div class="state-page"><h1 class="h-page">${esc(g.name)}</h1>
      <div class="empty-block"><b>이 시안에는 ${esc(g.name)} 에셋을 담지 않았습니다.</b><span class="muted">에셋 화면은 Sprite Lab으로 확인하세요. ${esc(g.name)}의 Gym은 현재 앱처럼 별도 Godot 창 동선으로 볼 수 있습니다.</span></div>
      <div class="state-acts"><button class="btn ghost" data-act="game-to" data-id="sprite-lab">Sprite Lab으로 전환</button><button class="btn ghost" data-act="nav" data-v="gym">Gym 보기</button></div></div></div>`;
  }

  /* ── 에셋 목록 ── */
  function libraryHtml() {
    const L = S.lib; const q = L.q.trim().toLowerCase();
    const jobs = L.none ? [] : JOBS.filter((j) => j.listed);
    const regs = L.none ? [] : REGS;
    const match = (name, kind, st) => name.toLowerCase().includes(q) && (L.kind === 'all' || L.kind === kind) && (L.state === 'all' || L.state === st);
    const order = { review: 0, attention: 1, active: 2, draft: 3, ready: 4 };
    const vj = jobs.filter((j) => match(`${j.name} ${j.id}`, j.kind, listState(j))).sort((a, b) => order[listState(a)] - order[listState(b)]);
    const vr = regs.filter((r) => match(`${r.name} ${r.id}`, 'character', 'ready'));
    const total = jobs.length + regs.length; const count = vj.length + vr.length;
    const filtered = q || L.kind !== 'all' || L.state !== 'all';
    const mine = jobs.filter((j) => listState(j) === 'review').length;
    const bar = `<div class="lib-bar">
      <input class="input search" id="lib-q" data-in="lib-q" type="search" placeholder="이름 검색" aria-label="에셋 검색" value="${esc(L.q)}">
      <select class="select" id="lib-kind" data-in="lib-kind" aria-label="에셋 종류"><option value="all">모든 종류</option>${KINDS.map((k) => `<option value="${k.id}" ${L.kind === k.id ? 'selected' : ''}>${k.label}</option>`).join('')}</select>
      <select class="select" id="lib-state" data-in="lib-state" aria-label="에셋 상태"><option value="all">모든 상태</option>${LIST_STATES.map(([id, l]) => `<option value="${id}" ${L.state === id ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="seg sm" role="group" aria-label="에셋 표시 방식"><button class="seg-btn" data-act="lib-mode" data-v="cards" aria-pressed="${L.mode === 'cards'}">카드</button><button class="seg-btn" data-act="lib-mode" data-v="list" aria-pressed="${L.mode === 'list'}">목록</button></div>
      ${filtered ? '<button class="btn text sm" data-act="lib-clear">필터 초기화</button>' : ''}
      <span class="grow"></span><button class="btn primary" data-act="new-asset">${icon('plus')}새 에셋</button></div>`;
    let body;
    if (!total) {
      body = `<div class="state-page"><div class="empty-block"><b>아직 에셋이 없습니다.</b><span class="muted">캐릭터 폴더(<span class="mono">${esc(S.games[S.game].charDir)}</span>)에 동작 PNG가 있으면 등록 에셋으로 바로 나타납니다. 새로 만들려면 새 에셋을 누르세요.</span></div></div>`;
    } else if (!count) {
      body = `<div class="state-page"><div class="empty-block"><b>조건에 맞는 에셋이 없습니다.</b><span class="muted">${q ? `‘${esc(L.q)}’ 검색 · ` : ''}${L.kind !== 'all' ? `${kindOf({ kind: L.kind }).label} · ` : ''}${L.state !== 'all' ? LIST_STATES.find((s) => s[0] === L.state)[1] : ''}</span></div><div class="state-acts"><button class="btn ghost sm" data-act="lib-clear">필터 초기화</button></div></div>`;
    } else {
      body = `${vj.length ? `<section class="stack"><div class="sec-head"><h2 class="h-sec">제작 에셋</h2><span class="count">${vj.length}</span><span class="sub">요청을 만들고 외부 에이전트가 그리는 중인 것</span></div>${L.mode === 'cards' ? `<div class="acards">${vj.map(jobCard).join('')}</div>` : listTable(vj, [])}</section>` : ''}
        ${vr.length ? `<section class="stack"><div class="sec-head"><h2 class="h-sec">등록 에셋</h2><span class="count">${vr.length}</span><span class="sub">캐릭터 폴더의 동작 PNG</span></div>${L.mode === 'cards' ? `<div class="acards">${vr.map(regCard).join('')}</div>` : listTable([], vr)}</section>` : ''}`;
    }
    return `<div class="lib"><div class="title-row"><h1 class="h-page">에셋</h1><span class="sub">${esc(S.games[S.game].name)} · 제작 ${jobs.length} · 등록 ${regs.length}</span>
      ${mine ? `<button class="badge attn" data-act="lib-review" style="cursor:pointer;border:0">내 확인 차례 ${mine}</button>` : ''}</div>${bar}${body}</div>`;
  }
  function jobSub(j) {
    const K = kindOf(j);
    return j.sent ? K.stages[j.si][1] : `요청 작성 · ${['종류', '구성', '그림 기준', '요청 확인'][STEPS.indexOf(j.step)]}`;
  }
  function jobBadge(j) { return j.sent ? badge(j.st, j.st === 'done' && j.si === kindOf(j).stages.length - 1 ? (j.registered ? '등록됨' : '완성') : null) : '<span class="badge notyet">작성 중</span>'; }
  function jobCard(j) {
    const ls = listState(j);
    return `<button class="acard ${ls === 'review' || ls === 'attention' ? 'attn' : ''}" data-act="open-job" data-id="${j.key}">
      <span class="athumb" data-fit>${thumbHtml(thumbOf(j))}${j.sent && j.kind !== 'character' ? '<span class="ex">예시</span>' : j.sent ? '<span class="ex">예시 그림</span>' : ''}</span>
      <span class="acard-name"><b>${esc(j.name)}</b>${jobBadge(j)}</span>
      <span class="acard-sub"><span>${kindOf(j).label} · ${esc(jobSub(j))}</span><span class="grow"></span><span class="mono">${j.id}</span></span></button>`;
  }
  function regCard(r) {
    const n = motionIds(r).length - 1; const b = motionOf(r, '기준그림');
    return `<button class="acard" data-act="open-reg" data-id="${r.id}">
      <span class="athumb" data-fit>${spriteCv(r.base, 0, { pad: 16, max: 6 })}</span>
      <span class="acard-name"><b>${esc(r.name)}</b><span class="badge done">등록됨</span></span>
      <span class="acard-sub"><span>캐릭터 · 동작 ${n} · ${b.frameWidth}×${b.frameHeight}</span><span class="grow"></span><span class="mono">${r.id}</span></span></button>`;
  }
  function listTable(js, rs) {
    const rows = [
      ...js.map((j) => `<tr data-act="open-job" data-id="${j.key}"><td class="tcell"><span class="athumb" data-fit>${thumbHtml(thumbOf(j), { pad: 4, max: 3 })}</span></td><td><b>${esc(j.name)}</b> <span class="mono muted">${j.id}</span></td><td>${kindOf(j).label}</td><td>${esc(jobSub(j))}</td><td>${jobBadge(j)}</td><td class="muted">${esc(j.updated)}</td></tr>`),
      ...rs.map((r) => `<tr data-act="open-reg" data-id="${r.id}"><td class="tcell"><span class="athumb" data-fit>${spriteCv(r.base, 0, { pad: 4, max: 3 })}</span></td><td><b>${esc(r.name)}</b> <span class="mono muted">${r.id}</span></td><td>캐릭터</td><td>동작 ${motionIds(r).length - 1}</td><td><span class="badge done">등록됨</span></td><td class="muted">—</td></tr>`),
    ];
    return `<table class="alist"><colgroup><col style="width:72px"><col><col style="width:84px"><col style="width:22%"><col style="width:132px"><col style="width:84px"></colgroup>
      <thead><tr><th>그림</th><th>이름</th><th>종류</th><th>단계</th><th>상태</th><th>갱신</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  }

  /* ── 요청 작성 (요청 저장 전) ── */
  function railDraft(j) {
    const names = ['종류', '구성', '그림 기준', '요청 확인'];
    const subs = [kindOf(j).label, setupLine(j), styleOf(j.crit.style) ? styleOf(j.crit.style).label : '그림체 지정 안 함', '요청 저장 전'];
    const idx = STEPS.indexOf(j.step);
    const rows = STEPS.map((s, i) => `<button class="sc-row" data-act="step" data-s="${s}" ${i === idx ? 'aria-current="true"' : ''} ${i > j.maxStep ? 'disabled' : ''}>
      <span class="sc-name">${names[i]}</span>${i < idx || (i <= j.maxStep && i !== idx) ? '<span class="badge done">완료</span>' : i === idx ? '<span class="badge notyet">작성 중</span>' : '<span class="badge notyet">대기</span>'}
      <span class="sc-sub"><span>${i <= j.maxStep ? esc(subs[i]) : '—'}</span></span></button>`).join('');
    const later = kindOf(j).stages.map(([, l]) => `<button class="sc-row wait" disabled><span class="sc-name">${l}</span>${badge('waiting')}</button>`).join('');
    return `<div class="col-head"><h2 class="h-col">요청 작성</h2></div><div class="sc-list">${rows}</div>
      <p class="rail-sep">요청 저장 후 · 에이전트가 만듦</p><div class="sc-list">${later}</div>`;
  }
  function draftHtml(j) {
    const body = { kind: kindStep, setup: setupStep, criteria: criteriaStep, request: requestStep }[j.step](j);
    return `<div class="grid"><aside class="col col-list">${railDraft(j)}</aside><section class="col col-main span">
      <button class="return" data-act="back-lib">${icon('back')}에셋 목록</button>${body}</section></div>`;
  }
  function stepActions(j, nextLabel, opts = {}) {
    const idx = STEPS.indexOf(j.step);
    return `<div class="row">${idx > 0 ? `<button class="btn text" data-act="step" data-s="${STEPS[idx - 1]}">${icon('back')}이전</button>` : '<button class="btn text" data-act="back-lib">취소</button>'}
      <span class="grow"></span>${opts.note ? `<span class="sub">${opts.note}</span>` : ''}<button class="btn primary" data-act="${opts.act || 'next'}" ${opts.disabled ? 'disabled' : ''}>${nextLabel}${opts.act ? '' : icon('chev')}</button></div>`;
  }
  function kindStep(j) {
    const g = S.games[S.game];
    const mini = { character: spriteCv('batBase', 0, { pad: 4, max: 1 }), item: artCv(sword(0), { pad: 4, max: 3 }), prop: artCv(crate(0), { pad: 4, max: 3 }), material: artCv(tiled(stone(0), 3, 1), { pad: 4, max: 1 }), tileset: artCv(atlas16(), { pad: 4, max: 1 }), map: artCv(mapChart(), { pad: 4, max: 3 }) };
    return `<div class="title-row"><h1 class="h-page">새 에셋 · 무엇을 만들까요?</h1></div>
      <div class="box quiet"><div class="row"><span class="h-sub">이 게임의 에셋은 모두 이 시점으로 그립니다</span><span class="sub">게임 전체 기준 · 에셋 크기와는 따로입니다</span></div>
        <div class="row"><div class="seg" role="radiogroup" aria-label="게임 시점">${VIEWS.map(([id, l, n]) => `<button class="seg-btn" role="radio" data-act="view" data-v="${id}" aria-checked="${g.view === id}" title="${n}">${l}</button>`).join('')}</div>
        <span class="sub">${VIEWS.find((v) => v[0] === g.view)[2]}</span><span class="vsep"></span>
        <label class="row"><span class="lbl">한 칸 크기 (px)</span><input class="input" id="tile" data-in="tile" type="number" min="8" max="64" value="${g.tile}" style="width:72px"></label></div></div>
      <div class="sec-head"><h2 class="h-sec">종류</h2><span class="sub">종류마다 맞는 단계로 만듭니다</span></div>
      <div class="kinds" role="radiogroup" aria-label="에셋 종류">${KINDS.map((k) => `<button class="kind" role="radio" data-act="kind" data-k="${k.id}" aria-checked="${j.kind === k.id && j.kindChosen}">
        <span class="kind-mini" data-fit>${mini[k.id]}</span>
        <span class="kind-top"><b>${k.label}</b><span class="kind-ex">${k.ex}</span></span>
        <span class="kind-flow">${k.stages.map(([, l]) => `<span>${l}</span>`).join('')}${k.finish ? `<span>${k.id === 'map' ? 'Godot 배치' : k.finish}</span>` : ''}</span></button>`).join('')}</div>
      <p class="hint">위 작은 그림은 종류 구분용 예시입니다(캐릭터는 등록된 동굴 박쥐).</p>
      ${stepActions(j, '구성 정하기', { disabled: !j.kindChosen })}`;
  }
  function setupLine(j) {
    const s = j.setup; const g = S.games[S.game];
    switch (j.kind) {
      case 'character': { const t = TPLS.find((x) => x.id === s.template); return `${t.label} 뼈대 · ${s.head}등신`; }
      case 'item': return `아이콘 ${s.size}×${s.size}px · 손에 듦 ${s.held ? '예' : '아니요'}`;
      case 'prop': return `${s.w}×${s.h}칸 · 위 여유 ${s.up}칸 · 그림자 ${s.shadow ? '있음' : '없음'}`;
      case 'material': return `한 칸 ${s.tile}px · 변형 ${s.variants} · 반복 ${({ horizontal: '가로', vertical: '세로', both: '모두' })[s.repeat]}`;
      case 'tileset': return `경계 ${s.layout}장 · 한 칸 ${g.tile}px · ${s.upper}↔${s.lower}`;
      case 'map': return `${s.w}×${s.h}칸 · 한 칸 ${g.tile}px · 타일셋 ${s.tilesets.length} · 프롭 ${s.props.length}`;
      default: return '';
    }
  }
  const NAME_RE = /^[a-z0-9_]{2,32}$/;
  function nameProblem(j) {
    if (!NAME_RE.test(j.id)) return '영어 소문자·숫자·밑줄로 2–32자를 쓰세요.';
    if (JOBS.some((x) => x !== j && x.id === j.id) || REGS.some((r) => r.id === j.id)) return `${j.id}은 이미 있습니다. 다른 이름을 쓰세요.`;
    return '';
  }
  const fld = (label, inner, cap = '', cls = '') => `<div class="f ${cls}"><span class="lbl">${label}</span>${inner}${cap ? `<span class="cap">${cap}</span>` : ''}</div>`;
  const numIn = (id, path, v, min, max, w = 88) => `<input class="input" id="${id}" data-in="j" data-path="${path}" data-num="1" data-min="${min}" data-max="${max}" type="number" min="${min}" max="${max}" value="${v}" style="width:${w}px">`;
  const segIn = (path, opts, cur) => `<div class="seg" role="radiogroup">${opts.map(([v, l]) => `<button class="seg-btn" role="radio" data-act="opt" data-path="${path}" data-v="${v}" aria-checked="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
  function setupStep(j) {
    const s = j.setup; const g = S.games[S.game]; const K = kindOf(j);
    const prob = j.idTouched ? nameProblem(j) : '';
    const name = fld('이름', `<input class="input mono" id="job-id" data-in="job-id" value="${esc(j.id)}" placeholder="${({ character: 'goblin', item: 'iron_sword', prop: 'wood_crate', material: 'stone_floor', tileset: 'grass_dirt', map: 'forest_village' })[j.kind]}" autocomplete="off" spellcheck="false">`, prob ? `<span class="err-text">${esc(prob)}</span>` : '영어 소문자·숫자·밑줄로 2–32자 · 폴더 이름이 됩니다. 표시 이름은 나중에 바꿀 수 있습니다.', 'wide');
    let form = ''; let prev = '';
    if (j.kind === 'character') {
      form = `${name}<div class="f wide"><span class="lbl">뼈대 템플릿</span><div class="tpls" role="radiogroup">${TPLS.map((t) => `<button class="tpl" role="radio" data-act="tpl" data-t="${t.id}" aria-checked="${s.template === t.id}"><b>${t.label}</b><span>${t.line}</span></button>`).join('')}</div></div>
        <div class="f wide"><span class="lbl">체형</span>${[['head', '머리 등신', 3, 9, 1], ['arm', '팔 길이', 0.7, 1.4, 0.05], ['leg', '다리 길이', 0.7, 1.4, 0.05], ['shoulder', '어깨 폭', 0.7, 1.6, 0.05]].map(([k, l, a, b, st]) => `<label class="slider"><span>${l}</span><input type="range" id="sl-${k}" data-in="j" data-path="setup.${k}" data-num="1" min="${a}" max="${b}" step="${st}" value="${s[k]}"><span class="v">${k === 'head' ? `${s[k]}등신` : `×${Number(s[k]).toFixed(2)}`}</span></label>`).join('')}
        <span class="cap">실제 앱의 3D 뼈대 편집기(관절 끌기·회전)는 시안에서 수치로 대신합니다. 관절 위치는 확정 Base 뒤에 그림 기준으로 다시 맞춥니다.</span></div>`;
      prev = `<div class="preview"><span class="h-sub">뼈대 미리보기</span><div class="preview-body" id="stick">${stickSvg(s)}</div><span class="sub">${esc(setupLine(j))} · 키와 비율만 정합니다. 그림 크기는 그림 기준의 격자에서 정합니다.</span></div>`;
    } else if (j.kind === 'item') {
      form = `${name}${fld('아이콘 크기', segIn('setup.size', [16, 24, 32, 48].map((v) => [v, `${v}px`]), s.size), '이 아이템에만 적용됩니다.')}${fld('손에 드는 물건', segIn('setup.held', [[true, '예'], [false, '아니요']], s.held), s.held ? '마무리에서 잡는 점을 정합니다.' : '잡는 점 없이 마무리합니다.')}`;
      prev = `<div class="preview"><span class="h-sub">크기 미리보기</span><div class="preview-body" data-fit>${dc((c) => { const src = pc(s.size, s.size, (x) => { x.imageSmoothingEnabled = false; x.drawImage(sword(0), 0, 0, s.size, s.size); }); blit(c, src, 0, 0, s.size, s.size, { pad: 40, max: 8 }); })}</div><span class="sub">${s.size}×${s.size} 칸 · 그림은 예시</span></div>`;
    } else if (j.kind === 'prop') {
      form = `${name}${fld('차지하는 칸 (가로×세로)', `<div class="numrow">${numIn('pw', 'setup.w', s.w, 1, 8, 72)}<span class="muted">×</span>${numIn('ph', 'setup.h', s.h, 1, 8, 72)}</div>`, `한 칸 ${g.tile}px · 게임 설정의 칸 크기`)}${fld('위쪽 여유 (칸)', numIn('pu', 'setup.up', s.up, 0, 8), '나무처럼 바닥보다 높이 솟는 만큼 더합니다.')}${fld('그림자', segIn('setup.shadow', [[true, '예'], [false, '아니요']], s.shadow))}`;
      prev = `<div class="preview"><span class="h-sub">차지하는 칸과 바닥선</span><div class="preview-body">${propSvg(s)}</div><span class="sub">그림 ${s.w * g.tile}×${(s.h + s.up) * g.tile}px · 점선은 위쪽 여유</span></div>`;
    } else if (j.kind === 'material') {
      form = `${name}${fld('한 칸 크기 (px)', numIn('mt', 'setup.tile', s.tile, 8, 64))}${fld('반복 방향', segIn('setup.repeat', [['horizontal', '가로'], ['vertical', '세로'], ['both', '모두']], s.repeat))}${fld('변형 수', numIn('mv', 'setup.variants', s.variants, 1, 4), '같은 재질의 다른 무늬 칸 수')}`;
      const nx = s.repeat === 'vertical' ? 1 : 3, ny = s.repeat === 'horizontal' ? 1 : 3;
      prev = `<div class="preview"><span class="h-sub">반복 배치 예시</span><div class="preview-body" data-fit>${artCv(tiled(stone(0), nx, ny), { pad: 40, max: 6 })}</div><span class="sub">타일을 이어 붙여 넓은 면을 만듭니다 · 그림은 예시</span></div>`;
    } else if (j.kind === 'tileset') {
      form = `${name}${fld('한 칸 크기 (px)', `<input class="input" value="${g.tile}" readonly style="width:88px">`, `게임에서 정한 크기 · ${VIEWS.find((v) => v[0] === g.view)[1]}${g.view === 'side' ? ' · 지면과 그 경계' : g.view === 'quarter' ? ' · 마름모' : ''}`)}
        ${fld('경계 구성', segIn('setup.layout', [[16, '16장'], [47, '47장']], s.layout), '16장은 반 칸 옮긴 별도 레이어용, 47장은 Godot에서 칸마다 칠하기용입니다.', 'wide')}
        ${fld('위 재질', `<input class="input" id="tu" data-in="j" data-path="setup.upper" value="${esc(s.upper)}">`)}${fld('아래 재질', `<input class="input" id="tl" data-in="j" data-path="setup.lower" value="${esc(s.lower)}">`)}`;
      prev = `<div class="preview"><span class="h-sub">경계 견본</span><div class="preview-body" data-fit>${artCv(atlas16(), { pad: 40, max: 4 })}</div><span class="sub">${s.layout === 16 ? '16장 · 4×4 아틀라스' : '47장 · 8×6 아틀라스(견본은 16장 예시)'} · 그림은 예시</span></div>`;
    } else if (j.kind === 'map') {
      form = `${name}${fld('크기 (칸)', `<div class="numrow">${numIn('mw', 'setup.w', s.w, 8, 128, 72)}<span class="muted">×</span>${numIn('mh', 'setup.h', s.h, 8, 128, 72)}</div>`, `한 칸 ${g.tile}px · ${VIEWS.find((v) => v[0] === g.view)[1]}`)}
        ${fld('사용할 타일셋', JOBS.filter((x) => x.kind === 'tileset').map((x) => `<label class="check"><input type="checkbox" data-act="map-use" data-k="tilesets" data-v="${x.id}" ${s.tilesets.includes(x.id) ? 'checked' : ''}>${esc(x.name)} <span class="mono muted">${x.id}</span></label>`).join(''))}
        ${fld('사용할 프롭', JOBS.filter((x) => x.kind === 'prop').map((x) => `<label class="check"><input type="checkbox" data-act="map-use" data-k="props" data-v="${x.id}" ${s.props.includes(x.id) ? 'checked' : ''}>${esc(x.name)} <span class="mono muted">${x.id}</span></label>`).join(''))}
        ${fld('맵 설명', `<textarea class="input" id="md" data-in="j" data-path="setup.desc" data-quiet="1" rows="2" placeholder="예: 숲 가운데 작은 마을. 흙길이 광장으로 모이고 북쪽에 연못이 있습니다.">${esc(s.desc)}</textarea>`, '', 'wide')}`;
      prev = `<div class="preview"><span class="h-sub">맵 칸 구성</span><div class="preview-body">${gridSvg(s.w, s.h)}</div><span class="sub">${s.w}×${s.h}칸 = ${s.w * g.tile}×${s.h * g.tile}px. 맵은 관절·픽셀 손질 단계를 거치지 않고 칸 색상표 → 배치 초안 → Godot 직접 배치로 갑니다.</span></div>`;
    }
    return `<div class="title-row"><h1 class="h-page">${K.label} 구성</h1><span class="sub">${K.label}에 필요한 것만 묻습니다</span></div>
      <div class="setup"><div class="fgrid">${form}</div>${prev}</div>
      ${stepActions(j, '기준 정하기', { disabled: !!nameProblem(j) && j.idTouched !== undefined })}`;
  }
  function stickSvg(s) {
    const t = TPLS.find((x) => x.id === s.template);
    const J = (x, y) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="#fff"/>`;
    const L = (a, b, c, d) => `<line x1="${a.toFixed(1)}" y1="${b.toFixed(1)}" x2="${c.toFixed(1)}" y2="${d.toFixed(1)}" stroke="#a3a3a3" stroke-width="3" stroke-linecap="round"/>`;
    if (t.body === 'custom') return '<svg viewBox="0 0 160 230" width="160" height="230" role="img" aria-label="빈 뼈대"><line x1="20" y1="215" x2="140" y2="215" stroke="#404040"/><circle cx="80" cy="200" r="5" fill="#fff"/><text x="80" y="185" fill="#a3a3a3" font-size="11" text-anchor="middle">뿌리</text></svg>';
    if (t.body === 'quadruped') {
      const by = 112, l = 70 * s.leg, hr = 60 / s.head;
      return `<svg viewBox="0 0 220 230" width="220" height="230" role="img" aria-label="네발 동물 뼈대"><line x1="10" y1="${by + l + 6}" x2="210" y2="${by + l + 6}" stroke="#404040"/>${L(50, by, 150, by)}${L(150, by, 168, by - 26)}<circle cx="${180}" cy="${by - 34}" r="${hr}" fill="none" stroke="#d4d4d5" stroke-width="2"/>${L(50, by, 24, by - 18 * s.arm)}${[56, 70, 136, 150].map((x) => L(x, by, x + 4, by + l * 0.5) + L(x + 4, by + l * 0.5, x, by + l) + J(x + 4, by + l * 0.5) + J(x, by + l)).join('')}${J(50, by)}${J(150, by)}${J(168, by - 26)}${J(24, by - 18 * s.arm)}</svg>`;
    }
    const y0 = 12, hh = 200 / s.head, neck = y0 + hh, rest = 200 - hh;
    const leg = (rest * 0.55 * s.leg) / (0.45 + 0.55 * s.leg), torso = rest - leg, hip = neck + torso, foot = y0 + 200;
    const sw = 16 * s.shoulder, sh = neck + Math.min(8, torso * 0.12), arm = torso * 1.05 * s.arm;
    let out = `<line x1="20" y1="${foot + 4}" x2="140" y2="${foot + 4}" stroke="#404040"/><circle cx="80" cy="${y0 + hh / 2}" r="${hh / 2 - 1}" fill="none" stroke="#d4d4d5" stroke-width="2"/>`;
    out += L(80, neck, 80, hip) + L(80 - sw, sh, 80 + sw, sh);
    [-1, 1].forEach((d) => {
      out += L(80 + d * sw, sh, 80 + d * (sw + 4), sh + arm * 0.5) + L(80 + d * (sw + 4), sh + arm * 0.5, 80 + d * (sw + 6), sh + arm);
      out += L(80 + d * 8, hip, 80 + d * 9, hip + leg * 0.5) + L(80 + d * 9, hip + leg * 0.5, 80 + d * 9, foot);
      out += J(80 + d * sw, sh) + J(80 + d * (sw + 4), sh + arm * 0.5) + J(80 + d * (sw + 6), sh + arm) + J(80 + d * 9, hip + leg * 0.5) + J(80 + d * 9, foot);
    });
    out += J(80, neck) + J(80, hip);
    return `<svg viewBox="0 0 160 230" width="160" height="230" role="img" aria-label="${t.label} 뼈대">${out}</svg>`;
  }
  function propSvg(s) {
    const H = s.h + s.up, u = Math.min(36, Math.floor(200 / Math.max(s.w, H)));
    let r = '';
    for (let y = 0; y < H; y++) for (let x = 0; x < s.w; x++) r += `<rect x="${x * u}" y="${y * u}" width="${u}" height="${u}" fill="${y >= s.up ? '#262626' : 'none'}" stroke="${y >= s.up ? '#737373' : '#525252'}" stroke-dasharray="${y >= s.up ? '' : '3 3'}"/>`;
    const sh = s.shadow ? `<ellipse cx="${(s.w * u) / 2}" cy="${H * u - 3}" rx="${(s.w * u) / 2.4}" ry="4" fill="rgba(0,0,0,.6)"/>` : '';
    return `<svg viewBox="-4 -4 ${s.w * u + 8} ${H * u + 12}" width="${s.w * u + 8}" height="${H * u + 12}">${r}${sh}<line x1="-4" y1="${H * u}" x2="${s.w * u + 4}" y2="${H * u}" stroke="#fff" stroke-width="1.5"/></svg>`;
  }
  function gridSvg(w, h) {
    const u = Math.max(4, Math.floor(Math.min(320 / w, 220 / h)));
    let r = '';
    for (let x = 0; x <= w; x++) r += `<line x1="${x * u}" y1="0" x2="${x * u}" y2="${h * u}" stroke="#262626"/>`;
    for (let y = 0; y <= h; y++) r += `<line x1="0" y1="${y * u}" x2="${w * u}" y2="${y * u}" stroke="#262626"/>`;
    return `<svg viewBox="-1 -1 ${w * u + 2} ${h * u + 2}" width="${w * u + 2}" height="${h * u + 2}">${r}<rect x="0" y="0" width="${w * u}" height="${h * u}" fill="none" stroke="#737373"/></svg>`;
  }
  function criteriaStep(j) {
    const c = j.crit; const fam = c.family; const st = styleOf(c.style);
    const famStyles = STYLES.filter((s) => s.f === fam);
    const isChar = j.kind === 'character';
    const big = st ? `<div class="pane"><div class="pane-head"><span class="pl"><b>${st.label}</b> · ${st.note}</span></div><div class="pane-body white"><img src="${STY + st.id}.png" alt="${st.label} 견본"></div>
        <div class="pane-foot">${Object.keys(TR).map((k) => `<span class="chip">${TR_LABEL[k]} <b>${TR[k][st.t[k]]}</b></span>`).join('')}</div></div>` :
      '<div class="pane"><div class="pane-head"><span class="pl"><b>스타일 지정 안 함</b></span></div><div class="pane-body"><div class="pane-empty-box"><b>별도 스타일 문장을 추가하지 않습니다.</b><span class="sub">설명·팔레트·격자만 요청에 들어갑니다.</span></div></div></div>';
    const palSw = c.pal.map((h, i) => `<button class="sw lg" style="background:${h}" data-act="pal-del" data-i="${i}" title="${h} · 눌러서 빼기" aria-label="${h} 빼기"></button>`).join('');
    return `<div class="title-row"><h1 class="h-page">그림 기준</h1><span class="sub">생성 전에 정하는 것입니다. 생성 후의 Aseprite 픽셀 손질은 ‘픽셀 그림’ 단계에서 합니다.</span></div>
      <section class="stack"><div class="sec-head"><h2 class="h-sec">그림체 · 컨셉</h2><span class="sub">선택한 그림체는 디자인 요청에 들어갑니다</span></div>
        <div class="row"><div class="seg" role="radiogroup" aria-label="그림체 계열">${FAMILIES.map(([id, l]) => `<button class="seg-btn" role="radio" data-act="family" data-f="${id}" aria-checked="${fam === id}">${l}</button>`).join('')}</div><span class="sub">${FAMILIES.find((f) => f[0] === fam)[2]}</span></div>
        <div class="setup"><div class="styles" role="radiogroup" aria-label="그림체">${famStyles.map((s) => `<button class="style" role="radio" data-act="style" data-s="${s.id}" aria-checked="${c.style === s.id}"><span class="style-img"><img src="${STY + s.id}.png" alt=""></span><span class="style-meta"><b>${s.label}</b><span>${s.note}</span></span></button>`).join('')}
          <button class="style" role="radio" data-act="style" data-s="" aria-checked="${!c.style}"><span class="style-img none">지정 안 함</span><span class="style-meta"><b>스타일 지정 안 함</b><span>설명만으로 요청</span></span></button></div>${big}</div>
        <p class="hint">같은 여행자·자세·색 구성을 요청한 그림체 비교용 예시입니다. 고해상도 견본이며, 실제 게임 픽셀 크기는 아래 격자로 정합니다.</p>
        ${st ? `<details class="fold"><summary>${icon('chev')}요청문에 들어갈 컨셉<span class="grp-sum">${esc(st.prompt)}</span></summary><div class="fold-body"><pre class="cmd">STYLE CONCEPT: ${esc(st.prompt)}. Apply this concept to rendering only; the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority.</pre></div></details>` : ''}</section>
      <section class="stack"><div class="sec-head"><h2 class="h-sec">${isChar ? '캐릭터' : kindOf(j).label} 설명</h2><span class="sub">디자인 요청에 그대로 들어갑니다. 영어로 적으면 그림이 더 잘 맞습니다.</span></div>
        <div class="fgrid">${fld(isChar ? '캐릭터 설명' : '설명', `<textarea class="input" id="c-desc" data-in="j" data-path="crit.desc" data-quiet="1" rows="2">${esc(c.desc)}</textarea>`, '', 'wide')}
        ${isChar ? fld('장비', `<textarea class="input" id="c-gear" data-in="j" data-path="crit.gear" data-quiet="1" rows="2">${esc(c.gear)}</textarea>`) : ''}
        ${fld('꼭 남길 디테일', `<textarea class="input" id="c-keep" data-in="j" data-path="crit.keep" data-quiet="1" rows="2">${esc(c.keep)}</textarea>`, '작은 격자에서도 지울 수 없는 특징', isChar ? '' : 'wide')}</div></section>
      <section class="stack"><div class="sec-head"><h2 class="h-sec">요청 팔레트</h2><span class="count">${c.pal.length}</span><span class="sub">이 그림에 쓰라고 요청하는 색</span></div>
        <div class="row"><div class="swatches">${palSw || '<span class="sub">비어 있음 · 에이전트가 설명에 맞춰 고릅니다</span>'}</div>${c.pal.length ? '<button class="btn text sm" data-act="pal-clear">비우기</button>' : ''}</div>
        <div class="row"><span class="lbl">게임 기준 팔레트 · 비교 기준</span><div class="swatches">${GAME_PAL.map((h) => `<button class="sw" style="background:${h}" data-act="pal-add" data-h="${h}" title="${h} · 요청 팔레트에 넣기" aria-label="${h} 넣기"></button>`).join('')}</div><button class="btn text sm" data-act="pal-game">모두 가져오기</button></div>
        <p class="hint">게임 기준 팔레트는 결과를 비교하는 기준입니다. 요청 팔레트와 다를 수 있고, 실제로 쓴 색은 결과의 자동 검사에서 따로 셉니다.</p></section>
      <details class="fold"><summary>${icon('chev')}격자·외곽선<span class="grp-sum">${isChar ? `높이 ${c.grid}칸` : '구성에서 정한 크기'} · 외곽선 ${({ none: '없음', dark: '어둡게', black: '검정' })[c.outline]}</span></summary><div class="fold-body">
        <div class="fgrid">${isChar ? fld('격자 칸 수 (캐릭터 높이)', numIn('c-grid', 'crit.grid', c.grid, 16, 128), '논리 픽셀 격자에서 몸이 차지하는 칸 수') : fld('격자', `<span class="sub">${esc(setupLine(j))}</span>`)}
        ${fld('외곽선', segIn('crit.outline', [['none', '없음'], ['dark', '어둡게'], ['black', '검정']], c.outline), c.outline === 'none' ? '외곽선 없음 · 고른 밝기로 면을 채웁니다.' : '')}</div>
        <table class="concepts"><tr><th>원본 고해상도 PNG</th><td>디자인 단계에서 생성되는 그림(예: 1254px). 게임에 그대로 쓰지 않습니다.</td></tr><tr><th>논리 픽셀 격자</th><td>게임 픽셀 한 칸. 픽셀 그림 단계에서 이 칸 수로 바꿉니다.</td></tr><tr><th>캐릭터 높이</th><td>격자 안에서 머리부터 발까지 차지하는 칸 수.</td></tr><tr><th>화면 확대 배율</th><td>앱에서 보기만 키우는 정수 배율. 파일 크기는 그대로입니다.</td></tr></table></div></details>
      ${stepActions(j, '요청 확인')}`;
  }
  function deliverables(j) {
    return ({ character: '기준 그림(고해상도 원본·픽셀), 관절, 부위 레이어, Aseprite 파일. 애니메이션은 별도 작업입니다.', item: `아이콘 PNG ${j.setup.size}px, Aseprite 파일${j.setup.held ? ', 잡는 점' : ''}`, prop: 'PNG, 바닥 기준점, 충돌 범위, Aseprite 파일', material: `반복 타일 ${j.setup.variants}변형, 이음새 확인 그림`, tileset: `경계 아틀라스 ${j.setup.layout}장, Aseprite 파일`, map: '그림과 Godot용 배치 초안. Godot에서 직접 배치하세요.' })[j.kind];
  }
  function critChips(j) {
    const g = S.games[S.game]; const st = styleOf(j.crit.style);
    return [`시점 <b>${VIEWS.find((v) => v[0] === g.view)[1]}</b>`, `<b>${esc(setupLine(j))}</b>`, `그림체 <b>${st ? st.label : '지정 안 함'}</b>`, `요청 팔레트 <b>${j.crit.pal.length}색</b>`, j.kind === 'character' ? `격자 높이 <b>${j.crit.grid}칸</b>` : ''].filter(Boolean).map((x) => `<span class="chip">${x}</span>`).join('');
  }
  function requestText(j) {
    const g = S.games[S.game]; const st = styleOf(j.crit.style); const c = j.crit;
    return [`# 제작 요청 · ${j.id} (${kindOf(j).label})`, `게임 시점: ${VIEWS.find((v) => v[0] === g.view)[1]} · 한 칸 ${g.tile}px`, `구성: ${setupLine(j)}`, `그림체: ${st ? `${st.label} — ${st.prompt}` : '지정 안 함'}`,
      c.desc && `설명: ${c.desc}`, c.gear && `장비: ${c.gear}`, c.keep && `꼭 남길 디테일: ${c.keep}`, `요청 팔레트: ${c.pal.length ? c.pal.join(' ') : '지정 안 함'}`, j.kind === 'character' ? `격자 높이: ${c.grid}칸 · 외곽선: ${({ none: '없음', dark: '어둡게', black: '검정' })[c.outline]}` : '',
      `받는 것: ${deliverables(j)}`, `절차: tools/make/RUNBOOK.md · 확인 지점(후보 고르기, 그림 확인)에서 멈추고 결과를 남깁니다.`].filter(Boolean).join('\n');
  }
  function requestStep(j) {
    return `<div class="title-row"><h1 class="h-page">요청 확인</h1><span class="sub">저장하면 <span class="mono">art/make/${esc(j.id)}/request.md</span>가 생깁니다</span></div>
      <div class="setup"><div class="stack">
        <div class="box"><span class="lbl">받는 것</span><b>${esc(deliverables(j))}</b></div>
        <div class="box quiet"><span class="lbl">핵심 기준</span><div class="chips">${critChips(j)}</div></div>
        <details class="fold" open><summary>${icon('chev')}요청문</summary><div class="fold-body"><pre class="cmd">${esc(requestText(j))}</pre></div></details></div>
        <div class="preview"><span class="h-sub">기준 그림체</span><div class="preview-body ${styleOf(j.crit.style) ? 'white' : ''}">${styleOf(j.crit.style) ? `<img src="${STY + j.crit.style}.png" alt="" style="width:100%;height:100%;object-fit:contain">` : '<span class="sub">지정 안 함</span>'}</div>
          <span class="sub">요청 저장은 실행이 아닙니다. 저장한 뒤 Codex 또는 Claude Code에 전달합니다.</span></div></div>
      ${stepActions(j, '요청 저장', { act: 'save-request' })}`;
  }

  /* ── 제작 진행 ── */
  function progressRail(j) {
    const K = kindOf(j);
    const subFor = (i, sid) => {
      const st = stageState(j, i);
      if (st === 'waiting') return '—';
      if (sid === 'design' && j.picked != null && i < j.si) return `후보 ${j.picked + 1} 확정`;
      if (i < j.si) return '확정';
      return j.updated;
    };
    return `<div class="col-head"><h2 class="h-col">단계</h2><span class="sub">${K.label}</span></div>
      <div class="sc-list">${K.stages.map(([sid, l], i) => { const st = stageState(j, i); const cur = (S.peek ?? j.si) === i;
        return `<button class="sc-row ${st === 'waiting' ? 'wait' : ''}" data-act="peek" data-i="${i}" ${cur ? 'aria-current="true"' : ''} ${st === 'waiting' ? 'disabled' : ''}><span class="sc-name">${l}</span>${badge(st, sid === 'complete' && st === 'done' ? (j.registered ? '등록됨' : '완료') : null)}<span class="sc-sub"><span>${esc(subFor(i, sid))}</span></span></button>`; }).join('')}</div>
      <div class="runs"><span class="h-col">요청</span><div class="chips" style="margin-top:6px">${critChips(j)}</div></div>`;
  }
  function taskText(j, i) {
    const K = kindOf(j); const [sid, label] = K.stages[i]; const st = stageState(j, i);
    const wk = { pick: '후보를 골랐습니다. ', confirm: '확정했습니다. ', redo: '다시 요청을 저장했습니다. ', fix: '수정 요청을 저장했습니다. ' }[j.waitKind] || '';
    switch (st) {
      case 'waiting': return ['앞 단계를 마치면 여기에 결과가 나타납니다', ''];
      case 'before_run': return ['에이전트에게 제작을 시작하라고 하세요', '요청은 저장됐지만 아직 아무 에이전트도 시작하지 않았습니다.'];
      case 'agent_turn': return [`${wk}에이전트에게 이어서 하라고 하세요`, '앱에 저장한 결정은 에이전트가 다시 읽어야 반영됩니다.'];
      case 'stale': return ['오래 걸리는 작업일 수 있습니다. 에이전트가 멈췄는지 확인한 뒤 이어서 하라고 하세요', '마지막 갱신 14분 전'];
      case 'running': return [`에이전트가 ${label}${josa(label)} 만들고 있습니다`, `마지막 갱신 ${j.updated} · 파일이 바뀌면 이 화면이 자동으로 바뀝니다`];
      case 'failed': return j.kind === 'tileset' && sid === 'finish' ? ['편집 파일을 만들지 못했습니다. 에이전트에게 도구 실행을 확인하고 마무리를 다시 하라고 하세요', '그림 자체는 검사를 통과했습니다. 그림을 다시 만들 필요는 없습니다.'] : [`${label} 제작이 실패했습니다. 이유를 보고 다시 요청하세요`, `이유: ${j.fail || '기록되지 않았습니다.'}`];
      case 'done':
        if (sid !== 'complete') return [`${label} 확정됨`, '지난 단계의 결과입니다. 바꾸려면 현재 단계에서 다시 요청하세요.'];
        return j.kind === 'map' ? ['배치 초안이 완성됐습니다. 그림을 확인하고 Godot에서 직접 배치하세요', ''] : [j.kind === 'character' && !j.registered ? '제작이 끝났습니다. 완성한 그림을 확인하고 등록하세요' : '제작이 끝났습니다. 완성한 그림을 확인하세요', j.kind === 'character' ? '등록하면 캐릭터 폴더에 기준 그림이 들어가고 애니메이션을 만들 수 있습니다.' : ''];
      case 'review':
        if (sid === 'design') { const n = candList(j).length; return [n === 1 ? '견본을 확인하고 고르세요' : `디자인 후보 ${n}장 중 하나를 고르세요`, '그림이 기준(설명·장비·꼭 남길 디테일)에 맞는지 먼저 보세요.']; }
        if (sid === 'parts') return ['부위를 확인하고 확정하거나 다시 요청하세요', '합친 그림이 기준 그림과 같은지, 가려진 곳이 채워졌는지 봅니다.'];
        return [`${label}${josa(label)} 확인하고 확정하거나 다시 요청하세요`, ''];
      default: return ['', ''];
    }
  }
  function taskPrimary(j, i) {
    const st = stageState(j, i); const sid = kindOf(j).stages[i][0];
    if (i !== j.si) return '';
    if (st === 'before_run' || st === 'agent_turn' || st === 'stale') return `<button class="btn primary" data-act="copy" data-k="text">${icon('copy')}작업 지시 복사</button>`;
    if (st === 'review') return `<button class="btn ghost" data-act="redo-open">다시 요청</button><button class="btn primary" data-act="confirm" ${sid === 'design' && S.pick[j.id] == null ? 'disabled' : ''}>${sid === 'design' ? '이 후보로 확정' : '확정'}</button>`;
    if (st === 'failed') return `<button class="btn primary" data-act="retry">여기서 다시 요청</button>`;
    if (st === 'done' && sid === 'complete') {
      if (j.kind === 'character') return j.registered ? `<button class="btn ghost" data-act="open-reg" data-id="${j.id}">등록 에셋 보기</button>` : '<button class="btn primary" data-act="register">등록</button>';
      if (j.kind === 'map') return `<button class="btn primary" data-act="godot">${icon('external')}Godot에서 열기</button>`;
      return `<button class="btn ghost" data-act="aseprite">Aseprite로 열기</button><button class="btn primary" data-act="files">${icon('folder')}파일 위치 열기</button>`;
    }
    return '';
  }
  function instruction(j) {
    const K = kindOf(j); const label = K.stages[j.si][1]; const path = `art/make/${j.id}`;
    if (j.st === 'before_run') return `${path}/request.md를 읽고 tools/make/RUNBOOK.md 절차로 '${label}' 단계부터 진행하세요. 확인 지점에서 멈추고 결과를 남기세요.`;
    if (j.st === 'stale') return `${path} 작업이 14분째 갱신되지 않았습니다. 진행 중이면 상태를 기록하고, 멈췄다면 '${label}' 단계를 이어서 진행하세요.`;
    const what = { pick: `디자인 후보 ${(j.picked ?? 0) + 1} 선택`, confirm: '확정', redo: '다시 요청', fix: '수정 요청' }[j.waitKind] || '결정';
    return `${path}에 저장된 내 ${what}을 읽고 '${label}' 단계를 이어서 진행하세요. 확인 지점에서 멈추세요.`;
  }
  function handoffHtml(text, back, soft) {
    HO.text = text;
    HO.codex = `codex exec -C "${S.games[S.game].path}" "${text}"`;
    HO.claude = `cd "${S.games[S.game].path}" && claude "${text}"`;
    const done = (k) => (S.copied === k ? `<span class="copied">${icon('check', 14)} 복사했습니다</span>` : '');
    return `<section class="handoff ${soft ? 'soft' : ''}" aria-label="에이전트에 전달">
      <div class="row"><h2 class="h-sec">에이전트에 전달</h2><span class="sub">저장한 요청·결정만으로 에이전트가 시작하지 않습니다. 둘 중 한 곳에서 실행하세요.</span></div>
      <div class="handoff-grid">
        <div class="ho-step"><span class="lbl"><span class="ho-n">1</span>작업 지시 · 열려 있는 Codex나 Claude Code 대화에 붙여 넣기</span><pre class="cmd">${esc(text)}</pre>
          <div class="row"><button class="btn ghost sm" data-act="copy" data-k="text">${icon('copy')}작업 지시 복사</button>${done('text')}</div></div>
        <div class="ho-step"><span class="lbl"><span class="ho-n">2</span>새로 시작할 때 · 터미널 명령</span>
          <div class="agents">${[['codex', 'Codex'], ['claude', 'Claude Code']].map(([k, n]) => `<div class="agent"><b>${n}</b><button class="btn ghost xs" data-act="copy" data-k="${k}">${icon('copy', 14)}${n} 명령 복사</button>${done(k)}<details><summary>자세히 · 예시 명령</summary><pre class="cmd">${esc(HO[k])}</pre></details></div>`).join('')}</div></div></div>
      <div class="ho-step"><span class="lbl"><span class="ho-n">3</span>앱으로 돌아올 지점</span><span class="sub">${back}</span></div></section>`;
  }
  const MAKE_BACK = '에이전트가 확인 지점에서 멈추면 이 화면과 목록의 배지가 ‘내 확인 차례’로 바뀝니다. 앱은 켜 둔 채 기다리면 됩니다.';
  function progressHtml(j) {
    const K = kindOf(j); const i = S.peek ?? j.si; const [sid, label] = K.stages[i]; const st = stageState(j, i);
    const [task, sub] = taskText(j, i);
    let content = '';
    if (st === 'before_run' || st === 'agent_turn' || st === 'stale') {
      content = handoffHtml(instruction(j), MAKE_BACK, false);
      if (j.si > 0) content += `<div class="sec-head"><h2 class="h-sec">지난 결과</h2><span class="sub">${K.stages[j.si - 1][1]}</span></div>${stageBody(j, j.si - 1, 'done')}`;
    } else if (st === 'running') {
      content = j.si > 0 ? `<div class="sec-head"><h2 class="h-sec">지난 결과</h2><span class="sub">${K.stages[j.si - 1][1]} · 확정됨</span></div>${stageBody(j, j.si - 1, 'done')}` : '<div class="pane"><div class="pane-body"><div class="pane-empty-box"><b>그림이 아직 없습니다</b><span class="sub">디자인 후보가 도착하면 여기에 크게 보입니다.</span></div></div></div>';
      content += `<details class="fold"><summary>${icon('chev')}다시 전달하기<span class="grp-sum">에이전트가 멈췄다면</span></summary><div class="fold-body">${handoffHtml(instruction({ ...j, st: 'stale' }), MAKE_BACK, true)}</div></details>`;
    } else if (st === 'waiting') {
      content = '<div class="pane"><div class="pane-body"><div class="pane-empty-box"><b>앞 단계를 마치면 결과가 나타납니다</b></div></div></div>';
    } else {
      content = stageBody(j, i, st);
    }
    const redo = S.redo && st === 'review' && i === j.si ? `<div class="box strong"><span class="h-sub">다시 요청할 이유</span>
      ${sid === 'parts' ? `<label class="f"><span class="lbl">고칠 부위</span><select class="select" id="redo-part" style="width:200px"><option>부위를 고르세요</option>${PARTS.map((p) => `<option>${p[0]}</option>`).join('')}</select></label>` : ''}
      <textarea class="input" id="redo-text" data-in="redo" data-quiet="1" rows="2" placeholder="예: 스카프 끝이 잘렸습니다. 끝자락이 보이게 다시 그려 주세요.">${esc(S.redoText || '')}</textarea>
      <div class="row"><button class="btn text sm" data-act="redo-cancel">닫기</button><span class="grow"></span><span class="sub">이전 결과는 보존됩니다</span><button class="btn ghost sm" data-act="redo-save">다시 요청 저장</button></div></div>` : '';
    return `<div class="grid"><aside class="col col-list">${progressRail(j)}</aside><section class="col col-main span">
      <button class="return" data-act="back-lib">${icon('back')}에셋 목록</button>
      <div class="title-row"><h1 class="h-page">${esc(j.name)}</h1><span class="chip">${K.label}</span><span class="mono muted">${j.id}</span><span class="grow"></span>
        ${j.si >= 1 && j.kind !== 'map' ? '<button class="btn ghost sm" data-act="aseprite">Aseprite로 열기</button>' : ''}<button class="btn text sm" data-act="rename">이름 변경</button><button class="btn text sm" data-act="delete">삭제</button></div>
      ${S.renaming ? `<div class="row"><label class="lbl" for="rename-text">표시 이름</label><input class="input" id="rename-text" value="${esc(j.name)}" style="width:220px"><button class="btn ghost sm" data-act="rename-save">저장</button><button class="btn text sm" data-act="rename-cancel">취소</button></div>` : ''}
      ${S.deleting ? `<div class="dangerline"><b>${esc(j.name)} 제작 작업을 삭제할까요?</b><span class="muted">요청과 결과 파일(art/make/${j.id})을 지웁니다. 게임에 별도로 복사한 파일은 이 삭제에 포함되지 않습니다.</span><span class="grow"></span><button class="btn text sm" data-act="delete-no">취소</button><button class="btn ghost sm" data-act="delete-yes">삭제</button></div>` : ''}
      <div class="task ${['review', 'failed', 'stale'].includes(st) && i === j.si ? 'attn' : ''}"><div class="task-text"><span class="lbl">${i === j.si ? '지금 할 일' : `${label} · 지난 단계`}</span><b>${esc(task)}</b>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</div>${badge(st, sid === 'complete' && st === 'done' ? (j.registered ? '등록됨' : '완료') : null)}${taskPrimary(j, i)}</div>
      ${redo}${content}
      <details class="fold"><summary>${icon('chev')}작업 메모와 자동 검사<span class="grp-sum">${esc(checksSummary(j, i))}</span></summary><div class="fold-body">${checksHtml(j, i)}</div></details>
      <details class="fold"><summary>${icon('chev')}요청 내용<span class="grp-sum">art/make/${esc(j.id)}/request.md</span></summary><div class="fold-body"><div class="box quiet"><span class="lbl">받는 것</span><span>${esc(deliverables(j))}</span></div><pre class="cmd">${esc(requestText(j))}</pre><div class="row"><button class="btn text sm" data-act="files">${icon('folder')}파일 위치 열기</button></div></div></details>
      <details class="fold"><summary>${icon('chev')}이력<span class="grp-sum">${j.log.length}개</span></summary><div class="fold-body"><ul class="verdict-hist">${j.log.slice().reverse().map((l) => `<li><span class="muted">${esc(l.t)}</span> · ${esc(l.x)}</li>`).join('')}</ul></div></details>
    </section></div>`;
  }
  const PARTS = [['머리', 6, 0, 22, 18], ['스카프', 5, 16, 18, 8], ['몸통', 9, 22, 14, 19], ['앞팔', 7, 25, 7, 15], ['가방', 9, 33, 7, 7], ['앞다리', 10, 40, 8, 24], ['뒷다리', 16, 40, 8, 24]];
  const JOINTS = [['머리', 15.6, 10.4], ['목', 16.1, 17.5], ['어깨', 13.4, 21.8], ['팔꿈치', 11.2, 28.3], ['손목', 10.1, 37.6], ['골반', 16.6, 39.2], ['앞 무릎', 15.6, 46.8], ['앞 발목', 13.4, 56.6], ['뒤 무릎', 18.8, 46.8], ['뒤 발목', 18.3, 56.6]];
  const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [1, 5], [5, 6], [6, 7], [5, 8], [8, 9]];
  function cvWrap(cv, svg, w, h) { return `<span class="cv-wrap">${cv}<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${svg}</svg></span>`; }
  function zoomSeg() { return `<div class="seg sm" role="group" aria-label="배율"><button class="seg-btn" data-act="mzoom" data-v="fit" aria-pressed="${S.mzoom === 'fit'}">맞춤</button><button class="seg-btn" data-act="mzoom" data-v="actual" aria-pressed="${S.mzoom === 'actual'}">1배</button></div>`; }
  const mk = () => (S.mzoom === 'actual' ? { k: 1 } : { pad: 28, max: 12 });
  function pixPane(j, title, opts = {}) {
    const getter = () => pixelArt(j);
    const src0 = getter(); const w = src0 ? src0.width : 34, h = src0 ? src0.height : 64;
    const cv = lazyCv(getter, mk());
    return `<div class="pane ${opts.cur ? 'cur' : ''}"><div class="pane-head"><span class="pl"><b>${title}</b> · 논리 격자 ${w}×${h}</span>${zoomSeg()}</div>
      <div class="pane-body ${opts.tall ? 'tall' : ''}" data-fit>${opts.svg ? cvWrap(cv, opts.svg, w, h) : cv}<span class="ex">예시 그림</span></div>
      <div class="pane-foot">${opts.foot || `게임에서 쓰는 크기 ${w}×${h}px · 화면 배율은 보기만 바꿉니다`}</div></div>`;
  }
  function stageBody(j, i, mode) {
    const K = kindOf(j); const sid = K.stages[i][0]; const g = S.games[S.game];
    if (sid === 'design') {
      const cands = candList(j); const pickable = mode === 'review'; const sel = pickable ? S.pick[j.id] ?? null : j.picked;
      return `<div class="cands" style="--n:${Math.min(3, cands.length)}" role="radiogroup" aria-label="디자인 후보">${cands.map((c, n) => `<button class="cand" role="radio" aria-checked="${sel === n}" data-act="pick" data-i="${n}" ${pickable ? '' : 'disabled'}>
        <span class="cand-img ${c.px ? 'px' : ''}" ${c.px ? 'data-fit' : ''}>${c.px ? artCv(c.px, { pad: 28, max: 12 }) : `<img src="${c.img}" alt="후보 ${n + 1}">`}<span class="ex">예시 그림</span></span>
        <span class="cand-foot"><span class="cand-radio"></span><b>후보 ${n + 1}</b><span class="sub">${esc(c.note)}</span>${!pickable && sel === n ? '<span class="grow"></span><span class="badge done">확정</span>' : ''}</span></button>`).join('')}</div>
        ${j.kind === 'character' ? '<p class="hint">시안: 후보 그림은 앱의 그림체 견본 PNG를 빌려 씁니다. 실제로는 에이전트가 만든 고해상도 원본이 들어옵니다.</p>' : ''}`;
    }
    if (sid === 'pixel') {
      if (j.kind === 'map') {
        return `<div class="panes" style="--n:1"><div class="pane"><div class="pane-head"><span class="pl"><b>칸 색상표</b> · ${j.setup.w}×${j.setup.h}칸, 한 칸 = 색 하나</span>${zoomSeg()}</div><div class="pane-body tall" data-fit>${artCv(mapChart(), S.mzoom === 'actual' ? { k: 1 } : { pad: 28, max: 24 })}<span class="ex">예시</span></div>
          <div class="pane-foot"><div class="legend">${Object.values(MAPC).map(([c, l]) => `<span><i class="sw" style="background:${c}"></i>${l}</span>`).join('')}</div></div></div></div>`;
      }
      const c = j.kind === 'character' ? candList(j)[j.picked ?? 0] : null;
      const design = c ? `<div class="pane"><div class="pane-head"><span class="pl"><b>확정 디자인</b> · 고해상도 원본</span></div><div class="pane-body white"><img src="${c.img}" alt="확정 디자인"></div><div class="pane-foot">생성 원본 1254×1254 PNG · 게임에 그대로 쓰지 않음</div></div>`
        : `<div class="pane"><div class="pane-head"><span class="pl"><b>확정 디자인</b> · 후보 ${(j.picked ?? 0) + 1}</span></div><div class="pane-body" data-fit>${artCv(candList(j)[j.picked ?? 0].px, { pad: 28, max: 12, smooth: false })}<span class="ex">예시 그림</span></div><div class="pane-foot">디자인 단계 결과</div></div>`;
      return `<div class="panes">${design}${pixPane(j, '픽셀 그림', { cur: mode === 'review', foot: j.kind === 'character' ? `캐릭터 높이 ${j.crit.grid}칸 · 변환 → 자동 정리 → Aseprite 손질` : '변환 → 자동 정리 → Aseprite 손질' })}</div>
        <div class="chips"><span class="chip">${icon('check', 14)}변환</span><span class="chip">${icon('check', 14)}자동 정리</span><span class="chip">${icon('check', 14)}손질 (Aseprite)</span></div>`;
    }
    if (sid === 'joints') {
      const svg = BONES.map(([a, b]) => `<line x1="${JOINTS[a][1]}" y1="${JOINTS[a][2]}" x2="${JOINTS[b][1]}" y2="${JOINTS[b][2]}" stroke="#fff" stroke-width="0.35" opacity="0.8"/>`).join('') + JOINTS.map(([n, x, y]) => `<circle cx="${x}" cy="${y}" r="0.9" fill="#fff" stroke="#000" stroke-width="0.3"><title>${n}</title></circle>`).join('');
      return `<div class="panes" style="--n:2">${pixPane(j, '관절 · 확정 Base 위', { svg, cur: mode === 'review', tall: true, foot: `관절 ${JOINTS.length}개 · 확정한 기준 그림에 맞춰 놓았습니다` })}
        <div class="box"><span class="h-sub">관절</span><div class="chips">${JOINTS.map(([n]) => `<span class="chip">${n}</span>`).join('')}</div>
        <span class="lbl">전체 회전 점검</span><span class="sub">관절을 돌렸을 때 부위가 끊기거나 튀지 않는지 보는 점검입니다. idle 같은 동작 애니메이션이 아닙니다. 동작은 등록 후 따로 만듭니다.</span>
        <div class="chk-list">${[['목·어깨 회전', true], ['팔꿈치·손목', true], ['무릎·발목', true]].map(([n]) => `<div class="chk"><span class="ok-mark">✓</span><div class="chk-body">${n}</div></div>`).join('')}</div></div></div>`;
    }
    if (sid === 'parts') {
      const svg = PARTS.map(([n, x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${S.part === n ? 'rgba(255,255,255,.22)' : 'none'}" stroke="#fff" stroke-width="${S.part === n ? 0.5 : 0.25}" stroke-dasharray="${S.part === n ? '' : '0.8 0.6'}"/>`).join('');
      return `<div class="panes" style="--n:2">${pixPane(j, '부위 레이어', { svg, cur: mode === 'review', tall: true, foot: '상자는 부위 범위(시안 예시) · 부위를 누르면 강조합니다' })}
        <div class="box"><span class="h-sub">부위 ${PARTS.length}개</span><div class="chips">${PARTS.map(([n]) => `<button class="chip" data-act="part" data-p="${n}" style="cursor:pointer;${S.part === n ? 'border-color:#fff;color:#fff' : ''}">${n}</button>`).join('')}</div>
        <div class="chk-list"><div class="chk"><span class="ok-mark">✓</span><div class="chk-body">합친 그림 = 기준 그림<span class="sub">부위를 모두 겹치면 확정한 기준 그림과 픽셀 단위로 같습니다</span></div></div>
        <div class="chk"><span class="ok-mark">✓</span><div class="chk-body">가려진 곳 채움<span class="sub">스카프 밑 목, 몸 뒤 팔이 채워져 있습니다</span></div></div>
        <div class="chk"><span class="ok-mark">✓</span><div class="chk-body">관절 기준 분리<span class="sub">확정한 관절 위치로 나눴습니다</span></div></div></div></div></div>`;
    }
    if (sid === 'finish') {
      if (j.kind === 'item') {
        const svg = j.setup.held ? '<circle cx="3.5" cy="12.5" r="1.4" fill="none" stroke="#fff" stroke-width="0.35"/><line x1="3.5" y1="10" x2="3.5" y2="15" stroke="#fff" stroke-width="0.25"/><line x1="1" y1="12.5" x2="6" y2="12.5" stroke="#fff" stroke-width="0.25"/>' : '';
        return `<div class="panes" style="--n:2">${pixPane(j, '잡는 점', { svg, cur: true, tall: true, foot: j.setup.held ? '잡는 점 (3, 12) · 캐릭터 손에 붙는 위치' : '손에 들지 않는 아이템 · 잡는 점 없음' })}${pixPane(j, '게임 크기 그대로', { foot: '1배로 보면 실제 아이콘 크기입니다' })}</div>`;
      }
      if (j.kind === 'prop') {
        const svg = '<rect x="1.5" y="2.5" width="13" height="13" fill="none" stroke="#fff" stroke-width="0.3" stroke-dasharray="0.8 0.6"/><circle cx="8" cy="15.5" r="0.8" fill="#fff"/><line x1="0" y1="15.5" x2="16" y2="15.5" stroke="#fff" stroke-width="0.2"/>';
        return `<div class="panes" style="--n:1">${pixPane(j, '바닥 기준점 · 충돌 범위', { svg, cur: true, tall: true, foot: '점 = 바닥 기준점(8, 15.5) · 점선 = 충돌 범위 13×13' })}</div>`;
      }
      if (j.kind === 'material') {
        const n = j.setup.repeat === 'both' ? [3, 3] : j.setup.repeat === 'horizontal' ? [4, 1] : [1, 4];
        const seam = S.seams ? Array.from({ length: n[0] + 1 }, (_, x) => `<line x1="${x * 16}" y1="0" x2="${x * 16}" y2="${n[1] * 16}" stroke="#fff" stroke-width="0.25" stroke-dasharray="1 1"/>`).join('') + Array.from({ length: n[1] + 1 }, (_, y) => `<line x1="0" y1="${y * 16}" x2="${n[0] * 16}" y2="${y * 16}" stroke="#fff" stroke-width="0.25" stroke-dasharray="1 1"/>`).join('') : '';
        const src = tiled(stone(j.picked ?? 0), n[0], n[1]);
        return `<div class="panes" style="--n:1"><div class="pane cur"><div class="pane-head"><span class="pl"><b>타일 반복 · 이음새</b> · ${n[0]}×${n[1]} 반복</span><label class="check"><input type="checkbox" data-act="seams" ${S.seams ? 'checked' : ''}>이음새 표시</label>${zoomSeg()}</div>
          <div class="pane-body tall" data-fit>${cvWrap(artCv(src, mk()), seam, src.width, src.height)}<span class="ex">예시</span></div><div class="pane-foot">변형 ${j.setup.variants}개 · 이음새에서 무늬가 끊기지 않는지 봅니다</div></div></div>
          <div class="row">${[0, 1, 2].slice(0, j.setup.variants).map((v) => `<span class="pane" style="width:96px"><span class="pane-body short" data-fit style="height:80px">${artCv(stone(v), { pad: 8, max: 4 })}</span></span>`).join('')}<span class="sub">변형 칸</span></div>`;
      }
      if (j.kind === 'tileset') {
        const bad = mode === 'failed';
        return `<div class="panes" style="--n:2"><div class="pane ${bad ? '' : 'cur'}"><div class="pane-head"><span class="pl"><b>경계 아틀라스</b> · ${j.setup.layout}장 · 한 칸 ${g.tile}px</span>${zoomSeg()}</div><div class="pane-body tall" data-fit>${artCv(atlas16(), mk())}<span class="ex">예시</span></div><div class="pane-foot">${j.setup.upper}↔${j.setup.lower} · 위·아래 재질이 칸마다 맞물립니다</div></div>
          <div class="box"><span class="h-sub">자동 검사</span><div class="chk-list">
          <div class="chk"><span class="ok-mark">✓</span><div class="chk-body">그림 크기·개수<span class="sub">64×64 · 16장</span></div></div>
          <div class="chk"><span class="ok-mark">✓</span><div class="chk-body">경계 맞물림<span class="sub">이웃 칸 모서리 색이 이어집니다</span></div></div>
          <div class="chk ${bad ? 'bad' : ''}"><span class="${bad ? 'no-mark' : 'ok-mark'}">${bad ? '!' : '✓'}</span><div class="chk-body">Aseprite 편집 파일${bad ? '<span class="sub">grass_dirt.aseprite가 없습니다. 도구 실행 문제이며 그림이 깨진 것이 아닙니다.</span>' : ''}</div></div></div>
          ${bad ? `<p class="err-text">${esc(j.fail)}</p>` : ''}</div></div>`;
      }
      if (j.kind === 'map') {
        return `<div class="panes" style="--n:1"><div class="pane cur"><div class="pane-head"><span class="pl"><b>배치 초안</b> · ${j.setup.w}×${j.setup.h}칸 · 타일셋 grass_dirt · 프롭 wood_crate</span>${zoomSeg()}</div>
          <div class="pane-body tall" data-fit>${artCv(mapDraft(), S.mzoom === 'actual' ? { k: 1 } : { pad: 28, max: 4 })}<span class="ex">예시</span></div>
          <div class="pane-foot">초안입니다. 최종 배치는 Godot에서 직접 합니다 · 연못·광장·상자 위치를 확인하세요</div></div></div>`;
      }
    }
    if (sid === 'complete') {
      const files = ({ character: ['기준그림.png', 'base.aseprite', 'joints.json', 'parts/'], item: [`${j.id}.png`, `${j.id}.aseprite`, 'grip.json'], prop: [`${j.id}.png`, `${j.id}.aseprite`, 'anchor.json'], material: ['tile_0.png', 'tile_1.png', 'tile_2.png', `${j.id}.aseprite`], tileset: ['atlas.png', `${j.id}.aseprite`], map: ['draft.png', 'colors.png', 'draft.tscn'] })[j.kind];
      const pic = j.kind === 'map' ? artCv(mapDraft(), { pad: 28, max: 4 }) : j.kind === 'material' ? artCv(tiled(stone(j.picked ?? 0), 3, 3), { pad: 28, max: 8 }) : lazyCv(() => pixelArt(j), { pad: 28, max: 12 });
      return `<div class="panes" style="--n:2"><div class="pane cur"><div class="pane-head"><span class="pl"><b>완성</b> · ${esc(j.name)}</span></div><div class="pane-body tall" data-fit>${pic}<span class="ex">예시 그림</span></div></div>
        <div class="box"><span class="h-sub">만든 파일</span><dl class="kv">${files.map((f) => `<dt>art/make/${esc(j.id)}/</dt><dd class="mono">${esc(f)}</dd>`).join('')}</dl>
        ${j.kind === 'character' ? `<span class="sub">${j.registered ? '등록했습니다. 등록 에셋에서 동작을 만들 수 있습니다.' : '등록하면 캐릭터 폴더에 기준 그림이 들어갑니다. 동작(idle·walk 등)은 등록 뒤 애니메이션 제작에서 따로 만듭니다.'}</span>` : j.kind === 'map' ? '<span class="sub">Godot에서 이 초안을 열어 직접 배치를 마무리합니다.</span>' : ''}</div></div>`;
    }
    return '';
  }
  function checksSummary(j, i) {
    const st = stageState(j, i);
    if (st === 'failed') return '검사 1개 실패';
    if (st === 'review' || st === 'done') return '자동 검사 통과';
    return '아직 결과 없음';
  }
  function checksHtml(j, i) {
    const st = stageState(j, i);
    if (!['review', 'done', 'failed'].includes(st)) return '<span class="sub">결과가 도착하면 자동 검사와 에이전트 메모가 여기에 들어갑니다.</span>';
    const sid = kindOf(j).stages[i][0];
    const rows = sid === 'design' ? [['후보 수', `${candList(j).length}장`], ['배경', '단색 배경']] : [['크기', j.kind === 'character' ? `34×64 · 요청 높이 ${j.crit.grid}칸 대비 확인` : setupLine(j)], ['요청 팔레트', `${j.crit.pal.length || '지정 없음'}${j.crit.pal.length ? '색 안' : ''}`], ['투명 배경', '반투명 픽셀 없음']];
    return `<div class="chk-list">${rows.map(([a, b]) => `<div class="chk"><span class="ok-mark">✓</span><div class="chk-body">${a}<span class="sub">${esc(b)}</span></div></div>`).join('')}</div>
      <span class="lbl">에이전트 메모</span><span class="sub">${sid === 'design' ? '설명의 장비와 꼭 남길 디테일을 모든 후보에 넣었습니다.' : '자동 검사는 파일·크기·색 범위만 봅니다. 그림의 완성도는 사람이 판단합니다.'}</span>`;
  }

  /* ── 등록 에셋 ── */
  function leftAsset(r, extra = '', back = '') {
    const ret = back || (S.returnGym ? `<button class="return" data-act="back-gym">${icon('back')}Gym으로 돌아가기<span class="return-name">${esc(S.returnGym.name)}</span></button>` : `<button class="return" data-act="back-lib">${icon('back')}에셋 목록</button>`);
    return `${ret}<div class="left-asset"><span class="athumb" data-fit>${spriteCv(r.base, 0, { pad: 12, max: 4 })}</span><b>${esc(r.name)}</b><span class="idline"><span class="mono">${r.id}</span><span>캐릭터</span></span></div>${extra}`;
  }
  function motionRows(r, current, act = 'motion') {
    return `<div class="sc-list">${motionIds(r).map((id) => {
      const m = motionOf(r, id); const has = !!sheetOf(r, id); const v = (S.verdicts[`${r.id}/${id}`] || [])[0];
      const subTxt = m.frameCount > 1 ? `${m.frameCount}프레임 · ${sum(m.durations || [])}ms · ${m.loop === false ? '한 번' : '반복'}` : `${m.frameWidth}×${m.frameHeight} · 원본 보존`;
      const b = !has ? '<span class="badge notyet">시트 없음</span>' : v ? `<span class="badge ${v.v === 'ok' ? 'done' : 'attn'}">${v.v === 'ok' ? '괜찮음' : '고칠 점'}</span>` : r.added[id] ? '<span class="badge done">새 동작</span>' : '';
      return `<button class="mrow ${has ? '' : 'nosheet'}" data-act="${act}" data-m="${esc(id)}" ${current === id ? 'aria-current="true"' : ''}><span class="mrow-n">${esc(id)}</span>${b}<span class="mrow-s">${subTxt}</span></button>`;
    }).join('')}</div>`;
  }
  function assetHtml() {
    const r = reg(S.regId); const mid = S.motion; const m = motionOf(r, mid); const key = sheetOf(r, mid);
    const left = leftAsset(r, `<div class="col-head"><h2 class="h-col">동작</h2><span class="sub">${motionIds(r).length}</span></div>${motionRows(r, mid)}
      <button class="btn ghost sm" data-act="goto-anim">${icon('plus')}새 동작 요청</button>
      ${r.anims.length ? `<div class="runs"><span class="h-col">동작 작업</span>${r.anims.map((a) => `<button class="mrow" data-act="anim-open" data-id="${a.id}"><span class="mrow-n">${esc(a.name)}</span>${badge(a.st, a.st === 'done' ? '등록됨' : null)}<span class="mrow-s">요청 r${a.rev}</span></button>`).join('')}</div>` : ''}
      <p class="hint">프레임 크기·개수·시간은 동작마다 다릅니다. 게임 전체에 하나로 강제하지 않습니다.</p>`);
    let main;
    if (!key) {
      main = `<div class="title-row"><h1 class="h-page">${esc(r.name)} · ${esc(mid)}</h1></div>
        <div class="pane"><div class="pane-body tall"><div class="pane-empty-box"><b>이 시안 폴더에는 ${esc(mid)} 시트가 없습니다</b><span class="sub">manifest(${esc(MAN_FROM[r.man])})에는 ${m.frameCount}프레임 · ${sum(m.durations || [])}ms로 기록돼 있습니다. 실제 앱에서는 캐릭터 폴더의 PNG를 재생합니다.</span></div></div></div>
        ${m.frameIntents ? `<div class="sec-head"><h2 class="h-sec">기록된 프레임 의도</h2></div><ol class="steps">${m.frameIntents.map((x, i) => `<li>${esc(x.intent)} <span class="muted">· ${m.durations[i]}ms</span></li>`).join('')}</ol>` : ''}`;
    } else if (m.frameCount === 1) {
      main = `<div class="title-row"><h1 class="h-page">${esc(r.name)} · 기준 그림</h1><span class="sub">${m.frameWidth}×${m.frameHeight} · 원본 보존</span></div>
        <div class="panes" style="--n:1"><div class="pane"><div class="pane-head"><span class="pl"><b>기준 그림</b> · 캐릭터 Base</span>${pbZoom()}</div><div class="pane-body tall" data-fit>${spriteCv(key, 0, P.zoom === 'actual' ? { k: 1 } : { pad: 28, max: 8 })}</div>
        <div class="pane-foot">동작을 고르면 이 Base와 동작의 핵심 자세를 나란히 비교합니다</div></div></div>`;
    } else {
      main = playMain(`${esc(r.name)} · ${esc(mid)}`, `${m.frameWidth}×${m.frameHeight} · ${m.frameCount}프레임 · ${sum(m.durations)}ms · ${m.loop === false ? '한 번 재생' : '반복'} · 시간·의도 출처 ${esc(r.added[mid] ? '새 동작 기록' : MAN_FROM[r.man])}`, playSpec());
    }
    return `<div class="grid"><aside class="col col-list">${left}</aside><section class="col col-main">${main}</section><aside class="col col-side">${assetSide(r, mid, key, m)}</aside></div>`;
  }
  function pbZoom() { return `<div class="seg sm" role="group" aria-label="배율"><button class="seg-btn" data-act="zoom" data-v="fit" aria-pressed="${P.zoom === 'fit'}">맞춤</button><button class="seg-btn" data-act="zoom" data-v="actual" aria-pressed="${P.zoom === 'actual'}">1배</button></div>`; }
  function cmpEmpty(sp) {
    if (sp.keyPoses && !sp.poses) return `<div class="pane-empty-box"><b>핵심 자세 파일을 찾지 못했습니다</b><span class="sub">manifest에 <span class="mono">${esc(sp.keyPoses.file)}</span>가 기록돼 있지만 파일이 없습니다.</span><button class="btn ghost xs" data-act="cmp" data-v="base">원본 기준 그림과 비교</button></div>`;
    return '<div class="pane-empty-box"><b>이 동작은 핵심 자세 참조가 기록되지 않았습니다</b><span class="sub">원본 기준 그림과는 비교할 수 있습니다.</span><button class="btn ghost xs" data-act="cmp" data-v="base">원본 기준 그림과 비교</button></div>';
  }
  function playMain(title, sub, sp, opts = {}) {
    const n = sp.n; const total = sum(sp.durations);
    const cmpLabel = P.cmp === 'pose' ? '<b>핵심 자세</b> · 같은 프레임' : `<b>${opts.baseLabel || '원본 기준 그림'}</b> · Base`;
    const cmpBody = P.cmp === 'pose' && !sp.poses ? cmpEmpty(sp) : '<canvas id="cv-cmp"></canvas>';
    return `<div class="title-row"><h1 class="h-page">${title}</h1>${opts.badge || ''}<span class="grow"></span>${opts.actions || ''}</div><span class="idline">${sub}</span>
      ${opts.task || ''}
      <div class="panes">
        <div class="pane cur"><div class="pane-head"><span class="pl"><b>${opts.mainLabel || '현재 프레임'}</b> · <span id="pb-fl">1/${n}</span></span><span class="sub" id="k-main"></span></div><div class="pane-body" data-fit><canvas id="cv-main"></canvas></div></div>
        <div class="pane"><div class="pane-head"><span class="pl">${cmpLabel}</span><div class="seg sm" role="group" aria-label="비교 기준"><button class="seg-btn" data-act="cmp" data-v="pose" aria-pressed="${P.cmp === 'pose'}">핵심 자세</button><button class="seg-btn" data-act="cmp" data-v="base" aria-pressed="${P.cmp === 'base'}">원본</button></div></div><div class="pane-body" data-fit>${cmpBody}</div></div>
      </div>
      <div class="intent2 ${sp.intents ? '' : 'none'}"><div><span class="lbl">프레임</span><span class="big" id="in-n">1</span></div><div><span class="lbl">지금 프레임 의도</span><span id="in-now"></span></div><div><span class="lbl">다음 변화</span><span id="in-next"></span></div></div>
      <div class="transport2"><button class="icon-btn" data-act="pb-restart" aria-label="처음으로">${icon('restart')}</button><button class="icon-btn" data-act="pb-step" data-d="-1" aria-label="이전 프레임">${icon('prev')}</button>
        <button class="icon-btn play" id="pb-play" data-act="pb-play" aria-label="재생">${icon('play')}</button><button class="icon-btn" data-act="pb-step" data-d="1" aria-label="다음 프레임">${icon('next')}</button>
        <div class="seg sm" role="group" aria-label="속도">${[[1, '실제 시간'], [0.5, '0.5×'], [0.25, '0.25×']].map(([v, l]) => `<button class="seg-btn" data-act="speed" data-v="${v}" aria-pressed="${P.speed === v}">${l}</button>`).join('')}</div>
        <label class="check"><input type="checkbox" data-act="pb-loop" ${P.loop ? 'checked' : ''}>반복</label>${pbZoom()}<span class="readout" id="pb-readout"></span></div>
      <div class="tbar-wrap"><div class="tbar" data-act="tbar" role="presentation">${sp.durations.map((d, i) => `<span data-f="${i}" style="flex:${d} 0 0"></span>`).join('')}</div><div class="tbar-meta"><span>막대 폭 = 실제 시간</span><span>전체 ${total}ms</span><span>${n}프레임</span><span>기본 FPS와 무관하게 프레임별 시간을 씁니다</span></div></div>
      <ul class="a-frames">${sp.durations.map((d, i) => `<li><button class="a-frame" data-act="frame" data-f="${i}">${spriteCv(sp.key, i, { k: 1 })}<span class="a-frame-n">${i + 1}<span class="a-frame-ms">${d}ms</span></span><span class="a-frame-i ${sp.intents ? '' : 'none'}">${sp.intents ? esc(sp.intents[i].intent) : '의도 기록 없음'}</span></button></li>`).join('')}</ul>
      <p class="hint">프레임 썸네일은 실제 1배입니다.</p>${opts.after || ''}`;
  }
  function analyze(key) {
    const s = SHEETS[key]; const src = sheetSrc(key);
    if (!isReady(src)) return null;
    if (s.an) return s.an;
    const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
    const colors = new Map(); let semi = 0; let ok = true;
    try {
      const d = pc(w, h, (x) => x.drawImage(src, 0, 0)).getContext('2d').getImageData(0, 0, w, h).data;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3]; if (!a) continue; if (a < 255) semi++;
        const hex = '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
        colors.set(hex, (colors.get(hex) || 0) + 1);
      }
    } catch (e) { ok = false; }
    s.an = { w, h, ok, semi, n: colors.size, colors: [...colors.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]) };
    return s.an;
  }
  function assetSide(r, mid, key, m) {
    const an = key ? analyze(key) : null; const sh = key ? SHEETS[key] : null;
    const n = m.frameCount || 1; const pal = r.palette[mid];
    const chk = (cls, mark, a, b) => `<div class="chk ${cls}"><span class="${mark === '!' ? 'no-mark' : mark === '?' ? 'warn-mark' : 'ok-mark'}">${mark === '?' ? '!' : mark}</span><div class="chk-body">${a}${b ? `<span class="sub">${b}</span>` : ''}</div></div>`;
    let checks;
    if (!key) checks = chk('bad', '!', '파일', '이 시안에 시트가 없습니다');
    else if (!an) checks = '<span class="sub">그림을 읽는 중…</span>';
    else {
      const sizeOk = an.w === m.frameWidth * n && an.h === m.frameHeight;
      checks = [
        chk('', '✓', '파일', `<span class="mono">${esc(sh.file || `art/characters/${r.id}/${mid}.png`)}</span>`),
        chk(sizeOk ? '' : 'bad', sizeOk ? '✓' : '!', '크기', `프레임 ${m.frameWidth}×${m.frameHeight} · 시트 ${an.w}×${an.h}`),
        chk((m.durations || [1]).length === n ? '' : 'bad', (m.durations || [1]).length === n ? '✓' : '!', '개수', `${n}프레임 · 시간 ${(m.durations || [1]).length}개`),
        chk(an.semi ? 'warn' : '', an.semi ? '?' : '✓', '투명도', an.ok ? (an.semi ? `반투명 픽셀 ${an.semi}개` : '반투명 픽셀 없음') : '읽을 수 없음(로컬 파일)'),
        pal ? chk('warn', '?', `팔레트 비교 <span class="ex">예시</span>`, `게임 기준 팔레트 밖 ${pal}색. 그림이 깨진 것이 아니라 비교 기준과 다른 색입니다. 재생과 모양은 위에서 판단하세요.`) : chk('', '✓', `팔레트 비교 <span class="ex">예시</span>`, '게임 기준 팔레트 안'),
      ].join('');
    }
    const used = an && an.ok ? `<div class="row"><span class="lbl">실제 사용 색 ${an.n}개</span></div><div class="swatches">${an.colors.slice(0, 32).map((c) => `<i class="sw" style="background:${c}" title="${c}"></i>`).join('')}${an.n > 32 ? `<span class="sub">+${an.n - 32}</span>` : ''}</div>` : '';
    const vk = `${r.id}/${mid}`; const hist = S.verdicts[vk] || [];
    const vd = S.vdraft;
    return `<section class="panel"><div class="panel-head"><h2 class="h-panel">자동 검사</h2><span class="muted">파일·크기·개수·색</span></div><div class="chk-list">${checks}</div>${used}
        <span class="hint">자동 검사는 그림의 완성도를 보장하지 않습니다. 모양과 움직임은 아래 내 판단으로 남깁니다.</span></section>
      <section class="panel"><div class="panel-head"><h2 class="h-panel">내 판단</h2><span class="muted">${esc(mid)}</span></div>
        <div class="seg" role="radiogroup" aria-label="판단"><button class="seg-btn" role="radio" data-act="verdict" data-v="ok" aria-checked="${vd.v === 'ok'}">괜찮음</button><button class="seg-btn" role="radio" data-act="verdict" data-v="fix" aria-checked="${vd.v === 'fix'}">고칠 점 있음</button></div>
        <textarea class="input" id="v-memo" data-in="vmemo" data-quiet="1" rows="2" placeholder="예: 3번 프레임에서 날개 끝이 잘립니다.">${esc(vd.memo)}</textarea>
        <div class="save-acts"><button class="btn primary sm" data-act="verdict-save" ${vd.v ? '' : 'disabled'}>판단 저장</button><span class="muted">시안: 페이지 메모리에만 저장</span></div>
        ${hist.length ? `<ul class="verdict-hist">${hist.map((h, i) => `<li class="${i === 0 && h.fresh ? 'fresh' : ''}"><b>${h.v === 'ok' ? '괜찮음' : '고칠 점 있음'}</b> · <span class="muted">${esc(h.at)}</span>${h.memo ? `<br>${esc(h.memo)}` : ''}</li>`).join('')}</ul>` : ''}
        ${hist[0] && hist[0].v === 'fix' ? '<button class="btn ghost sm" data-act="goto-anim">수정 동작 요청 만들기</button>' : ''}</section>
      <section class="panel"><div class="panel-head"><h2 class="h-panel">조명 미리보기</h2><span class="badge notyet">준비 안 됨</span></div>
        <div class="empty-block"><span>이 동작에는 normal 그림이 없어 조명을 계산할 수 없습니다.</span><span class="muted">그림은 위에서 그대로 보입니다. 조명은 normal이 있는 동작만 계산합니다.</span></div></section>
      <section class="panel"><div class="panel-head"><h2 class="h-panel">파일</h2></div>
        <dl class="kv"><dt>시트</dt><dd class="mono">${esc(key ? sh.file || `art/characters/${r.id}/${mid}.png` : '—')}</dd><dt>manifest</dt><dd class="mono">art/characters/${r.id}/asset.json</dd></dl>
        <div class="row"><button class="btn ghost sm" data-act="aseprite">Aseprite로 열기</button><button class="btn text sm" data-act="files">${icon('folder')}파일 위치 열기</button></div>
        <span class="hint">Aseprite 작업 파일이 없으면 PNG를 엽니다.</span></section>
      <section class="panel"><div class="panel-head"><h2 class="h-panel">Gym에서 쓰는 상황</h2><span class="count">${r.gym.length}</span></div>
        ${r.gym.length ? `<div class="uses">${r.gym.map((g) => `<button class="use-row" data-act="gym-open" data-id="${g.id}"><span class="use-name">${esc(g.name)}</span><span class="muted">${esc(g.role)} · ${esc(g.motion)}</span><span class="badge done">Gym</span></button>`).join('')}</div>` : '<span class="sub">이 에셋을 쓰는 Gym 상황이 없습니다.</span>'}</section>`;
  }

  /* ── 애니메이션 제작 ── */
  const curAnim = () => { const r = reg(S.regId); return r && S.animSel ? r.anims.find((a) => a.id === S.animSel) || null : null; };
  function freeName(r, name) { if (!motionIds(r).includes(name) && !r.anims.some((a) => a.name === name && a.st !== 'done')) return name; let n = 2; while (motionIds(r).includes(`${name}_${n}`) || r.anims.some((a) => a.name === `${name}_${n}`)) n++; return `${name}_${n}`; }
  function defaultForm(r, presetId = 'idle') {
    const p = PRESETS.find((x) => x.id === presetId);
    return { preset: p.id, name: freeName(r, p.id), frames: p.frames, ms: p.ms, loop: p.loop, dir: '기준 그림과 같은 방향', brief: p.plan, src: '기준그림', srcFrame: 1 };
  }
  function animHtml() {
    const r = reg(S.regId); const a = curAnim();
    if (!S.animForm || S.animForm.reg !== r.id) S.animForm = { reg: r.id, ...defaultForm(r) };
    const left = leftAsset(r, `<div class="col-head"><h2 class="h-col">동작 작업</h2><span class="sub">${r.anims.length}</span></div>
      <div class="sc-list"><button class="mrow" data-act="anim-new" ${!a ? 'aria-current="true"' : ''}><span class="mrow-n">${icon('plus', 14)} 새 동작 요청</span></button>
      ${r.anims.map((x) => `<button class="mrow" data-act="anim-open" data-id="${x.id}" ${a && a.id === x.id ? 'aria-current="true"' : ''}><span class="mrow-n">${esc(x.name)}</span>${badge(x.st, x.st === 'done' ? '등록됨' : null)}<span class="mrow-s">요청 r${x.rev} · ${esc(x.presetLabel)}</span></button>`).join('')}</div>
      <div class="runs"><span class="h-col">등록된 동작</span>${motionRows(r, null, 'motion-open')}</div>`, `<button class="return" data-act="back-asset-detail">${icon('back')}${esc(r.name)} 동작 보기</button>`);
    return `<div class="grid"><aside class="col col-list">${left}</aside><section class="col col-main span">${a ? animJobMain(r, a) : animForm(r)}</section></div>`;
  }
  function orderStrip(stage) {
    const steps = ['동작 요청', '에이전트 생성 · Aseprite 손질', '재생 검토 · 등록'];
    return `<div class="kind-flow" role="list" aria-label="애니메이션 제작 순서" style="font-size:12px">${steps.map((s, i) => `<span role="listitem" style="${i === stage ? 'color:#fff;font-weight:600' : ''}">${s}</span>`).join('')}</div>`;
  }
  function animForm(r) {
    const f = S.animForm; const src = motionOf(r, f.src); const srcKey = sheetOf(r, f.src);
    const exists = motionIds(r).includes(f.name);
    const nameBad = !/^[a-z0-9_-]{1,32}$/.test(f.name);
    const opts = motionIds(r).filter((id) => sheetOf(r, id));
    return `<div class="title-row"><h1 class="h-page">${esc(r.name)} · 새 동작 요청</h1></div>${orderStrip(0)}
      <div class="setup"><div class="stack">
        <div class="fgrid">
          ${fld('동작 예시', `<select class="select" id="af-preset" data-in="af" data-f="preset">${PRESETS.map((p) => `<option value="${p.id}" ${f.preset === p.id ? 'selected' : ''}>${p.label} · ${p.id}</option>`).join('')}</select>`, '고르면 아래 값이 채워집니다. 고쳐 써도 됩니다.')}
          ${fld('동작 이름', `<input class="input mono" id="af-name" data-in="af" data-f="name" value="${esc(f.name)}" autocomplete="off" spellcheck="false">`, exists ? '<span class="err-text">이미 있는 동작입니다. 기존 동작을 덮어쓰지 않으니 다른 이름을 쓰세요.</span>' : nameBad ? '<span class="err-text">영문 소문자·숫자·_·- 만 씁니다.</span>' : '영문 소문자·숫자·_·- · 기존 동작이 있으면 새 이름으로 추가합니다.')}
          ${fld('프레임', `<input class="input" id="af-frames" data-in="af" data-f="frames" data-num="1" type="number" min="2" max="16" value="${f.frames}" style="width:88px">`, '2–16 · 동작마다 다르게')}
          ${fld('기본 시간 (ms)', `<input class="input" id="af-ms" data-in="af" data-f="ms" data-num="1" type="number" min="20" max="1000" value="${f.ms}" style="width:88px">`, '시간은 Aseprite에서 프레임별로 조절합니다.')}
          ${fld('방향', `<select class="select" id="af-dir" data-in="af" data-f="dir">${['기준 그림과 같은 방향', '반대 방향'].map((d) => `<option ${f.dir === d ? 'selected' : ''}>${d}</option>`).join('')}</select>`)}
          ${fld('반복', `<label class="check"><input type="checkbox" id="af-loop" data-act="af-loop" ${f.loop ? 'checked' : ''}>반복 재생</label>`, f.loop ? '마지막에서 처음으로 이어집니다' : '마지막 자세를 유지합니다')}
          ${fld('어떤 동작인가요?', `<textarea class="input" id="af-brief" data-in="af" data-f="brief" data-quiet="1" rows="3">${esc(f.brief)}</textarea>`, '', 'wide')}
        </div>
        <div class="box quiet"><span class="lbl">제작 방식</span><span>PNG 연속 프레임 시트로 제작합니다. 한 이미지의 연속 그림을 나누고, Aseprite에서 그림과 프레임별 시간을 손질합니다. GIF를 직접 만들지 않습니다.</span></div>
        <div class="row"><button class="btn text" data-act="back-asset-detail">${icon('back')}동작 보기</button><span class="grow"></span><span class="sub">요청을 만들어도 실행되지 않습니다</span><button class="btn primary" data-act="anim-create" ${exists || nameBad ? 'disabled' : ''}>제작 요청 만들기</button></div></div>
        <div class="preview"><span class="h-sub">기준</span>
          <div class="preview-body" data-fit>${srcKey ? spriteCv(srcKey, Math.min(f.srcFrame, src.frameCount) - 1, { pad: 28, max: 6 }) : ''}</div>
          <div class="fgrid">${fld('기준 동작', `<select class="select" id="af-src" data-in="af" data-f="src">${opts.map((id) => `<option ${f.src === id ? 'selected' : ''}>${esc(id)}</option>`).join('')}</select>`)}
          ${fld('기준 프레임', `<input class="input" id="af-sf" data-in="af" data-f="srcFrame" data-num="1" type="number" min="1" max="${src.frameCount}" value="${f.srcFrame}" style="width:72px">`, `1–${src.frameCount}`)}</div>
          <span class="sub">${f.src === '기준그림' ? '기준 그림 · 원본 보존' : `기준 동작 ${esc(f.src)}`}. 캔버스 ${src.frameWidth}×${src.frameHeight}를 이어받습니다. 기준 그림의 실제 사용 색을 유지합니다.</span></div></div>`;
  }
  function animResult(r, a) {
    if (r.id === 'slime') return { key: 'slimeAttack', from: 'attack', man: MAN.slime.motions.attack };
    if (r.id === 'bat') return a.preset === 'attack' ? { key: 'batAttack', from: 'attack', man: MAN.bat.motions.attack } : { key: 'batWalk', from: 'walk', man: MAN.bat.motions.walk, poses: 'batWalk' };
    return null;
  }
  function animJobMain(r, a) {
    const path = `art/animate/${r.id}/${a.name}`;
    const head = `<div class="title-row"><h1 class="h-page">${esc(r.name)} · ${esc(a.name)}</h1>${badge(a.st, a.st === 'done' ? '등록됨' : a.st === 'review' ? '재생 검토' : null)}<span class="sub">요청 r${a.rev}</span></div>
      <span class="idline"><span class="mono">${esc(path)}/request.md</span><span>${a.frames}프레임 · 기본 ${a.ms}ms · ${a.loop ? '반복' : '한 번'} · ${esc(a.dir)}</span></span>`;
    const summary = `<details class="fold"><summary>${icon('chev')}요청 내용<span class="grp-sum">${esc(a.presetLabel)} · ${esc(a.brief)}</span></summary><div class="fold-body"><pre class="cmd">${esc(animRequestText(r, a))}</pre></div></details>`;
    if (['before_run', 'agent_turn', 'stale'].includes(a.st)) {
      const what = a.st === 'stale' ? `${path} 작업이 14분째 갱신되지 않았습니다. 멈췄다면 이어서 진행하세요.` : a.waitKind === 'fix' ? `${path}/request.md의 수정 요청(r${a.rev})을 읽고 이전 결과를 보존한 채 고쳐 주세요. tools/animate/RUNBOOK.md를 따르세요.` : `${path}/request.md를 읽고 tools/animate/RUNBOOK.md대로 PNG 연속 프레임 시트를 만들고 Aseprite에서 프레임별 시간을 손질하세요. 기존 동작은 덮어쓰지 마세요.`;
      return `${head}${orderStrip(1)}<div class="task attn"><div class="task-text"><span class="lbl">지금 할 일</span><b>${a.st === 'stale' ? '에이전트가 멈췄는지 확인한 뒤 이어서 하라고 하세요' : a.waitKind === 'fix' ? '수정 요청을 저장했습니다. 에이전트에게 이어서 하라고 하세요' : '에이전트에게 제작을 시작하라고 하세요'}</b><span class="sub">요청 저장은 실행이 아닙니다.</span></div>${badge(a.st)}<button class="btn primary" data-act="copy" data-k="text">${icon('copy')}작업 지시 복사</button></div>
        ${handoffHtml(what, '에이전트가 시트를 만들고 Aseprite 손질을 마치면 이 화면이 ‘재생 검토’로 바뀝니다. 그때 재생해 보고 등록하거나 수정 요청하세요.', false)}${summary}`;
    }
    if (a.st === 'running') {
      return `${head}${orderStrip(1)}<div class="task"><div class="task-text"><span class="lbl">지금</span><b>에이전트가 동작을 만들고 있습니다</b><span class="sub">마지막 갱신 1분 전 · 파일이 바뀌면 자동으로 바뀝니다</span></div>${badge('running')}</div>
        <div class="setup"><div class="pane"><div class="pane-head"><span class="pl"><b>요청 당시 기준 그림</b></span></div><div class="pane-body" data-fit>${spriteCv(r.base, 0, { pad: 28, max: 6 })}</div></div>
        <div class="box quiet"><span class="h-sub">에이전트 작업 절차</span><span class="sub">앱의 승인 단계가 아니라 에이전트가 안에서 하는 순서입니다. 결과와 함께 요약이 남습니다.</span>
        <ol class="steps"><li>핵심 자세 검수 · 손·팔·다리·실루엣을 Base와 비교</li><li>프레임별 의도·연결 정리</li><li>Aseprite에서 그림·프레임별 시간 손질</li><li>재생 검수 후 결과 기록</li></ol></div></div>
        <details class="fold"><summary>${icon('chev')}다시 전달하기<span class="grp-sum">에이전트가 멈췄다면</span></summary><div class="fold-body">${handoffHtml(`${path} 작업을 이어서 진행하세요.`, '결과가 오면 재생 검토로 바뀝니다.', true)}</div></details>${summary}`;
    }
    if (a.st === 'failed') {
      return `${head}${orderStrip(1)}<div class="task attn"><div class="task-text"><span class="lbl">지금 할 일</span><b>동작 제작이 실패했습니다. 이유를 보고 다시 요청하세요</b><span class="sub">시트를 프레임으로 나누지 못했습니다: 3–4번 그림이 프레임 경계에 걸쳐 있습니다.</span></div>${badge('failed')}<button class="btn primary" data-act="anim-retry">다시 요청</button></div>
        <div class="chk-list"><div class="chk bad"><span class="no-mark">!</span><div class="chk-body">프레임 나누기<span class="sub">한 프레임 폭(${motionOf(r, '기준그림').frameWidth}px)을 넘는 그림이 있습니다. 그림 자체의 문제이므로 다시 그려야 합니다.</span></div></div>
        <div class="chk"><span class="ok-mark">✓</span><div class="chk-body">PNG 시트 파일</div></div></div>${summary}`;
    }
    if (a.st === 'done') {
      return `${head}${orderStrip(2)}<div class="task"><div class="task-text"><span class="lbl">완료</span><b>${esc(a.name)} 동작으로 등록했습니다</b><span class="sub">기존 동작은 그대로입니다.</span></div><button class="btn ghost" data-act="motion-open" data-m="${esc(a.name)}">등록된 동작 보기</button></div>${summary}`;
    }
    // review
    const res = a.result;
    if (!res) {
      return `${head}${orderStrip(2)}<div class="pane"><div class="pane-body tall"><div class="pane-empty-box"><b>시안 범위 밖</b><span class="sub">이 캐릭터의 결과 시트는 시안에 없습니다. 재생 검토 흐름은 동굴 박쥐나 용암 슬라임으로 확인하세요.</span><button class="btn ghost xs" data-act="open-reg-anim" data-id="bat">동굴 박쥐로 보기</button></div></div></div>`;
    }
    const task = `<div class="task attn"><div class="task-text"><span class="lbl">지금 할 일</span><b>재생하며 핵심 자세·프레임 의도·끝 연결을 확인하고 등록하거나 수정 요청하세요</b><span class="sub">등록하면 새 동작 ${esc(a.name)}이 추가됩니다. 기존 ${esc(res.from)}은 덮어쓰지 않습니다.</span></div><button class="btn ghost" data-act="anim-fix-open">수정 요청</button><button class="btn primary" data-act="anim-register">${esc(a.name)} 동작으로 등록</button></div>
      ${S.fixOpen ? `<div class="box strong"><span class="h-sub">수정할 점</span><textarea class="input" id="fix-text" data-in="fix" data-quiet="1" rows="2" placeholder="예: 3~4프레임에서 날개 끝이 잘립니다.">${esc(S.fixText || '')}</textarea><div class="row"><button class="btn text sm" data-act="anim-fix-close">닫기</button><span class="grow"></span><span class="sub">이전 결과를 보존하고 새 요청(r${a.rev + 1})을 만듭니다</span><button class="btn ghost sm" data-act="anim-fix">수정 요청 만들기</button></div></div>` : ''}`;
    const evidence = `<details class="fold" open><summary>${icon('chev')}에이전트가 확인한 점 · 남은 한계<span class="grp-sum">요약 증거</span></summary><div class="fold-body">
        <span class="sub">에이전트 작업 기록의 요약입니다. 앱의 별도 승인 단계가 아닙니다.</span>
        <div class="chk-list"><div class="chk"><span class="ok-mark">✓</span><div class="chk-body">핵심 자세 검수<span class="sub">${res.poses ? '날개·몸통·실루엣을 Base와 비교했습니다. 오른쪽 비교 칸의 ‘핵심 자세’로 같은 프레임을 볼 수 있습니다.' : '핵심 자세 참조 파일이 없어 Base와만 비교했습니다.'}</span></div></div>
        <div class="chk"><span class="ok-mark">✓</span><div class="chk-body">프레임별 의도·연결<span class="sub">${res.man.frameIntents ? `${res.man.frameIntents.length}프레임 의도와 다음 변화를 기록했습니다` : '의도 기록 없음'}</span></div></div>
        <div class="chk"><span class="ok-mark">✓</span><div class="chk-body">Aseprite 손질<span class="sub">기본 ${a.ms}ms에서 프레임별 시간 ${res.man.durations.join(' · ')}ms로 조절</span></div></div>
        <div class="chk warn"><span class="warn-mark">!</span><div class="chk-body">자동 검사 통과<span class="sub">파일·크기·개수만 봅니다. 그림의 완성도를 보장하는 검사는 아닙니다.</span></div></div></div>
        <span class="sub">시안: 결과 그림은 기존 ${esc(res.from)} 시트를 빌려 보여 줍니다.</span></div></details>${summary}`;
    return playMain(`${esc(r.name)} · ${esc(a.name)}`, `${res.man.frameWidth}×${res.man.frameHeight} · ${res.man.frameCount}프레임 · ${sum(res.man.durations)}ms · ${res.man.loop === false ? '한 번 재생' : '반복'} · 요청 r${a.rev}`, playSpec(),
      { badge: badge('review', '재생 검토'), task: orderStrip(2) + task, mainLabel: '제작 동작', baseLabel: '요청 당시 기준 그림', after: evidence });
  }
  function animRequestText(r, a) {
    return [`# 애니메이션 요청 · ${r.id}/${a.name} (r${a.rev})`, `기준: ${a.src} ${a.srcFrame}번 프레임 · 캔버스 ${motionOf(r, '기준그림').frameWidth}×${motionOf(r, '기준그림').frameHeight} 이어받기`, `동작: ${a.presetLabel}(${a.preset}) · ${a.frames}프레임 · 기본 ${a.ms}ms · ${a.loop ? '반복' : '한 번'} · ${a.dir}`, `설명: ${a.brief}`, a.fixes.length ? `수정할 점: ${a.fixes.join(' / ')}` : '', '제작: PNG 연속 프레임 시트 → Aseprite에서 프레임별 시간 손질. 기존 동작을 덮어쓰지 않습니다.'].filter(Boolean).join('\n');
  }

  /* ── 게임 설정 ── */
  function settingsHtml() {
    const g = S.games[S.game];
    const row = (label, ctl) => `<div class="set-row"><span class="lbl">${label}</span><div class="set-ctl">${ctl}</div></div>`;
    const pal = g.palState === 'ok' ? `<div class="swatches">${GAME_PAL.map((c) => `<i class="sw lg" style="background:${c}" title="${c}"></i>`).join('')}</div><span class="cap">${GAME_PAL.length}색 · 이 목록에 없는 색은 에셋 검사에서 ‘기준 밖’으로 표시합니다. 견본은 예시 팔레트입니다.</span>`
      : g.palState === 'error' ? '<span class="err-text">팔레트를 읽지 못했습니다. 파일 경로와 내용을 확인해 주세요.</span>' : '<span class="cap">기준 팔레트가 지정되지 않았습니다. 지정하지 않아도 에셋은 만들 수 있고, 팔레트 비교만 건너뜁니다.</span>';
    return `<div class="modal-back" data-act="settings-back"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="set-title">
      <header class="modal-head"><h2 id="set-title">게임 설정</h2><span class="saved-dot">${S.savedAt ? `${icon('check', 14)} 저장됨` : ''}</span><button class="icon-btn" data-act="close-settings" aria-label="닫기">${icon('close')}</button></header>
      <div class="modal-body">
        ${S.welcome ? `<div class="welcome"><b>${esc(g.name)}</b>을 추가했습니다. <span class="mono">project.godot</span>를 찾았고 캐릭터 2개, 제작 작업 6개를 읽었습니다. 나머지 설정은 비워 두고 나중에 정해도 됩니다.</div>` : ''}
        <p class="sub">프레임 크기와 개수는 에셋마다 따로 관리합니다. 게임 전체에 같은 크기를 적용하지 않습니다.</p>
        ${row('게임 폴더', `<div class="row"><input class="input mono" value="${esc(g.path)}" readonly><button class="btn ghost sm" data-act="pick-file">폴더 고르기</button></div><span class="cap">project.godot가 있는 폴더</span>`)}
        ${row('Godot 실행 파일', `<div class="row"><input class="input mono" id="g-godot" data-in="g" data-f="godot" value="${esc(g.godot)}"><button class="btn ghost sm" data-act="pick-file">파일 고르기</button></div><span class="cap">C# 게임이면 .NET판을 고릅니다.</span>`)}
        ${row('Gym 애드온 버전', `<span>${g.addon ? `<span class="mono">${esc(g.addon)}</span>` : '<span class="badge notyet">설치 안 됨</span>'}</span><span class="cap">게임마다 복사본이 있습니다. 갱신 버튼은 다음 버전에 넣습니다.</span>`)}
        ${row('캐릭터 폴더', `<input class="input mono" id="g-char" data-in="g" data-f="charDir" value="${esc(g.charDir)}"><span class="cap"><span class="mono">&lt;캐릭터&gt;/&lt;동작&gt;.png</span> · 프레임을 가로로 이어 붙인 PNG입니다.</span>`)}
        ${row('기본 FPS', `<input class="input" id="g-fps" data-in="g" data-f="fps" data-num="1" type="number" min="1" max="60" value="${g.fps}" style="width:88px"><span class="cap">프레임별 시간이 없는 동작에만 씁니다.</span>`)}
        ${row('게임 기준 팔레트', `<div class="row"><input class="input mono" id="g-pal" data-in="g" data-f="pal" value="${esc(g.pal)}" placeholder="art/palette.gpl"></div><span class="cap">게임 폴더 기준 .gpl 파일 경로입니다.</span>${pal}`)}
      </div>
      <footer class="modal-foot">입력하면 바로 저장합니다.<span class="grow"></span>${S.welcome ? '<button class="btn primary sm" data-act="close-settings">나중에 하고 에셋 보기</button>' : '<button class="btn ghost sm" data-act="close-settings">닫기</button>'}</footer></section></div>`;
  }

  /* ───────────── Gym 임베드 ───────────── */
  let gymFrame = null; let gymReady = false; const gymQueue = [];
  function ensureGym() {
    if (gymFrame) return;
    gymFrame = document.createElement('iframe');
    gymFrame.className = 'gym-frame'; gymFrame.title = 'Gym (승인된 Gym 시안)'; gymFrame.src = GYM_SRC;
    gymFrame.addEventListener('load', onGymLoad);
    $('#gym-host').appendChild(gymFrame);
  }
  function gymDoc() { try { const d = gymFrame && gymFrame.contentDocument; return d && d.body && d.body.children.length ? d : null; } catch (e) { return null; } }
  function onGymLoad() {
    const d = gymDoc();
    if (!d) { S.gymXo = true; queueRender(); return; }
    const st = d.createElement('style');
    st.textContent = '.review,.topbar{display:none!important}.grid{min-height:100vh!important}';
    d.head.appendChild(st);
    d.addEventListener('click', (e) => {
      const t = e.target; if (!t || !t.closest) return;
      const oa = t.closest('[data-act="open-asset"]');
      if (oa) { e.preventDefault(); e.stopImmediatePropagation(); fromGym(oa.dataset.asset, oa.dataset.motion, d); return; }
      const tab = t.closest('[data-act="tab"][data-tab="assets"]');
      if (tab) { e.preventDefault(); e.stopImmediatePropagation(); S.view = 'library'; render(); return; }
      const rv = t.closest('[data-act="review"]');
      if (rv && rv.dataset.k !== S.gymState) { S.gymState = rv.dataset.k; setTimeout(() => { if (S.view === 'gym') $('#review').innerHTML = reviewHtml(); }, 0); }
      if (t.closest('[data-act="switch-game"]')) setTimeout(() => { const sel = d.getElementById('game-select'); if (sel && sel.value !== S.game) { S.game = sel.value; render(); } }, 0);
    }, true);
    gymReady = true;
    pushGame(d);
    while (gymQueue.length) gymQueue.shift()(d);
  }
  function gymDo(fn) { const d = gymReady ? gymDoc() : null; if (d) fn(d); else gymQueue.push(fn); }
  function pushGame(d) {
    const sel = d.getElementById('game-select');
    if (sel && sel.value !== S.game) { sel.value = S.game; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  }
  function gymState(k) {
    S.gymState = k;
    gymDo((d) => { pushGame(d); const b = d.querySelector(`[data-act="review"][data-k="${k}"]`); if (b) b.click(); });
  }
  function gymScenario(id) {
    gymDo((d) => {
      if (S.game !== 'sprite-lab') { S.game = 'sprite-lab'; pushGame(d); }
      if (!d.querySelector(`[data-act="scenario"][data-id="${id}"]`)) { const b = d.querySelector('[data-act="review"][data-k="normal"]'); if (b) b.click(); S.gymState = 'normal'; }
      const row = d.querySelector(`[data-act="scenario"][data-id="${id}"]`); if (row) row.click();
    });
  }
  function fromGym(asset, motion, d) {
    const r = reg(asset); if (!r) return;
    const ro = d.getElementById('readout'); const mm = /애니\s*(\d+)/.exec(ro ? ro.textContent : '');
    const title = d.querySelector('.g-title');
    S.returnGym = { name: title ? title.textContent.trim() : 'Gym 상황' }; S.returnAsset = null;
    openAsset(r.id, motionIds(r).includes(motion) ? motion : '기준그림', mm ? Number(mm[1]) - 1 : 0);
  }
  function gymCtxHtml() {
    return `${S.returnAsset ? `<button class="return" data-act="back-asset">${icon('back')}에셋으로 돌아가기<span class="return-name">${esc(S.returnAsset.label)}</span></button><span class="sep"></span>` : ''}
      <span>Gym 상황에 쓰인 등록 에셋</span>${REGS.filter((r) => r.gym.length).map((r) => `<button class="btn ghost xs" data-act="open-reg" data-id="${r.id}">${esc(r.name)}</button>`).join('')}
      <span class="sep"></span><span>제목 아래 에셋 이름을 누르면 같은 애니 프레임으로 에셋 상세가 열립니다</span>
      <span class="grow"></span><span class="ex">연출 값은 아직 게임에 적용되지 않음</span><span class="ex">실제 Sprite Lab: Gym 미연결</span>
      ${S.gymXo ? '<span class="sub">로컬 파일로 열어 Gym 시안의 자체 상단 바가 함께 보입니다. 로컬 서버로 여세요.</span>' : ''}`;
  }

  /* ───────────── 재생 ───────────── */
  function playSpec() {
    if (!S.project || S.game !== 'sprite-lab') return null;
    if (S.view === 'asset') {
      const r = reg(S.regId); if (!r) return null; const m = motionOf(r, S.motion); const key = sheetOf(r, S.motion);
      if (!m || !key || (m.frameCount || 1) < 2) return null;
      const poses = r.added[S.motion] ? r.added[S.motion].poses : r.poses[S.motion];
      return { key, fw: m.frameWidth, fh: m.frameHeight, n: m.frameCount, durations: m.durations, loop: m.loop !== false, intents: m.frameIntents || null, poses: poses || null, keyPoses: m.keyPoses || null, base: r.base };
    }
    if (S.view === 'anim') {
      const r = reg(S.regId); const a = curAnim(); if (!r || !a || a.st !== 'review' || !a.result) return null;
      const m = a.result.man;
      return { key: a.result.key, fw: m.frameWidth, fh: m.frameHeight, n: m.frameCount, durations: m.durations, loop: m.loop !== false, intents: m.frameIntents || null, poses: a.result.poses || null, keyPoses: m.keyPoses || null, base: r.base };
    }
    return null;
  }
  function resetPlay(sp, frame = 0) {
    P.t = sp ? sum(sp.durations.slice(0, frame)) : 0; P.playing = !!sp && frame === 0; P.loop = sp ? sp.loop : true;
    if (sp) P.cmp = sp.poses ? 'pose' : 'base';
  }
  const frameAt = (sp, t) => { let acc = 0; for (let f = 0; f < sp.n; f++) { acc += sp.durations[f]; if (t < acc) return f; } return sp.n - 1; };
  let lastKey = '';
  function updatePlayback(force) {
    const sp = playSpec(); if (!sp) return;
    const f = frameAt(sp, P.t); const total = sum(sp.durations);
    const ro = $('#pb-readout');
    if (ro) ro.innerHTML = `<b>프레임 ${f + 1}</b><span class="muted">/ ${sp.n}</span><span>${sp.durations[f]}ms</span><span class="muted">${Math.round(P.t)} / ${total}ms</span>`;
    const pb = $('#pb-play'); if (pb) { pb.innerHTML = icon(P.playing ? 'pause' : 'play'); pb.setAttribute('aria-label', P.playing ? '일시정지' : '재생'); }
    const key = `${S.view}|${sp.key}|${f}|${P.zoom}|${P.cmp}`;
    if (!force && key === lastKey) return;
    const cm = $('#cv-main'); if (!cm) return;
    lastKey = key;
    const cc = $('#cv-cmp');
    cm.width = 1; cm.height = 1; if (cc) { cc.width = 1; cc.height = 1; }
    let k = 1;
    if (P.zoom !== 'actual') { k = fitK(cm.closest('[data-fit]'), sp.fw, sp.fh, 28, 8); if (cc) k = Math.min(k, fitK(cc.closest('[data-fit]'), sp.fw, sp.fh, 28, 8)); }
    blit(cm, sheetSrc(sp.key), f * sp.fw, 0, sp.fw, sp.fh, { k });
    if (cc) {
      if (P.cmp === 'pose' && sp.poses) {
        const pi = POSES[sp.poses]; const im = img(pi.src);
        if (isReady(im)) {
          const rows = Math.ceil(sp.n / pi.cols); const cw = im.naturalWidth / pi.cols; const ch = im.naturalHeight / rows;
          const idx = sp.keyPoses ? Math.max(0, sp.keyPoses.frames.indexOf(f + 1)) : f;
          const kk = (sp.fh * k) / ch;
          cc.width = Math.round(cw * kk); cc.height = Math.round(ch * kk);
          const x = cc.getContext('2d'); x.imageSmoothingEnabled = false; x.clearRect(0, 0, cc.width, cc.height);
          x.drawImage(im, (idx % pi.cols) * cw, Math.floor(idx / pi.cols) * ch, cw, ch, 0, 0, cc.width, cc.height);
        }
      } else {
        const b = SHEETS[sp.base]; blit(cc, sheetSrc(sp.base), 0, 0, b.fw, b.fh, { k });
      }
    }
    const km = $('#k-main'); if (km) km.textContent = `×${k}${P.zoom === 'actual' ? ' · 실제 크기' : ''}`;
    const fl = $('#pb-fl'); if (fl) fl.textContent = `${f + 1}/${sp.n}`;
    const n = $('#in-n'); if (n) n.textContent = String(f + 1);
    const now = $('#in-now'), nx = $('#in-next');
    if (now && nx) {
      if (sp.intents) { now.innerHTML = `<b>${esc(sp.intents[f].intent)}</b>`; nx.textContent = sp.intents[f].next; }
      else { now.textContent = '이 동작에는 프레임 의도가 기록되지 않았습니다'; nx.innerHTML = '애니메이션 수정 요청에서 의도 정리를 함께 요청할 수 있습니다'; }
    }
    $$('.a-frame[data-f]').forEach((b) => b.setAttribute('aria-current', String(Number(b.dataset.f) === f)));
    $$('.tbar span[data-f]').forEach((s) => s.classList.toggle('cur', Number(s.dataset.f) === f));
  }
  let lastTs = 0;
  function tick(ts) {
    const dt = lastTs ? Math.min(100, ts - lastTs) : 0; lastTs = ts;
    if (P.playing) {
      const sp = playSpec();
      if (sp) {
        const total = sum(sp.durations); P.t += dt * P.speed;
        if (P.t >= total) { if (P.loop) P.t %= total; else { P.t = total - 0.01; P.playing = false; } }
        updatePlayback(false);
      }
    }
    requestAnimationFrame(tick);
  }
  function stepFrame(d) {
    const sp = playSpec(); if (!sp) return;
    P.playing = false; const f = (frameAt(sp, P.t) + d + sp.n) % sp.n; P.t = sum(sp.durations.slice(0, f)); updatePlayback(true);
  }

  /* ───────────── 동작 ───────────── */
  function go(view, extra = {}) { Object.assign(S, { view, peek: null, redo: false, renaming: false, deleting: false, fixOpen: false, copied: '' }, extra); render(); window.scrollTo(0, 0); }
  function openJob(id) { go('job', { jobId: id, part: null }); }
  function openAsset(id, motion, frame = 0) {
    const r = reg(id); S.regId = id; S.view = 'asset';
    S.motion = motion || (motionIds(r).find((m) => sheetOf(r, m) && (motionOf(r, m).frameCount || 1) > 1) || '기준그림');
    S.vdraft = { v: null, memo: '' };
    resetPlay(playSpec(), frame);
    go('asset');
  }
  function setMotion(m) { S.motion = m; S.vdraft = { v: null, memo: '' }; resetPlay(playSpec()); render(); }
  function setPath(o, path, v) { const ks = path.split('.'); let t = o; while (ks.length > 1) t = t[ks.shift()]; t[ks[0]] = v; }
  const parseV = (v) => (v === 'true' ? true : v === 'false' ? false : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
  function advanceJob(j) {
    const K = kindOf(j);
    if (j.st === 'before_run' || j.st === 'agent_turn' || j.st === 'stale') { j.st = 'running'; j.updated = '방금'; j.log.push({ t: '방금', x: `${K.stages[j.si][1]} 작업 시작` }); }
    else if (j.st === 'running') { j.st = 'review'; j.updated = '방금'; j.log.push({ t: '방금', x: `${K.stages[j.si][1]} 결과 도착` }); toast(`${esc(j.name)}: ${K.stages[j.si][1]} 결과가 도착했습니다 · 내 확인 차례`); }
    S.peek = null; render();
  }
  function confirmStage(j) {
    const K = kindOf(j); const sid = K.stages[j.si][0];
    if (sid === 'design') { j.picked = S.pick[j.id]; j.waitKind = 'pick'; } else j.waitKind = 'confirm';
    j.log.push({ t: '방금', x: sid === 'design' ? `후보 ${j.picked + 1} 확정` : `${K.stages[j.si][1]} 확정` });
    j.si += 1; S.peek = null; S.redo = false;
    if (K.stages[j.si][0] === 'complete') { j.st = 'done'; toast(`${esc(j.name)} 완성 · ${j.kind === 'character' ? '등록할 수 있습니다' : '파일을 확인하세요'}`); }
    else { j.st = 'agent_turn'; toast('저장했습니다. 에이전트에게 이어서 하라고 전달하세요.'); }
    render();
  }
  function registerJob(j) {
    const px = pixelArt(j); if (!px) { toast('그림을 아직 읽는 중입니다'); return; }
    const key = `${j.id}Base`; SHEETS[key] = { canvas: px, fw: px.width, fh: px.height, file: `art/characters/${j.id}/기준그림.png` };
    MAN[j.id] = { displayName: j.name, motions: { '기준그림': { frameWidth: px.width, frameHeight: px.height, frameCount: 1 } } }; MAN_FROM[j.id] = '등록 기록';
    REGS.push({ id: j.id, name: j.name, man: j.id, base: key, sheets: { '기준그림': key }, poses: {}, added: {}, anims: [], palette: {}, gym: [] });
    j.registered = true; j.log.push({ t: '방금', x: '등록' });
    toast(`${esc(j.name)}을 등록했습니다. 이제 애니메이션을 만들 수 있습니다.`);
    openAsset(j.id, '기준그림');
  }
  async function copy(k) {
    const text = HO[k] || '';
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { ok = false; }
    S.copied = k;
    toast(ok ? '복사했습니다. 에이전트에 붙여 넣으세요. (시안: 실행은 상단 시안 바로 흉내 냅니다)' : '클립보드에 쓰지 못했습니다. 위 글을 직접 선택해 복사하세요.');
    render();
  }
  function createAnim(r) {
    const f = S.animForm; const p = PRESETS.find((x) => x.id === f.preset);
    const a = { id: `anim${S.newSeq++}`, name: f.name, preset: f.preset, presetLabel: p.label, frames: clamp(f.frames, 2, 16), ms: f.ms, loop: f.loop, dir: f.dir, brief: f.brief, src: f.src, srcFrame: f.srcFrame, st: 'before_run', rev: 1, fixes: [], waitKind: null, result: null };
    r.anims.push(a); S.animSel = a.id; S.animForm = null;
    toast('요청을 만들었습니다. 아직 실행되지 않았습니다 — Codex 또는 Claude Code에 전달하세요.');
    render();
  }
  function advanceAnim(r, a) {
    if (['before_run', 'agent_turn', 'stale'].includes(a.st)) a.st = 'running';
    else if (a.st === 'running') { a.st = 'review'; a.result = animResult(r, a); resetPlay(playSpec()); toast(`${esc(a.name)} 결과가 도착했습니다 · 재생 검토`); }
    render();
  }
  function applyReview(k) {
    if (k === 'start-empty' || k === 'start-error') { S.project = false; S.startErr = k === 'start-error'; S.settings = false; render(); return; }
    if (k === 'no-project') { S.project = false; S.startErr = false; render(); return; }
    if (k.startsWith('set-')) { const g = S.games[S.game]; S.welcome = k === 'set-welcome'; g.palState = k === 'set-pal-none' ? 'none' : k === 'set-pal-err' ? 'error' : 'ok'; if (k === 'set-pal-none') g.pal = ''; else if (!g.pal) g.pal = 'art/palette.gpl'; render(); return; }
    if (k.startsWith('gym-')) { gymState(k.slice(4)); render(); return; }
    if (k.startsWith('lib-')) { Object.assign(S.lib, { q: k === 'lib-search' ? 'dragon' : '', kind: 'all', state: 'all', none: k === 'lib-none' }); render(); return; }
    if (k.startsWith('draft-')) {
      const j = job(S.jobId);
      if (k !== 'draft-kind' && !NAME_RE.test(j.id)) { j.id = `${j.kind}_${S.newSeq++}`; j.name = j.name || j.id; j.listed = true; }
      j.step = k.slice(6); j.maxStep = Math.max(j.maxStep, STEPS.indexOf(j.step)); if (j.step !== 'kind') j.kindChosen = true; render(); return; }
    if (k.startsWith('st-')) {
      const j = job(S.jobId); const K = kindOf(j); const st = k.slice(3); const last = K.stages.length - 1;
      if (st === 'done') { j.si = last; j.st = 'done'; if (j.picked == null) j.picked = 0; }
      else { if (j.si === last) j.si = last - 1; j.st = st; if (j.si > 0 && j.picked == null) j.picked = 0; }
      if (st === 'failed' && !j.fail) j.fail = '결과 그림의 크기가 요청과 다릅니다. 그림을 다시 만들어야 합니다.';
      if (st === 'agent_turn' && !j.waitKind) j.waitKind = j.si > 0 ? 'confirm' : null;
      S.peek = null; render(); return;
    }
    if (k.startsWith('as-')) { const [, id, m] = k.split('-'); openAsset(id, m || 'attack'); return; }
    if (k.startsWith('an-')) {
      const r = reg(S.regId) || reg('bat'); S.regId = r.id; const st = k.slice(3);
      if (st === 'form') { S.animSel = null; render(); return; }
      let a = curAnim();
      if (!a) { S.animForm = { reg: r.id, ...defaultForm(r, 'walk') }; createAnim(r); a = curAnim(); }
      a.st = st; a.result = st === 'review' ? animResult(r, a) : a.result; if (st === 'review') resetPlay(playSpec());
      render(); return;
    }
  }
  function gotoScreen(v) {
    S.settings = false;
    if (v === 'start') { S.project = false; S.startErr = false; render(); return; }
    S.project = true; if (S.game !== 'sprite-lab') S.game = 'sprite-lab';
    if (v === 'library') return go('library');
    if (v === 'new') return newAsset();
    if (v === 'gym') return go('gym');
    if (v === 'settings') { S.settings = true; S.welcome = false; render(); return; }
    const [t, id] = v.split(':');
    if (t === 'job') return openJob(id);
    if (t === 'asset') return openAsset(id);
    if (t === 'anim') { S.regId = id; S.animSel = null; return go('anim'); }
  }
  function newAsset() {
    for (let i = JOBS.length - 1; i >= 0; i--) if (!JOBS[i].listed) JOBS.splice(i, 1); // 저장 전에 떠난 빈 초안 정리
    const j = newJob({ key: `draft${S.newSeq++}`, id: '', name: '', kind: 'character', listed: false, step: 'kind', maxStep: 0, kindChosen: false });
    JOBS.push(j); openJob(j.key);
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
    const d = el.dataset; const j = job(S.jobId); const r = reg(S.regId);
    if (d.act === 'settings-back' && e.target !== el) return;
    switch (d.act) {
      case 'rv': applyReview(d.k); break;
      case 'sim': { if (S.view === 'job' && j) advanceJob(j); else if (S.view === 'anim' && curAnim()) advanceAnim(r, curAnim()); break; }
      case 'nav': S.settings = false; if (d.v === 'library') S.returnGym = null; go(d.v); break;
      case 'godot': toast('시안: 실제 앱은 Godot 에디터로 이 게임 폴더를 엽니다.'); break;
      case 'settings': S.settings = true; S.welcome = false; S.savedAt = 0; render(); break;
      case 'settings-back': case 'close-settings': S.settings = false; S.welcome = false; render(); break;
      case 'pick-file': toast('시안: 실제 앱은 파일 대화상자를 엽니다.'); break;
      case 'add-folder': S.project = true; S.startErr = false; S.view = 'library'; S.settings = true; S.welcome = true; render(); break;
      case 'game-to': S.game = d.id; gymDo(pushGame); render(); break;
      case 'lib-mode': S.lib.mode = d.v; render(); break;
      case 'lib-clear': Object.assign(S.lib, { q: '', kind: 'all', state: 'all' }); render(); break;
      case 'lib-review': S.lib.state = 'review'; render(); break;
      case 'new-asset': newAsset(); break;
      case 'open-job': openJob(d.id); break;
      case 'open-reg': S.returnGym = S.view === 'gym' ? { name: '상황 목록' } : null; S.returnAsset = null; openAsset(d.id); break;
      case 'open-reg-anim': S.regId = d.id; S.animSel = null; go('anim'); break;
      case 'back-lib': S.returnGym = null; go('library'); break;
      case 'view': S.games[S.game].view = d.v; render(); break;
      case 'kind': if (j) { if (j.kind !== d.k) { j.kind = d.k; j.setup = defaultSetup(d.k); } j.kindChosen = true; render(); } break;
      case 'step': if (j) { j.step = d.s; render(); } break;
      case 'next': {
        if (!j) break; const idx = STEPS.indexOf(j.step);
        if (j.step === 'setup') { j.idTouched = true; if (nameProblem(j)) { render(); break; } if (!j.name) j.name = j.id; j.listed = true; }
        j.step = STEPS[idx + 1]; j.maxStep = Math.max(j.maxStep, idx + 1); render(); window.scrollTo(0, 0); break;
      }
      case 'tpl': { const t = TPLS.find((x) => x.id === d.t); Object.assign(j.setup, { template: t.id, head: t.head, arm: t.arm, leg: t.leg, shoulder: t.shoulder }); render(); break; }
      case 'opt': setPath(j, d.path, parseV(d.v)); render(); break;
      case 'map-use': { const list = j.setup[d.k]; const i = list.indexOf(d.v); if (i >= 0) list.splice(i, 1); else list.push(d.v); render(); break; }
      case 'family': j.crit.family = d.f; if (styleOf(j.crit.style) && styleOf(j.crit.style).f !== d.f) j.crit.style = STYLES.find((s) => s.f === d.f).id; render(); break;
      case 'style': j.crit.style = d.s || null; render(); break;
      case 'pal-del': j.crit.pal.splice(Number(d.i), 1); render(); break;
      case 'pal-add': if (!j.crit.pal.includes(d.h)) j.crit.pal.push(d.h); render(); break;
      case 'pal-game': j.crit.pal = [...GAME_PAL]; render(); break;
      case 'pal-clear': j.crit.pal = []; render(); break;
      case 'save-request': {
        j.sent = true; j.step = 'progress'; j.si = 0; j.st = 'before_run'; j.updated = '방금'; j.listed = true;
        j.log.push({ t: '방금', x: '요청 저장' }); S.peek = null;
        toast('요청을 저장했습니다. 아직 실행되지 않았습니다 — Codex 또는 Claude Code에 전달하세요.'); render(); window.scrollTo(0, 0); break;
      }
      case 'copy': copy(d.k); break;
      case 'peek': S.peek = Number(d.i) === j.si ? null : Number(d.i); S.redo = false; render(); break;
      case 'pick': S.pick[j.id] = Number(d.i); render(); break;
      case 'confirm': confirmStage(j); break;
      case 'redo-open': S.redo = true; render(); setTimeout(() => { const t = $('#redo-text'); if (t) t.focus(); }, 0); break;
      case 'redo-cancel': S.redo = false; render(); break;
      case 'redo-save': { const why = ($('#redo-text') || {}).value || ''; j.st = 'agent_turn'; j.waitKind = 'redo'; j.log.push({ t: '방금', x: `다시 요청${why ? `: ${why}` : ''}` }); S.redo = false; S.redoText = ''; toast('다시 요청을 저장했습니다. 에이전트에게 이어서 하라고 전달하세요.'); render(); break; }
      case 'retry': j.st = 'agent_turn'; j.waitKind = 'redo'; j.fail = null; j.log.push({ t: '방금', x: '여기서 다시 요청' }); toast('다시 요청을 저장했습니다. 에이전트에게 이어서 하라고 전달하세요.'); render(); break;
      case 'register': registerJob(j); break;
      case 'aseprite': toast('시안: 실제 앱은 Aseprite 작업 파일을 엽니다. 작업 파일이 없으면 PNG를 엽니다.'); break;
      case 'files': toast('시안: 실제 앱은 Finder에서 파일 위치를 엽니다.'); break;
      case 'rename': S.renaming = !S.renaming; S.deleting = false; render(); break;
      case 'rename-cancel': S.renaming = false; render(); break;
      case 'rename-save': { const v = ($('#rename-text') || {}).value || ''; if (v.trim()) { j.name = v.trim(); toast(`표시 이름을 ${esc(j.name)}(으)로 바꿨습니다. 폴더 이름 ${j.id}는 그대로입니다.`); } S.renaming = false; render(); break; }
      case 'delete': S.deleting = true; S.renaming = false; render(); break;
      case 'delete-no': S.deleting = false; render(); break;
      case 'delete-yes': { const i = JOBS.indexOf(j); JOBS.splice(i, 1); toast(`${esc(j.name)} 제작 작업을 삭제했습니다 (시안: 메모리에서만).`); go('library'); break; }
      case 'mzoom': S.mzoom = d.v; render(); break;
      case 'part': S.part = S.part === d.p ? null : d.p; render(); break;
      case 'seams': S.seams = el.checked; render(); break;
      case 'motion': setMotion(d.m); break;
      case 'motion-open': S.returnGym = null; openAsset(S.regId, d.m); break;
      case 'pb-play': { const sp = playSpec(); if (!sp) break; if (!P.playing && P.t >= sum(sp.durations) - 1) P.t = 0; P.playing = !P.playing; updatePlayback(true); break; }
      case 'pb-step': stepFrame(Number(d.d)); break;
      case 'pb-restart': P.t = 0; P.playing = false; updatePlayback(true); break;
      case 'pb-loop': P.loop = el.checked; break;
      case 'speed': P.speed = Number(d.v); $$('[data-act="speed"]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.v) === P.speed))); break;
      case 'zoom': P.zoom = d.v; render(); break;
      case 'cmp': P.cmp = d.v; render(); break;
      case 'frame': { const sp = playSpec(); P.playing = false; P.t = sum(sp.durations.slice(0, Number(d.f))); updatePlayback(true); break; }
      case 'tbar': { const sp = playSpec(); if (!sp) break; const rect = el.getBoundingClientRect(); P.playing = false; P.t = clamp((e.clientX - rect.left) / rect.width, 0, 0.9999) * sum(sp.durations); updatePlayback(true); break; }
      case 'verdict': S.vdraft.v = d.v; render(); break;
      case 'verdict-save': {
        const k = `${r.id}/${S.motion}`; const list = S.verdicts[k] || (S.verdicts[k] = []);
        list.forEach((x) => { x.fresh = false; });
        list.unshift({ v: S.vdraft.v, memo: S.vdraft.memo.trim(), at: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }), fresh: true });
        S.vdraft = { v: null, memo: '' }; toast(`판단을 저장했습니다 · ${esc(S.motion)} (시안: 메모리에만)`); render(); break;
      }
      case 'gym-open': { const g = r.gym.find((x) => x.id === d.id); S.returnAsset = { id: r.id, motion: S.motion, label: `${r.name} ${S.motion}` }; S.returnGym = null; go('gym'); gymScenario(g.id); break; }
      case 'back-gym': S.returnGym = null; go('gym'); break;
      case 'back-asset': { const ra = S.returnAsset; S.returnAsset = null; openAsset(ra.id, ra.motion); break; }
      case 'goto-anim': S.animSel = null; S.animForm = null; go('anim'); break;
      case 'back-asset-detail': openAsset(S.regId, S.motion); break;
      case 'anim-new': S.animSel = null; render(); break;
      case 'anim-open': S.animSel = d.id; S.fixOpen = false; go('anim'); resetPlay(playSpec()); render(); break;
      case 'anim-create': createAnim(r); break;
      case 'af-loop': S.animForm.loop = el.checked; render(); break;
      case 'anim-register': {
        const a = curAnim(); const res = a.result;
        r.added[a.name] = { ...res.man, sheet: res.key, poses: res.poses || null };
        a.st = 'done'; toast(`새 동작 ${esc(a.name)}을 등록했습니다. 기존 ${esc(res.from)}은 그대로입니다.`);
        S.returnGym = null; openAsset(r.id, a.name); break;
      }
      case 'anim-fix-open': S.fixOpen = true; render(); setTimeout(() => { const t = $('#fix-text'); if (t) t.focus(); }, 0); break;
      case 'anim-fix-close': S.fixOpen = false; render(); break;
      case 'anim-fix': { const a = curAnim(); const v = (($('#fix-text') || {}).value || '').trim(); a.fixes.push(v || '(이유 없음)'); a.rev += 1; a.st = 'agent_turn'; a.waitKind = 'fix'; S.fixOpen = false; S.fixText = ''; toast(`수정 요청 r${a.rev}을 만들었습니다. 이전 결과는 보존됩니다.`); render(); break; }
      case 'anim-retry': { const a = curAnim(); a.rev += 1; a.st = 'agent_turn'; a.waitKind = 'fix'; render(); break; }
      default: break;
    }
  });
  function onField(e) {
    const el = e.target; const k = el.dataset.in; if (!k) return;
    const quiet = el.dataset.quiet === '1'; const isChange = e.type === 'change';
    let v = el.value;
    if (el.dataset.num) { if (v === '' || !Number.isFinite(Number(v))) return; v = Number(v); if (isChange && el.min !== '') v = clamp(v, Number(el.min), Number(el.max)); }
    switch (k) {
      case 'screen': if (isChange && v) gotoScreen(v); return;
      case 'game': if (!isChange) return; if (v === '__add') { el.value = S.game; toast('시안: 실제 앱은 폴더 대화상자를 열어 project.godot가 있는 폴더를 고릅니다.'); return; } S.game = v; S.returnGym = null; S.returnAsset = null; gymDo(pushGame); render(); return;
      case 'lib-q': S.lib.q = v; break;
      case 'lib-kind': S.lib.kind = v; break;
      case 'lib-state': S.lib.state = v; break;
      case 'tile': S.games[S.game].tile = v; if (!isChange) return; break;
      case 'job-id': { const j = job(S.jobId); j.id = v.trim(); j.idTouched = true; break; }
      case 'j': {
        const j = job(S.jobId); setPath(j, el.dataset.path, v);
        if (quiet) return;
        if (!isChange && el.type === 'number') return;
        if (!isChange && el.type === 'range') {
          const lab = el.parentElement.querySelector('.v'); if (lab) lab.textContent = el.dataset.path === 'setup.head' ? `${v}등신` : `×${Number(v).toFixed(2)}`;
          const st = $('#stick'); if (st) st.innerHTML = stickSvg(j.setup);
          return;
        }
        break;
      }
      case 'redo': S.redoText = v; return;
      case 'fix': S.fixText = v; return;
      case 'vmemo': S.vdraft.memo = v; return;
      case 'af': {
        const f = S.animForm; const r = reg(S.regId);
        if (el.dataset.f === 'preset') { Object.assign(f, defaultForm(r, v), { src: f.src, srcFrame: f.srcFrame }); }
        else f[el.dataset.f] = v;
        if (el.dataset.f === 'src') f.srcFrame = 1;
        if (quiet) return; if (!isChange && el.type === 'number') return; break;
      }
      case 'g': S.games[S.game][el.dataset.f] = v; S.savedAt = Date.now(); if (el.dataset.f === 'pal') S.games[S.game].palState = v ? 'ok' : 'none'; if (!isChange) { const s = $('.saved-dot'); if (s) s.innerHTML = `${icon('check', 14)} 저장됨`; return; } break;
      default: return;
    }
    render();
  }
  document.addEventListener('input', onField);
  document.addEventListener('change', onField);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.settings) { S.settings = false; S.welcome = false; render(); return; }
    const t = e.target; if (t && t.closest && (t.closest('input, textarea, select') || t.isContentEditable)) return;
    if (!playSpec()) return;
    if (e.key === ' ' && !(t && t.closest('button'))) { e.preventDefault(); P.playing = !P.playing; updatePlayback(true); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
  });
  let resizeRaf = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => { paintAll(); if (playSpec()) updatePlayback(true); }); });

  /* ───────────── 시작 ───────────── */
  Object.values(SHEETS).forEach((s) => s.src && img(s.src));
  Object.values(POSES).forEach((p) => img(p.src));
  STYLES.forEach((s) => img(STY + s.id + '.png'));
  render();
  requestAnimationFrame(tick);
})();
