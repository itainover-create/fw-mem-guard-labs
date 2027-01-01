/* Fix 1: the copy belongs to FLASH, so the linker counts it and stops when it does not fit. */
MEMORY
{
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 4K
  RAM   (rwx) : ORIGIN = 0x20000000, LENGTH = 8K
}
ENTRY(Reset_Handler)
__StackTop = ORIGIN(RAM) + LENGTH(RAM);
SECTIONS
{
  .text : { KEEP(*(.vectors)) *(.text*) *(.rodata*) } > FLASH
  .data : { __data_start__ = .; *(.data*) . = ALIGN(4); __data_end__ = .; } > RAM AT> FLASH
  __etext = LOADADDR(.data);
  .bss (NOLOAD) : { . = ALIGN(4); *(.bss*) *(COMMON) } > RAM
}
