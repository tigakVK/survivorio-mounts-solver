"use strict";
(function () {
/* ================= Data ================= */
const SHAPES = [
  { id: 'square', cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  { id: 'bar', cells: [[0, 0], [1, 0], [2, 0], [3, 0]] },
  { id: 'L', cells: [[0, 0], [0, 1], [0, 2], [1, 2]] },
  { id: 'J', cells: [[1, 0], [1, 1], [0, 2], [1, 2]] },
  { id: 'T', cells: [[0, 0], [1, 0], [2, 0], [1, 1]] }
];
// Order and values match the solver (TIER_VALUES).
const TIERS = [
  { id: 'red', v: 7, base: '#e67868', dark: '#c04532' },
  { id: 'oranged', v: 6, base: '#eda858', dark: '#d98e3a', dots: true },
  { id: 'orange', v: 5, base: '#eda858', dark: '#d98e3a' },
  { id: 'purpled', v: 4, base: '#c595db', dark: '#a869c8', dots: true },
  { id: 'purple', v: 3, base: '#c595db', dark: '#a869c8' },
  { id: 'blue', v: 2, base: '#66bdec', dark: '#3790d4' },
  { id: 'green', v: 1, base: '#afd66f', dark: '#719a42' }
];
const MOUNTS = [
  { id: 'scooter', w: 7, h: 8 },
  { id: 'hoverboard', w: 9, h: 8 },
  { id: 'doomsteed', w: 12, h: 8 },
  { id: 'custom' }
];
const OUTLINE = '#171b30';
const DEFAULT_LIMIT = 10000, LONG_LIMIT = 60000;

/* ================= Text ================= */
const I18N = {
  en: {
    'app.title': 'Survivor.io Mount Components Solver',
    'skip': 'Skip to your pieces',
    'mount.legend': 'Mount',
    'mount.scooter': 'Electric Scooter', 'mount.hoverboard': 'Tech Hoverboard', 'mount.doomsteed': 'Doomsteed', 'mount.custom': 'Custom size',
    'custom.w': 'Width', 'custom.h': 'Height', 'custom.hint': '2 to 20',
    'block.toggle': 'Block cells', 'block.clear': 'Unblock all',
    'block.hint': 'Tap cells on the board to block or unblock them. Keyboard: arrow keys move, Space toggles. Blocked cells never need filling.',
    'block.aria': 'Board editor, {w} by {h}. Cell {x}, {y} is {state}.',
    'board.title': 'Layout',
    'board.aria_empty': 'Mount board, {w} by {h} cells, empty.',
    'board.aria': 'Mount board, {w} by {h} cells. {k} of {h} rows complete, value {v}.',
    'hover.idle': 'Point at a piece on the board to see what it does.',
    'hover.active': '{shape} ({tier}): active, +{v}',
    'hover.filler': '{shape} ({tier}): filler. It sticks into an unfinished row, so it adds nothing.',
    'prio.legend': 'Optimize for', 'prio.rows': 'Most rows', 'prio.value': 'Highest value',
    'res.of': 'of {h} rows complete',
    'res.empty': 'Add the pieces you own. The best layout appears here as you go.',
    'res.searching': 'Searching…',
    'res.progress': 'Searching… best so far: {k} rows, value {v}.',
    'res.proven': 'Best possible layout for these pieces.',
    'res.unproven': 'Best layout found in {s} s. A better one may exist.',
    'res.keep': 'Search 60 s longer',
    'res.zero_cells': 'No row can be completed yet: a row needs {w} cells and your pieces cover {c}.',
    'res.zero_shape': 'These pieces can’t be arranged to close a row.',
    'res.error': 'The solver stopped with an error: {msg}',
    'res.stopped_empty': 'Stopped before any layout was found.',
    'res.again': 'Search again',
    'tel.line': '{n} positions searched · {rate} per second · {t} of {limit} s',
    'tel.dive': 'The exact search ran out of time; now trying random layouts.',
    'tel.engine_js': 'Running the slower JavaScript engine because this browser blocked WebAssembly.',
    'tel.stop': 'Stop',
    'stat.value': 'Value', 'stat.active': 'Active pieces', 'stat.filler': 'Filler', 'stat.unused': 'Not placed',
    'res.tiers': 'Active by tier',
    'res.unused_h': 'Not on the board',
    'hint.checking': 'Checking what would complete another row…',
    'hint.add': 'Add {m} more {shapes} {pieceWord} (any tier) to reach {rowsPhrase}.',
    'hint.any': 'Add {m} more {pieceWord} of any one shape (any tier) to reach {rowsPhrase}.',
    'hint.none': 'One more row needs more than {m} extra pieces of a single shape.',
    'hint.many': 'One more row needs at least {m} more pieces.',
    'or': 'or',
    'inv.title': 'Your pieces',
    'inv.tip': 'Tap a piece to add one and − to remove one. Right-click also removes one. Keyboard: arrow keys move, + and − change the count, digits type it.',
    'tile.aria': '{shape} ({tier}), {n} owned',
    'minus.aria': 'Remove one {shape} ({tier})',
    'btn.undo': 'Undo', 'btn.share': 'Copy link', 'btn.image': 'Save image', 'btn.clear': 'Clear all',
    'toast.cleared': 'Cleared {n} pieces.',
    'toast.copied': 'Link copied. It includes your mount and pieces.',
    'toast.copy_failed': 'Couldn’t copy automatically. The address bar has the same link.',
    'toast.loaded': 'Loaded the pieces from the link.',
    'toast.close': 'Dismiss',
    'rules.title': 'How the score works',
    'rules.1': 'A row counts only when every cell in it is filled.',
    'rules.2': 'A piece adds its value only if all of its cells sit in complete rows. A piece that sticks into an unfinished row is filler: it can help close a row but adds nothing itself.',
    'rules.3': 'Pieces can be rotated but not mirrored, so L and J are different pieces.',
    'rules.4': 'Value ranks tiers from Green (1) to Red (7). It is how the solver prefers higher tiers, not an in-game stat.',
    'rules.5': '“Most rows” completes as many rows as possible, then maximizes value. “Highest value” maximizes value even if that means fewer rows.',
    'mb.show': 'Show layout',
    'mb.text': '<b>{k}/{h}</b> rows · value {v}',
    'footer.free': 'Free fan-made tool · runs locally in your browser',
    'footer.disclaimer': 'Made by SupremeON. Not affiliated with Habby or the creators of Survivor.io. All trademarks belong to their respective owners.',
    'tier.red': 'Red', 'tier.oranged': 'Orange•', 'tier.orange': 'Orange', 'tier.purpled': 'Purple•', 'tier.purple': 'Purple', 'tier.blue': 'Blue', 'tier.green': 'Green',
    'shape.square': 'Square', 'shape.bar': 'Bar', 'shape.L': 'L piece', 'shape.J': 'J piece', 'shape.T': 'T piece',
    'shapeh.square': 'square', 'shapeh.bar': 'bar', 'shapeh.L': 'L', 'shapeh.J': 'J', 'shapeh.T': 'T'
  }
};
const KEY_MOUNT = 'survivor-mount-selected',
  KEY_INV = 'survivor-mount-inv-v3', KEY_INV_OLD = 'survivor-mount-inv-v2', KEY_PRIO = 'survivor-mount-prio';

function store(key, val) { try { localStorage.setItem(key, typeof val === 'string' ? val : JSON.stringify(val)); } catch (e) { /* storage blocked: keep working */ } }
function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }

function t(key, vars) {
  let s = I18N.en[key] || key;
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}
const fmt = (n) => n.toLocaleString('en-US');
const rowsPhrase = (k) => (k === 1 ? '1 complete row' : k + ' complete rows');
const pieceWord = (m) => (m === 1 ? 'piece' : 'pieces');
const tierName = (ti) => t('tier.' + TIERS[ti].id);
const shapeName = (si) => t('shape.' + SHAPES[si].id);

/* ================= State ================= */
const zeroCounts = () => SHAPES.map(() => TIERS.map(() => 0));
const state = {
  counts: zeroCounts(),
  mount: 'scooter', customW: 7, customH: 8,
  // Blocked cells on the custom board: one bit mask per row (bit x = column x).
  blocked: Array(20).fill(0),
  priority: load(KEY_PRIO) === 'value' ? 'value' : 'rows'
};
let blockMode = false, blockCursor = { x: 0, y: 0 };
const undoStack = [];
const dims = () => {
  const m = MOUNTS.find((x) => x.id === state.mount) || MOUNTS[0];
  return m.id === 'custom' ? { W: state.customW, H: state.customH } : { W: m.w, H: m.h };
};
const totalPieces = () => state.counts.reduce((a, r) => a + r.reduce((b, c) => b + c, 0), 0);
const clampInt = (v, lo, hi, dflt) => { v = parseInt(v, 10); return Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : dflt; };
const blockedRows = () => {
  const { W, H } = dims(), full = (1 << W) - 1;
  return Array.from({ length: H }, (_, y) => (state.mount === 'custom' ? (state.blocked[y] | 0) & full : 0));
};
const countableRows = () => { const full = (1 << dims().W) - 1; return blockedRows().filter((m) => m !== full).length; };
const stateKey = () => { const { W, H } = dims(); return W + 'x' + H + '|' + state.priority + '|' + state.counts.map((r) => r.join('.')).join('/') + '|' + blockedRows().join('.'); };
const sanitizeBlocked = (arr) => Array.from({ length: 20 }, (_, y) => clampInt(arr && arr[y], 0, (1 << 20) - 1, 0));

function loadSaved() {
  try {
    const m = JSON.parse(load(KEY_MOUNT) || 'null');
    if (m && typeof m === 'object') {
      if (MOUNTS.some((x) => x.id === m.id)) state.mount = m.id;
      state.customW = clampInt(m.customW, 2, 20, 7);
      state.customH = clampInt(m.customH, 2, 20, 8);
      if (Array.isArray(m.blocked)) state.blocked = sanitizeBlocked(m.blocked);
    }
  } catch (e) { /* ignore bad data */ }
  try {
    const v3 = JSON.parse(load(KEY_INV) || 'null');
    if (v3 && Array.isArray(v3.counts)) { state.counts = sanitizeCounts(v3.counts); return; }
    // Migrate the original site's list of {shape, color}.
    const v2 = JSON.parse(load(KEY_INV_OLD) || 'null');
    if (Array.isArray(v2)) {
      const c = zeroCounts();
      v2.forEach((p) => {
        const si = SHAPES.findIndex((s) => s.id === (p && p.shape)), ti = TIERS.findIndex((x) => x.id === (p && p.color));
        if (si >= 0 && ti >= 0) c[si][ti] = Math.min(99, c[si][ti] + 1);
      });
      state.counts = c;
    }
  } catch (e) { /* ignore bad data */ }
}
function sanitizeCounts(arr) {
  const c = zeroCounts();
  for (let s = 0; s < SHAPES.length; s++) for (let ti = 0; ti < TIERS.length; ti++) c[s][ti] = clampInt(arr[s] && arr[s][ti], 0, 99, 0);
  return c;
}
function persist() {
  store(KEY_INV, { counts: state.counts });
  store(KEY_MOUNT, { id: state.mount, customW: state.customW, customH: state.customH, blocked: state.blocked });
  store(KEY_PRIO, state.priority);
  updateHash();
}

/* Shareable state in the URL hash: #m=scooter&p=<35 counts>&o=rows
   (custom boards add &w=..&h=.. and, when cells are blocked, &b=<row masks in hex>) */
function updateHash() {
  const p = new URLSearchParams();
  p.set('m', state.mount);
  if (state.mount === 'custom') {
    p.set('w', state.customW); p.set('h', state.customH);
    const b = blockedRows();
    if (b.some(Boolean)) p.set('b', b.map((m) => m.toString(16)).join('.'));
  }
  p.set('p', state.counts.map((r) => r.join('.')).join('-'));
  p.set('o', state.priority);
  try { window.history.replaceState(null, '', '#' + p.toString()); } catch (e) { /* sandboxed */ }
}
function readHash() {
  if (location.hash.length < 3) return false;
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('p')) return false;
  const rows = p.get('p').split('-').map((r) => r.split('.'));
  state.counts = sanitizeCounts(rows);
  if (MOUNTS.some((x) => x.id === p.get('m'))) state.mount = p.get('m');
  if (state.mount === 'custom') {
    state.customW = clampInt(p.get('w'), 2, 20, 7); state.customH = clampInt(p.get('h'), 2, 20, 8);
    state.blocked = sanitizeBlocked((p.get('b') || '').split('.').map((h) => parseInt(h, 16)));
  }
  state.priority = p.get('o') === 'value' ? 'value' : 'rows';
  return true;
}

/* ================= Piece drawing (art kept from the original site) ================= */
function rgba(hex, a) {
  return 'rgba(' + parseInt(hex.slice(1, 3), 16) + ',' + parseInt(hex.slice(3, 5), 16) + ',' + parseInt(hex.slice(5, 7), 16) + ',' + a + ')';
}
function drawPiece(ctx, cells, tier, size, ox, oy, alpha) {
  alpha = alpha == null ? 1 : alpha;
  const lw = size >= 36 ? 2 : 1;
  const rim = Math.max(1, Math.round(size * 0.03));
  const bevel = Math.max(2, Math.round(size * 0.085));
  const rad = Math.max(3, Math.round(size * 0.14));
  const set = new Set(cells.map((c) => c[0] + ',' + c[1]));
  const has = (x, y) => set.has(x + ',' + y);
  const canRound = typeof ctx.roundRect === 'function';
  function layer(inset, fill) {
    ctx.fillStyle = fill;
    const r = Math.max(0, rad - inset);
    for (const [x, y] of cells) {
      const l = !has(x - 1, y), rr = !has(x + 1, y), tp = !has(x, y - 1), b = !has(x, y + 1);
      const L = l ? lw + inset : 0, R = rr ? lw + inset : 0, T = tp ? lw + inset : 0, B = b ? lw + inset : 0;
      const px = ox + x * size + L, py = oy + y * size + T, w = size - L - R, h = size - T - B;
      const tl = l && tp ? r : 0, tr = rr && tp ? r : 0, br = rr && b ? r : 0, bl = l && b ? r : 0;
      ctx.beginPath();
      if (canRound && (tl || tr || br || bl)) ctx.roundRect(px, py, w, h, [tl, tr, br, bl]); else ctx.rect(px, py, w, h);
      ctx.fill();
    }
  }
  layer(0, rgba(OUTLINE, alpha));
  layer(rim, rgba(tier.base, alpha));
  layer(rim + bevel, rgba(tier.dark, alpha));
  if (size < 18) return;
  const s1 = Math.max(3, Math.round(size * 0.16)), s2 = Math.max(2, Math.round(size * 0.11)), s3 = Math.max(1, Math.round(size * 0.05));
  for (const [x, y] of cells) {
    if (has(x + 1, y) && has(x, y + 1) && has(x + 1, y + 1)) {
      const cx = ox + (x + 1) * size, cy = oy + (y + 1) * size;
      ctx.fillStyle = rgba(OUTLINE, alpha); ctx.fillRect(cx - s1, cy - s1, 2 * s1, 2 * s1);
      ctx.fillStyle = rgba(tier.base, alpha); ctx.fillRect(cx - s2, cy - s2, 2 * s2, 2 * s2);
      ctx.fillStyle = rgba(OUTLINE, alpha); ctx.fillRect(cx - s3, cy - s3, 2 * s3, 2 * s3);
    }
  }
  if (tier.dots) {
    const d = Math.max(4, Math.round(size * 0.16));
    ctx.fillStyle = rgba(tier.base, alpha);
    for (const [x, y] of cells) {
      const cx = ox + x * size + size / 2, cy = oy + y * size + size / 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - d); ctx.lineTo(cx + d, cy); ctx.lineTo(cx, cy + d); ctx.lineTo(cx - d, cy); ctx.closePath(); ctx.fill();
    }
  }
}
function setupCanvas(cv, w, h) {
  const dpr = window.devicePixelRatio || 1;
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return c;
}
function drawShapeFit(cv, si, ti, w, h, fill) {
  const c = setupCanvas(cv, w, h);
  const cells = SHAPES[si].cells;
  const cw = Math.max(...cells.map((p) => p[0])) + 1, chh = Math.max(...cells.map((p) => p[1])) + 1;
  const size = Math.floor((fill || 0.86) * Math.min(w / cw, h / chh));
  drawPiece(c, cells, TIERS[ti], size, Math.floor((w - cw * size) / 2), Math.floor((h - chh * size) / 2));
}

