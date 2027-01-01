#!/bin/sh
# Links the same program with three linker scripts and compares what the linker says with the real image.
# Usage: ./run.sh [prefix of the tools, such as /opt/arm/bin/arm-none-eabi-]
P="${1:-arm-none-eabi-}"; cd "$(dirname "$0")" || exit 1; out="$(mktemp -d)" || exit 1; bad=0
cpu="-mcpu=cortex-m0 -mthumb"
"${P}gcc" --version | head -1
for size in FITS TOO_LARGE; do
  "${P}gcc" $cpu -Os -ffreestanding -D$size -c main.c -o "$out/main.o" || exit 1
  for script in address region assert; do
    "${P}gcc" $cpu -nostdlib "$out/main.o" -T $script.ld -o "$out/$size-$script.elf" -Wl,-Map="$out/$size-$script.map" -Wl,--print-memory-usage > "$out/said.txt" 2>&1
    if [ $? = 0 ]; then
      link=passed; "${P}objcopy" -O binary "$out/$size-$script.elf" "$out/$size-$script.bin"; image="$(($(wc -c < "$out/$size-$script.bin"))) B"
    else link=stopped; image="none"; fi
    echo "$size $script.ld: link $link, linker says $(sed -n 's/^ *FLASH: *\([0-9]*\) B.* \([0-9.]*%\).*/\1 B (\2)/p' "$out/said.txt") of 4096 B, image $image"
    grep -o "region .*overflowed.*" "$out/said.txt" | sed 's/^/    /'
    case "$size $script $link" in "TOO_LARGE region passed"|"TOO_LARGE assert passed"|*" address stopped"|"FITS "*" stopped") bad=1; cat "$out/said.txt" ;; esac
  done
done
# A firmware that fits must not change with either fix.
cmp "$out/FITS-address.bin" "$out/FITS-region.bin" && cmp "$out/FITS-address.bin" "$out/FITS-assert.bin" && echo "FITS: the three images are identical" || bad=1
if [ -n "$KEEP" ]; then echo "Files kept in $out"; else rm -r "$out"; fi
[ $bad = 0 ] || { echo "Not the expected result"; exit 1; }
