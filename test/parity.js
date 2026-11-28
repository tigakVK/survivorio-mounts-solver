// Parity check: the WebAssembly solver against the JS solver it replaces.
// Usage: node test/parity.js [--bench] [--quick]
//  - every WASM layout is re-scored from scratch (no overlaps, on the board, off
//    blocked cells, no more pieces than owned, claimed rows and value hold);
//  - wherever both solvers prove their answer, rows and value must be equal;
//  - wherever the JS solver proves its answer, the WASM one must match or beat it.
// Exits with status 1 on any failure.
const fs = require('fs');
const path = require('path');
const js = require(path.join(__dirname, '../web/solver-fallback.js'));

const NS = 5, NT = 7, VALUES = [7, 6, 5, 4, 3, 2, 1];
const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const BENCH = args.includes('--bench');

function loadWasm() {
  const bytes = fs.readFileSync(path.join(__dirname, '../web/solver.wasm'));
  let memory = null;
  const { performance } = require('perf_hooks');
  const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    env: { now_ms: () => performance.now(), progress: () => {} },
  });
  memory = inst.exports.memory;
  const view = (ptr, len) => new Int32Array(memory.buffer, ptr, len);
  function write(req) {
    const input = view(inst.exports.input_ptr(), 64);
    input.fill(0);
    input[0] = req.W; input[1] = req.H; input[2] = req.priority === 'value' ? 1 : 0; input[3] = req.timeLimit;
    for (let s = 0; s < NS; s++) for (let t = 0; t < NT; t++) input[4 + s * NT + t] = req.counts[s][t];
    for (let y = 0; y < req.H; y++) input[39 + y] = (req.blocked && req.blocked[y]) | 0;
  }
  return {
    solve(req) {
      write(req);
      const len = inst.exports.solve();
      const o = view(inst.exports.output_ptr(), len).slice();
      const pieces = [];
      for (let i = 0; i < o[8]; i++) {
        const b = 9 + i * 7;
        pieces.push({ s: o[b], t: o[b + 1], active: o[b + 2] === 1, cells: [o[b + 3], o[b + 4], o[b + 5], o[b + 6]] });
      }
      return { k: o[0], value: o[1], proven: o[2] === 1, nodes: o[3] >>> 0, elapsed: o[5], rowMask: o[7], pieces };
    },
    hints(req, k) {
      write(req);
      const len = inst.exports.hints(k);
      const o = Array.from(view(inst.exports.output_ptr(), len));
      if (o[0] === -1) return null;
      const n = o[2];
      return { target: o[0], m: o[1], shapes: o.slice(3, 3 + n), unknown: o.slice(4 + n, 4 + n + o[3 + n]) };
    },
  };
}

// Re-scores a WASM layout from scratch. Returns an error message or null.
function validate(req, r) {
  const { W, H } = req;
  const grid = new Uint8Array(W * H);
  const used = req.counts.map((row) => row.map(() => 0));
  const blockedAt = (c) => (((req.blocked && req.blocked[(c / W) | 0]) | 0) >> (c % W)) & 1;
  for (const p of r.pieces) {
    used[p.s][p.t]++;
    for (const c of p.cells) {
      if (c < 0 || c >= W * H) return 'cell off the board';
      if (grid[c]) return 'overlap at cell ' + c;
      if (blockedAt(c)) return 'piece on a blocked cell';
      grid[c] = 1;
    }
    const xs = p.cells.map((c) => c % W), ys = p.cells.map((c) => (c / W) | 0);
    if (Math.max(...xs) - Math.min(...xs) > 3 || Math.max(...ys) - Math.min(...ys) > 3) return 'piece wraps around a row edge';
  }
  for (let s = 0; s < NS; s++) for (let t = 0; t < NT; t++) if (used[s][t] > req.counts[s][t]) return 'uses more pieces than owned';
  let full = 0, k = 0;
  for (let y = 0; y < H; y++) {
    let open = 0, filled = 0;
    for (let x = 0; x < W; x++) { const c = y * W + x; if (!blockedAt(c)) { open++; if (grid[c]) filled++; } }
    if (open > 0 && filled === open) { full |= 1 << y; k++; }
  }
  let value = 0;
  for (const p of r.pieces) if (p.cells.every((c) => (full >> ((c / W) | 0)) & 1)) value += VALUES[p.t];
  if (k < r.k) return 'claims ' + r.k + ' rows, only ' + k + ' full';
  if (value < r.value) return 'claims value ' + r.value + ', layout scores ' + value;
  return null;
}

function cases(seed, n) {
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const mounts = [[7, 8], [9, 8], [12, 8]];
  const out = [];
  for (let c = 0; c < n; c++) {
    const [W, H] = mounts[c % 3];
    const priority = c % 2 ? 'value' : 'rows';
    const N = Math.max(1, Math.round((W * H / 4) * (0.4 + rnd() * 1.4)));
    const skew = c % 4 >= 2;
    const shapeW = skew ? [rnd() * 3, rnd(), rnd() * 2, rnd() * 2, rnd() * 3] : [1, 1, 1, 1, 1];
    const sumW = shapeW.reduce((a, b) => a + b, 0);
    const counts = Array.from({ length: NS }, () => Array(NT).fill(0));
    for (let i = 0; i < N; i++) {
      let r = rnd() * sumW, s = 0;
      while (r > shapeW[s] && s < 4) { r -= shapeW[s]; s++; }
      const t = skew ? Math.min(6, Math.floor(6 - Math.sqrt(rnd() * 49))) : Math.floor(rnd() * 7);
      counts[s][t]++;
    }
    out.push({ W, H, priority, counts });
  }
  return out;
}

