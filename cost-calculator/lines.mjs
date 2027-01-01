// The lines of the calculator. Each one becomes an object file of its own, with one function.
//   id       name in the results (letters, digits and _)
//   code     the line, as it stands in the function
//   include  header files
//   more     code outside the function
//   nano     linker options that the small C library needs for this line
//   flags    compiler options (C++ lines are compiled without exceptions and RTTI if nothing else is said)
//   since    the first GCC that can compile the line
// Two C++ lines may not have a type of the same name: the linker would keep one of them.
// The variables v, w, x, y, text, items, now and seconds belong to start.c and are not counted.
const c = (id, group, code, more = {}) => ({id, group, code, ...more}), cpp = (id, code, more = {}) => ({id, group: 'C++', code, cpp: true, flags: '-fno-exceptions -fno-rtti', ...more});
const io = 'stdio.h', std = 'stdlib.h';

export default [
  c('printf_int', 'Text output', 'printf("%d\\n", v);', {include: [io]}),
  c('printf_float', 'Text output', 'printf("%.2f\\n", x);', {include: [io], nano: ['-u', '_printf_float']}),
  c('puts', 'Text output', 'puts("text");', {include: [io]}),
  c('iprintf', 'Text output', 'iprintf("%d\\n", v);', {include: [io]}),
  c('snprintf_int', 'Text output', 'snprintf(text, sizeof text, "%d", v);', {include: [io]}),
  c('snprintf_float', 'Text output', 'snprintf(text, sizeof text, "%.2f", x);', {include: [io], nano: ['-u', '_printf_float']}),
  c('itoa', 'Text output', 'itoa(v, text, 10);', {include: [std]}),

  c('sscanf_int', 'Text input', 'sscanf(text, "%d", &n);', {include: [io], before: 'int n;', after: 'v = n;'}),
  c('sscanf_float', 'Text input', 'sscanf(text, "%f", &f);', {include: [io], before: 'float f;', after: 'x = f;', nano: ['-u', '_scanf_float']}),
  c('strtol', 'Text input', 'v = strtol(text, NULL, 10);', {include: [std]}),
  c('strtod', 'Text input', 'x = strtod(text, NULL);', {include: [std]}),
  c('strtok', 'Text input', 'p = strtok(text, ",");', {include: ['string.h'], before: 'char *volatile p;', after: '(void)p;'}),
  c('strtok_r', 'Text input', 'p = strtok_r(text, ",", &rest);', {include: ['string.h'], before: 'char *volatile p; char *rest;', after: '(void)p;'}),

  c('malloc', 'Small calls', 'p = malloc(16);', {include: [std], before: 'void *volatile p;', after: '(void)p;'}),
  c('free', 'Small calls', 'free(p);', {include: [std], before: 'void *volatile p = malloc((unsigned)v & 15);', note: 'with the malloc() of p'}),
  c('memcpy', 'Small calls', 'memcpy(items, text, w);', {include: ['string.h']}),
  c('qsort', 'Small calls', 'qsort(items, 4, sizeof items[0], compare);', {include: [std], more: 'static int compare(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }'}),
  c('rand', 'Small calls', 'v = rand();', {include: [std]}),
  c('rand_r', 'Small calls', 'v = rand_r(&seed);', {include: [std], more: 'static unsigned seed = 1;'}),
  c('assert', 'Small calls', 'assert(v > 0);', {include: ['assert.h']}),

  c('strftime', 'Time', 'strftime(text, sizeof text, "%H:%M", &now);', {include: ['time.h']}),
  c('gmtime', 'Time', 'p = gmtime(&seconds);', {include: ['time.h'], before: 'struct tm *volatile p;', after: '(void)p;'}),
  c('gmtime_r', 'Time', 'gmtime_r(&seconds, &now);', {include: ['time.h']}),
  c('localtime', 'Time', 'p = localtime(&seconds);', {include: ['time.h'], before: 'struct tm *volatile p;', after: '(void)p;'}),
  c('mktime', 'Time', 'seconds = mktime(&now);', {include: ['time.h']}),

  c('div_int', 'Arithmetic', 'v = v / w;'),
  c('div_int64', 'Arithmetic', 'v = (long long)v * v / w;'),
  c('float_mul', 'Arithmetic', 'x = x * 1.1f;'),
  c('double_mul', 'Arithmetic', 'x = x * 1.1;'),
  c('sqrtf', 'Arithmetic', 'x = sqrtf(y);', {include: ['math.h']}),
  c('sinf', 'Arithmetic', 'x = sinf(y);', {include: ['math.h']}),
  c('cosf', 'Arithmetic', 'x = cosf(y);', {include: ['math.h']}),
  c('atan2f', 'Arithmetic', 'x = atan2f(y, x);', {include: ['math.h']}),
  c('sin', 'Arithmetic', 'x = sin(y);', {include: ['math.h']}),
  c('powf', 'Arithmetic', 'x = powf(x, y);', {include: ['math.h']}),
  c('pow', 'Arithmetic', 'x = pow(x, y);', {include: ['math.h']}),

  cpp('static_local', 'static S s;', {more: 'namespace a { struct S { S() : n(v) { } int n; }; }\nusing a::S;', after: 'v = s.n;', note: 'inside a function'}),
  cpp('global_object', 'S s;', {more: 'namespace b { struct S { S() : n(v) { } ~S() { v = n; } int n; }; }\nstatic b::S s;', body: 'v = s.n;', note: 'a global object with a destructor'}),
  cpp('pure_virtual', 'virtual int f() = 0;', {more: 'namespace c { struct Base { virtual int f() = 0; }; struct Derived : Base { int f() override { return w; } }; }\nstatic c::Derived d;\nstatic c::Base *volatile b = &d;', body: 'v = b->f();'}),
  cpp('new_array', 'p = new int[4];', {before: 'int *volatile p;', after: '(void)p;'}),
  cpp('vector', 'std::vector<int> a; a.push_back(n);', {include: ['vector'], before: 'int n = v;', after: 'v = a[0];'}),
  cpp('string', 'std::string s("more than fifteen characters");', {include: ['string'], after: 'v = (int)s.size();'}),
  cpp('to_string', 'std::string s = std::to_string(v);', {include: ['string'], after: 'v = (int)s.size();'}),
  cpp('format', 'std::string s = std::format("{}", n);', {include: ['format', 'string'], since: 13, flags: '-std=c++20 -fno-exceptions -fno-rtti', before: 'int n = v;', after: 'v = (int)s.size();'}),
  cpp('map', 'std::map<int, int> m; m[n] = 1;', {include: ['map'], before: 'int n = v;', after: 'v = (int)m.size();'}),
  cpp('function', 'std::function<int()> f = [] { return (int)v; };', {include: ['functional'], after: 'v = f();'}),
  cpp('make_shared', 'auto p = std::make_shared<int>(n);', {include: ['memory'], before: 'int n = v;', after: 'v = *p;'}),
  cpp('dynamic_cast', 'p = dynamic_cast<Derived *>(b);', {flags: '-fno-exceptions', more: 'namespace d { struct Base { virtual int f() { return v; } }; struct Derived : Base { int f() override { return w; } }; }\nusing d::Base; using d::Derived;\nstatic Derived object;\nstatic Base *volatile b = &object;', before: 'Derived *volatile p;', after: '(void)p;'}),
  cpp('throw', 'try { … throw 1; } catch (int) { … }', {flags: '', more: '__attribute__((noinline)) static void f(int n) { if (n) throw n; }', body: 'try { f(v); } catch (int e) { v = e; }'}),
  cpp('iostream', '#include <iostream>', {include: ['iostream'], body: ';', note: 'the header alone'}),
  cpp('ostringstream', 'std::ostringstream s; s << n;', {include: ['sstream'], before: 'int n = v;', after: 'v = (int)s.tellp();'}),
  cpp('cout', 'std::cout << v;', {include: ['iostream']})
];