/* ================= DOM refs ================= */
const $ = (id) => document.getElementById(id);
const boardCv = $('board'), boardWrap = $('board-wrap'), hoverInfo = $('hover-info');
const invGrid = $('inv-grid'), invCard = $('pieces');
let tiles = []; // tiles[s][t]

/* ================= Mount picker ================= */
const MOUNT_ICON ='<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="4" y="8" width="32" height="24" rx="5" fill="none" stroke="#9aa3c4" stroke-width="2"/><path d="M15 8v24M25 8v24M4 16h32M4 24h32" stroke="#9aa3c4" stroke-width="1.2"/></svg>';
const CUSTOM_ICON = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="4" y="4" width="32" height="32" rx="6" fill="none" stroke="#9aa3c4" stroke-width="2"/><path d="M14 4v32M26 4v32M4 14h32M4 26h32" stroke="#9aa3c4" stroke-width="1.2" stroke-linecap="round"/><circle cx="20" cy="20" r="6" fill="#1c2136" stroke="#f39c12" stroke-width="2"/><path d="M20 16v8M16 20h8" stroke="#f39c12" stroke-width="2" stroke-linecap="round"/></svg>';
function buildMounts() {
  const box = $('mount-opts');
  box.textContent = '';
  for (const m of MOUNTS) {
    const label = document.createElement('label');
    label.className = 'mount';
    const input = document.createElement('input');
    input.type = 'radio'; input.name = 'mount'; input.value = m.id; input.checked = m.id === state.mount;
    input.addEventListener('change', () => { if (input.checked) setMount(m.id); });
    const icon = document.createElement('span');
    icon.className = 'm-icon';
    icon.innerHTML = m.id === 'custom' ? CUSTOM_ICON : MOUNT_ICON;
    const text = document.createElement('span');
    text.className = 'm-text';
    const name = document.createElement('span'); name.className = 'm-name'; name.textContent = t('mount.' + m.id);
    const dim = document.createElement('span'); dim.className = 'm-dim';
    dim.textContent = m.id === 'custom' ? state.customW + ' × ' + state.customH : m.w + ' × ' + m.h;
    if (m.id === 'custom') dim.id = 'custom-dim';
    text.append(name, dim);
    label.append(input, icon, text);
    box.appendChild(label);
  }
  $('custom').hidden = state.mount !== 'custom';
  $('cw').value = state.customW; $('ch').value = state.customH;
}
function setMount(id) {
  state.mount = id;
  $('custom').hidden = id !== 'custom';
  if (id !== 'custom') setBlockMode(false);
  renderBlockUi();
  hoverIdx = -1;
  persist(); layoutBoard(); scheduleSolve(0);
}
function onCustomInput() {
  const w = clampInt($('cw').value, 2, 20, null), h = clampInt($('ch').value, 2, 20, null);
  if (w == null || h == null) return;
  state.customW = w; state.customH = h;
  const d = $('custom-dim'); if (d) d.textContent = w + ' × ' + h;
  persist(); layoutBoard(); scheduleSolve();
}
function setBlockMode(on) {
  blockMode = !!on && state.mount === 'custom';
  boardCv.tabIndex = blockMode ? 0 : -1;
  boardCv.classList.toggle('editing', blockMode);
  if (blockMode) { hoverIdx = -1; boardCv.setAttribute('role', 'application'); } else boardCv.setAttribute('role', 'img');
  renderBlockUi(); drawBoard();
}
function renderBlockUi() {
  const btn = $('block-btn');
  btn.setAttribute('aria-pressed', String(blockMode));
  $('block-hint').hidden = !blockMode;
  $('unblock-btn').hidden = !blockedRows().some(Boolean);
  if (blockMode) {
    const { x, y } = blockCursor;
    const on = (blockedRows()[y] >> x) & 1;
    boardCv.setAttribute('aria-label', t('block.aria', { w: dims().W, h: dims().H, x: x + 1, y: y + 1, state: on ? 'blocked' : 'open' }));
  }
}
function toggleBlocked(x, y) {
  const { W, H } = dims();
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  state.blocked[y] = (state.blocked[y] ^ (1 << x)) & ((1 << 20) - 1);
  hoverIdx = -1;
  persist(); renderBlockUi(); drawBoard(); scheduleSolve();
}
function onBoardKey(e) {
  if (!blockMode) return;
  const { W, H } = dims(), c = blockCursor;
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (moves[e.key]) {
    c.x = Math.max(0, Math.min(W - 1, c.x + moves[e.key][0]));
    c.y = Math.max(0, Math.min(H - 1, c.y + moves[e.key][1]));
    e.preventDefault(); renderBlockUi(); drawBoard();
  } else if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault(); toggleBlocked(c.x, c.y);
  } else if (e.key === 'Escape') {
    // Leave editing only; the page-wide Escape (stop the search) must not also fire.
    e.preventDefault(); e.stopPropagation();
    setBlockMode(false); $('block-btn').focus();
  }
}
function onCustomCommit(e) { const el = e.target; el.value = clampInt(el.value, 2, 20, el.id === 'cw' ? state.customW : state.customH); onCustomInput(); }

