//! Exact layout solver for Survivor.io mount components.
//!
//! Rules: a row is complete only when every open (non-blocked) cell in it is filled.
//! A piece scores its tier value only when all four of its cells sit in complete
//! rows; a piece that pokes into an unfinished row is filler (it can still help
//! close a row). Pieces rotate but never mirror.
//!
//! Geometry depends only on shapes, never on tiers, so the search places shapes.
//! Active pieces of a shape later receive that shape's highest tiers and filler
//! pieces its lowest, which is always optimal.
//!
//! The board is one `u32` per row (rows are at most 20 cells wide), so placing a
//! piece is an OR on at most four rows and "row full" is one comparison. For a
//! target set S of rows that must be complete, the empty cells of S are filled in
//! reading order; each step covers the first empty S cell with every placement of
//! every shape. Cells outside S may only hold filler.
//!
//! Pruning: piece-count limits, a value bound that uses two colouring rules (see
//! `exact_bound`), sealed pockets that can never be filled, and a transposition
//! table of states already searched. Nothing in the per-node path allocates.

pub const NS: usize = 5;
pub const NT: usize = 7;
pub const TIER_VALUES: [i32; NT] = [7, 6, 5, 4, 3, 2, 1];
pub const MAX_W: usize = 20;
pub const MAX_H: usize = 20;
pub const MAX_CELLS: usize = MAX_W * MAX_H;
/// Most pieces a 20 x 20 board can hold.
pub const MAX_PIECES: usize = MAX_CELLS / 4;
const T_SHAPE: usize = 4;
const L_SHAPE: usize = 2;
const J_SHAPE: usize = 3;
/// Row sets per row count searched exhaustively; beyond this only some are tried.
const MAX_PATTERNS: f64 = 5000.0;
const TT_BITS: u32 = 20;

/// square, bar, L, J, T as (x, y) cells.
pub const SHAPE_DEFS: [[(i32, i32); 4]; NS] = [
    [(0, 0), (1, 0), (0, 1), (1, 1)],
    [(0, 0), (1, 0), (2, 0), (3, 0)],
    [(0, 0), (0, 1), (0, 2), (1, 2)],
    [(1, 0), (1, 1), (0, 2), (1, 2)],
    [(0, 0), (1, 0), (2, 0), (1, 1)],
];

fn norm(mut cells: [(i32, i32); 4]) -> [(i32, i32); 4] {
    let mx = cells.iter().map(|c| c.0).min().unwrap_or(0);
    let my = cells.iter().map(|c| c.1).min().unwrap_or(0);
    for c in cells.iter_mut() {
        c.0 -= mx;
        c.1 -= my;
    }
    cells.sort_by(|a, b| a.1.cmp(&b.1).then(a.0.cmp(&b.0)));
    cells
}

/// Distinct rotations of a shape (no mirroring).
pub fn rotations(shape: usize) -> Vec<[(i32, i32); 4]> {
    let mut out: Vec<[(i32, i32); 4]> = Vec::new();
    let mut cur = norm(SHAPE_DEFS[shape]);
    for _ in 0..4 {
        if !out.contains(&cur) {
            out.push(cur);
        }
        let mut next = cur;
        for c in next.iter_mut() {
            *c = (c.1, -c.0);
        }
        cur = norm(next);
    }
    out
}

fn xorshift64(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

fn popcount(x: u32) -> i32 {
    x.count_ones() as i32
}

/// One placement of a shape: an orientation anchored so that one of its cells
/// lands on a given board cell. Per-row data lets the search add a piece to the
/// colour balances and the row hashes without looking at single cells.
#[derive(Clone, Copy)]
pub struct Plc {
    pub shape: u8,
    pub cells: [u16; 4],
    pub xs: [u8; 4],
    pub ys: [u8; 4],
    pub ytop: u8,
    pub nrows: u8,
    pub rowmask: [u32; 4],
    /// Bit y set when the piece touches row y.
    pub rows_bits: u32,
    pub cnt: [u8; 4],
    pub chk: [i8; 4],
    pub rw: [i8; 4],
    pub cl: [i8; 4],
    pub zr: [u64; 4],
}

/// Board geometry and every legal placement, built once per board.
pub struct Geo {
    pub w: usize,
    pub h: usize,
    pub blocked: [u32; MAX_H],
    pub open: [i32; MAX_H],
    /// Rows with at least one open cell; only these can count as complete.
    pub countable: u32,
    /// True when the blocked cells look the same after a 180 degree turn, so a row
    /// set and its upside-down mirror are equivalent.
    pub symmetric: bool,
    pub plc: Vec<Plc>,
    /// Placements covering cell c with shape s: plc[start[c*NS+s] .. start[c*NS+s+1]].
    pub start: Vec<u32>,
}

impl Geo {
    pub fn new(w: usize, h: usize, blocked_in: &[u32]) -> Geo {
        assert!((1..=MAX_W).contains(&w) && (1..=MAX_H).contains(&h), "board size out of range");
        let full = (1u32 << w) - 1; // w <= 20, asserted above
        let mut blocked = [0u32; MAX_H];
        let mut open = [0i32; MAX_H];
        let mut countable = 0u32;
        for y in 0..h {
            blocked[y] = blocked_in.get(y).copied().unwrap_or(0) & full;
            open[y] = w as i32 - popcount(blocked[y]);
            if open[y] > 0 {
                countable |= 1 << y;
            }
        }
        let mut symmetric = true;
        for y in 0..h {
            for x in 0..w {
                let a = blocked[y] >> x & 1;
                let b = blocked[h - 1 - y] >> (w - 1 - x) & 1;
                if a != b {
                    symmetric = false;
                }
            }
        }
        // Zobrist keys per cell, fixed seed so runs are reproducible.
        let mut seed = 0x9E37_79B9_7F4A_7C15u64;
        let zc: Vec<u64> = (0..w * h).map(|_| xorshift64(&mut seed)).collect();

        let variants: Vec<Vec<[(i32, i32); 4]>> = (0..NS)
            .map(|s| {
                let mut v = Vec::new();
                for rot in rotations(s) {
                    for a in rot.iter() {
                        let mut off = [(0, 0); 4];
                        for (j, c) in rot.iter().enumerate() {
                            off[j] = (c.0 - a.0, c.1 - a.1);
                        }
                        v.push(off);
                    }
                }
                v
            })
            .collect();

        let mut plc = Vec::new();
        let mut start = Vec::with_capacity(w * h * NS + 1);
        for c in 0..w * h {
            let x0 = (c % w) as i32;
            let y0 = (c / w) as i32;
            for s in 0..NS {
                start.push(plc.len() as u32);
                if blocked[y0 as usize] >> x0 & 1 == 1 {
                    continue;
                }
                'var: for off in variants[s].iter() {
                    let mut pts = [(0i32, 0i32); 4];
                    for j in 0..4 {
                        let x = x0 + off[j].0;
                        let y = y0 + off[j].1;
                        if x < 0 || y < 0 || x >= w as i32 || y >= h as i32 {
                            continue 'var;
                        }
                        if blocked[y as usize] >> x & 1 == 1 {
                            continue 'var;
                        }
                        pts[j] = (x, y);
                    }
                    let ytop = pts.iter().map(|p| p.1).min().unwrap_or(0);
                    let ybot = pts.iter().map(|p| p.1).max().unwrap_or(0);
                    let mut p = Plc {
                        shape: s as u8,
                        cells: [0; 4],
                        xs: [0; 4],
                        ys: [0; 4],
                        ytop: ytop as u8,
                        nrows: (ybot - ytop + 1) as u8,
                        rowmask: [0; 4],
                        rows_bits: 0,
                        cnt: [0; 4],
                        chk: [0; 4],
                        rw: [0; 4],
                        cl: [0; 4],
                        zr: [0; 4],
                    };
                    for (j, &(x, y)) in pts.iter().enumerate() {
                        let r = (y - ytop) as usize;
                        let cell = y as usize * w + x as usize;
                        p.cells[j] = cell as u16;
                        p.xs[j] = x as u8;
                        p.ys[j] = y as u8;
                        p.rowmask[r] |= 1 << x;
                        p.rows_bits |= 1 << y;
                        p.cnt[r] += 1;
                        p.chk[r] += if (x + y) & 1 == 1 { 1 } else { -1 };
                        p.rw[r] += if y & 1 == 1 { 1 } else { -1 };
                        p.cl[r] += if x & 1 == 1 { 1 } else { -1 };
                        p.zr[r] ^= zc[cell];
                    }
                    plc.push(p);
                }
            }
        }
        start.push(plc.len() as u32);
        Geo { w, h, blocked, open, countable, symmetric, plc, start }
    }

    pub fn countable_rows(&self) -> i32 {
        popcount(self.countable)
    }

    /// Open cells of the k countable rows with the fewest open cells.
    pub fn min_open_sum(&self, k: usize) -> i32 {
        let mut v: Vec<i32> = (0..self.h).filter(|&y| self.open[y] > 0).map(|y| self.open[y]).collect();
        v.sort_unstable();
        v.iter().take(k).sum()
    }

    /// Open cells of the k countable rows with the most open cells.
    pub fn max_open_sum(&self, k: usize) -> i32 {
        let mut v: Vec<i32> = (0..self.h).filter(|&y| self.open[y] > 0).map(|y| self.open[y]).collect();
        v.sort_unstable_by(|a, b| b.cmp(a));
        v.iter().take(k).sum()
    }
}

