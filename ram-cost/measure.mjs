// What does one line take in RAM? Static variables, heap and stack, measured while the line runs in the QEMU emulator. No board needed.
// Usage: node measure.mjs [--json results.json]
// ARM_GCC is the tool prefix (default: arm-none-eabi- from PATH), QEMU the emulator (default: qemu-system-arm).
// --build <folder> only builds, --run <folder> only runs: for a compiler and an emulator on two computers.
import {execFile} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const c = (vars, body, more = {}) => ({vars, body, ...more}), cpp = (vars, body, more = {}) => ({vars, body, cpp: true, flags: '-fno-exceptions -fno-rtti', ...more});
const io = '#include <stdio.h>\n', text = 'char t[20];';
const thrower = '__attribute__((noinline)) void f(int n) { if (n) throw n; }', caught = 'try { f(v); } catch (int e) { v = e; }';
// include: header lines, vars: variables that the line needs (they are not counted), code: functions, body: the line.
export const cases = [
  {id: 'nothing', line: 'nothing', ...c('', '')},
  {id: 'printf-int', line: 'printf("%d\\n", v)', ...c('', 'printf("%d\\n", v);', {include: io})},
  {id: 'printf-open', line: 'printf("%d", v)', note: 'without \\n', ...c('', 'printf("%d", v);', {include: io})},
  {id: 'printf-unbuffered', line: 'printf("%d", v)', note: 'without \\n, after setvbuf(stdout, NULL, _IONBF, 0)', ...c('', 'setvbuf(stdout, NULL, _IONBF, 0); printf("%d", v);', {include: io})},
  {id: 'printf-float', line: 'printf("%.1f\\n", x)', ...c('', 'printf("%.1f\\n", (double)x);', {include: io, float: true})},
  {id: 'puts', line: 'puts("text")', ...c('', 'puts("text");', {include: io})},
  {id: 'snprintf-int', line: 'snprintf(t, sizeof t, "%d", v)', ...c(text, 'snprintf(t, sizeof t, "%d", v);', {include: io})},
  {id: 'snprintf-float', line: 'snprintf(t, sizeof t, "%.1f", x)', ...c(text, 'snprintf(t, sizeof t, "%.1f", (double)x);', {include: io, float: true})},
  {id: 'sscanf-int', line: 'sscanf(t, "%d", &n)', ...c('char t[20] = "1234";', 'int n; sscanf(t, "%d", &n); v = n;', {include: io})},
  {id: 'strtod', line: 'strtod(t, NULL)', ...c('char t[20] = "3.25";', 'x = (float)strtod(t, NULL);', {include: '#include <stdlib.h>\n'})},
  {id: 'strftime', line: 'strftime(t, sizeof t, "%H:%M", &d)', ...c(text + ' struct tm d;', 'strftime(t, sizeof t, "%H:%M", &d);', {include: '#include <time.h>\n', keep: ['t', '&d']})},
  {id: 'malloc', line: 'malloc(16)', ...c('', 'void *volatile p = malloc(16); (void)p;', {include: '#include <stdlib.h>\n'})},
  {id: 'rand', line: 'rand()', ...c('', 'v = rand();', {include: '#include <stdlib.h>\n'})},
  {id: 'sinf', line: 'sinf(x)', ...c('', 'x = sinf(x);', {include: '#include <math.h>\n'})},
  {id: 'sin', line: 'sin(x)', note: 'in double precision', ...c('', 'x = (float)sin((double)x);', {include: '#include <math.h>\n'})},
  {id: 'new', line: 'new int[4]', ...cpp('', 'int *volatile p = new int[4]; (void)p;')},
  {id: 'static-local', line: 'static S s;', note: 'inside a C++ function', ...cpp('', 'static S s; v = s.n;', {code: 'struct S { S() : n(v) { } int n; };'})},
  {id: 'string', line: 'std::string s', note: 'with 30 characters', ...cpp('', 'std::string s("012345678901234567890123456789"); v = (int)s.size();', {include: '#include <string>\n'})},
  {id: 'cout', line: 'std::cout << v', ...cpp('', 'std::cout << v;', {include: '#include <iostream>\n', only: 'full'})},
  {id: 'throw', line: 'throw 1; … catch (int)', ...cpp('', caught, {code: thrower, flags: ''})},
  // The small C library with the default C++ library.
  {id: 'throw-mixed', line: 'throw 1; … catch (int)', note: 'with -l:libstdc++.a', ...cpp('', caught, {code: thrower, flags: '', only: 'nano', link: ['-l:libstdc++.a']})},
  {id: 'throw-mixed-handler', line: 'throw 1; … catch (int)', note: 'the same, with an empty __verbose_terminate_handler', ...cpp('', caught, {code: 'namespace __gnu_cxx { void __verbose_terminate_handler() { for (;;) { } } }\n' + thrower, flags: '', only: 'nano', link: ['-l:libstdc++.a']})}
];
const source = (k, body) => `${k.include || ''}volatile int v = 1234;\nvolatile float x = 3.14f;\n${k.vars}\n${k.code || ''}\n`
  + `__attribute__((section(".keep"), used)) ${k.cpp ? 'extern ' : ''}const volatile void *const keep[] = {&v, &x${(k.keep || (k.vars ? ['t'] : [])).map(n => ', ' + n).join('')}};\n${k.cpp ? 'extern "C" ' : ''}void line(void);\nvoid line(void) { ${body} }\n`;
