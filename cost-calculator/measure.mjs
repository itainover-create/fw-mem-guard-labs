// What does a line of C or C++ take in Flash, static RAM, heap and stack, and what do several lines take together?
// Usage: node measure.mjs [--json results.json]
// ARM_GCC is the tool prefix (default: arm-none-eabi- from PATH), QEMU the emulator (default: qemu-system-arm).
// CORES limits the processors, for example CORES=m0plus,m4f. LINES limits the lines, for example LINES=printf_int,rand.
// --build <folder> only builds, --run <folder> only runs: for a compiler and an emulator on two computers.
import {execFile} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import allLines from './lines.mjs';
import {elf, inputSections} from './files.mjs';
import {total} from './sum.mjs';

// The emulator runs Cortex-M0+ code on its Cortex-M3: there is no board for it, and the instructions are a part of those of the M3.
const CORES = {
  m0plus: {name: 'Cortex-M0+', options: '-mcpu=cortex-m0plus -mthumb', board: 'mps2-an385'},
  m3: {name: 'Cortex-M3', options: '-mcpu=cortex-m3 -mthumb', board: 'mps2-an385'},
  m4f: {name: 'Cortex-M4F', options: '-mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard', board: 'mps2-an386'},
  m7: {name: 'Cortex-M7', options: '-mcpu=cortex-m7 -mthumb -mfpu=fpv5-d16 -mfloat-abi=hard', board: 'mps2-an500'},
  m33: {name: 'Cortex-M33', options: '-mcpu=cortex-m33 -mthumb -mfpu=fpv5-sp-d16 -mfloat-abi=hard', board: 'mps2-an505', flash: 0x10000000, ram: 0x38000000}
};
const LIBS = {nano: {headers: 'nano', options: ['--specs=nano.specs']}, mixed: {headers: 'nano', options: ['--specs=nano.specs', '-l:libstdc++.a']}, full: {headers: 'full', options: []}};
const SELECTIONS = 40; // random selections per processor and library, to check the sums
const here = path.dirname(fileURLToPath(import.meta.url)), prefix = process.env.ARM_GCC || 'arm-none-eabi-', qemu = process.env.QEMU || 'qemu-system-arm';
const args = process.argv.slice(2), take = n => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; }, pick = (v, all) => v ? all.filter(x => v.split(',').includes(x.id || x)) : all;
const json = take('--json'), onlyBuild = take('--build'), onlyRun = take('--run'), out = path.resolve(onlyBuild || onlyRun || mkdtempSync(path.join(tmpdir(), 'cost-calculator-')));
const cores = pick(process.env.CORES, Object.keys(CORES)), lines = pick(process.env.LINES, allLines);
const exec = (tool, list, cwd, timeout = 0) => new Promise((ok, no) => execFile(tool, list, {cwd, timeout, maxBuffer: 1 << 26}, (e, so, se) => e && !timeout ? no(new Error(se || e.message)) : ok(so + se)));
let busy = 0; const waiting = [];
const limited = async job => { if (busy >= 8) await new Promise(r => waiting.push(r)); busy++; try { return await job(); } finally { busy--; waiting.shift()?.(); } };
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);

