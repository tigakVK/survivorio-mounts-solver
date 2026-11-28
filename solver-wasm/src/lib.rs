//! WebAssembly entry points for the mount solver.
//!
//! No bindings generator: the page talks to the module through three fixed i32
//! buffers in linear memory.
//!
//! Input (write at `input_ptr()`, then call `solve()` or `hints(k)`):
//!   [0] width  [1] height  [2] priority (0 = most rows, 1 = highest value)
//!   [3] time limit in ms   [4..39] counts, shape-major (shape * 7 + tier)
//!   [39..59] blocked cells, one bit mask per row (bit x = column x)
//!
//! `solve()` writes at `output_ptr()` and returns the number of i32s written:
//!   [0] rows  [1] value  [2] proven  [3] nodes low  [4] nodes high  [5] elapsed ms
//!   [6] filler count  [7] row-set mask  [8] pieces, then 7 per piece:
//!   shape, tier, active, cell, cell, cell, cell (cell = y * width + x)
//!
//! `hints(k)` writes [target, m, n, shapes.., u, unknown..] or [-1] when there is
//! no next row, and returns the length.
//!
//! Imports (module "env"): `now_ms() -> f64` and `progress(ptr, len)`, called about
//! five times a second with: [phase, k, best rows, best value, nodes low,
//! nodes high, elapsed ms, pieces, then 7 per piece as above].

pub mod solver;
pub use solver::*;

pub const INPUT_LEN: usize = 64;
pub const OUTPUT_LEN: usize = 16 + MAX_PIECES * 7;
pub const PROGRESS_LEN: usize = 16 + MAX_PIECES * 7;

/// Parses the input layout described above into a request.
pub fn parse_input(input: &[i32]) -> Req {
    let w = input[0].clamp(1, MAX_W as i32) as usize;
    let h = input[1].clamp(1, MAX_H as i32) as usize;
    let mut counts = [[0i32; NT]; NS];
    for s in 0..NS {
        for t in 0..NT {
            counts[s][t] = input[4 + s * NT + t].clamp(0, 99);
        }
    }
    let mut blocked = [0u32; MAX_H];
    for y in 0..h {
        blocked[y] = input[39 + y] as u32;
    }
    Req { w, h, priority_value: input[2] == 1, time_limit: input[3].clamp(50, 600_000) as f64, counts, blocked }
}

/// Writes a finished solve in the output layout; returns its length.
pub fn encode_output(out: &SolveOut, buf: &mut [i32]) -> usize {
    buf[0] = out.k;
    buf[1] = out.value;
    buf[2] = out.proven as i32;
    buf[3] = (out.nodes & 0xFFFF_FFFF) as u32 as i32;
    buf[4] = (out.nodes >> 32) as u32 as i32;
    buf[5] = out.elapsed.round() as i32;
    buf[6] = out.wasted.max(0);
    buf[7] = out.s_rows as i32;
    let pieces = out.layout.len() / 7;
    buf[8] = pieces as i32;
    let n = out.layout.len().min(buf.len() - 9);
    buf[9..9 + n].copy_from_slice(&out.layout[..n]);
    9 + n
}

