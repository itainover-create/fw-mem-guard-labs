/* The measurement front end has a 4 KiB static share of general-purpose SRAM. */
ASSERT(__bss_end - ORIGIN(SRAM) <= 4096, "SRAM static allocation exceeds module share")