fn binom(n: i32, k: i32) -> f64 {
    let mut r = 1.0f64;
    for i in 1..=k {
        r = r * (n - k + i) as f64 / i as f64;
    }
    r.round()
}

/// Row sets with k complete rows, contiguous blocks first (bottom-aligned first),
/// then every other set when there are few enough to search. The bool says whether
/// every set is included; when false, a result can never be "proven".
pub fn patterns_for(g: &Geo, k: usize) -> (Vec<u32>, bool) {
    let h = g.h;
    let hc = g.countable_rows();
    let mut list: Vec<u32> = Vec::new();
    let mut seen: std::collections::HashSet<u32> = std::collections::HashSet::new();
    let reverse = |m: u32| -> u32 {
        let mut r = 0u32;
        for y in 0..h {
            if m >> y & 1 == 1 {
                r |= 1 << (h - 1 - y);
            }
        }
        r
    };
    let free_sum = |m: u32| -> u32 { (0..h as u32).filter(|&y| m >> y & 1 == 0).sum() };
    let mut add = |m: u32, list: &mut Vec<u32>| {
        if seen.contains(&m) {
            return;
        }
        if g.symmetric {
            // Of a set and its mirror keep the one with its free rows nearer the top:
            // the search runs top-down, so filler choices get settled early.
            let r = reverse(m);
            if seen.contains(&r) {
                return;
            }
            seen.insert(r);
            seen.insert(m);
            list.push(if free_sum(r) < free_sum(m) { r } else { m });
        } else {
            seen.insert(m);
            list.push(m);
        }
    };
    if k == 0 || k as i32 > hc {
        return (list, true);
    }
    let mut r = h as i32 - k as i32;
    while r >= 0 {
        let mut m = 0u32;
        for y in r as usize..r as usize + k {
            m |= 1 << y;
        }
        if m & !g.countable == 0 {
            add(m, &mut list);
        }
        r -= 1;
    }
    let complete = binom(hc, k as i32) <= MAX_PATTERNS;
    if complete {
        // Every k-subset of the countable rows, in increasing order (Gosper's hack
        // over compact indices, then mapped back to row numbers).
        let rows: Vec<u32> = (0..h as u32).filter(|&y| g.countable >> y & 1 == 1).collect();
        let n = rows.len() as u32;
        let mut c: u64 = (1u64 << k) - 1;
        while c < (1u64 << n) {
            let mut m = 0u32;
            for (j, &y) in rows.iter().enumerate() {
                if c >> j & 1 == 1 {
                    m |= 1 << y;
                }
            }
            add(m, &mut list);
            let lowest = c & c.wrapping_neg();
            let ripple = c + lowest;
            c = (((ripple ^ c) >> 2) / lowest) | ripple;
        }
    }
    (list, complete)
}

fn is_contiguous(m: u32) -> bool {
    if m == 0 {
        return false;
    }
    let s = m >> m.trailing_zeros();
    s & (s + 1) == 0
}

/// Clock and progress sink, so the search runs the same in the browser and in tests.
pub trait Env {
    fn now(&mut self) -> f64;
    fn progress(&mut self, info: &Progress, layout: &[i32]);
}

#[derive(Clone, Copy, Debug)]
pub struct Progress {
    /// 0 = most rows, 1 = best value, 2 = random restarts after the exact search ran out of time.
    pub phase: i32,
    pub k: i32,
    pub best_k: i32,
    pub best_value: i32,
    pub nodes: u64,
    pub elapsed: f64,
}

#[derive(Clone)]
pub struct Req {
    pub w: usize,
    pub h: usize,
    pub priority_value: bool,
    pub time_limit: f64,
    pub counts: [[i32; NT]; NS],
    pub blocked: [u32; MAX_H],
}

#[derive(Clone)]
struct Best {
    found: bool,
    value: i32,
    wasted: i32,
    k: i32,
    s_rows: u32,
    stack: Vec<u32>,
}

impl Best {
    fn new() -> Best {
        Best { found: false, value: -1, wasted: i32::MAX, k: -1, s_rows: 0, stack: Vec::with_capacity(MAX_PIECES + 4) }
    }
}