/* ---------- build ---------- */
const source = l => `${(l.include || []).map(h => `#include <${h}>\n`).join('')}extern volatile int v, w;\nextern volatile float x, y;\nextern char text[32];\nextern int items[4];\n${l.include?.includes('time.h') ? 'extern struct tm now;\nextern time_t seconds;\n' : ''}${l.more || ''}
${l.cpp ? 'extern "C" ' : ''}void line_${l.id}(void);
void line_${l.id}(void) { ${[l.before, l.body || l.code, l.after].filter(Boolean).join(' ')} }
__attribute__((section(".lines"), used)) void (*const entry_${l.id})(void) = line_${l.id};
`;
// The same random numbers on every computer.
function random(seed) { let s = seed; return n => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor(s / 4294967296 * n); }; }
function selections(can) {
  const dice = random(2027), list = [];
  while (can.length > 3 && list.length < SELECTIONS) { const size = 2 + dice(Math.min(11, can.length - 2)), some = new Set(); while (some.size < size) some.add(can[dice(can.length)].id); list.push([...some]); }
  return list;
}
async function build() {
  mkdirSync(out, {recursive: true});
  const ld = (await exec(prefix + 'ld', ['--version'], out)).split(/\r?\n/)[0], minor = Number(/ 2\.(\d+)/.exec(ld)[1]), old = minor < 37, script = readFileSync(path.join(here, 'link.ld'), 'utf8');
  const gcc = parseInt(/\) (\d+)/.exec((await exec(prefix + 'gcc', ['--version'], out)).split(/\r?\n/)[0])[1], 10), can = lines.filter(l => !(l.since > gcc));
  const programs = [], common = ['-Os', '-ffunction-sections', '-fdata-sections'];
  await Promise.all(cores.map(async core => {
    const c = CORES[core], dir = path.join(out, core), options = [...c.options.split(' '), ...common];
    for (const h of ['nano', 'full']) mkdirSync(path.join(dir, h), {recursive: true});
    const at = n => '0x' + n.toString(16).padStart(8, '0');
    // ld before 2.37 does not know the word READONLY.
    writeFileSync(path.join(dir, 'link.ld'), (old ? script.replace('(READONLY) ', '') : script).replace('@FLASH@', at(c.flash || 0)).replace('@RAM@', at(c.ram || 0x20000000)));
    for (const l of can) writeFileSync(path.join(dir, `line_${l.id}.${l.cpp ? 'cpp' : 'c'}`), source(l));
    const specs = h => h === 'nano' ? ['--specs=nano.specs'] : [];
    await Promise.all(['nano', 'full'].flatMap(h => [
      ...['start', 'assert'].map(f => limited(() => exec(prefix + 'gcc', [...options, ...specs(h), '-fno-tree-loop-distribute-patterns', '-c', path.join(here, f + '.c'), '-o', `${h}/${f}.o`], dir))),
      ...can.map(l => limited(() => exec(prefix + (l.cpp ? 'g++' : 'gcc'), [...options, ...specs(h), ...(l.flags || '').split(' ').filter(Boolean), '-c', `line_${l.id}.${l.cpp ? 'cpp' : 'c'}`, '-o', `${h}/line_${l.id}.o`], dir)))]));
    async function link(lib, name, ids, kind) {
      const L = LIBS[lib], file = `${lib}-${name}`, nano = L.headers === 'nano' ? [...new Set(ids.flatMap(id => (lines.find(l => l.id === id).nano || []).filter(o => o !== '-u')))].flatMap(o => ['-u', o]) : [];
      const program = {core, lib, name, ids, kind, file: `${core}/${file}.elf`};
      const command = (file, ...more) => exec(prefix + 'g++', [...options, ...specs(L.headers), '-T', 'link.ld', '-Wl,--gc-sections', `-Wl,-Map=${file}.map`, '-Wl,--wrap=malloc,--wrap=_malloc_r,--wrap=_calloc_r,--wrap=_free_r', `${L.headers}/start.o`, ...more, ...ids.map(id => `${L.headers}/line_${id}.o`), ...nano, ...L.options.filter(o => o.startsWith('-l')), '-lm', '-o', file + '.elf'], dir);
      try { await command(file); } catch (e) { const why = /undefined reference to [`'](.+?)'/.exec(e.message); if (why) { programs.push({...program, missing: why[1]}); return; } throw new Error(`${core} ${lib} ${name}: ${e.message}`); }
      // The size without start.o, and the input sections.
      const size = file => { const map = path.join(dir, file + '.map'), image = elf(readFileSync(path.join(dir, file + '.elf'))), {parts, own} = inputSections(readFileSync(map, 'utf8'), image, minor); unlinkSync(map); return {flash: image.flash(c.flash || 0) - own[0], ram: image.ram(c.ram || 0x20000000) - own[1], parts}; };
      const {parts, ...sizes} = size(file); Object.assign(program, sizes, kind === 'selection' ? {} : {parts}); programs.push(program);
      // Where the library brings its own __assert_func(): the same line with the one of assert.c.
      if (kind === 'line' && parts.some(([key]) => /-assert\.o\)/.test(key))) { const other = file + '-assert'; await command(other, `${L.headers}/assert.o`); program.assert = size(other).flash; unlinkSync(path.join(dir, other + '.elf')); }
    }
    await Promise.all(Object.keys(LIBS).flatMap(lib => [['nothing', [], 'nothing'], ...can.map(l => [l.id, [l.id], 'line']), ...selections(can).map((ids, i) => ['selection' + i, ids, 'selection'])]
      // The C library is the same in nano and mixed, so a C line gives the same program.
      .filter(([, , kind], i, all) => lib !== 'mixed' || kind !== 'line' || lines.find(l => l.id === all[i][0]).cpp).map(a => limited(() => link(lib, ...a)))));
    for (const l of lines) if (!can.includes(l)) for (const lib of Object.keys(LIBS)) programs.push({core, lib, name: l.id, ids: [l.id], kind: 'line', missing: 'GCC ' + l.since});
  }));
  writeFileSync(path.join(out, 'programs.json'), JSON.stringify({compiler: (await exec(prefix + 'gcc', ['--version'], out)).split(/\r?\n/)[0], linker: ld, programs}));
}

