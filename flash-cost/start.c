#include <stdint.h>
extern uint32_t _estack;
extern int main(void);
#define UART_DATA (*(volatile uint32_t *)0x40013828u)
void Reset_Handler(void) { main(); for (;;) { } }
__attribute__((section(".isr_vector"), used))
const void *const vectors[2] = {&_estack, (const void *)Reset_Handler};
int _write(int file, char *text, int length)
{
    (void)file;
    for (int i = 0; i < length; ++i) UART_DATA = (uint8_t)text[i];
    return length;
}
