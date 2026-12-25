/* Optional absolute policy, applied in addition to the normal linker script. */
ASSERT(__tail_end - ORIGIN(CCM) <= 52K, "CCM static budget exceeded")
