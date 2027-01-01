// Startup for QEMU's mps2-an386 board (Cortex-M4F). It fills the free RAM with a pattern, runs one line of C or C++
// and reports how far the stack reached, how much heap was taken and how many characters arrived at _write.
#include <stddef.h>
#include <stdint.h>

extern uint32_t _sidata[], _sdata[], _edata[], _sbss[], _ebss[], _estack[];
extern char end[];
void __libc_init_array(void);
void line(void);

#define UART(offset) (*(volatile uint32_t *)(0x40004000u + (offset)))
static void put(char c) { while (UART(4) & 1) { } UART(0) = (unsigned char)c; }
static void text(const char *s) { while (*s) put(*s++); }
static void number(uint32_t n) { char t[11], *p = t + 10; *p = 0; do { *--p = (char)('0' + n % 10); n /= 10; } while (n); text(p); }

static char *top = end, *highest = end;
void *_sbrk(ptrdiff_t size) { char *old = top; top += size; if (top > highest) highest = top; return old; }
static uint32_t written;
int _write(int file, char *s, int length) { (void)file; (void)s; written += (uint32_t)length; return length; }

// Semihosting SYS_EXIT stops the emulator.
__attribute__((noreturn)) static void stop(void) { __asm volatile ("mov r0, #0x18\n ldr r1, =0x20026\n bkpt 0xab\n" : : : "r0", "r1"); for (;;) { } }
void Fault_Handler(void) { text("fault\n"); stop(); }
// abort() and exit() end here.
void _exit(int status) { text("ended with _exit("); number((uint32_t)status); text(")\n"); stop(); }

__attribute__((noinline)) static void measure(void) {
  uint32_t *low = (uint32_t *)(((uintptr_t)end + 0x10000u) & ~(uintptr_t)3), *sp, *p;
  __asm volatile ("mov %0, sp" : "=r" (sp));
  for (p = low; p < sp; p++) *p = 0xa5c3e196u; // no function call between here and line()
  line();
  for (p = low; p < sp && *p == 0xa5c3e196u; p++) { }
  text("stack "); number((uint32_t)((char *)sp - (char *)p)); text(" heap "); number((uint32_t)(highest - end)); text(" written "); number(written); text("\n");
}
void Reset_Handler(void) {
  uint32_t *from = _sidata, *to;
  for (to = _sdata; to < _edata; ) *to++ = *from++;
  for (to = _sbss; to < _ebss; ) *to++ = 0;
  *(volatile uint32_t *)0xe000ed88u |= 0xf00000u; // floating-point unit on
  __asm volatile ("dsb\n isb");
  UART(16) = 16; UART(8) = 1;
  __libc_init_array();
  measure();
  stop();
}
__attribute__((section(".isr_vector"), used)) const void *const vectors[] = {_estack, (const void *)Reset_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler, (const void *)Fault_Handler};
