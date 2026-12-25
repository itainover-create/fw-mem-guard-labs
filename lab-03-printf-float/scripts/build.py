"""Build original logger images with the reviewed Debian GNU Arm/newlib-nano packages."""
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

ROOT=Path(__file__).resolve().parents[1]
ARM="arm-none-eabi-"
VARIANTS=("baseline","regression","fixed")
TARGET=["-mcpu=cortex-m4","-mthumb","-mfloat-abi=soft"]


def run(cmd,cwd):
    p=subprocess.run(cmd,cwd=cwd,env=dict(os.environ,LC_ALL="C",SOURCE_DATE_EPOCH="0"),text=True,
                     stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=90)
    if p.returncode:
        raise ValueError(f"{shlex.join(map(str,cmd))}: exit {p.returncode}\n{p.stdout}")
    return p.stdout


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def paths():
    # Debian packages extracted into a prefix for a non-root build, or installed in /usr.
    prefix=Path(shutil.which(ARM+"gcc")).resolve().parents[1]
    multilib=run([ARM+"gcc",*TARGET,"-print-multi-directory"],ROOT).strip()
    libc=prefix/"lib/arm-none-eabi/newlib"/multilib/"libc_nano.a"
    libgcc=Path(run([ARM+"gcc",*TARGET,"-print-libgcc-file-name"],ROOT).strip()).resolve()
    headers=prefix/"include/newlib"
    return headers,libc,libgcc


def build_variant(work, out, headers, libc, libgcc, fmt, name):
    stage=work/name
    stage.mkdir()
    shutil.copytree(ROOT/"src",stage/"src")
    (stage/"libs").mkdir()
    for library in (libc,libgcc):
        shutil.copyfile(library,stage/"libs"/library.name)
    # Neutral include aliases also keep compiler invocations free of host paths.
    (stage/"newlib").symlink_to(headers,target_is_directory=True)
    commands=[]
    def record(cmd):
        result=run(cmd,stage)
        commands.append("$ "+shlex.join(cmd)+"\n"+result)
        return result
    objects=[]
    for source in ("startup","logger","ram_io"):
        obj=source+".o"
        record([ARM+"gcc",*TARGET,"-Os","-std=gnu11","-ffreestanding","-fno-builtin","-fno-ident",
                "-ffunction-sections","-fdata-sections","-fno-unwind-tables","-fno-asynchronous-unwind-tables",
                "-Wall","-Wextra","-Werror","-isystem","newlib/nano","-isystem","newlib",
                "-DFORMAT="+str(fmt),"-c","src/"+source+".c","-o",obj])
        objects.append(obj)
    link=[ARM+"ld","-nostdlib","-z","max-page-size=4096","--build-id=none","--strip-debug","--gc-sections",
          "-T","src/memory.ld","--print-memory-usage","-Map=firmware.map","-o","firmware.elf"]
    if name=="regression":
        link.extend(["-u","_printf_float"])
    usage=record(link+objects+["--start-group","libs/libc_nano.a","libs/libgcc.a","--end-group"])
    for tool,flags in (("nm",["-S","--size-sort"]),("size",[]),("objdump",["-h"]),("readelf",["-lW"])):
        record([ARM+tool,*flags,"firmware.elf"])
    if run([ARM+"nm","-u","firmware.elf"],stage).strip():
        raise ValueError("Unresolved symbols")
    dest=out/name
    dest.mkdir()
    for f in ("firmware.elf","firmware.map"):
        shutil.copyfile(stage/f,dest/f)
    (dest/"tools.txt").write_text("\n".join(commands))
    return usage


def generate(work):
    out=work/"artifacts"
    out.mkdir()
    headers,libc,libgcc=paths()
    versions={p:run([p,"--version"],ROOT).splitlines()[0] for p in (ARM+"gcc",ARM+"ld","bloaty","node")}
    libs={"libc_nano.a":sha(libc),"libgcc.a":sha(libgcc)}
    lock=json.loads((ROOT/"licenses/linked.json").read_text())
    for lib,digest in libs.items():
        if lock["libs/"+lib]["archive_sha256"]!=digest:
            raise ValueError(f"Unexpected toolchain archive: {lib}")
    uses={}
    for fmt,name in enumerate(VARIANTS):
        uses[name] = build_variant(work, out, headers, libc, libgcc, fmt, name)
    cmd=["bloaty","-d","symbols","-n","0","regression/firmware.elf","--","baseline/firmware.elf"]
    bloat=run(cmd,out)
    if "_dtoa_r" not in bloat or "_printf_float" not in bloat:
        raise ValueError("Bloaty did not attribute the formatting growth")
    (out/"bloaty.txt").write_text("$ "+shlex.join(cmd)+"\n"+bloat)
    (out/"inventory.json").write_text(json.dumps({"target":"STM32F407VGT6","tools":versions,
        "packages":{"gcc-arm-none-eabi":"15:14.2.rel1-1","binutils-arm-none-eabi":"2.44-3+23+b1",
        "libnewlib-arm-none-eabi":"4.5.0.20241231-1","libnewlib-dev":"4.5.0.20241231-1"},
        "multilib":"thumb/v7e-m/nofp","archive_sha256":libs,"gnu_ld":uses,
        "growth_rationale":"The logger has a 64 KiB Flash slot; reserve at most one 4 KiB increment per code review to retain room for subsequent features."},indent=2)+"\n")
    (out/"SHA256SUMS").write_text("".join(f"{sha(p)}  {p.relative_to(out)}\n" for p in sorted(out.rglob("*")) if p.is_file()))
    return out


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("destination",type=Path)
    dest=p.parse_args().destination
    if dest.exists():
        p.error("choose a new destination")
    with tempfile.TemporaryDirectory() as t:
        shutil.copytree(generate(Path(t)),dest)