/// A finished solve. `layout` holds 7 numbers per piece: shape, tier, active, then
/// its four cell indices (y * w + x).
#[derive(Clone, Debug)]
pub struct SolveOut {
    pub k: i32,
    pub value: i32,
    pub proven: bool,
    pub nodes: u64,
    pub elapsed: f64,
    pub wasted: i32,
    pub s_rows: u32,
    pub layout: Vec<i32>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Hints {
    pub target: i32,
    pub m: i32,
    pub shapes: Vec<i32>,
    pub unknown: Vec<i32>,
}

struct Solver<'g, 'e, E: Env> {
    g: &'g Geo,
    env: &'e mut E,
    w: usize,
    h: usize,
    counts: [[i32; NT]; NS],
    n: [i32; NS],
    vals: [Vec<i32>; NS],
    total_n: i32,
    t0: f64,
    deadline: f64,
    nodes: u64,
    stop: bool,
    timed_out: bool,
    last_prog: f64,
    phase: i32,
    base_k: i32,
    // Per row set.
    mode_value: bool,
    k: i32,
    s_rows: u32,
    occ: [u32; MAX_H],
    scan: Vec<u16>,
    total: usize,
    filled: usize,
    used: [i32; NS],
    act: [i32; NS],
    value: i32,
    wasted: i32,
    stack: Vec<u32>,
    rh: [u64; MAX_H],
    dr: i32,
    d_rw: i32,
    d_cl: i32,
    no_outside: bool,
    last_free: i32,
    tt: Vec<u64>,
    tt_mask: usize,
    salt: u64,
    zi: Vec<u64>,
    zu: Vec<u64>,
    za: Vec<u64>,
    m_stride: usize,
    /// Remaining (unplaced) pieces per shape, counted by value 1..7.
    rem: [[i32; 8]; NS],
    full_row: u32,
    scan_x: Vec<u8>,
    scan_y: Vec<u8>,
    seen: [u32; MAX_H],
    best: Best,
    // Random restarts.
    randomize: bool,
    dive_left: u64,
    dive_stop: bool,
    rng: u64,
    layout_buf: Vec<i32>,
    patterns: Vec<Option<(Vec<u32>, bool)>>,
}

impl<'g, 'e, E: Env> Solver<'g, 'e, E> {
    fn new(g: &'g Geo, env: &'e mut E, counts: [[i32; NT]; NS], time_limit: f64) -> Self {
        let mut n = [0i32; NS];
        let mut vals: [Vec<i32>; NS] = Default::default();
        for s in 0..NS {
            for t in 0..NT {
                let c = counts[s][t].clamp(0, 999);
                for _ in 0..c {
                    vals[s].push(TIER_VALUES[t]);
                }
            }
            n[s] = vals[s].len() as i32;
        }
        let total_n = n.iter().sum();
        let mut seed = 0xD1B5_4A32_D192_ED03u64;
        let m_stride = (*n.iter().max().unwrap_or(&0) + 1) as usize;
        let mut table = |len: usize| -> Vec<u64> { (0..len).map(|_| xorshift64(&mut seed)).collect() };
        let zi = table(MAX_CELLS + 1);
        let zu = table(NS * m_stride);
        let za = table(NS * m_stride);
        let t0 = env.now();
        Solver {
            g,
            env,
            w: g.w,
            h: g.h,
            counts,
            n,
            vals,
            total_n,
            t0,
            deadline: t0 + time_limit,
            nodes: 0,
            stop: false,
            timed_out: false,
            last_prog: t0,
            phase: 0,
            base_k: 0,
            mode_value: false,
            k: 0,
            s_rows: 0,
            occ: [0; MAX_H],
            scan: Vec::with_capacity(MAX_CELLS),
            total: 0,
            filled: 0,
            used: [0; NS],
            act: [0; NS],
            value: 0,
            wasted: 0,
            stack: Vec::with_capacity(MAX_PIECES + 4),
            rh: [0; MAX_H],
            dr: 0,
            d_rw: 0,
            d_cl: 0,
            no_outside: false,
            last_free: -1,
            tt: vec![0u64; 1 << TT_BITS],
            tt_mask: (1 << TT_BITS) - 1,
            salt: 0,
            zi,
            zu,
            za,
            m_stride,
            rem: [[0; 8]; NS],
            full_row: (1u32 << g.w) - 1,
            scan_x: Vec::with_capacity(MAX_CELLS),
            scan_y: Vec::with_capacity(MAX_CELLS),
            seen: [0; MAX_H],
            best: Best::new(),
            randomize: false,
            dive_left: 0,
            dive_stop: false,
            rng: 0x2545_F491_4F6C_DD1Du64 ^ (total_n as u64).wrapping_mul(0x9E37_79B9),
            layout_buf: Vec::with_capacity(MAX_PIECES * 7),
            patterns: vec![None; MAX_H + 1],
        }
    }

    fn pats(&mut self, k: usize) -> (Vec<u32>, bool) {
        if self.patterns[k].is_none() {
            self.patterns[k] = Some(patterns_for(self.g, k));
        }
        self.patterns[k].clone().unwrap_or((Vec::new(), true))
    }

    /// Most rows the piece count allows.
    fn k_max(&self) -> i32 {
        let hc = self.g.countable_rows();
        let mut k = 0;
        while k < hc && self.g.min_open_sum(k as usize + 1) <= 4 * self.total_n {
            k += 1;
        }
        k
    }

    /// Most pieces that can sit entirely inside k complete rows.
    fn cap_actives(&self, k: i32) -> i32 {
        self.g.max_open_sum(k as usize) / 4
    }

    /// Sum of the cnt highest piece values.
    fn top_values(&self, cnt: i32) -> i32 {
        let mut all: Vec<i32> = Vec::with_capacity(self.total_n as usize);
        for s in 0..NS {
            all.extend_from_slice(&self.vals[s]);
        }
        all.sort_unstable_by(|a, b| b.cmp(a));
        all.iter().take(cnt.max(0) as usize).sum()
    }

    #[inline]
    fn in_s(&self, y: i32) -> bool {
        y >= 0 && (self.s_rows >> y) & 1 == 1
    }

    fn fill_hists(&self, h_t: &mut [i32; 8], h_lj: &mut [i32; 8], h_o: &mut [i32; 8]) {
        for v in 1..8 {
            h_t[v] = self.rem[T_SHAPE][v];
            h_lj[v] = self.rem[L_SHAPE][v] + self.rem[J_SHAPE][v];
            h_o[v] = self.rem[0][v] + self.rem[1][v];
        }
    }

    fn top_of(h: &[i32; 8], mut m: i32) -> i32 {
        let mut sum = 0;
        let mut v = 7;
        while v >= 1 && m > 0 {
            let take = h[v].min(m);
            sum += take * v as i32;
            m -= take;
            v -= 1;
        }
        if m > 0 {
            -1
        } else {
            sum
        }
    }

    fn count_of(h: &[i32; 8]) -> i32 {
        h[1..].iter().sum()
    }

    /// Value of the cnt best remaining pieces, ignoring shape.
    fn top_marginal(&self, cnt: i32) -> i32 {
        let mut h = [0i32; 8];
        for s in 0..NS {
            for v in 1..8 {
                h[v] += self.rem[s][v];
            }
        }
        let mut sum = 0;
        let mut c = cnt;
        let mut v = 7;
        while v >= 1 && c > 0 {
            let take = h[v].min(c);
            sum += take * v as i32;
            c -= take;
            v -= 1;
        }
        sum
    }

    /// Exact cover of the remaining r cells by q = r/4 pieces: the best value over the
    /// piece mixes the colourings allow, or -1 when none works.
    ///  - checkerboard: each T adds +-2 and nothing else unbalances it, so the T count t
    ///    has t >= |dr|/2 and the parity of dr/2;
    ///  - stripes (mod 4): 2(LJ + T_horizontal) = dRw and 2(LJ + T_vertical) = dCl, so t
    ///    has the parity of (dRw + dCl)/2, and with no T the L+J count has that of dRw/2.
    fn exact_bound(&self, r: usize) -> i32 {
        if r & 3 != 0 || self.dr & 1 != 0 || self.d_rw & 1 != 0 || self.d_cl & 1 != 0 {
            return -1;
        }
        let t_par = (self.dr >> 1) & 1;
        if t_par != ((self.d_rw + self.d_cl) >> 1) & 1 {
            return -1;
        }
        let (mut h_t, mut h_lj, mut h_o) = ([0i32; 8], [0i32; 8], [0i32; 8]);
        self.fill_hists(&mut h_t, &mut h_lj, &mut h_o);
        let mut h_n = [0i32; 8];
        for v in 0..8 {
            h_n[v] = h_lj[v] + h_o[v];
        }
        let q = (r >> 2) as i32;
        let n_t = Self::count_of(&h_t);
        let n_n = Self::count_of(&h_n);
        let lo = 0.max(q - n_n).max(self.dr.abs() >> 1);
        let hi = n_t.min(q);
        let mut best = -1;
        let mut t = lo;
        while t <= hi {
            if t & 1 == t_par {
                let a = Self::top_of(&h_t, t);
                let b = if t > 0 {
                    Self::top_of(&h_n, q - t)
                } else {
                    let mut b = -1;
                    let n_lj = Self::count_of(&h_lj);
                    let n_o = Self::count_of(&h_o);
                    let mut lj = (self.d_rw >> 1) & 1;
                    while lj <= n_lj && lj <= q {
                        if q - lj <= n_o {
                            let v = Self::top_of(&h_lj, lj) + Self::top_of(&h_o, q - lj);
                            if v > b {
                                b = v;
                            }
                        }
                        lj += 2;
                    }
                    b
                };
                if a >= 0 && b >= 0 && a + b > best {
                    best = a + b;
                }
            }
            t += 1;
        }
        best
    }