function customCases(seed, n) {
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const out = [];
  for (let c = 0; c < n; c++) {
    const W = 2 + Math.floor(rnd() * 19), H = 2 + Math.floor(rnd() * 19);
    const N = Math.max(1, Math.round((W * Math.min(H, 6) / 4) * (0.5 + rnd())));
    const counts = Array.from({ length: NS }, () => Array(NT).fill(0));
    for (let i = 0; i < N; i++) counts[Math.floor(rnd() * NS)][Math.floor(rnd() * NT)]++;
    out.push({ W, H, priority: c % 2 ? 'value' : 'rows', counts });
  }
  return out;
}

const wasm = loadWasm();
const LIMIT = QUICK ? 3000 : 10000;
const suites = [
  ['real mounts, seed 7', cases(7, QUICK ? 30 : 120)],
  ['real mounts, seed 99', cases(99, QUICK ? 30 : 120)],
  ['custom boards up to 20x20', customCases(5, QUICK ? 20 : 60)],
];
let failures = 0;
const q = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
for (const [name, list] of suites) {
  const stats = { rows: { js: [], wasm: [], jsUnproven: 0, wasmUnproven: 0 }, value: { js: [], wasm: [], jsUnproven: 0, wasmUnproven: 0 } };
  let better = 0;
  for (const c of list) {
    const req = { counts: c.counts, W: c.W, H: c.H, priority: c.priority, timeLimit: LIMIT };
    const t0 = Date.now();
    const a = js.solveAll(req);
    const jsMs = Date.now() - t0;
    const t1 = Date.now();
    const b = wasm.solve(req);
    const wMs = Date.now() - t1;
    const st = stats[c.priority];
    st.js.push(jsMs); st.wasm.push(wMs);
    if (!a.proven) st.jsUnproven++;
    if (!b.proven) st.wasmUnproven++;
    const bad = validate(req, b);
    const label = c.W + 'x' + c.H + ' ' + c.priority + ' ' + JSON.stringify(c.counts);
    if (bad) { failures++; console.log('INVALID', label, bad); continue; }
    const rank = (r) => (c.priority === 'value' ? [r.value, r.k] : [r.k, r.value]);
    const [ra, rb] = [rank(a), rank(b)];
    const cmp = rb[0] - ra[0] || rb[1] - ra[1];
    if (a.proven && b.proven && cmp !== 0) { failures++; console.log('MISMATCH', label, 'js', a.k, a.value, 'wasm', b.k, b.value); }
    else if (a.proven && cmp < 0) { failures++; console.log('WORSE', label, 'js', a.k, a.value, 'wasm', b.k, b.value, 'wasm proven', b.proven); }
    else if (cmp > 0) better++;
  }
  console.log('\n' + name + ' (' + list.length + ' cases): better than JS in ' + better);
  for (const pr of ['rows', 'value']) {
    const s = stats[pr];
    if (!s.js.length) continue;
    const sum = (v) => v.reduce((x, y) => x + y, 0);
    console.log('  ' + pr.padEnd(5) + ' JS   total ' + String(sum(s.js)).padStart(6) + ' ms, p90 ' + String(q(s.js, 0.9)).padStart(5) + ', max ' + String(Math.max(...s.js)).padStart(5) + ', unproven ' + s.jsUnproven);
    console.log('        WASM total ' + String(sum(s.wasm)).padStart(6) + ' ms, p90 ' + String(q(s.wasm, 0.9)).padStart(5) + ', max ' + String(Math.max(...s.wasm)).padStart(5) + ', unproven ' + s.wasmUnproven);
  }
}

// Hints: same target and shapes whenever neither side gave up on a shape.
let hintChecks = 0;
for (const c of cases(7, QUICK ? 12 : 40).filter((x) => x.priority === 'rows')) {
  const req = { counts: c.counts, W: c.W, H: c.H, priority: 'rows', timeLimit: LIMIT };
  const k = js.solveAll(req).k;
  const a = js.findHints(req, k), b = wasm.hints(req, k);
  hintChecks++;
  if (!a || !b) { if (!!a !== !!b) { failures++; console.log('HINTS null mismatch', JSON.stringify(c.counts)); } continue; }
  if (a.target !== b.target || a.m !== b.m) { failures++; console.log('HINTS target mismatch', a, b); continue; }
  for (let s = 0; s < NS; s++) {
    const known = !a.unknown.includes(s) && !b.unknown.includes(s);
    if (known && a.shapes.includes(s) !== b.shapes.includes(s)) { failures++; console.log('HINTS shape mismatch', s, a, b); }
  }
}
console.log('\nhints compared on ' + hintChecks + ' inventories');
console.log(failures ? '\nFAILED: ' + failures + ' problem(s)' : '\nOK: no mismatches, every WASM layout valid');
if (BENCH) console.log('(timings include JS and WASM in the same Node process)');
process.exit(failures ? 1 : 0);
