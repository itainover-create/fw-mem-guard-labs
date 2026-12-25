#include <stdint.h>

/* With -fdata-sections, the compiler chooses .rodata or .data from this qualifier. */
#if WRITABLE_TABLE
#define TABLE_QUALIFIER
#else
#define TABLE_QUALIFIER const
#endif
TABLE_QUALIFIER uint16_t lookup_table[4096] = {
#include "adc_mv.inc"
};

#if ZERO_BUFFER
/* A custom initialized input section. The linker chooses whether to store its bytes. */
__attribute__((section(".ccm.input"), aligned(4), used))
uint8_t ccm_history[4096] = {0};
#endif