/* ---------- run ---------- */
// libgcc has the multiplication of the first object also in the second one, so a program with the second does not get the first.
const INSTEAD = [['libgcc.a(_arm_muldf3.o)|.text', 'libgcc.a(_arm_muldivdf3.o)|.text'], ['libgcc.a(_arm_mulsf3.o)|.text', 'libgcc.a(_arm_muldivsf3.o)|.text']];
// The bytes that the heap needs for a block of this size.
const block = {nano: n => Math.max(12, (n + 3 & ~3) + 8), full: n => Math.max(16, n + 11 & ~7)};
// The functions that hand a block to the line. A block that another library function asked for belongs to the library: it is there once, for all lines.
const own = name => /^line_|^_Zn[wa]|^_ZNSt|^_ZN9__gnu_cxx13new_allocator|^_ZNKSt/.test(name);
async function run(program) {
  const c = CORES[program.core], file = path.join(out, program.file);
  const said = await exec(qemu, ['-M', c.board, '-display', 'none', '-monitor', 'none', '-serial', 'none', '-semihosting-config', 'enable=on,target=native', '-kernel', file], out, 15000);
  const stack = /stack ([0-9a-f]+) ([0-9a-f]+) ([0-9a-f]+)/.exec(said), ended = /ended ([0-9a-f]+)/.exec(said);
  if (ended) return {ended: `_exit(${parseInt(ended[1], 16)})`};
  if (!stack || !/done/.test(said)) throw new Error(`${program.core} ${program.lib} ${program.name}: ${said.trim().slice(-300) || 'no answer'}`);
  const symbols = elf(readFileSync(file)).functions(), live = new Map(), size = block[LIBS[program.lib].headers], seen = {}, kept = [];
  let now = 0, peak = 0;
  for (const m of said.matchAll(/block ([0-9a-f]+) ([0-9a-f]+) ([0-9a-f]+)/g)) {
    const [at, n, caller] = m.slice(1).map(h => parseInt(h, 16));
    if (n === 0xffffffff) { const b = live.get(at); if (b) { now -= b.bytes; live.delete(at); } continue; }
    const name = symbols(caller), bytes = size(n); now += bytes; peak = Math.max(peak, now); live.set(at, {name, bytes});
  }
  for (const b of live.values()) { const key = `${own(b.name) ? 'line' : b.name}|${b.bytes}`; seen[key] = (seen[key] || 0) + 1; kept.push([`${key}|${seen[key]}`, b.bytes]); }
  return {before: parseInt(stack[1], 16), stack: parseInt(stack[2], 16), taken: parseInt(stack[3], 16), kept, peak};
}
async function measure() {
  const built = JSON.parse(readFileSync(path.join(out, 'programs.json'))), {programs} = built;
  await Promise.all(programs.filter(p => !p.missing).map(p => limited(async () => { p.ran = await run(p); })));
  const result = {compiler: built.compiler, linker: built.linker, emulator: (await exec(qemu, ['--version'], out)).split(/\r?\n/)[0], options: '-Os -ffunction-sections -fdata-sections -Wl,--gc-sections', lines: lines.map(l => l.id), cores: {}};
  for (const core of cores) for (const lib of Object.keys(LIBS)) {
    const of = programs.filter(p => p.core === core && p.lib === lib), nothing = of.find(p => p.kind === 'nothing'), single = lines.map(l => of.find(p => p.name === l.id) || (lib === 'mixed' && !l.cpp ? programs.find(p => p.core === core && p.lib === 'nano' && p.name === l.id) : null));
    // From the call of the line, without the loop around it. Constructors of global objects run before, and can go deeper.
    for (const p of of) if (p !== nothing && p.ran?.stack) p.ran.stack = Math.max(p.ran.stack, p.ran.before > nothing.ran.before ? p.ran.before : 0) - nothing.ran.stack;
    const parts = {}, gaps = {}, heap = {}, base = new Map(nothing.parts.map(p => [p[0], p]));
    single.forEach((p, i) => {
      if (!p || p.missing) return;
      for (const [key, flash, ram, front = 0] of p.parts) {
        const b = base.get(key), f = flash - (b ? b[1] : 0), r = ram - (b ? b[2] : 0), gap = front - (b ? b[3] || 0 : 0);
        if (f > 0 || r > 0) { const e = parts[key] ||= {lines: 0n, flash: 0, ram: 0}; e.lines |= 1n << BigInt(i); e.flash = Math.max(e.flash, f); e.ram = Math.max(e.ram, r); }
        // The empty bytes in front of a part are not the same in every program: the mean of them.
        if (b ? gap > 0 : true) { const e = gaps[key] ||= {lines: 0n, flash: 0, ram: 0, n: 0}; e.lines |= 1n << BigInt(i); e.flash += flash && gap; e.ram += ram && gap; e.n++; }
      }
      if (p.ran.kept) for (const [key, bytes] of p.ran.kept) { const k = key.startsWith('line|') ? `${i} ${key}` : key, e = heap[k] ||= {lines: 0n, bytes}; e.lines |= 1n << BigInt(i); }
    });
    for (const [key, e] of Object.entries(gaps)) if (e.flash || e.ram) parts['in front of ' + key] = {lines: e.lines, flash: e.flash / e.n, ram: e.ram / e.n};
    // Parts that the same lines need are one number.
    const group = (list, n) => { const g = {}; for (const e of Object.values(list)) { const t = g[e.lines] ||= [e.lines, ...Array(n).fill(0)]; (n === 2 ? [e.flash, e.ram] : [e.bytes]).forEach((x, i) => { t[i + 1] += x; }); } return Object.values(g).map(t => t.map((x, i) => i ? Math.round(x) : x)).sort((a, b) => a[0] < b[0] ? -1 : 1); };
    const r = {parts: group(parts, 2), heap: group(heap, 1), instead: INSTEAD.filter(([a, b]) => parts[a] && parts[b]).map(([a, b]) => [parts[a].lines, parts[b].lines, parts[a].flash]), stack: single.map(p => p?.ran?.stack ?? null), moment: single.map(p => p?.ran?.kept ? p.ran.peak - sum(p.ran.kept, k => k[1]) : null)};
    const mask = ids => ids.reduce((n, id) => n | 1n << BigInt(lines.findIndex(l => l.id === id)), 0n), links = id => { const p = single[lines.findIndex(l => l.id === id)]; return p && !p.missing; };
    // The rest: after this, the sum for one line alone has exactly the size of its program.
    single.forEach((p, i) => {
      if (!p || p.missing) return;
      const t = total(r, mask([p.name])), flash = p.flash - nothing.flash - t.flash, ram = p.ram - nothing.ram - t.ram, bit = 1n << BigInt(i); let mine = r.parts.find(e => e[0] === bit);
      if (!mine) r.parts.push(mine = [bit, 0, 0]);
      mine[1] += flash; mine[2] += ram;
    });
    // The sums of the calculator against programs that have all the lines.
    const real = of.filter(p => p.kind === 'selection' && !p.missing && p.ids.every(links)).map(p => ({ids: p.ids, mask: mask(p.ids), flash: p.flash - nothing.flash, ram: p.ram - nothing.ram, heap: p.ran.peak ?? null, stack: p.ran.stack ?? null}));
    const differences = {flash: [0], ram: [0], heap: [0], stack: [0]};
    for (const p of real) { const t = total(r, p.mask); for (const k in differences) if (p[k] !== null) differences[k].push(t[k] - p[k]); if (process.env.SHOW) console.log(core, lib, ...Object.keys(differences).map(k => `${k} ${p[k]} (${p[k] === null ? '-' : t[k] - p[k]})`), p.ids.join(' ')); }
    console.log(`${core.padEnd(7)}${lib.padEnd(6)}${String(real.length).padStart(3)} selections, difference of the sums: ${Object.entries(differences).map(([k, d]) => `${k} ${Math.min(...d)}..${Math.max(...d)}`).join(', ')}`);
    const hex = list => list.map(([b, ...n]) => [b.toString(16), ...n]), which = (test, text) => Object.fromEntries(single.flatMap((p, i) => p && test(p) ? [[lines[i].id, text(p)]] : []));
    (result.cores[core] ||= {options: CORES[core].options, board: CORES[core].board})[lib] = {nothing: [nothing.flash, nothing.ram], parts: hex(r.parts), heap: hex(r.heap), instead: r.instead.map(([a, b, n]) => [a.toString(16), b.toString(16), n]), stack: r.stack, moment: r.moment,
      assert: which(p => p.assert, p => p.assert - nothing.flash), stops: which(p => p.ran?.ended, p => p.ran.ended), missing: which(p => p.missing, p => p.missing), selections: real.map(p => [p.mask.toString(16), p.flash, p.ram, p.heap, p.stack])};
  }
  return result;
}

if (!onlyRun) await build();
if (!onlyBuild) {
  const r = await measure();
  console.log(`${r.compiler}\n${r.linker}\n${r.emulator}`);
  for (const c of Object.values(r.cores)) for (const lib of Object.keys(LIBS)) for (const [id, needs] of Object.entries(c[lib].missing)) console.log(`${c.options.split(' ')[0]} ${lib}: ${id} needs ${needs}`);
  if (json) writeFileSync(json, JSON.stringify(r) + '\n');
}
if (!onlyBuild && !onlyRun && !process.env.KEEP) rmSync(out, {recursive: true, force: true}); else if (process.env.KEEP) console.log('Files: ' + out);