/* ================= Inventory grid ================= */
function buildGrid() {
  invGrid.textContent = '';
  tiles = SHAPES.map(() => []);
  TIERS.forEach((tier, ti) => {
    const h = document.createElement('div');
    h.className = 'tier-h'; h.style.setProperty('--t', ti);
    h.innerHTML = '<span class="sw' + (tier.dots ? ' dots' : '') + '" style="background:' + tier.dark + ';--sw-base:' + tier.base + '"></span><span class="name"></span>';
    h.querySelector('.name').textContent = tierName(ti);
    h.dataset.t = ti;
    invGrid.appendChild(h);
  });
  SHAPES.forEach((shape, si) => {
    TIERS.forEach((tier, ti) => {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.style.setProperty('--s', si); cell.style.setProperty('--t', ti);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'tile';
      b.dataset.s = si; b.dataset.t = ti;
      b.tabIndex = si === 0 && ti === 0 ? 0 : -1;
      const cv = document.createElement('canvas');
      cv.setAttribute('aria-hidden', 'true');
      b.appendChild(cv);
      const badge = document.createElement('span'); badge.className = 'badge';
      const minus = document.createElement('button');
      minus.type = 'button'; minus.className = 'minus'; minus.textContent = '−';
      minus.dataset.s = si; minus.dataset.t = ti;
      minus.tabIndex = -1; // keyboard users press − on the tile itself
      const n = document.createElement('span'); n.className = 'n'; n.setAttribute('aria-hidden', 'true');
      badge.append(minus, n);
      cell.append(b, badge);
      invGrid.appendChild(cell);
      tiles[si][ti] = b;
    });
  });
  refreshTiles();
}
function refreshTiles() {
  SHAPES.forEach((_, si) => TIERS.forEach((__, ti) => updateTile(si, ti)));
  updateTotals();
}
function updateTile(si, ti) {
  const b = tiles[si][ti], n = state.counts[si][ti], cell = b.parentNode;
  cell.dataset.n = n;
  cell.querySelector('.n').textContent = n;
  b.setAttribute('aria-label', t('tile.aria', { shape: shapeName(si), tier: tierName(ti), n }));
  cell.querySelector('.minus').setAttribute('aria-label', t('minus.aria', { shape: shapeName(si), tier: tierName(ti) }));
}
function updateTotals() {
  const n = totalPieces();
  $('inv-total').textContent = n === 1 ? '1 piece' : fmt(n) + ' pieces';
  $('undo').disabled = undoStack.length === 0;
  $('clear').disabled = n === 0;
}
let tileSize = 0;
function drawTiles() {
  const b = tiles[0] && tiles[0][0];
  if (!b) return;
  const size = Math.max(20, Math.floor(b.clientWidth - 10));
  if (size === tileSize) return;
  tileSize = size;
  SHAPES.forEach((_, si) => TIERS.forEach((__, ti) => drawShapeFit(tiles[si][ti].querySelector('canvas'), si, ti, size, size, 0.84)));
}
function pushHistory() {
  undoStack.push(state.counts.map((r) => r.slice()));
  if (undoStack.length > 100) undoStack.shift();
}
function change(si, ti, d) {
  const v = Math.max(0, Math.min(99, state.counts[si][ti] + d));
  if (v === state.counts[si][ti]) return;
  pushHistory();
  state.counts[si][ti] = v;
  afterInventoryChange([[si, ti]]);
}
function setCount(si, ti, v) {
  v = Math.max(0, Math.min(99, v));
  if (v === state.counts[si][ti]) return;
  pushHistory();
  state.counts[si][ti] = v;
  afterInventoryChange([[si, ti]]);
}
function afterInventoryChange(changed) {
  if (changed) changed.forEach(([s, ti]) => updateTile(s, ti)); else refreshTiles();
  updateTotals(); persist(); scheduleSolve();
}
function undo() {
  if (!undoStack.length) return;
  state.counts = undoStack.pop();
  afterInventoryChange(null);
}
function isNarrowGrid() { return invGrid.clientWidth < 480; }
let typed = { tile: null, at: 0, val: '' };
function onGridKey(e) {
  const b = e.target.closest('.tile');
  if (!b) return;
  const si = +b.dataset.s, ti = +b.dataset.t;
  let ns = si, nt = ti;
  const narrow = isNarrowGrid();
  switch (e.key) {
    case 'ArrowRight': narrow ? ns++ : nt++; break;
    case 'ArrowLeft': narrow ? ns-- : nt--; break;
    case 'ArrowDown': narrow ? nt++ : ns++; break;
    case 'ArrowUp': narrow ? nt-- : ns--; break;
    case 'Home': narrow ? (ns = 0) : (nt = 0); break;
    case 'End': narrow ? (ns = SHAPES.length - 1) : (nt = TIERS.length - 1); break;
    case '+': case '=': change(si, ti, 1); e.preventDefault(); return;
    case '-': case '_': case 'Backspace': case 'Delete': change(si, ti, -1); e.preventDefault(); return;
    default:
      if (/^[0-9]$/.test(e.key)) {
        const now = Date.now();
        typed.val = typed.tile === b && now - typed.at < 900 ? (typed.val + e.key).slice(-2) : e.key;
        typed.tile = b; typed.at = now;
        setCount(si, ti, parseInt(typed.val, 10));
        e.preventDefault();
      }
      return;
  }
  e.preventDefault();
  ns = Math.max(0, Math.min(SHAPES.length - 1, ns));
  nt = Math.max(0, Math.min(TIERS.length - 1, nt));
  focusTile(ns, nt);
}
function focusTile(si, ti) {
  tiles.forEach((row) => row.forEach((x) => { x.tabIndex = -1; }));
  tiles[si][ti].tabIndex = 0;
  tiles[si][ti].focus();
}
function onGridClick(e) {
  const m = e.target.closest('.minus');
  if (m) {
    const si = +m.dataset.s, ti = +m.dataset.t;
    change(si, ti, -1);
    // The pill hides at zero; keep focus on the piece instead of losing it.
    if (state.counts[si][ti] === 0 && document.activeElement === m) focusTile(si, ti);
    return;
  }
  const b = e.target.closest('.tile');
  if (!b) return;
  const si = +b.dataset.s, ti = +b.dataset.t;
  tiles.forEach((row) => row.forEach((x) => { x.tabIndex = -1; }));
  b.tabIndex = 0;
  change(si, ti, e.shiftKey ? -1 : 1);
}
function onGridContext(e) {
  const b = e.target.closest('.cell')?.querySelector('.tile');
  if (!b) return;
  e.preventDefault();
  change(+b.dataset.s, +b.dataset.t, -1);
}

