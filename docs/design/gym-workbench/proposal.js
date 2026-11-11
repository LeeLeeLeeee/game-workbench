'use strict';
/*
 * Workbench Gym 디자인 시안.
 * 게임 런타임과 연결되지 않은 시뮬레이션이다. 판정·시드·실행 기록은 설명용 예시 값이다.
 * 실제 스프라이트(assets/*.png)와 manifest(bat.json, slime.json)의 프레임 크기·시간을 사용한다.
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const DPR = () => Math.max(1, Math.round(window.devicePixelRatio || 1));
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  const gameFrame = (ms) => Math.floor((ms * 60) / 1000);
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);

  /* ───────────── 에셋 (실제 파일 · manifest 값) ───────────── */
  const SHEETS = {
    batAttack: { src: 'assets/bat-attack.png', fw: 92, fh: 72, durations: [110, 150, 70, 55, 130, 100, 110, 200], loop: false },
    batWalk: { src: 'assets/bat-walk.png', fw: 92, fh: 72, durations: [110, 70, 60, 80, 90, 100, 80, 90], loop: true },
    batBase: { src: 'assets/bat-base.png', fw: 92, fh: 72, durations: [1000], loop: true },
    slimeAttack: { src: 'assets/slime-attack.png', fw: 72, fh: 64, durations: [100, 180, 60, 50, 150, 90, 120, 200], loop: false },
    slimeBase: { src: 'assets/slime-base.png', fw: 72, fh: 64, durations: [1000], loop: true },
    batPoses: { src: 'assets/bat-walk-poses.png' },
  };
  const IMG = {};

  const BAT_ATTACK = [
    { intent: '날개 든 준비', next: '날개를 뒤로 당기고 머리를 숙임' },
    { intent: '날개 당김·머리 숙임', next: '급강하 시작, 입이 열리기 시작' },
    { intent: '급강하 시작·입 열림', next: '앞·아래로 더 내려가며 입 크게 벌림' },
    { intent: '급강하·입 벌림', next: '가장 멀고 낮은 곳에서 물기' },
    { intent: '가장 낮은 물기 타격', next: '날개를 넓게 펴 제동' },
    { intent: '날개 펴 제동', next: '속도를 줄이며 자세 회복' },
    { intent: '회복', next: '준비 자세로 정리' },
    { intent: '준비 유지', next: '마지막 자세 유지' },
  ];
  const BAT_WALK = [
    { intent: '위로 든 준비', next: '더 넓게 수평으로 펼쳐짐' },
    { intent: '넓게 수평 펼침', next: '강하게 내려치며 몸이 앞으로 기욺' },
    { intent: '강한 내려치기·앞 기움', next: '날개가 가장 낮게 펼쳐짐' },
    { intent: '가장 낮게 펼침', next: '날개를 접기 시작' },
    { intent: '접기 시작', next: '가장 많이 접으며 위로 올림' },
    { intent: '가장 접은 상승', next: '날개가 다시 열리기 시작' },
    { intent: '다시 펼침', next: '높이 든 반쯤 준비 자세로' },
    { intent: '높이 든 반준비', next: '1번 준비 자세로 이어짐(반복)' },
  ];
  // slime.json에는 frameIntents가 없다. 아래 문구는 설계 예시다.
  const SLIME_ATTACK = [
    { intent: '몸을 세운 준비', next: '앞으로 기울며 몸을 낮춤' },
    { intent: '앞으로 기울며 낮춤', next: '몸을 눌러 납작해지기 시작' },
    { intent: '눌러 모으기', next: '앞으로 퍼지며 덮침' },
    { intent: '앞으로 퍼짐', next: '가장 넓게 퍼져 덮치기' },
    { intent: '가장 넓게 덮치기 타격', next: '몸을 다시 모으며 솟음' },
    { intent: '다시 솟음', next: '몸을 세워 회복' },
    { intent: '세우며 회복', next: '준비 자세 유지' },
    { intent: '준비 유지', next: '마지막 자세 유지' },
  ];
  const PHASES = ['준비', '준비', '준비', '준비', '타격', '회복', '회복', '회복'];

  /* ───────────── Gym 상황 (설계 예시) ───────────── */
  const WORLD = { w: 216, h: 120, floor: 102, originX: 24, originY: 8 };
  const BITE_PATH = [[4, 4], [0, 2], [14, 12], [28, 22], [40, 30], [36, 26], [30, 18], [26, 12]];
  const REACH = { key: 'in_reach', label: '닿는 거리 안', type: 'bool', lane: '안', on: '닿는 거리에 들어옴', off: '닿는 거리를 벗어남' };
  const active = (key, label) => ({ key, label, type: 'bool', lane: '켜짐', on: `${label.replace(' 켜짐', '')} 켜짐`, off: `${label.replace(' 켜짐', '')} 꺼짐` });

  const SCENARIOS = [
    {
      id: 'bat_bite_hit', game: 'sprite-lab', name: '박쥐 물기가 슬라임에 한 번 맞는다',
      expect: '물기 타격(애니 5)에 슬라임 체력이 3에서 2로 한 번만 줄어든다.',
      attacker: { sheet: 'batAttack', flip: false, path: BITE_PATH, hit: { 4: [66, 34, 20, 18] }, name: '동굴 박쥐', asset: 'bat', motion: 'attack' },
      target: { sheet: 'slimeBase', flip: true, x: 96, y: 34, hurt: [6, 16, 62, 46], dir: 1, name: '용암 슬라임', asset: 'slime', motion: '기준그림', spark: ['#ffd27a', '#ff9a3c', '#e2531f', '#ffffff'] },
      damage: [4], intents: BAT_ATTACK, intentsExample: false, phases: PHASES,
      defs: [REACH, active('bite_active', '물기 판정 켜짐'), { key: 'hit_count', label: '피해 횟수', type: 'num' }, { key: 'slime_hp', label: '슬라임 체력', type: 'num' }],
      values: { in_reach: [0, 0, 1, 1, 1, 1, 1, 1], bite_active: [0, 0, 0, 0, 1, 0, 0, 0], hit_count: [0, 0, 0, 0, 1, 1, 1, 1], slime_hp: [3, 3, 3, 3, 2, 2, 2, 2] },
      check: { key: 'hit_count', from: 4, gameFrames: 20, expect: 1 }, hpKey: 'slime_hp',
      inputs: [
        { id: 'bite-basic-1', desc: '공격 키 1번', seed: 4172 },
        { id: 'bite-basic-2', desc: '공격 키 1번, 다른 시드', seed: 905 },
      ],
      ran: true,
      result: {
        verdict: 'pass', frame: 4, line: '2번 실행 모두 게임 프레임 23에 피해 1번, 같은 판정입니다.',
        conditions: [
          { label: '물기 판정이 켜질 때 슬라임에 닿는다', expect: '닿음', actual: '닿음', frame: 4, ok: true },
          { label: '피해 횟수 (판정 뒤 20 게임 프레임)', expect: '1번', actual: '1번', frame: 4, ok: true },
          { label: '슬라임 체력', expect: '3 → 2', actual: '3 → 2', frame: 4, ok: true },
        ],
      },
      runs: [
        { n: 12, kind: '자동 확인', verdict: 'pass', input: 'bite-basic-1', when: '2분 전' },
        { n: 11, kind: '저장할 때 확인', verdict: 'pass', input: 'bite-basic-1', when: '어제' },
      ],
    },
    {
      id: 'bat_bite_short', game: 'sprite-lab', name: '거리가 모자라면 물기가 빗나간다',
      expect: '물기 판정이 켜져도 슬라임에 닿지 않으면 체력이 그대로 3이다.',
      attacker: { sheet: 'batAttack', flip: false, path: BITE_PATH.map(([x, y]) => [x - 28, y]), hit: { 4: [66, 34, 20, 18] }, name: '동굴 박쥐', asset: 'bat', motion: 'attack' },
      target: { sheet: 'slimeBase', flip: true, x: 96, y: 34, hurt: [6, 16, 62, 46], dir: 1, name: '용암 슬라임', asset: 'slime', motion: '기준그림', spark: ['#ffd27a', '#ff9a3c', '#e2531f', '#ffffff'] },
      damage: [], intents: BAT_ATTACK, intentsExample: false, phases: PHASES,
      defs: [REACH, active('bite_active', '물기 판정 켜짐'), { key: 'hit_count', label: '피해 횟수', type: 'num' }, { key: 'slime_hp', label: '슬라임 체력', type: 'num' }],
      values: { in_reach: [0, 0, 0, 0, 0, 0, 0, 0], bite_active: [0, 0, 0, 0, 1, 0, 0, 0], hit_count: [0, 0, 0, 0, 0, 0, 0, 0], slime_hp: [3, 3, 3, 3, 3, 3, 3, 3] },
      check: { key: 'hit_count', from: 4, gameFrames: 20, expect: 0 }, hpKey: 'slime_hp',
      inputs: [{ id: 'bite-short-1', desc: '먼 곳에서 공격 키 1번', seed: 4172 }],
      ran: false, result: null,
      planned: {
        verdict: 'pass', frame: 4, line: '2번 실행 모두 피해 0번, 같은 판정입니다.',
        conditions: [
          { label: '물기 판정이 켜질 때 슬라임에 닿는다', expect: '닿지 않음', actual: '닿지 않음', frame: 4, ok: true },
          { label: '피해 횟수 (판정 뒤 20 게임 프레임)', expect: '0번', actual: '0번', frame: 4, ok: true },
          { label: '슬라임 체력', expect: '3 그대로', actual: '3 그대로', frame: 7, ok: true },
        ],
      },
      runs: [],
    },
    {
      id: 'slime_pounce_once', game: 'sprite-lab', name: '슬라임 덮치기는 한 번만 피해를 준다',
      expect: '덮치기 타격(애니 5)에 박쥐 체력이 3에서 2로 한 번만 줄어든다.',
      attacker: { sheet: 'slimeAttack', flip: false, path: Array(8).fill([4, 34]), hit: { 4: [36, 34, 40, 26], 5: [36, 34, 40, 26] }, name: '용암 슬라임', asset: 'slime', motion: 'attack' },
      target: { sheet: 'batWalk', flip: true, x: 58, y: 30, hurt: [14, 16, 64, 44], dir: 1, name: '동굴 박쥐', asset: 'bat', motion: 'walk', spark: ['#c58bd8', '#8f4fa8', '#f2d7ff', '#ffffff'] },
      damage: [4, 5], intents: SLIME_ATTACK, intentsExample: true, phases: PHASES,
      defs: [REACH, active('pounce_active', '덮치기 판정 켜짐'), { key: 'hit_count', label: '피해 횟수', type: 'num' }, { key: 'bat_hp', label: '박쥐 체력', type: 'num' }],
      values: { in_reach: [1, 1, 1, 1, 1, 1, 1, 1], pounce_active: [0, 0, 0, 0, 1, 1, 0, 0], hit_count: [0, 0, 0, 0, 1, 2, 2, 2], bat_hp: [3, 3, 3, 3, 2, 1, 1, 1] },
      check: { key: 'hit_count', from: 4, gameFrames: 20, expect: 1 }, hpKey: 'bat_hp',
      inputs: [{ id: 'pounce-1', desc: '공격 키 1번', seed: 4172 }],
      ran: true,
      result: {
        verdict: 'fail', frame: 5, line: '게임 프레임 32(애니 6)에서 피해가 두 번째로 들어갔습니다. 2번 실행 모두 같습니다.',
        conditions: [
          { label: '덮치기 판정이 켜질 때 박쥐에 닿는다', expect: '닿음', actual: '닿음', frame: 4, ok: true },
          { label: '피해 횟수 (판정 뒤 20 게임 프레임)', expect: '1번', actual: '2번', frame: 5, ok: false, why: '애니 6(다시 솟음)에도 덮치기 판정이 켜져 있어 피해가 한 번 더 들어갔습니다.' },
          { label: '박쥐 체력', expect: '3 → 2', actual: '3 → 1', frame: 5, ok: false, why: '두 번째 피해 때문에 1이 더 줄었습니다.' },
        ],
      },
      runs: [{ n: 7, kind: '자동 확인', verdict: 'fail', input: 'pounce-1', when: '5분 전' }],
    },
    {
      id: 'coyote_time', game: 'pixel-knights', name: '발판 끝에서 늦게 눌러도 점프된다', external: true,
      expect: '점프를 누르고 3프레임 안에 위로 뜬다 (떨어진 뒤 5프레임까지 허용)',
      scene: 'gym/coyote_time.tscn', inputs: [], ran: false, result: null, runs: [],
    },
    {
      id: 'enemy_chase', game: 'pixel-knights', name: '적이 주인공을 쫓아온다', external: true,
      expect: '10초 안에 적이 주인공 옆까지 온다', scene: 'gym/enemy_chase.tscn', inputs: [], ran: false, result: null, runs: [],
    },
  ];

  /* ───────────── 연출 값 ───────────── */
  const GROUPS = [
    { id: 'hit', label: '타격' },
    { id: 'fx', label: '이펙트' },
    { id: 'screen', label: '화면' },
    { id: 'sound', label: '소리' },
  ];
  const PARAMS = [
    { group: 'hit', key: 'stop', label: '타격 정지', short: '정지', unit: 'ms', min: 0, max: 200, step: 10 },
    { group: 'hit', key: 'knock', label: '밀림', short: '밀림', unit: 'px', min: 0, max: 16, step: 1 },
    { group: 'fx', key: 'flash', label: '피격 반짝임', short: '반짝임', unit: 'ms', min: 0, max: 240, step: 10 },
    { group: 'fx', key: 'particles', label: '파티클 양', short: '파티클', unit: '개', min: 0, max: 30, step: 1 },
    { group: 'screen', key: 'shake', label: '카메라 흔들림', short: '흔들림', unit: 'px', min: 0, max: 6, step: 1 },
    { group: 'screen', key: 'shakeMs', label: '흔들림 시간', short: '흔들림 시간', unit: 'ms', min: 0, max: 400, step: 20 },
    { group: 'sound', key: 'soundAt', label: '소리 시점', short: '소리', unit: 'ms', min: -60, max: 120, step: 10 },
  ];
  const DEFAULT_A = { stop: 40, knock: 4, flash: 80, particles: 6, shake: 1, shakeMs: 120, soundAt: 0 };
  const DEFAULT_B = { stop: 90, knock: 8, flash: 120, particles: 14, shake: 2, shakeMs: 180, soundAt: 20 };
  const fmt = (v, p) => `${p.key === 'soundAt' && v > 0 ? '+' : ''}${v}${p.unit}`;

  /* ───────────── 에셋 목록 ───────────── */
  const ASSETS = [
    {
      id: 'bat', name: '동굴 박쥐', kind: '캐릭터', status: '미확인', thumb: 'batBase', size: '92×72',
      motions: [
        { id: '기준그림', sheet: 'batBase' },
        { id: 'idle', sheet: null },
        { id: 'walk', sheet: 'batWalk', intents: BAT_WALK, poses: true },
        { id: 'attack', sheet: 'batAttack', intents: BAT_ATTACK },
      ],
    },
    {
      id: 'slime', name: '용암 슬라임', kind: '캐릭터', status: '미확인', thumb: 'slimeBase', size: '72×64',
      motions: [
        { id: '기준그림', sheet: 'slimeBase' },
        { id: 'idle', sheet: null },
        { id: 'walk', sheet: null },
        { id: 'attack', sheet: 'slimeAttack', intents: SLIME_ATTACK, intentsExample: true },
      ],
    },
    { id: 'knight', name: 'knight', kind: '캐릭터', status: '미확인' },
    { id: 'werewolf', name: 'werewolf_sheet', kind: '캐릭터', status: '미확인' },
    { id: 'zombie', name: 'zombie_sheet', kind: '캐릭터', status: '미확인' },
  ];

  /* ───────────── 상태 ───────────── */
  const S = {
    tab: 'gym',
    game: 'sprite-lab',
    review: 'normal',
    games: {
      'sprite-lab': { name: 'Sprite Lab', connected: true, empty: false },
      'pixel-knights': { name: 'Pixel Knights', connected: true, empty: false },
    },
    sel: { 'sprite-lab': 'bat_bite_hit', 'pixel-knights': 'coyote_time' },
    mode: 'logic',
    t: 0,
    playing: false,
    loop: true,
    speed: 1,
    ov: { logic: true, staging: false },
    input: {},
    ab: {},
    saved: {},
    groups: { hit: true, fx: false, screen: false, sound: false },
    soundOn: false,
    alternate: false,
    running: null,
    returnTo: null,
    scale: 3,
    runSeq: 13,
  };
  const A = { id: 'bat', motion: 'attack', t: 0, playing: false, view: 'pose', zoom: 'fit', q: '', kind: '', status: '' };

  const cur = () => SCENARIOS.find((s) => s.id === S.sel[S.game]) || null;
  const scenariosFor = (game) => {
    const g = S.games[game];
    if (!g.connected || g.empty) return [];
    return SCENARIOS.filter((s) => s.game === game);
  };
  const inputOf = (sc) => {
    if (!sc.inputs.length) return null;
    const id = S.input[sc.id] || sc.inputs[0].id;
    return sc.inputs.find((i) => i.id === id) || sc.inputs[0];
  };
  const abOf = (sc) => {
    if (!S.ab[sc.id]) S.ab[sc.id] = { slot: 'A', pick: 'B', pickTouched: false, A: { ...DEFAULT_A }, B: { ...DEFAULT_B } };
    return S.ab[sc.id];
  };
  const params = (sc) => { const ab = abOf(sc); return ab[ab.slot]; };
  const playable = () => {
    const sc = cur();
    return S.tab === 'gym' && sc && !sc.external && scenariosFor(S.game).includes(sc);
  };

  /* ───────────── 시간 모델 ─────────────
   * 프레임 시간은 manifest durations. 타격 정지는 피해 프레임 시작에 '정지' 구간을 끼워 넣는다.
   * 정지 동안 게임 시간(base)은 멈춘다. 게임 프레임 = floor(base ms × 60 / 1000). */
  function buildTL(sc, H) {
    const d = SHEETS[sc.attacker.sheet].durations;
    const segs = []; const hits = []; const starts = []; const ends = [];
    let t = 0;
    d.forEach((dur, i) => {
      starts[i] = t;
      if (sc.damage.includes(i)) {
        hits.push({ t, frame: i });
        if (H > 0) { segs.push({ kind: 'freeze', i, t0: t, t1: t + H }); t += H; }
      }
      segs.push({ kind: 'frame', i, t0: t, t1: t + dur });
      t += dur;
      ends[i] = t;
    });
    return { segs, hits, starts, ends, total: t, H, n: d.length };
  }
  const curH = (sc) => (S.mode === 'staging' ? params(sc).stop : 0);
  const getTL = () => { const sc = cur(); return buildTL(sc, curH(sc)); };
  function frameAt(tl, t) {
    if (t >= tl.total) return tl.n - 1;
    for (const s of tl.segs) if (t < s.t1) return s.i;
    return tl.n - 1;
  }
  const inFreeze = (tl, t) => tl.segs.find((s) => s.kind === 'freeze' && t >= s.t0 && t < s.t1) || null;
  function baseAt(tl, t) {
    let b = t;
    for (const s of tl.segs) {
      if (s.kind !== 'freeze') continue;
      if (t >= s.t1) b -= s.t1 - s.t0;
      else if (t > s.t0) b -= t - s.t0;
    }
    return b;
  }
  /** H가 바뀌어도(모드 전환, 정지 값, A/B) 같은 애니 프레임을 유지한다. */
  function keepFrame(oldTl, newTl) {
    const f = frameAt(oldTl, S.t);
    const off = S.t - oldTl.starts[f];
    const span = newTl.ends[f] - newTl.starts[f];
    S.t = newTl.starts[f] + Math.max(0, Math.min(off, span - 0.01));
  }

  /* ───────────── 연출 시뮬레이션 ───────────── */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rectHit(sc, f) {
    const at = sc.attacker; const b = at.hit[f];
    if (!b) return null;
    const [ax, ay] = at.path[f]; const fw = SHEETS[at.sheet].fw;
    return [at.flip ? ax + fw - (b[0] + b[2]) : ax + b[0], ay + b[1], b[2], b[3]];
  }
  function rectHurt(sc, tx) {
    const tg = sc.target; const b = tg.hurt; const fw = SHEETS[tg.sheet].fw;
    return [tg.flip ? tx + fw - (b[0] + b[2]) : tx + b[0], tg.y + b[1], b[2], b[3]];
  }
  function hitOrigin(sc, f) {
    const h = rectHit(sc, f) || [0, 0, 0, 0]; const u = rectHurt(sc, sc.target.x);
    const x0 = Math.max(h[0], u[0]); const x1 = Math.min(h[0] + h[2], u[0] + u[2]);
    const y0 = Math.max(h[1], u[1]); const y1 = Math.min(h[1] + h[3], u[1] + u[3]);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  }
  function fxAt(sc, tl, t, P, seed) {
    const out = { flash: false, shake: [0, 0], shakeOn: false, knock: 0, parts: [] };
    tl.hits.forEach((h, k) => {
      const dt = t - h.t;
      if (dt < 0) return;
      if (dt < P.flash) out.flash = true;
      const after = dt - P.stop;
      if (after > 0 && P.knock > 0) out.knock += P.knock * easeOut(Math.min(1, after / 140));
      if (P.shake > 0 && dt < P.shakeMs) {
        const a = P.shake * (1 - dt / P.shakeMs);
        out.shake = [Math.round(Math.sin(dt / 16 * 2.1 + k) * a), Math.round(Math.cos(dt / 16 * 1.7 + k) * a * 0.5)];
        out.shakeOn = true;
      }
      if (after >= 0 && after < 420 && P.particles > 0) {
        const o = hitOrigin(sc, h.frame);
        const r = rng(seed * 31 + k * 977);
        for (let i = 0; i < P.particles; i++) {
          const ang = ((-80 + r() * 100) * Math.PI) / 180;
          const sp = 40 + r() * 70; const life = 220 + r() * 200; const c = sc.target.spark[Math.floor(r() * sc.target.spark.length)];
          if (after > life) continue;
          const s = after / 1000;
          out.parts.push({ x: o.x + Math.cos(ang) * sp * s * sc.target.dir, y: o.y + (Math.sin(ang) * sp - 30) * s + 0.5 * 260 * s * s, c });
        }
      }
    });
    return out;
  }

  /* ───────────── 사운드 (사용자가 누를 때만) ───────────── */
  let audio = null;
  function blip() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(); const g = audio.createGain(); const now = audio.currentTime;
      o.type = 'square'; o.frequency.setValueAtTime(240, now); o.frequency.exponentialRampToValueAtTime(70, now + 0.11);
      g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.12, now + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      o.connect(g).connect(audio.destination); o.start(now); o.stop(now + 0.15);
    } catch (_) { /* 오디오를 쓸 수 없는 환경: 소리 없이 진행 */ }
  }

  /* ───────────── 마크업 조각 ───────────── */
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
    sound: '<path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z" fill="currentColor"/><path d="M10.8 5.5a3.5 3.5 0 0 1 0 5" class="st"/>',
    gear: '<circle cx="8" cy="8" r="2.2" class="st"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" class="st"/>',
    plus: '<path d="M8 3v10M3 8h10" class="st"/>',
  };
  const icon = (n) => `<svg class="ic" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${ICON[n]}</svg>`;
  const kbd = (k) => `<kbd class="kbd">${esc(k)}</kbd>`;
  const exTag = (t = '예시') => `<span class="ex">${t}</span>`;
  const BADGE = {
    pass: ['badge done', '통과'],
    fail: ['badge attn', '실패'],
    unchecked: ['badge notyet', '미확인'],
    running: ['badge run', '실행 중'],
  };
  const badge = (k) => `<span class="${BADGE[k][0]}">${BADGE[k][1]}</span>`;
  const verdictOf = (sc) => {
    if (S.running && S.running.queue[S.running.idx] === sc.id) return 'running';
    if (!sc.ran || !sc.result) return 'unchecked';
    return sc.result.verdict;
  };

  /* ───────────── 상단 ───────────── */
  const REVIEW = [
    ['normal', '정상'], ['fail', '검사 실패'], ['running', '실행 중'],
    ['empty', '상황 없음'], ['unconnected', 'Gym 미연결'], ['saved', '저장 완료'],
  ];
  function renderReview() {
    $('#review-states').innerHTML = REVIEW.map(([k, l]) => `<button class="rv-btn" data-act="review" data-k="${k}" aria-pressed="${S.review === k}">${l}</button>`).join('');
  }
  function renderTopbar() {
    $('#topbar').innerHTML = `
      <span class="brand">Workbench</span>
      <nav class="tabs" aria-label="화면">
        <button class="tab" data-act="tab" data-tab="assets" ${S.tab === 'assets' ? 'aria-current="page"' : ''}>에셋</button>
        <button class="tab" data-act="tab" data-tab="gym" ${S.tab === 'gym' ? 'aria-current="page"' : ''}>Gym</button>
      </nav>
      <span class="vsep" aria-hidden="true"></span>
      <label class="game-pick"><span class="lbl">게임</span>
        <select class="select quiet" id="game-select">
          ${Object.entries(S.games).map(([id, g]) => `<option value="${id}" ${S.game === id ? 'selected' : ''}>${g.name}</option>`).join('')}
        </select>
      </label>
      <span class="grow"></span>
      <button class="btn ghost" data-act="toast" data-msg="시안에서는 Godot를 실행하지 않습니다. 실제 앱은 이 게임 폴더를 Godot 에디터로 엽니다.">${icon('external')}Godot에서 열기</button>
      <button class="icon-btn" aria-label="설정" data-act="toast" data-msg="설정 화면은 이 시안의 범위 밖입니다.">${icon('gear')}</button>`;
  }

  /* ───────────── Gym 화면 ───────────── */
  function gymList() {
    const g = S.games[S.game]; const list = scenariosFor(S.game); const sc = cur();
    let body;
    if (!g.connected) body = '<p class="empty-note">Gym이 연결되지 않아 상황 목록이 없습니다.</p>';
    else if (!list.length) body = '<p class="empty-note">아직 테스트할 상황이 없습니다.</p>';
    else {
      body = `<ul class="sc-list">${list.map((s) => {
        const v = verdictOf(s);
        const sub = s.external ? '저장한 입력 없음' : (s.ran ? `${s.runs.length}번 실행` : '아직 실행 안 함');
        return `<li><button class="sc-row" data-act="scenario" data-id="${s.id}" ${sc && sc.id === s.id ? 'aria-current="true"' : ''}>
          <span class="sc-name">${esc(s.name)}</span>
          <span class="sc-sub"><span class="mono">${s.id}</span><span>${sub}</span></span>
          ${badge(v)}
        </button></li>`;
      }).join('')}</ul>`;
    }
    const showRuns = list.length && sc && list.includes(sc);
    const runs = showRuns ? `
      <details class="runs" open>
        <summary>${icon('chev')}최근 실행 <span class="count">${sc.runs.length}</span></summary>
        ${sc.runs.length ? `<ol class="run-list">${sc.runs.map((r) => `<li><span class="mono">#${r.n}</span><span>${r.kind}</span>${badge(r.verdict)}<span class="run-meta"><span class="mono">${esc(r.input)}</span> ${r.when}</span></li>`).join('')}</ol>` : '<p class="empty-note">이 상황은 아직 실행 기록이 없습니다.</p>'}
        <p class="hint">실행 기록은 예시입니다. 실제 기록은 <span class="mono">.workbench/runs/</span>에서 읽습니다.</p>
      </details>` : '';
    return `<aside class="col col-list" aria-label="Gym 상황 목록">
      <div class="col-head"><h2 class="h-col">상황 <span class="count">${list.length}</span></h2>
        ${list.some((s) => !s.external) ? `<button class="btn sm ghost" data-act="run-all" ${S.running ? 'disabled' : ''}>모두 자동 확인</button>` : ''}
      </div>
      ${body}${runs}
    </aside>`;
  }

  function statusLine(sc) {
    const v = verdictOf(sc);
    if (v === 'running') {
      const r = S.running;
      return `${badge('running')}<span class="st-text" id="run-text">자동 확인: 2번 중 ${r.pass}번째 실행, 창 없음</span>
        <span class="prog" aria-hidden="true"><span id="run-prog"></span></span>
        <button class="btn sm ghost" data-act="stop-run">중지</button>`;
    }
    if (v === 'unchecked') return `${badge('unchecked')}<span class="st-text">아직 확인하지 않았습니다. 자동 확인은 저장한 입력을 창 없이 2번 실행합니다.</span>`;
    const r = sc.result;
    return `${badge(v)}<span class="st-text">${esc(r.line)}</span>${exTag('예시 판정')}
      ${v === 'fail' ? `<button class="btn sm ghost" data-act="frame" data-f="${r.frame}">애니 ${r.frame + 1} 보기</button>` : ''}`;
  }

  function gymHeader(sc) {
    const inp = inputOf(sc); const running = !!S.running;
    const assetLinks = sc.external ? `<span class="mono">${sc.scene}</span>` :
      `<button class="link" data-act="open-asset" data-asset="${sc.attacker.asset}" data-motion="${sc.attacker.motion}">${sc.attacker.name} ${sc.attacker.motion}</button>
       <span class="muted">공격</span>
       <button class="link" data-act="open-asset" data-asset="${sc.target.asset}" data-motion="${sc.target.motion}">${sc.target.name} ${sc.target.motion}</button>
       <span class="muted">맞는 쪽</span>`;
    return `<div class="g-head">
      <div class="g-top">
        <h1 class="g-title" title="${esc(sc.name)}">${esc(sc.name)}</h1>
        <div class="seg mode" role="group" aria-label="보기 방식">
          <button class="seg-btn" data-act="mode" data-mode="logic" aria-pressed="${S.mode === 'logic'}">로직 검증</button>
          <button class="seg-btn" data-act="mode" data-mode="staging" aria-pressed="${S.mode === 'staging'}" ${sc.external ? 'disabled title="타격 이벤트가 있는 상황에서 켜집니다"' : ''}>연출 실험</button>
        </div>
      </div>
      <dl class="g-facts">
        <dt>기대 결과</dt><dd>${esc(sc.expect)}</dd>
        <dt>${sc.external ? '장면' : '에셋'}</dt><dd class="g-assets">${assetLinks}</dd>
      </dl>
      <div class="g-status" id="g-status">${statusLine(sc)}</div>
      <div class="g-tools">
        <label class="field"><span class="lbl">입력</span>
          ${inp ? `<select class="select" id="input-select" ${running ? 'disabled' : ''}>${sc.inputs.map((i) => `<option value="${i.id}" ${i.id === inp.id ? 'selected' : ''}>${i.id}, ${i.desc}</option>`).join('')}</select>`
          : '<select class="select" disabled><option>저장한 입력 없음</option></select>'}
        </label>
        <span class="grow"></span>
        ${sc.external ? '' : `<button class="btn ghost" data-act="try" ${running ? 'disabled' : ''} title="Godot 창을 열어 새 시도를 기록합니다">${icon('external')}직접 해 보기</button>`}
        <button class="btn ${S.mode === 'logic' && !sc.external ? 'primary' : 'ghost'}" data-act="run" ${running || !inp ? 'disabled' : ''} title="${inp ? '저장한 입력을 창 없이 2번 실행해 판정을 비교합니다' : '직접 해 본 시도를 저장하면 켜집니다'}">${kbd('R')}자동 확인</button>
      </div>
    </div>`;
  }

  function gymMain(sc) {
    if (sc.external) {
      return `${gymHeader(sc)}
      <section class="external" aria-label="외부 Godot 창">
        <h2 class="h-sec">이 상황은 Godot 창에서 봅니다</h2>
        <ol class="steps">
          <li><b>직접 해 보기</b>를 누르면 별도 Godot 창이 열립니다.</li>
          <li>창에서 F5를 누를 때마다 시도 하나가 끝납니다.</li>
          <li>창을 닫으면 시도가 목록에 들어옵니다. 실패한 시도를 저장하면 자동 확인에 쓰입니다.</li>
        </ol>
        <p class="muted">Workbench 안의 게임 화면은 Godot 연동 뒤에 제공할 제안 기능입니다. 지금 화면은 현재 앱의 동선입니다.</p>
        <div><button class="btn primary" data-act="try">${icon('external')}직접 해 보기</button></div>
      </section>`;
    }
    const inp = inputOf(sc); const st = S.mode === 'staging';
    return `${gymHeader(sc)}
    <section class="stage-card" aria-label="게임 상황">
      <div class="stage-bar">
        <span class="stage-src">입력 <span class="mono">${inp.id}</span>을 시작 상태부터 다시 보기</span>
        <span class="seed">시드 <span class="mono">${inp.seed}</span>${exTag()}</span>
        <span class="grow"></span>
        <label class="check"><input type="checkbox" data-act="overlay" ${S.ov[S.mode] ? 'checked' : ''}> 판정 상자</label>
      </div>
      <div class="stage" id="stage-wrap">
        <canvas id="stage" aria-label="${esc(sc.name)} 시뮬레이션 화면" role="img"></canvas>
        <span class="stage-tag">시뮬레이션, Godot 화면 아님</span>
        ${st ? `<span class="slot-mark" id="slot-mark" aria-live="polite">${abOf(sc).slot}</span>` : ''}
        <div class="stage-run" id="stage-run" ${S.running ? '' : 'hidden'}>창 없이 실행 중입니다</div>
      </div>
      <div class="transport">
        <button class="icon-btn" data-act="restart" aria-label="처음 상태로">${icon('restart')}</button>
        <button class="icon-btn" data-act="step" data-d="-1" aria-label="이전 프레임">${icon('prev')}</button>
        <button class="icon-btn play" data-act="play" id="play-btn" aria-label="재생">${icon('play')}</button>
        <button class="icon-btn" data-act="step" data-d="1" aria-label="다음 프레임">${icon('next')}</button>
        <span class="readout" id="readout"></span>
        <span class="grow"></span>
        <div class="seg sm" role="group" aria-label="속도">
          ${[0.25, 0.5, 1].map((v) => `<button class="seg-btn" data-act="speed" data-v="${v}" aria-pressed="${S.speed === v}">${v}×</button>`).join('')}
        </div>
        <label class="check"><input type="checkbox" data-act="loop" ${S.loop ? 'checked' : ''}> 반복</label>
      </div>
    </section>
    <section class="intent" id="intent" aria-label="선택한 프레임"></section>
    <section class="tl" aria-label="타임라인">
      <div class="tl-head"><h2 class="h-sec">${st ? '타격과 연출 이벤트' : '판정과 상태 값'}</h2>
        <span class="muted">${st ? '프레임 폭은 실제 시간 비례. 빗금은 타격 정지.' : '프레임 폭은 실제 시간 비례. 칸을 누르면 그 프레임으로 갑니다.'}</span></div>
      <div class="tl-body" id="tl"></div>
    </section>
    <p class="keys">${kbd('Space')} 재생 ${kbd('←')}${kbd('→')} 프레임 ${kbd('Home')} 처음 상태 ${st ? `${kbd('X')} A/B 전환` : `${kbd('R')} 자동 확인`}</p>`;
  }

  function sideLogic(sc) {
    const r = sc.ran ? sc.result : null;
    const verdict = r ? `<div class="verdict ${r.verdict}">
        <div class="verdict-top">${badge(r.verdict)}${exTag('예시 판정')}</div>
        <ul class="conds">${r.conditions.map((c) => `<li class="cond ${c.ok ? 'ok' : 'bad'}">
          <span class="cond-mark" aria-hidden="true">${c.ok ? '✓' : '✕'}</span>
          <div class="cond-body"><span class="cond-lbl">${esc(c.label)}</span>
            <span class="cond-vals"><span>기대 <b>${esc(c.expect)}</b></span><span>실제 <b>${esc(c.actual)}</b></span>
              <span class="sr">${c.ok ? '맞음' : '어긋남'}</span></span>
            ${c.why ? `<span class="cond-why">${esc(c.why)}</span>` : ''}</div>
          <button class="btn xs ghost" data-act="frame" data-f="${c.frame}" aria-label="애니 ${c.frame + 1}로 이동">애니 ${c.frame + 1}</button>
        </li>`).join('')}</ul>
      </div>` : `<div class="empty-block">
        <p>아직 실행 기록이 없습니다.</p>
        <p class="muted">자동 확인을 누르면 저장한 입력을 창 없이 2번 실행하고 조건별 기대와 실제를 여기에 보여 줍니다.</p>
      </div>`;
    return `<section class="panel"><div class="panel-head"><h2 class="h-panel">판정</h2></div>${verdict}</section>
      <section class="panel"><div class="panel-head"><h2 class="h-panel">이 프레임의 상태 값</h2><span class="muted" id="vals-at"></span></div>
        <table class="vals" id="vals"></table>
        <p class="hint">값은 게임의 <span class="mono">gym_state()</span>가 매 게임 프레임 기록합니다. 시안은 예시 값입니다.</p>
      </section>`;
  }

  function slotSum(P) { return `정지 ${P.stop}ms, 파티클 ${P.particles}개`; }
  function groupSum(g, P) { return PARAMS.filter((p) => p.group === g).map((p) => `${p.short} ${fmt(P[p.key], p)}`).join(', '); }
  function diffHtml(ab) {
    const d = PARAMS.filter((p) => ab.A[p.key] !== ab.B[p.key]);
    if (!d.length) return '<p class="muted">A와 B의 연출 값이 같습니다. 한쪽 값을 바꿔 차이를 만드세요.</p>';
    return `<table class="diff-t"><caption>다른 값 ${d.length}개</caption><tbody>${d.map((p) => `<tr><th scope="row">${p.label}</th>
      <td class="${ab.slot === 'A' ? 'on' : ''}">A ${fmt(ab.A[p.key], p)}</td><td class="${ab.slot === 'B' ? 'on' : ''}">B ${fmt(ab.B[p.key], p)}</td></tr>`).join('')}</tbody></table>`;
  }
  function paramRow(p, ab) {
    const P = ab[ab.slot]; const differs = ab.A[p.key] !== ab.B[p.key];
    return `<div class="prm">
      <label class="prm-lbl" for="p-${p.key}"><span class="dd" id="dd-${p.key}" ${differs ? '' : 'hidden'} title="A와 B가 다릅니다"><span class="sr">A와 B가 다름</span></span>${p.label}</label>
      <input id="p-${p.key}" type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${P[p.key]}" data-param="${p.key}">
      <span class="prm-val"><input class="numin" type="number" min="${p.min}" max="${p.max}" step="${p.step}" value="${P[p.key]}" data-param="${p.key}" aria-label="${p.label} 값 (${p.unit})"><span class="unit">${p.unit}</span></span>
    </div>`;
  }
  function sideStaging(sc) {
    const ab = abOf(sc); const inp = inputOf(sc); const saved = S.saved[sc.id] || [];
    const groups = GROUPS.map((g) => {
      const open = S.groups[g.id];
      const extra = g.id === 'sound' ? `
        <div class="sound-file"><span class="lbl">소리 파일</span><span class="muted">연결 안 됨</span>
          <button class="btn xs ghost" data-act="toast" data-msg="연동 후: 게임 폴더의 소리 파일(.wav, .ogg)을 골라 이 타격에 연결합니다.">파일 연결</button></div>
        <div class="sound-acts"><button class="btn xs ghost" data-act="blip">${icon('sound')}임시 소리 듣기</button>
          <label class="check"><input type="checkbox" data-act="sound-on" ${S.soundOn ? 'checked' : ''}> 재생할 때 임시 소리</label></div>` : '';
      return `<div class="grp">
        <button class="grp-head" data-act="group" data-g="${g.id}" aria-expanded="${open}" aria-controls="grp-${g.id}">
          ${icon('chev')}<span class="grp-name">${g.label}</span><span class="grp-sum" id="sum-${g.id}">${groupSum(g.id, ab[ab.slot])}</span></button>
        <div class="grp-body" id="grp-${g.id}" ${open ? '' : 'hidden'}>${PARAMS.filter((p) => p.group === g.id).map((p) => paramRow(p, ab)).join('')}${extra}</div>
      </div>`;
    }).join('');
    const savedList = saved.length ? `<div class="saved"><h3 class="h-sub">저장한 실험 <span class="count">${saved.length}</span></h3>
      <ul>${saved.map((x, i) => `<li class="saved-item ${i === 0 && S.justSaved === x.name ? 'fresh' : ''}">
        <div class="saved-top"><b>${esc(x.name)}</b><span class="muted">${x.slot} 값, ${x.when}</span>
          <button class="btn xs ghost" data-act="load" data-i="${i}">${ab.slot}에 불러오기</button></div>
        <div class="muted">${PARAMS.map((p) => `${p.short} ${fmt(x.values[p.key], p)}`).join(', ')}</div>
        <div class="muted">입력 <span class="mono">${esc(x.input)}</span>, 시드 <span class="mono">${x.seed}</span></div>
        ${x.memo ? `<div class="saved-memo">${esc(x.memo)}</div>` : ''}</li>`).join('')}</ul></div>` : '';
    return `<section class="panel" aria-label="A/B 비교">
        <div class="panel-head"><h2 class="h-panel">A/B 비교</h2><span class="muted">${kbd('X')} 전환</span></div>
        <div class="seg ab-seg" role="group" aria-label="보고 고칠 쪽">
          ${['A', 'B'].map((k) => `<button class="seg-btn ab-btn" data-act="slot" data-slot="${k}" aria-pressed="${ab.slot === k}"><b>${k}</b><span id="slot-sum-${k}">${slotSum(ab[k])}</span></button>`).join('')}
        </div>
        <p class="same">같은 입력 <span class="mono">${inp.id}</span>, 같은 시드 <span class="mono">${inp.seed}</span>, 같은 시작 상태입니다. 연출 값만 다릅니다.</p>
        <label class="check"><input type="checkbox" data-act="alternate" ${S.alternate ? 'checked' : ''}> 한 번 끝날 때마다 A와 B 번갈아 보기</label>
        <div class="diff" id="ab-diff">${diffHtml(ab)}</div>
        <button class="btn xs ghost" data-act="copy-other">${ab.slot === 'A' ? 'B' : 'A'} 값을 ${ab.slot}로 가져오기</button>
      </section>
      <section class="panel" aria-label="연출 값">
        <div class="panel-head"><h2 class="h-panel">연출 값</h2><span class="muted"><b class="slot-inline" id="edit-slot">${ab.slot}</b> 수정 중</span></div>
        ${groups}
      </section>
      <section class="panel save" aria-label="고른 연출 저장">
        <div class="panel-head"><h2 class="h-panel">고른 연출 저장</h2></div>
        <div class="field-row"><span class="lbl" id="pick-lbl">고른 쪽</span>
          <div class="seg sm" role="radiogroup" aria-labelledby="pick-lbl">
            ${['A', 'B'].map((k) => `<button class="seg-btn" role="radio" data-act="pick" data-pick="${k}" aria-checked="${ab.pick === k}">${k}</button>`).join('')}
          </div></div>
        <label class="field-row"><span class="lbl">이름</span><input id="save-name" class="input" maxlength="40" autocomplete="off" value="${esc(S.draftName || `${sc.id.split('_')[1]}-${ab.pick === 'B' ? 'heavy' : 'light'}`)}"></label>
        <label class="field-col"><span class="lbl">메모 (고른 이유)</span><textarea id="save-memo" class="input" rows="2" placeholder="예: B는 정지가 길어 물기가 또렷하게 읽힌다">${esc(S.draftMemo || '')}</textarea></label>
        <p class="scope"><span class="lbl">저장되는 것</span> 이름, 연출 값 ${PARAMS.length}개, 입력 <span class="mono">${inp.id}</span>, 시작 상태와 시드 <span class="mono">${inp.seed}</span>, 메모</p>
        <div class="save-acts"><button class="btn primary" data-act="save">실험 저장</button><span class="muted">게임 파일은 바뀌지 않습니다</span></div>
        <p class="save-msg${S.saveMsg ? ' ok' : ''}" id="save-msg" role="status">${S.saveMsg ? S.saveMsg : ''}</p>
        ${savedList}
        <div class="apply"><button class="btn xs ghost" disabled>게임 값에 적용</button><span class="muted">연동 후 제공. 바뀔 파일과 값을 먼저 보여 줍니다.</span></div>
      </section>`;
  }

  function sideExternal() {
    return `<section class="panel"><div class="panel-head"><h2 class="h-panel">판정</h2></div>
      <div class="empty-block"><p>아직 기록이 없습니다.</p><p class="muted">Godot 창에서 시도하고 창을 닫으면 시도가 생깁니다. 실패한 시도를 저장하면 자동 확인이 켜집니다.</p></div></section>`;
  }

  function gymUnconnected() {
    return `<main class="col col-main span" aria-label="Gym 연결 안내">
      <div class="state-page">
        <h1 class="g-title">Sprite Lab에는 아직 Gym이 없습니다</h1>
        <p class="muted">Gym은 게임 폴더의 <span class="mono">addons/gym/</span>과 <span class="mono">gym/</span> 테스트 장면으로 동작합니다. 지금 Sprite Lab에는 등록한 에셋만 있고 게임 장면이 없습니다.</p>
        <ol class="steps big">
          <li><div><b>Gym 애드온 복사</b><span class="muted"><span class="mono">addons/gym/</span>을 게임 폴더에 넣습니다.</span></div>
            <button class="btn sm ghost" data-act="toast" data-msg="시안: 실제 앱은 게임 폴더를 파일 관리자에서 엽니다.">${icon('folder')}파일 위치 열기</button></li>
          <li><div><b>테스트 장면 만들기</b><span class="muted"><span class="mono">gym/&lt;상황&gt;.tscn</span>에 맵, 배치, 기대 결과, 판정 조건을 둡니다.</span></div>
            <button class="btn sm ghost" data-act="toast" data-msg="시안: 실제 앱은 Godot 에디터를 엽니다.">${icon('external')}Godot 에디터에서 열기</button></li>
          <li><div><b>에셋을 Gym 액터로 연결</b><span class="muted">Sprite Lab 에셋을 장면의 캐릭터로 쓰는 어댑터가 필요합니다.</span></div>
            <span class="badge notyet">아직 없는 기능</span></li>
        </ol>
        <div class="state-acts">
          <button class="btn ghost" data-act="tab" data-tab="assets">${icon('back')}등록한 에셋 보기</button>
          <button class="btn ghost" data-act="review" data-k="normal">연결 후 화면 미리 보기 (시안)</button>
        </div>
      </div>
    </main>`;
  }
  function gymEmpty() {
    return `<main class="col col-main span" aria-label="상황 없음">
      <div class="state-page">
        <h1 class="g-title">테스트할 상황을 하나 만들어 보세요</h1>
        <p class="muted"><span class="mono">gym/</span> 폴더에 장면을 추가하면 이 목록에 나타납니다. 한 상황은 맵, 배치, 입력, 기대 결과 한 문장, 판정 조건으로 이루어집니다.</p>
        <div class="example"><span class="lbl">예</span><b>박쥐 물기가 슬라임에 한 번 맞는다</b><span class="muted">기대 결과: 물기 타격에 슬라임 체력이 한 번만 줄어든다</span></div>
        <div class="state-acts">
          <button class="btn primary" data-act="toast" data-msg="시안: 실제 앱은 Godot 에디터에서 gym/ 폴더를 엽니다.">${icon('external')}Godot 에디터에서 새 장면</button>
          <button class="btn ghost" data-act="toast" data-msg="시안: 열린 코딩 에이전트에게 보낼 상황 요청 파일을 만듭니다.">상황 요청 파일 만들기</button>
        </div>
      </div>
    </main>`;
  }

  function gymView() {
    const g = S.games[S.game];
    if (!g.connected) return `<div class="grid">${gymList()}${gymUnconnected()}</div>`;
    const list = scenariosFor(S.game);
    if (!list.length) return `<div class="grid">${gymList()}${gymEmpty()}</div>`;
    const sc = cur();
    const side = sc.external ? sideExternal() : (S.mode === 'staging' ? sideStaging(sc) : sideLogic(sc));
    return `<div class="grid">${gymList()}
      <main class="col col-main" aria-label="${esc(sc.name)}">${gymMain(sc)}</main>
      <aside class="col col-side" aria-label="${S.mode === 'staging' ? '연출 조절' : '판정'}">${side}</aside></div>`;
  }

  /* ───────────── 타임라인 ───────────── */
  function lanesHtml(sc, tl) {
    const pct = (t) => `${((t / tl.total) * 100).toFixed(3)}%`;
    const span = (t0, t1, cls, txt, title) => `<span class="ev ${cls}" style="left:${pct(t0)};width:${pct(Math.max(0, t1 - t0))}"${title ? ` title="${esc(title)}"` : ''}>${txt ? `<i>${txt}</i>` : ''}</span>`;
    const lane = (label, inner, cls = '') => `<div class="lane ${cls}"><span class="lane-lbl">${label}</span><div class="lane-track">${inner}</div></div>`;
    const rows = [];
    // 단계: 정지 구간은 타격 단계에 포함
    const ph = [];
    tl.segs.forEach((s) => {
      const p = sc.phases[s.i]; const last = ph[ph.length - 1];
      if (last && last.p === p) last.t1 = s.t1; else ph.push({ p, t0: s.t0, t1: s.t1 });
    });
    rows.push(lane('단계', ph.map((x) => span(x.t0, x.t1, `phase ph-${x.p === '타격' ? 'hit' : x.p === '준비' ? 'prep' : 'rec'}`, x.p)).join(''), 'lane-phase'));
    rows.push(lane('프레임', tl.segs.map((s) => (s.kind === 'freeze'
      ? span(s.t0, s.t1, 'freeze', '정지', `타격 정지 ${s.t1 - s.t0}ms`)
      : `<button class="ev frame" data-act="frame" data-f="${s.i}" data-fi="${s.i}" style="left:${pct(s.t0)};width:${pct(s.t1 - s.t0)}" aria-label="애니 ${s.i + 1}로 이동, ${s.t1 - s.t0}ms">${s.i + 1}</button>`)).join(''), 'lane-frames'));
    const fspan = (i) => [tl.starts[i], tl.ends[i]];

    if (S.mode === 'logic') {
      if (!sc.ran) {
        rows.push(lane('상태 값', '<span class="lane-empty">자동 확인을 실행하면 매 게임 프레임 값이 기록됩니다</span>', 'lane-tall'));
      } else {
        sc.defs.forEach((d) => {
          const vals = sc.values[d.key]; const segs = [];
          vals.forEach((v, i) => {
            const last = segs[segs.length - 1];
            if (last && last.v === v) last.i1 = i; else segs.push({ v, i0: i, i1: i });
          });
          let inner = '';
          if (d.key === sc.check.key) {
            const w0 = tl.starts[sc.check.from]; const w1 = Math.min(tl.total, w0 + (sc.check.gameFrames * 1000) / 60);
            inner += span(w0, w1, 'win', '', `확인 구간: 판정 뒤 ${sc.check.gameFrames} 게임 프레임`);
          }
          inner += segs.map((s) => {
            const [t0] = fspan(s.i0); const [, t1] = fspan(s.i1);
            if (d.type === 'bool') return s.v ? span(t0, t1, 'on', d.lane) : '';
            const bad = d.key === sc.check.key && s.v > sc.check.expect;
            return span(t0, t1, `num${bad ? ' bad' : ''}`, String(s.v), bad ? `기대 ${sc.check.expect}번을 넘음` : '');
          }).join('');
          rows.push(lane(`${d.label}`, inner));
        });
      }
    } else {
      const P = params(sc);
      const none = (txt) => `<span class="lane-empty">${txt}</span>`;
      const hitsHtml = (fn) => (tl.hits.length ? tl.hits.map(fn).join('') : none('피해 없음'));
      rows.push(lane('피해', hitsHtml((h, k) => `<span class="mark" style="left:${pct(h.t)}" title="피해 ${k + 1}번째"><i>${k + 1}</i></span>`)));
      rows.push(lane('타격 정지', P.stop ? hitsHtml((h) => span(h.t, h.t + P.stop, 'band hatch', `${P.stop}ms`)) : none('끔')));
      rows.push(lane('반짝임', P.flash ? hitsHtml((h) => span(h.t, h.t + P.flash, 'band', `${P.flash}ms`)) : none('끔')));
      rows.push(lane('파티클', P.particles ? hitsHtml((h) => span(h.t + P.stop, h.t + P.stop + 360, 'band soft', `${P.particles}개`)) : none('끔')));
      rows.push(lane('밀림', P.knock ? hitsHtml((h) => span(h.t + P.stop, h.t + P.stop + 140, 'band', `${P.knock}px`)) : none('끔')));
      rows.push(lane('카메라', P.shake && P.shakeMs ? hitsHtml((h) => span(h.t, h.t + P.shakeMs, 'band soft', `${P.shake}px`)) : none('끔')));
      rows.push(lane('소리', hitsHtml((h) => {
        const at = Math.max(0, h.t + P.soundAt);
        return `<span class="tick" style="left:${pct(at)}" title="소리 ${fmt(P.soundAt, PARAMS[6])}"><i>${S.soundOn ? '임시 소리' : '파일 없음'}</i></span>`;
      })));
    }
    // 눈금
    let ticks = '';
    for (let ms = 0; ms <= tl.total; ms += 100) ticks += `<span class="rt${ms % 200 === 0 ? ' lab' : ''}" style="left:${pct(ms)}">${ms % 200 === 0 ? ms : ''}</span>`;
    rows.push(`<div class="lane lane-ruler"><span class="lane-lbl">ms</span><div class="lane-track">${ticks}</div></div>`);
    return `${rows.join('')}<div class="tl-cursor" id="tl-cursor" aria-hidden="true"></div>`;
  }
  function drawTimeline() {
    const host = $('#tl'); if (!host) return;
    const sc = cur(); host.innerHTML = lanesHtml(sc, getTL());
    updateCursor();
  }

  /* ───────────── 무대 그리기 ───────────── */
  const OFF = document.createElement('canvas'); OFF.width = 96; OFF.height = 80;
  const octx = OFF.getContext('2d');
  function drawSprite(ctx, key, f, x, y, flip, flash) {
    const sh = SHEETS[key]; const img = IMG[key];
    if (!img) return;
    let src = img; let sx = f * sh.fw;
    if (flash) {
      octx.clearRect(0, 0, OFF.width, OFF.height);
      octx.globalCompositeOperation = 'source-over';
      octx.drawImage(img, sx, 0, sh.fw, sh.fh, 0, 0, sh.fw, sh.fh);
      octx.globalCompositeOperation = 'source-atop';
      octx.fillStyle = 'rgba(255,255,255,0.88)';
      octx.fillRect(0, 0, sh.fw, sh.fh);
      octx.globalCompositeOperation = 'source-over';
      src = OFF; sx = 0;
    }
    ctx.save();
    if (flip) { ctx.translate(x + sh.fw, y); ctx.scale(-1, 1); } else ctx.translate(x, y);
    ctx.drawImage(src, sx, 0, sh.fw, sh.fh, 0, 0, sh.fw, sh.fh);
    ctx.restore();
  }
  function loopFrame(sh, ms) {
    const total = sh.durations.reduce((a, b) => a + b, 0);
    let t = ((ms % total) + total) % total;
    for (let i = 0; i < sh.durations.length; i++) { if (t < sh.durations[i]) return i; t -= sh.durations[i]; }
    return 0;
  }
  function drawRoom(ctx) {
    ctx.fillStyle = '#0b0f15'; ctx.fillRect(-8, -8, WORLD.w + 16, WORLD.h + 16);
    ctx.fillStyle = '#111722';
    for (let x = 0; x < WORLD.w; x += 8) ctx.fillRect(x, 0, 1, WORLD.floor);
    for (let y = 6; y < WORLD.floor; y += 8) ctx.fillRect(0, y, WORLD.w, 1);
    ctx.fillStyle = '#1a202a'; ctx.fillRect(-8, WORLD.floor, WORLD.w + 16, WORLD.h - WORLD.floor + 8);
    ctx.fillStyle = '#2b323d'; ctx.fillRect(-8, WORLD.floor, WORLD.w + 16, 1);
  }
  function fitStage() {
    const wrap = $('#stage-wrap'); const c = $('#stage');
    if (!wrap || !c) return;
    const availW = wrap.clientWidth - 2; const availH = Math.max(220, window.innerHeight * 0.46);
    const s = Math.max(1, Math.min(5, Math.floor(Math.min(availW / WORLD.w, availH / WORLD.h))));
    S.scale = s;
    const d = DPR();
    c.width = WORLD.w * s * d; c.height = WORLD.h * s * d;
    c.style.width = `${WORLD.w * s}px`; c.style.height = `${WORLD.h * s}px`;
  }
  function drawGym() {
    const c = $('#stage'); if (!c || !playable()) return;
    const ctx = c.getContext('2d'); const sc = cur(); const tl = getTL(); const t = S.t;
    const s = S.scale * DPR(); const st = S.mode === 'staging'; const inp = inputOf(sc);
    const P = st ? params(sc) : null;
    const fx = st ? fxAt(sc, tl, t, P, inp.seed) : { flash: false, shake: [0, 0], shakeOn: false, knock: 0, parts: [] };
    const reduced = RM.matches;
    const ox = reduced ? 0 : fx.shake[0]; const oy = reduced ? 0 : fx.shake[1];
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0b0f15'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(s, 0, 0, s, ox * s, oy * s); ctx.imageSmoothingEnabled = false;
    drawRoom(ctx);
    ctx.translate(WORLD.originX, WORLD.originY);
    const f = frameAt(tl, t); const tb = baseAt(tl, t);
    const tg = sc.target; const tsh = SHEETS[tg.sheet];
    const tf = tsh.durations.length > 1 ? loopFrame(tsh, tb) : 0;
    const tx = tg.x + Math.round(fx.knock) * tg.dir;
    drawSprite(ctx, tg.sheet, tf, tx, tg.y, tg.flip, fx.flash);
    const [ax, ay] = sc.attacker.path[f];
    drawSprite(ctx, sc.attacker.sheet, f, ax, ay, sc.attacker.flip, false);
    // 체력 칸 (상태 값 hpKey를 그대로 반영)
    const hp = sc.values[sc.hpKey][f]; const hr = rectHurt(sc, tx);
    for (let i = 0; i < 3; i++) { ctx.fillStyle = i < hp ? '#ffffff' : '#3a414c'; ctx.fillRect(Math.round(hr[0] + hr[2] / 2 - 7 + i * 5), Math.round(hr[1] - 7), 4, 2); }
    fx.parts.forEach((p) => { ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); });
    // 판정 상자: 화면 픽셀 1px 선
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (S.ov[S.mode]) {
      const toScr = (r) => [(r[0] + WORLD.originX + ox) * s, (r[1] + WORLD.originY + oy) * s, r[2] * s, r[3] * s];
      const lw = DPR(); ctx.lineWidth = lw; ctx.font = `${11 * DPR()}px Inter, 'Noto Sans KR', sans-serif`; ctx.textBaseline = 'bottom';
      const [hx, hy, hw, hh] = toScr(hr);
      ctx.setLineDash([4 * lw, 3 * lw]); ctx.strokeStyle = '#a3a3a3'; ctx.strokeRect(hx + lw / 2, hy + lw / 2, hw - lw, hh - lw); ctx.setLineDash([]);
      ctx.fillStyle = '#a3a3a3'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
      ctx.fillText('맞는 범위', hx + hw - 3 * lw, hy + 3 * lw); ctx.textAlign = 'left';
      const hb = rectHit(sc, f);
      if (hb) {
        const [bx, by, bw, bh] = toScr(hb);
        const cnt = sc.values[sc.check.key][f]; const prev = f > 0 ? sc.values[sc.check.key][f - 1] : 0;
        const bad = cnt > sc.check.expect && cnt > prev;
        ctx.fillStyle = bad ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.14)'; ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = '#ffffff'; ctx.strokeRect(bx + lw / 2, by + lw / 2, bw - lw, bh - lw);
        ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'top';
        ctx.fillText(bad ? `공격 판정, 피해 ${cnt}번째` : '공격 판정', bx, by + bh + 3 * lw);
      }
    }
    if (reduced && fx.shakeOn) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 * DPR(); ctx.strokeRect(DPR(), DPR(), c.width - 2 * DPR(), c.height - 2 * DPR()); }
  }

  /* ───────────── 프레임 문맥 갱신 (재생 중 매 틱) ───────────── */
  let lastF = -1;
  function updateCursor() {
    const tl = getTL(); const el = $('#tl-cursor');
    if (el) el.style.setProperty('--p', String(Math.min(1, S.t / tl.total)));
  }
  function updateFrameUI(force) {
    if (!playable()) return;
    const sc = cur(); const tl = getTL(); const f = frameAt(tl, S.t); const fr = inFreeze(tl, S.t); const base = baseAt(tl, S.t);
    const ro = $('#readout');
    if (ro) {
      ro.innerHTML = `<b>애니 ${f + 1}</b><span class="muted">/ ${tl.n}</span><span>게임 프레임 <b>${gameFrame(base)}</b></span>
        <span class="muted">${Math.round(S.t)} / ${tl.total}ms</span>${fr ? `<span class="frz">타격 정지 ${Math.round(S.t - fr.t0)}/${fr.t1 - fr.t0}ms</span>` : ''}`;
    }
    const pb = $('#play-btn');
    if (pb) { pb.innerHTML = icon(S.playing ? 'pause' : 'play'); pb.setAttribute('aria-label', S.playing ? '정지' : '재생'); }
    updateCursor();
    const intentKey = `${f}|${!!fr}|${S.mode}`;
    if (!force && intentKey === lastF) return;
    lastF = intentKey;
    $$('.ev.frame').forEach((b) => b.classList.toggle('cur', Number(b.dataset.fi) === f));
    const it = sc.intents[f]; const events = [];
    if (S.mode === 'logic') {
      if (sc.ran) {
        sc.defs.forEach((d) => {
          const v = sc.values[d.key][f]; const pv = f > 0 ? sc.values[d.key][f - 1] : v;
          if (v === pv) return;
          if (d.type === 'bool') events.push(v ? d.on : d.off);
          else if (d.key === sc.check.key) events.push(`피해 ${v}번째${v > sc.check.expect ? ' (기대 넘음)' : ''}`);
          else events.push(`${d.label} ${pv}→${v}`);
        });
      }
    } else if (sc.damage.includes(f)) {
      const P = params(sc);
      events.push(`피해`);
      PARAMS.forEach((p) => { if (P[p.key] || p.key === 'soundAt') events.push(`${p.short} ${fmt(P[p.key], p)}`); });
    }
    const intent = $('#intent');
    if (intent) {
      intent.innerHTML = `<div class="int-cell"><span class="lbl">어떤 단계</span><b class="int-phase">${sc.phases[f]}</b><span class="muted">애니 ${f + 1} / ${tl.n}</span></div>
        <div class="int-cell int-now"><span class="lbl">지금 일어나는 일 ${sc.intentsExample ? exTag('의도 문구 예시') : ''}</span>
          <b>${fr ? '타격 정지 중: ' : ''}${esc(it.intent)}</b>${events.length ? `<span class="int-evs">${events.map(esc).join(', ')}</span>` : ''}</div>
        <div class="int-cell"><span class="lbl">다음 변화</span><span>${esc(it.next)}</span></div>`;
    }
    const vt = $('#vals');
    if (vt) {
      $('#vals-at').textContent = `애니 ${f + 1}, 게임 프레임 ${gameFrame(base)}`;
      vt.innerHTML = `<tbody>${sc.defs.map((d) => {
        const v = sc.ran ? sc.values[d.key][f] : null; const pv = f > 0 && sc.ran ? sc.values[d.key][f - 1] : v;
        const show = v === null ? '기록 없음' : d.type === 'bool' ? (v ? '예' : '아니오') : String(v);
        const bad = sc.ran && d.key === sc.check.key && v > sc.check.expect;
        return `<tr class="${v !== pv ? 'chg' : ''}${bad ? ' bad' : ''}"><th scope="row">${d.label}</th><td class="mono key">${d.key}</td><td class="val">${show}</td></tr>`;
      }).join('')}</tbody>`;
    }
  }

  /* ───────────── 에셋 화면 ───────────── */
  const assetOf = (id) => ASSETS.find((a) => a.id === id);
  const motionOf = (a, m) => (a.motions || []).find((x) => x.id === m);
  function thumbHtml(a) {
    if (!a.thumb) return '<span class="thumb none">이미지 없음</span>';
    const sh = SHEETS[a.thumb]; // 정확히 1/2 배율: 픽셀이 고르게 줄어든다
    return `<span class="thumb"><span class="spr" style="background-image:url(${sh.src});width:${sh.fw / 2}px;height:${sh.fh / 2}px;background-size:100% 100%"></span></span>`;
  }
  function assetCards() {
    const q = A.q.trim().toLowerCase();
    const list = ASSETS.filter((a) => (!q || a.name.toLowerCase().includes(q)) && (!A.kind || a.kind === A.kind) && (!A.status || a.status === A.status));
    if (!list.length) return `<p class="empty-note">조건에 맞는 에셋이 없습니다. <button class="link" data-act="clear-filter">필터 지우기</button></p>`;
    return `<p class="list-count">${list.length}개</p><ul class="cards">${list.map((a) => `<li><button class="card" data-act="asset" data-id="${a.id}" ${A.id === a.id ? 'aria-current="true"' : ''}>
      ${thumbHtml(a)}<span class="card-name" title="${esc(a.name)}">${esc(a.name)}</span><span class="card-sub">${a.kind}</span>
      <span class="badge ${a.status === '미확인' ? 'notyet' : 'done'}">${a.status}</span></button></li>`).join('')}</ul>`;
  }
  function assetsList() {
    return `<aside class="col col-list" aria-label="에셋 목록">
      <div class="col-head"><h2 class="h-col">에셋 <span class="count">${ASSETS.length}</span></h2>
        <button class="btn sm text" data-act="toast" data-msg="새 에셋 제작 화면은 이번 시안의 범위 밖입니다.">${icon('plus')}새 에셋</button></div>
      <label class="sr" for="a-q">이름 검색</label>
      <input class="input" id="a-q" placeholder="이름 검색" value="${esc(A.q)}" autocomplete="off">
      <div class="filters">
        <select class="select" id="a-kind" aria-label="종류"><option value="">모든 종류</option>${['캐릭터', '소품', '배경'].map((k) => `<option ${A.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
        <select class="select" id="a-status" aria-label="상태"><option value="">모든 상태</option>${['미확인', '좋음', '수정 필요'].map((k) => `<option ${A.status === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
      </div>
      <div id="a-cards">${assetCards()}</div>
    </aside>`;
  }
  function assetMain() {
    const a = assetOf(A.id);
    const back = S.returnTo ? `<button class="return" data-act="return-gym">${icon('back')}<span>Gym으로 돌아가기</span><span class="return-name">${esc(SCENARIOS.find((s) => s.id === S.returnTo.id).name)}</span></button>` : '';
    if (!a.motions) {
      return `${back}<div class="a-head"><h1 class="g-title">${esc(a.name)}</h1></div>
        <div class="empty-block"><p>이 시안 자료에는 ${esc(a.name)} 이미지가 없습니다.</p><p class="muted">동굴 박쥐나 용암 슬라임을 고르면 동작 화면을 볼 수 있습니다.</p></div>`;
    }
    const m = motionOf(a, A.motion) || a.motions[0];
    const sh = m.sheet ? SHEETS[m.sheet] : null; const n = sh ? sh.durations.length : 0;
    const refNote = m.poses ? '' : (m.sheet === a.thumb ? '' : `${m.id} 핵심 자세 이미지는 이 시안 자료에 없습니다`);
    return `${back}
      <div class="a-head">
        <div><h1 class="g-title">${esc(a.name)}</h1><p class="muted">프레임 ${a.size}, 동작 ${a.motions.length}개, 기준 팔레트 <span class="mono">sprite-lab.gpl</span></p></div>
        <span class="grow"></span>
        <button class="btn ghost" data-act="toast" data-msg="시안: 실제 앱은 이 동작을 Aseprite로 엽니다.">Aseprite로 열기</button>
        <button class="btn ghost" data-act="toast" data-msg="시안: 실제 앱은 에셋 폴더를 엽니다.">${icon('folder')}파일 위치 열기</button>
      </div>
      <div class="seg motions" role="group" aria-label="동작">
        ${a.motions.map((x) => `<button class="seg-btn" data-act="motion" data-m="${x.id}" aria-pressed="${x.id === m.id}" ${x.sheet ? '' : 'disabled title="이 시안 자료에 PNG 없음"'}>${x.id}</button>`).join('')}
      </div>
      ${sh ? `<section class="a-stage" aria-label="동작 보기">
        <div class="a-pane"><div class="pane-lbl"><b>동작 그림</b><span class="muted" id="a-pos"></span><span class="grow"></span><span class="muted" id="a-scale"></span><button class="btn sm text" data-act="a-zoom" aria-pressed="${A.zoom === 'actual'}">${A.zoom === 'actual' ? '맞춰 보기' : '1배 보기'}</button></div>
          <div class="a-canvas-wrap"><canvas id="a-canvas" role="img" aria-label="${esc(a.name)} ${m.id}"></canvas></div></div>
        <div class="a-pane"><div class="pane-lbl">
            <div class="seg sm" role="group" aria-label="비교 기준">
              <button class="seg-btn" data-act="aview" data-v="pose" aria-pressed="${A.view === 'pose'}" ${m.poses ? '' : 'disabled'}>핵심 자세</button>
              <button class="seg-btn" data-act="aview" data-v="base" aria-pressed="${A.view === 'base' || !m.poses}">캐릭터 원본</button>
            </div><span class="grow"></span><span class="muted" id="a-ref-lbl"></span></div>
          <div class="a-canvas-wrap"><canvas id="a-ref" role="img" aria-label="비교 기준 그림"></canvas></div>
          ${refNote ? `<p class="hint">${refNote}</p>` : ''}</div>
      </section>
      ${n > 1 ? `<div class="a-intent" id="a-intent"></div>
      <div class="transport">
        <button class="icon-btn" data-act="a-step" data-d="-1" aria-label="이전 프레임">${icon('prev')}</button>
        <button class="icon-btn play" data-act="a-play" id="a-play" aria-label="재생">${icon('play')}</button>
        <button class="icon-btn" data-act="a-step" data-d="1" aria-label="다음 프레임">${icon('next')}</button>
        <span class="readout" id="a-readout"></span>
      </div>
      <ul class="a-frames" id="a-frames">${sh.durations.map((d, i) => `<li><button class="a-frame" data-act="a-frame" data-i="${i}">
        <span class="spr" style="background-image:url(${sh.src});width:${sh.fw / 2}px;height:${sh.fh / 2}px;background-size:${(n * sh.fw) / 2}px ${sh.fh / 2}px;background-position:-${(i * sh.fw) / 2}px 0"></span>
        <span class="a-frame-n">${i + 1}<span class="muted">${d}ms</span></span><span class="a-frame-i">${m.intents ? esc(m.intents[i].intent) : ''}</span></button></li>`).join('')}</ul>
      ${m.intentsExample ? '<p class="hint">용암 슬라임의 프레임 의도는 manifest에 없어 설계 예시로 적었습니다.</p>' : ''}` : ''}` : ''}`;
  }
  function assetSide() {
    const a = assetOf(A.id);
    const uses = SCENARIOS.filter((s) => !s.external && (s.attacker.asset === a.id || s.target.asset === a.id));
    const conn = S.games['sprite-lab'].connected && !S.games['sprite-lab'].empty;
    return `<section class="panel"><div class="panel-head"><h2 class="h-panel">Gym에서 쓰는 상황</h2></div>
      ${!uses.length ? '<p class="muted">이 에셋을 쓰는 상황이 없습니다.</p>' : !conn ? '<p class="muted">Sprite Lab에 Gym이 연결되지 않았습니다. 연결 뒤 이 에셋을 쓰는 상황이 여기에 나옵니다.</p>' :
        `<ul class="uses">${uses.map((s) => `<li><button class="use-row" data-act="open-scenario" data-id="${s.id}">
          <span class="use-name">${esc(s.name)}</span>
          <span class="muted">${s.attacker.asset === a.id ? `공격하는 쪽, ${s.attacker.motion}` : `맞는 쪽, ${s.target.motion}`}</span>${badge(verdictOf(s))}</button></li>`).join('')}</ul>`}
      </section>
      ${a.motions ? `<section class="panel"><div class="panel-head"><h2 class="h-panel">동작</h2></div>
        <table class="mtable"><thead><tr><th scope="col">동작</th><th scope="col">프레임</th><th scope="col">판단</th></tr></thead><tbody>
        ${a.motions.map((x) => `<tr class="${x.id === A.motion ? 'cur' : ''}"><th scope="row">${x.id}</th><td>${x.sheet ? `${SHEETS[x.sheet].durations.length > 1 ? SHEETS[x.sheet].durations.length : 1}` : '<span class="muted">시안 자료 밖</span>'}</td><td><span class="badge notyet">미확인</span></td></tr>`).join('')}
        </tbody></table><p class="hint">팔레트와 자동 검사 화면은 현재 앱 그대로 두고 이번 시안에서 다시 그리지 않았습니다.</p></section>` : ''}`;
  }
  function assetsView() {
    if (S.game !== 'sprite-lab') {
      return `<div class="grid"><aside class="col col-list" aria-label="에셋 목록"><div class="col-head"><h2 class="h-col">에셋</h2></div>
        <p class="empty-note">이 시안에는 ${esc(S.games[S.game].name)} 에셋을 담지 않았습니다.</p></aside>
        <main class="col col-main span"><div class="state-page"><h1 class="g-title">${esc(S.games[S.game].name)} 에셋은 현재 앱 화면 그대로입니다</h1>
        <p class="muted">에셋 상세의 대표 연결 화면은 Sprite Lab의 동굴 박쥐로 보여 줍니다.</p>
        <div class="state-acts"><button class="btn ghost" data-act="switch-game" data-game="sprite-lab">Sprite Lab 에셋 보기</button></div></div></main></div>`;
    }
    return `<div class="grid">${assetsList()}<main class="col col-main" aria-label="에셋 상세">${assetMain()}</main><aside class="col col-side" aria-label="에셋 연결">${assetSide()}</aside></div>`;
  }
  function assetMotion() { const a = assetOf(A.id); return a.motions ? (motionOf(a, A.motion) || a.motions[0]) : null; }
  function assetFrame() {
    const m = assetMotion(); if (!m || !m.sheet) return 0;
    const d = SHEETS[m.sheet].durations; let t = A.t;
    for (let i = 0; i < d.length; i++) { if (t < d[i]) return i; t -= d[i]; }
    return d.length - 1;
  }
  const assetStart = (d, i) => d.slice(0, i).reduce((x, y) => x + y, 0);
  function drawAsset() {
    const m = assetMotion(); if (!m || !m.sheet) return;
    const sh = SHEETS[m.sheet]; const c = $('#a-canvas'); const r = $('#a-ref');
    if (!c) return;
    const wrap = c.parentElement; const avail = wrap.clientWidth - 8;
    const s = A.zoom === 'actual' ? 1 : Math.max(1, Math.min(4, Math.floor(avail / sh.fw))); const d = DPR();
    const f = assetFrame();
    c.width = sh.fw * s * d; c.height = sh.fh * s * d; c.style.width = `${sh.fw * s}px`; c.style.height = `${sh.fh * s}px`;
    const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
    if (IMG[m.sheet]) ctx.drawImage(IMG[m.sheet], f * sh.fw, 0, sh.fw, sh.fh, 0, 0, c.width, c.height);
    $('#a-scale').textContent = `${s}배`;
    const n = sh.durations.length;
    $('#a-pos').textContent = n > 1 ? `프레임 ${f + 1} / ${n}` : '1 / 1';
    if (r) {
      const usePose = m.poses && A.view === 'pose';
      r.width = c.width; r.height = c.height; r.style.width = c.style.width; r.style.height = c.style.height;
      const rc = r.getContext('2d'); rc.imageSmoothingEnabled = false; rc.clearRect(0, 0, r.width, r.height);
      const a = assetOf(A.id);
      if (usePose && IMG.batPoses) {
        const img = IMG.batPoses; const cw = img.naturalWidth / 4; const ch = img.naturalHeight / 2;
        const k = Math.min(r.width / cw, r.height / ch); const dw = cw * k; const dh = ch * k;
        rc.imageSmoothingEnabled = true;
        rc.drawImage(img, (f % 4) * cw, Math.floor(f / 4) * ch, cw, ch, (r.width - dw) / 2, (r.height - dh) / 2, dw, dh);
        $('#a-ref-lbl').textContent = `핵심 자세 ${f + 1}/8, 프레임 ${f + 1} 기준`;
      } else if (IMG[a.thumb]) {
        rc.drawImage(IMG[a.thumb], 0, 0, SHEETS[a.thumb].fw, SHEETS[a.thumb].fh, 0, 0, r.width, r.height);
        $('#a-ref-lbl').textContent = '기준그림';
      }
    }
    const ai = $('#a-intent');
    if (ai && m.intents) ai.innerHTML = `<span class="lbl">프레임 ${f + 1} 의도</span><b>${esc(m.intents[f].intent)}</b><span class="lbl">다음 변화</span><span>${esc(m.intents[f].next)}</span>`;
    const ro = $('#a-readout');
    if (ro) ro.innerHTML = `프레임 시간 <b>${sh.durations[f]}ms</b><span class="muted">${sh.loop ? '반복' : '한 번 재생'}</span>`;
    $$('.a-frame').forEach((b) => b.setAttribute('aria-current', String(Number(b.dataset.i) === f)));
    const ap = $('#a-play');
    if (ap) { ap.innerHTML = icon(A.playing ? 'pause' : 'play'); ap.setAttribute('aria-label', A.playing ? '정지' : '재생'); }
  }

  /* ───────────── 렌더 ───────────── */
  function focusKey(el) {
    if (!el || el === document.body) return null;
    if (el.id) return `#${el.id}`;
    const act = el.dataset && el.dataset.act;
    if (!act) return null;
    const extra = ['mode', 'slot', 'pick', 'g', 'id', 'k', 'tab', 'm', 'v', 'f', 'd', 'i'].filter((k) => el.dataset[k] !== undefined).map((k) => `[data-${k}="${el.dataset[k]}"]`).join('');
    return `[data-act="${act}"]${extra}`;
  }
  function render() {
    const fk = focusKey(document.activeElement);
    renderReview(); renderTopbar();
    $('#body').innerHTML = S.tab === 'assets' ? assetsView() : gymView();
    lastF = -1;
    if (S.tab === 'gym' && playable()) { fitStage(); drawTimeline(); updateFrameUI(true); drawGym(); }
    if (S.tab === 'assets') drawAsset();
    if (fk) { const el = $(fk); if (el) el.focus({ preventScroll: true }); }
  }
  let toastTimer = 0;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
  }

  /* ───────────── 동작 ───────────── */
  function setMode(mode) {
    const sc = cur(); if (!sc || sc.external || S.mode === mode) return;
    const oldTl = getTL(); S.mode = mode; keepFrame(oldTl, getTL()); render();
  }
  function selectScenario(id, opts = {}) {
    const sc = SCENARIOS.find((s) => s.id === id); if (!sc) return;
    S.game = sc.game; S.sel[sc.game] = id; S.playing = false; S.saveMsg = ''; S.draftName = ''; S.draftMemo = '';
    if (sc.external) S.mode = 'logic';
    if (!sc.external) {
      const tl = getTL();
      S.t = opts.frame !== undefined ? tl.starts[opts.frame] : tl.starts[sc.damage[0] !== undefined ? sc.damage[0] : 4];
    }
    render();
  }
  function goFrame(i) {
    const tl = getTL(); S.playing = false; S.t = tl.starts[Math.max(0, Math.min(tl.n - 1, i))];
    updateFrameUI(true); drawGym();
  }
  function step(dir) { const tl = getTL(); goFrame(frameAt(tl, S.t) + dir); }
  function togglePlay() {
    const tl = getTL();
    if (!S.playing && S.t >= tl.total - 0.5) S.t = 0;
    S.playing = !S.playing; updateFrameUI(); drawGym();
  }
  function setSlot(k) {
    const sc = cur(); const ab = abOf(sc); if (ab.slot === k) return;
    const oldTl = getTL(); ab.slot = k; if (!ab.pickTouched) ab.pick = k;
    keepFrame(oldTl, getTL()); render();
  }
  function setParam(key, raw) {
    const sc = cur(); const ab = abOf(sc); const p = PARAMS.find((x) => x.key === key);
    let v = Math.round(Number(raw) / p.step) * p.step; if (Number.isNaN(v)) return;
    v = Math.max(p.min, Math.min(p.max, v));
    const oldTl = getTL(); ab[ab.slot][key] = v; keepFrame(oldTl, getTL());
    $$(`[data-param="${key}"]`).forEach((el) => { if (document.activeElement !== el || el.type === 'range') el.value = String(v); });
    const g = p.group; const sum = $(`#sum-${g}`); if (sum) sum.textContent = groupSum(g, ab[ab.slot]);
    PARAMS.forEach((x) => { const dd = $(`#dd-${x.key}`); if (dd) dd.hidden = ab.A[x.key] === ab.B[x.key]; });
    const diff = $('#ab-diff'); if (diff) diff.innerHTML = diffHtml(ab);
    ['A', 'B'].forEach((k) => { const el = $(`#slot-sum-${k}`); if (el) el.textContent = slotSum(ab[k]); });
    drawTimeline(); updateFrameUI(true); drawGym();
  }
  function startRun(ids, dur) {
    if (S.running || !ids.length) return;
    S.running = { queue: ids, idx: 0, pass: 1, t0: performance.now(), dur: dur || 1300 };
    S.playing = false; render();
  }
  function finishOne(id) {
    const sc = SCENARIOS.find((s) => s.id === id);
    if (!sc.result) sc.result = sc.planned;
    sc.ran = true;
    sc.runs.unshift({ n: S.runSeq++, kind: '자동 확인', verdict: sc.result.verdict, input: inputOf(sc).id, when: '방금' });
  }
  function runTick(now) {
    const r = S.running; if (!r) return;
    const el = now - r.t0;
    const bar = $('#run-prog'); if (bar) bar.style.width = `${Math.min(100, (el / r.dur) * 100)}%`;
    if (el < r.dur) return;
    if (r.pass === 1) { r.pass = 2; r.t0 = now; const tx = $('#run-text'); if (tx) tx.textContent = '자동 확인: 2번 중 2번째 실행, 창 없음'; return; }
    const id = r.queue[r.idx]; finishOne(id);
    r.idx += 1; r.pass = 1; r.t0 = now;
    if (r.idx >= r.queue.length) {
      S.running = null;
      const sc = SCENARIOS.find((s) => s.id === id);
      toast(r.queue.length > 1 ? `자동 확인 끝: ${r.queue.length}개 상황 (예시 결과)` : `자동 확인 끝: ${sc.result.verdict === 'pass' ? '통과' : '실패'} (예시 결과)`);
    }
    render();
  }
  function saveExperiment() {
    const sc = cur(); const ab = abOf(sc); const inp = inputOf(sc);
    const nameEl = $('#save-name'); const memoEl = $('#save-memo');
    const name = nameEl.value.trim(); const memo = memoEl.value.trim();
    const list = S.saved[sc.id] || (S.saved[sc.id] = []);
    const msg = $('#save-msg');
    if (!name) { msg.className = 'save-msg err'; msg.textContent = '이름을 입력하세요. 저장한 실험을 구분하는 데 씁니다.'; nameEl.focus(); return; }
    if (!/^[\w가-힣.-]+$/.test(name)) { msg.className = 'save-msg err'; msg.textContent = '이름에는 글자, 숫자, -, _, . 만 쓸 수 있습니다. 파일 이름이 됩니다.'; nameEl.focus(); return; }
    if (list.some((x) => x.name === name)) { msg.className = 'save-msg err'; msg.textContent = `${name}은 이미 있습니다. 다른 이름을 쓰세요.`; nameEl.focus(); return; }
    list.unshift({ name, slot: ab.pick, values: { ...ab[ab.pick] }, input: inp.id, seed: inp.seed, memo, when: '방금' });
    S.justSaved = name; S.draftName = ''; S.draftMemo = '';
    S.saveMsg = `<b>${esc(name)}</b> 저장됨: ${ab.pick} 연출 값, 입력 <span class="mono">${esc(inp.id)}</span>, 시드 <span class="mono">${inp.seed}</span>${memo ? ', 메모' : ''}. 게임 파일은 그대로입니다. <span class="muted">시안이라 새로고침하면 사라집니다. 실제 저장 위치(제안): <span class="mono">.workbench/staging/${sc.id}/${esc(name)}.json</span></span>`;
    render();
    toast(`실험 저장됨: ${name}`);
  }
  function applyReview(k) {
    S.review = k; S.playing = false; S.running = null; S.saveMsg = ''; S.justSaved = '';
    const SL = S.games['sprite-lab']; SL.connected = k !== 'unconnected'; SL.empty = k === 'empty';
    S.tab = 'gym'; S.game = 'sprite-lab';
    if (k === 'fail') { S.mode = 'logic'; selectScenario('slime_pounce_once', { frame: 5 }); return; }
    if (k === 'normal') { S.mode = 'logic'; selectScenario('bat_bite_hit'); return; }
    if (k === 'running') { S.mode = 'logic'; selectScenario('bat_bite_hit'); startRun(['bat_bite_hit'], 4000); return; }
    if (k === 'saved') {
      S.mode = 'staging'; selectScenario('bat_bite_hit');
      const ab = abOf(cur()); ab.slot = 'B'; ab.pick = 'B'; ab.pickTouched = true;
      const tl = getTL(); S.t = tl.starts[4];
      S.saved.bat_bite_hit = (S.saved.bat_bite_hit || []).filter((x) => x.name !== 'bite-heavy');
      render();
      $('#save-name').value = 'bite-heavy';
      $('#save-memo').value = 'B는 정지가 길어 물기가 또렷하게 읽힌다. 파티클은 줄일 여지 있음.';
      saveExperiment();
      return;
    }
    render();
  }
  function openAsset(assetId, motion) {
    const sc = cur();
    if (S.tab === 'gym' && sc && !sc.external) {
      S.returnTo = { id: sc.id };
      const tl = getTL(); const f = frameAt(tl, S.t);
      A.id = assetId; A.motion = motion; A.playing = false;
      const m = assetMotion();
      A.t = m && m.sheet && sc.attacker.asset === assetId && sc.attacker.motion === motion ? assetStart(SHEETS[m.sheet].durations, f) : 0;
      A.view = m && m.poses ? 'pose' : 'base';
    }
    S.playing = false; S.tab = 'assets'; render();
  }

  /* ───────────── 이벤트 ───────────── */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
    const d = el.dataset; const sc = cur();
    switch (d.act) {
      case 'review': applyReview(d.k); break;
      case 'tab': S.tab = d.tab; S.playing = false; A.playing = false; render(); break;
      case 'scenario': S.returnTo = null; selectScenario(d.id); break;
      case 'mode': setMode(d.mode); break;
      case 'play': togglePlay(); break;
      case 'restart': S.playing = false; S.t = 0; updateFrameUI(true); drawGym(); break;
      case 'step': S.playing = false; step(Number(d.d)); break;
      case 'frame': goFrame(Number(d.f)); break;
      case 'speed': S.speed = Number(d.v); $$('[data-act="speed"]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.v) === S.speed))); break;
      case 'loop': S.loop = el.checked; break;
      case 'overlay': S.ov[S.mode] = el.checked; drawGym(); break;
      case 'slot': setSlot(d.slot); break;
      case 'pick': { const ab = abOf(sc); ab.pick = d.pick; ab.pickTouched = true; S.draftName = $('#save-name').value; S.draftMemo = $('#save-memo').value; if (/^[a-z]+-(heavy|light)$/.test(S.draftName)) S.draftName = ''; render(); break; }
      case 'alternate': S.alternate = el.checked; break;
      case 'sound-on': S.soundOn = el.checked; drawTimeline(); break;
      case 'blip': blip(); break;
      case 'group': S.groups[d.g] = !S.groups[d.g]; el.setAttribute('aria-expanded', String(S.groups[d.g])); $(`#grp-${d.g}`).hidden = !S.groups[d.g]; break;
      case 'copy-other': { const ab = abOf(sc); const other = ab.slot === 'A' ? 'B' : 'A'; const oldTl = getTL(); ab[ab.slot] = { ...ab[other] }; keepFrame(oldTl, getTL()); render(); toast(`${other} 값을 ${ab.slot}로 가져왔습니다`); break; }
      case 'save': saveExperiment(); break;
      case 'load': { const ab = abOf(sc); const x = S.saved[sc.id][Number(d.i)]; const oldTl = getTL(); S.playing = false; S.input[sc.id] = x.input; ab[ab.slot] = { ...x.values }; S.saveMsg = ''; keepFrame(oldTl, getTL()); render(); toast(`${x.name}을 ${ab.slot}에 불러왔습니다. 입력과 시드도 복원했습니다.`); break; }
      case 'run': if (sc && !sc.external) startRun([sc.id]); break;
      case 'run-all': startRun(scenariosFor(S.game).filter((s) => !s.external).map((s) => s.id)); break;
      case 'stop-run': S.running = null; render(); toast('자동 확인을 중지했습니다. 판정은 바뀌지 않았습니다.'); break;
      case 'try': toast('시안에서는 Godot 창을 열지 않습니다. 실제 앱은 별도 Godot 창에서 새 시도를 기록하고, 창을 닫으면 시도가 목록에 들어옵니다.'); break;
      case 'open-asset': openAsset(d.asset, d.motion); break;
      case 'open-scenario': S.returnTo = null; S.tab = 'gym'; selectScenario(d.id); break;
      case 'return-gym': S.tab = 'gym'; S.returnTo = null; A.playing = false; render(); break;
      case 'asset': {
        A.id = d.id; A.t = 0; A.playing = false;
        const a = assetOf(d.id); const m = a.motions ? motionOf(a, A.motion) : null;
        if (a.motions && !(m && m.sheet)) A.motion = 'attack';
        if (a.motions) A.view = motionOf(a, A.motion).poses ? 'pose' : 'base';
        render(); break;
      }
      case 'switch-game': S.game = d.game; render(); break;
      case 'motion': A.motion = d.m; A.t = 0; A.playing = false; A.view = motionOf(assetOf(A.id), d.m).poses ? 'pose' : 'base'; render(); break;
      case 'aview': A.view = d.v; $$('[data-act="aview"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === A.view))); drawAsset(); break;
      case 'a-zoom': A.zoom = A.zoom === 'actual' ? 'fit' : 'actual'; el.setAttribute('aria-pressed', String(A.zoom === 'actual')); el.textContent = A.zoom === 'actual' ? '맞춰 보기' : '1배 보기'; drawAsset(); break;
      case 'a-play': { const m = assetMotion(); const total = SHEETS[m.sheet].durations.reduce((x, y) => x + y, 0); if (!A.playing && A.t >= total - 1) A.t = 0; A.playing = !A.playing; drawAsset(); break; }
      case 'a-step': { const m = assetMotion(); const dd = SHEETS[m.sheet].durations; A.playing = false; A.t = assetStart(dd, Math.max(0, Math.min(dd.length - 1, assetFrame() + Number(d.d)))); drawAsset(); break; }
      case 'a-frame': { const m = assetMotion(); A.playing = false; A.t = assetStart(SHEETS[m.sheet].durations, Number(d.i)); drawAsset(); break; }
      case 'clear-filter': A.q = ''; A.kind = ''; A.status = ''; render(); break;
      case 'toast': toast(d.msg); break;
      default: break;
    }
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.param) { setParam(el.dataset.param, el.value); return; }
    if (el.id === 'a-q') { A.q = el.value; $('#a-cards').innerHTML = assetCards(); return; }
    if (el.id === 'save-name' || el.id === 'save-memo') { const m = $('#save-msg'); if (m && m.classList.contains('err')) { m.textContent = ''; m.className = 'save-msg'; } }
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'game-select') { S.game = el.value; S.playing = false; S.returnTo = null; if (S.game === 'pixel-knights') S.mode = 'logic'; else selectScenario(S.sel['sprite-lab']); render(); return; }
    if (el.id === 'input-select') { S.input[cur().id] = el.value; render(); toast(`입력 ${el.value}: 시작 상태와 시드가 이 입력의 기록으로 바뀝니다`); return; }
    if (el.id === 'a-kind') { A.kind = el.value; $('#a-cards').innerHTML = assetCards(); return; }
    if (el.id === 'a-status') { A.status = el.value; $('#a-cards').innerHTML = assetCards(); }
  });
  // 타임라인 끌어서 시점 이동
  let scrubbing = false;
  function scrubTo(e) {
    const track = $('#tl .lane-track'); if (!track) return;
    const r = track.getBoundingClientRect(); const p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    S.playing = false; S.t = Math.min(getTL().total - 0.01, p * getTL().total); updateFrameUI(); drawGym();
  }
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#tl') || e.target.closest('button')) return;
    if (!e.target.closest('.lane-track')) return;
    scrubbing = true; scrubTo(e);
  });
  document.addEventListener('pointermove', (e) => { if (scrubbing) scrubTo(e); });
  document.addEventListener('pointerup', () => { scrubbing = false; });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tgt = e.target;
    if (tgt.closest('input, textarea, select')) return;
    if (e.key === ' ' && tgt.closest('button, summary')) return;
    if (S.tab === 'gym' && playable()) {
      if (e.key === ' ') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'Home') { e.preventDefault(); S.playing = false; S.t = 0; updateFrameUI(true); drawGym(); }
      else if ((e.key === 'x' || e.key === 'X') && S.mode === 'staging') setSlot(abOf(cur()).slot === 'A' ? 'B' : 'A');
      else if (e.key === 'R' && e.shiftKey) startRun(scenariosFor(S.game).filter((s) => !s.external).map((s) => s.id));
      else if (e.key === 'r' && S.mode === 'logic') startRun([cur().id]);
      return;
    }
    if (S.tab === 'assets') {
      const m = assetMotion(); if (!m || !m.sheet || SHEETS[m.sheet].durations.length < 2) return;
      const dd = SHEETS[m.sheet].durations;
      if (e.key === ' ') { e.preventDefault(); $('#a-play').click(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); A.playing = false; A.t = assetStart(dd, Math.max(0, Math.min(dd.length - 1, assetFrame() + (e.key === 'ArrowRight' ? 1 : -1)))); drawAsset(); }
    }
  });

  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { if (S.tab === 'gym' && playable()) { fitStage(); drawGym(); } if (S.tab === 'assets') drawAsset(); });
  });

  /* ───────────── 루프 ───────────── */
  let last = 0;
  function tick(now) {
    const dt = last ? Math.min(64, now - last) : 0; last = now;
    runTick(now);
    if (S.tab === 'gym' && S.playing && playable()) {
      const sc = cur(); const tl = getTL(); const prev = S.t;
      S.t += dt * S.speed;
      if (S.mode === 'staging' && S.soundOn) {
        const P = params(sc);
        tl.hits.forEach((h) => { const at = Math.max(0, h.t + P.soundAt); if (prev < at && S.t >= at) blip(); });
      }
      if (S.t >= tl.total) {
        if (S.loop) {
          S.t = 0;
          if (S.mode === 'staging' && S.alternate) { const ab = abOf(sc); ab.slot = ab.slot === 'A' ? 'B' : 'A'; if (!ab.pickTouched) ab.pick = ab.slot; render(); S.playing = true; }
        } else { S.t = tl.total; S.playing = false; }
      }
      updateFrameUI(); drawGym();
    }
    if (S.tab === 'assets' && A.playing) {
      const m = assetMotion();
      if (m && m.sheet) {
        const sh = SHEETS[m.sheet]; const total = sh.durations.reduce((x, y) => x + y, 0);
        A.t += dt;
        if (A.t >= total) { if (sh.loop) A.t %= total; else { A.t = total - 0.01; A.playing = false; } }
        drawAsset();
      }
    }
    requestAnimationFrame(tick);
  }

  /* ───────────── 시작 ───────────── */
  Object.entries(SHEETS).forEach(([k, v]) => {
    const img = new Image();
    img.onload = () => { IMG[k] = img; if (S.tab === 'gym') drawGym(); else drawAsset(); };
    img.onerror = () => toast(`${v.src}를 읽지 못했습니다. 로컬 HTTP 서버에서 여세요.`);
    img.src = v.src;
  });
  selectScenario('bat_bite_hit');
  requestAnimationFrame(tick);
})();
