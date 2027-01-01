# Linker errors, made on purpose

86 small programs, each with one mistake. Most of them make GNU ld stop or print a warning, and a few show what it lets pass. Every case comes with its fix. The [error page](https://itainover-create.github.io/fw-mem-guard/arm-gcc-linker-errors.html) groups the messages by cause and explains each fix.

## Run it on your toolchain

You need Node.js 20 or newer and an Arm GNU toolchain. Nothing runs on a board.

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node run.mjs
```

Leave `ARM_GCC` out if the tools are on your `PATH`. To see the output of the linker, add `--show`. To run only some of the cases, add their names:

```sh
node run.mjs --show rwx vfp-library
```

For every case the script links the mistake, looks for the message, applies each fix and links again.

| Result | Meaning |
|---|---|
| `ok` | The message appeared, and every fix removed it. |
| `mute` | This linker lets the mistake pass without a message, or does not know it as a mistake. |
| `LOOK` | Your toolchain behaves differently. The output is printed. |

With the thirteen toolchains in [results](results), no case ended with `LOOK`: Arm GNU 10.3, 12.3, 13.3, 14.2 and 15.3, the GCC 14.3 of STM32CubeIDE, xPack 12.3 and 14.2, the packages of Debian 11, 12 and 13, and those of Ubuntu 20.04 and Arch Linux.

## Which function needs which system call?

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node needs.mjs
```

This links small programs without any system calls and reads what is undefined. The results are in the files that begin with `needs`. The [guide](https://itainover-create.github.io/fw-mem-guard/undefined-reference-exit-sbrk-write.html) shows them as a table.

[syscalls.c](syscalls.c) has all ten functions that the C library asks for most often. You only add `uart_send`.

## What `--no-warnings` hides

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node no-warnings.mjs
```

`-Wl,--no-warnings`, short `-Wl,-w`, came with ld 2.40. The name says warnings, but it hides errors as well, and then most broken programs link. The script links every case with and without the option and compares.

| Linker | Toolchain | Errors | Link without a message | Stop without the reason | Still say why |
|---|---|---|---|---|---|
| ld 2.40 | Arm GNU 12.3 | 61 | 53 | 4 | 4 |
| ld 2.40 | Debian 12, GCC 12.2 | 61 | 53 | 4 | 4 |
| ld 2.40 | xPack 12.3 | 60 | 52 | 4 | 4 |
| ld 2.42 | Arm GNU 13.3 | 62 | 54 | 4 | 4 |
| ld 2.43 | Arm GNU 14.2 | 62 | 54 | 4 | 4 |
| ld 2.43 | xPack 14.2 | 61 | 53 | 4 | 4 |
| ld 2.44 | Debian 13, GCC 14.2 | 64 | 54 | 4 | 6 |
| ld 2.44 | STM32CubeIDE, GCC 14.3 | 64 | 44 | 14 | 6 |
| ld 2.45 | Arm GNU 15.3 | 63 | 43 | 14 | 6 |
| ld 2.47 | Arch Linux, GCC 16.2 | 62 | 43 | 13 | 6 |

Among the errors that link are a program that does not fit into Flash, a missing function and a function that is defined twice. Five warnings are still printed: RWX permissions, the missing `.note.GNU-stack`, the sizes of `wchar_t` and of enums, and a variable with two sizes.

## When CMake cannot test the compiler

```sh
ARM_GCC=/path/to/bin/arm-none-eabi- node cmake.mjs
```

Before CMake reads a project, it links a small program with your compiler. For a microcontroller this fails, and the message says that the compiler is not able to compile a simple test program. The script configures the same project with and without a toolchain file and shows which line of the file ends the error. It needs CMake 3.24 or newer and Ninja. The results for Windows and Debian 13 begin with `cmake`.

## Files

- [cases.mjs](cases.mjs): the programs, the mistakes and the fixes.
- [run.mjs](run.mjs): links them and compares the output.
- [needs.mjs](needs.mjs): the system calls behind each C and C++ feature.
- [no-warnings.mjs](no-warnings.mjs): the errors that `--no-warnings` hides.
- [cmake.mjs](cmake.mjs): the compiler test of CMake.
