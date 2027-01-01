# What one line takes in RAM

The linker knows the static variables of a program. Heap and stack are taken while the program runs, so no map file shows them. This lab runs one line at a time in the QEMU emulator and measures all three. You need no board.

Bytes with `--specs=nano.specs`, Arm GNU Toolchain 15.3, Cortex-M4F, `-Os`:

| The line | Static | Heap | Stack |
|---|---:|---:|---:|
| `printf("%d\n", v)` | 428 | 1,032 | 336 |
| `printf("%.1f\n", x)` | 792 | 1,264 | 592 |
| `snprintf(t, sizeof t, "%d", v)` | 412 | 0 | 400 |
| `sscanf(t, "%d", &n)` | 412 | 0 | 944 |
| `strftime(t, sizeof t, "%H:%M", &d)` | 552 | 0 | 496 |
| `malloc(16)` | 412 | 24 | 80 |
| `sin(x)` | 0 | 0 | 144 |

The [guide](https://itainover-create.github.io/fw-mem-guard/region-ram-overflowed.html#cost) explains the numbers. The results for thirteen toolchains, also with the default library, are in the JSON files.

## Run it on your toolchain

You need Node.js 20 or newer, an Arm GNU toolchain and `qemu-system-arm`.

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node measure.mjs --json my-results.json
```

Leave `ARM_GCC` out if the tools are on your `PATH`. `QEMU` names another emulator. If the compiler and the emulator are on two computers, build on the first one with `--build <folder>`, copy the folder and run it on the second one with `--run <folder>`.

## How it is measured

- **Static:** all sections in RAM, compared with the same program without the line.
- **Heap:** what the C library took through `_sbrk`.
- **Stack:** [start.c](start.c) fills the free RAM with a pattern, calls the line once and looks how deep the pattern was overwritten.

The program runs on QEMU's model of the MPS2 AN386 board, which has a Cortex-M4F.

## Good to know

- Lines that use the same library code share the static part.
- The default library takes its heap up to the next 4 KB address, so that number also depends on where your heap begins.
- Text without `\n` stays in the output buffer. The results count how many characters arrived at `_write`.
- `catch` does not work with `--specs=nano.specs`. With all thirteen toolchains the run ended in `abort()`, which calls `_exit(1)`, although the `throw` was inside `try`. Add `-l:libstdc++.a` to the link to make it work.
