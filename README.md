# Firmware memory labs: code-review exercises for Flash and RAM budgets

## C memory experiments without an extension

- [Measure structure padding with a C11 compiler](c-memory/README.md)
- [Follow a table from Flash to SRAM](c-memory/const-sram.md)
- [Compare two ways to print one decimal digit](c-memory/printf-flash.md)

Extract the [current archive](https://github.com/itainover-create/fw-mem-guard-labs/archive/refs/heads/main.zip) and run `python3 -I c-memory/inspect.py` from the top directory to measure both firmware experiments. The script reads six ELF files without running them. The older pinned archive below contains the original firmware exercises.

## Three changes that link. Which would you approve?

| Review | Measured surprise | What would you change? |
|---|---|---|
| [Lab 01 · STM32 CCM RAM](docs/01-bank-budget.md) | [**2,056 B** over the CCM limit](https://itainover-create.github.io/fw-mem-guard/stm32-ccm-ram-budget.html) | Move a 6 KiB buffer without shrinking it. |
| [Lab 02 · const, Flash and SRAM](docs/02-const-load-image.md) | [**+8 KiB** SRAM with the same size total](https://itainover-create.github.io/fw-mem-guard/stm32-const-ram-gnu-size.html) | Find a writable table whose load image never went away. |
| [Lab 03 · printf and Flash growth](docs/03-flash-growth-ci.md) | [**+13,468 B** Flash for the float change](https://itainover-create.github.io/fw-mem-guard/newlib-nano-printf-float-flash.html) | Keep a decimal digit with just 32 B of growth. |

**You need no board, debug probe or toolchain.** Every lab compares files that are already linked. [Get all three cases as a pinned ZIP](https://github.com/itainover-create/fw-mem-guard-labs/archive/451ddc758a108e71845d4311f2272d2d241b62af.zip). Extract the whole tree. Do not flash these files. Read a lab in your browser, or open the extracted root in VS Code with FW Mem Guard installed. Use **FW Mem Guard: Open Project**, choose the regression project listed in the lab and run **FW Mem Guard: Compare Builds**. Repeat with the fixed project. Do not replace the baseline.

[Watch 42 seconds of Lab 03](https://itainover-create.github.io/fw-mem-guard/firmware-memory-demo.html) · [Compare two builds from my project](https://itainover-create.github.io/fw-mem-guard/TRY_IT.html#your-builds) · [See GitHub block the Lab 03 pull request](https://github.com/itainover-create/fw-mem-guard-pr-demo) · [Action 0.6.1: one byte changes the verdict](https://itainover-create.github.io/fw-mem-guard/github-action-memory-budget.html)

**Have a `.map` file of your own?** [Open it in the map viewer](https://itainover-create.github.io/fw-mem-guard/linker-map-viewer.html) to see what fills Flash and RAM, or compare two builds. It runs in your browser and uploads nothing.

## What does one line cost in Flash?

[`flash-cost/`](flash-cost/README.md) builds 26 small programs twice, with one line and without it, and lets the linker report the difference. For example, `assert(v > 0)` adds 4,412 B with newlib-nano. One static object inside a C++ function adds 80,880 B with the default library and 56 B with newlib-nano. [Full table and explanations](https://itainover-create.github.io/fw-mem-guard/flash-cost-of-one-line.html). Unlike the labs, this one needs an Arm GNU toolchain and Node.js.

## What does one line take in RAM?

[`ram-cost/`](ram-cost/README.md) runs one line at a time in the QEMU emulator and measures static variables, heap and stack. One `printf` with newlib-nano takes 428 B of static data, 1,032 B of heap and 336 B of stack. The [guide](https://itainover-create.github.io/fw-mem-guard/region-ram-overflowed.html) helps when RAM is full.

## Linker errors and their fixes

[`linker-errors/`](linker-errors/README.md) makes GNU ld print its messages on purpose: 86 small programs, each with one mistake and its fix, linked with 13 toolchains. [Browse the GNU ld guide](https://itainover-create.github.io/fw-mem-guard/arm-gcc-linker-errors.html) to see what each message means.

## Mistakes in the linker script that the linker does not report

[`linker-script-mistakes/`](linker-script-mistakes/README.md) has 22 mistakes in a linker script. Each one links, and the lab runs the program in the emulator to show what goes wrong, with 13 toolchains. [Use the editor checks](https://itainover-create.github.io/fw-mem-guard/linker-script-checker.html) to look for them.

## Several lines together

[`cost-calculator/`](cost-calculator/README.md) measures 52 lines of C and C++ on five Cortex-M cores with 13 toolchains, and which library code they share. The [calculator](https://itainover-create.github.io/fw-mem-guard/flash-ram-cost-calculator.html) adds up the lines that you choose.

## A link that passes although the firmware does not fit

[`unreported-overflow/`](unreported-overflow/README.md) links one program with three linker scripts. With `.data : AT (__etext)`, as in Arm's CMSIS 5 template, the linker reports 90% Flash use for an image that is 624 B too large. Two small changes to the script make it stop. The [guide](https://itainover-create.github.io/fw-mem-guard/flash-overflow-not-reported.html) shows how to check yours.

## How each lab works

1. **The challenge.** A change that links and looks harmless.
2. **Predict the result.** Write down a number before you look.
3. **Run the experiment.** Open the saved project in VS Code, or read the measurements in your browser.
4. **Understand the evidence.** Find the bytes in the MAP file.
5. **Fix it.** Compare the fixed build with the same baseline.
6. **Try your own build.** Use two builds from your project.

Lab 03 also shows the change as a pull request, the merge that GitHub blocked and the fix that passed.

## What the examples measure

These exercises use the same STM32F407VGT6 memory map (1 MiB Flash, 128 KiB ordinary SRAM and 64 KiB CCM), and each one tests a different review decision. Work from the provided final GNU ld MAP and matching little-endian Arm ELF32 files. You need neither a compiler nor a board to read the measurements. Start with your own tools. Do not flash the ELF files; the exercises concern linked layout, not measured runtime behavior.

| Start here | The review question | What to open first |
|---|---|---|
| [1 · Bank budget](docs/01-bank-budget.md) | The image links. Did a recording buffer spend memory reserved for fast acquisition? | Lab 01's baseline and regression MAP/ELF, then compare.fwmg.json |
| [2 · const and the load image](docs/02-const-load-image.md) | Can the size total stay unchanged while a module exceeds its SRAM allowance? | Lab 02's baseline and regression, then the separate zero-load and zero-noload pair |
| [3 · Per-change growth](docs/03-flash-growth-ci.md) | Can code fit its Flash slot yet deserve a failing growth check? | Lab 03's three logger images and their link commands |

In a review, keep the baseline fixed while comparing the regression and the proposed fix. Start each lab by predicting the bank, the direction of change and the policy decision. Make a note of the first thing the MAP can prove that the default size total cannot. An intentional policy breach returns CLI exit 2; that is not a tool crash.

The tool, its binaries and any potential commercial support are not distributed in this repository. Use the official product distribution for the supported hosts. Product terms and third-party library notices are distinct from the rights for the lab text and original code. No institution-wide teaching right is asserted.

## Get the tool

The results were checked with FW Mem Guard 0.6.0. The screenshots in the articles show the VS Code extension on Windows.

- **VS Code on Windows x64 or macOS:** [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=fwmemguard.fw-mem-guard) or [Open VSX](https://open-vsx.org/extension/fwmemguard/fw-mem-guard). Open a saved project with **FW Mem Guard: Open Project**.
- **Linux x64 command line:** [release v0.6.0](https://github.com/itainover-create/fw-mem-guard/releases/tag/v0.6.0), SHA-256 `446158f79173cfaa78f77691c5cee55bcf4bc145a5ff8908816ac4b8a382ca13`. It needs Node.js 22 or 24.

On Linux x64 with Python 3.12 or newer, one command checks the CLI archive and repeats every comparison:

```sh
python3 replay_cases.py fw-mem-guard-0.6.0-linux-x64.tar.gz
```

## License

The original code is under the [MIT License](LICENSE). The text of this README and of the articles is under [CC BY 4.0](LICENSE-TEXT). The screenshots in `docs/images` are included for these exercises only, and neither license covers them. The firmware images of Lab 03 contain newlib-nano and libgcc code under its own terms. See the [notices](lab-03-printf-float/licenses/linked.json).
