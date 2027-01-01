// Which C and C++ features need which system calls: link each one without any system calls and read what is undefined.
// Usage: node needs.mjs [results.json]   ARM_GCC is the tool prefix, as for run.mjs.
import {execFile} from 'node:child_process'; import {mkdtempSync, writeFileSync, rmSync} from 'node:fs'; import {tmpdir} from 'node:os'; import path from 'node:path';
import {script} from './cases.mjs';
const prefix = process.env.ARM_GCC || 'arm-none-eabi-', out = mkdtempSync(path.join(tmpdir(), 'needs-')), CPU = '-mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard -Os -ffunction-sections -fdata-sections';
const run = (c) => new Promise(r => { const [t, ...a] = c.split(/\s+/); execFile(prefix + t, a, {cwd: out, maxBuffer: 1 << 26}, (e, so, se) => r({ok: !e, text: so + se})); });
const features = {
  'nothing': ['c', '', 'return 0;'],
  'printf': ['c', '#include <stdio.h>', 'printf("%d\\n", v); return 0;'],
  'puts': ['c', '#include <stdio.h>', 'puts("x"); return 0;'],
  'snprintf %d': ['c', '#include <stdio.h>\nchar t[20];', 'return snprintf(t, sizeof t, "%d", v);'],
  'snprintf %f': ['c', '#include <stdio.h>\nchar t[20];', 'return snprintf(t, sizeof t, "%.1f", (double)v);'],
  'sscanf': ['c', '#include <stdio.h>\nint x; char t[9];', 'return sscanf(t, "%d", &x);'],
  'malloc': ['c', '#include <stdlib.h>', 'void *volatile p = malloc(v); return p != 0;'],
  'rand': ['c', '#include <stdlib.h>', 'return rand();'],
  'assert': ['c', '#include <assert.h>', 'assert(v > 0); return 0;'],
  'abort': ['c', '#include <stdlib.h>', 'abort();'],
  'exit': ['c', '#include <stdlib.h>', 'exit(v);'],
  'atexit': ['c', '#include <stdlib.h>\nvoid bye(void) { }', 'return atexit(bye);'],
  'time': ['c', '#include <time.h>', 'return (int)time(0);'],
  'clock': ['c', '#include <time.h>', 'return (int)clock();'],
  'strtod': ['c', '#include <stdlib.h>\nchar t[9];', 'return (int)strtod(t, 0);'],
  'strdup': ['c', '#include <string.h>\nchar t[9];', 'char *volatile p = strdup(t); return p != 0;'],
  'strtok': ['c', '#include <string.h>\nchar t[9];', 'char *volatile p = strtok(t, ","); return p != 0;'],
  'localtime': ['c', '#include <time.h>\ntime_t n;', 'return localtime(&n)->tm_hour;'],
  'fopen': ['c', '#include <stdio.h>', 'FILE *volatile f = fopen("a", "r"); return f != 0;'],
  'strerror': ['c', '#include <string.h>', 'return strerror(v)[0];'],
  'sqrtf, sinf': ['c', '#include <math.h>\nfloat f;', 'f = sinf(f); return (int)f;'],
  'exp, pow (double)': ['c', '#include <math.h>\ndouble d;', 'd = pow(d, d); return (int)d;'],
  'new': ['cpp', '', 'int *volatile p = new int[v]; return p != 0;'],
  'new, no exceptions': ['cpp-', '', 'int *volatile p = new int[v]; return p != 0;'],
  'static object in a function': ['cpp-', 'struct S { S() : n(v) { } int n; };', 'static S s; return s.n;'],
  'global object with destructor': ['cpp-', 'struct S { S() : n(v) { } ~S() { v = 0; } int n; }; S s;', 'return s.n;'],
  'throw': ['cpp', 'int f(int x) { if (x == 9) throw 1; return x; }', 'try { return f(v); } catch (int e) { return e; }'],
  'virtual function = 0': ['cpp-', 'struct A { A() { } virtual int f() = 0; }; struct B : A { int f() override { return 1; } };', 'B b; A *volatile a = &b; return a->f();'],
  'std::vector': ['cpp-', '#include <vector>', 'std::vector<int> x; for (int i = 0; i < v; i++) x.push_back(i); return x[v - 1];'],
  'std::function': ['cpp-', '#include <functional>\nint g() { return 1; }', 'std::function<int()> f = g; if (v) f = nullptr; return f();'],
  'std::string': ['cpp-', '#include <string>', 'std::string s("abc"); s += (char)v; s += "0123456789012345678901234567890"; return s.size();'],
  'std::cout': ['cpp-', '#include <iostream>', 'std::cout << v; return 0;'],
};
writeFileSync(path.join(out, 'start.c'), 'extern unsigned long _estack;\nint main(void);\nvoid __libc_init_array(void);\nvoid Reset_Handler(void) { __libc_init_array(); main(); for (;;) { } }\n__attribute__((section(".isr_vector"), used)) const void *const vectors[] = {&_estack, (const void *)Reset_Handler};\nvoid _init(void) { }\nvoid _fini(void) { }\nvoid *__dso_handle;\n');
writeFileSync(path.join(out, 'link.ld'), script({flash: '2M', ram: '512K'}).replace(/\(READONLY\) /g, ''));
await run(`gcc ${CPU} -c start.c`);
const rows = await Promise.all(Object.entries(features).map(async ([name, [lang, head, body]], i) => {
  const cpp = lang.startsWith('cpp'), f = `f${i}.${cpp ? 'cpp' : 'c'}`;
  writeFileSync(path.join(out, f), `volatile int v;\n${head}\n${cpp ? 'extern "C" int main(void);\n' : ''}int main(void) { ${body} }\n`);
  const c = await run(`${cpp ? 'g++' : 'gcc'} ${CPU} ${lang === 'cpp-' ? '-fno-exceptions -fno-rtti ' : ''}-c ${f}`);
  if (!c.ok) return [name, 'COMPILE ' + c.text.split('\n')[0]];
  const need = async nano => { const r = await run(`${cpp ? 'g++' : 'gcc'} ${CPU} ${nano ? '--specs=nano.specs ' : ''}-nostartfiles -T link.ld -Wl,--gc-sections start.o f${i}.o -lm -o f${i}.elf`), names = [...new Set([...r.text.matchAll(/undefined reference to [`‘']([^'’]+)['’]/g)].map(m => m[1]))].sort(); return names.length ? names.join(' ') : r.ok ? '-' : 'FAIL ' + r.text.trim().split('\n').slice(-2).join(' | ').slice(-160); };
  return [name, await need(true), await need(false)];
}));
const version = (await run('gcc --version')).text.split('\n')[0].trim(), linker = (await run('ld --version')).text.split('\n')[0].trim();
console.log(version + '\n' + linker);
for (const [name, nano, full] of rows) console.log(`${name.padEnd(30)} | nano: ${(nano || '').padEnd(62)} | full: ${full || ''}`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({compiler: version, linker, needs: Object.fromEntries(rows.map(([name, nano, full]) => [name, {nano, full}]))}, null, 1) + '\n');
rmSync(out, {recursive: true, force: true});