    fn is_better(&self) -> bool {
        let b = &self.best;
        if !b.found {
            return true;
        }
        if self.value != b.value {
            return self.value > b.value;
        }
        if self.k != b.k {
            return self.k > b.k;
        }
        self.wasted < b.wasted
    }

    fn record(&mut self) {
        if !self.is_better() {
            return;
        }
        self.best.found = true;
        self.best.value = self.value;
        self.best.wasted = self.wasted;
        self.best.k = self.k;
        self.best.s_rows = self.s_rows;
        self.best.stack.clear();
        self.best.stack.extend_from_slice(&self.stack);
    }

    /// Sealed pocket check: flood the empty cells around (sx, sy) with row masks, up to
    /// 16 cells. A sealed pocket that holds a must-fill cell is hopeless when it has
    /// fewer than 4 cells, or when it is all must-fill cells and its size is not a
    /// multiple of 4. Flooded cells go into `seen` so one pocket is checked once.
    fn dead_pocket(&mut self, sx: usize, sy: usize) -> bool {
        let h = self.h;
        let mut cur = [0u32; MAX_H];
        cur[sy] = 1 << sx;
        let (mut ylo, mut yhi) = (sy, sy);
        let mut count = 1u32;
        let big = loop {
            let lo = ylo.saturating_sub(1);
            let hi = (yhi + 1).min(h - 1);
            let mut total = 0u32;
            for y in lo..=hi {
                let mut src = cur[y] | (cur[y] << 1) | (cur[y] >> 1);
                if y > 0 {
                    src |= cur[y - 1];
                }
                if y + 1 < h {
                    src |= cur[y + 1];
                }
                let nxt = src & !self.occ[y] & self.full_row;
                cur[y] = nxt;
                if nxt != 0 {
                    ylo = ylo.min(y);
                    yhi = yhi.max(y);
                }
                total += nxt.count_ones();
            }
            if total > 16 {
                break true; // big enough, assume fine
            }
            if total == count {
                break false;
            }
            count = total;
        };
        let (mut has_s, mut all_s) = (false, true);
        for y in ylo..=yhi {
            if cur[y] == 0 {
                continue;
            }
            self.seen[y] |= cur[y];
            if self.s_rows >> y & 1 == 1 {
                has_s = true;
            } else {
                all_s = false;
            }
        }
        if big || !has_s {
            return false;
        }
        count < 4 || (all_s && count & 3 != 0)
    }

    #[inline]
    fn pocket_at(&mut self, x: usize, y: usize) -> bool {
        (self.occ[y] | self.seen[y]) >> x & 1 == 0 && self.dead_pocket(x, y)
    }

    fn creates_dead_pocket(&mut self, p: &Plc) -> bool {
        let (w, h) = (self.w, self.h);
        let ylo = (p.ytop as usize).saturating_sub(1);
        let yhi = (p.ytop as usize + p.nrows as usize).min(h - 1);
        for y in ylo..=yhi {
            self.seen[y] = 0;
        }
        for j in 0..4 {
            let (x, y) = (p.xs[j] as usize, p.ys[j] as usize);
            if x > 0 && self.pocket_at(x - 1, y) {
                return true;
            }
            if x + 1 < w && self.pocket_at(x + 1, y) {
                return true;
            }
            if y > 0 && self.pocket_at(x, y - 1) {
                return true;
            }
            if y + 1 < h && self.pocket_at(x, y + 1) {
                return true;
            }
        }
        false
    }

    fn emit_progress(&mut self, now: f64) {
        self.last_prog = now;
        let best_k = if self.best.found { self.best.k } else { self.base_k };
        let best_value = if self.best.found { self.best.value } else { -1 };
        let mut buf = std::mem::take(&mut self.layout_buf);
        if self.best.found {
            let stack = std::mem::take(&mut self.best.stack);
            self.write_layout(&stack, self.best.s_rows, &mut buf);
            self.best.stack = stack;
        } else {
            buf.clear();
        }
        let info = Progress { phase: self.phase, k: self.k, best_k, best_value, nodes: self.nodes, elapsed: now - self.t0 };
        self.env.progress(&info, &buf);
        self.layout_buf = buf;
    }

    /// Shape, tier, active and four cells per piece. Active pieces of a shape take
    /// its highest tiers in placement order, filler its lowest.
    fn write_layout(&self, stack: &[u32], s_rows: u32, out: &mut Vec<i32>) {
        out.clear();
        let mut tiers: [[u8; 1024]; NS] = [[0; 1024]; NS];
        let mut len = [0usize; NS];
        for s in 0..NS {
            for t in 0..NT {
                for _ in 0..self.counts[s][t].clamp(0, 999) {
                    if len[s] < 1024 {
                        tiers[s][len[s]] = t as u8;
                        len[s] += 1;
                    }
                }
            }
        }
        let mut front = [0usize; NS];
        let mut back = [0usize; NS];
        for s in 0..NS {
            back[s] = len[s];
        }
        for &pi in stack {
            let p = &self.g.plc[pi as usize];
            let s = p.shape as usize;
            let active = p.rows_bits & !s_rows == 0;
            let t = if active {
                let t = tiers[s][front[s]];
                front[s] += 1;
                t
            } else {
                back[s] -= 1;
                tiers[s][back[s]]
            };
            out.push(s as i32);
            out.push(t as i32);
            out.push(active as i32);
            for &c in p.cells.iter() {
                out.push(c as i32);
            }
        }
    }

    fn run_pattern(&mut self, s_rows: u32) {
        let g = self.g;
        let (w, h) = (self.w, self.h);
        self.s_rows = s_rows;
        for y in 0..h {
            self.occ[y] = g.blocked[y];
        }
        self.scan.clear();
        self.scan_x.clear();
        self.scan_y.clear();
        for y in 0..h {
            if s_rows >> y & 1 == 1 {
                for x in 0..w {
                    if g.blocked[y] >> x & 1 == 0 {
                        self.scan.push((y * w + x) as u16);
                        self.scan_x.push(x as u8);
                        self.scan_y.push(y as u8);
                    }
                }
            }
        }
        // seen[] is cleared per pocket check only near the new piece; start clean.
        self.seen = [0; MAX_H];
        self.rem = [[0; 8]; NS];
        for s in 0..NS {
            for &v in self.vals[s].iter() {
                self.rem[s][v as usize] += 1;
            }
        }
        self.total = self.scan.len();
        self.filled = 0;
        self.used = [0; NS];
        self.act = [0; NS];
        self.value = 0;
        self.wasted = 0;
        self.stack.clear();
        self.rh = [0; MAX_H];
        self.dr = 0;
        self.d_rw = 0;
        self.d_cl = 0;
        for &c in self.scan.iter() {
            let sx = c as i32 % w as i32;
            let sy = c as i32 / w as i32;
            self.dr += if (sx + sy) & 1 == 1 { 1 } else { -1 };
            self.d_rw += if sy & 1 == 1 { 1 } else { -1 };
            self.d_cl += if sx & 1 == 1 { 1 } else { -1 };
        }
        // Filler needs an open row outside S.
        let free_rows = g.countable & !s_rows;
        self.no_outside = free_rows == 0;
        self.last_free = if free_rows == 0 { -1 } else { 31 - free_rows.leading_zeros() as i32 };
        // A fresh salt makes entries from earlier row sets miss, so the table never needs clearing.
        self.salt = xorshift64(&mut self.rng);
        self.dive_stop = false;
        self.dfs(0);
    }