/* ================= Board ================= */
let boardCtx = null, cellPx = 40, gutterPx = 18, hoverIdx = -1;
let current = null;   // { key, result, hints, limit }
let busy = null;      // { key, progress }
let failure = null;   // error message
function viewResult() {
  const { W, H } = dims();
  // While searching, show the best layout found so far.
  if (busy && busy.progress && busy.progress.result && busy.key === stateKey()) return busy.progress.result;
  return current && current.result && current.result.W === W && current.result.H === H ? current.result : null;
}
function layoutBoard() {
  const { W, H } = dims();
  const avail = Math.max(120, boardWrap.clientWidth);
  gutterPx = Math.max(14, Math.min(22, Math.round(avail / (W + 1) * 0.42)));
  let cell = Math.floor((avail - gutterPx) / W);
  const maxH = Math.max(220, Math.min(560, Math.round(window.innerHeight * 0.62)));
  cell = Math.min(cell, Math.floor(maxH / H), 64);
  cellPx = Math.max(12, cell);
  boardCtx = setupCanvas(boardCv, gutterPx + W * cellPx, H * cellPx);
  drawBoard();
}
function drawTick(c, x, y, s, color) {
  c.strokeStyle = color; c.lineWidth = Math.max(2, s * 0.14); c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(x - s * 0.32, y); c.lineTo(x - s * 0.08, y + s * 0.24); c.lineTo(x + s * 0.34, y - s * 0.26); c.stroke();
}
function drawBoard() {
  if (!boardCtx) return;
  const c = boardCtx, { W, H } = dims(), G = gutterPx, s = cellPx;
  const bw = W * s, bh = H * s;
  c.clearRect(0, 0, G + bw, bh);
  c.fillStyle = '#0a0d17';
  if (typeof c.roundRect === 'function') { c.beginPath(); c.roundRect(G, 0, bw, bh, 8); c.fill(); } else c.fillRect(G, 0, bw, bh);
  c.strokeStyle = '#1c2136'; c.lineWidth = 1;
  for (let x = 1; x < W; x++) { c.beginPath(); c.moveTo(G + x * s + 0.5, 0); c.lineTo(G + x * s + 0.5, bh); c.stroke(); }
  for (let y = 1; y < H; y++) { c.beginPath(); c.moveTo(G, y * s + 0.5); c.lineTo(G + bw, y * s + 0.5); c.stroke(); }
  const blocked = blockedRows();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!((blocked[y] >> x) & 1)) continue;
      const px = G + x * s, py = y * s;
      c.fillStyle = '#05070d'; c.fillRect(px + 1, py + 1, s - 1, s - 1);
      c.save(); c.beginPath(); c.rect(px + 1, py + 1, s - 1, s - 1); c.clip();
      c.strokeStyle = '#3a4266'; c.lineWidth = 1.5;
      for (let d = -s; d < s; d += Math.max(5, s / 4)) { c.beginPath(); c.moveTo(px + d, py + s); c.lineTo(px + d + s, py); c.stroke(); }
      c.restore();
    }
  }
  const res = viewResult();
  if (res) {
    const full = new Set(res.rows);
    c.fillStyle = 'rgba(241,196,15,0.06)';
    for (const y of full) c.fillRect(G, y * s, bw, s);
    const ts = Math.min(G, s) * 0.9;
    for (const y of full) drawTick(c, G / 2 - 1, y * s + s / 2, ts, '#58d68d');
    res.placements.forEach((p, i) => drawPiece(c, p.cells, TIERS[p.t], s, G, 0, p.active ? 1 : 0.38));
    if (hoverIdx >= 0 && res.placements[hoverIdx]) {
      const set = new Set(res.placements[hoverIdx].cells.map((q) => q[0] + ',' + q[1]));
      c.strokeStyle = '#ffffff'; c.lineWidth = 2;
      for (const [x, y] of res.placements[hoverIdx].cells) {
        const px = G + x * s, py = y * s;
        c.beginPath();
        if (!set.has(x + ',' + (y - 1))) { c.moveTo(px, py + 1); c.lineTo(px + s, py + 1); }
        if (!set.has(x + ',' + (y + 1))) { c.moveTo(px, py + s - 1); c.lineTo(px + s, py + s - 1); }
        if (!set.has((x - 1) + ',' + y)) { c.moveTo(px + 1, py); c.lineTo(px + 1, py + s); }
        if (!set.has((x + 1) + ',' + y)) { c.moveTo(px + s - 1, py); c.lineTo(px + s - 1, py + s); }
        c.stroke();
      }
    }
  }
  if (blockMode && document.activeElement === boardCv) {
    c.strokeStyle = '#ffffff'; c.lineWidth = 2;
    c.strokeRect(G + blockCursor.x * s + 1.5, blockCursor.y * s + 1.5, s - 3, s - 3);
  }
  boardCv.classList.toggle('stale', !busy && !!(current && current.key !== stateKey() && totalPieces() > 0));
  if (!blockMode) {
    boardCv.setAttribute('aria-label', res && res.k > 0
      ? t('board.aria', { w: W, h: H, k: res.k, v: res.value })
      : t('board.aria_empty', { w: W, h: H }));
  }
}
function placementAt(e) {
  const res = viewResult();
  if (!res) return -1;
  const r = boardCv.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left - gutterPx) / cellPx), y = Math.floor((e.clientY - r.top) / cellPx);
  return res.placements.findIndex((p) => p.cells.some((q) => q[0] === x && q[1] === y));
}
function cellAt(e) {
  const r = boardCv.getBoundingClientRect();
  return { x: Math.floor((e.clientX - r.left - gutterPx) / cellPx), y: Math.floor((e.clientY - r.top) / cellPx) };
}
function setHover(i) {
  if (blockMode) i = -1;
  if (i === hoverIdx) return;
  hoverIdx = i;
  drawBoard();
  renderHoverInfo();
}
function renderHoverInfo() {
  const res = viewResult();
  const p = res && hoverIdx >= 0 ? res.placements[hoverIdx] : null;
  if (!p) { hoverInfo.textContent = res && res.placements.length ? t('hover.idle') : ''; return; }
  hoverInfo.textContent = t(p.active ? 'hover.active' : 'hover.filler', { shape: shapeName(p.s), tier: tierName(p.t), v: TIERS[p.t].v });
}

