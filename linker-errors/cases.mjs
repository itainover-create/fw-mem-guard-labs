// Each case makes GNU ld print one message on purpose, then applies the fix and links again.
//   files   the sources, written to an empty folder
//   bad     the commands; the last one must print everything in `expect`
//   fixes   each one must link without the lines in `expect`; `warns` allows other warnings, `since` is the first ld 2.x that has the option
//   warning the link passes although it prints the message
//   either  some versions stop and others link
//           `same` also compares the binary image before and after the fix
//   silent  why some toolchains link without printing anything
//   since   the first ld 2.x that prints the message
//   page    the explanation on https://itainover-create.github.io/fw-mem-guard/arm-gcc-linker-errors.html#<page>
const CPU = '-mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard -Os -ffunction-sections -fdata-sections';
const M0 = '-mcpu=cortex-m0plus -mthumb -Os -ffunction-sections -fdata-sections';
const LIBS = '--specs=nano.specs --specs=nosys.specs', LINK = '-T link.ld -nostartfiles -Wl,--gc-sections';

const start = `extern unsigned long _estack;
int main(void);
void Reset_Handler(void) { main(); for (;;) { } }
__attribute__((section(".isr_vector"), used)) const void *const vectors[] = {&_estack, (const void *)Reset_Handler};
`;
// A usual linker script for a small Cortex-M part. The options change one thing at a time.
export const script = ({flash = '256K', ram = '64K', regions = '', data = '>RAM AT> FLASH', exidx = true, end = true, heap = true, before = '', after = '', entry = 'Reset_Handler', readonly = true, fit = ''} = {}) => `ENTRY(${entry})
MEMORY
{
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = ${flash}
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = ${ram}
${regions}}
_estack = ORIGIN(RAM) + LENGTH(RAM);
SECTIONS
{
  .isr_vector : { KEEP(*(.isr_vector)) } >FLASH
  .text : { *(.text .text.*) KEEP(*(.init)) KEEP(*(.fini)) *(.eh_frame) } >FLASH
  .rodata : { *(.rodata .rodata.*) } >FLASH
${exidx ? `  .ARM.extab : { *(.ARM.extab* .gnu.linkonce.armextab.*) } >FLASH
  .ARM.exidx : { __exidx_start = .; *(.ARM.exidx*) __exidx_end = .; } >FLASH
` : ''}  .init_array ${readonly ? '(READONLY) ' : ''}: { __init_array_start = .; KEEP(*(SORT(.init_array.*))) KEEP(*(.init_array)) __init_array_end = .; } >FLASH
${before}  _sidata = LOADADDR(.data);
  .data ${data.startsWith(':') ? data : `: { _sdata = .; *(.data .data.*) _edata = .; } ${data}`}
  .bss : { _sbss = .; __bss_start__ = .; *(.bss .bss.* COMMON) _ebss = .; __bss_end__ = .; } >RAM
${heap ? `  ._user_heap_stack : { . = ALIGN(8); ${end ? 'end = .; ' : ''}. = . + 0x200; . = . + 0x400; } >RAM
` : ''}${after}}
`;
const hello = '#include <stdio.h>\nint main(void) { printf("hello\\n"); return 0; }\n';
const empty = 'int main(void) { return 0; }\n';
// The first 64 bytes of an x86-64 object file.
const hostObject = Buffer.concat([Buffer.from('7f454c4602010100', 'hex'), Buffer.alloc(8), Buffer.from('01003e0001000000', 'hex'), Buffer.alloc(28), Buffer.from('400000000000400000000000', 'hex')]);
// The smallest set that answers every call of newlib's stdio. _write would send the text to a UART.
const syscalls = '#include <sys/stat.h>\nint _write(int file, char *text, int length) { (void)file; (void)text; return length; }\nint _read(int file, char *text, int length) { (void)file; (void)text; (void)length; return 0; }\nint _close(int file) { (void)file; return -1; }\nint _lseek(int file, int offset, int from) { (void)file; (void)offset; (void)from; return 0; }\nint _fstat(int file, struct stat *info) { (void)file; info->st_mode = S_IFCHR; return 0; }\nint _isatty(int file) { (void)file; return 1; }\nint _getpid(void) { return 1; }\nint _kill(int pid, int signal) { (void)pid; (void)signal; return -1; }\n';
// Interrupts off around a read and a write: enough on one core.
const atomics = '#define GUARDED(name, type) type name(volatile void *at, type add, int order) { unsigned mask; (void)order; __asm volatile ("mrs %0, primask\\n cpsid i" : "=r" (mask) : : "memory"); type old = *(volatile type *)at; *(volatile type *)at = old + add; __asm volatile ("msr primask, %0" : : "r" (mask) : "memory"); return old; }\n#pragma GCC diagnostic ignored "-Wbuiltin-declaration-mismatch"\nGUARDED(guarded_4, unsigned)\nGUARDED(guarded_8, unsigned long long)\n__asm (".global __atomic_fetch_add_4\\n.thumb_set __atomic_fetch_add_4, guarded_4\\n.global __atomic_fetch_add_8\\n.thumb_set __atomic_fetch_add_8, guarded_8\\n");\n';
const base = {'start.c': start, 'link.ld': script()};
// Some C++ libraries refer to __dso_handle even in a program without static objects.
const basepp = {...base, 'start.c': start + 'void *__dso_handle;\n'};
const cc = (flags = CPU) => [`gcc ${flags} -c start.c main.c`];
const link = (rest = LIBS, objects = 'start.o main.o', flags = CPU) => `gcc ${flags} ${LINK} ${objects} ${rest} -o firmware.elf`;

