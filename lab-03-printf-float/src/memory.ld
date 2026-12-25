ENTRY(Reset_Handler)
MEMORY {
    FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 1M
    SRAM (rw)  : ORIGIN = 0x20000000, LENGTH = 128K
    CCM (rw)   : ORIGIN = 0x10000000, LENGTH = 64K
}
SECTIONS {
    .vectors : { KEEP(*(.vectors)) } > FLASH
    .text : { *(.text .text.*) *(.rodata .rodata.*) . = ALIGN(8); } > FLASH
    .data : { __data_start = .; *(.data .data.*) __data_end = .; } > SRAM AT> FLASH
    __data_load = LOADADDR(.data);
    .bss (NOLOAD) : { __bss_start = .; *(.bss .bss.*) *(COMMON) __bss_end = .; } > SRAM
    __heap_start = ALIGN(__bss_end, 8);
    __stack_top = ORIGIN(SRAM) + LENGTH(SRAM);
    __heap_limit = __stack_top - 8K;
    ASSERT(LOADADDR(.data) + SIZEOF(.data) <= ORIGIN(FLASH) + 64K, "logger Flash slot filled")
    ASSERT(__bss_end <= ORIGIN(SRAM) + 12K, "logger static SRAM share exceeded")
    /DISCARD/ : { *(.comment) *(.note*) *(.debug*) *(.ARM.exidx*) *(.ARM.extab*) }
}
