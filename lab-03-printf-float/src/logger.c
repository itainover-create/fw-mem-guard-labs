#include <stdio.h>
#include <stdint.h>

/* ADC driver contract: temperature in signed tenths of one degree. */
static volatile int16_t samples[] = {235, -5, 0, -123, 32767, -32768};
void log_temperatures(void) {
    for (unsigned i = 0; i < sizeof(samples)/sizeof(samples[0]); ++i) {
        int value = samples[i];
#if FORMAT == 0
        printf("%d tenths\n", value);
#elif FORMAT == 1
        printf("%.1f C\n", (double)value / 10.0);
#else
        /* Widen to int before negation, including at the int16 minimum. */
        unsigned magnitude = value < 0 ? (unsigned)(-value) : (unsigned)value;
        printf("%s%u.%u C\n", value < 0 ? "-" : "", magnitude / 10u, magnitude % 10u);
#endif
    }
    fflush(stdout);
}
