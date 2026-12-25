# Enforcing a Flash growth budget when printf still fits the firmware slot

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

**Keep the behavior.** A fix operating on integer tenths must preserve the sign of -0.5 and avoid overflow when negating the lowest signed input. Widen first, then format sign, magnitude/10 and magnitude%10. Check the fixed image and the observable text rather than assuming that a smaller link is equivalent.

![Budget table of the integer-tenths build with every check marked OK](images/lab03-fixed.png)

*Integer-tenths fix: FLASH grows by 32 bytes and every check passes. FW Mem Guard 0.6.0.*

**Carry it into CI.** Compare completed base/head pairs using a base-owned budget, an immutable Action commit and a checksum-verified CLI archive. Strict mode should convert a policy violation to a failing job; warning mode should report it without failing the job. The local comparisons above are not proof of either hosted outcome. A workflow summary is not a PR comment. A failed job is not proof that merging was blocked: that additionally requires a required check and a recorded PR/ruleset state.

**Versions used for the CI check.** Action [v0.6.0](https://github.com/itainover-create/fw-mem-guard-action/releases/tag/v0.6.0) at commit `9291686847e87bbc8c66e5fb3973c3cc39b029c3`, with the Linux CLI from [release v0.6.0](https://github.com/itainover-create/fw-mem-guard/releases/tag/v0.6.0), SHA-256 `446158f79173cfaa78f77691c5cee55bcf4bc145a5ff8908816ac4b8a382ca13`. Run locally on the three images, strict mode ended with exit 2 for the floating formatter and 0 for the other two. Warning mode ended with 0 for all three and still reported CLI exit 2 for the floating formatter.

**Two Flash numbers.** The Action's job summary lists allocated section bytes, so it shows a FLASH change of 13,420 bytes. The budget uses the occupied extent, which grew by 13,468 bytes.
