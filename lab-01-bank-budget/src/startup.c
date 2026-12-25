#include <stdint.h>

extern uint8_t __data_start[], __data_end[], __data_load[];
extern uint8_t __bss_start[], __bss_end[], __work_start[], __work_end[];
extern uint8_t __tail_start[], __tail_end[], __stack_top[];
extern void process_samples(void);
void Reset_Handler(void);

/* Minimal synthetic reset image for ELF analysis; no interrupt table for a board. */
__attribute__((section(".vectors"), used))
const uintptr_t reset_vectors[] = {(uintptr_t)__stack_top, (uintptr_t)Reset_Handler};

static void clear(uint8_t *start, uint8_t *end) {
    while ((uintptr_t)start < (uintptr_t)end) *start++ = 0;
}

void Reset_Handler(void) {
    const uint8_t *load = __data_load;
    for (uint8_t *p = __data_start; (uintptr_t)p < (uintptr_t)__data_end; ++p) *p = *load++;
    clear(__bss_start, __bss_end);
    clear(__work_start, __work_end);
    clear(__tail_start, __tail_end);
    process_samples();
    for (;;) {}
}
