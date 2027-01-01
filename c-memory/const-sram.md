# Removing const added 8 KiB of SRAM. Why did GNU size stay flat?

One firmware image uses 8 bytes of SRAM. The next uses 8,200. Both report **8,320 bytes** in the Berkeley-format `dec` column of GNU `size`. Where did the extra RAM come from?

## One change

The STM32F407 example has a table of 4,096 ADC values. The contents stay the same. Compare these two declarations, each in its own build.

```c
/* Before */
const uint16_t lookup_table[4096] = {
#include "adc_mv.inc"
};

/* After */
uint16_t lookup_table[4096] = {
#include "adc_mv.inc"
};
```

In the [source](../lab-02-const-noload/src/table.c), `WRITABLE_TABLE` selects the declaration. Each entry still occupies two bytes. Predict which column in the size report will grow.

## Run the experiment locally

[Download the complete labs archive](https://github.com/itainover-create/fw-mem-guard-labs/archive/refs/heads/main.zip), extract it and open a terminal in its top directory. Run the following command with Python 3.8 or newer. On Windows you can use `py -3` in place of `python3`.

```sh
python3 -I c-memory/inspect.py
```

Read the first table. The script verifies file checksums and reads the load segments of the prebuilt ELF files. It does not run or flash the firmware. You need no board, extension, Arm compiler or Python packages.

| Build | Flash | SRAM | SRAM change |
|---|---:|---:|---:|
| Read-only table | 8,316 B | 8 B | 0 B |
| Writable table | 8,316 B | 8,200 B | +8,192 B |
| Read-only again | 8,316 B | 8 B | 0 B |

## Follow the same symbol

If you have GNU Arm Binutils and a shell with grep, inspect the same files from the top directory.

```sh
cd lab-02-const-noload/artifacts
arm-none-eabi-size baseline/firmware.elf regression/firmware.elf
arm-none-eabi-nm -S baseline/firmware.elf | grep lookup_table
arm-none-eabi-nm -S regression/firmware.elf | grep lookup_table
```

| Build | text | data | bss | dec | Table address |
|---|---:|---:|---:|---:|---|
| Baseline | 8,312 | 4 | 4 | 8,320 | 0x08000078 |
| Regression | 120 | 8,196 | 4 | 8,320 | 0x20000000 |

In this build the linker puts the read-only table in Flash. When the table becomes writable, its run address moves into SRAM. Its initial values still need 8,192 bytes in Flash. The [startup routine](../lab-02-const-noload/src/startup.c) copies them into SRAM after reset.

The `text` column drops by 8,192 and `data` grows by 8,192. Their sum hides the move. For these particular images, `data + bss` gives static SRAM. Other layouts may have several banks, gaps or additional sections. Check the linker script and the load and run addresses.

## Make a decision

A budget of 4,096 SRAM bytes is exceeded by **4,104 bytes**. That is different from the 8,192 bytes added by the change. Restore `const` if the table is immutable. If writes are required, account for the writable storage and consider storing only the entries that change.

The C qualifier controls modification through a declaration. The compiler and linker determine physical placement. Compare the [baseline map](../lab-02-const-noload/artifacts/baseline/firmware.map) and the [changed map](../lab-02-const-noload/artifacts/regression/firmware.map) for the exact evidence.

[Next experiment on printf and Flash](printf-flash.md) · [C structure layout](README.md)