    fn dfs(&mut self, mut i: usize) {
        let g = self.g;
        let w = self.w;
        while i < self.total && self.occ[self.scan_y[i] as usize] >> self.scan_x[i] & 1 == 1 {
            i += 1;
        }
        if i == self.total {
            self.record();
            return;
        }
        if self.stop || self.dive_stop {
            return;
        }
        if self.randomize {
            if self.dive_left == 0 {
                self.dive_stop = true;
                return;
            }
            self.dive_left -= 1;
        }
        self.nodes += 1;
        if self.nodes & 1023 == 0 {
            let now = self.env.now();
            if now > self.deadline {
                self.stop = true;
                self.timed_out = true;
                return;
            }
            if now - self.last_prog > 200.0 {
                self.emit_progress(now);
            }
        }
        let r = self.total - self.filled;
        let cell = self.scan[i] as usize;
        let _ = w;

        let y0 = self.scan_y[i] as i32;
        let mut avail = 0;
        for s in 0..NS {
            avail += self.n[s] - self.used[s];
        }
        if (avail * 4) < r as i32 {
            return;
        }
        // Filler needs an open row it can still reach: the row right above (S rows
        // above are already full and block the way) or any free row further down.
        let above_free = y0 > 0 && !self.in_s(y0 - 1) && g.open[(y0 - 1) as usize] > 0;
        let filler_possible = !self.no_outside && (above_free || self.last_free > y0);
        let exact = !filler_possible || avail * 4 == r as i32;
        let eb = if exact { self.exact_bound(r) } else { 0 };
        if eb < 0 {
            return;
        }
        if self.mode_value && self.best.found {
            // Every piece placed from here covers at least one empty S cell. So either
            // the remaining actives tile the rest of S exactly (the colouring rules
            // apply to them), or some filler takes an S cell and at most
            // floor((r-1)/4) actives fit.
            let ub = if exact {
                self.value + eb
            } else {
                let e2 = self.exact_bound(r);
                let m2 = self.top_marginal(((r as i32) - 1) >> 2);
                self.value + e2.max(m2)
            };
            // Equal value only matters for more rows; fewer filler pieces is cosmetic.
            if ub < self.best.value || (ub == self.best.value && self.k <= self.best.k) {
                return;
            }
        }

        // Transposition table: scan position, piece counts and the rows the future can still touch.
        let mut key = self.zi[i] ^ self.salt;
        for s in 0..NS {
            key ^= self.zu[s * self.m_stride + self.used[s] as usize];
            if self.mode_value {
                key ^= self.za[s * self.m_stride + self.act[s] as usize];
            }
        }
        let ylo = (y0 - 3).max(0) as usize;
        let yhi = (y0 + 3).min(self.h as i32 - 1) as usize;
        for yy in ylo..=yhi {
            key ^= self.rh[yy];
        }
        let slot = key as usize & self.tt_mask;
        if self.tt[slot] == key || self.tt[slot ^ 1] == key {
            return;
        }
        self.tt[slot ^ 1] = self.tt[slot];
        self.tt[slot] = key;

        // Active placements first, highest next-tier shapes first; then filler, cheapest first.
        let mut order = [0u8; NS];
        let mut no = 0usize;
        for s in 0..NS {
            if self.used[s] < self.n[s] {
                order[no] = s as u8;
                no += 1;
            }
        }
        let next_val = |s: u8, me: &Self| -> i32 { me.vals[s as usize].get(me.act[s as usize] as usize).copied().unwrap_or(0) };
        for a in 1..no {
            let mut b = a;
            while b > 0 && next_val(order[b], self) > next_val(order[b - 1], self) {
                order.swap(b, b - 1);
                b -= 1;
            }
        }
        if self.randomize {
            for a in (1..no).rev() {
                let b = (xorshift64(&mut self.rng) % (a as u64 + 1)) as usize;
                order.swap(a, b);
            }
        }

        for pass in 0..2 {
            for oi in 0..no {
                let sh = (if pass == 0 { order[oi] } else { order[no - 1 - oi] }) as usize;
                if self.used[sh] >= self.n[sh] {
                    continue;
                }
                let base = cell * NS + sh;
                let (from, to) = (g.start[base] as usize, g.start[base + 1] as usize);
                for pi in from..to {
                    let p = &g.plc[pi];
                    let yt = p.ytop as usize;
                    let nr = p.nrows as usize;
                    let mut hit = false;
                    for rr in 0..nr {
                        if self.occ[yt + rr] & p.rowmask[rr] != 0 {
                            hit = true;
                            break;
                        }
                    }
                    if hit {
                        continue;
                    }
                    let active = p.rows_bits & !self.s_rows == 0;
                    if active != (pass == 0) {
                        continue;
                    }
                    let (mut in_s, mut dd, mut dd_r, mut dd_c) = (0usize, 0i32, 0i32, 0i32);
                    for rr in 0..nr {
                        self.occ[yt + rr] |= p.rowmask[rr];
                        self.rh[yt + rr] ^= p.zr[rr];
                        if self.s_rows >> (yt + rr) & 1 == 1 {
                            in_s += p.cnt[rr] as usize;
                            dd += p.chk[rr] as i32;
                            dd_r += p.rw[rr] as i32;
                            dd_c += p.cl[rr] as i32;
                        }
                    }
                    if self.creates_dead_pocket(p) {
                        for rr in 0..nr {
                            self.occ[yt + rr] &= !p.rowmask[rr];
                            self.rh[yt + rr] ^= p.zr[rr];
                        }
                        continue;
                    }
                    self.dr -= dd;
                    self.d_rw -= dd_r;
                    self.d_cl -= dd_c;
                    let rv = if active {
                        self.vals[sh][self.act[sh] as usize]
                    } else {
                        self.vals[sh][(self.act[sh] + self.n[sh] - self.used[sh] - 1) as usize]
                    } as usize;
                    self.rem[sh][rv] -= 1;
                    self.filled += in_s;
                    self.used[sh] += 1;
                    if active {
                        self.value += self.vals[sh][self.act[sh] as usize];
                        self.act[sh] += 1;
                    } else {
                        self.wasted += 1;
                    }
                    self.stack.push(pi as u32);

                    self.dfs(i + 1);

                    self.stack.pop();
                    if active {
                        self.act[sh] -= 1;
                        self.value -= self.vals[sh][self.act[sh] as usize];
                    } else {
                        self.wasted -= 1;
                    }
                    self.used[sh] -= 1;
                    self.rem[sh][rv] += 1;
                    self.filled -= in_s;
                    self.dr += dd;
                    self.d_rw += dd_r;
                    self.d_cl += dd_c;
                    for rr in 0..nr {
                        self.occ[yt + rr] &= !p.rowmask[rr];
                        self.rh[yt + rr] ^= p.zr[rr];
                    }
                    if self.stop || self.dive_stop || (!self.mode_value && self.best.found) {
                        return;
                    }
                }
            }
        }
    }