/* ================= Solver plumbing =================
   Each solve runs in a fresh worker (worker.js). The WebAssembly engine is compiled
   once here and handed to every worker, so starting one takes about a millisecond.
   A running search can't read messages, so cancelling means terminating the worker;
   replies from an older run are dropped by run number (solveSeq). */
let worker = null, solveSeq = 0, solveTimer = 0, workersOk = typeof Worker === 'function';
let engineName = '', stoppedKey = null;
const INLINE_LIMIT = 2500;
const cache = new Map();
let modulePromise = null;
function getModule() {
  if (!modulePromise) {
    modulePromise = (async () => {
      if (typeof WebAssembly !== 'object') return null;
      try {
        if (WebAssembly.compileStreaming) return await WebAssembly.compileStreaming(fetch('solver.wasm'));
      } catch (e) { /* wrong MIME type or no streaming: compile from bytes below */ }
      try {
        const r = await fetch('solver.wasm');
        if (!r.ok) return null;
        return await WebAssembly.compile(await r.arrayBuffer());
      } catch (e) { return null; }
    })();
  }
  return modulePromise;
}
// Main-thread fallback for pages where workers are blocked: the JS engine, short budget.
let inlineSolver = null;
function loadInline() {
  if (!inlineSolver) {
    inlineSolver = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'solver-fallback.js';
      s.onload = () => resolve({ solveAll: window.solveAll, findHints: window.findHints });
      s.onerror = () => reject(new Error('could not load the solver'));
      document.head.appendChild(s);
    });
  }
  return inlineSolver;
}
function stopWorker() { if (worker) { worker.terminate(); worker = null; } }
function solveRequest(limit) {
  const { W, H } = dims();
  return { counts: state.counts.map((r) => r.slice()), W, H, priority: state.priority, timeLimit: limit, blocked: blockedRows() };
}
function spawnWorker(seq, onMsg, onError) {
  const w = new Worker('worker.js');
  w.onmessage = (e) => { if (seq === solveSeq && e.data && e.data.id === seq) onMsg(e.data); };
  w.onerror = (e) => { e.preventDefault(); if (seq === solveSeq) onError(e.message || 'worker error'); };
  return w;
}
function scheduleSolve(delay) {
  clearTimeout(solveTimer);
  solveSeq++; stopWorker();
  if (totalPieces() > 0) { busy = { key: stateKey(), progress: null, limit: DEFAULT_LIMIT, started: performance.now() }; renderResult(); drawBoard(); }
  solveTimer = setTimeout(() => startSolve(DEFAULT_LIMIT, false), delay == null ? 280 : delay);
}
function startSolve(limit, force) {
  clearTimeout(solveTimer);
  stopWorker();
  failure = null; stoppedKey = null;
  const key = stateKey(), seq = ++solveSeq;
  if (totalPieces() === 0) { busy = null; current = null; renderAll(); return; }
  const hit = cache.get(key);
  const req = solveRequest(limit);
  if (hit && !force && (hit.result.proven || hit.limit >= limit)) {
    busy = null; current = hit; renderAll();
    if (hit.hints === undefined) startHints(hit, req, seq);
    return;
  }
  busy = { key, progress: null, limit, started: performance.now() };
  renderResult(); drawBoard();
  let used = limit, mine = null;
  // Rank by the priority this solve ran with; a proven result always ranks at least as high.
  const rank = (r) => (req.priority === 'value' ? [r.value, r.k] : [r.k, r.value]);
  const onMsg = (d) => {
    if (seq !== solveSeq) return;
    if (d.type === 'PROGRESS') { if (busy) { busy.progress = d; renderProgress(); } }
    else if (d.type === 'RESULT') {
      if (d.engine) engineName = d.engine;
      const prev = cache.get(key);
      const a = rank(d.result), b = prev && rank(prev.result);
      const better = !b || a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]);
      mine = d.result;
      current = better ? { key, result: d.result, hints: undefined, limit: used } : Object.assign({}, prev, { limit: Math.max(prev.limit, used) });
      cache.set(key, current);
      if (cache.size > 60) cache.delete(cache.keys().next().value);
      busy = null; hoverIdx = -1;
      renderAll();
      announce();
    } else if (d.type === 'HINTS') {
      if (current && current.key === key && current.result === mine) { current.hints = d.hints; renderHint(); }
      stopWorker();
    } else if (d.type === 'ERROR') { fail(d.message); }
  };
  getModule().then((module) => {
    if (seq !== solveSeq) return;
    try {
      if (!workersOk) throw new Error('workers unavailable');
      worker = spawnWorker(seq, onMsg, fail);
      worker.postMessage({ type: 'START_SOLVE', id: seq, module, req, wantHints: true });
    } catch (err) {
      // Workers unavailable (sandboxed page): solve here with the JS engine, short budget, no hints.
      workersOk = false; worker = null;
      used = Math.min(limit, INLINE_LIMIT);
      if (req.blocked.some(Boolean)) { fail(t('tel.engine_js')); return; }
      loadInline().then((js) => {
        setTimeout(() => {
          if (seq !== solveSeq) return;
          try {
            const r = js.solveAll(Object.assign({}, req, { timeLimit: used }));
            engineName = 'JavaScript';
            onMsg({ type: 'RESULT', result: r });
            onMsg({ type: 'HINTS', hints: null });
          } catch (e2) { fail(String((e2 && e2.message) || e2)); }
        }, 20);
      }, (e3) => fail(String(e3.message)));
    }
  });
}
// Stop: keep the best layout found so far (marked as not proven).
function stopSearch() {
  if (!busy) return;
  const key = busy.key, p = busy.progress;
  const elapsed = p ? p.elapsed : Math.round(performance.now() - busy.started);
  solveSeq++; stopWorker(); clearTimeout(solveTimer);
  busy = null; hoverIdx = -1;
  if (p && p.result && key === stateKey()) {
    current = { key, result: Object.assign({}, p.result, { proven: false, elapsed }), hints: null, limit: 0 };
    cache.set(key, current);
  } else {
    stoppedKey = key;
  }
  renderAll(); announce();
  $('res-status').focus();
}
// Hints for a cached layout whose hint search was cut short.
function startHints(entry, req, seq) {
  if (req.priority === 'value' || !workersOk) { entry.hints = null; renderHint(); return; }
  getModule().then((module) => {
    if (seq !== solveSeq) return;
    try {
      worker = spawnWorker(seq, (d) => {
        if (d.type !== 'HINTS') return;
        entry.hints = d.hints;
        if (current === entry) renderHint();
        stopWorker();
      }, () => { entry.hints = null; renderHint(); stopWorker(); });
      worker.postMessage({ type: 'START_HINTS', id: seq, module, req, k: entry.result.k });
    } catch (e) { entry.hints = null; renderHint(); }
  });
}
function fail(msg) { stopWorker(); busy = null; failure = msg; renderResult(); drawBoard(); }

