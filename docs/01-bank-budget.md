# My STM32 firmware links. Why is the CCM bank over budget?

## The challenge

The image links and 10,232 bytes of CCM are still free. The team keeps 12 KiB of the 64 KiB bank for its next acquisition change. A patch adds a 128-frame capture window. Would you merge it?

## Predict the result

CCM holds 49,160 bytes before the patch and the team limit is 53,248. One frame is 24 channels of two bytes. Do 128 frames fit? Write down your answer before you run the comparison.

## Run the experiment

**What you will learn:** check the bank that has a reservation, not just total RAM. **You need no board, debug probe or compiler.** These are complete linked outputs, not firmware to flash.

1. [Download the pinned labs ZIP](https://github.com/itainover-create/fw-mem-guard-labs/archive/451ddc758a108e71845d4311f2272d2d241b62af.zip). Extract it **in full** and open the root folder in VS Code. Keep the file layout intact. On Windows x64 or macOS 15+, install FW Mem Guard from [Marketplace](https://marketplace.visualstudio.com/items?itemName=fwmemguard.fw-mem-guard) or [Open VSX](https://open-vsx.org/extension/fwmemguard/fw-mem-guard). On Linux x64 use the [CLI replay instructions](../README.md#get-the-tool).
2. Open the Command Palette → **FW Mem Guard: Open Project** → `lab-01-bank-budget/artifacts/regression/compare.fwmg.json`. Choose **FW Mem Guard: Compare Builds**. Find **CCM extent**: **55,304 B** vs **53,248 B**. The violation is intentional.
3. Open `lab-01-bank-budget/artifacts/fixed/compare.fwmg.json` the same way and compare again. The same check now reads **49,160 B**. Look for `capture_window` in the two MAP files and explain the change of bank.

**No installation?** [Follow the measurements and try a one-byte limit change](https://itainover-create.github.io/fw-mem-guard/stm32-ccm-ram-budget.html). [Compare two builds from my project](https://itainover-create.github.io/fw-mem-guard/TRY_IT.html#your-builds).

## Understand the evidence

A 24-channel recorder adds a diagnostic capture window. Both images link normally. Before reading the result, decide what you would sign off: total RAM below capacity, or enough unused space in the specific bank needed by the acquisition loop?

**Read the map.** Compare the baseline and regression GNU memory-region rows and look up the address of `capture_window` with `nm -S --size-sort`. The new buffer holds 128 frames × 24 channels × two bytes: 6,144 bytes. The FLASH increase is only 28 bytes. Counting flash or total RAM alone cannot tell you where the buffer went.

| Image | FLASH | CCM | SRAM | CCM policy |
|---|---:|---:|---:|---|
| Baseline | 6,820 | 49,160 | 8 | Pass |
| Regression | 6,848 | 55,304 | 8 | Fail by 2,056 |
| Fixed | 6,848 | 49,160 | 6,152 | Pass |
| Alignment probe | 6,820 | 50,180 | 8 | Pass |

**Why it matters.** Twelve KiB of the 64 KiB CCM are reserved for future acquisition state. The resulting project limit is 53,248 bytes. The ordinary link has room; an additional linker ASSERT implementing the project limit fails. Bloaty and nm can also find the symbol. A baseline comparison adds the specific failed team policy and a route back to the contributing input section in the exact MAP. With the standalone CLI, compare the saved `artifacts/regression/compare.fwmg.json` with `--json`, then open the same saved project in the extension and follow its contributor row.

![Budget table of the regression with CCM total usage marked EXCEEDED](images/lab01-bank-regression.png)

*Regression: CCM uses 55,304 bytes against a limit of 53,248. It is the only failed check. FW Mem Guard 0.6.0.*

![MAP file at the .fast.capture section, above the result row of capture_window](images/lab01-symbol.png)

*`capture_window` adds 6,144 bytes to CCM. Its input section `.fast.capture` is on line 90 of the regression MAP, with size 0x1800. The two editors were placed one above the other. FW Mem Guard 0.6.0.*

## Fix it

Moving the *diagnostic* buffer into ordinary SRAM changes placement, not the total RAM allocation. Do not generalize the move to latency-critical objects. CCM is CPU-only on this map, and actual access, timing and initialization requirements must be checked on the target. In the alignment probe, the section sum stays 49,160; a 1,020-byte gap moves the occupied extent to 50,180. No new data object accounts for that gap.

![Budget table of the fixed build with every check marked OK](images/lab01-fixed.png)

*Fixed: CCM is back at 49,160 bytes, SRAM holds 6,152 bytes and every check passes. FW Mem Guard 0.6.0.*

**Further exercise.** If a compiler optimization removes a symbol entirely, what would you check before deciding that the saved bank space can be reserved for another feature? Start with the completed links, not an estimate of runtime high-water usage.

## Try your own build

[Compare two builds from your project](https://itainover-create.github.io/fw-mem-guard/TRY_IT.html#your-builds). Use the final GNU ld MAP and the matching little-endian ARM ELF32 of each build. Keep the first pair as a fixed baseline, make one real change and compare again.