    /// Is there any layout with k complete rows among these row sets?
    fn feasible(&mut self, k: i32, patterns: &[u32], deadline: f64) -> (Option<Best>, bool) {
        let saved = self.deadline;
        self.deadline = saved.min(deadline);
        self.mode_value = false;
        self.k = k;
        self.best = Best::new();
        for &p in patterns {
            if self.stop {
                break;
            }
            self.run_pattern(p);
            if self.best.found {
                break;
            }
        }
        let found = if self.best.found { Some(self.best.clone()) } else { None };
        let timed_out = self.timed_out;
        self.deadline = saved;
        if self.timed_out && self.env.now() <= saved {
            self.stop = false;
            self.timed_out = false;
        }
        let to = timed_out && found.is_none();
        (found, to)
    }

    /// Random restarts: short randomized dives over row sets, used only after the
    /// exact search ran out of time. Returns when the clock reaches `until`.
    fn dives(&mut self, work: &[u32], k: i32, value_mode: bool, until: f64, stop_on_find: bool) {
        if work.is_empty() {
            return;
        }
        let saved_deadline = self.deadline;
        self.deadline = until;
        self.stop = false;
        self.randomize = true;
        self.phase = 2;
        self.mode_value = value_mode;
        self.k = k;
        let mut idx: Vec<usize> = (0..work.len()).collect();
        let mut budget = 20_000u64;
        'outer: loop {
            for a in (1..idx.len()).rev() {
                let b = (xorshift64(&mut self.rng) % (a as u64 + 1)) as usize;
                idx.swap(a, b);
            }
            for &j in idx.iter() {
                if self.env.now() >= until {
                    break 'outer;
                }
                self.dive_left = budget;
                self.run_pattern(work[j]);
                if self.stop || (stop_on_find && self.best.found) {
                    break 'outer;
                }
            }
            budget = (budget * 2).min(2_000_000);
        }
        self.randomize = false;
        self.dive_stop = false;
        self.stop = true;
        self.deadline = saved_deadline;
    }

    fn finish(&mut self, best: Option<Best>, proven: bool) -> SolveOut {
        let elapsed = self.env.now() - self.t0;
        let mut out = SolveOut { k: 0, value: 0, proven, nodes: self.nodes, elapsed, wasted: 0, s_rows: 0, layout: Vec::new() };
        if let Some(b) = best {
            if b.found {
                out.k = b.k;
                out.value = b.value;
                out.wasted = b.wasted;
                out.s_rows = b.s_rows;
                let mut layout = Vec::with_capacity(b.stack.len() * 7);
                self.write_layout(&b.stack, b.s_rows, &mut layout);
                out.layout = layout;
            }
        }
        out
    }

    fn solve_all(&mut self, priority_value: bool, time_limit: f64) -> SolveOut {
        if self.total_n == 0 {
            return self.finish(None, true);
        }
        let hard = self.t0 + time_limit;
        // The exact search gets most of the budget; random restarts use the rest
        // only if it could not finish.
        let exact_until = if time_limit >= 1000.0 { self.t0 + time_limit * 0.8 } else { hard };
        self.deadline = exact_until;
        let kmax = self.k_max();

        if priority_value {
            self.phase = 1;
            let mut best_v = Best::new();
            let mut partial_ub = -1;
            let mut work: Vec<(i32, u32)> = Vec::new();
            let mut kv = kmax;
            while kv >= 1 && !self.stop {
                let root_ub = self.top_values(self.cap_actives(kv));
                if best_v.found && root_ub <= best_v.value {
                    kv -= 1;
                    continue;
                }
                self.mode_value = true;
                self.k = kv;
                self.best = std::mem::replace(&mut best_v, Best::new());
                let (pl, complete) = self.pats(kv as usize);
                if !complete {
                    partial_ub = partial_ub.max(root_ub);
                }
                for &p in pl.iter() {
                    if self.stop {
                        break;
                    }
                    self.run_pattern(p);
                }
                best_v = std::mem::replace(&mut self.best, Best::new());
                kv -= 1;
            }
            let ok = partial_ub < 0 || (best_v.found && best_v.value >= partial_ub);
            let proven = ok && !self.timed_out;
            if self.timed_out && self.env.now() < hard {
                // Restarts over every row count that could still beat the best value.
                for kd in (1..=kmax).rev() {
                    let root_ub = self.top_values(self.cap_actives(kd));
                    if best_v.found && root_ub <= best_v.value {
                        continue;
                    }
                    let (pl, _) = self.pats(kd as usize);
                    for &p in pl.iter() {
                        work.push((kd, p));
                    }
                }
                let now = self.env.now();
                let n_k = (kmax.max(1)) as f64;
                let mut t = now;
                for kd in (1..=kmax).rev() {
                    let list: Vec<u32> = work.iter().filter(|w| w.0 == kd).map(|w| w.1).collect();
                    if list.is_empty() {
                        continue;
                    }
                    let until = (t + (hard - now) / n_k).min(hard);
                    self.best = std::mem::replace(&mut best_v, Best::new());
                    self.dives(&list, kd, true, until, false);
                    best_v = std::mem::replace(&mut self.best, Best::new());
                    t = until;
                }
            }
            return self.finish(Some(best_v), proven);
        }

        // 1. Quick baseline, climbing from 1 row with small time slices.
        self.phase = 0;
        let mut base: Option<Best> = None;
        let mut base_k = 0;
        for kb in 1..=kmax {
            let (pl, _) = self.pats(kb as usize);
            let contiguous: Vec<u32> = pl.into_iter().filter(|&m| is_contiguous(m)).collect();
            let until = self.env.now() + 250.0;
            let (r, _) = self.feasible(kb, &contiguous, until);
            match r {
                Some(b) => {
                    base = Some(b);
                    base_k = kb;
                }
                None => break,
            }
        }
        self.base_k = base_k;

        // 2. Exact: the most rows any layout can complete.
        let mut k_star = base_k;
        let mut best_f = base;
        let mut proven = true;
        let mut p2_timed_out = false;
        let mut k = kmax;
        while k > base_k {
            let (pl, complete) = self.pats(k as usize);
            let (rr, to) = self.feasible(k, &pl, exact_until);
            if let Some(b) = rr {
                k_star = k;
                best_f = Some(b);
                break;
            }
            if to || self.stop {
                proven = false;
                p2_timed_out = true;
                break;
            }
            // Not found among a partial list of row sets: k may still be possible.
            if !complete {
                proven = false;
            }
            k -= 1;
        }
        if p2_timed_out && self.env.now() < hard {
            // Random restarts for more rows, using half of what is left.
            let now = self.env.now();
            let until_all = now + (hard - now) / 2.0;
            let ks: Vec<i32> = ((k_star + 1)..=kmax).rev().collect();
            let mut t = now;
            for (ix, &kd) in ks.iter().enumerate() {
                let share = (until_all - t) / (ks.len() - ix) as f64;
                let until = (t + share).min(until_all);
                let (pl, _) = self.pats(kd as usize);
                self.best = Best::new();
                self.dives(&pl, kd, false, until, true);
                if self.best.found {
                    k_star = kd;
                    best_f = Some(self.best.clone());
                    break;
                }
                t = until;
            }
        }
        let bf = match best_f {
            Some(b) => b,
            None => {
                let p = proven && !self.timed_out;
                return self.finish(None, p);
            }
        };

        // 3. Best value at that row count.
        self.phase = 1;
        self.mode_value = true;
        self.k = k_star;
        self.best = bf;
        let (pk, complete) = self.pats(k_star as usize);
        for &p in pk.iter() {
            if self.stop {
                break;
            }
            self.run_pattern(p);
        }
        // With a partial row-set list the value is still proven when it reaches the
        // most any k_star-row layout could hold.
        if self.timed_out || (!complete && self.best.value < self.top_values(self.cap_actives(k_star))) {
            proven = false;
        }
        if self.timed_out && self.env.now() < hard {
            self.dives(&pk, k_star, true, hard, false);
        }
        let best = std::mem::replace(&mut self.best, Best::new());
        self.finish(Some(best), proven)
    }
}

