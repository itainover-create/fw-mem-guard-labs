// Links every case, puts only what belongs into Flash into an emulated board, and compares what the program prints with the mistake and without it.
// Usage: node run.mjs [--json results.json] [--show]
// ARM_GCC is the tool prefix (default: arm-none-eabi- from PATH), QEMU the emulator (default: qemu-system-arm), ONLY a list of cases.
// --build <folder> only builds, --run <folder> only runs: for a compiler and an emulator on two computers.
import {execFile} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import all from './cases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), prefix = process.env.ARM_GCC || 'arm-none-eabi-', qemu = process.env.QEMU || 'qemu-system-arm';
const args = process.argv.slice(2), take = n => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const json = take('--json'), onlyBuild = take('--build'), onlyRun = take('--run'), show = args.includes('--show'), out = path.resolve(onlyBuild || onlyRun || mkdtempSync(path.join(tmpdir(), 'script-mistakes-')));
const cases = all.map(c => ({name: c.id, ...c})).filter(c => !process.env.ONLY || process.env.ONLY.split(',').includes(c.name));
const CPU = '-mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard'.split(' ');
const exec = (tool, list, cwd, timeout = 0) => new Promise(ok => execFile(tool, list, {cwd, timeout, maxBuffer: 1 << 24, env: {...process.env, LANG: 'C', LC_ALL: 'C'}}, (e, so, se) => ok({failed: !!e, late: !!(e && e.killed), text: (so + se).replace(/\r/g, '')})));
let busy = 0; const waiting = [];
const limited = async job => { if (busy >= 8) await new Promise(r => waiting.push(r)); busy++; try { return await job(); } finally { busy--; waiting.shift()?.(); } };
export const edit = (text, pairs) => pairs.reduce((t, [a, b]) => { const n = typeof a === 'string' ? t.split(a).length - 1 : (t.match(new RegExp(a.source, 'g')) || []).length; if (n !== 1) throw new Error(`Found ${n} times: ${a}`); return t.replace(a, typeof b === 'function' ? b : () => b); }, text);

// What a programmer writes into Flash, and what the file wants to have anywhere else.
function image(elf) {
  const b = readFileSync(elf), at = b.readUInt32LE(28), step = b.readUInt16LE(42), count = b.readUInt16LE(44), flash = Buffer.alloc(0x400000); let end = 0, outside = 0;
  for (let i = 0; i < count; i++) {
    const p = at + i * step, offset = b.readUInt32LE(p + 4), to = b.readUInt32LE(p + 12), size = b.readUInt32LE(p + 16);
    if (b.readUInt32LE(p) !== 1 || !size) continue;
    if (to < flash.length) { b.copy(flash, to, offset, offset + size); end = Math.max(end, to + size); } else outside += size;
  }
  return {flash: flash.subarray(0, end), outside};
}
async function build(c, kind, script, readonly) {
  const dir = path.join(out, c.name, kind), lib = ['--specs=nano.specs']; mkdirSync(dir, {recursive: true});
  writeFileSync(path.join(dir, 'main.c'), c.program); writeFileSync(path.join(dir, 'script.ld'), readonly ? script : script.replace('(READONLY) ', ''));
  const compiled = await exec(prefix + 'gcc', [...CPU, ...lib, '-Os', '-ffunction-sections', '-fdata-sections', '-Wall', ...(kind === 'fixed' && c.fixFlags || []), '-c', 'main.c', '-o', 'main.o'], dir);
  if (compiled.failed) throw new Error(c.name + ': ' + compiled.text);
  const link = await exec(prefix + 'gcc', [...CPU, ...lib, '-nostartfiles', '-T', 'script.ld', '-Wl,--gc-sections', '-Wl,-Map=firmware.map', path.join('..', '..', 'start.o'), 'main.o', ...(c.link || []), '-o', 'firmware.elf'], dir);
  const said = link.text.split('\n').filter(l => l.trim()).map(l => l.replace(/^.*?(?:[/\\]|^)(?:arm-none-eabi-)?ld(?:\.bfd)?(?:\.exe)?: ?/, 'ld: ')).filter(l => !/collect2/.test(l));
  const facts = {linked: !link.failed, messages: said};
  if (facts.linked) { const i = image(path.join(dir, 'firmware.elf')); writeFileSync(path.join(dir, 'flash.bin'), i.flash); facts.stored = i.flash.length; facts.outside = i.outside; }
  writeFileSync(path.join(dir, 'facts.json'), JSON.stringify(facts));
}
async function run(c, kind) {
  const dir = path.join(out, c.name, kind), facts = JSON.parse(readFileSync(path.join(dir, 'facts.json'), 'utf8')); if (!facts.linked) return facts;
  const load = (file, addr) => ['-device', `loader,file=${file},addr=${addr},force-raw=on`];
  const r = await exec(qemu, ['-M', 'mps2-an386', '-display', 'none', '-monitor', 'none', '-serial', 'stdio', '-semihosting', ...load('flash.bin', '0x0'), ...load(path.join(out, 'ram.bin'), '0x20000000'), ...load(path.join(out, 'ram.bin'), '0x20100000')], dir, 4000);
  const text = r.text.split('\n').filter(l => l && !/^(?:qemu|R\d\d=|[RX]PSR|FPSCR|s\d\d=|Aborted|PSR)/.test(l)).join(' ').trim();
  return {...facts, prints: text || 'does not start'};
}

