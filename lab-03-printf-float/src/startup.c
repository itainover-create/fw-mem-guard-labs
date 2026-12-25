#include <stdint.h>
extern uint8_t __data_load[], __data_start[], __data_end[], __bss_start[], __bss_end[], __stack_top[];
extern void log_temperatures(void);
void Reset_Handler(void);
__attribute__((used,section(".vectors")))
const uintptr_t reset_vector[] = {(uintptr_t)__stack_top, (uintptr_t)Reset_Handler};
__attribute__((noinline,noreturn)) void lab_done(void) { for (;;) __asm__ volatile("nop"); }
void Reset_Handler(void) {
    uint8_t *src = __data_load;
    for (uint8_t *p=__data_start; (uintptr_t)p<(uintptr_t)__data_end; ++p) *p=*src++;
    for (uint8_t *p=__bss_start; (uintptr_t)p<(uintptr_t)__bss_end; ++p) *p=0;
    log_temperatures();
    lab_done();
}
