#include <stdint.h>

extern uint8_t __data_load[], __data_start[], __data_end[];
extern uint8_t __bss_start[], __bss_end[], __ccm_start[], __ccm_end[], __stack_top[];
#if WRITABLE_TABLE
extern uint16_t lookup_table[4096];
#else
extern const uint16_t lookup_table[4096];
#endif

static volatile uint32_t adc_code = 2047;
static volatile uint32_t millivolts;
void Reset_Handler(void);

/* Reset-only vector fragment for static analysis; no peripheral setup. */
__attribute__((used, section(".vectors")))
const uintptr_t vectors[] = {(uintptr_t)__stack_top, (uintptr_t)Reset_Handler};

static void clear(uint8_t *p, uint8_t *end) {
    while ((uintptr_t)p < (uintptr_t)end) *p++ = 0;
}

void Reset_Handler(void) {
    const uint8_t *image = __data_load;
    for (uint8_t *p = __data_start; (uintptr_t)p < (uintptr_t)__data_end; ++p)
        *p = *image++;
    clear(__bss_start, __bss_end);
    /* Both probes specify all-zero CCM initial contents. Clear it explicitly. */
    clear(__ccm_start, __ccm_end);
    for (;;) millivolts = lookup_table[adc_code & 4095u];
}
