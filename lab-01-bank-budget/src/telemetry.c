#include <stdint.h>

enum { CHANNELS = 24, HISTORY = 512, BINS = 256 };
#define PLACE(name) __attribute__((section(name)))

static uint32_t histogram[CHANNELS][BINS] PLACE(".fast.histogram");
static int16_t history[CHANNELS][HISTORY] PLACE(".fast.history");
static uint32_t completed_frames PLACE(".fast.frames");
static volatile uint32_t latest_checksum PLACE(".fast.checksum");
static volatile uint32_t event_count;
static volatile uint32_t input_seed = 12345;
#include "crc_table.h"

#if CAPTURE
/* The recorder exports 128 complete frames on a slow diagnostic path. */
static volatile int16_t capture_window[128][CHANNELS] PLACE(CAPTURE_SECTION);
#endif

/* Four lookup tables let the recorder fold two signed samples per checksum step. */
static uint32_t checksum_pair(uint32_t crc, int16_t a, int16_t b) {
    uint32_t word = crc ^ (uint16_t)a ^ ((uint32_t)(uint16_t)b << 16);
    return crc_table[3][word & 255] ^ crc_table[2][(word >> 8) & 255]
         ^ crc_table[1][(word >> 16) & 255] ^ crc_table[0][word >> 24];
}

/* Fixed 127-tap triangular FIR, unity DC gain (weights sum to 4096).
   A straight-line DSP kernel trades Flash for predictable inner-loop control flow.
   With 16-bit input the largest absolute accumulator value is 32768 * 4096. */
__attribute__((noinline))
static int16_t smooth_sample(const int16_t *channel, unsigned newest) {
    int32_t sum = 0;
    #pragma GCC unroll 127
    for (unsigned tap = 0; tap < 127; ++tap) {
        int32_t weight = tap < 64 ? (int32_t)tap + 1 : 127 - (int32_t)tap;
        sum += weight * channel[(newest - tap) & (HISTORY - 1)];
    }
    return (int16_t)(sum / 4096);
}

void process_samples(void) {
    uint32_t state = input_seed;
    for (;;) {
        uint32_t frame = completed_frames++;
        uint32_t index = frame & (HISTORY - 1);
        uint32_t crc = ~0u;
        for (unsigned ch = 0; ch < CHANNELS; ++ch) {
            state = state * 1664525u + 1013904223u;
            int16_t sample = (int16_t)(state >> 16);
            history[ch][index] = sample;
            int16_t filtered = smooth_sample(history[ch], index);
            unsigned bin = ((uint16_t)sample ^ 0x8000u) >> 8;
            if (++histogram[ch][bin] == 32) ++event_count;
            crc = checksum_pair(crc, filtered, sample);
#if CAPTURE
            capture_window[frame & 127][ch] = sample;
#endif
        }
        latest_checksum = ~crc;
    }
}
