"""Build the synthetic fixtures and capture GNU and Bloaty measurements."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
ARM = "arm-none-eabi-"
# Each probe compares against zero-load, independently of the const regression.
REFERENCE = {"baseline": "baseline", "regression": "baseline", "fixed": "baseline",
             "zero-load": "zero-load", "zero-noload": "zero-load"}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def manifest(folder):
    return {p.relative_to(folder).as_posix(): digest(p)
            for p in sorted(folder.rglob("*")) if p.is_file()}


def checksums(folder):
    products = manifest(folder)
    products.pop("SHA256SUMS", None)
    (folder / "SHA256SUMS").write_text("".join(f"{value}  {name}\n" for name, value in products.items()))


def run(command, cwd, expected=0):
    result = subprocess.run(command, cwd=cwd, env=dict(os.environ, LC_ALL="C", SOURCE_DATE_EPOCH="0"),
                            capture_output=True, text=True, timeout=90)
    if result.returncode != expected:
        raise ValueError(f"{shlex.join(map(str, command))}: exit {result.returncode}\n{result.stdout}{result.stderr}")
    return result.stdout, result.stderr


def build_image(work, out, name):
    stage = work / name
    stage.mkdir()
    shutil.copytree(ROOT / "src", stage / "src")
    # 12-bit ADC code to the nearest mV at 3.3 V reference. Generated source, 4096 uint16_t.
    values = [str((i * 3300 + 2047) // 4095) for i in range(4096)]
    (stage / "src/adc_mv.inc").write_text("\n".join(", ".join(values[i:i+16]) + ","
                                                   for i in range(0, len(values), 16)) + "\n")
    commands = []
    def capture(cmd, expected=0):
        stdout, stderr = run(cmd, stage, expected)
        commands.append("$ " + shlex.join(cmd) + "\n" + stdout + stderr)
        return stdout, stderr

    flags = ["-mcpu=cortex-m4", "-mthumb", "-Os", "-Wall", "-Wextra", "-Werror", "-ffreestanding",
             "-fno-builtin", "-fdata-sections", "-ffunction-sections", "-fno-unwind-tables",
             "-fno-asynchronous-unwind-tables", "-fno-ident", "-std=c11",
             f"-DWRITABLE_TABLE={int(name == 'regression')}", f"-DZERO_BUFFER={int(name.startswith('zero-'))}"]
    capture([ARM+"gcc", "-E", "-P", "-x", "c", f"-DZERO_NOLOAD={int(name == 'zero-noload')}",
             "src/memory.ld.S", "-o", "memory.ld"])
    objects = ["startup.o", "table.o"]
    for obj in objects:
        capture([ARM+"gcc", *flags, "-c", f"src/{obj[:-2]}.c", "-o", obj])
    link = [ARM+"ld", "-nostdlib", "-z", "max-page-size=4096", "--gc-sections", "--build-id=none", "-T", "memory.ld"]
    usage, _ = capture([*link, "--print-memory-usage", "-Map=firmware.map", "-o", "firmware.elf", *objects])
    rc = int(name == "regression")
    _, diagnostic = capture([*link, "-T", "src/budget.ld", "-o", "asserted.elf", *objects], expected=rc)
    if rc and "SRAM static allocation exceeds module share" not in diagnostic:
        raise ValueError("Link failed for an unexpected reason")
    commands.append(f"ASSERT exit {rc}\n")
    lines = re.findall(r"^LOAD (.+)$", (stage / "firmware.map").read_text(), re.M)
    undefined, _ = capture([ARM+"nm", "-u", "firmware.elf"])
    if [v for v in lines if v != "linker stubs"] != objects or undefined.strip():
        raise ValueError(f"Unexpected link inputs or undefined symbols in {name}")
    for tool, args in (("size", []), ("size", ["-A", "-x"]), ("objdump", ["-h"]), ("readelf", ["-lW"]),
                       ("readelf", ["-SW"]), ("nm", ["-S", "--size-sort"])):
        capture([ARM+tool, *args, "firmware.elf"])
    dest = out / name
    dest.mkdir()
    for path in ("firmware.elf", "firmware.map", "memory.ld"):
        shutil.copyfile(stage / path, dest / path)
    (dest / "tools.txt").write_text("\n".join(commands), encoding="utf-8")
    return {"normal_link_exit": 0, "assert_exit": rc, "linked_inputs": lines, "region_usage": usage}


def generate(work):
    out = work / "artifacts"
    out.mkdir()
    builds = {name: build_image(work, out, name) for name in REFERENCE}
    bloaty = []
    for after, before in (("regression", "baseline"), ("zero-noload", "zero-load")):
        cmd = ["bloaty", "-d", "sections,symbols", "-n", "0", f"{after}/firmware.elf", "--", f"{before}/firmware.elf"]
        stdout, stderr = run(cmd, out)
        expected_symbol = "lookup_table" if after == "regression" else "ccm_history"
        if expected_symbol not in stdout:
            raise ValueError(f"Bloaty did not name {expected_symbol} for {after}")
        bloaty.append("$ " + shlex.join(cmd) + "\n" + stdout + stderr)
    (out / "bloaty.txt").write_text("\n".join(bloaty))
    tools = {tool: run([tool, "--version"], work)[0].splitlines()[0]
             for tool in (ARM+"gcc", ARM+"ld", "bloaty", "node")}
    write_json(out / "inventory.json", {"target": "STM32F407VGT6", "tools": tools, "linked_libraries": [],
                                       "builds": builds})
    checksums(out)
    return out

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="new directory for GNU/Bloaty artifacts")
    target = parser.parse_args().destination
    if target.exists():
        parser.error("choose a new destination to preserve earlier measurements")
    with tempfile.TemporaryDirectory(prefix="fwmg-build02-") as tmp:
        shutil.copytree(generate(Path(tmp)), target)