/* ================= Result rendering ================= */
function renderAll() { layoutBoardIfNeeded(); drawBoard(); renderResult(); renderHoverInfo(); }
// Cheap per-tick update while a search runs: board, score and telemetry only.
function renderProgress() {
  const res = viewResult();
  $('res-big').textContent = res ? res.k : 0;
  drawBoard(); renderStatus(); renderMobileBar();
}
const fmtCount = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));
function renderTelemetry() {
  const box = $('telemetry');
  if (!busy) { box.hidden = true; return; }
  box.hidden = false;
  const p = busy.progress;
  const elapsed = p ? p.elapsed : Math.round(performance.now() - busy.started);
  $('tel-line').textContent = t('tel.line', {
    n: fmtCount(p ? p.nodes : 0), rate: fmtCount(p ? p.nodesPerSec : 0),
    t: (elapsed / 1000).toFixed(1), limit: Math.round(busy.limit / 1000),
  });
  const note = $('tel-note');
  const msg = p && p.phase === 2 ? t('tel.dive') : engineName === 'JavaScript' ? t('tel.engine_js') : '';
  note.textContent = msg; note.hidden = !msg;
}
let lastDims = '';
function layoutBoardIfNeeded() { const { W, H } = dims(); const k = W + 'x' + H + ':' + boardWrap.clientWidth; if (k !== lastDims) { lastDims = k; layoutBoard(); } }
function renderStatus() {
  const el = $('res-status');
  el.className = 'res-status';
  el.textContent = '';
  if (failure) { el.classList.add('warn'); el.textContent = t('res.error', { msg: failure }); return; }
  if (totalPieces() === 0) { el.classList.add('muted'); el.textContent = t('res.empty'); return; }
  renderTelemetry();
  if (busy) {
    el.classList.add('muted');
    const sp = document.createElement('span'); sp.className = 'spinner'; sp.setAttribute('aria-hidden', 'true');
    const p = busy.progress;
    const txt = p && p.bestValue >= 0 ? t('res.progress', { k: p.bestK, v: p.bestValue }) : t('res.searching');
    el.append(sp, document.createTextNode(txt));
    return;
  }
  const res = viewResult();
  if (!res) {
    if (stoppedKey && stoppedKey === stateKey()) {
      el.classList.add('warn');
      el.append(document.createTextNode(t('res.stopped_empty') + ' '));
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = t('res.again');
      b.addEventListener('click', () => { startSolve(DEFAULT_LIMIT, true); el.focus(); });
      el.appendChild(b);
    }
    return;
  }
  if (res.k === 0) {
    el.classList.add('warn');
    el.textContent = zeroText(res);
    return;
  }
  if (res.proven) { el.classList.add('ok'); el.textContent = t('res.proven'); }
  else {
    el.classList.add('warn');
    el.append(document.createTextNode(t('res.unproven', { s: Math.round(res.elapsed / 1000) }) + ' '));
    if (workersOk && (!current || current.limit < LONG_LIMIT)) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = t('res.keep');
      b.addEventListener('click', () => { startSolve(LONG_LIMIT, true); el.focus(); });
      el.appendChild(b);
    }
  }
}
function zeroText(res) { return res.N * 4 < res.W ? t('res.zero_cells', { w: res.W, c: res.N * 4 }) : t('res.zero_shape'); }
function renderResult() {
  const { H } = dims();
  const res = viewResult();
  const fresh = !!(res && !busy && current && current.key === stateKey());
  $('res-big').textContent = res ? res.k : 0;
  $('res-of').textContent = t('res.of', { h: countableRows() });
  renderStatus();
  const show = !!(res && res.k > 0 && fresh && !failure);
  $('res-stats').hidden = !show;
  $('res-tiers').hidden = !show;
  $('res-unused').hidden = true;
  if (show) {
    const active = res.placements.filter((p) => p.active).length;
    const placed = res.placements.length;
    $('st-value').textContent = res.value;
    $('st-active').textContent = active;
    $('st-filler').textContent = placed - active;
    $('st-filler').classList.toggle('warn', placed - active > 0);
    $('st-unused').textContent = res.N - placed;
    const tiersEl = $('res-tiers');
    tiersEl.textContent = '';
    const lbl = document.createElement('span'); lbl.className = 'lbl'; lbl.textContent = t('res.tiers');
    tiersEl.appendChild(lbl);
    res.activeByTier.forEach((n, ti) => {
      if (!n) return;
      const chip = document.createElement('span'); chip.className = 'chip';
      chip.innerHTML = '<span class="sw' + (TIERS[ti].dots ? ' dots' : '') + '" style="background:' + TIERS[ti].dark + ';--sw-base:' + TIERS[ti].base + '"></span>';
      chip.appendChild(document.createTextNode(tierName(ti) + ' ' + n));
      tiersEl.appendChild(chip);
    });
    const list = $('unused-list');
    list.textContent = '';
    let any = false;
    res.leftover.forEach((row, si) => row.forEach((n, ti) => {
      if (!n) return;
      any = true;
      const it = document.createElement('span'); it.className = 'unused-item';
      it.title = shapeName(si) + ' (' + tierName(ti) + ')';
      const cv = document.createElement('canvas');
      cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', it.title);
      it.append(cv, document.createTextNode('×' + n));
      list.appendChild(it);
      drawShapeFit(cv, si, ti, 30, 30, 0.8);
    }));
    $('res-unused').hidden = !any;
  }
  renderHint();
  renderMobileBar();
}
function renderHint() {
  const el = $('res-hint');
  const res = viewResult();
  el.hidden = true; el.className = 'res-hint';
  if (!res || failure || busy || current.key !== stateKey()) return;
  const hints = current.hints;
  if (res.k >= countableRows()) return;
  if (hints === undefined) { el.hidden = false; el.classList.add('muted'); el.textContent = t('hint.checking'); return; }
  if (!hints) return;
  if (hints.shapes.length === SHAPES.length) {
    el.textContent = t('hint.any', { m: hints.m, pieceWord: pieceWord(hints.m), rowsPhrase: rowsPhrase(hints.target) });
  } else if (hints.shapes.length) {
    const names = hints.shapes.map((s) => t('shapeh.' + SHAPES[s].id));
    const shapes = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' ' + t('or') + ' ' + names[names.length - 1];
    el.textContent = t('hint.add', { m: hints.m, shapes, pieceWord: pieceWord(hints.m), rowsPhrase: rowsPhrase(hints.target) });
  } else if (hints.m > 6) {
    el.textContent = t('hint.many', { m: hints.m });
  } else if (!hints.unknown.length) {
    el.classList.add('muted');
    el.textContent = t('hint.none', { m: hints.m });
  } else return;
  el.hidden = false;
}
let resultVisible = true;
function renderMobileBar() {
  const bar = $('mobile-bar');
  const res = viewResult();
  const { H } = dims();
  const show = !resultVisible && totalPieces() > 0;
  bar.classList.toggle('show', show);
  const txt = $('mb-txt');
  txt.innerHTML = '';
  if (busy) { const sp = document.createElement('span'); sp.className = 'spinner'; sp.setAttribute('aria-hidden', 'true'); txt.appendChild(sp); }
  const span = document.createElement('span');
  span.innerHTML = t('mb.text', { k: res ? res.k : 0, h: countableRows(), v: res ? res.value : 0 });
  txt.appendChild(span);
}
function announce() {
  const res = viewResult();
  if (!res) return;
  $('announcer').textContent = res.k > 0 ? t('board.aria', { w: res.W, h: res.H, k: res.k, v: res.value }) : zeroText(res);
}

