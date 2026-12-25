# Firmware memory labs: code-review exercises for Flash and RAM budgets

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