pub fn solve<E: Env>(g: &Geo, req: &Req, env: &mut E) -> SolveOut {
    let mut s = Solver::new(g, env, req.counts, req.time_limit);
    s.solve_all(req.priority_value, req.time_limit)
}

/// What extra pieces would complete one more row? Tries m extra copies of each shape.
pub fn find_hints<E: Env>(g: &Geo, req: &Req, k: i32, env: &mut E) -> Option<Hints> {
    let hc = g.countable_rows();
    if k >= hc {
        return None;
    }
    let total: i32 = req.counts.iter().map(|r| r.iter().sum::<i32>()).sum();
    let target = k + 1;
    let need = g.min_open_sum(target as usize) - 4 * total;
    let m = 1.max((need + 3).div_euclid(4));
    let mut out = Hints { target, m, shapes: Vec::new(), unknown: Vec::new() };
    if m > 6 {
        return Some(out);
    }
    for s in 0..NS {
        let mut counts = req.counts;
        counts[s][NT - 1] += m;
        let mut sv = Solver::new(g, env, counts, 1500.0);
        let (pl, complete) = sv.pats(target as usize);
        let until = sv.deadline;
        let (r, to) = sv.feasible(target, &pl, until);
        if r.is_some() {
            out.shapes.push(s as i32);
        } else if to || !complete {
            out.unknown.push(s as i32);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    struct TestEnv {
        t: Instant,
        progress_calls: u32,
    }
    impl TestEnv {
        fn new() -> Self {
            TestEnv { t: Instant::now(), progress_calls: 0 }
        }
    }
    impl Env for TestEnv {
        fn now(&mut self) -> f64 {
            self.t.elapsed().as_secs_f64() * 1000.0
        }
        fn progress(&mut self, _info: &Progress, layout: &[i32]) {
            assert_eq!(layout.len() % 7, 0);
            self.progress_calls += 1;
        }
    }

    fn req(w: usize, h: usize, counts: [[i32; NT]; NS], value: bool) -> Req {
        Req { w, h, priority_value: value, time_limit: 10_000.0, counts, blocked: [0; MAX_H] }
    }

    fn run(r: &Req) -> SolveOut {
        let g = Geo::new(r.w, r.h, &r.blocked);
        solve(&g, r, &mut TestEnv::new())
    }

    /// Re-scores a layout from scratch: no overlaps, inside the board, off blocked
    /// cells, no more pieces than owned, and the claimed rows and value hold.
    fn check_layout(r: &Req, out: &SolveOut) {
        let (w, h) = (r.w, r.h);
        let mut grid = vec![false; w * h];
        let mut used = [[0i32; NT]; NS];
        let pieces: Vec<&[i32]> = out.layout.chunks(7).collect();
        for p in pieces.iter() {
            let (s, t) = (p[0] as usize, p[1] as usize);
            used[s][t] += 1;
            for &c in &p[3..7] {
                let c = c as usize;
                assert!(c < w * h, "cell off the board");
                assert!(!grid[c], "overlap at {}", c);
                assert_eq!(r.blocked[c / w] >> (c % w) & 1, 0, "piece on a blocked cell");
                grid[c] = true;
            }
        }
        for s in 0..NS {
            for t in 0..NT {
                assert!(used[s][t] <= r.counts[s][t], "uses more pieces than owned");
            }
        }
        let mut full = 0u32;
        let mut k = 0;
        for y in 0..h {
            let open: Vec<usize> = (0..w).filter(|&x| r.blocked[y] >> x & 1 == 0).collect();
            if !open.is_empty() && open.iter().all(|&x| grid[y * w + x]) {
                full |= 1 << y;
                k += 1;
            }
        }
        assert!(k >= out.k, "claimed {} rows, only {} full", out.k, k);
        let mut value = 0;
        for p in pieces.iter() {
            let inside = p[3..7].iter().all(|&c| full >> (c as usize / w) & 1 == 1);
            if inside {
                value += TIER_VALUES[p[1] as usize];
            }
            assert_eq!(p[2] == 1, p[3..7].iter().all(|&c| out.s_rows >> (c as usize / w) & 1 == 1));
        }
        assert!(value >= out.value, "claimed value {}, layout scores {}", out.value, value);
    }

    fn counts(list: &[(usize, usize, i32)]) -> [[i32; NT]; NS] {
        let mut c = [[0i32; NT]; NS];
        for &(s, t, n) in list {
            c[s][t] += n;
        }
        c
    }

    #[test]
    fn rotations_are_distinct_and_unmirrored() {
        let n: Vec<usize> = (0..NS).map(|s| rotations(s).len()).collect();
        assert_eq!(n, vec![1, 2, 4, 4, 4]);
        // L and J never coincide: no mirroring.
        for l in rotations(L_SHAPE) {
            assert!(!rotations(J_SHAPE).contains(&l));
        }
        // Every rotation keeps 4 distinct cells in a normalised box.
        for s in 0..NS {
            for r in rotations(s) {
                assert_eq!(r.iter().map(|c| c.0).min(), Some(0));
                assert_eq!(r.iter().map(|c| c.1).min(), Some(0));
                let mut v = r.to_vec();
                v.dedup();
                assert_eq!(v.len(), 4);
            }
        }
    }

    #[test]
    fn placements_stay_on_a_20x20_board() {
        let g = Geo::new(20, 20, &[0; MAX_H]);
        assert!(!g.plc.is_empty());
        for p in g.plc.iter() {
            assert!(p.nrows >= 1 && p.nrows <= 4);
            assert!(p.ytop as usize + p.nrows as usize <= 20);
            let mut bits = 0;
            for r in 0..p.nrows as usize {
                assert_eq!(p.rowmask[r] >> 20, 0, "row mask past column 19");
                bits += p.rowmask[r].count_ones();
            }
            assert_eq!(bits, 4);
            for &c in p.cells.iter() {
                assert!((c as usize) < 400);
            }
        }
        // The bottom-right cell is covered by placements of every shape.
        let c = 399;
        for s in 0..NS {
            assert!(g.start[c * NS + s + 1] > g.start[c * NS + s], "shape {} cannot reach the corner", s);
        }
    }

    #[test]
    fn corner_placements_clip_at_the_edges() {
        let g = Geo::new(4, 1, &[0; MAX_H]);
        // On a 4 x 1 board only a flat bar fits, anchored at each of its 4 cells.
        assert_eq!(g.plc.len(), 4);
        let g2 = Geo::new(1, 4, &[0; MAX_H]);
        assert_eq!(g2.plc.len(), 4);
    }

    #[test]
    fn single_bar_completes_one_row() {
        let r = req(4, 1, counts(&[(1, 0, 1)]), false);
        let out = run(&r);
        assert_eq!((out.k, out.value, out.proven), (1, 7, true));
        check_layout(&r, &out);
    }

    #[test]
    fn filler_scores_nothing() {
        // 2 x 3 board, one square: it fills two rows of the bottom pair, value 7;
        // the third row stays open.
        let r = req(2, 3, counts(&[(0, 0, 1)]), false);
        let out = run(&r);
        assert_eq!((out.k, out.value), (2, 7));
        check_layout(&r, &out);
        // A bar on a 3-wide board only fits upright and fills one cell per row:
        // no row completes.
        let r2 = req(3, 4, counts(&[(1, 0, 1)]), false);
        let out2 = run(&r2);
        assert_eq!((out2.k, out2.value, out2.proven), (0, 0, true));
        // 4 x 3 with a bar and a square: the bar closes one row; the square cannot
        // close another alone, so the bar is active and the square unused or filler.
        let r3 = req(4, 3, counts(&[(1, 2, 1), (0, 0, 1)]), false);
        let out3 = run(&r3);
        assert_eq!((out3.k, out3.value), (1, 5));
        check_layout(&r3, &out3);
    }

    #[test]
    fn two_t_pieces_cannot_fill_a_4x2() {
        let r = req(4, 2, counts(&[(4, 0, 2)]), false);
        let out = run(&r);
        assert_eq!(out.k, 0);
        assert!(out.proven);
    }

    #[test]
    fn four_t_pieces_tile_a_4x4() {
        let r = req(4, 4, counts(&[(4, 0, 4)]), false);
        let out = run(&r);
        assert_eq!((out.k, out.value, out.proven), (4, 28, true));
        check_layout(&r, &out);
    }

    #[test]
    fn full_20x20_board_of_squares() {
        let r = req(20, 20, counts(&[(0, 0, 100)]), false);
        let out = run(&r);
        assert_eq!((out.k, out.value, out.proven), (20, 700, true));
        check_layout(&r, &out);
    }

    #[test]
    fn known_optimum_tall_custom_board() {
        // Found by the JS solver review: 3 x 13, best is 5 rows with value 17.
        let r = req(3, 13, [[0; 7], [0; 7], [0, 1, 1, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 1], [0, 1, 0, 0, 0, 0, 0]], false);
        let out = run(&r);
        assert_eq!((out.k, out.value, out.proven), (5, 17, true));
        check_layout(&r, &out);
    }

    #[test]
    fn known_optimum_doomsteed_parity() {
        // Needs the checkerboard rule to prove quickly: 5 rows, value 93.
        let r = req(12, 8, [[1, 1, 0, 0, 0, 0, 0], [2, 1, 0, 0, 0, 0, 0], [3, 1, 1, 0, 1, 0, 0], [0; 7], [1, 3, 0, 1, 0, 0, 0]], false);
        let out = run(&r);
        assert_eq!((out.k, out.value, out.proven), (5, 93, true));
        assert!(out.elapsed < 2000.0, "parity bound should prove this fast, took {} ms", out.elapsed);
        check_layout(&r, &out);
    }

    #[test]
    fn value_priority_never_scores_less() {
        // "Highest value" may give up rows for value, never the other way round.
        let c = counts(&[(2, 0, 2), (1, 6, 2)]);
        let a = run(&req(4, 4, c, false));
        let b = run(&req(4, 4, c, true));
        assert!(b.value >= a.value);
        assert!(a.k >= b.k);
        check_layout(&req(4, 4, c, false), &a);
        check_layout(&req(4, 4, c, true), &b);
    }

    #[test]
    fn blocked_cells_are_respected() {
        let mut r = req(4, 2, counts(&[(1, 0, 1), (2, 0, 1)]), false);
        r.blocked[1] = 0b1000; // cell (3, 1) blocked: row 1 has 3 open cells
        let out = run(&r);
        // Row 0 by the bar; row 1's three open cells can't be filled by one 4-cell piece.
        assert_eq!(out.k, 1);
        check_layout(&r, &out);
        // A fully blocked row never counts as complete.
        let mut r2 = req(2, 3, counts(&[(0, 0, 1)]), false);
        r2.blocked[2] = 0b11;
        let out2 = run(&r2);
        assert_eq!((out2.k, out2.value), (2, 7));
        check_layout(&r2, &out2);
    }

    #[test]
    fn mirror_dedup_only_on_symmetric_boards() {
        let g = Geo::new(5, 6, &[0; MAX_H]);
        assert!(g.symmetric);
        let (a, _) = patterns_for(&g, 2);
        let mut bl = [0u32; MAX_H];
        bl[0] = 1;
        let g2 = Geo::new(5, 6, &bl);
        assert!(!g2.symmetric);
        let (b, _) = patterns_for(&g2, 2);
        assert!(b.len() > a.len(), "an asymmetric board must try both mirrors");
        assert_eq!(b.len(), 15); // C(6, 2)
    }

    #[test]
    fn hints_name_a_shape_that_closes_another_row() {
        // 4 x 2 with one bar: one row. One more bar closes row 2.
        let r = req(4, 2, counts(&[(1, 0, 1)]), false);
        let g = Geo::new(4, 2, &r.blocked);
        let h = find_hints(&g, &r, 1, &mut TestEnv::new()).expect("hints");
        assert_eq!(h.target, 2);
        assert_eq!(h.m, 1);
        assert!(h.shapes.contains(&1), "a second bar fills the other row");
        assert!(!h.shapes.contains(&4), "one T cannot fill a 4-cell row alone");
    }

    // Counts heap allocations made by the current thread, so tests running in
    // parallel don't disturb each other.
    mod alloc_count {
        use std::alloc::{GlobalAlloc, Layout, System};
        use std::cell::Cell;
        thread_local!(pub static ALLOCS: Cell<usize> = const { Cell::new(0) });
        pub struct Counting;
        unsafe impl GlobalAlloc for Counting {
            unsafe fn alloc(&self, l: Layout) -> *mut u8 {
                let _ = ALLOCS.try_with(|c| c.set(c.get() + 1));
                System.alloc(l)
            }
            unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
                System.dealloc(p, l)
            }
        }
        #[global_allocator]
        static GLOBAL: Counting = Counting;
    }

    #[test]
    fn search_loop_does_not_allocate() {
        // A long value search: well over 100k positions in the time given.
        let r = Req {
            w: 12,
            h: 8,
            priority_value: true,
            time_limit: 1200.0,
            counts: [[1, 0, 0, 1, 0, 1, 1], [1, 1, 1, 0, 0, 1, 0], [0, 1, 0, 1, 0, 0, 0], [1, 0, 0, 2, 0, 0, 0], [0, 0, 0, 0, 1, 0, 0]],
            blocked: [0; MAX_H],
        };
        let g = Geo::new(r.w, r.h, &r.blocked);
        let mut env = TestEnv::new();
        let before = alloc_count::ALLOCS.with(|c| c.get());
        let out = solve(&g, &r, &mut env);
        let allocs = alloc_count::ALLOCS.with(|c| c.get()) - before;
        assert!(out.nodes > 100_000, "search too short to tell: {} nodes", out.nodes);
        // Setup (tables, row-set lists, result copies) allocates a bounded amount;
        // nothing per position. Even 1 allocation per 100 positions would exceed this.
        assert!(allocs < 2_000, "{} allocations for {} positions", allocs, out.nodes);
        eprintln!("search_loop_does_not_allocate: {} positions, {} allocations", out.nodes, allocs);
    }

    #[test]
    fn progress_reports_during_long_searches() {
        // 9 x 8 full-board tiling: long enough to emit progress at least once.
        let r = req(9, 8, [[0, 0, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0], [1, 1, 4, 0, 0, 0, 0], [1, 1, 1, 0, 1, 0, 0]], true);
        let g = Geo::new(9, 8, &r.blocked);
        let mut env = TestEnv::new();
        let out = solve(&g, &r, &mut env);
        check_layout(&r, &out);
        if out.elapsed > 400.0 {
            assert!(env.progress_calls > 0);
        }
    }
}
