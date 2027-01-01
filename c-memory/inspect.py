"""Read the supplied little-endian Arm ELF32 files without executing them."""
from hashlib import sha256
from pathlib import Path
from struct import Struct

ROOT = Path(__file__).resolve().parents[1]
HEADER = Struct("<16sHHIIIIIHHHHHH")
PROGRAM = Struct("<IIIIIIII")
TABLE = {
    "lab-02-const-noload": [(8316, 8), (8316, 8200), (8316, 8)],
    "lab-03-printf-float": [(6680, 696), (20148, 1060), (6712, 696)],
}
FLASH = 0x08000000
SRAM = 0x20000000


def measure(path, expected_digest):
    data = path.read_bytes()
    if sha256(data).hexdigest() != expected_digest:
        raise ValueError(f"Checksum mismatch in {path}. Extract a clean copy.")
    ident, kind, machine, _, _, start, _, _, _, stride, count, *_ = HEADER.unpack_from(data)
    if (ident[:6], kind, machine) != (b"\x7fELF\x01\x01", 2, 40):
        raise ValueError("Expected a little-endian Arm ELF32 executable")
    if stride != PROGRAM.size or start + count * stride > len(data):
        raise ValueError("Invalid program header table")
    # These six images start at the bank origins. Count gaps up to the last
    # loaded byte, including the initial RAM values stored in Flash.
    flash = sram = 0
    for i in range(count):
        typ, offset, vma, lma, filesz, memsz, _, _ = PROGRAM.unpack_from(data, start + i * stride)
        if typ != 1:  # PT_LOAD
            continue
        if offset + filesz > len(data) or filesz > memsz:
            raise ValueError("Invalid load segment")
        if filesz:
            if not (FLASH <= lma and lma + filesz <= FLASH + 1024 * 1024):
                raise ValueError("Unexpected load address for this exercise")
            flash = max(flash, lma + filesz - FLASH)
        if SRAM <= vma < SRAM + 128 * 1024:
            sram = max(sram, vma + memsz - SRAM)
    return flash, sram


def main():
    for name, expected in TABLE.items():
        folder = ROOT / name / "artifacts"
        lines = (folder / "SHA256SUMS").read_text(encoding="utf-8").splitlines()
        digests = {filename: digest for digest, filename in (line.split(maxsplit=1) for line in lines)}
        print(f"\n{name} (bytes)")
        print("Build         Flash     SRAM   Flash change   SRAM change")
        for step, check in zip(("baseline", "regression", "fixed"), expected):
            rel = step + "/firmware.elf"
            flash, sram = measure(folder / rel, digests[rel])
            if (flash, sram) != check:
                raise ValueError(f"Unexpected result for {name}/{step}: {(flash, sram)}")
            print(f"{step:11} {flash:7} {sram:8} {flash-expected[0][0]:+14} {sram-expected[0][1]:+13}")


if __name__ == "__main__":
    main()
