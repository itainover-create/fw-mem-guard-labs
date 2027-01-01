// What --no-warnings really hides: every case of cases.mjs that stops the link or prints a warning, linked once more with this one option.
// Usage: node no-warnings.mjs [--json results.json]        ARM_GCC is the tool prefix, as in run.mjs.
import {spawn} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import cases from './cases.mjs';

const prefix = process.env.ARM_GCC || 'arm-none-eabi-', at = process.argv.indexOf('--json'), json = at > 0 ? process.argv[at + 1] : null, out = mkdtempSync(path.join(tmpdir(), 'no-warnings-'));
// The input is closed: with this option some versions read the linker script from the keyboard when its file is missing.
const run = (command, cwd) => new Promise(done => { const [tool, ...rest] = command.trim().split(/\s+/), p = spawn(prefix + tool, rest, {cwd, stdio: ['ignore', 'pipe', 'pipe']}); let text = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { text += d; }); p.on('error', e => done({code: -1, text: String(e)})); p.on('close', code => done({code, text: text.replace(/\r\n/g, '\n')})); });
let busy = 0; const waiting = [];
const limited = async job => { if (busy >= 8) await new Promise(r => waiting.push(r)); busy++; try { return await job(); } finally { busy--; waiting.shift()?.(); } };

const compiler = (await run('gcc --version', out)).text.split('\n')[0], linker = (await run('ld --version', out)).text.split('\n')[0], minor = Number(linker.match(/(\d+\.\d+)(?:\.\d+)*\s*$/)[1].split('.')[1]);
console.log(compiler + '\n' + linker);
if (minor < 40) { console.log('This linker does not have the option. It came with ld 2.40.'); rmSync(out, {recursive: true, force: true}); process.exit(0); }

const links = c => /^g(?:cc|\+\+) /.test(c) && !/ -[cSE] /.test(c + ' ');
async function build(c, option) {
  const dir = path.join(out, c.id, option ? 'with' : 'without'); mkdirSync(dir, {recursive: true});
  for (const [name, text] of Object.entries(c.files)) mkdirSync(path.dirname(path.join(dir, name)), {recursive: true}), writeFileSync(path.join(dir, name), text);
  let last; for (const [i, command] of c.bad.entries()) { last = await limited(() => run(option && links(command) ? `${command} ${option}` : command, dir)); if (last.code && i < c.bad.length - 1) return {code: last.code, text: 'STOPPED AT: ' + command}; }
  return last;
}
const results = (await Promise.all(cases.map(async c => {
  const [without, hidden] = await Promise.all([build(c, ''), build(c, '-Wl,--no-warnings')]), says = r => c.expect.every(e => e.test(r.text));
  // Only messages of the linker count, not those of the compiler or of a plug-in, and only if this version prints them at all.
  if (!links(c.bad.at(-1)) || !says(without)) return null;
  if (!without.code) return {id: c.id, kind: 'warning', result: hidden.code ? 'stops' : says(hidden) ? 'still printed' : 'hidden'};
  return {id: c.id, kind: 'error', result: hidden.code ? says(hidden) ? 'stops and says why' : 'stops without the reason' : says(hidden) ? 'links and says why' : 'links without the message'};
}))).filter(Boolean);
for (const kind of ['error', 'warning']) {
  const list = results.filter(r => r.kind === kind), count = {}; for (const r of list) count[r.result] = (count[r.result] || 0) + 1;
  for (const r of list) console.log(r.result.padEnd(26) + r.id);
  console.log(`${list.length} ${kind}s: ${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ')}\n`);
}
if (json) writeFileSync(json, JSON.stringify({compiler, linker, option: '-Wl,--no-warnings', results}, null, 1) + '\n');
rmSync(out, {recursive: true, force: true});
