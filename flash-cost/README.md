# What one line costs in Flash

Each case is a small program built twice, with one line and without it. The cost is the difference in used Flash that GNU ld reports. The [article with the full table](https://itainover-create.github.io/fw-mem-guard/flash-cost-of-one-line.html) explains the surprising rows and how to avoid them.

Added Flash in bytes, Arm GNU Toolchain 15.3, Cortex-M4, `-Os`, unused sections removed:

| The line | `--specs=nano.specs` | Default library |
|---|---:|---:|
| `printf("value %d\n", v)` | +4,092 | +34,232 |
| `assert(v > 0)` | +4,412 | +15,560 |
| `rand()` | +4,640 | +584 |
| `v * 1.1` instead of `v * 1.1f` | +1,656 | +1,656 |
| `static S s;` inside a C++ function, with `-fno-exceptions` | +56 | +80,880 |
| `new int[n]`, with `-fno-exceptions` | +780 | +80,896 |
| `throw 1; … catch (int)` | not caught | +80,932 |

`catch` does not work with `--specs=nano.specs`: the first `throw` ends in `abort()`, also inside `try`, and the linker says nothing. The [RAM lab](../ram-cost) ran it with thirteen toolchains. Add `-l:libstdc++.a` to the link to make `catch` work. The example then costs 50,116 B, and 11,192 B only with an empty `__verbose_terminate_handler` of your own.

## Run it on your toolchain

You need Node.js 18 or newer and an Arm GNU toolchain. Nothing runs on a board.

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node measure.mjs --json my-results.json
```

Leave `ARM_GCC` out if the tools are on your `PATH`. `KEEP=1` keeps the build folder, including the map file of every case. If your linker cannot load its plugin, add `LDFLAGS=-fno-use-linker-plugin`.

For another core or optimization level, set `TARGET`. `ONLY` measures some of the cases:

```sh
TARGET="-mcpu=cortex-m0plus -mthumb -Os" ONLY=printf-int,rand node measure.mjs
```

## Files

- [cases.mjs](cases.mjs): both versions of every program.
- [measure.mjs](measure.mjs): compiles, links and compares them.
- Measured results: [Arm GNU 15.3](results-arm-gnu-15.3.json), [the GCC 14.3 of STM32CubeIDE](results-stm32cubeide-14.3.json) and [Debian's GCC 12.2 package](results-debian-gcc-12.2.json).
- Other cores and levels, all with Arm GNU 15.3: [Cortex-M0+](results-cortex-m0plus.json), [M3](results-cortex-m3.json), [M7](results-cortex-m7.json), [M33](results-cortex-m33.json), and the Cortex-M4 with [-O2](results-cortex-m4-O2.json) and [-Og](results-cortex-m4-Og.json).

To see what a line pulled in, open the two map files of a case in the [map viewer](https://itainover-create.github.io/fw-mem-guard/linker-map-viewer.html).

Costs do not add up: two lines that need the same library code pay for it once.

Library builds matter as much as compiler versions. With Debian's package the static object costs 14,108 B with the default library, because that library calls `abort` on an uncaught exception instead of printing the type's name. `printf` with newlib-nano costs 6,768 B there. Measure your own toolchain before you rely on a number.