/* ================= Toasts ================= */
function toast(msg, action) {
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  const m = document.createElement('span'); m.className = 'msg'; m.textContent = msg;
  el.appendChild(m);
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = action.label;
    b.addEventListener('click', () => { action.run(); close(); });
    el.appendChild(b);
  }
  const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.setAttribute('aria-label', t('toast.close')); x.textContent = '×';
  x.addEventListener('click', () => close());
  el.appendChild(x);
  box.appendChild(el);
  $('announcer').textContent = msg + (action ? ' ' + action.label + '.' : '');
  let timer = setTimeout(tryClose, action ? 9000 : 5000);
  function tryClose() { if (el.contains(document.activeElement)) { timer = setTimeout(tryClose, 2000); return; } close(); }
  function close() { clearTimeout(timer); const hadFocus = el.contains(document.activeElement); el.remove(); if (hadFocus) invCard.focus(); }
}

/* ================= Actions ================= */
function clearAll() {
  const n = totalPieces();
  if (!n) return;
  pushHistory();
  state.counts = zeroCounts();
  afterInventoryChange(null);
  toast(t('toast.cleared', { n }), { label: t('btn.undo'), run: undo });
}
async function shareLink() {
  updateHash();
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    toast(t('toast.copied'));
  } catch (e) { toast(t('toast.copy_failed')); }
}
function saveImage() {
  const { W, H } = dims();
  boardCv.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'survivorio-mount-' + W + 'x' + H + '.png';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}

