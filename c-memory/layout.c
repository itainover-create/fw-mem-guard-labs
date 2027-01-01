#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

struct Reading {
    uint8_t  channel;
    uint32_t ticks;
    uint16_t value;
};

struct CompactReading {
    uint32_t ticks;
    uint16_t value;
    uint8_t  channel;
};

#define REPORT(T) do {                                                    \
    printf("%-22s %7zu %5zu %5zu %6zu %5zu %7zu\n", #T,                  \
           offsetof(T, channel), offsetof(T, ticks), offsetof(T, value),  \
           _Alignof(T), sizeof(T), sizeof(T[1024]));                     \
} while (0)

int main(void) {
    puts("type                   channel ticks value  align  size    1024");
    REPORT(struct Reading);
    REPORT(struct CompactReading);
    return 0;
}
