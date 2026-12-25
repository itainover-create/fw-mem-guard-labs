# Removing const used 8 KiB of SRAM without changing GNU size's total

An ADC driver has 4,096 calibrated 16-bit entries. Its SRAM allowance is 4 KiB. A patch makes the table writable. Before running a comparison, ask: where will the device store its initial contents, and where will the CPU access them?

**Two addresses for one initialized object.** In the baseline, GNU nm reports `lookup_table` at 0x08000078 in read-only Flash. In the regression it is data at 0x20000000. The regression's `.data` has a RAM VMA and a Flash LMA. Its startup initializer must still exist in the Flash image. GNU size's default total remains 8,320 bytes: the columns change from text/data/bss 8,312/4/4 to 120/8,196/4. That total is not the MCU's static SRAM consumption.

**Check the budget, then the fix.** Compare the matched final pairs and inspect the SRAM row. Flash extent stays 8,316 bytes; SRAM rises from 8 to 8,200 bytes. Only the regression exceeds the SRAM share. Restoring read-only placement returns SRAM to 8 bytes, if the program never needs to modify the table. GNU ld and a module-specific linker ASSERT provide an independent cross-check. In the installed extension, open the saved regression project; inspect the moved-symbol entry and confirm the source MAP rather than treating a similarly named symbol as proof.

![Budget table of the regression with SRAM total usage marked EXCEEDED](images/lab02-ram-data.png)

*Regression: SRAM uses 8,200 bytes against a limit of 4,096. It is the only failed check, and FLASH stays at 8,316 bytes. FW Mem Guard 0.6.0.*

![MAP file at the .data.lookup_table section, above the result rows of lookup_table](images/lab02-symbol.png)

*`lookup_table` moved from `.rodata` to `.data` and adds 8,192 bytes to SRAM. The regression MAP places it at 0x20000000. The two editors were placed one above the other. FW Mem Guard 0.6.0.*

![Budget table of the fixed build with every check marked OK](images/lab02-const-fixed.png)

*Fixed: SRAM is back at 8 bytes and every check passes. FW Mem Guard 0.6.0.*

**A different cause: CCM load image.** Start a separate comparison with zero-load as baseline and zero-noload as current. CCM occupies 4,096 bytes in each case, SRAM 8 bytes. Flash falls from 12,412 to 8,316 bytes. Compare program headers with `readelf -lW` and section type with `readelf -SW`: changing the load-image policy is not the same as reducing live CCM storage. NOLOAD does not zero the data. Read the reset code before relying on initial zeros.

![Results of the zero-load build with FLASH at 12,412 bytes and CCM at 4,096 bytes](images/lab02-zero-load.png)

*zero-load, the baseline of this comparison: FLASH 12,412 bytes, CCM 4,096 bytes. FW Mem Guard 0.6.0.*

![Results of zero-noload against zero-load with FLASH 4,096 bytes lower and CCM unchanged](images/lab02-zero-noload.png)

*zero-noload against zero-load: FLASH falls by 4,096 bytes to 8,316, and CCM stays at 4,096 bytes. FW Mem Guard 0.6.0.*

**Review exercise.** Suppose the calibration table really must be updated. Could a read-only default table and a smaller mutable override set meet both requirements? The memory comparison measures the effect of the design you actually linked; it cannot prove which startup or application semantics are safe.
