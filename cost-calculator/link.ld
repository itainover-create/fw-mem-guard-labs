/* measure.mjs puts the addresses of the board in. */
ENTRY(Reset_Handler)
MEMORY
{
  FLASH (rx)  : ORIGIN = @FLASH@, LENGTH = 2M
  RAM   (xrw) : ORIGIN = @RAM@, LENGTH = 2M
}
_estack = ORIGIN(RAM) + LENGTH(RAM);
SECTIONS
{
  .isr_vector : { KEEP(*(.isr_vector)) } >FLASH
  .lines : { __lines_start = .; KEEP(*(.lines)) __lines_end = .; } >FLASH
  .text : { *(.text .text.*) KEEP(*(.init)) KEEP(*(.fini)) *(.eh_frame) } >FLASH
  .rodata : { *(.rodata .rodata.*) . = ALIGN(4); } >FLASH
  .ARM.extab : { *(.ARM.extab* .gnu.linkonce.armextab.*) } >FLASH
  .ARM.exidx : { __exidx_start = .; *(.ARM.exidx*) __exidx_end = .; } >FLASH
  .init_array (READONLY) : { __preinit_array_start = .; KEEP(*(.preinit_array*)) __preinit_array_end = .; __init_array_start = .; KEEP(*(SORT(.init_array.*))) KEEP(*(.init_array)) __init_array_end = .; __fini_array_start = .; KEEP(*(.fini_array*)) __fini_array_end = .; } >FLASH
  _sidata = LOADADDR(.data);
  .data : { . = ALIGN(4); _sdata = .; *(.data .data.*) . = ALIGN(4); _edata = .; } >RAM AT> FLASH
  .bss : { . = ALIGN(4); _sbss = .; __bss_start__ = .; *(.bss .bss.* COMMON) . = ALIGN(4); _ebss = .; __bss_end__ = .; } >RAM
  . = ALIGN(8);
  PROVIDE(end = .);
  PROVIDE(_end = .);
}
