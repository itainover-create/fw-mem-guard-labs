# Linker script mistakes that the linker does not report

22 mistakes in a linker script. Every one of them links, and for 21 GNU ld prints nothing at all. They show up later: a variable has the wrong value, the firmware does not start, or the stack overwrites a buffer.

Each case changes a few words of [base.ld](base.ld), runs a small program in the QEMU emulator and compares what it prints with the mistake and with the fix. The [Linker Map Viewer extension for VS Code](https://itainover-create.github.io/fw-mem-guard/linker-script-checker.html) finds the same mistakes in your own script.

| Mistake | The program prints | With the fix |
|---|---|---|
| The starting values are not stored in Flash | speed = -1515870811 | speed = 1234 |
| `.data.*` is missing | speed = -1515870811 | speed = 1234 |
| `.data.*` is missing, and the program only calls `printf` | fault | hello |
| `.bss.*` is missing | counter = -1515870811 | counter = 0 |
| A section is listed after `_edata` | speed = -1515870811 | speed = 1234 |
| `_sidata = .` stands too early | motor speed = 1969317386 | motor speed = 1234 |
| A general line has already taken the function | filter runs in FLASH | filter runs in CCM |
| `KEEP` is missing around the vector table | does not start | started |
| The code comes before the vector table | does not start | started |
| `KEEP` is missing around `.init_array` | the constructor did not run | the constructor ran |
| `_estack` is a number from another chip | started fault | started |
| `_estack` is the last byte of RAM and not the address behind it | voltage = 0.00 | voltage = 3.25 |
| `_estack` is a fixed number, and RAM has grown from 64 KB to 128 KB | log_buffer was overwritten | log_buffer is intact |
| A section at a fixed address lies just below `_estack` | boot_flag was overwritten | boot_flag is intact |
| A second region was added at the end of RAM, and RAM was not made shorter | shared was overwritten | shared is intact |
| A section was added at the end of the script, behind the heap | saved = -1 | saved = 1234 |
| A buffer without `(NOLOAD)` behind `.data` takes Flash | started (16,664 bytes of Flash) | started (280 bytes of Flash) |
| A buffer without `(NOLOAD)` in another RAM is stored at its RAM address | started (8,192 bytes are stored in RAM) | started |
| The startup code copies `.data` and not the section in the second RAM | gain = -1515870811 | gain = 7 |
| `.data : AT(address)` is not counted in FLASH | started | `region FLASH overflowed by 4412 bytes` |
| Nothing reserves room for the stack | log_buffer was overwritten | `region RAM overflowed by 1520 bytes` |
| A region is misspelled | state is not in CCM | state is in CCM |

RAM holds the byte `0xA5` before every run, as after power-on, when its content is random. So -1515870811 is a variable that nobody has written.

## Run it on your toolchain

You need Node.js 20 or newer, an Arm GNU toolchain and `qemu-system-arm`. No board is needed.

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node run.mjs
```

Leave `ARM_GCC` out if the tools are on your `PATH`. To run only some of the cases, name them: `ONLY=data-names,stack-outside node run.mjs`. With `KEEP=1` the scripts, the programs and the ELF files stay, and the last line says where.

With the thirteen toolchains in [results](results), every mistake linked and every fix worked: Arm GNU 10.3, 12.3, 13.3, 14.2 and 15.3, the GCC 14.3 of STM32CubeIDE, xPack 12.3 and 14.2, the packages of Debian 11, 12 and 13, and those of Ubuntu 20.04 and Arch Linux. One case depends on the package: without `*(.data.*)` even `printf("hello")` ends in a fault with nine of them, because their C library was compiled with `-fdata-sections`.

## What the emulator gets

Only the parts of the ELF file with a Flash address are loaded, as if you programmed a `.bin` file. A debugger also writes starting values into RAM, which hides the first mistake until the next power cycle.

## Files

- [cases.mjs](cases.mjs): the mistakes, the fixes, the programs and the expected output.
- [base.ld](base.ld): the script without a mistake. The layout is that of the STM32CubeIDE template.
- [start.c](start.c): the startup code. It copies `.data`, clears `.bss` and calls the constructors, as the startup files of chip vendors do.
- [run.mjs](run.mjs): links, runs and compares.
