/* Original teaching layout, STM32F407VGT6. Preprocess only the CCM output rule. */
ENTRY(Reset_Handler)
MEMORY {
    FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 1M
    SRAM (rw)  : ORIGIN = 0x20000000, LENGTH = 128K
    CCM (rw)   : ORIGIN = 0x10000000, LENGTH = 64K
}
SECTIONS {
    .vectors : { KEEP(*(.vectors)) } > FLASH
    .text : { *(.text*) . = ALIGN(4); } > FLASH
    .rodata : { KEEP(*(.rodata.lookup_table)) *(.rodata*) } > FLASH
    .data : {
        __data_start = .; KEEP(*(.data.lookup_table)) *(.data*) __data_end = .;
    } > SRAM AT> FLASH
    __data_load = LOADADDR(.data);
    .bss (NOLOAD) : {
        __bss_start = .; *(.bss*) *(COMMON) __bss_end = .;
    } > SRAM
#if ZERO_NOLOAD
    .ccm_zero (NOLOAD) : {
        __ccm_start = .; KEEP(*(.ccm.input)) __ccm_end = .;
    } > CCM
#else
    .ccm_image : {
        __ccm_start = .; KEEP(*(.ccm.input)) __ccm_end = .;
    } > CCM AT> FLASH
#endif
    __stack_top = ORIGIN(SRAM) + LENGTH(SRAM);
    /DISCARD/ : { *(.comment) *(.note*) *(.ARM.exidx*) *(.ARM.extab*) }
}
