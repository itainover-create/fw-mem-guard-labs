/* STM32F407VGT6. Original static-analysis teaching layout. */
ENTRY(Reset_Handler)
MEMORY {
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 1M
  CCM   (rw)  : ORIGIN = 0x10000000, LENGTH = 64K
  SRAM  (rwx) : ORIGIN = 0x20000000, LENGTH = 128K
}
SECTIONS {
  .vectors : { KEEP(*(.vectors)) } > FLASH
  .text : { *(.text*) *(.rodata*) } > FLASH
  .data : {
    __data_start = .; *(.data*) __data_end = .;
  } > SRAM AT> FLASH
  __data_load = LOADADDR(.data);
  .bss (NOLOAD) : {
    __bss_start = .; *(.bss*) *(COMMON) *(.slow.capture) __bss_end = .;
  } > SRAM
  .ccm_work (NOLOAD) : {
    __work_start = .; *(.fast.histogram) *(.fast.history) *(.fast.frames)
    *(.fast.capture) __work_end = .;
  } > CCM
  .ccm_tail ALIGN(ADDR(.ccm_work) + SIZEOF(.ccm_work), tail_alignment) (NOLOAD) : {
    __tail_start = .; *(.fast.checksum) __tail_end = .;
  } > CCM
  __stack_top = ORIGIN(SRAM) + LENGTH(SRAM);
  ASSERT(__bss_end <= __stack_top - 4096, "leave at least 4 KiB SRAM for stack")
  /DISCARD/ : { *(.comment) *(.note*) }
}
