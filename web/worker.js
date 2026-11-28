// Solver worker. Each worker runs one job and is then terminated by the page:
// a running search never reads messages, so cancelling means terminating it.
//
// Page -> worker
//   { type: 'START_SOLVE', id, module, req, wantHints }
//   { type: 'START_HINTS', id, module, req, k }
//   module: a compiled WebAssembly.Module, or null to use the JS fallback.
//   req: { W, H, priority: 'rows' | 'value', timeLimit, counts[5][7], blocked[H] }
//
// Worker -> page
//   { type: 'PROGRESS', id, phase, k, bestK, bestValue, nodes, nodesPerSec, elapsed, result }
//   { type: 'RESULT', id, engine, result }
//   { type: 'HINTS', id, hints }
//   { type: 'ERROR', id, message }
//
// A result is { W, H, N, k, value, rows, placements: [{ s, t, active, cells: [[x, y]] }],
// wasted, leftover[5][7], activeByTier[7], proven, nodes, elapsed }.
'use strict';

const NS = 5, NT = 7;

function totalOf(counts) {
  let n = 0;
  for (let s = 0; s < NS; s++) for (let t = 0; t < NT; t++) n += counts[s][t];
  return n;
}

// Turns WebAssembly output (rows, value, ..., then 7 ints per piece) into a result.
function toResult(req, k, value, proven, nodes, elapsed, wasted, rowMask, data, offset, pieces) {
  const W = req.W;
  const leftover = req.counts.map((r) => r.slice());
  const activeByTier = [0, 0, 0, 0, 0, 0, 0];
  const placements = [];
  for (let i = 0; i < pieces; i++) {
    const b = offset + i * 7;
    const s = data[b], t = data[b + 1], active = data[b + 2] === 1;
    const cells = [];
    for (let j = 3; j < 7; j++) cells.push([data[b + j] % W, (data[b + j] / W) | 0]);
    leftover[s][t]--;
    if (active) activeByTier[t]++;
    placements.push({ s, t, active, cells });
  }
  const rows = [];
  for (let y = 0; y < req.H; y++) if ((rowMask >>> y) & 1) rows.push(y);
  return { W, H: req.H, N: totalOf(req.counts), k, value, rows, placements, wasted, leftover, activeByTier, proven, nodes, elapsed };
}

function wasmEngine(module, id) {
  let inst = null, req = null, lastNodes = 0, lastAt = 0;
  const env = {
    now_ms: () => performance.now(),
    progress: (ptr, len) => {
      const d = new Int32Array(inst.exports.memory.buffer, ptr, len);
      const nodes = (d[4] >>> 0) + (d[5] >>> 0) * 4294967296, elapsed = d[6];
      const nodesPerSec = elapsed > lastAt ? Math.round((nodes - lastNodes) * 1000 / (elapsed - lastAt)) : 0;
      lastNodes = nodes; lastAt = elapsed;
      const result = d[7] > 0 ? toResult(req, d[2], d[3], false, nodes, elapsed, 0, 0, d, 8, d[7]) : null;
      if (result) {
        // Rows shown live: the ones the best-so-far layout fills completely.
        result.rows = fullRows(req, result.placements);
      }
      self.postMessage({ type: 'PROGRESS', id, phase: d[0], k: d[1], bestK: d[2], bestValue: d[3], nodes, nodesPerSec, elapsed, result });
    },
  };
  inst = new WebAssembly.Instance(module, { env });
  function writeInput(r) {
    req = r;
    const input = new Int32Array(inst.exports.memory.buffer, inst.exports.input_ptr(), 64);
    input.fill(0);
    input[0] = r.W; input[1] = r.H; input[2] = r.priority === 'value' ? 1 : 0; input[3] = r.timeLimit;
    for (let s = 0; s < NS; s++) for (let t = 0; t < NT; t++) input[4 + s * NT + t] = r.counts[s][t];
    for (let y = 0; y < r.H; y++) input[39 + y] = (r.blocked && r.blocked[y]) | 0;
  }
  return {
    name: 'WebAssembly',
    solve(r) {
      writeInput(r);
      lastNodes = 0; lastAt = 0;
      const len = inst.exports.solve();
      const o = new Int32Array(inst.exports.memory.buffer, inst.exports.output_ptr(), len).slice();
      const nodes = (o[3] >>> 0) + (o[4] >>> 0) * 4294967296;
      return toResult(r, o[0], o[1], o[2] === 1, nodes, o[5], o[6], o[7], o, 9, o[8]);
    },
    hints(r, k) {
      writeInput(r);
      const len = inst.exports.hints(k);
      const o = Array.from(new Int32Array(inst.exports.memory.buffer, inst.exports.output_ptr(), len));
      if (o[0] === -1) return null;
      const n = o[2];
      return { target: o[0], m: o[1], shapes: o.slice(3, 3 + n), unknown: o.slice(4 + n, 4 + n + o[3 + n]) };
    },
  };
}

function fullRows(req, placements) {
  const filled = new Uint8Array(req.W * req.H);
  placements.forEach((p) => p.cells.forEach(([x, y]) => { filled[y * req.W + x] = 1; }));
  const rows = [];
  for (let y = 0; y < req.H; y++) {
    let open = 0, done = 0;
    for (let x = 0; x < req.W; x++) {
      if (((req.blocked && req.blocked[y]) >>> x) & 1) continue;
      open++;
      if (filled[y * req.W + x]) done++;
    }
    if (open > 0 && done === open) rows.push(y);
  }
  return rows;
}

function jsEngine(id) {
  importScripts('solver-fallback.js');
  return {
    name: 'JavaScript',
    solve(r) {
      if (r.blocked && r.blocked.some(Boolean)) throw new Error('Blocked cells need WebAssembly, which this browser has turned off.');
      let lastNodes = 0, lastAt = 0;
      return self.solveAll(r, (m) => {
        if (m.type !== 'progress') return;
        const nodesPerSec = m.elapsed > lastAt ? Math.round((m.nodes - lastNodes) * 1000 / (m.elapsed - lastAt)) : 0;
        lastNodes = m.nodes; lastAt = m.elapsed;
        self.postMessage({ type: 'PROGRESS', id, phase: m.phase === 'value' ? 1 : 0, k: m.k, bestK: m.bestK, bestValue: m.bestValue, nodes: m.nodes, nodesPerSec, elapsed: m.elapsed, result: null });
      });
    },
    hints(r, k) {
      if (r.blocked && r.blocked.some(Boolean)) return null;
      return self.findHints(r, k);
    },
  };
}

self.onmessage = (e) => {
  const d = e.data;
  if (!d || (d.type !== 'START_SOLVE' && d.type !== 'START_HINTS')) return;
  const id = d.id;
  try {
    let engine;
    try {
      engine = d.module ? wasmEngine(d.module, id) : jsEngine(id);
    } catch (err) {
      engine = jsEngine(id);
    }
    if (d.type === 'START_SOLVE') {
      const result = engine.solve(d.req);
      self.postMessage({ type: 'RESULT', id, engine: engine.name, result });
      if (d.wantHints) {
        // "One more row" hints only make sense when rows come first.
        const hints = d.req.priority === 'value' ? null : engine.hints(d.req, result.k);
        self.postMessage({ type: 'HINTS', id, hints });
      }
    } else {
      self.postMessage({ type: 'HINTS', id, hints: d.req.priority === 'value' ? null : engine.hints(d.req, d.k) });
    }
  } catch (err) {
    self.postMessage({ type: 'ERROR', id, message: String((err && err.message) || err) });
  }
};
