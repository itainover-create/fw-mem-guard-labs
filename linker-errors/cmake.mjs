// CMake links a small program to test the compiler. This shows when that test fails and which line of a toolchain file ends it.
// Usage: node cmake.mjs [--json results.json]
// CMAKE and NINJA are the programs (default: from PATH), ARM_GCC is the tool prefix as in run.mjs.
import {execFile} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

const cmake = process.env.CMAKE || 'cmake', ninja = process.env.NINJA || 'ninja', prefix = process.env.ARM_GCC || 'arm-none-eabi-', at = process.argv.indexOf('--json');
const out = mkdtempSync(path.join(tmpdir(), 'linker-errors-cmake-')), exe = process.platform === 'win32' && /[\\/]/.test(prefix) ? '.exe' : '';
const run = (tool, args) => new Promise(resolve => execFile(tool, args, {cwd: out, maxBuffer: 1 << 26}, (error, stdout, stderr) => resolve({ok: !error, text: (stdout + stderr).replace(/\r\n/g, '\n')})));
const lines = text => [...new Set(text.split('\n').map(l => l.trim().replace(/\\/g, '/').replace(/^"?[^\s"]*\/(?=[^\s/"]+"?(?:[: ]|$))/, '').replace(/^"/, '')).filter(l => /is not able to compile|unrecogni[sz]ed option|disambiguate|undefined reference|returned 1 exit|were not used|Configuring (?:done|incomplete)/.test(l)))].map(l => l.replace(/ \([\d.]+s\)$/, ''));

writeFileSync(path.join(out, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(firmware C)\nadd_library(app OBJECT main.c)\n');
writeFileSync(path.join(out, 'main.c'), 'int main(void) { return 0; }\n');
const compiler = `${prefix}gcc${exe}`.replace(/\\/g, '/'), generic = `set(CMAKE_SYSTEM_NAME Generic)\nset(CMAKE_SYSTEM_PROCESSOR arm)\nset(CMAKE_C_COMPILER ${compiler})\n`;
writeFileSync(path.join(out, 'generic.cmake'), generic);
writeFileSync(path.join(out, 'arm-none-eabi.cmake'), generic + 'set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)\n');

const configure = (build, ...more) => run(cmake, ['-G', 'Ninja', `-DCMAKE_MAKE_PROGRAM=${ninja}`, '-S', '.', '-B', build, ...more]);
const rows = [];
const add = (id, expected, r) => rows.push({id, expected, passed: r.ok, text: lines(r.text)});
const version = (await run(cmake, ['--version'])).text.split('\n')[0], gcc = (await run(compiler, ['--version'])).text.split('\n')[0];
const [none, system, test] = await Promise.all([configure('a', `-DCMAKE_C_COMPILER=${compiler}`), configure('b', '-DCMAKE_TOOLCHAIN_FILE=generic.cmake'), configure('c', '-DCMAKE_TOOLCHAIN_FILE=arm-none-eabi.cmake')]);
add('no toolchain file', false, none); add('CMAKE_SYSTEM_NAME Generic', false, system); add('and CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY', true, test);
// The first answer stays in the build folder, so a toolchain file that comes later has to start with an empty one.
add('the toolchain file, in the folder of the first try', null, await configure('a', '-DCMAKE_TOOLCHAIN_FILE=arm-none-eabi.cmake'));
add('the toolchain file, with --fresh', true, await configure('a', '--fresh', '-DCMAKE_TOOLCHAIN_FILE=arm-none-eabi.cmake'));
console.log(version + '\n' + gcc);
let problems = 0;
for (const r of rows) { const ok = r.expected === null || r.passed === r.expected; if (!ok) problems++; console.log(`${ok ? 'ok  ' : 'LOOK'} ${r.id}: ${r.passed ? 'works' : 'fails'}`); for (const l of r.text) console.log('      | ' + l.slice(0, 200)); }
console.log(`${problems} to look at`);
if (at >= 0) writeFileSync(process.argv[at + 1], JSON.stringify({cmake: version, compiler: gcc, system: process.platform, rows}, null, 1) + '\n');
rmSync(out, {recursive: true, force: true});
process.exitCode = problems ? 1 : 0;
