"""Verify these frozen synthetic inputs with the exact, separately obtained Linux x64 CLI."""
from pathlib import Path
import hashlib, json, platform, subprocess, sys, tarfile, tempfile
BASE=Path(__file__).resolve().parent
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def require(ok,message):
    if not ok:raise SystemExit(message)
def main():
    require(len(sys.argv)==2,'Usage: python3 replay_cases.py /path/to/accepted-linux-x64-cli.tar.gz')
    require(sys.version_info>=(3,12) and platform.system()=='Linux' and platform.machine()=='x86_64','Requires Linux x64, Python 3.12+, and Node.js 22 or 24 on PATH')
    archive=Path(sys.argv[1]); checks=json.loads((BASE/'cases.json').read_text())
    require(digest(archive)==checks['cli_sha256'],'STOP: CLI hash differs')
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        with tarfile.open(archive) as t:t.extractall(tmp,filter='data')
        cli,=tmp.glob('*/fw-memguard')
        for x in checks['cases']:
            lab=BASE/x['lab'];build=lab/'artifacts'/x['case']
            require(digest(build/'firmware.elf')==x['elf'] and digest(build/'firmware.map')==x['map'],'STOP: changed input')
            p=subprocess.run([cli,'compare',x['project'],'--json'],cwd=lab,capture_output=True,timeout=120)
            require(p.returncode==x['exit'] and hashlib.sha256(p.stdout).hexdigest()==x['report'],f"STOP: comparison mismatch: {x['lab']} / {x['case']}")
            print(f"{x['lab']} / {x['case']}: expected exit {x['exit']}, exact report SHA matched")
if __name__=='__main__':main()
