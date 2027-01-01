// Usage: node run.mjs [--json results.json] [--show] [case ...]
// ARM_GCC is the tool prefix, for example C:/arm-gnu/bin/arm-none-eabi- (default: arm-none-eabi- from PATH).
import {execFile} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import cases from './cases.mjs';

const prefix = process.env.ARM_GCC || 'arm-none-eabi-', args = process.argv.slice(2), at = args.indexOf('--json');
const json = at >= 0 ? args.splice(at, 2)[1] : null, show = args.includes('--show'), only = args.filter(a => a !== '--show');
const out = mkdtempSync(path.join(tmpdir(), 'linker-errors-'));
const run = (command, cwd) => new Promise(resolve => { const [tool, ...rest] = command.trim().split(/\s+/); execFile(prefix + tool, rest, {cwd, maxBuffer: 1 << 26}, (error, stdout, stderr) => resolve({ok: !error, text: (stdout + stderr).replace(/\r\n/g, '\n')})); });
let busy = 0; const waiting = [];
const limited = async job => { if (busy >= 8) await new Promise(r => waiting.push(r)); busy++; try { return await job(); } finally { busy--; waiting.shift()?.(); } };
const folder = p => p.replace(/\\/g, '/').replace(/[.*+?^${}()|[\]]/g, '\\$&');
// Keep the messages and drop the folders of this computer.
const tidy = text => text.replace(/\\/g, '/').replace(/(?:[A-Za-z]:)?[^\s:'`"(]*\/(?=[^\s/:'`"()]+(?:[:('`")]|\s|$))/g, m => /^(ARM|[A-Z])\/$/.test(m) ? m : '').replace(/^(?:arm-none-eabi-)?ld(?:\.bfd)?(?:\.exe)?: ?/gm, 'ld: ').replace(/^collect2\.exe:/gm, 'collect2:').replace(/\bcc[A-Za-z0-9]{6}\b/g, 'cc......').replace(/\.elf\.[A-Za-z0-9]{6}\.ltrans/g, '.elf.......ltrans');

const version = (await run('gcc --version', out)).text.split('\n')[0], linker = (await run('ld --version', out)).text.split('\n')[0];
// (READONLY) is a syntax error for the linkers that came with GCC 10 and earlier.
const minor = Number(linker.match(/(\d+\.\d+)(?:\.\d+)*\s*$/)[1].split('.')[1]), old = minor < 37;

async function build(dir, files, commands) {
  mkdirSync(dir, {recursive: true});
  for (const [name, text] of Object.entries(files)) mkdirSync(path.dirname(path.join(dir, name)), {recursive: true}), writeFileSync(path.join(dir, name), old && name.endsWith('.ld') ? text.replace(/\(READONLY\) /g, '') : text);
  let last = {ok: true, text: ''};
  for (const [i, c] of commands.entries()) { last = await limited(() => run(c, dir)); if (!last.ok && i < commands.length - 1) return {...last, text: 'STOPPED AT: ' + c + '\n' + last.text}; }
  return last;
}
let problems = 0;
const results = await Promise.all(cases.filter(c => !only.length || only.includes(c.id)).map(async c => {
  const bad = await build(path.join(out, c.id, 'bad'), c.files, c.bad), missing = c.expect.filter(r => !r.test(bad.text)).map(String), row = {id: c.id, passed: bad.ok, text: tidy(bad.text), missing, fixes: []};
  for (const [i, f] of c.fixes.entries()) {
    if (f.since > minor) continue;
    const to = path.join(out, c.id, 'fix' + i), r = await build(to, {...c.files, ...(f.files || {})}, f.run), left = c.expect.filter(e => e.test(r.text)).map(String);
    const images = []; if (f.same) for (const d of [path.join(out, c.id, 'bad'), to]) { await run('objcopy -O binary firmware.elf firmware.bin', d); images.push(readFileSync(path.join(d, 'firmware.bin'))); }
    row.fixes.push({id: f.id, passed: r.ok, quiet: !r.text.trim(), ...(f.same ? {same: images[0].length > 0 && images[0].equals(images[1])} : {}), left, ...(r.ok && (r.quiet || f.warns) ? {} : {text: tidy(r.text)})});
  }
  return row;
}));
console.log(version + '\n' + linker);
for (const r of results) {
  const c = cases.find(x => x.id === r.id), fixed = r.fixes.every(f => f.passed && !f.left.length && f.same !== false && (f.quiet || c.fixes.find(x => x.id === f.id).warns));
  const older = c.since > minor, silent = older || Boolean(c.silent) && r.passed && r.missing.length === c.expect.length, ok = fixed && (silent || (!r.missing.length && (c.either || r.passed === Boolean(c.warning))));
  if (silent) r.silent = older ? `ld before 2.${c.since} does not print it` : c.silent;
  if (!ok) problems++;
  console.log(`${ok ? (silent ? 'mute' : 'ok  ') : 'LOOK'} ${r.id.padEnd(22)} ${r.passed ? 'links ' : 'fails '} ${!silent && r.missing.length ? 'MISSING ' + r.missing.join(' ') : ''} ${r.fixes.map(f => `${f.id}: ${f.passed ? (f.quiet ? 'links' : 'links, warns') : 'FAILS'}${f.left.length ? ' STILL ' + f.left.join(' ') : ''}`).join(' | ')}`);
  if (show || !ok) { console.log(r.text.replace(/^/gm, '      | ')); for (const f of r.fixes) if (f.text && (show || !f.passed || !f.quiet)) console.log(f.text.replace(/^/gm, `      fix ${f.id} | `)); }
}
console.log(`${results.length} cases, ${problems} to look at`);
if (json) writeFileSync(json, JSON.stringify({compiler: version, linker, results}, null, 1) + '\n');
if (process.env.KEEP) console.log('Files: ' + out); else rmSync(out, {recursive: true, force: true});
process.exitCode = problems ? 1 : 0;
