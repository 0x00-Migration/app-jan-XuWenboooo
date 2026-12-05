"""Write the complete offline source delivery, including the pinned GGUF and upstream archives."""
import json
from pathlib import Path
import tarfile
import os
import tempfile

root = Path(__file__).resolve().parents[1]
out = root / "dist"
out.mkdir(exist_ok=True)
verified = json.loads((root / "upstream/verified-source.json").read_text())
paths = [root / name for name in ("README.md","LICENSE",".gitignore",".gitattributes",".github","app","backend","engine","frontend","licenses","probe","payload","scripts","validation","review","research")]
paths.extend(root/"upstream"/name for name in (verified["archive"],"official-tree-49a84bd.json","verified-source.json","verify_archive.py","port-source","port-source.json"))
paths.extend(root / "rust-core" / name for name in ("Cargo.toml", "Cargo.lock", "PROVENANCE.md", "UPSTREAM-LICENSE", "src"))
ignore = {"node_modules","__pycache__",".jan-upstream",".git","wsl-direct","wsl-direct-confirmation","evidence",".pnpm-store",".cache","dist.pending","dist-linux.tar.gz"}
def inputs():
    def walk(p):
        if p.name in ignore or p.name.endswith((".pyc",".tsbuildinfo",".log")): return
        if p.is_dir():
            for child in sorted(p.iterdir()): yield from walk(child)
        elif p.is_file(): yield p
    for p in paths:
        yield from walk(p)
version = json.loads((root / "app/package.json").read_text())["version"]
target = out / f"jan-offline-{version}-source.tar.gz"
with tempfile.NamedTemporaryFile(dir=out,delete=False) as f: temp = Path(f.name)
try:
    with tarfile.open(temp, "w:gz", compresslevel=2, format=tarfile.PAX_FORMAT) as tar:
        for file in inputs():
            rel=file.relative_to(root).as_posix()
            entry=tarfile.TarInfo("jan-source/"+rel)
            entry.mode=0o755 if rel.endswith(".sh") or rel=="payload/bin/llama-server" else 0o644
            entry.size=file.stat().st_size
            with file.open("rb") as data: tar.addfile(entry,data)
    os.replace(temp,target)
finally:
    temp.unlink(missing_ok=True)
print(target)
