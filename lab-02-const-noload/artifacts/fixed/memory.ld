ENTRY(Reset_Handler)
MEMORY {
    FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 1M
    SRAM (rw) : ORIGIN = 0x20000000, LENGTH = 128K
    CCM (rw) : ORIGIN = 0x10000000, LENGTH = 64K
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
    .ccm_image : {
        __ccm_start = .; KEEP(*(.ccm.input)) __ccm_end = .;
    } > CCM AT> FLASH
    __stack_top = ORIGIN(SRAM) + LENGTH(SRAM);
    /DISCARD/ : { *(.comment) *(.note*) *(.ARM.exidx*) *(.ARM.extab*) }
}
