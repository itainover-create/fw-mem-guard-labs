# How seven bytes of C fields become a 12-byte struct

A sensor stores 1,024 readings in SRAM. Each reading has a one-byte channel, a four-byte tick count and a two-byte value. You have 8 KiB for the whole array. Will it fit?

The fields add up to 7 bytes. On the system used for this example, the array takes **12 KiB**. Reordering the fields saves exactly **4 KiB**.

## Predict the offsets

```c
struct Reading {
    uint8_t  channel;
    uint32_t ticks;
    uint16_t value;
};

struct CompactReading {
    uint32_t ticks;
    uint16_t value;
    uint8_t  channel;
};
```

Start at byte zero. On this target a 32-bit integer needs four-byte alignment, a 16-bit integer needs two, and each complete record needs four. What is the first legal offset for each member?

| Layout | channel | ticks | value | Padding offsets | Array stride |
|---|---:|---:|---:|---|---:|
| Reading | 0 | 4 | 8 | 1, 2, 3, 10, 11 | 12 B |
| CompactReading | 6 | 0 | 4 | 7 | 8 B |

In the first layout the compiler leaves three bytes after `channel` so that `ticks` begins at offset 4. The last field occupies offsets 8 and 9. Two trailing bytes put the next record at offset 12. That keeps the next `ticks` aligned too.

The second layout puts the widest field first. One trailing byte remains. Every array element now occupies 8 bytes, including the last element.

## Measure it on your compiler

Download [layout.c](layout.c) and run it with a C11 compiler. It prints the offsets in bytes, the alignment, the size of one reading and the size of 1,024 readings. The last column uses `sizeof` on the array type, so the test needs no 12 KiB allocation.

```sh
cc -std=c11 -Wall -Wextra -O2 layout.c -o layout
./layout
```

| GCC 14 on x86-64 | Alignment | sizeof | 1,024 records |
|---|---:|---:|---:|
| Reading | 4 | 12 | 12,288 B |
| CompactReading | 4 | 8 | 8,192 B |

Your compiler, ABI and packing options determine the actual layout. Check the result again with the firmware build flags. Use `offsetof` for the byte offset of a member and `_Alignof` for the required alignment of a type. For a hard limit, make the compiler check it.

```c
_Static_assert(sizeof(struct CompactReading[1024]) <= 8192,
               "sample history exceeds the SRAM budget");
```

## Before changing a real record

A private in-memory array is a good place to try this. If the structure crosses a binary interface, maps peripheral registers or describes persisted data, changing field order can break that contract. Check designated and positional initializers too. For a wire format, encode fields explicitly with the required byte order. A packed structure can require unaligned accesses.

## Try the next experiment

- [Why a writable table takes 8 KiB of SRAM even when the size total stays flat](const-sram.md)
- [How a decimal place changes Flash use with newlib-nano](printf-flash.md)
