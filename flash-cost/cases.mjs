// Each case is one program written twice: `without` the line and `with` it. Both are built and linked
// with the same options, and the cost is the difference in used Flash.
const NOEH = ['-fno-exceptions', '-fno-rtti'];
const number = 'volatile int v = 7;\n';
const empty = number + 'int main(void) { return v; }\n';
const real = 'volatile float v = 7;\n';
const array = number + 'static int s[7];\nint main() { s[0] = v; return s[0]; }\n';
const handler = 'namespace __gnu_cxx { void __verbose_terminate_handler() { for (;;) { } } }\n';
const S = 'struct S { int x; S(); };\n' + number + 'S::S() : x(v) { }\n';

export default [
  {id: 'printf-int', group: 'Printing', line: 'printf("value %d\\n", v)', without: empty, with: '#include <stdio.h>\n' + number + 'int main(void) { printf("value %d\\n", v); return v; }\n'},
  {id: 'snprintf-int', group: 'Printing', line: 'snprintf(t, sizeof t, "%d", v)', without: number + 'char t[32];\nint main(void) { t[0] = (char)v; return t[0]; }\n', with: '#include <stdio.h>\n' + number + 'char t[32];\nint main(void) { snprintf(t, sizeof t, "%d", v); return t[0]; }\n'},
  {id: 'printf-float', group: 'Printing', line: 'printf("value %.1f\\n", v)', note: 'compared with printf("value %d\\n")', nanoLink: ['-u', '_printf_float'], without: '#include <stdio.h>\n' + real + 'int main(void) { printf("value %d\\n", (int)v); return 0; }\n', with: '#include <stdio.h>\n' + real + 'int main(void) { printf("value %.1f\\n", (double)v); return 0; }\n'},
  {id: 'sscanf-int', group: 'Printing', line: 'sscanf(t, "%d", &x)', without: number + 'const char t[] = "12";\nint main(void) { return t[v & 1]; }\n', with: '#include <stdio.h>\n' + number + 'const char t[] = "12";\nint main(void) { int x = 0; sscanf(t, "%d", &x); return x + v; }\n'},
  {id: 'strftime', group: 'Printing', line: 'strftime(t, sizeof t, "%H:%M", &now)', without: number + 'char t[32];\nint main(void) { t[0] = (char)v; return t[0]; }\n', with: '#include <time.h>\n' + number + 'char t[32];\nint main(void) { struct tm now = {0}; now.tm_hour = v; strftime(t, sizeof t, "%H:%M", &now); return t[0]; }\n'},
  {id: 'cout', group: 'Printing', cpp: true, flags: NOEH, only: 'full', line: 'std::cout << v', note: 'compared with printf("value %d\\n")', without: '#include <cstdio>\n' + number + 'int main() { std::printf("value %d\\n", v); }\n', with: '#include <iostream>\n' + number + 'int main() { std::cout << "value " << v << "\\n"; }\n'},

  {id: 'assert', group: 'Small calls', line: 'assert(v > 0)', without: number + 'int main(void) { if (!(v > 0)) for (;;) { } return v; }\n', with: '#include <assert.h>\n' + number + 'int main(void) { assert(v > 0); return v; }\n'},
  {id: 'assert-own', group: 'Small calls', of: 'assert', line: 'with your own __assert_func', without: number + 'int main(void) { if (!(v > 0)) for (;;) { } return v; }\n', with: '#include <assert.h>\nvoid __assert_func(const char *file, int line, const char *func, const char *text) { (void)file; (void)line; (void)func; (void)text; for (;;) { } }\n' + number + 'int main(void) { assert(v > 0); return v; }\n'},
  {id: 'assert-shared', group: 'Small calls', of: 'assert', line: 'in a program that already calls printf', without: '#include <stdio.h>\n' + number + 'int main(void) { if (!(v > 0)) for (;;) { } printf("value %d\\n", v); return v; }\n', with: '#include <assert.h>\n#include <stdio.h>\n' + number + 'int main(void) { assert(v > 0); printf("value %d\\n", v); return v; }\n'},
  {id: 'rand', group: 'Small calls', line: 'rand()', without: empty, with: '#include <stdlib.h>\n' + number + 'int main(void) { v = rand(); return v; }\n'},
  {id: 'xorshift', group: 'Small calls', of: 'rand', line: 'a three-line xorshift instead', without: empty, with: 'volatile unsigned v = 7;\nint main(void) { unsigned x = v; x ^= x << 13; x ^= x >> 17; x ^= x << 5; v = x; return (int)v; }\n'},
  {id: 'malloc', group: 'Small calls', line: 'malloc(n) and free(p)', without: number + 'static int s[7];\nint main(void) { s[0] = v; return s[0]; }\n', with: '#include <stdlib.h>\n' + number + 'int main(void) { int *volatile p = malloc((unsigned)v * 4); if (p) p[0] = v; free(p); return v; }\n'},

  {id: 'double-mul', group: 'Double by accident', line: 'v = v * 1.1', note: 'v is a float; compared with 1.1f', without: real + 'int main(void) { v = v * 1.1f; return (int)v; }\n', with: real + 'int main(void) { v = v * 1.1; return (int)v; }\n'},
  {id: 'double-div', group: 'Double by accident', line: 'v = v / 1.1', note: 'v is a float; compared with 1.1f', without: real + 'int main(void) { v = v / 1.1f; return (int)v; }\n', with: real + 'int main(void) { v = v / 1.1; return (int)v; }\n'},
  {id: 'sinf', group: 'Double by accident', line: 'sinf(v)', link: ['-lm'], without: real + 'int main(void) { return (int)v; }\n', with: '#include <math.h>\n' + real + 'int main(void) { v = sinf(v); return (int)v; }\n'},
  {id: 'sin', group: 'Double by accident', line: 'sin(v)', note: 'compared with sinf(v)', link: ['-lm'], without: '#include <math.h>\n' + real + 'int main(void) { v = sinf(v); return (int)v; }\n', with: '#include <math.h>\n' + real + 'int main(void) { v = sin(v); return (int)v; }\n'},

  {id: 'static-local', group: 'C++', cpp: true, flags: NOEH, line: 'static S s; inside a function', note: 'compared with a global S', without: S + 'S s;\nint main() { return s.x; }\n', with: S + 'S &get() { static S s; return s; }\nint main() { return get().x; }\n'},
  {id: 'static-local-nots', group: 'C++', of: 'static-local', cpp: true, flags: [...NOEH, '-fno-threadsafe-statics'], line: 'with -fno-threadsafe-statics', without: S + 'S s;\nint main() { return s.x; }\n', with: S + 'S &get() { static S s; return s; }\nint main() { return get().x; }\n'},
  {id: 'new', group: 'C++', cpp: true, flags: NOEH, line: 'new int[n]', without: array, with: number + 'int *volatile p;\nint main() { p = new int[v]; p[0] = v; return p[0]; }\n'},
  {id: 'new-own', group: 'C++', of: 'new', cpp: true, flags: NOEH, line: 'with your own operator new[] on malloc', without: array, with: '#include <cstdlib>\n#include <new>\nvoid *operator new[](std::size_t n) { return std::malloc(n); }\n' + number + 'int *volatile p;\nint main() { p = new int[v]; p[0] = v; return p[0]; }\n'},
  {id: 'vector', group: 'C++', cpp: true, flags: NOEH, line: 'std::vector<int>::push_back(i)', without: array, with: '#include <vector>\n' + number + 'int main() { std::vector<int> x; for (int i = 0; i < v; ++i) x.push_back(i); return x[v - 1]; }\n'},
  {id: 'function', group: 'C++', cpp: true, flags: NOEH, line: 'std::function<int()>', note: 'compared with a function pointer', without: number + 'int (*volatile f)();\nstatic int g() { return v; }\nint main() { f = g; return f(); }\n', with: '#include <functional>\n' + number + 'std::function<int()> f;\nint main() { f = [] { return (int)v; }; return f(); }\n'},
  {id: 'throw', group: 'C++', cpp: true, line: 'throw 1; and catch (int)', without: number + 'int main() { if (v < 0) return 1; return 0; }\n', with: number + 'int main() { try { if (v < 0) throw 1; } catch (int e) { return e; } return 0; }\n'},
  {id: 'throw-handler', group: 'C++', of: 'throw', cpp: true, line: 'with an empty __verbose_terminate_handler', without: number + 'int main() { if (v < 0) return 1; return 0; }\n', with: handler + number + 'int main() { try { if (v < 0) throw 1; } catch (int e) { return e; } return 0; }\n'},
  {id: 'throw-mixed', group: 'C++', of: 'throw', cpp: true, only: 'nano', line: 'with --specs=nano.specs and -l:libstdc++.a', note: 'the small C library and the default C++ library', link: ['-l:libstdc++.a'], without: number + 'int main() { if (v < 0) return 1; return 0; }\n', with: number + 'int main() { try { if (v < 0) throw 1; } catch (int e) { return e; } return 0; }\n'},
  {id: 'throw-mixed-handler', group: 'C++', of: 'throw', cpp: true, only: 'nano', line: 'the same, with an empty __verbose_terminate_handler', note: 'the small C library and the default C++ library', link: ['-l:libstdc++.a'], without: number + 'int main() { if (v < 0) return 1; return 0; }\n', with: handler + number + 'int main() { try { if (v < 0) throw 1; } catch (int e) { return e; } return 0; }\n'},
];