/* ================= i18n ================= */
function applyI18n() {
  document.title = t('app.title');
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  $('toasts').setAttribute('aria-label', 'Notifications');
  document.querySelectorAll('.mount').forEach((label, i) => { label.querySelector('.m-name').textContent = t('mount.' + MOUNTS[i].id); });
  document.querySelectorAll('.tier-h').forEach((h) => { h.querySelector('.name').textContent = tierName(+h.dataset.t); });
  if (tiles.length) refreshTiles();
  renderAll();
}

/* ================= Wiring ================= */
function init() {
  loadSaved();
  // A shared link overrides the saved pieces; keep the saved ones one Undo away.
  const saved = state.counts.map((r) => r.slice());
  const fromLink = readHash();
  const sameAsSaved = JSON.stringify(saved) === JSON.stringify(state.counts);
  if (fromLink && !sameAsSaved && saved.some((r) => r.some((c) => c > 0))) undoStack.push(saved);
  buildMounts();
  buildGrid();
  document.querySelector('input[name="prio"][value="' + state.priority + '"]').checked = true;

  document.querySelectorAll('input[name="prio"]').forEach((r) => r.addEventListener('change', () => { if (r.checked) { state.priority = r.value; persist(); scheduleSolve(0); } }));
  $('cw').addEventListener('input', onCustomInput); $('ch').addEventListener('input', onCustomInput);
  $('cw').addEventListener('change', onCustomCommit); $('ch').addEventListener('change', onCustomCommit);
  invGrid.addEventListener('click', onGridClick);
  invGrid.addEventListener('keydown', onGridKey);
  invGrid.addEventListener('contextmenu', onGridContext);
  $('undo').addEventListener('click', undo);
  $('clear').addEventListener('click', clearAll);
  $('share').addEventListener('click', shareLink);
  $('save-img').addEventListener('click', saveImage);
  $('mb-btn').addEventListener('click', () => { boardWrap.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); }
  });
  boardCv.addEventListener('pointermove', (e) => setHover(placementAt(e)));
  boardCv.addEventListener('pointerdown', (e) => setHover(placementAt(e)));
  boardCv.addEventListener('click', (e) => {
    if (!blockMode) return;
    const { x, y } = cellAt(e);
    blockCursor = { x: Math.max(0, x), y: Math.max(0, y) };
    toggleBlocked(x, y);
  });
  boardCv.addEventListener('keydown', onBoardKey);
  boardCv.addEventListener('focus', () => { if (blockMode) drawBoard(); });
  boardCv.addEventListener('blur', () => { if (blockMode) drawBoard(); });
  $('block-btn').addEventListener('click', () => setBlockMode(!blockMode));
  $('unblock-btn').addEventListener('click', () => {
    state.blocked = Array(20).fill(0);
    persist(); renderBlockUi(); drawBoard(); scheduleSolve(0);
    $('block-btn').focus();
  });
  $('stop-btn').addEventListener('click', stopSearch);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && busy && !blockMode) stopSearch(); });
  boardCv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') setHover(-1); });

  new ResizeObserver(() => { lastDims = ''; layoutBoardIfNeeded(); }).observe(boardWrap);
  new ResizeObserver(() => requestAnimationFrame(drawTiles)).observe(invGrid);
  new IntersectionObserver((entries) => { resultVisible = entries[0].isIntersecting; renderMobileBar(); }, { threshold: 0 }).observe($('result'));

  window.addEventListener('hashchange', () => {
    const before = state.counts.map((r) => r.slice());
    if (!readHash()) return;
    if (JSON.stringify(before) !== JSON.stringify(state.counts)) { undoStack.push(before); if (undoStack.length > 100) undoStack.shift(); }
    buildMounts();
    if (state.mount !== 'custom') setBlockMode(false);
    renderBlockUi();
    document.querySelector('input[name="prio"][value="' + state.priority + '"]').checked = true;
    hoverIdx = -1;
    refreshTiles(); updateTotals(); persist(); layoutBoard(); scheduleSolve(0);
    toast(t('toast.loaded'), undoStack.length ? { label: t('btn.undo'), run: undo } : null);
  });

  applyI18n();
  renderBlockUi();
  getModule(); // start compiling the engine right away
  updateHash();
  if (fromLink && !sameAsSaved) toast(t('toast.loaded'), undoStack.length ? { label: t('btn.undo'), run: undo } : null);
  startSolve(DEFAULT_LIMIT, false);
}
init();
})();
