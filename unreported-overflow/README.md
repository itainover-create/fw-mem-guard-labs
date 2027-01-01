# An overflow that the linker does not report

GNU ld can pass a link although the firmware is larger than the Flash. It happens when the linker script places `.data` with `AT(address)`: the linker then leaves the stored starting values out of its FLASH total and does not check that they fit. The [guide](https://itainover-create.github.io/fw-mem-guard/flash-overflow-not-reported.html) explains how to check your own script.

The same program, linked for a part with 4,096 B of Flash:

| Linker script | Link | FLASH in the linker's table | Real image |
|---|---|---:|---:|
| [address.ld](address.ld), `.data : AT (__etext)` | passes | 3,696 B, 90.23% | **4,720 B** |
| [region.ld](region.ld), `> RAM AT> FLASH` | stops, overflowed by 624 bytes | 4,720 B, 115.23% | none |
| [assert.ld](assert.ld), the first script and an `ASSERT` | stops, with its own message | 3,696 B, 90.23% | none |

A smaller version of the program fits. All three scripts then give the same binary, byte for byte.

## Run it on your toolchain

You need a shell and an Arm GNU toolchain. Nothing runs on a board.

```sh
./run.sh /path/to/bin/arm-none-eabi-
```

Leave the argument out if the tools are on your `PATH`. The script stops with an error if your linker behaves differently. [expected-output.txt](expected-output.txt) is from Arm GNU 15.3. The GCC 14.3 of STM32CubeIDE and Debian's GCC 12.2 package gave the same numbers.

## The same with an Arduino board

[MkrZeroTooLarge](MkrZeroTooLarge/MkrZeroTooLarge.ino) is a sketch for the Arduino MKR Zero that is 6,448 B too large. The build still succeeds. Checked with version 1.8.14 of the Arduino SAMD core:

```sh
arduino-cli compile -b arduino:samd:mkrzero -v --build-property "compiler.c.elf.extra_flags=-Wl,--print-memory-usage" MkrZeroTooLarge
```

```
           FLASH:      240256 B       248 KB     94.61%
Sketch uses 260400 bytes (99%) of program storage space. Maximum is 262144 bytes.
```

The sketch starts behind the 8 KB bootloader, so it has 253,952 B and not 262,144 B. Do not upload it.
