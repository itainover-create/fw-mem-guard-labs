# What does one decimal place cost in Flash?

A sensor reports temperature in signed tenths of a degree. For a sample of `235`, the original logger prints `235 tenths`. The new requirement is `23.5 C`. Two implementations meet it. Only one fits a 4 KiB growth budget.

## Compare the implementations

The floating-point build uses newlib-nano and links with `-u _printf_float` so that the formatter includes floating-point support.

```c
printf("%.1f C\n", (double)value / 10.0);
```

The integer build starts from the same signed 16-bit sample. Here `value` has already been widened to the 32-bit `int` of this Cortex-M4 build. The magnitude is therefore safe to compute even for −32,768.

```c
unsigned magnitude = value < 0 ? (unsigned)(-value) : (unsigned)value;
printf("%s%u.%u C\n", value < 0 ? "-" : "",
       magnitude / 10u, magnitude % 10u);
```

Try −5 as the input. Writing the sign separately preserves `-0.5 C`. Dividing the signed input first would lose that sign. See the [logger and six test inputs](../lab-03-printf-float/src/logger.c).

## Measure the three builds

[Download the complete labs archive](https://github.com/itainover-create/fw-mem-guard-labs/archive/refs/heads/main.zip) and extract it. From its top directory run the command below with Python 3.8 or newer. Windows users can run `py -3 -I c-memory/inspect.py`.

```sh
python3 -I c-memory/inspect.py
```

Read the second table. The script checks hashes, then reads the original Arm ELF load segments without running the firmware. You need no board, extension, compiler or Python packages.

| Logger | Flash | Change | Static SRAM |
|---|---:|---:|---:|
| Original integer | 6,680 B | 0 B | 696 B |
| Float and formatter | 20,148 B | +13,468 B | 1,060 B |
| Integer tenths | 6,712 B | +32 B | 696 B |

Both changes fit a 64 KiB Flash slot. The floating-point version exceeds the 4,096-byte growth budget by **9,372 bytes**. The integer version saves **13,436 bytes** compared with the floating-point version.

## Explain the increase

Search the [floating-point map](../lab-03-printf-float/artifacts/regression/firmware.map) for `_printf_float` and `_dtoa_r`. The first pulls in decimal conversion code. Their measured symbol sizes are 1,324 and 3,756 bytes. They explain only part of the increase. Compare the [integer map](../lab-03-printf-float/artifacts/fixed/firmware.map).

To check the Flash total with GNU Binutils, run these commands from the extracted top directory.

```sh
cd lab-03-printf-float/artifacts
arm-none-eabi-readelf -Wl regression/firmware.elf
arm-none-eabi-nm -S regression/firmware.elf | grep -E '_printf_float|_dtoa_r'
```

In this ELF, the second LOAD segment stores initial RAM values at physical address `0x08004ce0` and occupies `0x1d4` bytes in the file. The occupied span from the Flash origin to its end is `0x08004ce0 + 0x1d4 - 0x08000000 = 20,148` bytes.

The measured change includes both the formatting call and the link option. It depends on the starting build, libraries and compiler. Code already linked elsewhere can cost much less on the next call. The integer solution assumes the input is already quantized in tenths.

[Inspect the exact build commands](../lab-03-printf-float/artifacts/regression/tools.txt) · [The const experiment](const-sram.md) · [C structure layout](README.md)