export default [
  /* ---------- does not fit ---------- */
  {id: 'flash-overflow', page: 'region-overflow', files: {...base, 'link.ld': script({flash: '16K'}), 'main.c': 'const char table[20000] = {1};\nint main(void) { return table[*(volatile int *)0x20000000]; }\n'},
    bad: [...cc(), link()], expect: [/section `\.rodata' will not fit in region `FLASH'/, /region `FLASH' overflowed by \d+ bytes/],
    fixes: [{id: 'smaller table', files: {'main.c': 'const char table[2000] = {1};\nint main(void) { return table[*(volatile int *)0x20000000]; }\n'}, run: [...cc(), link()]}]},
  {id: 'ram-overflow', page: 'region-overflow', files: {...base, 'link.ld': script({ram: '16K'}), 'main.c': 'char buffer[20000];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n'},
    bad: [...cc(), link()], expect: [/section `\.bss' will not fit in region `RAM'/, /region `RAM' overflowed by \d+ bytes/],
    fixes: [{id: 'smaller buffer', files: {'main.c': 'char buffer[2000];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n'}, run: [...cc(), link()]}]},
  {id: 'heap-stack', page: 'region-overflow', files: {...base, 'link.ld': script({ram: '16K'}), 'main.c': 'char buffer[15000];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n'},
    bad: [...cc(), link()], expect: [/section `\._user_heap_stack' will not fit in region `RAM'/, /region `RAM' overflowed by \d+ bytes/],
    fixes: [{id: 'smaller reservation', files: {'link.ld': script({ram: '16K'}).replace('. = . + 0x400;', '. = . + 0x100;')}, run: [...cc(), link()]}]},
  {id: 'ram-with-stack', page: 'ram-with-stack', files: {...base, 'main.c': 'char buffer[3000];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n', 'link.ld': script({ram: '4K', heap: false, after: `  __HeapLimit = .;
  end = .;
  __StackTop = ORIGIN(RAM) + LENGTH(RAM);
  __StackLimit = __StackTop - 0x800;
  ASSERT(__StackLimit >= __HeapLimit, "region RAM overflowed with stack")
`})},
    bad: [...cc(), link()], expect: [/region RAM overflowed with stack/],
    fixes: [{id: 'smaller buffer', files: {'main.c': 'char buffer[1000];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n'}, run: [...cc(), link()]}]},
  {id: 'location-backwards', page: 'location-backwards', files: {...base, 'main.c': 'char buffer[3500];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n', 'link.ld': script({ram: '4K', heap: false, after: `  .heap (COPY) : { end = .; . = ORIGIN(RAM) + LENGTH(RAM) - 0x400; __HeapLimit = .; } >RAM
`})},
    bad: [...cc(), link()], expect: [/cannot move location counter backwards \(from [0-9a-f]+ to [0-9a-f]+\)/],
    fixes: [{id: 'smaller buffer', files: {'main.c': 'char buffer[1000];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n'}, run: [...cc(), link()]}]},
  // An address where the script expects a size: the number in the message is mostly the address.
  {id: 'absurd-overflow', page: 'absurd-overflow', files: {...base, 'main.c': empty, 'link.ld': script({heap: false, after: `  .heap_stack (NOLOAD) : { end = .; . = . + _estack - 0x400; } >RAM
`})},
    bad: [...cc(), link()], expect: [/region `RAM' overflowed by 5368\d{5} bytes/],
    fixes: [{id: 'a size', files: {'link.ld': script({heap: false, after: `  .heap_stack (NOLOAD) : { end = .; . = . + 0x400; } >RAM
`})}, run: [...cc(), link()]}]},
  {id: 'not-within', page: 'not-within', files: {...base, 'main.c': '__attribute__((section(".ccm"))) char buffer[64];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n', 'link.ld': script({after: '  .ccm 0x10000000 (NOLOAD) : { *(.ccm) } >RAM\n'})},
    bad: [...cc(), link()], expect: [/address 0x[0-9a-f]+ of firmware\.elf section `\.ccm' is not within region `RAM'/],
    fixes: [{id: 'its own region', files: {'link.ld': script({regions: '  CCM   (rw)  : ORIGIN = 0x10000000, LENGTH = 64K\n', after: '  .ccm (NOLOAD) : { *(.ccm) } >CCM\n'})}, run: [...cc(), link()]}]},
  {id: 'region-not-declared', page: 'region-not-declared', files: {...base, 'main.c': '__attribute__((section(".ccm"))) char buffer[64];\nint main(void) { return buffer[*(volatile int *)0x20000000]; }\n', 'link.ld': script({after: '  .ccm (NOLOAD) : { *(.ccm) } >CCMRAM\n'})},
    bad: [...cc(), link()], expect: [/memory region `CCMRAM' not declared/], warning: true,
    fixes: [{id: 'declare it', files: {'link.ld': script({regions: '  CCMRAM (rw) : ORIGIN = 0x10000000, LENGTH = 64K\n', after: '  .ccm (NOLOAD) : { *(.ccm) } >CCMRAM\n'})}, run: [...cc(), link()]}]},
  // Nothing says where .config goes and no region has attributes. ld 2.34 stops. ld 2.35 and later put the section at address 0.
  {id: 'no-memory-region', page: 'no-memory-region', either: true, files: {...base, 'main.c': '__attribute__((section(".config"), used)) const int config[2] = {1, 2};\nint main(void) { return config[*(volatile int *)0x20000000]; }\n', 'link.ld': script().replace('  .isr_vector :', '  .config : { KEEP(*(.config)) }\n  .isr_vector :').replace('FLASH (rx) ', 'FLASH      ').replace('RAM   (xrw)', 'RAM        ')},
    bad: [...cc(), link(), 'objdump -h firmware.elf'], expect: [/no memory region specified for loadable section `\.config'|\.config\s+[0-9a-f]+\s+00000000/],
    fixes: [{id: 'add >FLASH', files: {'link.ld': script().replace('  .text :', '  .config : { KEEP(*(.config)) } >FLASH\n  .text :').replace('FLASH (rx) ', 'FLASH      ').replace('RAM   (xrw)', 'RAM        ')}, run: [...cc(), link()]}]},
  {id: 'vma-overlap', page: 'overlap', files: {...base, 'main.c': '__attribute__((section(".shared"), used)) char shared[256] = {1};\nchar table[1000] = {1};\nint main(void) { return table[*(volatile int *)0x20000000]; }\n', 'link.ld': script({regions: '  SHARED (rw) : ORIGIN = 0x20000100, LENGTH = 1K\n', after: '  .shared : { KEEP(*(.shared)) } >SHARED AT> FLASH\n'})},
    bad: [...cc(), link()], expect: [/section [.\w]+ VMA \[[0-9a-f]+,[0-9a-f]+\] overlaps section [.\w]+ VMA \[[0-9a-f]+,[0-9a-f]+\]/],
    fixes: [{id: 'regions that do not share addresses', files: {'link.ld': script({regions: '  SHARED (rw) : ORIGIN = 0x20010000, LENGTH = 1K\n', after: '  .shared : { KEEP(*(.shared)) } >SHARED AT> FLASH\n'})}, run: [...cc(), link()]}]},
  // The same mistake with equal start addresses: ld takes the two sections for overlays and says nothing.
  {id: 'same-start', page: 'overlap', files: {...base, 'main.c': '__attribute__((section(".shared"), used)) char shared[256] = {1};\nchar table[1000] = {1};\nint main(void) { return table[*(volatile int *)0x20000000]; }\n', 'link.ld': script({regions: '  SHARED (rw) : ORIGIN = 0x20000000, LENGTH = 1K\n', after: '  .shared : { KEEP(*(.shared)) } >SHARED AT> FLASH\n'})},
    bad: [...cc(), link(), 'objdump -h firmware.elf'], expect: [/\.data\s+[0-9a-f]+\s+20000000/, /\.shared\s+[0-9a-f]+\s+20000000/], warning: true, fixes: []},
  {id: 'lma-overlap', page: 'overlap', files: {...basepp, 'main.cpp': 'extern "C" int main(void);\nint counter = 5;\nint f(int);\nint main(void) { try { return f(counter); } catch (int e) { return e; } }\nint f(int x) { if (x == 9) throw 1; return ++counter; }\n', 'link.ld': `ENTRY(Reset_Handler)
MEMORY
{
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 256K
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 64K
}
_estack = ORIGIN(RAM) + LENGTH(RAM);
__exidx_start = 0; __exidx_end = 0;
SECTIONS
{
  .text : { KEEP(*(.isr_vector)) *(.text .text.*) *(.rodata .rodata.*) _etext = .; } >FLASH
  .data : AT (_etext) { _sdata = .; *(.data .data.*) _edata = .; } >RAM
  .bss : { *(.bss .bss.* COMMON) end = .; } >RAM
}
`},
    bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/section [.\w]+ LMA \[[0-9a-f]+,[0-9a-f]+\] overlaps section [.\w]+ LMA \[[0-9a-f]+,[0-9a-f]+\]/],
    fixes: [{id: 'list .ARM.exidx, AT> FLASH', warns: true, files: {'link.ld': script()}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`]}]},
  {id: 'prel31', page: 'truncated', files: {...basepp, 'main.cpp': 'extern "C" int main(void);\n__attribute__((section(".qspi"), noinline)) int f(int x) { if (x == 9) throw 1; return x; }\nint main(void) { try { return f(*(volatile int *)0x20000000); } catch (int e) { return e; } }\n', 'link.ld': script({regions: '  QSPI  (rx)  : ORIGIN = 0x90000000, LENGTH = 8M\n', before: '  .qspi : { *(.qspi) } >QSPI\n'})},
    bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -mlong-calls -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/relocation truncated to fit: R_ARM_PREL31/],
    fixes: [{id: 'no unwind tables for that code', files: {'main.cpp': 'extern "C" int main(void);\n__attribute__((section(".qspi"), noinline)) int f(int x) { return x + 1; }\nint main(void) { return f(*(volatile int *)0x20000000); }\n'}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -fno-exceptions -fno-unwind-tables -fno-asynchronous-unwind-tables -mlong-calls -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`]}]},
  {id: 'thm-call', page: 'no-type', silent: 'ld 2.40 and earlier: the call becomes a BLX, which a Cortex-M cannot run', files: {...base, 'main.c': 'int fast(int);\nint main(void) { return fast(1); }\n', 'fast.s': '.syntax unified\n.thumb\n.section .ramfunc,"ax",%progbits\n.global fast\nfast:\n  adds r0, r0, #1\n  bx lr\n', 'link.ld': script().replace('*(.data .data.*)', '*(.data .data.*) *(.ramfunc)')},
    bad: [...cc(), `gcc ${CPU} -c fast.s`, link(LIBS, 'start.o main.o fast.o')], expect: [/fast/],
    fixes: [{id: '.type', warns: true, files: {'fast.s': '.syntax unified\n.thumb\n.section .ramfunc,"ax",%progbits\n.global fast\n.type fast, %function\nfast:\n  adds r0, r0, #1\n  bx lr\n'}, run: [...cc(), `gcc ${CPU} -c fast.s`, link(LIBS, 'start.o main.o fast.o')]}]},

  /* ---------- system calls ---------- */
  {id: 'no-syscalls', page: 'system-calls', files: {...base, 'main.c': hello}, bad: [...cc(), link('--specs=nano.specs')],
    expect: [/undefined reference to `_sbrk'/, /undefined reference to `_write'/, /undefined reference to `_close'/, /undefined reference to `_lseek'/, /undefined reference to `_read'/],
    fixes: [{id: '--specs=nosys.specs', warns: true, run: [...cc(), link()]}]},
  {id: 'no-syscalls-full', page: 'system-calls', files: {...base, 'main.c': hello}, bad: [...cc(), link('')],
    expect: [/undefined reference to `_sbrk'/, /undefined reference to `_write'/],
    fixes: [{id: '--specs=nosys.specs', warns: true, run: [...cc(), link('--specs=nosys.specs')]}]},
  // arm-none-eabi-gcc main.c, without a linker script: the first thing many people try.
  {id: 'exit-only', page: 'system-calls', files: {'main.c': empty}, bad: [`gcc ${CPU} main.c -o firmware.elf`], expect: [/undefined reference to `_exit'/],
    fixes: [{id: '--specs=nosys.specs', warns: true, run: [`gcc ${CPU} --specs=nosys.specs main.c -o firmware.elf`]}, {id: 'own startup file and script', files: {...base}, run: [...cc(), link()]}]},
  // What an STM32CubeIDE project does: nosys.specs and the compiler's startup files, in a program without printf.
  {id: 'not-implemented-unused', page: 'stubs', silent: 'a libnosys without the warnings, as in Debian 12 and older', files: {...base, 'main.c': empty}, bad: [...cc(), link().replace('-nostartfiles ', '')],
    expect: [/warning: _close is not implemented and will always fail/, /warning: _write is not implemented and will always fail/], warning: true,
    fixes: [{id: '-nostartfiles', run: [...cc(), link()]}, {id: 'own system calls', files: {'syscalls.c': syscalls}, run: [`gcc ${CPU} -c start.c main.c syscalls.c`, link(LIBS, 'start.o main.o syscalls.o').replace('-nostartfiles ', '')]}]},
  {id: 'not-implemented', page: 'stubs', silent: 'a libnosys without the warnings, as in Debian 12 and older', files: {...base, 'main.c': hello}, bad: [...cc(), link()],
    expect: [/warning: _close is not implemented and will always fail/, /warning: _write is not implemented and will always fail/, /warning: _read is not implemented and will always fail/, /warning: _lseek is not implemented and will always fail/], warning: true,
    fixes: [{id: 'own system calls', files: {'syscalls.c': syscalls}, run: [`gcc ${CPU} -c start.c main.c syscalls.c`, link(LIBS, 'start.o main.o syscalls.o')]}]},
  {id: 'no-end', page: 'end-symbol', files: {...base, 'main.c': '#include <stdlib.h>\nint main(void) { char *volatile p = malloc(10); return p != 0; }\n', 'link.ld': script({end: false})}, bad: [...cc(), link()], expect: [/undefined reference to `end'/],
    fixes: [{id: 'define end', files: {'link.ld': script()}, run: [...cc(), link()]}]},

  /* ---------- startup and C++ runtime ---------- */
  {id: 'libc-init-array', page: 'init-array', files: {...base, 'start.c': start.replace('int main(void);\n', 'int main(void);\nvoid __libc_init_array(void);\n').replace('{ main();', '{ __libc_init_array(); main();'), 'main.c': empty}, bad: [...cc(), link('-nostdlib')], expect: [/undefined reference to `__libc_init_array'/],
    fixes: [{id: 'without -nostdlib', warns: true, run: [...cc(), link().replace('-nostartfiles ', '')]}]},
  {id: 'no-init', page: 'init-array', files: {...base, 'start.c': start.replace('int main(void);\n', 'int main(void);\nvoid __libc_init_array(void);\n').replace('{ main();', '{ __libc_init_array(); main();'), 'main.c': empty}, bad: [...cc(), link()], expect: [/undefined reference to `_init'/],
    fixes: [{id: 'without -nostartfiles', warns: true, run: [...cc(), link().replace('-nostartfiles ', '')]}, {id: 'empty _init', files: {'main.c': empty + 'void _init(void) { }\nvoid _fini(void) { }\n'}, run: [...cc(), link()]}]},
  {id: 'dso-handle', page: 'dso-handle', files: {...base, 'main.cpp': 'extern "C" int main(void);\nstruct Log { Log(); ~Log(); int n; };\nvolatile int v;\nLog::Log() : n(v) { }\nLog::~Log() { v = 0; }\nLog log1;\nint main(void) { return log1.n; }\n'}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `__dso_handle'/],
    fixes: [{id: 'without -nostartfiles', warns: true, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK.replace('-nostartfiles ', '')} start.o main.o ${LIBS} -o firmware.elf`]}, {id: 'define it', warns: true, files: {'dso.c': 'void *__dso_handle = 0;\n'}, run: [`gcc ${CPU} -c start.c dso.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o dso.o ${LIBS} -o firmware.elf`]}]},
  {id: 'gcc-for-cpp', page: 'cpp-runtime', files: {...basepp, 'main.cpp': 'extern "C" int main(void);\nstruct A { virtual ~A() { } virtual int f() = 0; };\nstruct B : A { int f() override { return 1; } };\nint main(void) { A *volatile a = new B; try { return a->f(); } catch (int e) { return e; } }\n'}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `gcc ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `__gxx_personality_v0'/, /undefined reference to `vtable for __cxxabiv1::__si_class_type_info'/, /undefined reference to `operator new\(unsigned int\)'/],
    fixes: [{id: 'link with g++', warns: true, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`]}]},
  {id: 'unwind', page: 'unwind', files: {...basepp, 'main.cpp': 'extern "C" int main(void);\nextern "C" int g(int);\nint main(void) { return g(1) + g(2); }\n', 'g.c': 'int g(int x) { return x; }\n'}, bad: [`gcc ${CPU} -c start.c g.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} -nostdlib start.o main.o g.o -o firmware.elf`], expect: [/undefined reference to `__aeabi_unwind_cpp_pr[01]'/],
    fixes: [{id: '-lgcc', warns: true, run: [`gcc ${CPU} -c start.c g.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} -nostdlib start.o main.o g.o -Wl,--start-group -lgcc -lc_nano -lnosys -Wl,--end-group -o firmware.elf`]}, {id: '-fno-exceptions -fno-unwind-tables', run: [`gcc ${CPU} -c start.c g.c`, `g++ ${CPU} -fno-exceptions -fno-unwind-tables -fno-asynchronous-unwind-tables -c main.cpp`, `g++ ${CPU} ${LINK} -nostdlib start.o main.o g.o -o firmware.elf`]}]},
  {id: 'vtable', page: 'vtable', files: {...basepp, 'main.cpp': 'extern "C" int main(void);\nstruct Driver { virtual void start(); virtual int read() { return 1; } };\nint main(void) { Driver *volatile d = new Driver; return d->read(); }\n'}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `vtable for Driver'/],
    fixes: [{id: 'define start()', warns: true, files: {'driver.cpp': 'struct Driver { virtual void start(); virtual int read() { return 1; } };\nvoid Driver::start() { }\n'}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp driver.cpp`, `g++ ${CPU} ${LINK} start.o main.o driver.o ${LIBS} -o firmware.elf`]}]},
  {id: 'extern-c', page: 'cpp-name', files: {...basepp, 'sensor.c': 'int read_sensor(int channel) { return channel; }\n', 'main.cpp': 'extern "C" int main(void);\nint read_sensor(int channel);\nint main(void) { return read_sensor(1); }\n'}, bad: [`gcc ${CPU} -c start.c sensor.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o sensor.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `read_sensor\(int\)'/],
    fixes: [{id: 'extern "C"', files: {'main.cpp': 'extern "C" int main(void);\nextern "C" int read_sensor(int channel);\nint main(void) { return read_sensor(1); }\n'}, run: [`gcc ${CPU} -c start.c sensor.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o sensor.o ${LIBS} -o firmware.elf`]}]},

  /* ---------- undefined, other ---------- */
  {id: 'plain-undefined', page: 'not-linked', files: {...base, 'sensor.c': 'int read_sensor(int channel) { return channel; }\n', 'main.c': 'int read_sensor(int);\nint main(void) { return read_sensor(1); }\n'}, bad: [...cc(), link()], expect: [/undefined reference to `read_sensor'/],
    fixes: [{id: 'add the file', run: [`gcc ${CPU} -c start.c main.c sensor.c`, link(LIBS, 'start.o main.o sensor.o')]}]},
  // C: an inline function in a header has no body of its own. Without optimization the compiler calls one that does not exist.
  {id: 'c-inline', page: 'not-linked', files: {...base, 'sensor.h': 'inline int read_sensor(int channel) { return channel; }\n', 'main.c': '#include "sensor.h"\nint main(void) { return read_sensor(1); }\n'}, bad: [...cc(CPU.replace('-Os', '-O0')), link()], expect: [/undefined reference to `read_sensor'/],
    fixes: [{id: 'static inline', files: {'sensor.h': 'static inline int read_sensor(int channel) { return channel; }\n'}, run: [...cc(CPU.replace('-Os', '-O0')), link()]}]},
  // Three causes in one output. The undefined reference comes first, because the size changes after it is fixed.
  {id: 'several', page: 'not-linked', files: {...base, 'link.ld': script({flash: '16K'}), 'sensor.c': 'int read_sensor(int channel) { return channel; }\n', 'main.c': '#include <stdio.h>\nint read_sensor(int);\nconst char table[16000] = {1};\nint main(void) { int v = read_sensor(1); printf("%d\\n", v); return table[v]; }\n'}, bad: [...cc(), link()], expect: [/undefined reference to `read_sensor'/, /region `FLASH' overflowed by \d+ bytes/],
    fixes: [{id: 'add the file, a smaller table', warns: true, files: {'main.c': '#include <stdio.h>\nint read_sensor(int);\nconst char table[1000] = {1};\nint main(void) { int v = read_sensor(1); printf("%d\\n", v); return table[v]; }\n'}, run: [`gcc ${CPU} -c start.c main.c sensor.c`, link(LIBS, 'start.o main.o sensor.o')]}]},
  {id: 'library-order', page: 'not-linked', files: {...base, 'sensor.c': 'int read_sensor(int channel) { return channel; }\n', 'main.c': 'int read_sensor(int);\nint main(void) { return read_sensor(1); }\n'}, bad: [`gcc ${CPU} -c start.c main.c sensor.c`, 'ar rcs libsensor.a sensor.o', link(LIBS, 'libsensor.a start.o main.o')], expect: [/undefined reference to `read_sensor'/],
    fixes: [{id: 'library last', run: [`gcc ${CPU} -c start.c main.c sensor.c`, 'ar rcs libsensor.a sensor.o', link(LIBS, 'start.o main.o libsensor.a')]}]},
  {id: 'libm', page: 'math', files: {...base, 'main.c': '#include <math.h>\nvolatile float v = 2;\nint main(void) { return (int)sinf(v); }\n'}, bad: [...cc(), link()], expect: [/undefined reference to `sinf'/],
    fixes: [{id: '-lm at the end', run: [...cc(), link('-lm ' + LIBS)]}]},
  {id: 'libgcc', page: 'libgcc', files: {...base, 'main.c': 'volatile unsigned a = 100, b = 7;\nint main(void) { return (int)(a / b); }\n'}, bad: [...cc(M0), link('-nostdlib', 'start.o main.o', M0)], expect: [/undefined reference to `__aeabi_uidiv'/],
    fixes: [{id: '-lgcc', run: [...cc(M0), link('-nostdlib -lgcc', 'start.o main.o', M0)]}]},
  {id: 'memcpy', page: 'c-library', files: {...base, 'main.c': 'struct S { char t[300]; };\nvolatile int v;\nstruct S a, b;\n__attribute__((noinline)) void copy(struct S *to, const struct S *from) { *to = *from; }\n__attribute__((noinline)) void clear(struct S *to) { *to = (struct S){{0}}; }\nint main(void) { clear(&a); copy(&b, &a); return b.t[v]; }\n'}, bad: [...cc(), link('-nostdlib')], expect: [/undefined reference to `memcpy'/, /undefined reference to `memset'/],
    fixes: [{id: '-lc', run: [...cc(), link('-nostdlib -lc -lgcc')]}]},
  {id: 'no-main', page: 'no-main', files: {...base, 'main.c': 'int app(void) { return 0; }\n'}, bad: [...cc(), link()], expect: [/undefined reference to `main'/],
    fixes: [{id: 'define main', files: {'main.c': empty}, run: [...cc(), link()]}]},
  {id: 'script-symbol', page: 'script-symbols', files: {...base, 'start.c': 'extern unsigned long _estack, _sidata, _sdata, _edata;\nint main(void);\nvoid Reset_Handler(void) { unsigned long *from = &_sidata; for (unsigned long *to = &_sdata; to < &_edata;) *to++ = *from++; main(); for (;;) { } }\n__attribute__((section(".isr_vector"), used)) const void *const vectors[] = {&_estack, (const void *)Reset_Handler};\n', 'main.c': empty, 'link.ld': script().replace('  _sidata = LOADADDR(.data);\n', '')}, bad: [...cc(), link()], expect: [/undefined reference to `_sidata'/],
    fixes: [{id: 'define it in the script', files: {'link.ld': script()}, run: [...cc(), link()]}]},
  {id: 'exidx-symbol', page: 'exidx', files: {...basepp, 'main.cpp': 'extern "C" int main(void);\nint f(int x) { if (x == 9) throw 1; return x; }\nint main(void) { try { return f(*(volatile int *)0x20000000); } catch (int e) { return e; } }\n', 'link.ld': script().replace('__exidx_start = .; ', '').replace(' __exidx_end = .;', '')}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `__exidx_start'/, /undefined reference to `__exidx_end'/],
    fixes: [{id: 'define them', warns: true, files: {'link.ld': script()}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`]}]},
  {id: 'stack-protector', page: 'stack-protector', files: {...base, 'main.c': 'volatile int v;\nint main(void) { volatile char t[32]; t[v] = 1; return t[v + 1]; }\n'}, bad: [...cc(CPU + ' -fstack-protector-all'), link('-nostdlib')], expect: [/undefined reference to `__stack_chk_(fail|guard)'/],
    fixes: [{id: 'link the C library', warns: true, run: [...cc(CPU + ' -fstack-protector-all'), link()]}]},
  {id: 'atomic-m0', page: 'atomic', files: {...base, 'main.c': '#include <stdatomic.h>\natomic_int n;\nint main(void) { return atomic_fetch_add(&n, 1); }\n'}, bad: [...cc(M0), link(LIBS, 'start.o main.o', M0)], expect: [/undefined reference to `__(atomic|sync)_fetch_(and_)?add_4'/],
    fixes: [{id: 'own function', files: {'atomic.c': atomics}, run: [...cc(M0), `gcc ${M0} -c atomic.c`, link(LIBS, 'start.o main.o atomic.o', M0)]}]},
  {id: 'atomic-64', page: 'atomic', files: {...base, 'main.c': '#include <stdatomic.h>\n_Atomic long long n;\nint main(void) { return (int)atomic_fetch_add(&n, 1); }\n'}, bad: [...cc(), link()], expect: [/undefined reference to `__atomic_fetch_add_8'/],
    fixes: [{id: 'own function', files: {'atomic.c': atomics}, run: [...cc(), `gcc ${CPU} -c atomic.c`, link(LIBS, 'start.o main.o atomic.o')]}, {id: '32-bit variable', files: {'main.c': '#include <stdatomic.h>\natomic_int n;\nint main(void) { return atomic_fetch_add(&n, 1); }\n'}, run: [...cc(), link()]}]},

  /* ---------- defined twice ---------- */
  {id: 'variable-in-header', page: 'variable-twice', silent: 'GCC 9 and earlier: -fcommon was the default and the variables were merged', files: {...base, 'config.h': 'int speed;\n', 'main.c': '#include "config.h"\nint main(void) { return speed; }\n', 'motor.c': '#include "config.h"\nvoid motor(void) { speed = 1; }\n'}, bad: [`gcc ${CPU} -c start.c main.c motor.c`, link(LIBS, 'start.o main.o motor.o')], expect: [/multiple definition of `speed'/, /first defined here/],
    fixes: [{id: 'extern in the header', files: {'config.h': 'extern int speed;\n', 'main.c': '#include "config.h"\nint speed;\nint main(void) { return speed; }\n'}, run: [`gcc ${CPU} -c start.c main.c motor.c`, link(LIBS, 'start.o main.o motor.o')]}, {id: '-fcommon', run: [`gcc ${CPU} -fcommon -c start.c main.c motor.c`, link(LIBS, 'start.o main.o motor.o')]}]},
  {id: 'handler-twice', page: 'function-twice', files: {...base, 'main.c': 'volatile int ticks;\nvoid SysTick_Handler(void) { ++ticks; }\nint main(void) { return ticks; }\n', 'port.c': 'volatile int switches;\nvoid SysTick_Handler(void) { ++switches; }\n'}, bad: [`gcc ${CPU} -c start.c main.c port.c`, link(LIBS, 'start.o main.o port.o')], expect: [/multiple definition of `SysTick_Handler'/, /first defined here/],
    fixes: [{id: 'keep one', files: {'main.c': 'extern volatile int switches;\nint main(void) { return switches; }\n'}, run: [`gcc ${CPU} -c start.c main.c port.c`, link(LIBS, 'start.o main.o port.o')]}]},

  /* ---------- files and options ---------- */
  {id: 'cannot-find-lc', page: 'c-library-missing', files: {...base, 'main.c': hello}, bad: [...cc(), `ld -T link.ld start.o main.o -lc -o firmware.elf`], expect: [/cannot find -lc/],
    fixes: [{id: 'link with gcc', warns: true, run: [...cc(), link()]}]},
  {id: 'no-script', page: 'no-script', files: {...base, 'main.c': empty}, bad: [...cc(), link().replace('link.ld', 'missing.ld')], expect: [/cannot open linker script file missing\.ld/],
    fixes: [{id: 'right path', run: [...cc(), link()]}]},
  {id: 'script-syntax', page: 'script-syntax', files: {...base, 'link.ld': script().replace('LENGTH(RAM);', 'LENGTH(RAM)'), 'main.c': empty}, bad: [...cc(), link()], expect: [/link\.ld:\d+: ?syntax error/],
    fixes: [{id: 'semicolon', files: {'link.ld': script()}, run: [...cc(), link()]}]},
  {id: 'library-not-found', page: 'library-not-found', files: {...base, 'sensor.c': 'int read_sensor(void) { return 7; }\n', 'main.c': 'int read_sensor(void);\nint main(void) { return read_sensor(); }\n'},
    bad: [...cc(), `gcc ${CPU} -c sensor.c`, 'ar rcs libsensor.a sensor.o', link('-lsensor ' + LIBS)], expect: [/cannot find -lsensor/],
    fixes: [{id: '-L.', run: [...cc(), `gcc ${CPU} -c sensor.c`, 'ar rcs libsensor.a sensor.o', link('-L. -lsensor ' + LIBS)]},
      {id: '-l:sensor.a', run: [...cc(), `gcc ${CPU} -c sensor.c`, 'ar rcs sensor.a sensor.o', link('-L. -l:sensor.a ' + LIBS)]}]},
  {id: 'script-without-t', page: 'no-script', files: {...base, 'main.c': empty}, bad: [...cc(), link().replace('-T link.ld', 'link.ld')], expect: [/link\.ld contains output sections; did you forget -T\?/], either: true,
    fixes: [{id: '-T', run: [...cc(), link()]}]},
  {id: 'entry', page: 'entry', files: {...base, 'main.c': empty}, bad: [`gcc ${CPU} -c main.c`, `gcc ${CPU} ${LINK} main.o ${LIBS} -Wl,--print-memory-usage -o firmware.elf`], expect: [/cannot find entry symbol Reset_Handler; not setting start address/, /FLASH:\s+0 G?B/], warning: true,
    fixes: [{id: 'link the startup file', run: [...cc(), link()]}]},
  {id: 'entry-no-gc', page: 'entry', files: {...base, 'main.c': empty}, bad: [`gcc ${CPU} -c main.c`, `gcc ${CPU} -T link.ld -nostartfiles main.o ${LIBS} -o firmware.elf`], expect: [/cannot find entry symbol Reset_Handler; defaulting to 0*8000000/], warning: true,
    fixes: [{id: 'link the startup file', run: [...cc(), link()]}]},
  {id: 'entry-default', page: 'entry', files: {...base, 'main.c': empty}, bad: [...cc(), `gcc ${CPU} -nostartfiles start.o main.o ${LIBS} -Wl,--defsym=_estack=0x20001000 -o firmware.elf`], expect: [/cannot find entry symbol _start; defaulting to 0*8000/], warning: true,
    fixes: [{id: '-T link.ld', run: [...cc(), link()]}]},
  // A library kept in Git LFS, in a clone without LFS: the .a file is three lines of text.
  {id: 'not-a-library', page: 'wrong-format', files: {...base, 'main.c': 'int filter(int);\nint main(void) { return filter(1); }\n', 'filter.c': 'int filter(int x) { return x; }\n', 'libdsp.a': 'version https://git-lfs.github.com/spec/v1\noid sha256:0000000000000000000000000000000000000000000000000000000000000000\nsize 123456\n'}, bad: [...cc(), link('libdsp.a ' + LIBS)], expect: [/libdsp\.a: ?file format not recognized; treating as linker script/, /syntax error/],
    fixes: [{id: 'the real library', run: [`gcc ${CPU} -c start.c main.c filter.c`, 'ar rcs libreal.a filter.o', link('libreal.a ' + LIBS)]}]},
  // An object made by the compiler of the computer, not by the cross compiler. Its header is enough.
  {id: 'host-object', page: 'wrong-format', files: {...base, 'main.c': empty, 'util.o': hostObject}, bad: [...cc(), link(LIBS, 'start.o main.o util.o')], expect: [/util\.o: file not recognized: file format not recognized/],
    fixes: [{id: 'compile with the cross compiler', files: {'util.c': 'int util(void) { return 1; }\n'}, run: [`gcc ${CPU} -c start.c main.c util.c`, link(LIBS, 'start.o main.o util.o')]}]},
  {id: 'lto-plugin', page: 'lto', silent: 'the ar of xPack has the plugin', files: {...base, 'sensor.c': 'int read_sensor(int channel) { return channel; }\n', 'main.c': 'int read_sensor(int);\nint main(void) { return read_sensor(1); }\n'}, bad: [`gcc ${CPU} -flto -c start.c main.c sensor.c`, 'ar rcs libsensor.a sensor.o', link('-flto ' + LIBS, 'start.o main.o libsensor.a')], expect: [/plugin needed to handle lto object|undefined reference to `read_sensor'/],
    fixes: [{id: 'gcc-ar', run: [`gcc ${CPU} -flto -c start.c main.c sensor.c`, 'gcc-ar rcs libsensor.a sensor.o', link('-flto ' + LIBS, 'start.o main.o libsensor.a')]}]},

  /* ---------- objects that do not match ---------- */
  {id: 'vfp-library', page: 'vfp', files: {...base, 'filter.c': 'float gain(float x) { return x * 2; }\n', 'main.c': 'float gain(float);\nint main(void) { return (int)gain(*(volatile float *)0x20000000); }\n'}, bad: [`gcc ${CPU} -c start.c main.c`, `gcc -mcpu=cortex-m4 -mthumb -Os -c filter.c`, 'ar rcs libfilter.a filter.o', link(LIBS, 'start.o main.o libfilter.a')], expect: [/uses VFP register arguments, [^ ]+ does not/, /failed to merge target specific data of file/],
    fixes: [{id: 'same -mfloat-abi everywhere', run: [`gcc ${CPU} -c start.c main.c filter.c`, 'ar rcs libfilter.a filter.o', link(LIBS, 'start.o main.o libfilter.a')]}]},
  {id: 'vfp-link-flags', page: 'vfp', files: {...base, 'main.c': hello}, bad: [`gcc ${CPU} -c start.c main.c`, `gcc -mcpu=cortex-m4 -mthumb ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/uses VFP register arguments, [^ ]+ does not/],
    fixes: [{id: 'the same CPU options when linking', warns: true, run: [`gcc ${CPU} -c start.c main.c`, link()]}]},
  {id: 'profiles', page: 'profiles', files: {...base, 'filter.c': 'int gain(int x) { return x * 2; }\n', 'main.c': 'int gain(int);\nint main(void) { return gain(1); }\n'}, bad: [`gcc ${CPU} -c start.c main.c`, 'gcc -mcpu=cortex-a9 -mthumb -Os -c filter.c', link(LIBS, 'start.o main.o filter.o')], expect: [/conflicting architecture profiles [MA]\/[MA]/],
    fixes: [{id: 'same CPU', run: [`gcc ${CPU} -c start.c main.c filter.c`, link(LIBS, 'start.o main.o filter.o')]}]},
  {id: 'wchar', page: 'wchar', files: {...base, 'text.c': '#include <wchar.h>\nwchar_t first(const wchar_t *t) { return t[0]; }\n', 'main.c': '#include <wchar.h>\nwchar_t first(const wchar_t *);\nint main(void) { return first(L"a"); }\n'}, bad: [`gcc ${CPU} -c start.c main.c`, `gcc ${CPU} -fshort-wchar -c text.c`, link(LIBS, 'start.o main.o text.o')], expect: [/uses 2-byte wchar_t yet the output is to use 4-byte wchar_t/], warning: true,
    fixes: [{id: 'same option', run: [`gcc ${CPU} -c start.c main.c text.c`, link(LIBS, 'start.o main.o text.o')]}, {id: 'silence', run: [`gcc ${CPU} -c start.c main.c`, `gcc ${CPU} -fshort-wchar -c text.c`, link('-Wl,--no-wchar-size-warning ' + LIBS, 'start.o main.o text.o')]}]},
  {id: 'enums', page: 'enums', files: {...base, 'mode.c': 'enum mode { OFF, ON };\nint next(enum mode *m) { return *m = ON; }\n', 'main.c': 'enum mode { OFF, ON };\nint next(enum mode *);\nint main(void) { enum mode m = OFF; return next(&m); }\n'}, bad: [`gcc ${CPU} -c start.c main.c`, `gcc ${CPU} -fno-short-enums -c mode.c`, link(LIBS, 'start.o main.o mode.o')], expect: [/uses (32-bit|variable-size) enums yet the output is to use (32-bit|variable-size) enums/], warning: true,
    fixes: [{id: 'same option', run: [`gcc ${CPU} -c start.c main.c mode.c`, link(LIBS, 'start.o main.o mode.o')]}, {id: 'silence', run: [`gcc ${CPU} -c start.c main.c`, `gcc ${CPU} -fno-short-enums -c mode.c`, link('-Wl,--no-enum-size-warning ' + LIBS, 'start.o main.o mode.o')]}]},
  {id: 'arm-state', page: 'no-type', silent: 'ld 2.40 and earlier: in the same region the call is still right', files: {...base, 'main.c': 'int fast(int);\nint main(void) { return fast(1); }\n', 'fast.s': '.syntax unified\n.thumb\n.text\n.global fast\nfast:\n  adds r0, r0, #1\n  bx lr\n'}, bad: [...cc(), `gcc ${CPU} -c fast.s`, link(LIBS, 'start.o main.o fast.o')], expect: [/fast/],
    fixes: [{id: '.type', files: {'fast.s': '.syntax unified\n.thumb\n.text\n.global fast\n.type fast, %function\nfast:\n  adds r0, r0, #1\n  bx lr\n'}, run: [...cc(), `gcc ${CPU} -c fast.s`, link(LIBS, 'start.o main.o fast.o')]}]},

  /* ---------- options and files ---------- */
  // CMake adds these on Windows when it has no toolchain file.
  {id: 'windows-option', page: 'unknown-option', files: {...base, 'main.c': empty}, bad: [...cc(), link(LIBS + ' -Wl,--out-implib,libfirmware.dll.a -Wl,--major-image-version,0,--minor-image-version,0')], expect: [/unrecognized option '--major-image-version'/],
    fixes: [{id: 'without them', run: [...cc(), link()]}]},
  // The same on a Mac. Older versions read the option as -s -e arch_paths_first, print a warning and link.
  {id: 'mac-option', page: 'unknown-option', either: true, files: {...base, 'main.c': empty}, bad: [...cc(), link(LIBS + ' -Wl,-search_paths_first')], expect: [/unable to disambiguate: -search_paths_first|cannot find entry symbol arch_paths_first/],
    fixes: [{id: 'without it', run: [...cc(), link()]}]},
  {id: 'new-option', page: 'unknown-option', silent: 'ld 2.39 and newer have this option', files: {...base, 'main.c': empty}, bad: [...cc(), link(LIBS + ' -Wl,--no-warn-rwx-segments')], expect: [/unrecognized option '--no-warn-rwx-segments'/],
    fixes: [{id: 'without it', run: [...cc(), link()]}]},
  // ld 2.34 stops because of the functions that appear twice and does not name the reason.
  {id: 'executable-as-input', page: 'executable-as-input', since: 35, files: {...base, 'boot.c': 'int start_boot(void) { return 1; }\nint main(void) { return start_boot(); }\n', 'main.c': 'int start_boot(void);\nint main(void) { return start_boot(); }\n'},
    bad: [`gcc ${CPU} -c start.c boot.c main.c`, `gcc ${CPU} -T link.ld -nostartfiles start.o boot.o ${LIBS} -o boot.elf`, link(LIBS, 'start.o main.o boot.elf')], expect: [/cannot use executable file 'boot\.elf' as input to a link|Using an executable file \(boot\.elf\) as input to a link is deprecated/],
    fixes: [{id: '--just-symbols', run: [`gcc ${CPU} -c start.c boot.c main.c`, `gcc ${CPU} -T link.ld -nostartfiles start.o boot.o ${LIBS} -o boot.elf`, link(LIBS + ' -Wl,--just-symbols=boot.elf')]}]},
  // Since ld 2.45 the program is linked and only the MAP file is missing.
  {id: 'no-map-folder', page: 'cannot-write', either: true, files: {...base, 'main.c': empty}, bad: [...cc(), link(LIBS + ' -Wl,-Map=build/firmware.map')], expect: [/cannot open map file build\/firmware\.map: No such file or directory/],
    fixes: [{id: 'make the folder', files: {'build/readme.txt': ''}, run: [...cc(), link(LIBS + ' -Wl,-Map=build/firmware.map')]}]},
  {id: 'no-output-folder', page: 'cannot-write', files: {...base, 'main.c': empty}, bad: [...cc(), link().replace('-o firmware.elf', '-o build/firmware.elf')], expect: [/cannot open output file build\/firmware\.elf: No such file or directory/],
    fixes: [{id: 'make the folder', files: {'build/readme.txt': ''}, run: [...cc(), link().replace('-o firmware.elf', '-o build/firmware.elf')]}]},
  // A variable that holds the name of the script is empty, or has the name of its folder.
  {id: 'folder-as-script', page: 'no-script', files: {...base, 'main.c': empty}, bad: [...cc(), link().replace('-T link.ld', '-T .')], expect: [/read in flex scanner failed|cannot open linker script file \.: Permission denied/],
    fixes: [{id: 'the name of the file', run: [...cc(), link()]}]},
  {id: 'script-twice', page: 'script-twice', files: {...base, 'main.c': empty}, bad: [...cc(), link(LIBS + ' -T link.ld')], expect: [/linker script file 'link\.ld(?: \(link\.ld\))?' appears multiple times/],
    fixes: [{id: 'once', run: [...cc(), link()]}]},
  {id: 'no-index', page: 'no-index', silent: 'ld 2.47 looks into the files itself', files: {...base, 'filter.c': 'int filter(int x) { return x + 1; }\n', 'main.c': 'int filter(int);\nint main(void) { return filter(1); }\n'}, bad: [`gcc ${CPU} -c start.c main.c filter.c`, 'ar rcS libfilter.a filter.o', link('-L. -lfilter ' + LIBS)], expect: [/libfilter\.a: error adding symbols: archive has no index; run ranlib to add one/],
    fixes: [{id: 'ranlib', run: [`gcc ${CPU} -c start.c main.c filter.c`, 'ar rcS libfilter.a filter.o', 'ranlib libfilter.a', link('-L. -lfilter ' + LIBS)]}]},
  {id: 'l-with-file-name', page: 'library-not-found', files: {...base, 'filter.c': 'int filter(int x) { return x + 1; }\n', 'main.c': 'int filter(int);\nint main(void) { return filter(1); }\n'}, bad: [`gcc ${CPU} -c start.c main.c filter.c`, 'ar rcs libfilter.a filter.o', link('-L. -llibfilter.a ' + LIBS)], expect: [/cannot find -llibfilter\.a/],
    fixes: [{id: '-lfilter', run: [`gcc ${CPU} -c start.c main.c filter.c`, 'ar rcs libfilter.a filter.o', link('-L. -lfilter ' + LIBS)]}, {id: '-l:libfilter.a', run: [`gcc ${CPU} -c start.c main.c filter.c`, 'ar rcs libfilter.a filter.o', link('-L. -l:libfilter.a ' + LIBS)]}]},
  // The compiler runs again inside the link. Its own message is above the last lines.
  {id: 'lto-compiler-error', page: 'compiler-error', files: {...base, 'main.c': 'int main(void) { __asm volatile ("move r0, #1" : : : "r0"); return 0; }\n'}, bad: [`gcc ${CPU} -flto -c start.c main.c`, link(LIBS + ' -flto')], expect: [/Error: bad instruction `move r0,#1'/, /lto-wrapper failed/],
    fixes: [{id: 'the right instruction', files: {'main.c': 'int main(void) { __asm volatile ("mov r0, #1" : : : "r0"); return 0; }\n'}, run: [`gcc ${CPU} -flto -c start.c main.c`, link(LIBS + ' -flto')]}]},

  /* ---------- names from elsewhere ---------- */
  // isdigit() of an older newlib was a macro that called this function. No toolchain of this lab has it.
  {id: 'older-newlib', page: 'library-version', files: {...base, 'text.c': 'extern const char *__locale_ctype_ptr(void);\nint is_number(int c) { return __locale_ctype_ptr()[c + 1] & 4; }\n', 'main.c': 'int is_number(int);\nint main(void) { return is_number(*(volatile int *)0x20000000); }\n'}, bad: [`gcc ${CPU} -c start.c main.c text.c`, link(LIBS, 'start.o main.o text.o')], expect: [/undefined reference to `__locale_ctype_ptr'/],
    fixes: [{id: 'compile it again', files: {'text.c': '#include <ctype.h>\nint is_number(int c) { return isdigit(c); }\n'}, run: [`gcc ${CPU} -c start.c main.c text.c`, link(LIBS, 'start.o main.o text.o')]}]},
  // One std::cout is enough: the C++ library refers to wide-character functions that the small C library lost in GCC 13.
  {id: 'wide-functions', page: 'wide-functions', silent: 'GCC 12.3 and earlier: the small C library still had these functions', files: {...basepp, 'link.ld': script({flash: '1M'}), 'main.cpp': '#include <iostream>\nint main() { std::cout << "hello\\n"; }\n'}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `getwc'/, /undefined reference to `putwc'/, /undefined reference to `ungetwc'/, /undefined reference to `swprintf'/],
    fixes: [{id: 'printf', warns: true, files: {'main.cpp': '#include <cstdio>\nint main() { std::printf("hello\\n"); }\n'}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`]}, {id: 'the standard C library', warns: true, files: {'start.c': start}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK.replace('-nostartfiles ', '')} start.o main.o --specs=nosys.specs -o firmware.elf`]}]},
  {id: 'sketch', page: 'not-linked', files: {...base, 'main.cpp': 'void setup();\nvoid loop();\nextern "C" int main(void) { setup(); for (;;) loop(); }\n'}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `setup\(\)'/, /undefined reference to `loop\(\)'/],
    fixes: [{id: 'add the sketch', warns: true, files: {'sketch.cpp': 'void setup() { }\nvoid loop() { }\n', 'start.c': start + 'void *__dso_handle;\n'}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp sketch.cpp`, `g++ ${CPU} ${LINK} start.o main.o sketch.o ${LIBS} -o firmware.elf`]}]},
  {id: 'register-name', page: 'not-linked', files: {...base, 'main.c': 'int main(void) { int value; __asm volatile ("ldr %0, =r3" : "=r" (value)); return value; }\n'}, bad: [...cc(), link()], expect: [/undefined reference to `r3'/],
    fixes: [{id: 'a register', files: {'main.c': 'int main(void) { int value; __asm volatile ("mov %0, r3" : "=r" (value)); return value; }\n'}, run: [...cc(), link()]}]},
  {id: 'template', page: 'cpp-name', files: {...basepp, 'list.h': 'template <class T, int N> struct List { T items[N]; int count; void add(T item); };\n', 'list.cpp': '#include "list.h"\ntemplate <class T, int N> void List<T, N>::add(T item) { if (count < N) items[count++] = item; }\n', 'main.cpp': '#include "list.h"\nList<char, 8> names;\nextern "C" int main(void) { names.add(1); return names.count; }\n'},
    bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp list.cpp`, `g++ ${CPU} ${LINK} start.o main.o list.o ${LIBS} -o firmware.elf`], expect: [/undefined reference to `List<char, 8>::add\(char\)'/],
    fixes: [{id: 'body in the header', files: {'list.h': 'template <class T, int N> struct List { T items[N]; int count; void add(T item); };\ntemplate <class T, int N> void List<T, N>::add(T item) { if (count < N) items[count++] = item; }\n', 'list.cpp': '#include "list.h"\n'}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp list.cpp`, `g++ ${CPU} ${LINK} start.o main.o list.o ${LIBS} -o firmware.elf`]}]},
  // -fcommon was the default before GCC 10: ld joins the two and only mentions the sizes.
  {id: 'size-changed', page: 'size-changed', files: {...base, 'old.c': 'int settings[4];\nint old(void) { return settings[0]; }\n', 'new.c': 'int settings[6] = {2};\nint new(void) { return settings[0]; }\n', 'main.c': 'int old(void), new(void);\nint main(void) { return old() + new(); }\n'}, bad: [`gcc ${CPU} -fcommon -c start.c main.c old.c new.c`, link(LIBS, 'start.o main.o old.o new.o')], expect: [/size of symbol `settings' changed from 16 in old\.o to 24 in new\.o/], warning: true,
    fixes: [{id: 'extern', files: {'old.c': 'extern int settings[6];\nint old(void) { return settings[0]; }\n'}, run: [`gcc ${CPU} -fcommon -c start.c main.c old.c new.c`, link(LIBS, 'start.o main.o old.o new.o')]}]},
  // A section with a fixed address right behind RAM data: one large array gives two messages.
  {id: 'overflow-and-overlap', page: 'region-overflow', files: {...base, 'main.c': '__attribute__((section(".shared"), used)) char shared[256] = {1};\nchar table[5000] = {1};\nint main(void) { return table[*(volatile int *)0x20000000]; }\n', 'link.ld': script({ram: '4K', regions: '  SHARED (rw) : ORIGIN = 0x20001000, LENGTH = 1K\n', after: '  .shared : { KEEP(*(.shared)) } >SHARED AT> FLASH\n'})},
    bad: [...cc(), link()], expect: [/region `RAM' overflowed by \d+ bytes/, /section \.\w+ VMA \[[0-9a-f]+,[0-9a-f]+\] overlaps section \.\w+ VMA \[[0-9a-f]+,[0-9a-f]+\]/],
    fixes: [{id: 'smaller array', files: {'main.c': '__attribute__((section(".shared"), used)) char shared[256] = {1};\nchar table[1000] = {1};\nint main(void) { return table[*(volatile int *)0x20000000]; }\n'}, run: [...cc(), link()]}]},

  /* ---------- warnings ---------- */
  // Objects from clang, Rust or Swift and some assembler files carry this mark, those of this compiler do not.
  {id: 'exec-stack', page: 'exec-stack', silent: 'ld before 2.39', files: {...base, 'fast.S': '.syntax unified\n.section .note.GNU-stack,"",%progbits\n.section .text.fast,"ax",%progbits\n.thumb_func\n.global fast\n.type fast, %function\nfast:\n  bx lr\n', 'main.c': 'int fast(int);\nint main(void) { return fast(1); }\n'}, bad: [`gcc ${CPU} -c start.c main.c fast.S`, link(LIBS, 'start.o main.o fast.o')], expect: [/missing \.note\.GNU-stack section implies executable stack/], warning: true,
    fixes: [{id: '-z noexecstack', same: true, run: [`gcc ${CPU} -c start.c main.c fast.S`, link(LIBS + ' -Wl,-z,noexecstack', 'start.o main.o fast.o')]}]},
  // Nothing but an empty main: crtbegin.o brings a writable .init_array.
  {id: 'rwx-empty', page: 'rwx', silent: 'ld before 2.39, and the ld of Debian, which is built with the warning off', files: {...base, 'link.ld': script({readonly: false}), 'main.c': empty}, bad: [...cc(), link().replace('-nostartfiles ', '')], expect: [/firmware\.elf has a LOAD segment with RWX permissions/], warning: true,
    fixes: [{id: '(READONLY)', same: true, warns: true, files: {'link.ld': script()}, run: [...cc(), link().replace('-nostartfiles ', '')]}]},
  {id: 'rwx', page: 'rwx', silent: 'ld before 2.39, and the ld of Debian, which is built with the warning off', files: {...basepp, 'link.ld': script({readonly: false}), 'main.cpp': 'extern "C" int main(void);\nstruct A { A(); int n; };\nvolatile int v;\nA::A() : n(v) { }\nA a;\nint counter = 3;\nint main(void) { return a.n + counter; }\n'}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/firmware\.elf has a LOAD segment with RWX permissions/], warning: true,
    fixes: [{id: '(READONLY)', same: true, files: {'link.ld': script()}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`]}, {id: '--no-warn-rwx-segments', since: 39, same: true, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} -Wl,--no-warn-rwx-segments start.o main.o ${LIBS} -o firmware.elf`]}]},
  {id: 'rwx-ramfunc', page: 'rwx', silent: 'ld before 2.39, and the ld of Debian, which is built with the warning off', files: {...base, 'main.c': 'int counter = 3;\n__attribute__((section(".RamFunc"), noinline)) int fast(int x) { return x + counter; }\nint main(void) { return fast(1); }\n', 'link.ld': script().replace('*(.data .data.*)', '*(.data .data.*) *(.RamFunc*)')}, bad: [...cc(), link()], expect: [/firmware\.elf has a LOAD segment with RWX permissions/], warning: true,
    fixes: [{id: 'a section of its own', files: {'link.ld': script({after: '  .ramfunc : { *(.RamFunc*) } >RAM AT> FLASH\n'})}, run: [...cc(), link()]}, {id: '--no-warn-rwx-segments', since: 39, same: true, run: [...cc(), link('-Wl,--no-warn-rwx-segments ' + LIBS)]}]},
  // A variable in a Flash section: the program would try to write to Flash. Here the warning points at a mistake.
  {id: 'rwx-variable', page: 'rwx', silent: 'ld before 2.39, and the ld of Debian, which is built with the warning off', files: {...base, 'main.c': '__attribute__((section(".serial"), used)) unsigned serial = 1;\nint main(void) { return serial; }\n', 'link.ld': script({before: '  .serial : { KEEP(*(.serial)) } >FLASH\n'})}, bad: [...cc(), link()], expect: [/firmware\.elf has a LOAD segment with RWX permissions/], warning: true,
    fixes: [{id: 'const', files: {'main.c': '__attribute__((section(".serial"), used)) const unsigned serial = 1;\nint main(void) { return serial; }\n'}, run: [...cc(), link()]}]},
  {id: 'rwx-one-region', page: 'rwx', silent: 'ld before 2.39, and the ld of Debian, which is built with the warning off', files: {...base, 'main.c': 'int counter = 3;\nint main(void) { return counter; }\n', 'link.ld': script().replace(/>FLASH/g, '>RAM').replace('>RAM AT> FLASH', '>RAM')}, bad: [...cc(), link()], expect: [/firmware\.elf has a LOAD segment with RWX permissions/], warning: true,
    fixes: [{id: '--no-warn-rwx-segments', since: 39, same: true, run: [...cc(), link('-Wl,--no-warn-rwx-segments ' + LIBS)]}]},
  {id: 'orphan', page: 'orphan', files: {...base, 'main.c': '__attribute__((section(".config"), used)) const int config[2] = {1, 2};\nint main(void) { return config[*(volatile int *)0x20000000]; }\n'}, bad: [...cc(), link('-Wl,--orphan-handling=warn ' + LIBS)], expect: [/orphan section `\.config' from `main\.o' being placed in section `\.config'/], warning: true,
    fixes: [{id: 'place it', warns: true, files: {'link.ld': script({before: '  .config : { KEEP(*(.config)) } >FLASH\n'})}, run: [...cc(), link('-Wl,--orphan-handling=warn ' + LIBS)]}]},
  {id: 'discarded', page: 'discarded', files: {...basepp, 'main.cpp': 'extern "C" int main(void);\nint f(int x) { if (x == 9) throw 1; return x; }\nint main(void) { try { return f(*(volatile int *)0x20000000); } catch (int e) { return e; } }\n', 'link.ld': script({after: '  /DISCARD/ : { *(.ARM.extab*) }\n'}).replace('  .ARM.extab : { *(.ARM.extab* .gnu.linkonce.armextab.*) } >FLASH\n', '')}, bad: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`], expect: [/defined in discarded section/],
    fixes: [{id: 'keep it', warns: true, files: {'link.ld': script()}, run: [`gcc ${CPU} -c start.c`, `g++ ${CPU} -c main.cpp`, `g++ ${CPU} ${LINK} start.o main.o ${LIBS} -o firmware.elf`]}]},
  {id: 'section-type-conflict', page: 'section-type-conflict', files: {...base, 'main.c': '__attribute__((section(".ext_ram"))) const int table[2] = {1, 2};\n__attribute__((section(".ext_ram"))) int buffer[2] = {1, 2};\nint main(void) { return table[0] + buffer[0]; }\n'}, bad: [`gcc ${CPU} -c main.c`], expect: [/section type conflict/],
    fixes: [{id: 'two sections', files: {'main.c': '__attribute__((section(".ext_rodata"))) const int table[2] = {1, 2};\n__attribute__((section(".ext_ram"))) int buffer[2] = {1, 2};\nint main(void) { return table[0] + buffer[0]; }\n'}, run: [`gcc ${CPU} -c main.c`]}]},
];
