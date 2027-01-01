// Usage: node measure.mjs [--json results.json]
// ARM_GCC is the tool prefix, for example C:/arm-gnu/bin/arm-none-eabi- (default: arm-none-eabi- from PATH).
// LDFLAGS adds linker options for every case.
// TARGET replaces the processor and optimization options, for example "-mcpu=cortex-m0plus -mthumb -Os".
// ONLY measures some of the cases, for example ONLY=printf-int,rand.
import {execFile} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import all from './cases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), prefix = process.env.ARM_GCC || 'arm-none-eabi-';
const out = mkdtempSync(path.join(tmpdir(), 'flash-cost-')), extra = (process.env.LDFLAGS || '').split(' ').filter(Boolean);
const target = [...(process.env.TARGET || '-mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard -Os').split(' '), '-ffunction-sections', '-fdata-sections'];
const run = (tool, args, cwd) => new Promise((resolve, reject) => execFile(prefix + tool, args, {cwd, maxBuffer: 1 << 26}, (error, stdout, stderr) => error ? reject(new Error(stderr || error.message)) : resolve(stdout + stderr)));
const cases = process.env.ONLY ? all.filter(c => process.env.ONLY.split(',').includes(c.id)) : all;
let busy = 0; const waiting = [];
const limited = async job => { if (busy >= 8) await new Promise(r => waiting.push(r)); busy++; try { return await job(); } finally { busy--; waiting.shift()?.(); } };

async function build(c, lib, kind) {
  // Relative names keep the folder out of __FILE__, which assert() stores in Flash.
  const dir = path.join(out, c.id, lib, kind), source = c.cpp ? 'main.cpp' : 'main.c', driver = c.cpp ? 'g++' : 'gcc';
  mkdirSync(dir, {recursive: true}); writeFileSync(path.join(dir, source), c[kind]);
  const flags = [...target, ...(lib === 'nano' ? ['--specs=nano.specs'] : [])], object = 'main.o', start = 'start.o';
  await limited(() => run(driver, [...flags, ...(c.flags || []), '-c', source, '-o', object], dir));
  await limited(() => run('gcc', [...flags, '-c', path.join(here, 'start.c'), '-o', start], dir));
  const text = await limited(() => run(driver, [...flags, ...(c.flags || []), '--specs=nosys.specs', ...extra, '-T', path.join(here, 'link.ld'), '-Wl,--gc-sections', '-Wl,--print-memory-usage',
    '-Wl,-Map=firmware.map', start, object, ...(c.link || []), ...(lib === 'nano' && kind === 'with' ? c.nanoLink || [] : []), '-o', 'firmware.elf'], dir));
  const used = name => { const m = new RegExp(`\\b${name}:\\s+(\\d+) (B|KB)`).exec(text); return Number(m[1]) * (m[2] === 'KB' ? 1024 : 1); };
  return {flash: used('FLASH'), ram: used('RAM')};
}

const version = (await run('gcc', ['--version'])).split(/\r?\n/)[0], linker = (await run('ld', ['--version'])).split(/\r?\n/)[0];
const results = await Promise.all(cases.map(async c => {
  const row = {id: c.id, line: c.line, ...(c.note ? {note: c.note} : {})};
  for (const lib of ['nano', 'full']) {
    if (c.only && c.only !== lib) continue;
    const [a, b] = await Promise.all([build(c, lib, 'without'), build(c, lib, 'with')]);
    row[lib] = {flash_without: a.flash, flash_with: b.flash, flash_cost: b.flash - a.flash, ram_cost: b.ram - a.ram};
  }
  return row;
}));
const n = x => x ? (x.flash_cost > 0 ? '+' : '') + x.flash_cost.toLocaleString('en-US') : '-';
console.log(version + '\n' + linker + '\n' + 'Flash cost in bytes'.padEnd(64) + 'nano'.padStart(10) + 'full'.padStart(10));
for (const r of results) console.log((r.line + (r.note ? ' (' + r.note + ')' : '')).replace(/\n/g, ' ').slice(0, 100).padEnd(64) + ' ' + n(r.nano).padStart(9) + ' ' + n(r.full).padStart(9));
const json = process.argv.indexOf('--json');
if (json > 0) writeFileSync(process.argv[json + 1], JSON.stringify({compiler: version, linker, options: target.join(' ') + ' -Wl,--gc-sections --specs=nosys.specs', libraries: {nano: '--specs=nano.specs', full: 'the default C library'}, results}, null, 1) + '\n');
if (process.env.KEEP) console.log('Build files: ' + out); else rmSync(out, {recursive: true, force: true});
