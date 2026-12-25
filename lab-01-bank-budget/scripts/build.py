"""Build the four teaching fixtures in neutral staging and record the standard tools."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile

from crc_table import header

ROOT = Path(__file__).resolve().parents[1]
ARM = "arm-none-eabi-"
VARIANTS = {
    "baseline": (False, "", 4),
    "regression": (True, ".fast.capture", 4),
    "fixed": (True, ".slow.capture", 4),
    "alignment": (False, "", 1024),
}


def run(command, cwd, expected=0):
    env = dict(os.environ, LC_ALL="C", SOURCE_DATE_EPOCH="0")
    result = subprocess.run(command, cwd=cwd, env=env, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False)
    if result.returncode != expected:
        raise ValueError(f"{shlex.join(command)}: exit {result.returncode}\n{result.stdout}")
    return result.stdout


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def build_one(work, out, name):
    capture, section, alignment = VARIANTS[name]
    build = work / name
    build.mkdir()
    shutil.copytree(ROOT / "src", build / "src")
    (build / "src/crc_table.h").write_text(header(), encoding="ascii")
    commands = []
    objects = ["startup.o", "telemetry.o"]
    for obj in objects:
        command = [ARM + "gcc", "-std=c11", "-Os", "-Wall", "-Wextra", "-Werror",
                   "-mcpu=cortex-m4", "-mthumb", "-ffreestanding", "-fno-builtin",
                   "-ffunction-sections", "-fdata-sections", "-fno-unwind-tables",
                   "-fno-asynchronous-unwind-tables", "-fno-ident", f"-DCAPTURE={int(capture)}"]
        if capture:
            command.append(f'-DCAPTURE_SECTION="{section}"')
        command.extend(["-c", f"src/{obj[:-2]}.c", "-o", obj])
        run(command, build)
        commands.append(shlex.join(command))
    link = [ARM + "ld", "-nostdlib", "-z", "max-page-size=4096", "--gc-sections", "--build-id=none",
            f"--defsym=tail_alignment={alignment}", "-T", "src/memory.ld"]
    command = link + ["--print-memory-usage", "-Map=firmware.map", "-o", "firmware.elf", *objects]
    usage = run(command, build)
    commands.append(shlex.join(command))
    asserted = link + ["-T", "src/budget.ld", "-o", "asserted.elf", *objects]
    code = int(name == "regression")
    assertion = run(asserted, build, expected=code)
    commands.append(shlex.join(asserted))
    if code and "CCM static budget exceeded" not in assertion:
        raise ValueError("Unexpected ASSERT failure: " + assertion)
    elf = build / "firmware.elf"
    map_file = build / "firmware.map"
    inputs = re.findall(r"^LOAD (.+)$", map_file.read_text(), re.M)
    if [entry for entry in inputs if entry != "linker stubs"] != objects or run([ARM + "nm", "-u", elf.name], build).strip():
        raise ValueError(f"Unexpected link inputs or undefined symbols: {inputs}")
    dest = out / name
    dest.mkdir()
    for file in (elf, map_file):
        shutil.copyfile(file, dest / file.name)
    transcripts = [
        ("default-size", [ARM + "size", elf.name]),
        ("section-sizes", [ARM + "size", "-A", "-x", elf.name]),
        ("symbols", [ARM + "nm", "-S", "--size-sort", elf.name]),
        ("segments", [ARM + "readelf", "-lW", elf.name]),
    ]
    pieces = ["$ " + "\n$ ".join(commands[:-1]), usage, "$ " + commands[-1], assertion, f"ASSERT exit {code}"]
    for label, command in transcripts:
        pieces.extend(["\n" + label, "$ " + shlex.join(command), run(command, build)])
    (dest / "tools.txt").write_text("\n".join(pieces) + "\n", encoding="utf-8")
    return {"region_usage": usage, "assert_exit": code, "linked_inputs": inputs}


def generate(work):
    out = work / "artifacts"
    out.mkdir()
    builds = {name: build_one(work, out, name) for name in VARIANTS}
    command = ["bloaty", "-d", "symbols", "-n", "20", "regression/firmware.elf",
               "--", "baseline/firmware.elf"]
    comparison = run(command, out)
    if "capture_window" not in comparison:
        raise ValueError("Bloaty did not report the capture buffer")
    (out / "bloaty.txt").write_text("$ " + shlex.join(command) + "\n" + comparison)
    versions = {tool: run([tool, "--version"], work).splitlines()[0]
                for tool in (ARM + "gcc", ARM + "ld", "bloaty")}
    write_json(out / "inventory.json", {"target": "STM32F407VGT6", "tools": versions,
               "linked_libraries": [], "builds": builds})
    profile = json.loads((ROOT / "profile.json").read_text())
    layout = [{"name": "FLASH", "origin": 0x08000000, "size": 1024*1024},
              {"name": "CCM", "origin": 0x10000000, "size": 64*1024},
              {"name": "SRAM", "origin": 0x20000000, "size": 128*1024}]
    classes = sorted([pattern, kind] for kind, patterns in profile["sections"].items() for pattern in patterns)
    hashes = {ext: digest(out / f"baseline/firmware.{ext}") for ext in ("map", "elf")}
    for name in VARIANTS:
        paths = {role + ext.title(): f"../{variant}/firmware.{ext}"
                 for role, variant in (("baseline", "baseline"), ("current", name)) for ext in ("map", "elf")}
        write_json(out / name / "compare.fwmg.json", {"schema": 2, "paths": paths,
                   "regions": profile["regions"], "layout": sorted(layout, key=lambda r: r["name"]), "budgets": profile["budgets"],
                   "baselineHashes": hashes, "classes": classes, "profile": profile})
    for path in out.rglob("*"):
        if path.is_file():
            for marker in {str(ROOT), str(work), str(Path.home()), os.environ.get("USER", "")}:
                if len(marker) >= 4 and marker.encode() in path.read_bytes():
                    raise ValueError(f"Build identity found in {path.name}: {marker}")
    products = sorted(path for path in out.rglob("*") if path.is_file())
    (out / "SHA256SUMS").write_text("".join(f"{digest(p)}  {p.relative_to(out).as_posix()}\n" for p in products))
    return out


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="fwmg-lab-") as staging:
        built = generate(Path(staging))
        shutil.copytree(built, ROOT / "artifacts", dirs_exist_ok=True)
        print("Built and checked three firmware pairs plus the alignment exercise.")
