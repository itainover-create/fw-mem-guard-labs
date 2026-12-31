# Enforcing a Flash growth budget when printf still fits the firmware slot

## The challenge

The logger prints `235 tenths` and the review asks for `23.5 C`. The new image leaves 45,388 bytes of its 64 KiB slot free. The team lets one change add at most 4,096 bytes of Flash. Would you merge it?

## Predict the result

The quick patch prints with `%.1f` and links the newlib-nano float formatter. How many bytes does one decimal place cost? Write down a number before you run the comparison.

## Run the experiment

**What you will learn:** separate absolute Flash usage from a per-change growth allowance. **You need no board, debug probe or compiler.** These are complete linked outputs, not firmware to flash.

1. [Download the pinned labs ZIP](https://github.com/itainover-create/fw-mem-guard-labs/archive/451ddc758a108e71845d4311f2272d2d241b62af.zip). Extract it **in full** and open the root folder in VS Code. Keep the file layout intact. On Windows x64 or macOS 15+, install FW Mem Guard from [Marketplace](https://marketplace.visualstudio.com/items?itemName=fwmemguard.fw-mem-guard) or [Open VSX](https://open-vsx.org/extension/fwmemguard/fw-mem-guard). On Linux x64 use the [CLI replay instructions](../README.md#get-the-tool).
2. Open the Command Palette → **FW Mem Guard: Open Project** → `lab-03-printf-float/projects/saved/regression.fwmg.json`. Choose **FW Mem Guard: Compare Builds**. Find **Flash growth**: **13,468 B** vs **4,096 B**. The violation is intentional.
3. Open `lab-03-printf-float/projects/saved/fixed.fwmg.json` the same way and compare again. The same check now reads **32 B**. Look for `_dtoa_r` in the floating build’s MAP; compare the formatter paths, not just the source diff.

**No installation?** [Follow the measurements and try a one-byte limit change](https://itainover-create.github.io/fw-mem-guard/newlib-nano-printf-float-flash.html). [Compare two builds from my project](https://itainover-create.github.io/fw-mem-guard/TRY_IT.html#your-builds).

**Separate test · Action 0.6.1 / CLI 0.6.0.** [Read the one-byte experiment](https://itainover-create.github.io/fw-mem-guard/github-action-memory-budget.html) or [inspect the hosted run](https://github.com/itainover-create/fw-mem-guard-action/actions/runs/51785386099). RAM grew by 4,096 B on the supplied MicroPython pair. At a 4,096 B limit that passes; at 4,095 B it exceeds the limit. The test harness succeeds by checking both outcomes. This was not a rerun of the two PRs.

## Understand the evidence

A temperature logger stores signed tenths of a degree. A one-line formatting change can link a decimal floating-point conversion stack. The logger still fits its 64 KiB Flash slot. Should code review accept it? The team also caps the Flash increase attributable to one change at 4,096 bytes.

| Build vs the same baseline | FLASH extent | FLASH growth | SRAM extent | Growth policy |
|---|---:|---:|---:|---|
| Baseline | 6,680 | 0 | 696 | Pass |
| Floating formatter | 20,148 | 13,468 | 1,060 | Fail |
| Integer-tenths fix | 6,712 | 32 | 696 | Pass |

**Trace the cost.** Check the link option `-u _printf_float`, then the pulled archive members in the MAP. GNU nm finds `_dtoa_r` (3,756 bytes) and `_printf_float` (1,324 bytes). Two names at one address do not double the code size. In this fixture some add-entry points begin four bytes into the containing subtract implementation. Cross-check the exact ranges and compare with Bloaty's VM versus file columns. An absolute linker ASSERT is appropriate for the slot; this review rule additionally needs the accepted base.

![Budget table of the floating formatter with growth of the FLASH bank marked EXCEEDED](images/lab03-growth.png)

*Floating formatter: the FLASH bank grows by 13,468 bytes against a limit of 4,096. It is the only failed check. The total of 20,148 bytes fits the 64 KiB slot. FW Mem Guard 0.6.0.*

![Largest changes in FLASH with _dtoa_r and _printf_float at the top](images/lab03-float-symbols.png)

*The two largest contributors: `_dtoa_r` adds 3,756 bytes and `_printf_float` adds 1,324 bytes. FW Mem Guard 0.6.0.*

## Fix it

A fix operating on integer tenths must preserve the sign of -0.5 and avoid overflow when negating the lowest signed input. Widen first, then format sign, magnitude/10 and magnitude%10. Check the fixed image and the observable text rather than assuming that a smaller link is equivalent.

![Budget table of the integer-tenths build with every check marked OK](images/lab03-fixed.png)

*Integer-tenths fix: FLASH grows by 32 bytes and every check passes. FW Mem Guard 0.6.0.*

## See the pull request

The [public demo](https://github.com/itainover-create/fw-mem-guard-pr-demo) builds the base commit and the proposed commit with one pinned toolchain and compares them with Action 0.6.1, which runs CLI 0.6.0. Its images are byte for byte the ones in this lab. [Pull request 1](https://github.com/itainover-create/fw-mem-guard-pr-demo/pull/1) uses `%.1f`. The check reports:

```text
FW Mem Guard: EXCEEDED Flash growth, region FLASH: actual 13,468 B, limit 4,096 B, over by 9,372 B
```

## See the blocked merge

A failed check does not block a merge by itself. In the demo a [branch rule](https://github.com/itainover-create/fw-mem-guard-pr-demo/rules) requires the `firmware-budget` check on `main`, with nobody on the bypass list. When we asked GitHub to merge pull request 1 anyway, it refused: `Required status check "firmware-budget" is failing.`

## See the passing fix

[Pull request 2](https://github.com/itainover-create/fw-mem-guard-pr-demo/pull/2) prints the same text from integer tenths. It adds 32 bytes, the check passes and GitHub reports it as ready to merge. [Evidence record](https://itainover-create.github.io/fw-mem-guard/pr-demo-evidence.json).

Use a budget from the base commit, pin the Action to a full commit and verify the CLI archive by checksum. Warning mode reports a breach without failing the job.

## Earlier local check with Action 0.6.0

This result is older than the demo and is kept unchanged. Action [v0.6.0](https://github.com/itainover-create/fw-mem-guard-action/releases/tag/v0.6.0) at commit `9291686847e87bbc8c66e5fb3973c3cc39b029c3`, with the Linux CLI from [release v0.6.0](https://github.com/itainover-create/fw-mem-guard/releases/tag/v0.6.0), SHA-256 `446158f79173cfaa78f77691c5cee55bcf4bc145a5ff8908816ac4b8a382ca13`. Run locally on the three images, strict mode ended with exit 2 for the floating formatter and 0 for the other two. Warning mode ended with 0 for all three and still reported CLI exit 2 for the floating formatter.

**Two Flash numbers.** The Action's job summary lists allocated section bytes, so it shows a FLASH change of 13,420 bytes. The budget uses the occupied extent, which grew by 13,468 bytes.

## Try your own build

[Compare two builds from your project](https://itainover-create.github.io/fw-mem-guard/TRY_IT.html#your-builds). Use the final GNU ld MAP and the matching little-endian ARM ELF32 of each build. Keep the first pair as a fixed baseline, make one real change and compare again.
