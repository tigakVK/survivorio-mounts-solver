# Survivor.io Mount Components Solver

Enter the mount components you own and get the layout that completes the most rows,
or the highest total value. It covers the Electric Scooter, Tech Hoverboard and Doomsteed,
plus custom boards up to 20×20 with blocked cells.

**Live:** https://tigakvk.github.io/survivorio-mounts-solver/

This started as a rewrite of the fan-made solver at survivorio-mounts-solver.pages.dev and
keeps its piece artwork.

## Scoring rules

- A row counts only when every open (non-blocked) cell in it is filled. A row that is
  entirely blocked never counts.
- A piece adds its tier value only if all of its cells sit in complete rows. Otherwise it
  is filler. Tier values: Red 7, Orange• 6, Orange 5, Purple• 4, Purple 3, Blue 2, Green 1.
- Pieces rotate but do not mirror, so L and J are different pieces.
- "Most rows" completes as many rows as possible, then maximizes value. "Highest value"
  maximizes value first, then rows.

## What the page does

- An exact solver. "Best possible layout" means it has been proven. If the time runs out,
  the page says a better layout may exist and offers a longer search.
- While it searches, the board shows the best layout found so far. A status line shows
  positions searched, positions per second and time used, with a **Stop** button (or Esc)
  that keeps the best layout so far.
- Hints say how many more pieces of which shape would complete another row.
- On custom boards, **Block cells** lets you tap cells to block or unblock them. With the
  keyboard, arrow keys move and Space toggles.
- Tap a piece to add one and its − to remove one. There is also Undo (Ctrl+Z), shareable
  links (mount, pieces, priority and blocked cells are all in the URL), saving the board as
  an image, and a phone layout.
- Everything runs in your browser. Nothing is sent anywhere.

## How it is built

```
solver-wasm/            Rust solver, compiled to WebAssembly (no dependencies)
  src/solver.rs           search engine and its unit tests
  src/lib.rs              WebAssembly entry points (plain exports, fixed i32 buffers)
web/                    the static site: deploy this folder as-is
  index.html, styles.css, app.js
  worker.js               runs one solve per Web Worker
  solver.wasm             built from solver-wasm/ (committed, so any static host works)
  solver-fallback.js      the JS solver, used only if WebAssembly is unavailable
scripts/build-wasm.js   builds solver.wasm and checks its exports
test/parity.js          WebAssembly vs JS solver: same answers, valid layouts
.github/workflows/      tests, builds and deploys to GitHub Pages
```

**The solver.**
- The board is one 32-bit mask per row. Placing a piece is an OR on at most four rows, and
  "row full" is a single comparison. Every placement (shape × rotation × the cell it
  covers) is precomputed once per board.
- For each set of rows to complete, the search fills the empty cells of those rows in
  reading order, trying every placement that covers the next one. Pieces that poke into
  other rows are filler.
- **Pruning:**
  - piece-count limits;
  - two colouring rules (below);
  - sealed pockets of empty cells that can never be filled, found with row-mask flood fills;
  - a 2²⁰-entry transposition table of positions already searched.
- **The colouring rules:**
  - Checkerboard: every piece except the T covers 2 + 2 cells, and a T covers 3 + 1. So the
    number of T pieces is constrained.
  - Stripes: colour the rows (or columns) in alternating stripes. An L or J always covers
    3 + 1, while squares and bars cover a multiple of 4 more of one colour. So the L + J
    count is constrained too.
- If the exact search runs out of its time (80% of the budget), the rest goes to seeded
  random restarts that look for a better layout. Those results are never marked as proven.
- The search loop allocates no memory. A unit test counts allocations over a 2-million-position
  search and finds 73, all from setup.

**The page.**
- The WebAssembly module is compiled once on the main thread and passed to a fresh worker
  for each solve, so starting a worker takes about a millisecond.
- A running search can't read messages, so cancelling means terminating the worker.
  Replies from an older run are ignored by run number.

## Development

You need [Rust](https://rustup.rs) with the WebAssembly target, Node.js 18 or newer, and
Python 3 (only to serve the folder locally).

```
rustup target add wasm32-unknown-unknown
```

Build `web/solver.wasm`:

```
node scripts/build-wasm.js
```

Run the Rust unit tests:

```
cargo test --release --manifest-path solver-wasm/Cargo.toml
```

Check the WebAssembly solver against the JS solver. This re-scores every layout from
scratch and fails on any disagreement where both solvers proved their answer.
`--quick` runs a smaller set.

```
node test/parity.js
```

Serve the site locally at http://localhost:8765/:

```
python -m http.server 8765 --bind 127.0.0.1 --directory web
```

`npm run build`, `npm test` and `npm run serve` do the same things.

On Windows, if the build fails with linker error `LNK1104`, the checkout path is too long
for the linker. Set a short target folder first, for example
`set CARGO_TARGET_DIR=C:\cargo-target`.

## Deploying

- **GitHub Pages:** the workflow in `.github/workflows/pages.yml` runs the tests, rebuilds
  `solver.wasm` from source and deploys `web/` on every push to `main`. In the repository
  settings, set **Pages → Source** to **GitHub Actions**.
- **Any other static host** (Cloudflare Pages, Netlify, a plain web server): publish the
  `web/` folder. No build step is needed, because `solver.wasm` is committed. For
  Cloudflare Pages, leave the build command empty and set the output directory to `web`.
  The server must send `.wasm` files as `application/wasm`. Most do; if not, the page still
  works, just a little slower to start.
