/* Plenty of room, so that every case links. Only the difference between two builds matters. */
ENTRY(Reset_Handler)
MEMORY
{
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 1M
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 128K
}
_estack = ORIGIN(RAM) + LENGTH(RAM);
SECTIONS
{
  .isr_vector : { KEEP(*(.isr_vector)) } >FLASH
  .text : { *(.text .text.*) KEEP(*(.init)) KEEP(*(.fini)) *(.eh_frame) } >FLASH
  .rodata : { *(.rodata .rodata.*) } >FLASH
  .ARM.extab : { *(.ARM.extab*) } >FLASH
  .ARM.exidx : { __exidx_start = .; *(.ARM.exidx*) __exidx_end = .; } >FLASH
  .init_array : { KEEP(*(SORT(.init_array.*))) KEEP(*(.init_array)) } >FLASH
  .data : { *(.data .data.*) } >RAM AT> FLASH
  .bss : { __bss_start__ = .; *(.bss .bss.* COMMON) __bss_end__ = .; } >RAM
  ._user_heap_stack : { . = ALIGN(8); end = .; . = . + 0x200; . = . + 0x400; } >RAM
}
