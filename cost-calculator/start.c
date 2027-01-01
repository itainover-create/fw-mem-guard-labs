// The program around the lines: startup, the functions that the C library expects, and the measuring.
// It is the same in every program, so it is part of no cost.
#include <stddef.h>
#include <stdint.h>
#include <sys/stat.h>
#include <time.h>

// What the lines work with.
volatile int v = 1234, w = 7;
volatile float x = 3.14f, y = 1.5f;
char text[32] = "1234";
int items[4] = {4, 3, 2, 1};
struct tm now = {.tm_hour = 12, .tm_mday = 1, .tm_year = 127};
time_t seconds = 1798761600;

extern uint32_t _sidata[], _sdata[], _edata[], _sbss[], _ebss[], _estack[];
extern void (*const __lines_start[])(void), (*const __lines_end[])(void);
extern char end[];
void __libc_init_array(void);

/* ---------- output: semihosting, so that no board needs a driver ---------- */
static void semihosting(uint32_t call, const void *value) {
  register uint32_t r0 __asm("r0") = call;
  register const void *r1 __asm("r1") = value;
  __asm volatile ("bkpt 0xab" : "+r" (r0) : "r" (r1) : "r2", "r3", "memory");
}
static void say(const char *s) { semihosting(4, s); }
static void number(uint32_t n) { char t[10]; for (int i = 7; i >= 0; i--, n >>= 4) t[i] = "0123456789abcdef"[n & 15]; t[8] = ' '; t[9] = 0; say(t); }
__attribute__((noreturn)) static void stop(void) { semihosting(0x18, (const void *)0x20026); for (;;) { } }
void Fault_Handler(void) { say("fault\n"); stop(); }

/* ---------- what the C library expects ---------- */
static char *top = end;
void *_sbrk(ptrdiff_t size) { char *old = top; top += size; return old; }
int _write(int file, const char *s, int length) { (void)file; (void)s; return length; }
int _read(int file, char *s, int length) { (void)file; (void)s; (void)length; return 0; }
int _close(int file) { (void)file; return -1; }
int _lseek(int file, int offset, int from) { (void)file; (void)offset; (void)from; return 0; }
int _isatty(int file) { (void)file; return 1; }
int _fstat(int file, struct stat *s) { (void)file; s->st_mode = S_IFCHR; return 0; }
int _getpid(void) { return 1; }
int _kill(int id, int signal) { (void)id; (void)signal; return -1; }
// abort() and exit() end here.
void _exit(int status) { say("ended "); number((uint32_t)status); say("\n"); stop(); }

/* ---------- a list of all blocks on the heap: -Wl,--wrap leads the calls here ---------- */
// The return addresses are kept in a table and not on the stack, so that malloc() finds the same stack as without this list.
static struct { uint32_t block, size, caller; } blocks[200];
static struct { uint32_t back, size; } calls[16];
static uint32_t used, level, outer;
__attribute__((used)) void enter(uint32_t back, uint32_t size) { if (!level) outer = back; calls[level].back = back; calls[level++].size = size; }
__attribute__((used)) uint32_t leave(void) { return calls[--level].back; }
__attribute__((used)) uint32_t got(uint32_t block) { if (used < 200) { blocks[used].block = block; blocks[used].size = calls[level - 1].size; blocks[used++].caller = outer; } return leave(); }
__attribute__((used)) void gone(uint32_t block) { if (block && used < 200) { blocks[used].block = block; blocks[used++].size = 0xffffffffu; } }
#define WRAP(name, size, after) __attribute__((naked)) void __wrap_##name(void) { __asm volatile ("push {r0-r2, lr}\n mov r1, " size "\n mov r0, lr\n bl enter\n pop {r0-r3}\n bl __real_" #name "\n push {r0, r1}\n bl " after "\n mov r3, r0\n pop {r0, r1}\n bx r3"); }
WRAP(malloc, "r0", "leave")
WRAP(_calloc_r, "r1", "leave")
WRAP(_malloc_r, "r1", "got")
__attribute__((naked)) void __wrap__free_r(void) { __asm volatile ("push {r0-r2, lr}\n mov r0, r1\n bl gone\n pop {r0-r2}\n pop {r3}\n mov lr, r3\n ldr r3, =__real__free_r\n bx r3\n .ltorg"); }

/* ---------- start ---------- */
static void run_lines(void) { for (void (*const *line)(void) = __lines_start; line < __lines_end; line++) (*line)(); }
// The stack is filled with a pattern. What is gone afterwards was in use.
__attribute__((noinline)) static uint32_t depth(void (*f)(void)) {
  uint32_t *low = (uint32_t *)(((uintptr_t)end + 0x40000u) & ~(uintptr_t)3), *sp, *p;
  __asm volatile ("mov %0, sp" : "=r" (sp));
  for (p = low; p < sp; p++) *(volatile uint32_t *)p = 0xa5c3e196u;
  f();
  for (p = low; p < sp && *p == 0xa5c3e196u; p++) { }
  return (uint32_t)((char *)sp - (char *)p);
}
__attribute__((noinline)) static void measure(void) {
  uint32_t before = depth(__libc_init_array), stack = depth(run_lines);
  say("stack "); number(before); number(stack); number((uint32_t)(top - end));
  say("\n");
  for (uint32_t i = 0; i < used; i++) { say("block "); number(blocks[i].block); number(blocks[i].size); number(blocks[i].caller); say("\n"); }
  say("done\n");
}
void Reset_Handler(void) {
  volatile uint32_t *to; const volatile uint32_t *from = _sidata;
  for (to = _sdata; to < _edata; ) *to++ = *from++;
  for (to = _sbss; to < _ebss; ) *to++ = 0;
  *(volatile uint32_t *)0xe000ed88u |= 0xf00000u; // floating-point unit on, where there is one
  __asm volatile ("dsb\n isb");
  measure();
  stop();
}
__attribute__((section(".isr_vector"), used)) const void *const vectors[] = {_estack, (const void *)Reset_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler,
  (const void *)_exit}; // only to have it in every program
