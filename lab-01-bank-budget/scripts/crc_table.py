"""Generate the reflected CRC-32 slicing-by-four tables used by the sample pipeline."""
def header():
    tables = [[] for _ in range(4)]
    for value in range(256):
        crc = value
        for table in tables:
            for _ in range(8):
                crc = (crc >> 1) ^ (0xedb88320 if crc & 1 else 0)
            table.append(crc)
    rows = []
    for table in tables:
        rows.append("{\n" + "\n".join(
            "    " + ", ".join(f"0x{x:08x}u" for x in table[i:i+8]) + ","
            for i in range(0, 256, 8)) + "\n}")
    return "static const uint32_t crc_table[4][256] = {\n" + ",\n".join(rows) + "\n};\n"