const base = readFileSync(path.join(here, 'base.ld'), 'utf8');
if (!onlyRun) {
  mkdirSync(out, {recursive: true}); writeFileSync(path.join(out, 'ram.bin'), Buffer.alloc(0x20000, 0xa5));
  const gcc = await exec(prefix + 'gcc', ['--version'], out), ld = await exec(prefix + 'ld', ['--version'], out), readonly = Number(/ 2\.(\d+)/.exec(ld.text)[1]) >= 37; // older versions do not know the word READONLY
  const started = await exec(prefix + 'gcc', [...CPU, '--specs=nano.specs', '-Os', '-ffunction-sections', '-fdata-sections', '-c', path.join(here, 'start.c'), '-o', 'start.o'], out); if (started.failed) throw new Error(started.text);
  writeFileSync(path.join(out, 'versions.json'), JSON.stringify({compiler: gcc.text.split('\n')[0], linker: ld.text.split('\n')[0]}));
  await Promise.all(cases.flatMap(c => { const broken = edit(base, c.script); return [limited(() => build(c, 'broken', broken, readonly)), limited(() => build(c, 'fixed', edit(broken, c.fix), readonly))]; }));
}
if (!onlyBuild) {
  const versions = JSON.parse(readFileSync(path.join(out, 'versions.json'), 'utf8')), fits = (want, got) => want instanceof RegExp ? want.test(got) : want === got; let bad = 0;
  const results = await Promise.all(cases.map(async c => {
    const [a, b] = await Promise.all([limited(() => run(c, 'broken')), limited(() => run(c, 'fixed'))]), why = [];
    if (!a.linked) why.push('the mistake does not link'); else if (!fits(c.wrong, a.prints) && !(c.varies && a.prints === c.right)) why.push('unexpected: ' + a.prints);
    if (c.message ? !a.messages.some(m => c.message.test(m)) : a.messages.length) why.push('the linker said: ' + a.messages.join(' | '));
    if (c.links === false ? b.linked || !b.messages.some(m => c.right.test(m)) : !b.linked || b.messages.length || !fits(c.right, b.prints)) why.push('the fix does not work: ' + (b.prints || b.messages.join(' | ')));
    if (c.stored && a.stored - b.stored !== c.stored) why.push(`${a.stored - b.stored} bytes more in Flash, not ${c.stored}`);
    if (c.outside && (a.outside !== c.outside || b.outside)) why.push(`${a.outside} bytes outside of Flash, ${b.outside} with the fix`);
    if (why.length) bad++;
    return {id: c.name, mistake: c.says, linker: a.messages, prints: a.prints, flash: a.stored, ...(a.outside ? {outside_flash: a.outside} : {}), fixed: b.linked ? {prints: b.prints, flash: b.stored} : {linker: b.messages}, ...(why.length ? {look: why} : {})};
  }));
  console.log(versions.compiler + '\n' + versions.linker);
  for (const r of results) console.log(`${r.look ? 'LOOK' : 'ok  '} ${r.id.padEnd(24)} ${(r.prints || '').padEnd(32)} -> ${(r.fixed.prints || r.fixed.linker.join(' | ')).slice(0, 90)}${r.look ? '\n       ' + r.look.join('\n       ') : ''}`);
  console.log(`${results.length} cases, ${bad} to look at`);
  if (json) writeFileSync(json, JSON.stringify({...versions, emulator: (await exec(qemu, ['--version'], out)).text.split('\n')[0], board: 'mps2-an386 (Cortex-M4F)', results}, null, 1) + '\n');
  process.exitCode = bad ? 1 : 0;
}
if (!onlyBuild && !onlyRun && !process.env.KEEP) rmSync(out, {recursive: true, force: true}); else if (process.env.KEEP) console.log('Build files: ' + out);