pub fn encode_hints(h: &Option<Hints>, buf: &mut [i32]) -> usize {
    match h {
        None => {
            buf[0] = -1;
            1
        }
        Some(h) => {
            let mut i = 0;
            let mut put = |v: i32| {
                buf[i] = v;
                i += 1;
            };
            put(h.target);
            put(h.m);
            put(h.shapes.len() as i32);
            for &s in h.shapes.iter() {
                put(s);
            }
            put(h.unknown.len() as i32);
            for &s in h.unknown.iter() {
                put(s);
            }
            i
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use core::cell::UnsafeCell;

    struct Buf<const N: usize>(UnsafeCell<[i32; N]>);
    // The module runs on one thread (a worker), so sharing these is fine.
    unsafe impl<const N: usize> Sync for Buf<N> {}

    static INPUT: Buf<INPUT_LEN> = Buf(UnsafeCell::new([0; INPUT_LEN]));
    static OUTPUT: Buf<OUTPUT_LEN> = Buf(UnsafeCell::new([0; OUTPUT_LEN]));
    static PROGRESS: Buf<PROGRESS_LEN> = Buf(UnsafeCell::new([0; PROGRESS_LEN]));

    #[link(wasm_import_module = "env")]
    extern "C" {
        fn now_ms() -> f64;
        fn progress(ptr: *const i32, len: i32);
    }

    struct WasmEnv;

    impl Env for WasmEnv {
        fn now(&mut self) -> f64 {
            unsafe { now_ms() }
        }
        fn progress(&mut self, info: &Progress, layout: &[i32]) {
            let buf = unsafe { &mut *PROGRESS.0.get() };
            buf[0] = info.phase;
            buf[1] = info.k;
            buf[2] = info.best_k;
            buf[3] = info.best_value;
            buf[4] = (info.nodes & 0xFFFF_FFFF) as u32 as i32;
            buf[5] = (info.nodes >> 32) as u32 as i32;
            buf[6] = info.elapsed.round() as i32;
            let n = layout.len().min(PROGRESS_LEN - 8);
            buf[7] = (n / 7) as i32;
            buf[8..8 + n].copy_from_slice(&layout[..n]);
            unsafe { progress(buf.as_ptr(), (8 + n) as i32) };
        }
    }

    #[no_mangle]
    pub extern "C" fn input_ptr() -> *mut i32 {
        INPUT.0.get() as *mut i32
    }

    #[no_mangle]
    pub extern "C" fn output_ptr() -> *const i32 {
        OUTPUT.0.get() as *const i32
    }

    #[no_mangle]
    pub extern "C" fn solve() -> i32 {
        let input = unsafe { &*INPUT.0.get() };
        let req = parse_input(input);
        let geo = Geo::new(req.w, req.h, &req.blocked);
        let out = super::solver::solve(&geo, &req, &mut WasmEnv);
        let buf = unsafe { &mut *OUTPUT.0.get() };
        encode_output(&out, buf) as i32
    }

    #[no_mangle]
    pub extern "C" fn hints(k: i32) -> i32 {
        let input = unsafe { &*INPUT.0.get() };
        let req = parse_input(input);
        let geo = Geo::new(req.w, req.h, &req.blocked);
        let h = find_hints(&geo, &req, k, &mut WasmEnv);
        let buf = unsafe { &mut *OUTPUT.0.get() };
        encode_hints(&h, buf) as i32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn input_round_trip() {
        let mut input = [0i32; INPUT_LEN];
        input[0] = 12;
        input[1] = 8;
        input[2] = 1;
        input[3] = 5000;
        input[4 + 2 * NT + 3] = 4; // four Purple• L pieces
        input[39 + 7] = 0b1000_0000_0001;
        let r = parse_input(&input);
        assert_eq!((r.w, r.h, r.priority_value, r.time_limit), (12, 8, true, 5000.0));
        assert_eq!(r.counts[2][3], 4);
        assert_eq!(r.blocked[7], 0b1000_0000_0001);
        // Out-of-range sizes are clamped, never trusted.
        input[0] = 99;
        input[1] = -3;
        let r2 = parse_input(&input);
        assert_eq!((r2.w, r2.h), (MAX_W, 1));
    }

    #[test]
    fn output_layout() {
        let out = SolveOut { k: 2, value: 9, proven: true, nodes: (5u64 << 32) | 7, elapsed: 3.4, wasted: 1, s_rows: 6, layout: vec![1, 0, 1, 0, 1, 2, 3] };
        let mut buf = [0i32; OUTPUT_LEN];
        let n = encode_output(&out, &mut buf);
        assert_eq!(n, 16);
        assert_eq!(&buf[..9], &[2, 9, 1, 7, 5, 3, 1, 6, 1]);
        assert_eq!(&buf[9..16], &[1, 0, 1, 0, 1, 2, 3]);
        let mut hb = [0i32; 16];
        assert_eq!(encode_hints(&None, &mut hb), 1);
        assert_eq!(hb[0], -1);
        let h = Some(Hints { target: 3, m: 2, shapes: vec![0, 4], unknown: vec![1] });
        let len = encode_hints(&h, &mut hb);
        assert_eq!(&hb[..len], &[3, 2, 2, 0, 4, 1, 1]);
    }
}
