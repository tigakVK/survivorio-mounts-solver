// Builds the Rust solver to WebAssembly and copies it to web/solver.wasm.
// Usage: node scripts/build-wasm.js
// Needs Rust with the wasm32-unknown-unknown target (see README).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const manifest = path.join(root, 'solver-wasm', 'Cargo.toml');
const targetDir = process.env.CARGO_TARGET_DIR || path.join(root, 'solver-wasm', 'target');

execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', manifest], {
  stdio: 'inherit',
  env: Object.assign({}, process.env, { CARGO_TARGET_DIR: targetDir }),
});

const built = path.join(targetDir, 'wasm32-unknown-unknown', 'release', 'mount_solver.wasm');
const dest = path.join(root, 'web', 'solver.wasm');
fs.copyFileSync(built, dest);

// Check the module exposes what worker.js expects before shipping it.
const mod = new WebAssembly.Module(fs.readFileSync(dest));
const exportNames = WebAssembly.Module.exports(mod).map((e) => e.name);
const imports = WebAssembly.Module.imports(mod).map((i) => i.module + '.' + i.name);
for (const name of ['memory', 'input_ptr', 'output_ptr', 'solve', 'hints']) {
  if (!exportNames.includes(name)) throw new Error('solver.wasm is missing export ' + name);
}
for (const name of imports) {
  if (name !== 'env.now_ms' && name !== 'env.progress') throw new Error('solver.wasm has an unexpected import ' + name);
}
console.log('web/solver.wasm written, ' + fs.statSync(dest).size + ' bytes; imports: ' + imports.join(', '));
