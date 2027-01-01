/* 1,024 bytes of initialized data and, unless FITS is defined, more constants than a 4 KB Flash can hold next to it. */
#include <stdint.h>
extern uint32_t __etext, __data_start__, __data_end__, __StackTop;
volatile uint32_t sink;
uint32_t table[256] = {1, 2, 3};
#ifdef FITS
const uint8_t constants[2600] = {7};
#else
const uint8_t constants[3600] = {7};
#endif

int main(void)
{
    for (unsigned i = 0;; i++) sink += table[i % 256] + constants[i % 2048];
}

void Reset_Handler(void)
{
    for (uint32_t *from = &__etext, *to = &__data_start__; to < &__data_end__;) *to++ = *from++;
    main();
}

__attribute__((section(".vectors"), used)) void *const vectors[] = {&__StackTop, Reset_Handler};