const CPU = '-mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard -Os -ffunction-sections -fdata-sections';
const here = path.dirname(fileURLToPath(import.meta.url)), prefix = process.env.ARM_GCC || 'arm-none-eabi-', qemu = process.env.QEMU || 'qemu-system-arm';
const args = process.argv.slice(2), take = n => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const json = take('--json'), onlyBuild = take('--build'), onlyRun = take('--run'), out = onlyBuild || onlyRun || mkdtempSync(path.join(tmpdir(), 'ram-cost-'));
const exec = (tool, list, cwd, timeout = 0) => new Promise((ok, no) => execFile(tool, list, {cwd, timeout, maxBuffer: 1 << 24}, (e, so, se) => e && !timeout ? no(new Error(se || e.message)) : ok(so + se)));
let busy = 0; const waiting = [];
const limited = async job => { if (busy >= 8) await new Promise(r => waiting.push(r)); busy++; try { return await job(); } finally { busy--; waiting.shift()?.(); } };
const jobs = cases.flatMap(k => ['nano', 'full'].filter(lib => !k.only || k.only === lib).map(lib => ({k, lib, dir: path.join(out, `${k.id}-${lib}`)})));

// Returns the size of all sections in RAM.
async function build({k, lib}, dir, body) {
  const file = k.cpp ? 'main.cpp' : 'main.c', driver = prefix + (k.cpp ? 'g++' : 'gcc'), flags = [...CPU.split(' '), ...(lib === 'nano' ? ['--specs=nano.specs'] : [])];
  mkdirSync(dir, {recursive: true}); writeFileSync(path.join(dir, file), source(k, body));
  await exec(driver, [...flags, ...(k.cpp && k.flags || '').split(' ').filter(Boolean), '-c', file, '-o', 'main.o'], dir);
  await exec(driver, [...flags, '--specs=nosys.specs', '-T', path.resolve(out, 'link.ld'), '-Wl,--gc-sections', path.resolve(out, `start-${lib}.o`), 'main.o', ...(k.float && lib === 'nano' && body ? ['-u', '_printf_float'] : []), ...(body && k.link || []), '-lm', '-o', 'firmware.elf'], dir);
  // By address: the short form of `size` counts .init_array as data although it stays in Flash.
  return (await exec(prefix + 'size', ['-A', 'firmware.elf'], dir)).split('\n').map(l => l.trim().split(/\s+/)).reduce((n, [, size, at]) => n + (Number(at) >= 0x20000000 ? Number(size) : 0), 0);
}
if (!onlyRun) {
  mkdirSync(out, {recursive: true});
  const ld = await exec(prefix + 'ld', ['--version'], out), script = readFileSync(path.join(here, 'link.ld'), 'utf8');
  // ld before 2.37 does not know the word READONLY.
  writeFileSync(path.join(out, 'link.ld'), Number(/ 2\.(\d+)/.exec(ld)[1]) < 37 ? script.replace('(READONLY) ', '') : script);
  for (const lib of ['nano', 'full']) await exec(prefix + 'gcc', [...CPU.split(' '), ...(lib === 'nano' ? ['--specs=nano.specs'] : []), '-c', path.join(here, 'start.c'), '-o', path.resolve(out, `start-${lib}.o`)], out);
  // The same variables without the line: built once for all cases that have them.
  const without = {}, base = j => without[[j.lib, j.k.cpp, j.k.vars]] ||= limited(() => build({k: {...j.k, code: '', flags: '-fno-exceptions -fno-rtti', link: null, float: false}, lib: j.lib}, path.join(out, `without-${j.lib}-${j.k.id}`), ''));
  await Promise.all(jobs.map(async j => { const [less, more] = await Promise.all([base(j), limited(() => build(j, j.dir, j.k.body))]); writeFileSync(path.join(j.dir, 'static.json'), String(more - less)); }));
  writeFileSync(path.join(out, 'versions.json'), JSON.stringify({compiler: (await exec(prefix + 'gcc', ['--version'], out)).split(/\r?\n/)[0], linker: ld.split(/\r?\n/)[0]}));
}
if (!onlyBuild) {
  const found = {}, versions = JSON.parse(readFileSync(path.join(out, 'versions.json')));
  await Promise.all(jobs.map(j => limited(async () => {
    const said = await exec(qemu, ['-M', 'mps2-an386', '-display', 'none', '-monitor', 'none', '-serial', 'stdio', '-semihosting', '-kernel', 'firmware.elf'], j.dir, 8000);
    const m = said.match(/stack (\d+) heap (\d+) written (\d+)/), ended = said.match(/ended with (_exit\(\d+\))/);
    if (!m && !ended) throw new Error(`${j.k.id}, ${j.lib}: ${said.trim() || 'no answer'}`);
    (found[j.k.id] ||= {})[j.lib] = {static: Number(readFileSync(path.join(j.dir, 'static.json'))), ...(m ? {heap: Number(m[2]), stack: Number(m[1]), ...(j.k.include?.includes('stdio') ? {written: Number(m[3])} : {})} : {ended: ended[1]})};
  })));
  const emulator = (await exec(qemu, ['--version'], out)).split(/\r?\n/)[0], n = x => (x === undefined ? '-' : x.toLocaleString('en-US')).padStart(8), show = r => !r ? ''.padStart(29) + '-' : r.ended ? n(r.static) + `  ended with ${r.ended}` .padEnd(24): n(r.static) + n(r.heap) + n(r.stack) + n(r.written);
  const results = cases.map(k => ({id: k.id, line: k.line, ...(k.note ? {note: k.note} : {}), ...Object.fromEntries(['nano', 'full'].filter(lib => found[k.id][lib]).map(lib => [lib, found[k.id][lib]]))}));
  console.log(`${versions.compiler}\n${emulator}\nBytes of RAM${''.padEnd(48)}static    heap   stack written | the same with the default library`);
  for (const r of results) console.log((r.line + (r.note ? ` (${r.note})` : '')).padEnd(58).slice(0, 58) + show(r.nano) + ' |' + show(r.full));
  if (json) writeFileSync(json, JSON.stringify({...versions, emulator, options: CPU, libraries: {nano: '--specs=nano.specs', full: 'the default library'}, results}, null, 1) + '\n');
}
if (!onlyBuild && !onlyRun) rmSync(out, {recursive: true, force: true});
