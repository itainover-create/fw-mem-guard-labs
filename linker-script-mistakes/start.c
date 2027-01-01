// Startup code for QEMU's mps2-an386 board (Cortex-M4F). It does what the startup files of chip vendors do:
// copy .data, clear .bss, run the constructors and call main. The output goes to the first UART.
#include <errno.h>
#include <stddef.h>
#include <stdint.h>

extern uint32_t _sidata[], _sdata[], _edata[], _sbss[], _ebss[], _estack[], _Min_Stack_Size[];
extern char _end[];
extern void (*const __preinit_array_start[])(void), (*const __preinit_array_end[])(void);
extern void (*const __init_array_start[])(void), (*const __init_array_end[])(void);
int main(void);

#define UART(offset) (*(volatile uint32_t *)(0x40004000u + (offset)))
static void put(char c) { while (UART(4) & 1) { } UART(0) = (unsigned char)c; }
void say(const char *s) { while (*s) put(*s++); }
void number(int32_t v) {
  char t[12], *p = t + 11; uint32_t n = v < 0 ? 0u - (uint32_t)v : (uint32_t)v;
  *p = 0; do { *--p = (char)('0' + n % 10); n /= 10; } while (n); if (v < 0) *--p = '-'; say(p);
}

// As in the sysmem.c of STM32CubeIDE: the heap starts at _end and may grow up to the reserve of the stack.
void *_sbrk(ptrdiff_t size) {
  static char *top; if (!top) top = _end;
  if (top + size > (char *)((uintptr_t)_estack - (uintptr_t)_Min_Stack_Size)) { errno = ENOMEM; return (void *)-1; }
  char *old = top; top += size; return old;
}
int _write(int file, const char *s, int length) { (void)file; for (int i = 0; i < length; i++) put(s[i]); return length; }
int _close(int f) { (void)f; return -1; } int _fstat(int f, void *s) { (void)f; (void)s; return 0; } int _isatty(int f) { (void)f; return 1; }
int _lseek(int f, int o, int w) { (void)f; (void)o; (void)w; return 0; } int _read(int f, char *s, int n) { (void)f; (void)s; (void)n; return 0; }
int _kill(int p, int s) { (void)p; (void)s; return -1; } int _getpid(void) { return 1; }

// Semihosting SYS_EXIT stops the emulator.
__attribute__((noreturn)) void stop(void) { __asm volatile ("mov r0, #0x18\n ldr r1, =0x20026\n bkpt 0xab\n" : : : "r0", "r1"); for (;;) { } }
__attribute__((noreturn)) void _exit(int status) { (void)status; stop(); }
void Fault_Handler(void) { say("\nfault\n"); stop(); }

void Reset_Handler(void) {
  // volatile keeps the compiler from calling memcpy and memset here. Vendor startup files are assembler and do not use the stack for this either.
  volatile uint32_t *from = _sidata, *to;
  for (to = _sdata; to < _edata; ) *to++ = *from++;
  for (to = _sbss; to < _ebss; ) *to++ = 0;
  *(volatile uint32_t *)0xe000ed88u |= 0xf00000u; // floating-point unit on
  __asm volatile ("dsb\n isb");
  UART(16) = 16; UART(8) = 1;
  for (void (*const *f)(void) = __preinit_array_start; f < __preinit_array_end; f++) (*f)();
  for (void (*const *f)(void) = __init_array_start; f < __init_array_end; f++) (*f)();
  main();
  stop();
}
__attribute__((section(".isr_vector"), used))
const void *const vectors[] = {_estack, (const void *)Reset_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler};
