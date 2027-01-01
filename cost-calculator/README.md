# What library calls take, alone and together

What does `printf`, `malloc()` or `std::string` take in Flash, static RAM, heap and stack, and what do several of them take in one program? This lab builds 52 lines of C and C++, runs them in the QEMU emulator and writes the numbers behind the [calculator](https://itainover-create.github.io/fw-mem-guard/flash-ram-cost-calculator.html). You need no board.

Bytes with `--specs=nano.specs`, Arm GNU Toolchain 14.2, Cortex-M4F, `-Os`:

| The line | Flash | Static RAM | Heap | Stack |
|---|---:|---:|---:|---:|
| `printf("%d\n", v);` | 3,928 | 424 | 1,032 | 344 |
| `printf("%.2f\n", x);` | 14,418 | 788 | 1,264 | 592 |
| `rand();` | 4,442 | 424 | 32 | 80 |
| `rand_r(&seed);` | 104 | 4 | 0 | 8 |
| `localtime(&seconds);` | 11,046 | 572 | 44 | 184 |
| `sin(x);` | 7,492 | 0 | 0 | 140 |
| `std::vector<int>` | 894 | 412 | 12 | 88 |

The [results](results) have all lines for thirteen toolchains, five processors and three library choices.

## Run it on your toolchain

You need Node.js 20 or newer, an Arm GNU toolchain and `qemu-system-arm`.

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node measure.mjs --json my-results.json
```

Leave `ARM_GCC` out if the tools are on your `PATH`. `CORES=m4f` measures one processor, `LINES=printf_int,rand` only these lines. `QEMU` names another emulator. If the compiler and the emulator are on two computers, build on the first one with `--build <folder>`, copy the folder and run it on the second one with `--run <folder>`.

To measure a call of your own, add a line to [lines.mjs](lines.mjs):

```js
c('hypotf', 'Arithmetic', 'x = hypotf(x, y);', {include: ['math.h']}),
```

## How it is measured

- **Flash and static RAM:** the map file of the linker names every piece that a line brings in from the libraries. A piece that two lines need is counted once.
- **Heap:** [start.c](start.c) keeps a list of the blocks that `malloc()` gives away. Each one counts with the bytes that the allocator needs for itself.
- **Stack:** the free RAM is filled with a pattern, then the line is called once. The script looks how deep the pattern was overwritten.
- **Not counted:** the startup code, the vector table and the functions that every project writes itself, such as `_write()` and `_sbrk()`.

QEMU has no Cortex-M0+ on these boards, so that code runs on its Cortex-M3.

## Are the sums right?

For every processor and library choice the script also builds and runs 40 programs with 2 to 12 random lines and compares them with the sums. Programs with a line that does not link are left out, which leaves 6,890 in these results. Flash differs by at most 1,182 bytes (2.3%), static RAM by at most 35 bytes. Heap and stack are never too low, and at most 140 and 136 bytes too high.

`SHOW=1` prints every program with its differences.

## Good to know

- Some library functions call `assert()`, and its message brings `printf` in. These lines are measured a second time with the `__assert_func()` in [assert.c](assert.c), which prints nothing.
- Since GCC 13.3, `std::cout` and `std::format` do not link with `--specs=nano.specs`. The results name the missing function.
- With `--specs=nano.specs` the `throw` line ends the program, although it is inside `try`. Add `-l:libstdc++.a` to the link to make `catch` work.
